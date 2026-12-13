import { precinct } from './precinct'
import { sorielSanctuary } from './soriel'
import { woodland, crag, viaduct, cottage } from './atlasModels'
// 可復用的高標準 3D 世界輿圖核心引擎（WorldAtlas3D）：
// 既可直接嵌合進酒館 3D 大木桌凹槽（Tabletop3DScene.vue，由左右推拉木隔斷機關轉場揭示），
// 也可獨立掛載於行動端／平面地圖視窗（WorldMap3D.vue）。
// 特色：
// 1. 3072×2048 純程序化手繪戰略地表貼圖（等高線階梯丘陵、城郊連綿多邊形農田拼布、鄉間支路、水彩林斑）
// 2. 分形峽灣海岸＋大陸架翡翠淺海＋拍岸雙層白浪 GLSL 水體＋北境碎冰洋浮冰群
// 3. 蜿蜒鑲邊米白官道網＋跨河石拱橋＋與城門主街 100% 精準接駁的多城並發 L3 高清微縮沙盤

import * as THREE from 'three'
import { createProceduralTerrain, sampleSeaDirectionWorld, sampleWaterwaysWorld } from './proceduralTerrain'
import { createStrategicMapCanvas } from './strategicMapTexture'
import { createWorldRoadMeshes } from './worldRoadMeshes'
import { createWorldBorderMeshes, type WorldBorderVisuals } from './worldBorderMeshes'
import { WORLD_REALMS } from './worldBorders'
import type { Path } from '@/engine/world'
import {
  buildWorldGraph,
  pxToWorld,
  REGION_LABELS,
  WORLD_H,
  WORLD_W,
  type PlaceCategory,
  type WorldNode,
  type WorldRoute3D,
} from './worldMapData'
import { createCityDiorama, disposeSharedCityTextures, type CityDioramaHandle } from './cityDiorama'
import { disposeTexture } from './threeDispose'
import {
  createCartoonAdventurer,
  partyMemberSignature,
  type CartoonAdventurerRig,
  type PartyVisualMember,
} from './partyCartoonModels'
import type { WorldNpcTraveler } from '@/engine/worldNpcTravel'

export type { PartyVisualMember, WorldNpcTraveler }

export interface ScreenLabel {
  id: string
  name: string
  cat: PlaceCategory
  x: number
  y: number
  visible: boolean
  isHere: boolean
  isSelected: boolean
  scale: number
}

export interface RegionScreenLabel {
  id: string
  name: string
  x: number
  y: number
  visible: boolean
}

export interface RealmScreenLabel {
  id: string
  name: string
  color: string
  x: number
  y: number
  visible: boolean
}

export interface NpcTravelerScreenLabel {
  id: string
  name: string
  title: string
  level: number
  known: boolean
  originName: string
  destinationName: string
  wx: number
  wz: number
  x: number
  y: number
  visible: boolean
}

export interface AtlasUpdateSnapshot {
  screenLabels: ScreenLabel[]
  regionLabels: RegionScreenLabel[]
  realmLabels: RealmScreenLabel[]
  npcTravelerLabels: NpcTravelerScreenLabel[]
  activeDioramaNode: WorldNode | null
  travelerWorld?: { wx: number; wy: number; wz: number; heading: number } | null
}

const GRID_X = 480
const GRID_Z = 320

function hashAtlas(v: number): number {
  const n = Math.sin(v * 127.1 + 91.7) * 43758.5453
  return n - Math.floor(n)
}

function pushMat16(arr: number[], m: THREE.Matrix4) {
  const e = m.elements
  for (let k = 0; k < 16; k++) arr.push(e[k]!)
}

interface CachedRoadMesh {
  name: string
  roughness: number
  position: Float32Array
  color: Float32Array
  normal: Float32Array
}

interface WindmillSailCenter {
  x: number
  y: number
  z: number
  yaw: number
  phase: number
}

interface StaticAtlasCache {
  heights: Float32Array
  colors: Float32Array
  landMask: Uint8Array
  coastField: Float32Array
  waterwayField: Float32Array
  terrainNormals: Float32Array
  roadPaths: ReadonlyMap<string, readonly Readonly<{ x: number; z: number }>[]>
  roadEntryAngles: ReadonlyMap<string, readonly number[]>
  unreachableRoads: readonly string[]
  roadMeshes: readonly CachedRoadMesh[]
  riverBridgeMatrices: Float32Array
  iceMatrices: Float32Array
  vegLayers: {
    pines: Float32Array
    broadleaf: Float32Array
    darkWoods: Float32Array
    mountains: Float32Array
    snowcaps: Float32Array
    desertRocks: Float32Array
    shrubs: Float32Array
    goldGrass: Float32Array
    redCrags: Float32Array
  }
  countrysideLayers: {
    wall: Float32Array
    roof: Float32Array
    tower: Float32Array
    towerCap: Float32Array
    haystack: Float32Array
    millBody: Float32Array
    millCap: Float32Array
  }
  windmillSailCenters: readonly WindmillSailCenter[]
  strategicCanvas: HTMLCanvasElement | null
  detailBumpCanvas: HTMLCanvasElement | null
  cloudCanvas: HTMLCanvasElement | null
}

let staticAtlasCache: StaticAtlasCache | null = null

/** 檢查 3D 世界輿圖的靜態地形／路網／貼圖烘焙快取是否已預熱（第二次開啟秒開零重算） */
export function isWorldAtlasCacheWarm(): boolean {
  return staticAtlasCache !== null
}

/** 生成 256×256 多頻分形岩石裂隙＋土壤草皮微凹凸法線高度圖（96×64 高頻平鋪，快取共用零重複計算） */
function createDetailBumpCanvas(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null
  const s = 256
  const c = document.createElement('canvas')
  c.width = s
  c.height = s
  const ctx = c.getContext('2d')
  if (!ctx) return null
  const img = ctx.createImageData(s, s)
  const d = img.data
  for (let y = 0; y < s; y++) {
    const uy = (y / s) * Math.PI * 2
    for (let x = 0; x < s; x++) {
      const ux = (x / s) * Math.PI * 2
      // 多頻分形脊紋（模擬真實岩石裂隙、碎石與土壤凹凸）
      const r1 = 1 - Math.abs(Math.sin(ux * 7 + Math.cos(uy * 6) * 1.6) * Math.cos(uy * 7 - Math.sin(ux * 5)))
      const r2 = 1 - Math.abs(Math.sin(ux * 19 - uy * 15) * 0.6 + Math.cos(ux * 31 + uy * 27) * 0.4)
      const grain = Math.sin(ux * 61 + uy * 53) * 0.25 + Math.cos(ux * 97 - uy * 83) * 0.18
      const micro = (((x * 374761393) ^ (y * 668265263)) & 255) / 255 - 0.5
      const val = Math.max(0, Math.min(255, Math.round(92 + r1 * 72 + r2 * 48 + grain * 26 + micro * 24)))
      const i = (y * s + x) * 4
      d[i] = d[i + 1] = d[i + 2] = val
      d[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  return c
}

function createCloudCanvas(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null
  const s = 192
  const c = document.createElement('canvas')
  c.width = s
  c.height = s
  const ctx = c.getContext('2d')
  if (!ctx) return null
  const blobs = [
    [96, 96, 66, 0.52],
    [62, 100, 48, 0.42],
    [130, 100, 48, 0.42],
    [80, 72, 44, 0.36],
    [114, 76, 40, 0.34],
  ] as const
  for (const [bx, by, r, a] of blobs) {
    const g = ctx.createRadialGradient(bx, by, 3, bx, by, r)
    g.addColorStop(0, `rgba(255, 253, 248, ${a})`)
    g.addColorStop(0.58, `rgba(242, 244, 248, ${a * 0.48})`)
    g.addColorStop(1, 'rgba(255, 255, 255, 0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(bx, by, r, 0, Math.PI * 2)
    ctx.fill()
  }
  return c
}

/** 遠中景（L1/L2）精緻微縮城塞／聚落／遺跡模型（含微縮環牆、主殿尖塔與錯落紅瓦街區） */
function createPinModel(node: WorldNode): THREE.Group {
  const group = new THREE.Group()
  if(node.id==='rivervale'){
    const stone=new THREE.MeshStandardMaterial({color:0xceb899})
    for(const sign of [-1,1]){
      const bank=new THREE.Mesh(precinct(sign<0?'rivervale':'vale_market',true),new THREE.MeshStandardMaterial({vertexColors:true}))
      bank.scale.setScalar(.56);bank.position.set(sign*1.59,0,-sign*.06)
      group.add(bank)
    }
    const span=new THREE.Mesh(new THREE.BoxGeometry(2.32,.155,.42),stone)
    span.position.y=.12;group.add(span)
    return group
  }
  if(node.category!=='dungeon'&&node.category!=='village'){
    const icon=new THREE.Mesh(node.id==='soriel'?sorielSanctuary(true):precinct(node.id,true),new THREE.MeshStandardMaterial({vertexColors:true,roughness:.65}))
    icon.scale.setScalar(node.id==='soriel'?.91:node.profile.scale*.67)
    group.add(icon)
    return group
  }
  const stone = new THREE.MeshStandardMaterial({ color: node.profile.wallColor, roughness: 0.85 })
  const roof = new THREE.MeshStandardMaterial({ color: node.profile.roofColors[0] ?? '#9e4c36', roughness: 0.78 })
  const roofAlt = new THREE.MeshStandardMaterial({ color: node.profile.roofColors[1] ?? '#7d5a44', roughness: 0.82 })
  const scale = Math.max(0.65, node.profile.scale)

  if (node.category === 'dungeon') {
    const dark = new THREE.MeshStandardMaterial({ color: '#4d434f', roughness: 0.94 })
    const glowColor =
      node.profile.footprint === 'dungeon_lava' ? '#ff5518'
      : node.profile.footprint === 'dungeon_cave' ? '#48dcff'
      : '#b388ff'
    const crystalMat = new THREE.MeshStandardMaterial({ color: glowColor, emissive: glowColor, emissiveIntensity: 0.9, roughness: 0.4 })
    for (let i = 0; i < 6; i++) {
      const column = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.42 + (i % 3) * 0.2, 0.16), dark)
      const angle = (i * Math.PI * 2) / 6 + 0.2
      column.position.set(Math.cos(angle) * 0.52, 0.22, Math.sin(angle) * 0.52)
      column.rotation.z = (i % 2 ? 1 : -1) * 0.14
      group.add(column)
    }
    const relic = new THREE.Mesh(new THREE.OctahedronGeometry(0.24), crystalMat)
    relic.position.y = 0.46
    group.add(relic)
    stone.dispose()
    roof.dispose()
    roofAlt.dispose()
    return group
  }

  const isHarbor = node.profile.layout === 'harbor_bay'
  const seaAngle = isHarbor ? sampleSeaDirectionWorld(node.wx, node.wz) : 0
  const landShiftX = isHarbor ? -Math.cos(seaAngle) * 0.42 * scale : 0
  const landShiftZ = isHarbor ? -Math.sin(seaAngle) * 0.42 * scale : 0

  // 有牆城邦加精緻微縮城垣（港口僅圍護背海陸地側，向真實大海敞開並伸出微縮棧橋，讓遠近景海灣邊緣完全一致！）
  if (node.profile.walled) {
    const thetaStart = isHarbor ? Math.PI * 0.5 - seaAngle + Math.PI * 0.42 : 0
    const thetaLen = isHarbor ? Math.PI * 1.16 : Math.PI * 2
    const ringWall = new THREE.Mesh(
      new THREE.CylinderGeometry(1.06 * scale, 1.12 * scale, 0.24 * scale, 12, 1, true, thetaStart, thetaLen),
      stone,
    )
    ringWall.position.set(landShiftX, 0.12 * scale, landShiftZ)
    ringWall.material.side = THREE.DoubleSide
    group.add(ringWall)
  }
  if (isHarbor) {
    const pierMat = new THREE.MeshStandardMaterial({ color: '#785436', roughness: 0.88 })
    for (const lat of [-0.28, 0.28]) {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(0.68 * scale, 0.06, 0.14 * scale), pierMat)
      const dx = Math.cos(seaAngle)
      const dz = Math.sin(seaAngle)
      pier.position.set(dx * 0.46 * scale - dz * lat * scale, 0.04, dz * 0.46 * scale + dx * lat * scale)
      pier.rotation.y = -seaAngle
      group.add(pier)
    }
  }
  roofAlt.dispose()

  const count = node.category === 'capital' ? 16 : node.category === 'city' ? 12 : node.category === 'village' ? 5 : 8
  const wallGeo = new THREE.BoxGeometry(0.32, 0.36, 0.26)
  const roofGeo = new THREE.ConeGeometry(0.26, 0.23, 4)
  const walls = new THREE.InstancedMesh(wallGeo, stone, count)
  const roofs = new THREE.InstancedMesh(roofGeo, roof, count)
  const pose = new THREE.Object3D()
  for (let i = 0; i < count; i++) {
    const angle = isHarbor
      ? seaAngle + Math.PI * 0.48 + ((i % 7) / 6) * Math.PI * 1.04
      : i * 2.39996 + node.seed * 0.0001
    const radius = i === 0 ? 0 : 0.24 + Math.sqrt(i / count) * 0.72
    const height = (i === 0 ? 1.38 : 0.65 + ((node.seed + i * 13) % 5) * 0.09) * scale
    const wScale = i === 0 ? scale * 1.2 : scale * 0.84
    const bx = landShiftX + Math.cos(angle) * radius * scale
    const bz = landShiftZ + Math.sin(angle) * radius * scale
    pose.position.set(bx, height * 0.18, bz)
    pose.rotation.y = angle
    pose.scale.set(wScale, height, wScale)
    pose.updateMatrix()
    walls.setMatrixAt(i, pose.matrix)

    pose.position.set(bx, height * 0.36 + 0.11 * scale, bz)
    pose.rotation.y = angle + Math.PI / 4
    pose.scale.set(wScale, scale, wScale)
    pose.updateMatrix()
    roofs.setMatrixAt(i, pose.matrix)
  }
  walls.instanceMatrix.needsUpdate = true
  roofs.instanceMatrix.needsUpdate = true
  group.add(walls, roofs)
  return group
}

export class WorldAtlas3D {
  static isCacheWarm(): boolean {
    return staticAtlasCache !== null
  }

  readonly root = new THREE.Group()
  readonly nodes: WorldNode[]
  readonly routes: WorldRoute3D[]
  readonly nodeMap: Map<string, WorldNode>

  private heightField: Float32Array = new Float32Array((GRID_X + 1) * (GRID_Z + 1))
  private landMask: Uint8Array = new Uint8Array((GRID_X + 1) * (GRID_Z + 1) * 4)
  private roadPaths: ReadonlyMap<string, readonly { x: number; z: number }[]> = new Map()
  private roadEntryAngles: ReadonlyMap<string, readonly number[]> = new Map()
  readonly unreachableRoads: string[] = []
  private roadClip = { value: new THREE.Vector4(0, 0, 0, 0) }
  private terrainDetailBoost = { value: 0.15 }
  private waterUniforms: { uTime: { value: number }; uSunDir: { value: THREE.Vector3 } } | null = null
  private routeLinesGroup = new THREE.Group()
  private highlightRouteGroup = new THREE.Group()
  private borderVisuals: WorldBorderVisuals | null = null
  private bordersVisible = false
  private cloudGroup = new THREE.Group()
  private l2CountrysideGroup = new THREE.Group()
  private windmillSailMesh: THREE.InstancedMesh | null = null
  private windmillSailCenters: { x: number; y: number; z: number; yaw: number; phase: number }[] = []
  private dioramaHost = new THREE.Group()
  private hereRingGroup = new THREE.Group()
  private selectRingMesh: THREE.Mesh
  private travelerGroup = new THREE.Group()
  private travelerLandGroup = new THREE.Group()
  private travelerSeaGroup = new THREE.Group()
  private travelerSeaDeckGroup = new THREE.Group()
  private travelerAlertMesh!: THREE.Mesh
  private partyRigs: CartoonAdventurerRig[] = []
  private partySigKey = ''
  private npcTravelerGroup = new THREE.Group()
  private npcTravelerRigs = new Map<string, CartoonAdventurerRig>()
  private npcTravelerPositions = new Map<string, { meta: WorldNpcTraveler; wx: number; wy: number; wz: number }>()
  /** 每個在途 NPC 的 60fps 連續顯示進度，透過阻尼追趕徹底消除時鐘跳格或路段銜接造成的瞬移感 */
  private npcTravelerSmooth = new Map<string, { fromId: string; toId: string; progress: number; heading: number }>()
  private pinMeshes = new Map<string, THREE.Group>()
  private dioramaCache = new Map<string, CityDioramaHandle>()
  private disposables: { dispose: () => void }[] = []
  private ready = false
  private disposed = false
  private projVec = new THREE.Vector3()
  private worldVec = new THREE.Vector3()
  private sailDummy = new THREE.Object3D()

  constructor(private maxAniso = 8, onReady?: () => void) {
    const g = buildWorldGraph()
    this.nodes = g.nodes
    this.routes = g.routes
    this.nodeMap = g.nodeMap

    this.root.add(this.l2CountrysideGroup, this.dioramaHost, this.routeLinesGroup, this.highlightRouteGroup, this.cloudGroup)

    // 當前位置雙層白金星環＋中心柔光暈（復刻參考視頻 #04/#05/#10 的精緻雙圈光環！）
    const outerRing = new THREE.Mesh(
      new THREE.RingGeometry(1.85, 2.04, 56),
      new THREE.MeshBasicMaterial({ color: '#fff4d2', side: THREE.DoubleSide, transparent: true, opacity: 0.94 }),
    )
    outerRing.rotation.x = -Math.PI / 2
    const midRing = new THREE.Mesh(
      new THREE.RingGeometry(1.36, 1.50, 48),
      new THREE.MeshBasicMaterial({ color: '#ffe08a', side: THREE.DoubleSide, transparent: true, opacity: 0.86 }),
    )
    midRing.rotation.x = -Math.PI / 2
    const auraDisc = new THREE.Mesh(
      new THREE.CircleGeometry(1.85, 40),
      new THREE.MeshBasicMaterial({ color: '#ffeab0', side: THREE.DoubleSide, transparent: true, opacity: 0.13, depthWrite: false }),
    )
    auraDisc.rotation.x = -Math.PI / 2
    auraDisc.position.y = -0.02
    this.hereRingGroup.add(auraDisc, outerRing, midRing)
    this.disposables.push(
      outerRing.geometry,
      outerRing.material,
      midRing.geometry,
      midRing.material,
      auraDisc.geometry,
      auraDisc.material,
    )
    this.root.add(this.hereRingGroup)

    // 選中地點柔光圈
    this.selectRingMesh = new THREE.Mesh(
      new THREE.RingGeometry(1.18, 1.38, 40),
      new THREE.MeshBasicMaterial({ color: '#8ae8ff', side: THREE.DoubleSide, transparent: true, opacity: 0.85 }),
    )
    this.selectRingMesh.rotation.x = -Math.PI / 2
    this.disposables.push(this.selectRingMesh.geometry, this.selectRingMesh.material as THREE.Material)
    this.root.add(this.selectRingMesh)

    this.buildTravelerFigure()
    this.buildTerrain()
    this.ready = true
    queueMicrotask(() => {
      if (!this.disposed) onReady?.()
    })
  }

  isReady(): boolean {
    return this.ready
  }

  /** 在標準 Atlas 座標系 [-75, 75] × [-50, 50] 中查詢地形高度 */
  sampleHeight(wx: number, wz: number): number {
    const u = Math.max(0, Math.min(1, wx / WORLD_W + 0.5))
    const v = Math.max(0, Math.min(1, wz / WORLD_H + 0.5))
    const fx = u * GRID_X
    const fz = v * GRID_Z
    const x0 = Math.floor(fx)
    const z0 = Math.floor(fz)
    const x1 = Math.min(GRID_X, x0 + 1)
    const z1 = Math.min(GRID_Z, z0 + 1)
    const tx = fx - x0
    const tz = fz - z0
    const row0 = z0 * (GRID_X + 1)
    const row1 = z1 * (GRID_X + 1)
    const h00 = this.heightField[row0 + x0] ?? 0
    const h10 = this.heightField[row0 + x1] ?? 0
    const h01 = this.heightField[row1 + x0] ?? 0
    const h11 = this.heightField[row1 + x1] ?? 0
    return (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz
  }

  /** Sample a real generated land road by arc length; unavailable routes return null. */
  sampleRoad(fromId: string, toId: string, t: number): { x: number; y: number; z: number } | null {
    const route = this.routes.find(
      (r) =>
        ((r.a.id === fromId && r.b.id === toId) || (r.a.id === toId && r.b.id === fromId)) &&
        this.roadPaths.has(r.id),
    )
    if (!route) return null
    const path = this.roadPaths.get(route.id)!
    if (path.length < 2) return null
    const progress = Math.max(0, Math.min(1, route.a.id === fromId ? t : 1 - t))
    let length = 0
    for (let i = 1; i < path.length; i++) length += Math.hypot(path[i]!.x - path[i - 1]!.x, path[i]!.z - path[i - 1]!.z)
    let remaining = length * progress
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1]!
      const b = path[i]!
      const segment = Math.hypot(b.x - a.x, b.z - a.z)
      if (remaining <= segment || i === path.length - 1) {
        const f = segment > 0 ? Math.min(1, remaining / segment) : 0
        const x = a.x + (b.x - a.x) * f
        const z = a.z + (b.z - a.z) * f
        return { x, y: this.sampleHeight(x, z) + 0.2, z }
      }
      remaining -= segment
    }
    return null
  }

  /** 計算陸路官道曲線真實總弧長（無路徑時回退為起終點直線距離） */
  private measureRoadLength(fromId: string, toId: string, fallbackDist: number): number {
    const route = this.routes.find(
      (r) =>
        ((r.a.id === fromId && r.b.id === toId) || (r.a.id === toId && r.b.id === fromId)) &&
        this.roadPaths.has(r.id),
    )
    if (!route) return fallbackDist
    const path = this.roadPaths.get(route.id)!
    if (path.length < 2) return fallbackDist
    let length = 0
    for (let i = 1; i < path.length; i++) {
      length += Math.hypot(path[i]!.x - path[i - 1]!.x, path[i]!.z - path[i - 1]!.z)
    }
    return length > 1e-3 ? length : fallbackDist
  }

  /** 讀取當前大世界行軍小隊各像素卡通角色的即時世界座標（供測試與鏡頭特寫校驗） */
  getTravelerPartyPoses(): Array<{ memberKey: string; spriteId: string; x: number; y: number; z: number; rotationY: number }> {
    if (!this.travelerGroup.visible) return []
    return this.partyRigs.map((rig) => ({
      memberKey: rig.memberKey,
      spriteId: rig.spriteId,
      x: rig.group.position.x,
      y: rig.group.position.y,
      z: rig.group.position.z,
      rotationY: rig.group.rotation.y,
    }))
  }

  /** 按當前隊伍成員動態構建／複用遊戲內建高清像素卡通立繪池（有多少隊友跟多少個，最多 4 人） */
  private ensurePartyRigs(members?: readonly PartyVisualMember[]) {
    const normalized: PartyVisualMember[] =
      members && members.length > 0
        ? members.slice(0, 4)
        : [{ id: 'player', name: '冒險者', race: 'human', classId: 'fighter', isPlayer: true, spriteId: 'hero' }]

    const sig = normalized.map(partyMemberSignature).join('||')
    if (sig === this.partySigKey && this.partyRigs.length === normalized.length) return

    for (const oldRig of this.partyRigs) {
      oldRig.group.removeFromParent()
      oldRig.dispose()
    }
    this.partyRigs = normalized.map((m) => createCartoonAdventurer(m))
    this.partySigKey = sig
  }

  /** 構建類《天國：拯救》3D 大世界地圖快速旅行小隊容器（Q 版卡通冒險小隊＋海路寬甲板帆船＋偵察琥珀警示晶標） */
  private buildTravelerFigure() {
    const track = <T extends THREE.BufferGeometry | THREE.Material>(item: T): T => {
      this.disposables.push(item)
      return item
    }

    // 海路航行寬甲板木帆船（可容納最多 4 名卡通隊員同乘）
    const hull = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.66, 0.22, 1.48)),
      track(new THREE.MeshStandardMaterial({ color: '#5c3d24', roughness: 0.78 })),
    )
    hull.position.y = 0.13
    const prow = new THREE.Mesh(
      track(new THREE.ConeGeometry(0.34, 0.44, 4)),
      track(new THREE.MeshStandardMaterial({ color: '#6b472b', roughness: 0.76 })),
    )
    prow.rotation.x = Math.PI / 2
    prow.rotation.z = Math.PI / 4
    prow.position.set(0, 0.16, 0.88)

    const deck = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.58, 0.04, 1.36)),
      track(new THREE.MeshStandardMaterial({ color: '#8f6843', roughness: 0.82 })),
    )
    deck.position.y = 0.24

    const mast = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.032, 0.038, 1.22, 8)),
      track(new THREE.MeshStandardMaterial({ color: '#7a5636', roughness: 0.8 })),
    )
    mast.position.set(0, 0.76, -0.04)
    const sail = new THREE.Mesh(
      track(new THREE.PlaneGeometry(0.76, 0.78)),
      track(new THREE.MeshStandardMaterial({ color: '#f4ecda', side: THREE.DoubleSide, roughness: 0.72 })),
    )
    sail.position.set(0, 0.86, 0.04)

    this.travelerSeaDeckGroup.position.y = 0.26
    this.travelerSeaGroup.add(hull, prow, deck, mast, sail, this.travelerSeaDeckGroup)

    // 遭遇事件減速聚焦時的領隊頭頂琥珀偵察晶標
    this.travelerAlertMesh = new THREE.Mesh(
      track(new THREE.OctahedronGeometry(0.20, 0)),
      track(
        new THREE.MeshStandardMaterial({
          color: '#ffcf6e',
          emissive: '#e08a1e',
          emissiveIntensity: 1.35,
          roughness: 0.28,
        }),
      ),
    )
    this.travelerAlertMesh.visible = false

    this.ensurePartyRigs()
    this.travelerGroup.add(this.travelerLandGroup, this.travelerSeaGroup, this.travelerAlertMesh)
    this.travelerGroup.visible = false
    this.root.add(this.travelerGroup)
    this.npcTravelerGroup.name = 'npc-world-travelers'
    this.root.add(this.npcTravelerGroup)
  }

  /**
   * 同步全大陸正在跨城旅行中的 NPC 像素小人到 3D 官道上（池化複用 Rig，無記憶體洩漏）。
   * 內建 60fps 沿真實彎曲官道平滑阻尼追趕，杜絕跳格瞬移；並記錄本幀 3D 位置供 update() 投影為名牌。
   */
  syncNpcTravelers(params: {
    travelers: readonly WorldNpcTraveler[]
    dt?: number
    tSec: number
    camDistAtlas: number
    camYaw?: number
    moving?: boolean
  }): void {
    const list = params.travelers ?? []
    const activeIds = new Set<string>()
    this.npcTravelerPositions.clear()

    if (!list.length) {
      for (const rig of this.npcTravelerRigs.values()) {
        rig.group.parent?.remove(rig.group)
        rig.dispose()
      }
      this.npcTravelerRigs.clear()
      this.npcTravelerSmooth.clear()
      this.npcTravelerGroup.visible = false
      return
    }

    this.npcTravelerGroup.visible = true
    const dt = Math.min(0.08, Math.max(0.001, params.dt ?? 0.016))
    const stratT = Math.max(0, Math.min(1, (params.camDistAtlas - 65) / 250))
    const scaleBoost = (1 + stratT * stratT * (3 - 2 * stratT) * 1.35) * 0.86
    const camYaw = params.camYaw ?? 0
    const worldMoving = params.moving !== false

    for (let idx = 0; idx < list.length; idx++) {
      const tr = list[idx]!
      const a = this.nodeMap.get(tr.fromId)
      const b = this.nodeMap.get(tr.toId)
      if (!a || !b) continue
      activeIds.add(tr.id)

      const member: PartyVisualMember = {
        id: tr.id,
        name: tr.name,
        race: tr.race,
        classId: tr.classId,
        gender: tr.gender,
        spriteId: tr.spriteId,
      }
      let rig = this.npcTravelerRigs.get(tr.id)
      const sig = partyMemberSignature(member)
      if (!rig || rig.memberKey !== sig) {
        if (rig) {
          rig.group.parent?.remove(rig.group)
          rig.dispose()
        }
        rig = createCartoonAdventurer(member)
        this.npcTravelerRigs.set(tr.id, rig)
        this.npcTravelerGroup.add(rig.group)
      }

      const targetProg = Math.max(0.02, Math.min(0.98, tr.progress))
      const prevSmooth = this.npcTravelerSmooth.get(tr.id)
      let displayProg = targetProg
      let movedThisFrame = false

      if (prevSmooth && prevSmooth.fromId === tr.fromId && prevSmooth.toId === tr.toId) {
        const diff = targetProg - prevSmooth.progress
        if (Math.abs(diff) > 0.00008) {
          if (Math.abs(diff) <= 0.16) {
            // 60fps 連續時間預測下的常態推進：高響應阻尼緊跟，既絲滑又不掉隊
            const blend = diff * (1 - Math.exp(-dt * 18))
            displayProg = Math.max(0.02, Math.min(0.98, prevSmooth.progress + blend))
          } else {
            // 發生跨時段大跳時：以流暢快走追趕過去，絕不原地閃現瞬移
            const maxStep = Math.max(0.02, dt * 1.45)
            const step = Math.sign(diff) * Math.min(Math.abs(diff), maxStep)
            displayProg = Math.max(0.02, Math.min(0.98, prevSmooth.progress + step))
          }
          movedThisFrame = Math.abs(displayProg - prevSmooth.progress) > 0.00015
        } else {
          displayProg = targetProg
        }
      } else if (prevSmooth && prevSmooth.toId === tr.fromId) {
        // 剛經過中轉城轉入下一段官道：從城門起點平滑切入新路段，不跳到中段
        displayProg = Math.min(targetProg, Math.max(0.02, dt * 0.9))
        movedThisFrame = true
      }

      let wx = a.wx + (b.wx - a.wx) * displayProg
      let wz = a.wz + (b.wz - a.wz) * displayProg
      let heading = Math.atan2(b.wx - a.wx, b.wz - a.wz)

      const cur = this.sampleRoad(tr.fromId, tr.toId, displayProg)
      if (cur) {
        wx = cur.x
        wz = cur.z
        const prev = this.sampleRoad(tr.fromId, tr.toId, Math.max(0, displayProg - 0.02)) ?? cur
        const next = this.sampleRoad(tr.fromId, tr.toId, Math.min(1, displayProg + 0.02)) ?? cur
        if (Math.hypot(next.x - prev.x, next.z - prev.z) > 1e-4) {
          heading = Math.atan2(next.x - prev.x, next.z - prev.z)
        }
      }

      this.npcTravelerSmooth.set(tr.id, { fromId: tr.fromId, toId: tr.toId, progress: displayProg, heading })

      // 稍微靠官道右側微偏，避免與迎面而來的主角隊伍完全重疊遮擋
      const sideOffset = (idx % 2 === 0 ? 0.34 : -0.34) * scaleBoost
      wx += Math.cos(heading) * sideOffset
      wz -= Math.sin(heading) * sideOffset

      const wy = Math.max(0.14, this.sampleHeight(wx, wz))
      rig.group.position.set(wx, wy, wz)
      rig.group.rotation.y = 0
      rig.group.scale.setScalar(scaleBoost)
      const walkSpeed = tr.waitingAtGate ? 0 : (movedThisFrame || worldMoving ? 0.85 : 0)
      rig.animate(params.tSec, walkSpeed, idx * 1.13, false, heading, camYaw)

      this.npcTravelerPositions.set(tr.id, { meta: tr, wx, wy, wz })
    }

    // 清理已抵達或離開旅途的 NPC Rig 與平滑快取
    for (const [id, rig] of this.npcTravelerRigs) {
      if (activeIds.has(id)) continue
      rig.group.parent?.remove(rig.group)
      rig.dispose()
      this.npcTravelerRigs.delete(id)
      this.npcTravelerSmooth.delete(id)
    }
  }

  /** 同步大世界快速旅行像素卡通小隊位置與隊列跟隨（最多 4 人沿真實 3D 蜿蜒官道弧長錯步列隊行軍） */
  syncTraveler(params: {
    active: boolean
    fromId?: string
    toId?: string
    progress?: number
    mode?: string
    moving?: boolean
    alert?: boolean
    party?: readonly PartyVisualMember[]
    tSec: number
    camDistAtlas: number
    camYaw?: number
  }): { wx: number; wy: number; wz: number; heading: number } | null {
    if (!params.active || !params.fromId || !params.toId) {
      this.travelerGroup.visible = false
      return null
    }
    const a = this.nodeMap.get(params.fromId)
    const b = this.nodeMap.get(params.toId)
    if (!a || !b) {
      this.travelerGroup.visible = false
      return null
    }

    this.ensurePartyRigs(params.party)

    const t = Math.max(0, Math.min(1, params.progress ?? 0))
    const isSea = params.mode === 'sea' || params.mode === 'dive'
    const stratT = Math.max(0, Math.min(1, (params.camDistAtlas - 65) / 250))
    const scaleBoost = 1 + stratT * stratT * (3 - 2 * stratT) * 1.45
    const speedFactor = !params.moving ? 0 : params.alert ? 0.42 : 1.0
    const camYaw = params.camYaw ?? 0

    let wx = a.wx + (b.wx - a.wx) * t
    let wz = a.wz + (b.wz - a.wz) * t
    let wy = Math.max(0.14, this.sampleHeight(wx, wz))
    let heading = Math.atan2(b.wx - a.wx, b.wz - a.wz)

    this.travelerLandGroup.visible = !isSea
    this.travelerSeaGroup.visible = isSea
    this.travelerGroup.visible = true

    if (!isSea) {
      const straightDist = Math.max(0.001, Math.hypot(b.wx - a.wx, b.wz - a.wz))
      const roadLen = this.measureRoadLength(params.fromId, params.toId, straightDist)
      const followSpacing = 1.24 * scaleBoost

      for (let i = 0; i < this.partyRigs.length; i++) {
        const rig = this.partyRigs[i]!
        if (rig.group.parent !== this.travelerLandGroup) {
          this.travelerLandGroup.add(rig.group)
        }

        const arcS = t * roadLen - i * followSpacing
        const ti = Math.max(0, Math.min(1, arcS / roadLen))

        let mx = a.wx + (b.wx - a.wx) * ti
        let mz = a.wz + (b.wz - a.wz) * ti
        let mh = Math.atan2(b.wx - a.wx, b.wz - a.wz)

        const cur = this.sampleRoad(params.fromId, params.toId, ti)
        if (cur) {
          mx = cur.x
          mz = cur.z
          const prev = this.sampleRoad(params.fromId, params.toId, Math.max(0, ti - 0.018)) ?? cur
          const next = this.sampleRoad(params.fromId, params.toId, Math.min(1, ti + 0.018)) ?? cur
          if (Math.hypot(next.x - prev.x, next.z - prev.z) > 1e-4) {
            mh = Math.atan2(next.x - prev.x, next.z - prev.z)
          }
        }

        // 起步瞬間若後排隊員弧長尚在起點後方，沿切線平滑退後排開，避免剛出城門時重疊
        if (arcS < 0) {
          const backOffset = Math.min(-arcS, i * 0.92 * scaleBoost)
          mx -= Math.sin(mh) * backOffset
          mz -= Math.cos(mh) * backOffset
        }

        // 後排隊員輕微左右交替錯步編隊，讓每個角色的像素立繪都清清楚楚不互相遮擋
        if (i > 0) {
          const lateral = (i % 2 === 1 ? 0.16 : -0.16) * scaleBoost
          mx += Math.cos(mh) * lateral
          mz -= Math.sin(mh) * lateral
        }

        const my = Math.max(0.14, this.sampleHeight(mx, mz))
        rig.group.position.set(mx, my, mz)
        rig.group.rotation.y = 0
        rig.group.scale.setScalar(scaleBoost)
        rig.animate(params.tSec, speedFactor, i * 1.45, !!params.alert, mh, camYaw)

        if (i === 0) {
          wx = mx
          wy = my
          wz = mz
          heading = mh
        }
      }
    } else {
      wy = 0.08
      const waveBob = Math.sin(params.tSec * 2.8) * 0.03
      this.travelerSeaGroup.position.set(wx, wy + waveBob, wz)
      this.travelerSeaGroup.rotation.y = heading
      this.travelerSeaGroup.rotation.z = Math.sin(params.tSec * 2.1) * 0.04
      this.travelerSeaGroup.scale.setScalar(scaleBoost)

      const deckSlots = [
        { x: 0, z: 0.44 },
        { x: -0.22, z: 0.06 },
        { x: 0.22, z: 0.06 },
        { x: 0, z: -0.34 },
      ]
      for (let i = 0; i < this.partyRigs.length; i++) {
        const rig = this.partyRigs[i]!
        if (rig.group.parent !== this.travelerSeaDeckGroup) {
          this.travelerSeaDeckGroup.add(rig.group)
        }
        const slot = deckSlots[i] ?? deckSlots[3]!
        rig.group.position.set(slot.x, 0, slot.z)
        rig.group.rotation.y = 0
        rig.group.scale.setScalar(0.76)
        rig.animate(params.tSec, 0, i * 1.25, !!params.alert, heading, camYaw)
      }
    }

    this.travelerAlertMesh.visible = !!params.alert
    if (params.alert) {
      const alertY = wy + (isSea ? 1.88 : 1.72 + Math.sin(params.tSec * 5.2) * 0.09) * scaleBoost
      this.travelerAlertMesh.position.set(wx, alertY, wz)
      this.travelerAlertMesh.rotation.y = params.tSec * 2.6
      this.travelerAlertMesh.scale.setScalar(scaleBoost)
    }

    return { wx, wy, wz, heading }
  }

  /** Water classifier in the same atlas-local coordinates as sampleHeight. */
  isWater(wx: number, wz: number): boolean {
    const x = Math.round(Math.max(0, Math.min(GRID_X, (wx / WORLD_W + 0.5) * GRID_X)))
    const z = Math.round(Math.max(0, Math.min(GRID_Z, (wz / WORLD_H + 0.5) * GRID_Z)))
    return (this.landMask[(z * (GRID_X + 1) + x) * 4] ?? 0) < 128
  }

  private buildOrGetStaticCache(): StaticAtlasCache {
    if (staticAtlasCache) {
      // 若快取在無 DOM 環境（如測試）建立而目前處於瀏覽器，補烘離屏畫布
      if (typeof document !== 'undefined') {
        if (!staticAtlasCache.strategicCanvas) {
          staticAtlasCache.strategicCanvas = createStrategicMapCanvas({
            gridX: GRID_X,
            gridZ: GRID_Z,
            heights: staticAtlasCache.heights,
            baseColors: staticAtlasCache.colors,
            coastField: staticAtlasCache.coastField,
            waterwayField: staticAtlasCache.waterwayField,
            nodes: this.nodes,
            roadPaths: staticAtlasCache.roadPaths,
            maxAniso: this.maxAniso,
          })
        }
        if (!staticAtlasCache.detailBumpCanvas) staticAtlasCache.detailBumpCanvas = createDetailBumpCanvas()
        if (!staticAtlasCache.cloudCanvas) staticAtlasCache.cloudCanvas = createCloudCanvas()
      }
      return staticAtlasCache
    }

    const w = GRID_X + 1
    const h = GRID_Z + 1
    const { heights, colors, landMask: maskBytes, coastField, waterwayField } = createProceduralTerrain(GRID_X, GRID_Z)

    // 聚落基底平整（按聚落 AABB 局部掃描，將 695 萬次全圖遍歷降至 ~3 萬次且重疊取最近聚落 100% 數學等價）
    const sourceHeights = heights.slice()
    const plateaus = this.nodes.map((n) => {
      const cx = Math.max(0, Math.min(GRID_X, Math.round((n.px / 1536) * GRID_X)))
      const cz = Math.max(0, Math.min(GRID_Z, Math.round((n.py / 1024) * GRID_Z)))
      const coreR = 5.4 * n.profile.scale * 0.48
      const fullRadius = 5.4 * n.profile.scale * 0.88
      return {
        wx: n.wx,
        wz: n.wz,
        radius: coreR,
        fullRadius,
        outerR: fullRadius + 1.4,
        outerR2: (fullRadius + 1.4) * (fullRadius + 1.4),
        height: Math.max(0.24, sourceHeights[cz * w + cx] ?? 0.4),
      }
    })

    const closestDist = new Float32Array(w * h)
    closestDist.fill(Infinity)
    const dxStep = WORLD_W / GRID_X
    const dzStep = WORLD_H / GRID_Z
    for (let pi = 0; pi < plateaus.length; pi++) {
      const p = plateaus[pi]!
      const ix0 = Math.max(0, Math.floor((p.wx - p.outerR + WORLD_W * 0.5) / dxStep))
      const ix1 = Math.min(GRID_X, Math.ceil((p.wx + p.outerR + WORLD_W * 0.5) / dxStep))
      const iz0 = Math.max(0, Math.floor((p.wz - p.outerR + WORLD_H * 0.5) / dzStep))
      const iz1 = Math.min(GRID_Z, Math.ceil((p.wz + p.outerR + WORLD_H * 0.5) / dzStep))
      const span = Math.max(1.0, p.outerR - p.radius)
      for (let iz = iz0; iz <= iz1; iz++) {
        const wz = (iz / GRID_Z - 0.5) * WORLD_H
        const dz = wz - p.wz
        const dz2 = dz * dz
        const row = iz * w
        for (let ix = ix0; ix <= ix1; ix++) {
          const idx = row + ix
          if (coastField[idx]! <= 0.0005) continue
          const wx = (ix / GRID_X - 0.5) * WORLD_W
          const dx = wx - p.wx
          const d2 = dx * dx + dz2
          if (d2 >= p.outerR2) continue
          const dist = Math.sqrt(d2)
          if (dist >= closestDist[idx]!) continue
          closestDist[idx] = dist
          const t = Math.max(0, Math.min(1, (dist - p.radius) / span))
          const blend = 1 - t * t * (3 - 2 * t)
          heights[idx] = Math.max(0.14, sourceHeights[idx]! * (1 - blend) + p.height * blend)
        }
      }
    }

    // 同步海陸遮罩（R=陸地遮罩，G=大陸架淺灘強度 0..255，供海洋 Shader 繪製翡翠大陸架與白浪！）
    for (let i = 0; i < heights.length; i++) {
      const isLand = heights[i]! > 0.05
      const shelf = Math.round(Math.max(0, Math.min(1, 1 + coastField[i]! * 14.5)) * 255)
      const p = i * 4
      maskBytes[p] = isLand ? 255 : 0
      maskBytes[p + 1] = shelf
      maskBytes[p + 2] = Math.round(Math.min(1, waterwayField[i]!) * 255)
      maskBytes[p + 3] = 255
    }

    // 預算法線一次快取
    const tmpTerrainGeo = new THREE.PlaneGeometry(WORLD_W, WORLD_H, GRID_X, GRID_Z)
    tmpTerrainGeo.rotateX(-Math.PI / 2)
    const tmpPos = tmpTerrainGeo.attributes.position!
    for (let i = 0; i < tmpPos.count; i++) tmpPos.setY(i, heights[i] ?? 0)
    tmpTerrainGeo.computeVertexNormals()
    const terrainNormals = new Float32Array((tmpTerrainGeo.attributes.normal!.array as Float32Array).slice())
    tmpTerrainGeo.dispose()

    this.heightField = heights
    this.landMask = maskBytes

    const isWater = (wx: number, wz: number) => this.isWater(wx, wz)
    const roads = createWorldRoadMeshes(this.routes, {
      sampleHeight: (x, z) => this.sampleHeight(x, z),
      isWater,
    })

    // 城芯道路平滑抬升並擷取靜態緩衝，供後續開圖直接零重算裝填！
    const roadMeshes: CachedRoadMesh[] = []
    roads.group.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return
      const positions = object.geometry.getAttribute('position')
      const colAttr = object.geometry.getAttribute('color')
      if (!positions || !colAttr) return
      for (let i = 0; i < positions.count; i++) {
        const x = positions.getX(i)
        const z = positions.getZ(i)
        let lift = 0
        for (let pi = 0; pi < plateaus.length; pi++) {
          const p = plateaus[pi]!
          const maxR = p.fullRadius + 1.5
          const dx = x - p.wx
          if (dx > maxR || dx < -maxR) continue
          const dz = z - p.wz
          if (dz > maxR || dz < -maxR) continue
          const d2 = dx * dx + dz * dz
          if (d2 >= maxR * maxR) continue
          const t = Math.max(0, Math.min(1, (maxR - Math.sqrt(d2)) / 2.2))
          const l = 0.08 * t * t * (3 - 2 * t)
          if (l > lift) lift = l
        }
        if (lift > 0) positions.setY(i, positions.getY(i) + lift)
      }
      positions.needsUpdate = true
      object.geometry.computeVertexNormals()
      const mat = object.material as THREE.MeshStandardMaterial
      roadMeshes.push({
        name: object.name,
        roughness: mat.roughness ?? 0.85,
        position: new Float32Array((positions.array as Float32Array).slice()),
        color: new Float32Array((colAttr.array as Float32Array).slice()),
        normal: new Float32Array((object.geometry.getAttribute('normal')!.array as Float32Array).slice()),
      })
    })

    // 內陸聖河與運河跨河石拱橋矩陣
    const riverBridgeFlat: number[] = []
    const roadSurfaceMesh = roadMeshes.find((m) => m.name === 'road-surfaces')
    if (roadSurfaceMesh) {
      const rp = roadSurfaceMesh.position
      const vCount = rp.length / 3
      const pose = new THREE.Object3D()
      let lastBx = 9999
      let lastBz = 9999
      for (let i = 0; i + 5 < vCount; i += 6) {
        const i0 = i * 3
        const i1 = (i + 1) * 3
        const i2 = (i + 2) * 3
        const i4 = (i + 4) * 3
        const mx = (rp[i0]! + rp[i4]!) * 0.5
        const mz = (rp[i0 + 2]! + rp[i4 + 2]!) * 0.5
        const dbx = mx - lastBx
        const dbz = mz - lastBz
        if (dbx * dbx + dbz * dbz < .00001) continue
        const ww = sampleWaterwaysWorld(mx, mz)
        if (ww.river < 0.58 || isWater(mx, mz)) continue
        let nearCity = false
        for (let ni = 0; ni < this.nodes.length; ni++) {
          const n = this.nodes[ni]!
          const ndx = n.wx - mx
          const ndz = n.wz - mz
          if (ndx * ndx + ndz * ndz < 7.84) { nearCity = true; break }
        }
        if (nearCity) continue
        const x0 = (rp[i0]! + rp[i1]!) * 0.5
        const z0 = (rp[i0 + 2]! + rp[i1 + 2]!) * 0.5
        const x1 = (rp[i2]! + rp[i4]!) * 0.5
        const z1 = (rp[i2 + 2]! + rp[i4 + 2]!) * 0.5
        pose.position.set(mx, this.sampleHeight(mx, mz) + 0.16, mz)
        pose.rotation.set(0, -Math.atan2(z1 - z0, x1 - x0), 0)
        pose.scale.set(Math.hypot(x1-x0,z1-z0)+.035, 1, 1)
        pose.updateMatrix()
        pushMat16(riverBridgeFlat, pose.matrix)
        lastBx = mx
        lastBz = mz
      }
    }
    const roadPaths = roads.paths
    const roadEntryAngles = roads.entryAngles
    const unreachableRoads = [...roads.unreachable]
    roads.dispose()

    // 合成戰略地表離屏畫布、微凹凸畫布與雲層畫布（快取跨實例共用）
    const strategicCanvas = createStrategicMapCanvas({
      gridX: GRID_X,
      gridZ: GRID_Z,
      heights,
      baseColors: colors,
      coastField,
      waterwayField,
      nodes: this.nodes,
      roadPaths,
      maxAniso: this.maxAniso,
    })
    const detailBumpCanvas = createDetailBumpCanvas()
    const cloudCanvas = createCloudCanvas()

    // 北境「碎冰北海」立體海面浮冰群矩陣
    const iceFlat: number[] = []
    const icePose = new THREE.Object3D()
    for (let i = 0; i < 360; i++) {
      const iu = 0.03 + hashAtlas(i * 3.1) * 0.78
      const iv = 0.008 + Math.pow(hashAtlas(i * 5.7), 1.5) * 0.145
      const ix = (iu - 0.5) * WORLD_W
      const iz = (iv - 0.5) * WORLD_H
      if (!isWater(ix, iz)) continue
      const s = 0.32 + hashAtlas(i * 7.3) * 0.88
      icePose.position.set(ix, 0.06, iz)
      icePose.rotation.set(0, hashAtlas(i * 11.9) * Math.PI * 2, 0)
      icePose.scale.set(s * (0.8 + hashAtlas(i * 2.3) * 0.7), 0.09 + s * 0.06, s)
      icePose.updateMatrix()
      pushMat16(iceFlat, icePose.matrix)
    }

    // 道路空間桶（使用整數鍵免去 68,000 次字串分配與 GC）
    type Segment = { ax: number; az: number; bx: number; bz: number }
    const roadBuckets = new Map<number, Segment[]>()
    const cell = 4
    const clearance = 1.35
    const clearance2 = clearance * clearance
    const bucketKey = (bx: number, bz: number) => ((bx + 512) << 11) | (bz + 512)
    for (const path of roadPaths.values()) {
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1]!
        const b = path[i]!
        const segment: Segment = { ax: a.x, az: a.z, bx: b.x, bz: b.z }
        const x0 = Math.floor((Math.min(a.x, b.x) - clearance) / cell)
        const x1 = Math.floor((Math.max(a.x, b.x) + clearance) / cell)
        const z0 = Math.floor((Math.min(a.z, b.z) - clearance) / cell)
        const z1 = Math.floor((Math.max(a.z, b.z) + clearance) / cell)
        for (let bx = x0; bx <= x1; bx++) {
          for (let bz = z0; bz <= z1; bz++) {
            const k = bucketKey(bx, bz)
            const bucket = roadBuckets.get(k)
            if (bucket) bucket.push(segment)
            else roadBuckets.set(k, [segment])
          }
        }
      }
    }
    const nearRoad = (x: number, z: number) => {
      const segments = roadBuckets.get(bucketKey(Math.floor(x / cell), Math.floor(z / cell)))
      if (!segments) return false
      for (let si = 0; si < segments.length; si++) {
        const s = segments[si]!
        const dx = s.bx - s.ax
        const dz = s.bz - s.az
        const len2 = dx * dx + dz * dz
        const t = len2 ? Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / len2)) : 0
        const ex = x - s.ax - dx * t
        const ez = z - s.az - dz * t
        if (ex * ex + ez * ez < clearance2) return true
      }
      return false
    }

    // 預展平聚落排斥圈與農田帶（無閉包、無 Math.hypot）
    const nodeClearPre = this.nodes.map((n) => {
      const r = 5.4 * n.profile.scale * 0.65 + 1.0
      return { wx: n.wx, wz: n.wz, r, r2: r * r }
    })
    const farmPre = this.nodes
      .filter(
        (n) =>
          n.category !== 'dungeon' &&
          n.region !== 'north' &&
          n.region !== 'south' &&
          n.region !== 'west' &&
          n.id !== 'canglue' &&
          n.profile.layout !== 'forest_canopy',
      )
      .map((fn) => {
        const r = fn.category === 'capital' ? 10.6 : fn.category === 'city' ? 8.6 : 6.2
        return { wx: fn.wx, wz: fn.wz, r, r2: r * r }
      })

    const pines: number[] = []
    const broadleaf: number[] = []
    const darkWoods: number[] = []
    const mountains: number[] = []
    const snowcaps: number[] = []
    const desertRocks: number[] = []
    const shrubs: number[] = []
    const goldGrass: number[] = []
    const redCrags: number[] = []
    const dummy = new THREE.Object3D()

    // 5. 高密度團簇森林、山脊岩峰、積雪冠與生態植披（先純算術判定群落與機率淘汰 ~80%，命中再檢聚落／道路／水系！）
    for (let i = 0; i < 68000; i++) {
      const u = hashAtlas(i * 2)
      const v = hashAtlas(i * 2 + 1)
      const x = (u - 0.5) * WORLD_W
      const z = (v - 0.5) * WORLD_H
      if (isWater(x, z)) continue

      const y = this.sampleHeight(x, z)
      const forest =
        (u < 0.335 && v > 0.23 && v < 0.66) ||
        (u > 0.78 && v > 0.27 && v < 0.76) ||
        (u > 0.515 && u < 0.596 && v > 0.32 && v < 0.50)
      const skullIsleZone = u > 0.618 && u < 0.682 && v > 0.195 && v < 0.285
      const north = u < 0.52 && v < 0.26
      const desert = u < 0.125 && v > 0.26 && v < 0.74
      const volcanic = (u < 0.43 && v > 0.66) || skullIsleZone
      const steppe = u > 0.78 && v < 0.38
      const clump = Math.sin(x * 0.18 + Math.cos(z * 0.15) * 1.6) + Math.cos(z * 0.21 - x * 0.09)

      let target: number[] | null = null
      let sx = 1
      let sy = 1
      let sz = 1

      if (north && y > 2.15 && hashAtlas(i + 100) < 0.22) {
        target = mountains
        sx = sz = 1.09 + hashAtlas(i + 3000) * 1.58
        sy = 1.25 + hashAtlas(i + 4000) * 2.65
      } else if (skullIsleZone && hashAtlas(i + 180) < 0.34) {
        target = redCrags
        sx = 0.34 + hashAtlas(i + 3000) * 0.66
        sz = sx * 0.85
        sy = 0.58 + hashAtlas(i + 4000) * 1.22
      } else if (forest && clump > -0.62 && hashAtlas(i + 900) < 0.68) {
        const pick = hashAtlas(i + 1100)
        target = pick < 0.42 ? pines : pick < 0.76 ? broadleaf : darkWoods
        sx = sz = 0.46 + hashAtlas(i + 3000) * 0.37
        sy = 0.53 + hashAtlas(i + 4000) * 0.54
      } else if (volcanic && hashAtlas(i + 200) < 0.18) {
        target = redCrags
        sx = 0.36 + hashAtlas(i + 3000) * 0.72
        sz = sx * 0.82
        sy = 0.58 + hashAtlas(i + 4000) * 1.32
      } else if (desert && hashAtlas(i + 210) < 0.14) {
        target = desertRocks
        sx = 0.32 + hashAtlas(i + 3000) * 0.85
        sz = sx * 0.8
        sy = 0.32 + hashAtlas(i + 4000) * 0.85
      } else if (steppe && clump > -0.2 && hashAtlas(i + 320) < 0.18) {
        target = goldGrass
        sx = sz = 0.18 + hashAtlas(i + 500) * 0.2
        sy = 0.2
      } else if (!north && !desert && clump > 0.36 && hashAtlas(i + 400) < 0.17) {
        target = hashAtlas(i + 410) < 0.52 ? pines : shrubs
        sx = sz = 0.34 + hashAtlas(i + 500) * 0.32
        sy = 0.29 + hashAtlas(i + 600) * 0.26
      }
      if (!target) continue

      let blockedByCity = false
      for (let ni = 0; ni < nodeClearPre.length; ni++) {
        const nc = nodeClearPre[ni]!
        const dx = nc.wx - x
        if (dx > nc.r || dx < -nc.r) continue
        const dz = nc.wz - z
        if (dz > nc.r || dz < -nc.r) continue
        if (dx * dx + dz * dz < nc.r2) { blockedByCity = true; break }
      }
      if (blockedByCity) continue
      if (nearRoad(x, z)) continue
      if (sampleWaterwaysWorld(x, z).inlandWater > 0.28) continue

      if (hashAtlas(i + 555) > 0.06) {
        let inFarmlandBelt = false
        for (let fi = 0; fi < farmPre.length; fi++) {
          const fn = farmPre[fi]!
          const dx = fn.wx - x
          if (dx > fn.r || dx < -fn.r) continue
          const dz = fn.wz - z
          if (dz > fn.r || dz < -fn.r) continue
          if (dx * dx + dz * dz < fn.r2) { inFarmlandBelt = true; break }
        }
        if (inFarmlandBelt) continue
      }

      dummy.position.set(x, y + sy * 0.42, z)
      dummy.scale.set(sx, sy, sz)
      dummy.rotation.set(0, hashAtlas(i + 7000) * Math.PI * 2, 0)
      dummy.updateMatrix()
      pushMat16(target === mountains && sy > 2.05 ? snowcaps : target, dummy.matrix)

    }

    // Bake contact shadows into the cached surface, avoiding extra draw calls.
    const ground = strategicCanvas?.getContext('2d')
    if (ground && strategicCanvas) {
      const scale = strategicCanvas.width / WORLD_W
      ground.save()
      ground.translate(strategicCanvas.width/2, strategicCanvas.height/2)
      ground.scale(scale,scale)
      for (const layer of [pines,broadleaf,darkWoods,shrubs,mountains,snowcaps,redCrags]) {
        for (let k=0;k<layer.length;k+=16) {
          const r = Math.hypot(layer[k]!,layer[k+2]!)
          ground.save()
          ground.translate(layer[k+12]!,layer[k+14]!)
          ground.rotate(.6)
          ground.scale(r*1.65,r*.92)
          const shade=ground.createRadialGradient(0,0,0,.29,0,1)
          shade.addColorStop(0,'rgba(12,18,8,.68)')
          shade.addColorStop(.52,'rgba(23,23,9,.35)')
          shade.addColorStop(1,'rgba(28,22,9,0)')
          ground.fillStyle=shade
          ground.fillRect(-1,-1,2.4,2)
          ground.restore()
        }
      }
      ground.restore()
    }

    // 6. L2 區域級郊野人文細化層靜態矩陣烘焙
    const countryside = this.computeCountrysideMatrices(roadPaths, isWater, nearRoad)

    staticAtlasCache = {
      heights,
      colors,
      landMask: maskBytes,
      coastField,
      waterwayField,
      terrainNormals,
      roadPaths,
      roadEntryAngles,
      unreachableRoads,
      roadMeshes,
      riverBridgeMatrices: new Float32Array(riverBridgeFlat),
      iceMatrices: new Float32Array(iceFlat),
      vegLayers: {
        pines: new Float32Array(pines),
        broadleaf: new Float32Array(broadleaf),
        darkWoods: new Float32Array(darkWoods),
        mountains: new Float32Array(mountains),
        snowcaps: new Float32Array(snowcaps),
        desertRocks: new Float32Array(desertRocks),
        shrubs: new Float32Array(shrubs),
        goldGrass: new Float32Array(goldGrass),
        redCrags: new Float32Array(redCrags),
      },
      countrysideLayers: countryside.layers,
      windmillSailCenters: countryside.windmillSailCenters,
      strategicCanvas,
      detailBumpCanvas,
      cloudCanvas,
    }
    return staticAtlasCache
  }

  private buildTerrain() {
    const w = GRID_X + 1
    const h = GRID_Z + 1
    const cache = this.buildOrGetStaticCache()

    this.heightField = cache.heights
    this.landMask = cache.landMask
    this.roadPaths = cache.roadPaths
    this.roadEntryAngles = cache.roadEntryAngles
    this.unreachableRoads.push(...cache.unreachableRoads)

    // 重建帶本實例 uCityRoadClip uniform 的道路網格（共用靜態 Float32Array，毫秒級完成！）
    const roadsGroup = new THREE.Group()
    roadsGroup.name = 'world-roads'
    for (const rm of cache.roadMeshes) {
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.BufferAttribute(rm.position, 3))
      geo.setAttribute('color', new THREE.BufferAttribute(rm.color, 3))
      geo.setAttribute('normal', new THREE.BufferAttribute(rm.normal, 3))
      const mat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: rm.roughness,
        metalness: 0.04,
        side: THREE.DoubleSide,
      })
      mat.onBeforeCompile = (shader: THREE.WebGLProgramParametersWithUniforms) => {
        shader.uniforms.uCityRoadClip = this.roadClip
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec2 vAtlasRoadPos;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAtlasRoadPos = position.xz;')
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec2 vAtlasRoadPos;\nuniform vec4 uCityRoadClip;')
          .replace(
            '#include <clipping_planes_fragment>',
            '#include <clipping_planes_fragment>\nif (uCityRoadClip.z > 0.0 && distance(vAtlasRoadPos, uCityRoadClip.xy) < uCityRoadClip.z) discard;',
          )
      }
      mat.customProgramCacheKey = () => 'atlas-city-road-clip-v2'
      const mesh = new THREE.Mesh(geo, mat)
      mesh.name = rm.name
      mesh.receiveShadow = true
      roadsGroup.add(mesh)
      this.disposables.push(geo, mat)
    }
    this.routeLinesGroup.add(roadsGroup)

    // 貼圖：包裝模組快取的離屏 Canvas，標記 preserveCanvas 以免 disposeTexture 清空靜態快取
    let strategicTex: THREE.CanvasTexture | null = null
    if (cache.strategicCanvas) {
      strategicTex = new THREE.CanvasTexture(cache.strategicCanvas)
      strategicTex.colorSpace = THREE.SRGBColorSpace
      strategicTex.anisotropy = Math.min(16, this.maxAniso)
      strategicTex.minFilter = THREE.LinearMipmapLinearFilter
      strategicTex.magFilter = THREE.LinearFilter
      strategicTex.generateMipmaps = true
      strategicTex.userData = { preserveCanvas: true }
      this.disposables.push(strategicTex)
    }

    let detailBump: THREE.CanvasTexture | null = null
    if (cache.detailBumpCanvas) {
      detailBump = new THREE.CanvasTexture(cache.detailBumpCanvas)
      detailBump.wrapS = detailBump.wrapT = THREE.RepeatWrapping
      detailBump.repeat.set(96, 64)
      detailBump.anisotropy = Math.min(8, this.maxAniso)
      detailBump.userData = { preserveCanvas: true }
      this.disposables.push(detailBump)
    }

    const landMaskTex = new THREE.DataTexture(cache.landMask, w, h, THREE.RGBAFormat)
    landMaskTex.flipY = true
    landMaskTex.magFilter = THREE.LinearFilter
    landMaskTex.minFilter = THREE.LinearFilter
    landMaskTex.needsUpdate = true
    this.disposables.push(landMaskTex)

    const terrainGeo = new THREE.PlaneGeometry(WORLD_W, WORLD_H, GRID_X, GRID_Z)
    terrainGeo.rotateX(-Math.PI / 2)
    const posAttr = terrainGeo.attributes.position!
    const heights = cache.heights
    for (let i = 0; i < posAttr.count; i++) posAttr.setY(i, heights[i] ?? 0)
    if (!strategicTex) {
      terrainGeo.setAttribute('color', new THREE.BufferAttribute(cache.colors, 3))
    }
    terrainGeo.setAttribute('normal', new THREE.BufferAttribute(cache.terrainNormals, 3))

    terrainGeo.setAttribute('riverWeight',new THREE.BufferAttribute(cache.waterwayField,1))
    const terrainMat = new THREE.MeshStandardMaterial({
      ...(strategicTex ? { map: strategicTex } : { vertexColors: true }),
      ...(detailBump ? { bumpMap: detailBump, bumpScale: 0.12 } : {}),
      roughness: 0.86,
      metalness: 0.04,
    })
    terrainMat.onBeforeCompile = (shader: THREE.WebGLProgramParametersWithUniforms) => {
      shader.uniforms.uDetailBoost = this.terrainDetailBoost
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float riverWeight; varying float vRiver; varying vec3 vTerrainLocalPos;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTerrainLocalPos = position; vRiver=riverWeight;')
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
varying vec3 vTerrainLocalPos;
varying float vRiver;
uniform float uDetailBoost;
float terrainDetHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float terrainDetNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(terrainDetHash(i), terrainDetHash(i + vec2(1.0, 0.0)), u.x),
    mix(terrainDetHash(i + vec2(0.0, 1.0)), terrainDetHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}`,
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
vec2 p = vTerrainLocalPos.xz;
float footprint = max(length(dFdx(p)),length(dFdy(p)));
float nearDetail = (1.0-smoothstep(.04,.38,footprint)) * (.55+.45*uDetailBoost);
if (vTerrainLocalPos.y > .05 && nearDetail > .001) {
  float broken=terrainDetNoise(p*2.7);
  vec2 drift=vec2(broken,terrainDetNoise(p*1.6+13.1));
  float grit=terrainDetNoise(p*9.2+drift*2.3);
  float grass=terrainDetNoise(p*vec2(24.,8.)+drift*5.);
  float fine=1.-smoothstep(.012,.07,footprint);
  float soil=(broken-.5)*.29+(grit-.5)*.36+(grass-.5)*.48*fine;
  float green=smoothstep(-.022,.054,diffuseColor.g-diffuseColor.r);
  vec3 earth=diffuseColor.rgb*(1.+soil)*mix(vec3(1.),vec3(.83,1.06,.91),green);
  earth+=vec3(.051,.047,.023)*smoothstep(.69,.92,grass)*fine;
  float water=smoothstep(.34,.47,vRiver+.055*(broken-.5));
  float ripples=terrainDetNoise(p*vec2(3.,19.)+drift*1.7);
  vec3 stream=diffuseColor.rgb*vec3(.72,1.06,1.21)*(1.+(ripples-.5)*.36);
  stream+=vec3(.15,.23,.24)*smoothstep(.75,.94,ripples)*fine;
  diffuseColor.rgb=mix(diffuseColor.rgb,mix(earth,stream,water),nearDetail);
}`,
        )
    }
    terrainMat.customProgramCacheKey = () => 'atlas-terrain-multiscale-detail-v2'
    this.disposables.push(terrainGeo, terrainMat)
    const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat)
    terrainMesh.receiveShadow = true
    this.root.add(terrainMesh)

    // 2. 寫實分形海浪＋斑駁礁盤淺灘＋細碎拍岸白沫 GLSL 水體 Shader
    this.waterUniforms = {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.4, 0.85, 0.45).normalize() },
    }
    const waterGeo = new THREE.PlaneGeometry(WORLD_W, WORLD_H, 1, 1)
    waterGeo.rotateX(-Math.PI / 2)
    const waterMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: this.waterUniforms.uTime,
        uSunDir: this.waterUniforms.uSunDir,
        uLandMask: { value: landMaskTex },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vLocalPos;
        void main() {
          vUv = uv;
          vLocalPos = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform sampler2D uLandMask;
        varying vec2 vUv;
        varying vec3 vLocalPos;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        float vnoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }
        float seaFbm(vec2 p) {
          float v = 0.0;
          v += 0.52 * vnoise(p);
          v += 0.30 * vnoise(p * 2.13 + vec2(3.7, -1.9));
          v += 0.18 * vnoise(p * 4.41 - vec2(2.1, 5.3));
          return v;
        }

        void main() {
          vec4 maskSample = texture2D(uLandMask, vUv);
          float land = maskSample.r;
          float shelf = maskSample.g;
          vec2 texel = vec2(1.0 / 481.0, 1.0 / 321.0);
          float nearLand = max(
            max(texture2D(uLandMask, vUv + vec2(texel.x * 1.3, 0.0)).r, texture2D(uLandMask, vUv - vec2(texel.x * 1.3, 0.0)).r),
            max(texture2D(uLandMask, vUv + vec2(0.0, texel.y * 1.3)).r, texture2D(uLandMask, vUv - vec2(0.0, texel.y * 1.3)).r)
          );
          if (land > 0.65) discard;

          vec2 wp = vLocalPos.xz;
          float swell = seaFbm(wp * 0.28 + vec2(uTime * 0.12, -uTime * 0.09));
          float chop = seaFbm(wp * 1.35 - vec2(uTime * 0.28, uTime * 0.21));
          float w = (swell - 0.5) * 1.3 + (chop - 0.5) * 0.7;

          vec3 abyssCol = vec3(0.024, 0.095, 0.175);
          vec3 midSeaCol = vec3(0.048, 0.185, 0.295);
          vec3 reefCol = vec3(0.115, 0.345, 0.415);

          float warpedShelf = clamp(shelf + (swell - 0.5) * 0.22, 0.0, 1.0);
          vec3 col = mix(abyssCol, midSeaCol, smoothstep(0.05, 0.62, warpedShelf));
          col = mix(col, reefCol, smoothstep(0.58, 0.98, warpedShelf) * (0.55 + chop * 0.35));

          vec2 edgeDist = abs(vUv - 0.5) * 2.0;
          float vig = smoothstep(0.74, 1.02, max(edgeDist.x, edgeDist.y));
          col *= (1.0 - vig * 0.30);

          float glint = pow(clamp(0.5 + w * 0.65, 0.0, 1.0), 10.0) * 0.32;
          col += vec3(0.82, 0.91, 0.98) * glint;

          float surfNoise = vnoise(wp * 3.8 + vec2(uTime * 0.7, -uTime * 0.5));
          float foamMask = smoothstep(0.32, 0.78, nearLand) * (1.0 - land) * smoothstep(0.36, 0.78, surfNoise);
          col = mix(col, vec3(0.86, 0.91, 0.93), foamMask * 0.68);

          float alpha = (1.0 - smoothstep(0.20, 0.65, land)) * 0.88;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    })
    this.disposables.push(waterGeo, waterMat)
    const waterMesh = new THREE.Mesh(waterGeo, waterMat)
    waterMesh.position.y = 0.05
    this.root.add(waterMesh)

    // 北境浮冰群（從快取直接裝填）
    const tmpMat = new THREE.Matrix4()
    const iceCount = cache.iceMatrices.length / 16
    if (iceCount > 0) {
      const iceGeo = new THREE.CylinderGeometry(0.5, 0.58, 1, 6)
      const iceMat = new THREE.MeshStandardMaterial({ color: '#e6f1f6', roughness: 0.55, metalness: 0.05 })
      const iceMesh = new THREE.InstancedMesh(iceGeo, iceMat, iceCount)
      for (let i = 0; i < iceCount; i++) {
        tmpMat.fromArray(cache.iceMatrices, i * 16)
        iceMesh.setMatrixAt(i, tmpMat)
      }
      iceMesh.instanceMatrix.needsUpdate = true
      this.disposables.push(iceGeo, iceMat, iceMesh)
      this.root.add(iceMesh)
    }

    // 海路／潛航／地下秘徑虛線
    for (const r of this.routes) {
      const isSea = r.mode === 'sea' || r.mode === 'dive'
      if (!isSea && r.mode !== 'underground') continue
      const pts: THREE.Vector3[] = []
      const steps = 24
      for (let i = 0; i <= steps; i++) {
        const t = i / steps
        const wx = r.a.wx + (r.b.wx - r.a.wx) * t
        const wz = r.a.wz + (r.b.wz - r.a.wz) * t
        const arc = isSea ? Math.sin(t * Math.PI) * 0.72 : 0
        const wy = Math.max(0.12, this.sampleHeight(wx, wz)) + 0.18 + arc
        pts.push(new THREE.Vector3(wx, wy, wz))
      }
      const lineGeo = new THREE.BufferGeometry().setFromPoints(pts)
      const lineMat = new THREE.LineDashedMaterial({
        color: isSea ? '#8ad8f0' : '#c9aa76',
        dashSize: isSea ? 1.3 : 0.8,
        gapSize: isSea ? 0.85 : 0.55,
        transparent: true,
        opacity: isSea ? 0.62 : 0.45,
      })
      const line = new THREE.Line(lineGeo, lineMat)
      line.computeLineDistances()
      this.disposables.push(lineGeo, lineMat)
      this.routeLinesGroup.add(line)
    }

    // 跨河石拱橋（從快取直接裝填）
    const bridgeCount = cache.riverBridgeMatrices.length / 16
    if (bridgeCount > 0) {
      const geo = viaduct()
      const mat = new THREE.MeshStandardMaterial({ vertexColors:true, roughness: 0.89 })
      const mesh = new THREE.InstancedMesh(geo, mat, bridgeCount)
      for (let i = 0; i < bridgeCount; i++) {
        tmpMat.fromArray(cache.riverBridgeMatrices, i * 16)
        mesh.setMatrixAt(i, tmpMat)
      }
      mesh.instanceMatrix.needsUpdate = true
      roadsGroup.add(mesh)
      this.disposables.push(mesh, geo, mat)
    }

    // 4. 全圖常駐精緻微縮聚落與遺跡；靠近時無縫切換至百棟建築級 L3 沙盤
    for (const n of this.nodes) {
      const pin = createPinModel(n)
      const pinResources = new Set<THREE.BufferGeometry | THREE.Material>()
      pin.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return
        if (object instanceof THREE.InstancedMesh) this.disposables.push(object)
        pinResources.add(object.geometry)
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
          pinResources.add(material)
        }
      })
      this.disposables.push(...pinResources)
      pin.position.set(n.wx, Math.max(0.12, this.sampleHeight(n.wx, n.wz)), n.wz)
      this.pinMeshes.set(n.id, pin)
      this.root.add(pin)
    }

    // 5. 高密度團簇森林、山脊岩峰、積雪冠與生態植披（從扁平矩陣快取瞬間裝填）
    const varCol = new THREE.Color()
    const addInstancesFlat = (
      matrices: Float32Array,
      geometry: THREE.BufferGeometry,
      hex: string,
      roughness = 0.92,
      colorSpread = 0.08,
      host: THREE.Group = this.root,
    ) => {
      const count = matrices.length / 16
      if (!count) {
        geometry.dispose()
        return
      }
      const material = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness, vertexColors: geometry.hasAttribute('color') })
      // Spatial buckets let the renderer cull distant forests using its camera frustum.
      const batches=new Map<number,number[]>()
      for(let i=0;i<count;i++){
        const key=geometry.hasAttribute('color')
          ? Math.floor(matrices[i*16+12]!/80)+16*Math.floor(matrices[i*16+14]!/80)
          : 0
        let bucket=batches.get(key)
        if(!bucket) { bucket=[]; batches.set(key,bucket) }
        bucket.push(i)
      }
      this.disposables.push(geometry,material)
      for(const indices of batches.values()){
        const mesh=new THREE.InstancedMesh(geometry,material,indices.length)
        indices.forEach((i,j)=>{
          tmpMat.fromArray(matrices,i*16)
          mesh.setMatrixAt(j,tmpMat)
          varCol.set(hex).offsetHSL(
            (hashAtlas(i*17+3)-.5)*.04,
            (hashAtlas(i*23+9)-.5)*.08,
            (hashAtlas(i*31+5)-.5)*colorSpread,
          )
          mesh.setColorAt(j,varCol)
        })
        mesh.computeBoundingSphere()
        this.disposables.push(mesh)
        host.add(mesh)
      }
    }

    addInstancesFlat(cache.vegLayers.pines, woodland('pine'), '#f2f2ec', .94, .095)
    addInstancesFlat(cache.vegLayers.broadleaf, woodland('oak'), '#f2f2ec', .94, .095)
    addInstancesFlat(cache.vegLayers.darkWoods, woodland('cedar'), '#f2f2ec', .94, .095)
    addInstancesFlat(cache.vegLayers.mountains, crag(false), '#f2f2ec', .94, .095)
    addInstancesFlat(cache.vegLayers.snowcaps, crag(true), '#f2f2ec', .94, .095)
    addInstancesFlat(cache.vegLayers.desertRocks, new THREE.DodecahedronGeometry(0.65, 0), '#7a5d44', 0.95, 0.08)
    addInstancesFlat(cache.vegLayers.shrubs, woodland('shrub'), '#f2f2ec', .94, .095)
    addInstancesFlat(cache.vegLayers.goldGrass, new THREE.DodecahedronGeometry(0.5, 0), '#827548', 0.94, 0.08)
    addInstancesFlat(cache.vegLayers.redCrags, crag(false,true), '#f2f2ec', .94, .095)

    // 6. L2 區域級郊野人文細化層（從快取瞬間裝填）
    const cs = cache.countrysideLayers
    addInstancesFlat(cs.wall, cottage(), '#f1e8d9', 0.88, 0.06, this.l2CountrysideGroup)
    addInstancesFlat(cs.roof, new THREE.ConeGeometry(0.76, 1, 4), '#9e543a', 0.86, 0.10, this.l2CountrysideGroup)
    addInstancesFlat(cs.tower, new THREE.CylinderGeometry(0.82, 1.0, 1, 8), '#9c9589', 0.90, 0.05, this.l2CountrysideGroup)
    addInstancesFlat(cs.towerCap, new THREE.ConeGeometry(1.0, 1, 8), '#475e75', 0.84, 0.06, this.l2CountrysideGroup)
    addInstancesFlat(cs.haystack, new THREE.DodecahedronGeometry(0.9, 0), '#bfa458', 0.94, 0.06, this.l2CountrysideGroup)
    addInstancesFlat(cs.millBody, new THREE.CylinderGeometry(0.72, 1.0, 1, 10), '#e6dfd0', 0.85, 0.04, this.l2CountrysideGroup)
    addInstancesFlat(cs.millCap, new THREE.ConeGeometry(0.95, 1, 10), '#6d503a', 0.86, 0.05, this.l2CountrysideGroup)

    this.windmillSailCenters = cache.windmillSailCenters.map((c) => ({ ...c }))
    if (this.windmillSailCenters.length) {
      const sailGeo = new THREE.BoxGeometry(0.78, 0.08, 0.025)
      const sailMat = new THREE.MeshStandardMaterial({ color: '#f4efe2', roughness: 0.78 })
      const totalBars = this.windmillSailCenters.length * 2
      this.windmillSailMesh = new THREE.InstancedMesh(sailGeo, sailMat, totalBars)
      this.disposables.push(sailGeo, sailMat, this.windmillSailMesh)
      this.l2CountrysideGroup.add(this.windmillSailMesh)
    }

    // 6.5 國境線改為懶載入：預設不顯示時啟動 0 開銷，切換開啟國境線時才即時建立

    // 7. 漂浮高山體積雲層（包裝快取離屏雲層畫布）
    if (cache.cloudCanvas) {
      const cloudTex = new THREE.CanvasTexture(cache.cloudCanvas)
      cloudTex.colorSpace = THREE.SRGBColorSpace
      cloudTex.userData = { preserveCanvas: true }
      this.disposables.push(cloudTex)
      for (let i = 0; i < 38; i++) {
        const mat = new THREE.MeshBasicMaterial({ map: cloudTex, transparent: true, opacity: 0.42, depthWrite: false })
        const sz = 24 + (i % 5) * 9.5
        const geo = new THREE.PlaneGeometry(sz, sz * 0.64)
        this.disposables.push(geo, mat)
        const mesh = new THREE.Mesh(geo, mat)
        mesh.rotation.x = -Math.PI / 2
        const cx = i < 20 ? (-0.42 + (i / 19) * 0.82) * WORLD_W : ((i * 119.7) % WORLD_W) - WORLD_W / 2
        const cz = i < 20 ? (-0.43 + (i % 3) * 0.048) * WORLD_H : ((i * 153.7) % WORLD_H) - WORLD_H / 2
        mesh.position.set(cx, 14.2 + (i % 4) * 2.4, cz)
        mesh.userData = { speed: 0.65 + (i % 5) * 0.28, baseOpacity: i < 20 ? 0.52 : 0.26 + (i % 3) * 0.08 }
        this.cloudGroup.add(mesh)
      }
    }
  }

  /** 構建 L2 區域級曠野細節靜態矩陣（快取一次供所有世界地圖實例共用） */
  private computeCountrysideMatrices(
    roadPaths: ReadonlyMap<string, readonly Readonly<{ x: number; z: number }>[]>,
    isWater: (x: number, z: number) => boolean,
    nearRoad: (x: number, z: number) => boolean,
  ): {
    layers: StaticAtlasCache['countrysideLayers']
    windmillSailCenters: WindmillSailCenter[]
  } {
    const wallMats: number[] = []
    const roofMats: number[] = []
    const towerMats: number[] = []
    const towerCapMats: number[] = []
    const haystackMats: number[] = []
    const millBodyMats: number[] = []
    const millCapMats: number[] = []
    const windmillSailCenters: WindmillSailCenter[] = []
    const placed: { x: number; z: number }[] = []
    const p = new THREE.Object3D()

    const farFromCities = (x: number, z: number, minDist: number) => {
      const minD2 = minDist * minDist
      for (let i = 0; i < this.nodes.length; i++) {
        const n = this.nodes[i]!
        const dx = n.wx - x
        const dz = n.wz - z
        if (dx * dx + dz * dz < minD2) return false
      }
      for (let i = 0; i < placed.length; i++) {
        const q = placed[i]!
        const dx = q.x - x
        const dz = q.z - z
        if (dx * dx + dz * dz < 110.25) return false // 10.5^2
      }
      return true
    }

    // A. 沿長途官道每隔約 15 單位自動生成「官道驛站＋馬廄＋路旁警戒哨塔」
    let roadIdx = 0
    for (const path of roadPaths.values()) {
      roadIdx++
      if (path.length < 6) continue
      let accum = 4.0
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1]!
        const b = path[i]!
        const seg = Math.hypot(b.x - a.x, b.z - a.z)
        accum += seg
        if (accum < 15.0) continue
        accum = 0
        const tx = (b.x - a.x) / (seg || 1)
        const tz = (b.z - a.z) / (seg || 1)
        const side = (roadIdx + i) % 2 === 0 ? 1 : -1
        const ix = b.x - tz * 1.15 * side
        const iz = b.z + tx * 1.15 * side
        if (isWater(ix, iz) || sampleWaterwaysWorld(ix, iz).inlandWater > 0.22) continue
        if (!farFromCities(ix, iz, 9.5)) continue
        const iy = this.sampleHeight(ix, iz)
        if (iy <= 0.16 || iy > 2.6) continue
        placed.push({ x: ix, z: iz })

        const yaw = -Math.atan2(tz, tx)
        // 驛站主樓
        p.position.set(ix, iy + 0.14, iz)
        p.rotation.set(0, yaw, 0)
        p.scale.set(0.42, 0.28, 0.28)
        p.updateMatrix()
        pushMat16(wallMats, p.matrix)

        p.position.set(ix, iy + 0.34, iz)
        p.rotation.set(0, yaw + Math.PI * 0.25, 0)
        p.scale.set(0.46, 0.22, 0.32)
        p.updateMatrix()
        pushMat16(roofMats, p.matrix)

        // 側廂馬廄
        const sx = ix + tx * 0.44 - tz * 0.16 * side
        const sz = iz + tz * 0.44 + tx * 0.16 * side
        const sy = this.sampleHeight(sx, sz)
        p.position.set(sx, sy + 0.10, sz)
        p.rotation.set(0, yaw + 0.3, 0)
        p.scale.set(0.26, 0.19, 0.22)
        p.updateMatrix()
        pushMat16(wallMats, p.matrix)

        p.position.set(sx, sy + 0.24, sz)
        p.rotation.set(0, yaw + 0.3 + Math.PI * 0.25, 0)
        p.scale.set(0.29, 0.16, 0.25)
        p.updateMatrix()
        pushMat16(roofMats, p.matrix)

        // 路對面石砌警戒哨塔
        const wx = b.x + tz * 1.05 * side
        const wz = b.z - tx * 1.05 * side
        if (!isWater(wx, wz)) {
          const wy = this.sampleHeight(wx, wz)
          p.position.set(wx, wy + 0.28, wz)
          p.rotation.set(0, yaw, 0)
          p.scale.set(0.18, 0.56, 0.18)
          p.updateMatrix()
          pushMat16(towerMats, p.matrix)

          p.position.set(wx, wy + 0.64, wz)
          p.scale.set(0.23, 0.22, 0.23)
          p.updateMatrix()
          pushMat16(towerCapMats, p.matrix)
        }
      }
    }

    // B. 內陸河谷與平原鄉野農莊、金黃草垛與白翼旋轉風車
    for (let i = 0; i < 950; i++) {
      const u = 0.18 + hashAtlas(i * 5 + 11) * 0.78
      const v = 0.22 + hashAtlas(i * 5 + 23) * 0.56
      const inCentralBasin = u > 0.22 && u < 0.47 && v > 0.24 && v < 0.58
      const inYanhuaBasin = u > 0.82 && u < 0.96 && v > 0.44 && v < 0.74
      if (!inCentralBasin && !inYanhuaBasin) continue
      const x = (u - 0.5) * WORLD_W
      const z = (v - 0.5) * WORLD_H
      if (isWater(x, z) || nearRoad(x, z)) continue
      const ww = sampleWaterwaysWorld(x, z)
      if (ww.inlandWater > 0.22) continue
      if (!farFromCities(x, z, 10.2)) continue
      const y = this.sampleHeight(x, z)
      if (y <= 0.18 || y > 1.25) continue
      placed.push({ x, z })

      const baseYaw = hashAtlas(i * 13 + 7) * Math.PI * 2
      const houseN = 2 + (i % 2)
      for (let h = 0; h < houseN; h++) {
        const ang = baseYaw + h * 2.1
        const rad = h === 0 ? 0 : 0.46 + (h % 2) * 0.22
        const hx = x + Math.cos(ang) * rad
        const hz = z + Math.sin(ang) * rad
        if (isWater(hx, hz)) continue
        const hy = this.sampleHeight(hx, hz)
        p.position.set(hx, hy + 0.11, hz)
        p.rotation.set(0, ang, 0)
        p.scale.set(0.28, 0.21, 0.22)
        p.updateMatrix()
        pushMat16(wallMats, p.matrix)

        p.position.set(hx, hy + 0.26, hz)
        p.rotation.set(0, ang + Math.PI * 0.25, 0)
        p.scale.set(0.31, 0.18, 0.25)
        p.updateMatrix()
        pushMat16(roofMats, p.matrix)
      }

      for (let k = 0; k < 2; k++) {
        const ka = baseYaw - 1.1 - k * 0.85
        const kx = x + Math.cos(ka) * 0.68
        const kz = z + Math.sin(ka) * 0.68
        if (isWater(kx, kz)) continue
        p.position.set(kx, this.sampleHeight(kx, kz) + 0.08, kz)
        p.rotation.set(0, ka, 0)
        p.scale.set(0.16, 0.15, 0.16)
        p.updateMatrix()
        pushMat16(haystackMats, p.matrix)
      }

      if (windmillSailCenters.length < 22 && i % 2 === 0) {
        const mx = x + Math.cos(baseYaw + 1.2) * 0.82
        const mz = z + Math.sin(baseYaw + 1.2) * 0.82
        if (!isWater(mx, mz)) {
          const my = this.sampleHeight(mx, mz)
          const millYaw = baseYaw * 0.5
          p.position.set(mx, my + 0.34, mz)
          p.rotation.set(0, millYaw, 0)
          p.scale.set(0.22, 0.68, 0.22)
          p.updateMatrix()
          pushMat16(millBodyMats, p.matrix)

          p.position.set(mx, my + 0.76, mz)
          p.scale.set(0.25, 0.22, 0.25)
          p.updateMatrix()
          pushMat16(millCapMats, p.matrix)

          windmillSailCenters.push({
            x: mx + Math.sin(millYaw) * 0.15,
            y: my + 0.58,
            z: mz + Math.cos(millYaw) * 0.15,
            yaw: millYaw,
            phase: hashAtlas(i * 29) * Math.PI * 2,
          })
        }
      }
    }

    return {
      layers: {
        wall: new Float32Array(wallMats),
        roof: new Float32Array(roofMats),
        tower: new Float32Array(towerMats),
        towerCap: new Float32Array(towerCapMats),
        haystack: new Float32Array(haystackMats),
        millBody: new Float32Array(millBodyMats),
        millCap: new Float32Array(millCapMats),
      },
      windmillSailCenters,
    }
  }

  setRoutesVisible(on: boolean) {
    this.routeLinesGroup.visible = on
  }

  setBordersVisible(on: boolean) {
    this.bordersVisible = on
    if (on && !this.borderVisuals) {
      this.borderVisuals = createWorldBorderMeshes((wx, wz) => this.sampleHeight(wx, wz))
      this.root.add(this.borderVisuals.group)
      this.disposables.push(this.borderVisuals)
    }
    this.borderVisuals?.setOpacityFactor(on ? 1 : 0)
  }

  setHighlightPath(path: Path | null) {
    while (this.highlightRouteGroup.children.length) {
      const ch = this.highlightRouteGroup.children.pop()!
      if (ch instanceof THREE.Mesh) {
        ch.geometry.dispose()
        if (Array.isArray(ch.material)) ch.material.forEach((m) => m.dispose())
        else ch.material.dispose()
      }
    }
    if (!path || !path.legs.length) return
    for (const leg of path.legs) {
      const a = this.nodeMap.get(leg.from)
      const b = this.nodeMap.get(leg.to)
      if (!a || !b) continue
      const pts: THREE.Vector3[] = []
      const steps = 36
      const isSea = leg.mode === 'sea' || leg.mode === 'dive'
      for (let i = 0; i <= steps; i++) {
        const t = i / steps
        const roadSample = !isSea ? this.sampleRoad(leg.from, leg.to, t) : null
        if (roadSample) {
          pts.push(new THREE.Vector3(roadSample.x, roadSample.y + 0.12, roadSample.z))
        } else {
          const wx = a.wx + (b.wx - a.wx) * t
          const wz = a.wz + (b.wz - a.wz) * t
          const arc = isSea ? Math.sin(t * Math.PI) * 1.35 : Math.sin(t * Math.PI) * 0.18
          const wy = Math.max(0.18, this.sampleHeight(wx, wz)) + 0.32 + arc
          pts.push(new THREE.Vector3(wx, wy, wz))
        }
      }
      const curve = new THREE.CatmullRomCurve3(pts)
      const tubeGeo = new THREE.TubeGeometry(curve, 40, 0.16, 6, false)
      const tubeMat = new THREE.MeshBasicMaterial({
        color: isSea ? '#6ce6ff' : '#ffe27a',
        transparent: true,
        opacity: 0.92,
      })
      this.highlightRouteGroup.add(new THREE.Mesh(tubeGeo, tubeMat))
    }
  }

  update(params: {
    dt: number
    tSec: number
    camera: THREE.Camera
    viewportW: number
    viewportH: number
    camDistAtlas: number
    targetAtlasX: number
    targetAtlasZ: number
    hereNode: WorldNode
    selectedNode: WorldNode
    filters: Record<PlaceCategory, boolean>
    projectLabels?: boolean
  }): AtlasUpdateSnapshot {
    const {
      dt,
      tSec,
      camera,
      viewportW,
      viewportH,
      camDistAtlas,
      targetAtlasX,
      targetAtlasZ,
      hereNode,
      selectedNode,
      filters,
      projectLabels = true,
    } = params
    if (this.waterUniforms) this.waterUniforms.uTime.value = tSec

    // 三級擴大細化（3-Tier Progressive LOD）核心調度權重：
    // - L1 大陸戰略全景（camDistAtlas > 175）：固定桌面下適度放大戰略城標保證清晰可讀，雲霧繚繞雪山
    // - L2 區域山河郊野（58 < camDistAtlas <= 175）：城標平滑還原 1:1 人文比例，浮現官道驛站、哨塔、河畔農莊與旋轉風車
    // - L3 城邦街巷微觀（camDistAtlas <= 58）：激活 200+ 屋舍街巷沙盤，拉滿雙尺度高清地面微肌理！
    const stratT = Math.max(0, Math.min(1, (camDistAtlas - 82) / 260))
    const stratSmooth = stratT * stratT * (3 - 2 * stratT)
    const pinBoost = 1 + stratSmooth * 1.48
    const ringBoost = 1 + stratSmooth * 1.32

    const detailT = Math.max(0, Math.min(1, (240 - camDistAtlas) / 205))
    this.terrainDetailBoost.value = 0.14 + 0.86 * detailT

    const l2T = Math.max(0, Math.min(1, (255 - camDistAtlas) / 95))
    const l2Smooth = l2T * l2T * (3 - 2 * l2T)
    this.l2CountrysideGroup.visible = l2Smooth > 0.02
    if (this.l2CountrysideGroup.visible && this.windmillSailMesh) {
      for (let i = 0; i < this.windmillSailCenters.length; i++) {
        const wc = this.windmillSailCenters[i]!
        const roll = tSec * 0.95 + wc.phase
        for (let bar = 0; bar < 2; bar++) {
          this.sailDummy.position.set(wc.x, wc.y, wc.z)
          this.sailDummy.rotation.set(0, wc.yaw, roll + bar * Math.PI * 0.5)
          this.sailDummy.scale.setScalar(l2Smooth)
          this.sailDummy.updateMatrix()
          this.windmillSailMesh.setMatrixAt(i * 2 + bar, this.sailDummy.matrix)
        }
      }
      this.windmillSailMesh.instanceMatrix.needsUpdate = true
    }

    // 同步當前位置雙圈白金光環
    this.hereRingGroup.position.set(
      hereNode.wx,
      Math.max(0.14, this.sampleHeight(hereNode.wx, hereNode.wz)) + 0.22,
      hereNode.wz,
    )
    const p1 = (1 + Math.sin(tSec * 2.4) * 0.08) * ringBoost
    this.hereRingGroup.scale.set(p1, 1, p1)
    this.hereRingGroup.rotation.y = tSec * 0.38

    this.selectRingMesh.position.set(
      selectedNode.wx,
      Math.max(0.14, this.sampleHeight(selectedNode.wx, selectedNode.wz)) + 0.19,
      selectedNode.wz,
    )
    const p2 = (1 + Math.sin(tSec * 3.2) * 0.06) * ringBoost
    this.selectRingMesh.scale.set(p2, p2, 1)

    // 漂浮雲層＋推近柔和淡出（L2/L3 視野乾淨清透！）
    const cloudFade = Math.max(0, Math.min(1, (camDistAtlas - 88) / 92))
    for (const ch of this.cloudGroup.children) {
      const m = ch as THREE.Mesh
      m.position.x += (m.userData.speed as number) * dt
      if (m.position.x > WORLD_W * 0.56) m.position.x = -WORLD_W * 0.56
      const mat = m.material as THREE.MeshBasicMaterial
      mat.opacity = (m.userData.baseOpacity as number) * cloudFade
      m.visible = mat.opacity > 0.015
    }

    // 國境線隨縮放平滑淡出（L1/L2 清晰分辨十二國疆界，推近至 L3 城邦微縮沙盤時柔和淡出不擋視線）
    const borderLodFade = Math.max(0, Math.min(1, (camDistAtlas - 42) / 56))
    this.borderVisuals?.setOpacityFactor(this.bordersVisible ? borderLodFade : 0)

    // 多城並發 L3 高清微縮沙盤（視野中心周邊最多同時展現 4 座相鄰城鎮／地下城高模，行走漫遊無縫銜接！）
    const globalLod = Math.max(0, Math.min(1, (64 - camDistAtlas) / 20))
    const activeWeights = new Map<string, number>()
    let primaryNode: WorldNode | null = null
    let bestD = 34

    if (globalLod > 0.02) {
      const candidates: { node: WorldNode; dist: number }[] = []
      for (const n of this.nodes) {
        if (!filters[n.category]) continue
        const d = Math.hypot(n.wx - targetAtlasX, n.wz - targetAtlasZ)
        if (d < 36) candidates.push({ node: n, dist: d })
        if (d < bestD) {
          bestD = d
          primaryNode = n
        }
      }
      candidates.sort((a, b) => a.dist - b.dist)
      for (const item of candidates.slice(0, 4)) {
        const distFade = Math.max(0, Math.min(1, (36 - item.dist) / 11))
        const w = globalLod * distFade
        if (w > 0.02) {
          activeWeights.set(item.node.id, w)
          if (!this.dioramaCache.has(item.node.id)) {
            const handle = createCityDiorama(item.node, this.roadEntryAngles.get(item.node.id))
            handle.group.position.set(
              item.node.wx,
              Math.max(0.14, this.sampleHeight(item.node.wx, item.node.wz)),
              item.node.wz,
            )
            this.dioramaHost.add(handle.group)
            this.dioramaCache.set(item.node.id, handle)
          }
        }
      }
      // LRU 快取淘汰（保留最近 6 座沙盤，兼顧流暢度與顯存上限）
      while (this.dioramaCache.size > 6) {
        let evicted = false
        for (const [oldId, oldH] of this.dioramaCache) {
          if (!activeWeights.has(oldId)) {
            this.dioramaHost.remove(oldH.group)
            oldH.dispose()
            this.dioramaCache.delete(oldId)
            evicted = true
            break
          }
        }
        if (!evicted) break
      }
    }

    if (primaryNode && (activeWeights.get(primaryNode.id) ?? 0) > 0.35) {
      const core =
        primaryNode.category === 'capital' ? 0.45
        : primaryNode.category === 'city' ? 0.43
        : primaryNode.category === 'village' ? 0.32
        : 0.38
      this.roadClip.value.set(primaryNode.wx, primaryNode.wz, primaryNode.id==='rivervale'?3.12:5.4 * primaryNode.profile.scale * core, 1)
    } else {
      this.roadClip.value.set(0, 0, 0, 0)
    }

    for (const n of this.nodes) {
      const pin = this.pinMeshes.get(n.id)
      if (pin) {
        pin.visible = filters[n.category]
        pin.scale.setScalar(pinBoost)
      }
    }
    for (const [id, handle] of this.dioramaCache) {
      const w = activeWeights.get(id) ?? 0
      handle.setProgress(w)
      const pin = this.pinMeshes.get(id)
      const node = this.nodeMap.get(id)
      if (pin && node) pin.visible = filters[node.category] && w < 0.42
    }

    this.hereRingGroup.visible=hereNode.category==='dungeon'||(activeWeights.get(hereNode.id)??0)<.42
    this.selectRingMesh.visible=selectedNode.category==='dungeon'||(activeWeights.get(selectedNode.id)??0)<.42
    const activeDioramaNode = primaryNode && (activeWeights.get(primaryNode.id) ?? 0) > 0.35 ? primaryNode : null

    if (!projectLabels) {
      return { screenLabels: [], regionLabels: [], realmLabels: [], npcTravelerLabels: [], activeDioramaNode }
    }

    // 將 Atlas 局部座標轉換到真實世界座標（自動適配嵌在 3D 大木桌上的縮放與位移！）再投影到螢幕
    this.root.updateWorldMatrix(true, false)
    const screenLabels: ScreenLabel[] = []
    for (const n of this.nodes) {
      if (!filters[n.category]) continue
      const minor = n.category === 'village' || n.category === 'dungeon'
      const isHere = n.id === hereNode.id
      const isSelected = n.id === selectedNode.id
      if (minor && camDistAtlas > 205 && !isHere && !isSelected) continue

      const wy =
        Math.max(0.18, this.sampleHeight(n.wx, n.wz)) +
        (activeWeights.has(n.id) && (activeWeights.get(n.id) ?? 0) > 0.5 ? (n.id==='soriel'?3.15:2.65) : (n.id==='soriel'?2.65:2.1) * pinBoost)
      this.worldVec.set(n.wx, wy, n.wz).applyMatrix4(this.root.matrixWorld)
      this.projVec.copy(this.worldVec).project(camera)
      const inFront = this.projVec.z > -1 && this.projVec.z < 1
      const sx = (this.projVec.x * 0.5 + 0.5) * viewportW
      const sy = (-this.projVec.y * 0.5 + 0.5) * viewportH
      const visible = inFront && sx > -60 && sx < viewportW + 60 && sy > -30 && sy < viewportH + 30
      screenLabels.push({
        id: n.id,
        name: n.name,
        cat: n.category,
        x: sx,
        y: sy,
        visible,
        isHere,
        isSelected,
        scale: isSelected || isHere ? 1.06 : 1,
      })
    }

    const regionLabels: RegionScreenLabel[] = []
    if (camDistAtlas > 72) {
      for (const r of REGION_LABELS) {
        const { wx, wz } = pxToWorld(r.px, r.py)
        this.worldVec.set(wx, Math.max(0.5, this.sampleHeight(wx, wz)) + 2.5, wz).applyMatrix4(this.root.matrixWorld)
        this.projVec.copy(this.worldVec).project(camera)
        const sx = (this.projVec.x * 0.5 + 0.5) * viewportW
        const sy = (-this.projVec.y * 0.5 + 0.5) * viewportH
        regionLabels.push({
          id: r.id,
          name: r.name,
          x: sx,
          y: sy,
          visible:
            this.projVec.z > -1 &&
            this.projVec.z < 1 &&
            sx > 30 &&
            sx < viewportW - 30 &&
            sy > 20 &&
            sy < viewportH - 20,
        })
      }
    }

    const realmLabels: RealmScreenLabel[] = []
    if (this.bordersVisible && camDistAtlas > 84) {
      for (const realm of WORLD_REALMS) {
        const { wx, wz } = pxToWorld(realm.labelPx[0], realm.labelPx[1])
        const baseY = realm.continent === 'sea' ? 0.5 : Math.max(0.45, this.sampleHeight(wx, wz))
        this.worldVec.set(wx, baseY + 1.9, wz).applyMatrix4(this.root.matrixWorld)
        this.projVec.copy(this.worldVec).project(camera)
        const sx = (this.projVec.x * 0.5 + 0.5) * viewportW
        const sy = (-this.projVec.y * 0.5 + 0.5) * viewportH
        realmLabels.push({
          id: realm.id,
          name: realm.shortName,
          color: realm.color,
          x: sx,
          y: sy,
          visible:
            this.projVec.z > -1 &&
            this.projVec.z < 1 &&
            sx > 24 &&
            sx < viewportW - 24 &&
            sy > 18 &&
            sy < viewportH - 18,
        })
      }
    }

    const npcTravelerLabels: NpcTravelerScreenLabel[] = []
    if (this.npcTravelerPositions.size > 0) {
      for (const { meta, wx, wy, wz } of this.npcTravelerPositions.values()) {
        this.worldVec.set(wx, wy + 1.45, wz).applyMatrix4(this.root.matrixWorld)
        this.projVec.copy(this.worldVec).project(camera)
        const inFront = this.projVec.z > -1 && this.projVec.z < 1
        const sx = (this.projVec.x * 0.5 + 0.5) * viewportW
        const sy = (-this.projVec.y * 0.5 + 0.5) * viewportH
        const visible = inFront && sx > -40 && sx < viewportW + 40 && sy > -24 && sy < viewportH + 24
        npcTravelerLabels.push({
          id: meta.id,
          name: meta.name,
          title: meta.title,
          level: meta.level,
          known: meta.known,
          originName: meta.originName,
          destinationName: meta.destinationName,
          wx,
          wz,
          x: sx,
          y: sy,
          visible,
        })
      }
    }

    return {
      screenLabels,
      regionLabels,
      realmLabels,
      npcTravelerLabels,
      activeDioramaNode,
    }
  }

  dispose() {
    this.disposed = true
    for (const rig of this.partyRigs) rig.dispose()
    this.partyRigs = []
    for (const rig of this.npcTravelerRigs.values()) rig.dispose()
    this.npcTravelerRigs.clear()
    this.npcTravelerPositions.clear()
    this.npcTravelerSmooth.clear()
    for (const h of this.dioramaCache.values()) h.dispose()
    this.dioramaCache.clear()
    for (const d of this.disposables) {
      if (d instanceof THREE.Texture) disposeTexture(d)
      else d.dispose()
    }
    this.disposables = []
    disposeSharedCityTextures()
  }
}

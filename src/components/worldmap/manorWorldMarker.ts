import * as THREE from 'three'
import { disposeObject3D } from './threeDispose'

export interface ManorWorldMarkerInfo {
  cityId: string
  cityName: string
  manorName: string
  wx: number
  wy: number
  wz: number
  owned: boolean
  hasCustom3D: boolean
}

export interface ManorAtlasMarkerHandle {
  group: THREE.Group
  wx: number
  wy: number
  wz: number
  setOwned: (owned: boolean) => void
  tick: (t: number) => void
  dispose: () => void
}

export interface ManorProjectedLabel {
  x: number
  y: number
  visible: boolean
}

const DAWNLIGHT_MANOR_OFFSET_X = 7.2
const DAWNLIGHT_MANOR_OFFSET_Z = 5.2
const BEACON_BASE_Y = 2.02
const FOUNTAIN_JET_BASE_Y = 0.34

const _projVec = new THREE.Vector3()

/**
 * 在 3D 世界輿圖晨光城外建構微縮「晨曦白石莊園」立體沙盤地標：
 * - 白石台基、石砌庭院圍牆與正門柱（朝向晨光城官道開口）
 * - 象牙白石＋赤陶瓦頂雙翼主宅、前廊柱列與雙座金色日輪尖塔
 * - 庭院微縮噴泉與水花微光
 * - 懸浮金色莊園紋章信標（支援已持有／待購置狀態切換與呼吸動畫）
 * - 連接晨光城與莊園正門的金色虛線領地小徑
 */
export function buildDawnlightManorAtlasMarker(
  scene: THREE.Object3D,
  hostNode: { id: string; name: string; wx: number; wz: number },
  sampleHeight: (wx: number, wz: number) => number,
  owned: boolean,
): ManorAtlasMarkerHandle {
  const wx = hostNode.wx + DAWNLIGHT_MANOR_OFFSET_X
  const wz = hostNode.wz + DAWNLIGHT_MANOR_OFFSET_Z
  const wy = Math.max(0.14, sampleHeight(wx, wz))

  const group = new THREE.Group()
  group.name = `manor-atlas-marker:${hostNode.id}`

  // 讓莊園正門面向晨光城方向，與領地小徑自然銜接
  const toCityX = hostNode.wx - wx
  const toCityZ = hostNode.wz - wz
  const faceCityYaw = Math.atan2(toCityX, toCityZ)

  const estateGroup = new THREE.Group()
  estateGroup.name = 'manor-diorama'
  estateGroup.position.set(wx, wy, wz)
  estateGroup.rotation.y = faceCityYaw
  group.add(estateGroup)

  // === 共用材質 ===
  const plinthMat = new THREE.MeshStandardMaterial({ color: '#cfc4ae', roughness: 0.9, metalness: 0.05 })
  const wallMat = new THREE.MeshStandardMaterial({ color: '#f1eadc', roughness: 0.78, metalness: 0.04 })
  const trimStoneMat = new THREE.MeshStandardMaterial({ color: '#dfd3bc', roughness: 0.84, metalness: 0.06 })
  const roofMat = new THREE.MeshStandardMaterial({ color: '#b44935', roughness: 0.72, metalness: 0.08 })
  const roofDarkMat = new THREE.MeshStandardMaterial({ color: '#8e3626', roughness: 0.78, metalness: 0.06 })
  const lawnMat = new THREE.MeshStandardMaterial({ color: '#588446', roughness: 0.94, metalness: 0.02 })
  const cypressMat = new THREE.MeshStandardMaterial({ color: '#396236', roughness: 0.9, metalness: 0.02 })
  const goldMat = new THREE.MeshStandardMaterial({
    color: '#f2c75c',
    emissive: '#a86f12',
    emissiveIntensity: 0.35,
    roughness: 0.28,
    metalness: 0.78,
  })
  const windowMat = new THREE.MeshStandardMaterial({
    color: '#ffe29c',
    emissive: '#ffb84d',
    emissiveIntensity: owned ? 0.85 : 0.42,
    roughness: 0.35,
    metalness: 0.1,
  })
  const waterMat = new THREE.MeshStandardMaterial({
    color: '#6ad8f5',
    emissive: '#2da6cc',
    emissiveIntensity: 0.55,
    roughness: 0.18,
    metalness: 0.35,
  })
  const fountainJetMat = new THREE.MeshStandardMaterial({
    color: '#d8f9ff',
    emissive: '#7ce8ff',
    emissiveIntensity: 0.85,
    roughness: 0.15,
    metalness: 0.2,
    transparent: true,
    opacity: 0.9,
  })

  // 1. 階梯式白石台基與綠意庭院
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.26, 2.25), plinthMat)
  plinth.position.y = 0.02
  estateGroup.add(plinth)

  const lawn = new THREE.Mesh(new THREE.BoxGeometry(2.26, 0.06, 1.96), lawnMat)
  lawn.position.y = 0.16
  estateGroup.add(lawn)

  // 中央白石大道（正門 → 噴泉 → 主宅階梯）
  const walkway = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.07, 1.56), trimStoneMat)
  walkway.position.set(0, 0.17, 0.24)
  estateGroup.add(walkway)

  // 2. 石砌庭院圍牆與正門柱（+Z 為面向晨光城的正門方向）
  const wallH = 0.22
  const wallT = 0.1
  const wallY = 0.25

  const backWall = new THREE.Mesh(new THREE.BoxGeometry(2.34, wallH, wallT), trimStoneMat)
  backWall.position.set(0, wallY, -0.96)
  estateGroup.add(backWall)

  const leftWall = new THREE.Mesh(new THREE.BoxGeometry(wallT, wallH, 1.94), trimStoneMat)
  leftWall.position.set(-1.12, wallY, 0)
  estateGroup.add(leftWall)

  const rightWall = new THREE.Mesh(new THREE.BoxGeometry(wallT, wallH, 1.94), trimStoneMat)
  rightWall.position.set(1.12, wallY, 0)
  estateGroup.add(rightWall)

  // 正門左右段圍牆（中間留 0.56 開口）
  for (const sign of [-1, 1] as const) {
    const frontSeg = new THREE.Mesh(new THREE.BoxGeometry(0.84, wallH, wallT), trimStoneMat)
    frontSeg.position.set(sign * 0.72, wallY, 0.96)
    estateGroup.add(frontSeg)

    // 正門門柱與赤陶帽頂
    const gatePost = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.34, 0.16), wallMat)
    gatePost.position.set(sign * 0.3, 0.31, 0.98)
    estateGroup.add(gatePost)

    const gateCap = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.11, 4), roofMat)
    gateCap.rotation.y = Math.PI * 0.25
    gateCap.position.set(sign * 0.3, 0.53, 0.98)
    estateGroup.add(gateCap)

    // 圍牆四角石柱＋微型金球頂飾
    for (const zSign of [-1, 1] as const) {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.3, 0.15), wallMat)
      pier.position.set(sign * 1.12, 0.29, zSign * 0.96)
      estateGroup.add(pier)

      const finial = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), goldMat)
      finial.position.set(sign * 1.12, 0.47, zSign * 0.96)
      estateGroup.add(finial)
    }
  }

  // 庭院柏樹點綴
  const treePositions: readonly [number, number, number][] = [
    [-0.86, 0.35, 0.62],
    [0.86, 0.35, 0.62],
    [-0.88, 0.38, -0.64],
    [0.88, 0.38, -0.64],
  ]
  const treeGeo = new THREE.ConeGeometry(0.14, 0.42, 7)
  for (const [tx, ty, tz] of treePositions) {
    const tree = new THREE.Mesh(treeGeo, cypressMat)
    tree.position.set(tx, ty, tz)
    estateGroup.add(tree)
  }

  // 3. 象牙白石＋赤陶瓦頂主宅本體（坐落庭院後方 -Z 側）
  const villaZ = -0.34
  const mainBody = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.62, 0.72), wallMat)
  mainBody.position.set(0, 0.49, villaZ)
  estateGroup.add(mainBody)

  // 主宅赤陶四坡屋頂＋金色屋脊
  const mainRoof = new THREE.Mesh(new THREE.ConeGeometry(0.92, 0.44, 4), roofMat)
  mainRoof.rotation.y = Math.PI * 0.25
  mainRoof.scale.set(1.06, 1, 0.74)
  mainRoof.position.set(0, 1.01, villaZ)
  estateGroup.add(mainRoof)

  const roofRidge = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.05, 0.06), goldMat)
  roofRidge.position.set(0, 1.22, villaZ)
  estateGroup.add(roofRidge)

  // 左右對稱耳房側翼
  const wingBodyGeo = new THREE.BoxGeometry(0.44, 0.44, 0.56)
  const wingRoofGeo = new THREE.ConeGeometry(0.38, 0.28, 4)
  for (const sign of [-1, 1] as const) {
    const wing = new THREE.Mesh(wingBodyGeo, wallMat)
    wing.position.set(sign * 0.76, 0.4, villaZ + 0.04)
    estateGroup.add(wing)

    const wingRoof = new THREE.Mesh(wingRoofGeo, roofDarkMat)
    wingRoof.rotation.y = Math.PI * 0.25
    wingRoof.scale.set(0.92, 1, 1.05)
    wingRoof.position.set(sign * 0.76, 0.75, villaZ + 0.04)
    estateGroup.add(wingRoof)
  }

  // 前廊柱列與山花門楣
  const porticoRoof = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.08, 0.24), roofMat)
  porticoRoof.position.set(0, 0.58, villaZ + 0.44)
  estateGroup.add(porticoRoof)

  const colGeo = new THREE.CylinderGeometry(0.03, 0.035, 0.36, 6)
  for (const cx of [-0.22, -0.08, 0.08, 0.22]) {
    const col = new THREE.Mesh(colGeo, trimStoneMat)
    col.position.set(cx, 0.37, villaZ + 0.5)
    estateGroup.add(col)
  }

  // 暖光窗帶（正立面上下兩排）
  const winBandTop = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.08, 0.03), windowMat)
  winBandTop.position.set(0, 0.64, villaZ + 0.365)
  estateGroup.add(winBandTop)

  const winBandBot = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.08, 0.03), windowMat)
  winBandBot.position.set(0, 0.38, villaZ + 0.365)
  estateGroup.add(winBandBot)

  // 4. 雙座金色日輪尖塔（對稱矗立於主宅兩肩）
  const towerShaftGeo = new THREE.CylinderGeometry(0.11, 0.135, 0.96, 8)
  const towerCollarGeo = new THREE.CylinderGeometry(0.145, 0.145, 0.06, 8)
  const spireConeGeo = new THREE.ConeGeometry(0.14, 0.44, 8)
  const spireOrbGeo = new THREE.SphereGeometry(0.055, 8, 8)

  for (const sign of [-1, 1] as const) {
    const sx = sign * 0.54
    const sz = villaZ - 0.14

    const shaft = new THREE.Mesh(towerShaftGeo, wallMat)
    shaft.position.set(sx, 0.66, sz)
    estateGroup.add(shaft)

    const collar = new THREE.Mesh(towerCollarGeo, goldMat)
    collar.position.set(sx, 1.13, sz)
    estateGroup.add(collar)

    const spire = new THREE.Mesh(spireConeGeo, goldMat)
    spire.position.set(sx, 1.38, sz)
    estateGroup.add(spire)

    const orb = new THREE.Mesh(spireOrbGeo, goldMat)
    orb.position.set(sx, 1.63, sz)
    estateGroup.add(orb)
  }

  // 5. 庭院微縮噴泉（白石水池＋粼粼藍水＋跳動水花光點）
  const fountainZ = 0.42
  const basin = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.27, 0.11, 12), trimStoneMat)
  basin.position.set(0, 0.23, fountainZ)
  estateGroup.add(basin)

  const waterPool = new THREE.Mesh(new THREE.CircleGeometry(0.195, 12), waterMat)
  waterPool.rotation.x = -Math.PI * 0.5
  waterPool.position.set(0, 0.292, fountainZ)
  estateGroup.add(waterPool)

  const fountainJet = new THREE.Mesh(new THREE.OctahedronGeometry(0.068, 0), fountainJetMat)
  fountainJet.position.set(0, FOUNTAIN_JET_BASE_Y, fountainZ)
  estateGroup.add(fountainJet)

  // 6. 懸浮金色莊園紋章信標＋地面光環
  const beaconGroup = new THREE.Group()
  beaconGroup.name = 'manor-crest-beacon'
  beaconGroup.position.set(0, BEACON_BASE_Y, villaZ * 0.25)
  estateGroup.add(beaconGroup)

  const beaconCrystalMat = new THREE.MeshStandardMaterial({
    color: '#ffd766',
    emissive: '#e59f1f',
    emissiveIntensity: 0.95,
    roughness: 0.2,
    metalness: 0.75,
  })
  const beaconCrystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), beaconCrystalMat)
  beaconCrystal.scale.set(0.82, 1.38, 0.82)
  beaconGroup.add(beaconCrystal)

  const beaconHaloMat = new THREE.MeshBasicMaterial({
    color: '#ffe082',
    transparent: true,
    opacity: 0.75,
    side: THREE.DoubleSide,
  })
  const beaconHalo = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.032, 8, 24), beaconHaloMat)
  beaconHalo.rotation.x = Math.PI * 0.5
  beaconGroup.add(beaconHalo)

  const groundAuraMat = new THREE.MeshBasicMaterial({
    color: '#f2c75c',
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
    depthWrite: false,
  })
  const groundAura = new THREE.Mesh(new THREE.RingGeometry(1.52, 1.72, 32), groundAuraMat)
  groundAura.rotation.x = -Math.PI * 0.5
  groundAura.position.y = 0.08
  estateGroup.add(groundAura)

  // 7. 連接晨光城與莊園正門的金色虛線領地小徑
  const laneGroup = new THREE.Group()
  laneGroup.name = 'manor-estate-lane'
  group.add(laneGroup)

  const laneMat = new THREE.MeshStandardMaterial({
    color: '#e6c16a',
    emissive: '#9b6b19',
    emissiveIntensity: 0.32,
    roughness: 0.55,
    metalness: 0.35,
  })

  const totalDist = Math.hypot(toCityX, toCityZ)
  if (totalDist > 3.2) {
    const dirX = (wx - hostNode.wx) / totalDist
    const dirZ = (wz - hostNode.wz) / totalDist
    const perpX = -dirZ
    const perpZ = dirX
    const startDist = 2.45
    const endDist = Math.max(startDist + 0.8, totalDist - 1.32)
    const dashCount = 9
    const dashGeo = new THREE.BoxGeometry(0.18, 0.055, 0.38)

    for (let i = 0; i < dashCount; i++) {
      const frac = dashCount === 1 ? 0.5 : i / (dashCount - 1)
      const dist = startDist + (endDist - startDist) * frac
      const curveOffset = Math.sin(frac * Math.PI) * 0.42
      const px = hostNode.wx + dirX * dist + perpX * curveOffset
      const pz = hostNode.wz + dirZ * dist + perpZ * curveOffset
      const py = Math.max(0.14, sampleHeight(px, pz)) + 0.055

      // 沿曲線切線對齊每個虛線石塊
      const nextFrac = Math.min(1, frac + 0.05)
      const nextDist = startDist + (endDist - startDist) * nextFrac
      const nextCurve = Math.sin(nextFrac * Math.PI) * 0.42
      const nx = hostNode.wx + dirX * nextDist + perpX * nextCurve
      const nz = hostNode.wz + dirZ * nextDist + perpZ * nextCurve

      const dash = new THREE.Mesh(dashGeo, laneMat)
      dash.position.set(px, py, pz)
      dash.rotation.y = Math.atan2(nx - px, nz - pz)
      laneGroup.add(dash)
    }
  }

  let isOwned = owned

  function applyOwnershipVisual(nextOwned: boolean) {
    isOwned = nextOwned
    if (nextOwned) {
      beaconCrystalMat.color.set('#ffd966')
      beaconCrystalMat.emissive.set('#f0a21a')
      beaconCrystalMat.emissiveIntensity = 1.05
      beaconHaloMat.color.set('#ffe48a')
      groundAuraMat.color.set('#ffd257')
      windowMat.emissiveIntensity = 0.9
      laneMat.color.set('#f0cb72')
      laneMat.emissive.set('#b87d1a')
      laneMat.emissiveIntensity = 0.48
    } else {
      beaconCrystalMat.color.set('#e5c37a')
      beaconCrystalMat.emissive.set('#a874dc')
      beaconCrystalMat.emissiveIntensity = 0.72
      beaconHaloMat.color.set('#d8b4fe')
      groundAuraMat.color.set('#c9a45c')
      windowMat.emissiveIntensity = 0.42
      laneMat.color.set('#d9bc7d')
      laneMat.emissive.set('#755825')
      laneMat.emissiveIntensity = 0.22
    }
  }

  applyOwnershipVisual(owned)
  scene.add(group)

  function setOwned(nextOwned: boolean) {
    applyOwnershipVisual(nextOwned)
  }

  function tick(t: number) {
    // 懸浮紋章信標輕柔上下律動與自轉
    beaconGroup.position.y = BEACON_BASE_Y + Math.sin(t * 2.15) * 0.14
    beaconCrystal.rotation.y = t * 0.9
    const haloPulse = 1 + Math.sin(t * 2.8) * 0.1
    beaconHalo.scale.setScalar(haloPulse)
    beaconHaloMat.opacity = (isOwned ? 0.72 : 0.56) + Math.sin(t * 2.8) * 0.18

    // 地面光環微呼吸
    const auraScale = 1 + Math.sin(t * 1.9) * 0.045
    groundAura.scale.setScalar(auraScale)
    groundAuraMat.opacity = (isOwned ? 0.44 : 0.28) + Math.sin(t * 1.9) * 0.12

    // 庭院噴泉微光水花律動
    fountainJet.position.y = FOUNTAIN_JET_BASE_Y + Math.abs(Math.sin(t * 4.2)) * 0.06
    fountainJet.rotation.y = t * 1.6
    const jetScale = 0.85 + Math.abs(Math.sin(t * 4.2)) * 0.28
    fountainJet.scale.set(0.85, jetScale, 0.85)
  }

  function dispose() {
    group.removeFromParent()
    disposeObject3D(group)
  }

  return {
    group,
    wx,
    wy,
    wz,
    setOwned,
    tick,
    dispose,
  }
}

/**
 * 將莊園世界座標 (wx, wy + 2.6, wz) 投影至螢幕座標，
 * 供 WorldMapHud.vue 在 3D 世界輿圖上繪製可點擊的「🏛️ 晨光城莊園」徽章標籤。
 */
export function projectManorLabel(
  camera: THREE.Camera,
  width: number,
  height: number,
  info: ManorWorldMarkerInfo,
  worldMatrix?: THREE.Matrix4,
): ManorProjectedLabel {
  _projVec.set(info.wx, info.wy + 2.6, info.wz)
  if (worldMatrix) {
    _projVec.applyMatrix4(worldMatrix)
  }
  _projVec.project(camera)

  const inFront = _projVec.z > -1 && _projVec.z < 1
  const x = (_projVec.x * 0.5 + 0.5) * width
  const y = (-_projVec.y * 0.5 + 0.5) * height
  const visible = inFront && x > -80 && x < width + 80 && y > -40 && y < height + 40

  return { x, y, visible }
}

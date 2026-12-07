// 3D 戰略世界輿圖貼地國境線與現實地圖冊風格內側政區淡彩暈邊生成器
// 特色：
// 1. 沿 3D 真實地形高程與海岸線場精準貼地鋪設，保留多尺度自然折線鋸齒，陸地國界自動在海岸邊緣裁斷；
// 2. 採用現實世界地圖冊／紙質輿圖制圖美學：纖細銳利的「長劃－點－長劃」主權國界線＋克制通透的雙側內暈水彩政區帶，
//    完全不破壞寫實山河地表質感，又能一眼分辨 12 國真實版圖；
// 3. 支援預設關閉、一鍵顯示開關與按鏡頭距離平滑淡入淡出。

import * as THREE from 'three'
import { sampleCoastSignedDistance } from './proceduralTerrain'
import { MAP_IMG_H, MAP_IMG_W, pxToWorld } from './worldMapData'
import { REALM_BY_ID, smoothBorderPoints, WORLD_BORDER_SEGMENTS, type BorderKind } from './worldBorders'

export interface WorldBorderVisuals {
  group: THREE.Group
  setOpacityFactor: (factor: number) => void
  dispose: () => void
}

interface RibbonSample {
  x: number
  y: number
  z: number
  nx: number
  nz: number
  s: number
}

/** 生成經典地圖冊內側水彩暈邊 1D 漸變貼圖（貼緊國界線略實，向腹地柔和淡出） */
function createFeatherGlowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const c = document.createElement('canvas')
  c.width = 64
  c.height = 8
  const ctx = c.getContext('2d')
  if (!ctx) return null
  const g = ctx.createLinearGradient(0, 0, 64, 0)
  g.addColorStop(0.0, 'rgba(255,255,255,0.82)')
  g.addColorStop(0.18, 'rgba(255,255,255,0.54)')
  g.addColorStop(0.52, 'rgba(255,255,255,0.18)')
  g.addColorStop(1.0, 'rgba(255,255,255,0.0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 64, 8)
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = THREE.ClampToEdgeWrapping
  tex.wrapT = THREE.RepeatWrapping
  return tex
}

/** 生成現實世界輿圖制圖標準國境線貼圖（纖細墨褐底邊＋國際制圖長劃點劃線／暗緋停火線／清淡海圖虛線） */
function createBorderLineTexture(kind: BorderKind): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const W = 32
  const H = 128
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const ctx = c.getContext('2d')
  if (!ctx) return null
  ctx.clearRect(0, 0, W, H)

  if (kind === 'land') {
    // 現實地圖冊主權國界：極細深炭棕連續描底＋象牙米金「長劃－圓點－長劃」制圖符號
    ctx.fillStyle = 'rgba(26, 18, 12, 0.86)'
    ctx.fillRect(7, 0, 18, H)
    ctx.fillStyle = 'rgba(244, 231, 198, 0.94)'
    ctx.fillRect(11, 6, 10, 72)
    ctx.beginPath()
    ctx.arc(16, 102, 5.2, 0, Math.PI * 2)
    ctx.fill()
  } else if (kind === 'frontline') {
    // 人魔停戰前線：沉肅暗炭底框＋暗緋紅停火短劃線（克制有張力，不浮誇刺眼）
    ctx.fillStyle = 'rgba(26, 10, 10, 0.88)'
    ctx.fillRect(6, 0, 20, H)
    ctx.fillStyle = '#cf464a'
    ctx.fillRect(10, 4, 12, 46)
    ctx.fillStyle = '#e5b880'
    ctx.fillRect(11, 64, 10, 16)
    ctx.fillStyle = '#cf464a'
    ctx.fillRect(10, 92, 12, 30)
  } else if (kind === 'tribal') {
    // 荒野部落自然疆界：深褐描邊＋柔和赭沙短點劃
    ctx.fillStyle = 'rgba(32, 22, 12, 0.70)'
    ctx.fillRect(9, 10, 14, 46)
    ctx.fillRect(10, 74, 12, 18)
    ctx.fillStyle = '#d9ad6c'
    ctx.fillRect(12, 14, 8, 38)
    ctx.fillRect(12, 77, 8, 12)
  } else if (kind === 'maritime') {
    // 現實海圖折線海疆中線：清淡俐落的長虛線
    ctx.fillStyle = 'rgba(14, 30, 46, 0.42)'
    ctx.fillRect(9, 14, 14, 62)
    ctx.fillStyle = 'rgba(218, 238, 252, 0.88)'
    ctx.fillRect(12, 18, 8, 54)
  } else {
    // 灰港中立自由港細點線
    ctx.fillStyle = 'rgba(22, 20, 18, 0.72)'
    ctx.fillRect(9, 12, 14, 34)
    ctx.fillRect(9, 74, 14, 34)
    ctx.fillStyle = '#e8dfd0'
    ctx.fillRect(12, 15, 8, 28)
    ctx.fillRect(12, 77, 8, 28)
  }

  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.ClampToEdgeWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.anisotropy = 4
  return tex
}

/** 依單段連續貼地點列建立水平法向絲帶幾何（u: 橫向 0..1，v: 沿弧長重複） */
function buildStripGeometry(
  samples: readonly RibbonSample[],
  offsetLeft: number,
  offsetRight: number,
  vScale: number,
  flipU = false,
): THREE.BufferGeometry {
  const count = samples.length
  const positions = new Float32Array(count * 2 * 3)
  const uvs = new Float32Array(count * 2 * 2)
  const indices: number[] = []

  for (let i = 0; i < count; i++) {
    const p = samples[i]!
    const lx = p.x + p.nx * offsetLeft
    const lz = p.z + p.nz * offsetLeft
    const rx = p.x + p.nx * offsetRight
    const rz = p.z + p.nz * offsetRight
    const vi = i * 6
    positions[vi] = lx
    positions[vi + 1] = p.y
    positions[vi + 2] = lz
    positions[vi + 3] = rx
    positions[vi + 4] = p.y
    positions[vi + 5] = rz

    const ti = i * 4
    const vCoord = p.s * vScale
    uvs[ti] = flipU ? 1 : 0
    uvs[ti + 1] = vCoord
    uvs[ti + 2] = flipU ? 0 : 1
    uvs[ti + 3] = vCoord

    if (i < count - 1) {
      const a = i * 2
      const b = a + 1
      const c = a + 2
      const d = a + 3
      indices.push(a, c, b, b, c, d)
    }
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

/** 構建完整 3D 貼地國境線＋典雅雙側政區內暈彩帶圖層（預設隱藏，由開關切換） */
export function createWorldBorderMeshes(sampleHeight: (wx: number, wz: number) => number): WorldBorderVisuals {
  const group = new THREE.Group()
  group.name = 'WorldBordersLayer'
  group.visible = false

  const disposables: { dispose: () => void }[] = []
  const trackedMats: { mat: THREE.MeshBasicMaterial; baseOpacity: number }[] = []

  const glowTex = createFeatherGlowTexture()
  if (glowTex) disposables.push(glowTex)

  const lineTexCache = new Map<BorderKind, THREE.CanvasTexture | null>()
  const getLineTex = (kind: BorderKind) => {
    if (!lineTexCache.has(kind)) {
      const t = createBorderLineTexture(kind)
      if (t) disposables.push(t)
      lineTexCache.set(kind, t)
    }
    return lineTexCache.get(kind) ?? null
  }

  for (const seg of WORLD_BORDER_SEGMENTS) {
    // 保留現實自然鋸齒折角，僅做線性細分供地形高程貼合與海岸裁斷
    const densePx = smoothBorderPoints(seg.points, !!seg.closed, seg.kind === 'maritime' ? 6 : 2)
    if (seg.closed && densePx.length > 1) {
      densePx.push([densePx[0]![0], densePx[0]![1]])
    }

    const runs: [number, number][][] = []
    let curRun: [number, number][] = []
    for (const [px, py] of densePx) {
      const u = px / MAP_IMG_W
      const v = py / MAP_IMG_H
      const onLand = !seg.clipToLand || sampleCoastSignedDistance(u, v) > -0.0025
      if (onLand) {
        curRun.push([px, py])
      } else {
        if (curRun.length >= 2) runs.push(curRun)
        curRun = []
      }
    }
    if (curRun.length >= 2) runs.push(curRun)

    const isMaritime = seg.kind === 'maritime'
    const isFrontline = seg.kind === 'frontline'
    const lineHalfW = isFrontline ? 0.56 : isMaritime ? 0.36 : seg.kind === 'neutral' ? 0.34 : 0.46
    const glowWidth = isFrontline ? 3.5 : isMaritime ? 1.9 : 3.0
    const baseLift = isMaritime ? 0.22 : 0.30

    for (const run of runs) {
      const worldPts = run.map(([px, py]) => {
        const { wx, wz } = pxToWorld(px, py)
        const wy = isMaritime ? baseLift : Math.max(0.18, sampleHeight(wx, wz)) + baseLift
        return { x: wx, y: wy, z: wz }
      })

      const samples: RibbonSample[] = []
      let accumS = 0
      for (let i = 0; i < worldPts.length; i++) {
        const cur = worldPts[i]!
        const prev = worldPts[Math.max(0, i - 1)]!
        const next = worldPts[Math.min(worldPts.length - 1, i + 1)]!
        if (i > 0) accumS += Math.hypot(cur.x - prev.x, cur.z - prev.z)
        const tx = next.x - prev.x
        const tz = next.z - prev.z
        const tLen = Math.hypot(tx, tz) || 1
        const nx = tz / tLen
        const nz = -tx / tLen
        samples.push({ x: cur.x, y: cur.y, z: cur.z, nx, nz, s: accumS })
      }
      if (samples.length < 2) continue

      // 1) 左側勢力克制內暈水彩彩帶
      if (seg.leftRealm && glowTex) {
        const realm = REALM_BY_ID.get(seg.leftRealm)
        if (realm) {
          const geo = buildStripGeometry(samples, 0, glowWidth, 0.1, false)
          const baseOpacity = isMaritime ? 0.20 : isFrontline ? 0.44 : 0.40
          const mat = new THREE.MeshBasicMaterial({
            color: realm.color,
            map: glowTex,
            transparent: true,
            opacity: baseOpacity,
            depthWrite: false,
            side: THREE.DoubleSide,
            polygonOffset: true,
            polygonOffsetFactor: -1,
            polygonOffsetUnits: -2,
          })
          disposables.push(geo, mat)
          trackedMats.push({ mat, baseOpacity })
          const mesh = new THREE.Mesh(geo, mat)
          mesh.position.y = -0.04
          mesh.renderOrder = 3
          group.add(mesh)
        }
      }

      // 2) 右側勢力克制內暈水彩彩帶
      if (seg.rightRealm && glowTex) {
        const realm = REALM_BY_ID.get(seg.rightRealm)
        if (realm) {
          const geo = buildStripGeometry(samples, -glowWidth, 0, 0.1, true)
          const baseOpacity = isMaritime ? 0.20 : isFrontline ? 0.46 : 0.40
          const mat = new THREE.MeshBasicMaterial({
            color: realm.color,
            map: glowTex,
            transparent: true,
            opacity: baseOpacity,
            depthWrite: false,
            side: THREE.DoubleSide,
            polygonOffset: true,
            polygonOffsetFactor: -1,
            polygonOffsetUnits: -2,
          })
          disposables.push(geo, mat)
          trackedMats.push({ mat, baseOpacity })
          const mesh = new THREE.Mesh(geo, mat)
          mesh.position.y = -0.04
          mesh.renderOrder = 3
          group.add(mesh)
        }
      }

      // 3) 中央纖細主國境線絲帶
      const lineTex = getLineTex(seg.kind)
      const vScale = isMaritime ? 0.16 : isFrontline ? 0.20 : 0.16
      const lineGeo = buildStripGeometry(samples, -lineHalfW, lineHalfW, vScale, false)
      const tintColor =
        isMaritime && seg.rightRealm
          ? (REALM_BY_ID.get(seg.rightRealm)?.color ?? '#7cb8e0')
          : '#ffffff'
      const baseOpacity = isMaritime ? 0.72 : isFrontline ? 0.90 : 0.88
      const lineMat = new THREE.MeshBasicMaterial({
        color: tintColor,
        ...(lineTex ? { map: lineTex } : {}),
        transparent: true,
        opacity: baseOpacity,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -4,
      })
      disposables.push(lineGeo, lineMat)
      trackedMats.push({ mat: lineMat, baseOpacity })
      const lineMesh = new THREE.Mesh(lineGeo, lineMat)
      lineMesh.renderOrder = 4
      group.add(lineMesh)
    }
  }

  return {
    group,
    setOpacityFactor(factor: number) {
      const f = Math.max(0, Math.min(1, factor))
      group.visible = f > 0.015
      if (!group.visible) return
      for (const item of trackedMats) {
        item.mat.opacity = item.baseOpacity * f
      }
    },
    dispose() {
      for (const d of disposables) d.dispose()
      group.clear()
    },
  }
}

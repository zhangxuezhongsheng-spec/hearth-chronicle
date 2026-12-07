// 酒館 3D 跑團大木桌「左右雕花胡桃木推拉隔斷門」機關模型：
// 點擊打開世界地圖時，左右兩扇厚重雕花實木隔斷沿黃銅滑軌向桌心合攏封住桌面，
// 門後完成平面桌布與擺件 → 真 3D 世界輿圖沙盤的置換，再緩緩向兩側拉開揭示 3D 世界地圖！
import * as THREE from 'three'

export interface TableShutterRig {
  root: THREE.Group
  /** closeAmt ∈ [0, 1]：0 = 完全收於左右兩側，1 = 嚴絲合縫合攏封死整張桌面 */
  setClosed: (closeAmt: number) => void
  dispose: () => void
}

export function buildTableShutters(
  tableW: number,
  tableD: number,
  woodMat: THREE.Material,
  darkWoodMat: THREE.Material,
  carvedGoldMat: THREE.Material,
  solidGoldMat: THREE.Material,
): TableShutterRig {
  const root = new THREE.Group()
  const disposables: { dispose: () => void }[] = []

  const track = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g)
    return g
  }

  // 門板底面 y = 1.52，嚴格高於合攏態戰鬥書（頂部 ~1.48）與棋盤、骰子、酒杯，杜絕任何穿模！
  const shutterY = 1.64
  const leafW = tableW / 2 + 0.14
  const leafH = 0.24
  const leafD = tableD + 0.6

  // 前後桌緣加高的黃銅滑軌導槽＋木質支撐立牆（讓隔斷門穩穩架在桌框之上，斜看也不懸空）
  const railGeo = track(new THREE.BoxGeometry(tableW + 1.24, 0.14, 0.26))
  const railF = new THREE.Mesh(railGeo, solidGoldMat)
  railF.position.set(0, shutterY - leafH * 0.48, leafD / 2 + 0.08)
  const railB = new THREE.Mesh(railGeo, solidGoldMat)
  railB.position.set(0, shutterY - leafH * 0.48, -(leafD / 2 + 0.08))
  const supportH = shutterY - leafH * 0.5
  const supportGeo = track(new THREE.BoxGeometry(tableW + 1.2, supportH, 0.2))
  const supF = new THREE.Mesh(supportGeo, darkWoodMat)
  supF.position.set(0, supportH / 2, leafD / 2 + 0.08)
  const supB = new THREE.Mesh(supportGeo, darkWoodMat)
  supB.position.set(0, supportH / 2, -(leafD / 2 + 0.08))
  root.add(railF, railB, supF, supB)

  const makeLeaf = (side: -1 | 1): THREE.Group => {
    const g = new THREE.Group()

    // 主胡桃木厚門板
    const panel = new THREE.Mesh(track(new THREE.BoxGeometry(leafW, leafH, leafD)), woodMat)
    panel.castShadow = true
    panel.receiveShadow = true
    g.add(panel)

    // 內凹深木飾板（上下兩格古典木框鑲板）
    const insetGeo = track(new THREE.BoxGeometry(leafW - 1.35, 0.04, leafD / 2 - 1.15))
    for (const iz of [-leafD * 0.23, leafD * 0.23]) {
      const inset = new THREE.Mesh(insetGeo, darkWoodMat)
      inset.position.set(-side * 0.12, leafH / 2 + 0.01, iz)
      g.add(inset)
    }

    // 雕花鎏金外框嵌條
    const trimLongGeo = track(new THREE.BoxGeometry(leafW - 0.3, 0.05, 0.24))
    const trimShortGeo = track(new THREE.BoxGeometry(0.24, 0.05, leafD - 0.3))
    const trimF = new THREE.Mesh(trimLongGeo, carvedGoldMat)
    trimF.position.set(0, leafH / 2 + 0.02, leafD / 2 - 0.28)
    const trimB = trimF.clone()
    trimB.position.z = -(leafD / 2 - 0.28)
    const trimInner = new THREE.Mesh(trimShortGeo, solidGoldMat)
    trimInner.position.set(-side * (leafW / 2 - 0.14), leafH / 2 + 0.028, 0)
    const trimOuter = new THREE.Mesh(trimShortGeo, carvedGoldMat)
    trimOuter.position.set(side * (leafW / 2 - 0.24), leafH / 2 + 0.02, 0)
    g.add(trimF, trimB, trimInner, trimOuter)

    // 中縫半圓鎏金羅盤紋章（左右合攏時在桌心拼成一枚完整的金色世界羅盤徽記！）
    const halfRing = new THREE.Mesh(
      track(new THREE.RingGeometry(1.05, 1.48, 28, 1, side === -1 ? -Math.PI / 2 : Math.PI / 2, Math.PI)),
      solidGoldMat,
    )
    halfRing.rotation.x = -Math.PI / 2
    halfRing.position.set(-side * (leafW / 2 - 0.02), leafH / 2 + 0.036, 0)
    g.add(halfRing)

    const halfCore = new THREE.Mesh(
      track(new THREE.CircleGeometry(0.76, 24, side === -1 ? -Math.PI / 2 : Math.PI / 2, Math.PI)),
      carvedGoldMat,
    )
    halfCore.rotation.x = -Math.PI / 2
    halfCore.position.set(-side * (leafW / 2 - 0.02), leafH / 2 + 0.038, 0)
    g.add(halfCore)

    // 黃銅鍛造拉手（靠中縫）
    const handleBar = new THREE.Mesh(track(new THREE.CylinderGeometry(0.065, 0.065, 1.9, 10)), solidGoldMat)
    handleBar.rotation.x = Math.PI / 2
    handleBar.position.set(-side * (leafW / 2 - 0.72), leafH / 2 + 0.16, 0)
    const postGeo = track(new THREE.CylinderGeometry(0.055, 0.08, 0.18, 8))
    const p1 = new THREE.Mesh(postGeo, solidGoldMat)
    p1.position.set(-side * (leafW / 2 - 0.72), leafH / 2 + 0.08, -0.78)
    const p2 = p1.clone()
    p2.position.z = 0.78
    g.add(handleBar, p1, p2)

    g.position.y = shutterY
    return g
  }

  const leftLeaf = makeLeaf(-1)
  const rightLeaf = makeLeaf(1)
  root.add(leftLeaf, rightLeaf)

  const closedOffset = leafW / 2 - 0.01
  const openOffset = tableW * 0.92

  function setClosed(closeAmt: number) {
    const t = Math.max(0, Math.min(1, closeAmt))
    root.visible = t > 0.004
    if (!root.visible) return
    const ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
    const x = openOffset + (closedOffset - openOffset) * ease
    leftLeaf.position.x = -x
    rightLeaf.position.x = x
  }

  setClosed(0)

  function dispose() {
    for (const d of disposables) d.dispose()
  }

  return { root, setClosed, dispose }
}

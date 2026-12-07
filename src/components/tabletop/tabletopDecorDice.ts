// 桌遊大廳海圖右下角的三顆典藏裝飾骰子（緋紅寶石 D20 + 象牙骨雕 D6 + 黑曜石鑲金 D6）：
// 每面皆為獨立高清 Canvas 紋理（燙金刻字／凹陷點數／雙層花紋框／微倒角光影）＋ 清漆物理材質 ＋ 接觸軟陰影。

import * as THREE from 'three'

function makeContactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 128
  const ctx = c.getContext('2d')!
  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 60)
  g.addColorStop(0, 'rgba(10, 6, 3, 0.56)')
  g.addColorStop(0.55, 'rgba(12, 7, 3, 0.24)')
  g.addColorStop(1, 'rgba(12, 7, 3, 0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 128, 128)
  const tex = new THREE.CanvasTexture(c)
  tex.needsUpdate = true
  return tex
}

function addContactShadow(parent: THREE.Group, tex: THREE.Texture, x: number, z: number, radius: number) {
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(radius * 2.35, radius * 2.35),
    new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      opacity: 0.9,
    }),
  )
  mesh.rotation.x = -Math.PI / 2
  mesh.position.set(x, 0.005, z)
  parent.add(mesh)
}

/** 繪製紅寶石鎏金 D20 單個三角面貼圖（編號 1..20，20 號面帶星芒特飾） */
function makeRubyD20FaceTexture(value: number): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  const isMax = value === 20
  const isMin = value === 1

  // 寶石紅深邃漸層底
  const bg = ctx.createRadialGradient(size * 0.46, size * 0.44, 10, size * 0.5, size * 0.52, size * 0.68)
  if (isMax) {
    bg.addColorStop(0, '#c82d2d')
    bg.addColorStop(0.58, '#7a1219')
    bg.addColorStop(1, '#2c0509')
  } else if (isMin) {
    bg.addColorStop(0, '#6d131b')
    bg.addColorStop(0.62, '#3a080e')
    bg.addColorStop(1, '#1a0306')
  } else {
    bg.addColorStop(0, '#a82028')
    bg.addColorStop(0.58, '#620e16')
    bg.addColorStop(1, '#260408')
  }
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, size, size)

  // 微細寶石結晶紋與金砂星點（確定性偽隨機，避免每幀閃爍）
  let seed = value * 2654435761
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 0xffffffff
  }
  for (let i = 0; i < 18; i++) {
    const px = size * (0.2 + rand() * 0.6)
    const py = size * (0.2 + rand() * 0.65)
    const r = 1.2 + rand() * 2.2
    ctx.fillStyle = i % 3 === 0 ? 'rgba(255, 224, 148, 0.24)' : 'rgba(255, 130, 140, 0.14)'
    ctx.beginPath()
    ctx.arc(px, py, r, 0, Math.PI * 2)
    ctx.fill()
  }

  // 20 號面底層星芒光輝
  if (isMax) {
    ctx.save()
    ctx.translate(size * 0.5, size * 0.58)
    ctx.strokeStyle = 'rgba(255, 226, 138, 0.34)'
    ctx.lineWidth = 2
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4
      ctx.beginPath()
      ctx.moveTo(Math.cos(a) * 18, Math.sin(a) * 18)
      ctx.lineTo(Math.cos(a) * 56, Math.sin(a) * 56)
      ctx.stroke()
    }
    ctx.restore()
  }

  // 雙層鎏金三角內框 + 頂角小菱點
  const traceTri = (scale: number) => {
    const cx = size * 0.5
    const cy = size * 0.55
    const pts: [number, number][] = [
      [size * 0.5, size * 0.14],
      [size * 0.86, size * 0.83],
      [size * 0.14, size * 0.83],
    ]
    ctx.beginPath()
    pts.forEach(([x, y], idx) => {
      const sx = cx + (x - cx) * scale
      const sy = cy + (y - cy) * scale
      if (idx === 0) ctx.moveTo(sx, sy)
      else ctx.lineTo(sx, sy)
    })
    ctx.closePath()
  }

  ctx.save()
  ctx.strokeStyle = isMax ? 'rgba(255, 232, 145, 0.92)' : 'rgba(240, 198, 110, 0.72)'
  ctx.lineWidth = 3.4
  traceTri(0.95)
  ctx.stroke()

  ctx.strokeStyle = 'rgba(255, 225, 148, 0.32)'
  ctx.lineWidth = 1.6
  traceTri(0.82)
  ctx.stroke()
  ctx.restore()

  // 銳利燙金襯線刻字（6 / 9 加底線區分）
  const cy = size * 0.59
  const fontSize = isMax ? 76 : 72
  ctx.save()
  ctx.font = `900 ${fontSize}px "Noto Serif TC", "Georgia", serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const label = String(value)

  ctx.lineWidth = 7
  ctx.strokeStyle = 'rgba(22, 3, 6, 0.92)'
  ctx.strokeText(label, size * 0.5, cy)

  const grad = ctx.createLinearGradient(0, cy - 34, 0, cy + 34)
  if (isMax) {
    grad.addColorStop(0, '#fff9d6')
    grad.addColorStop(0.5, '#ffe07d')
    grad.addColorStop(1, '#d99b2e')
  } else if (isMin) {
    grad.addColorStop(0, '#ffd4c8')
    grad.addColorStop(1, '#e88276')
  } else {
    grad.addColorStop(0, '#fff2c4')
    grad.addColorStop(0.55, '#f2c96e')
    grad.addColorStop(1, '#c48d34')
  }
  ctx.fillStyle = grad
  ctx.fillText(label, size * 0.5, cy)

  if (value === 6 || value === 9) {
    ctx.fillStyle = '#f2c96e'
    ctx.fillRect(size * 0.41, cy + fontSize * 0.42, size * 0.18, 5)
  }
  ctx.restore()

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  return tex
}

/** 建立 20 面各帶獨立正立數字的紅寶石 D20，並自動將 20 號面朝上微朝向鏡頭 */
function buildRubyD20(radius: number): THREE.Group {
  const holder = new THREE.Group()
  const raw = new THREE.IcosahedronGeometry(radius, 0)
  const geo = raw.index ? raw.toNonIndexed() : raw
  const pos = geo.getAttribute('position')
  const faceCount = pos.count / 3
  const uvs = new Float32Array(pos.count * 2)
  const materials: THREE.Material[] = []
  let topFaceNormal = new THREE.Vector3(0, 1, 0)

  geo.clearGroups()
  const v0 = new THREE.Vector3()
  const v1 = new THREE.Vector3()
  const v2 = new THREE.Vector3()
  const e1 = new THREE.Vector3()
  const e2 = new THREE.Vector3()
  const n = new THREE.Vector3()
  const center = new THREE.Vector3()
  const uAxis = new THREE.Vector3()
  const vAxis = new THREE.Vector3()

  for (let i = 0; i < faceCount; i++) {
    const i0 = i * 3
    v0.fromBufferAttribute(pos, i0)
    v1.fromBufferAttribute(pos, i0 + 1)
    v2.fromBufferAttribute(pos, i0 + 2)
    e1.subVectors(v1, v0)
    e2.subVectors(v2, v0)
    n.crossVectors(e1, e2).normalize()
    center.copy(v0).add(v1).add(v2).multiplyScalar(1 / 3)
    if (n.dot(center) < 0) n.negate()

    vAxis.subVectors(v0, center).normalize()
    uAxis.crossVectors(vAxis, n).normalize()
    const localPts = [v0, v1, v2].map((p) => {
      const rel = p.clone().sub(center)
      return [rel.dot(uAxis), rel.dot(vAxis)] as const
    })
    const maxR = Math.max(1e-4, ...localPts.map(([ux, vy]) => Math.hypot(ux, vy)))
    for (let k = 0; k < 3; k++) {
      const [ux, vy] = localPts[k]!
      uvs[(i0 + k) * 2] = 0.5 + (ux / maxR) * 0.44
      uvs[(i0 + k) * 2 + 1] = 0.46 + (vy / maxR) * 0.44
    }

    const val = i + 1
    if (val === 20) topFaceNormal = n.clone()
    geo.addGroup(i0, 3, i)
    materials.push(new THREE.MeshPhysicalMaterial({
      map: makeRubyD20FaceTexture(val),
      roughness: 0.18,
      metalness: 0.16,
      clearcoat: 0.92,
      clearcoatRoughness: 0.14,
    }))
  }

  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  geo.computeVertexNormals()

  const mesh = new THREE.Mesh(geo, materials)
  mesh.castShadow = true
  mesh.receiveShadow = true

  // 精緻柔和的香檳金棱線（替代原本生硬純白線）
  const edgeMat = new THREE.LineBasicMaterial({
    color: 0xe6bf6e,
    transparent: true,
    opacity: 0.58,
  })
  mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 12), edgeMat))

  // 將 20 號面精確擺成朝上（對面穩穩貼地！）並微旋向鏡頭方向
  const alignQuat = new THREE.Quaternion().setFromUnitVectors(topFaceNormal.clone().normalize(), new THREE.Vector3(0, 1, 0))
  const yawQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.32)
  mesh.quaternion.copy(yawQuat).multiply(alignQuat)

  // 計算旋轉後最低點，讓底面剛剛好落在桌面 y = 0 上不懸空不穿模
  mesh.updateMatrixWorld(true)
  let minY = Infinity
  const tmp = new THREE.Vector3()
  for (let i = 0; i < pos.count; i++) {
    tmp.fromBufferAttribute(pos, i).applyQuaternion(mesh.quaternion)
    if (tmp.y < minY) minY = tmp.y
  }
  mesh.position.y = -minY

  holder.add(mesh)
  return holder
}

const PIP_LAYOUTS: Record<number, readonly [number, number][]> = {
  1: [[0.5, 0.5]],
  2: [[0.29, 0.29], [0.71, 0.71]],
  3: [[0.27, 0.27], [0.5, 0.5], [0.73, 0.73]],
  4: [[0.3, 0.3], [0.7, 0.3], [0.3, 0.7], [0.7, 0.7]],
  5: [[0.28, 0.28], [0.72, 0.28], [0.5, 0.5], [0.28, 0.72], [0.72, 0.72]],
  6: [[0.3, 0.26], [0.7, 0.26], [0.3, 0.5], [0.7, 0.5], [0.3, 0.74], [0.7, 0.74]],
}

/** 繪製典藏 D6 面貼圖：象牙骨雕（ivory）或黑曜石鑲金（obsidian），附立體凹點、紋理、微倒角暗影與細框 */
function makeDecorD6FaceTexture(value: number, variant: 'ivory' | 'obsidian'): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!

  if (variant === 'ivory') {
    // 溫潤象牙骨雕底色（中心明亮乳白 → 邊緣古暖象牙色）
    const bg = ctx.createRadialGradient(size * 0.42, size * 0.36, 14, size * 0.5, size * 0.5, size * 0.74)
    bg.addColorStop(0, '#fbf3dc')
    bg.addColorStop(0.65, '#ead8b0')
    bg.addColorStop(1, '#cbb17f')
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, size, size)

    // 細緻象牙骨紋
    ctx.strokeStyle = 'rgba(138, 102, 52, 0.08)'
    ctx.lineWidth = 1.5
    for (let i = 0; i < 12; i++) {
      const y = 18 + i * 20
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.bezierCurveTo(size * 0.33, y + (i % 2 === 0 ? 5 : -5), size * 0.66, y - 4, size, y + 2)
      ctx.stroke()
    }

    // 邊緣微倒角圓潤暗影 + 細古銅內框
    const bevel = ctx.createLinearGradient(0, 0, size, size)
    bevel.addColorStop(0, 'rgba(255, 250, 234, 0.45)')
    bevel.addColorStop(0.5, 'rgba(255, 250, 234, 0)')
    bevel.addColorStop(1, 'rgba(92, 62, 26, 0.25)')
    ctx.fillStyle = bevel
    ctx.fillRect(0, 0, size, size)

    ctx.strokeStyle = 'rgba(148, 106, 52, 0.42)'
    ctx.lineWidth = 3
    ctx.strokeRect(18, 18, size - 36, size - 36)
  } else {
    // 深邃黑曜石漸層底（非純黑死塊，帶暖棕黑寶石光感）
    const bg = ctx.createRadialGradient(size * 0.4, size * 0.34, 12, size * 0.5, size * 0.5, size * 0.76)
    bg.addColorStop(0, '#362e29')
    bg.addColorStop(0.58, '#1a1513')
    bg.addColorStop(1, '#0c0908')
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, size, size)

    // 微細暗金脈紋與星砂
    let seed = value * 918273 + 17
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 0xffffffff
    }
    for (let i = 0; i < 20; i++) {
      ctx.fillStyle = i % 3 === 0 ? 'rgba(235, 192, 102, 0.24)' : 'rgba(160, 140, 125, 0.12)'
      ctx.beginPath()
      ctx.arc(20 + rand() * (size - 40), 20 + rand() * (size - 40), 1 + rand() * 1.8, 0, Math.PI * 2)
      ctx.fill()
    }

    // 雙層復古金絲細框 + 四角小裝飾點
    ctx.strokeStyle = 'rgba(230, 186, 98, 0.65)'
    ctx.lineWidth = 3.5
    ctx.strokeRect(16, 16, size - 32, size - 32)
    ctx.strokeStyle = 'rgba(230, 186, 98, 0.26)'
    ctx.lineWidth = 1.5
    ctx.strokeRect(24, 24, size - 48, size - 48)
    const corners: [number, number][] = [[24, 24], [size - 24, 24], [24, size - 24], [size - 24, size - 24]]
    ctx.fillStyle = 'rgba(246, 210, 122, 0.78)'
    for (const [cx, cy] of corners) {
      ctx.beginPath()
      ctx.arc(cx, cy, 3.2, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  // 繪製立體凹刻點數（Pips）
  const pips = PIP_LAYOUTS[value] ?? PIP_LAYOUTS[1]!
  const pipRadius = value === 1 ? 26 : value >= 5 ? 17.5 : 19.5

  for (const [nx, ny] of pips) {
    const px = nx * size
    const py = ny * size

    if (variant === 'ivory') {
      const isAce = value === 1
      // 外緣輕微凹槽高光
      ctx.beginPath()
      ctx.arc(px + 1.5, py + 1.8, pipRadius + 2.5, 0, Math.PI * 2)
      ctx.fillStyle = 'rgba(255, 252, 240, 0.65)'
      ctx.fill()

      // 凹陷點本體（1 點用經典朱紅漆，其餘用深胡桃棕黑）
      const pg = ctx.createRadialGradient(px + pipRadius * 0.22, py + pipRadius * 0.24, 2, px, py, pipRadius)
      if (isAce) {
        pg.addColorStop(0, '#d83a2c')
        pg.addColorStop(0.68, '#9c1b15')
        pg.addColorStop(1, '#4f0c09')
      } else {
        pg.addColorStop(0, '#5a3d24')
        pg.addColorStop(0.62, '#2d1c0f')
        pg.addColorStop(1, '#140b05')
      }
      ctx.beginPath()
      ctx.arc(px, py, pipRadius, 0, Math.PI * 2)
      ctx.fillStyle = pg
      ctx.fill()

      // 1 點額外加細金外環點睛
      if (isAce) {
        ctx.strokeStyle = 'rgba(212, 162, 68, 0.72)'
        ctx.lineWidth = 2.4
        ctx.stroke()
      }
    } else {
      // 黑曜石凹刻燙金點：外圈深槽 + 璀璨金漆點心
      ctx.beginPath()
      ctx.arc(px, py, pipRadius + 3.5, 0, Math.PI * 2)
      ctx.fillStyle = 'rgba(0, 0, 0, 0.82)'
      ctx.fill()

      const pg = ctx.createRadialGradient(px - pipRadius * 0.24, py - pipRadius * 0.26, 2, px, py, pipRadius)
      pg.addColorStop(0, '#fff7cc')
      pg.addColorStop(0.45, '#f2c763')
      pg.addColorStop(0.85, '#b87d24')
      pg.addColorStop(1, '#6e4510')
      ctx.beginPath()
      ctx.arc(px, py, pipRadius, 0, Math.PI * 2)
      ctx.fillStyle = pg
      ctx.fill()

      if (value === 1) {
        ctx.strokeStyle = 'rgba(255, 232, 146, 0.85)'
        ctx.lineWidth = 2.4
        ctx.beginPath()
        ctx.arc(px, py, pipRadius + 8, 0, Math.PI * 2)
        ctx.stroke()
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  return tex
}

/** 建立倒角質感典藏 D6（對立面之和為 7） */
function buildDecorD6(
  side: number,
  variant: 'ivory' | 'obsidian',
  faceOrder: [number, number, number, number, number, number],
): THREE.Group {
  const holder = new THREE.Group()
  const geo = new THREE.BoxGeometry(side, side, side)
  const mats = faceOrder.map((val) =>
    new THREE.MeshPhysicalMaterial({
      map: makeDecorD6FaceTexture(val, variant),
      roughness: variant === 'obsidian' ? 0.18 : 0.28,
      metalness: variant === 'obsidian' ? 0.28 : 0.06,
      clearcoat: variant === 'obsidian' ? 0.95 : 0.65,
      clearcoatRoughness: variant === 'obsidian' ? 0.14 : 0.22,
    }),
  )
  const mesh = new THREE.Mesh(geo, mats)
  mesh.position.y = side / 2
  mesh.castShadow = true
  mesh.receiveShadow = true

  // 柔和精緻棱邊線（黑曜石用低調暖金，象牙用極淺暖褐勾勒倒角）
  const edgeMat = new THREE.LineBasicMaterial({
    color: variant === 'obsidian' ? 0xd9ad54 : 0xa38554,
    transparent: true,
    opacity: variant === 'obsidian' ? 0.45 : 0.28,
  })
  mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMat))

  holder.add(mesh)
  return holder
}

/** 建立酒館桌面右下角的三顆典藏裝飾骰子群組（紅寶石 D20 + 象牙骨雕 D6 + 黑曜石鑲金 D6） */
export function buildDetailedDiceCluster(): THREE.Group {
  const g = new THREE.Group()
  const shadowTex = makeContactShadowTexture()

  // 1. 緋紅寶石鎏金 D20（20 號面朝上閃耀）
  const d20 = buildRubyD20(0.43)
  d20.position.set(0, 0, 0)
  g.add(d20)
  addContactShadow(g, shadowTex, 0, 0, 0.42)

  // 2. 象牙骨雕 D6（右側：頂面 6，前側 5，右側 3，對立面和為 7）
  const d6Ivory = buildDecorD6(0.48, 'ivory', [3, 4, 6, 1, 5, 2])
  d6Ivory.position.set(0.76, 0, 0.18)
  d6Ivory.rotation.y = 0.42
  g.add(d6Ivory)
  addContactShadow(g, shadowTex, 0.76, 0.18, 0.38)

  // 3. 黑曜石鑲金 D6（左側：頂面 5，前側 3，右側 1 醒目亮金點，對立面和為 7）
  const d6Obsidian = buildDecorD6(0.48, 'obsidian', [1, 6, 5, 2, 3, 4])
  d6Obsidian.position.set(-0.62, 0, 0.35)
  d6Obsidian.rotation.y = -0.58
  g.add(d6Obsidian)
  addContactShadow(g, shadowTex, -0.62, 0.35, 0.38)

  return g
}

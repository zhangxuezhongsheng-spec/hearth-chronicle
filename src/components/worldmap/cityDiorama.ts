// L3 高清 3D 城邦微縮沙盤與地下城遺跡生成器（Three.js）：
// - 1024×1024 高清手繪戰略地表貼圖（細膩田壟、等高線、石板街網、河岸石堤、地牢符文裂隙）
// - 多樣化外輪廓（方形宮城／六角星形稜堡／不規則山城／半月海港／橢圓／圓城／無牆開放城鎮與村落）
// - 首尾無縫連續城牆＋垛口＋角樓（徹底消除斷牙牆）
// - 精細多型 3D 屋舍（雙坡人字屋頂＋出簷＋木筋窗格立面貼圖＋煙囪／東方飛簷／沙漠平頂／矮人石屋／精靈木屋／草原氈帳）
// - 專屬 4 類地牢遺跡場景（墓穴斷柱鬼火符文／巨岩洞窟晶石／半塌古殿殘垣／焦岩熔岩火山口）
import * as THREE from 'three'
import { sampleCoastSignedDistance, sampleSeaDirectionWorld } from './proceduralTerrain'
import { WORLD_H, WORLD_W, type ArchStyle, type FootprintShape, type WorldNode } from './worldMapData'
import { disposeTexture } from './threeDispose'

/** 釋放模組層級快取的城邦共享立面／屋瓦貼圖，避免跨 WebGL 上下文殘留顯存 */
export function disposeSharedCityTextures() {
  for (const tex of Object.values(sharedWallTex)) disposeTexture(tex)
  sharedWallTex = {}
  if (sharedRoofTex) {
    disposeTexture(sharedRoofTex)
    sharedRoofTex = null
  }
}

export interface CityDioramaHandle {
  nodeId: string
  group: THREE.Group
  setProgress: (t: number) => void
  dispose: () => void
}

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** 共享半木結構／磚石窗格立面貼圖（快取復用，讓近看每棟屋舍都有窗戶與木樑細節） */
let sharedWallTex: Record<string, THREE.CanvasTexture> = {}
function getFacadeTexture(style: ArchStyle): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  if (sharedWallTex[style]) return sharedWallTex[style]!
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 128
  const ctx = c.getContext('2d')
  if (!ctx) return null

  const base =
    style === 'eastern' ? '#ece4d3'
    : style === 'demon' ? '#47393d'
    : style === 'dwarf' ? '#929aa2'
    : style === 'desert' ? '#d8bd8e'
    : style === 'elf' ? '#e5dfd0'
    : style === 'undersea' ? '#d2eae6'
    : '#eae0c8'
  ctx.fillStyle = base
  ctx.fillRect(0, 0, 128, 128)

  // 石基腰線
  ctx.fillStyle = style === 'demon' ? '#2c2226' : 'rgba(72, 58, 44, 0.34)'
  ctx.fillRect(0, 96, 128, 32)

  // 木樑架／立柱
  const timber = style === 'eastern' ? '#8c2b22' : style === 'demon' ? '#251a1e' : style === 'elf' ? '#6b7e5c' : '#5e432c'
  ctx.fillStyle = timber
  ctx.fillRect(0, 0, 128, 8)
  ctx.fillRect(0, 56, 128, 6)
  for (const x of [0, 42, 84, 120]) ctx.fillRect(x, 0, 8, 128)

  // 暖黃點燈窗格
  const winCol = style === 'demon' ? '#ff6b35' : style === 'undersea' ? '#8cf8ff' : '#ffd884'
  for (const wy of [18, 68]) {
    for (const wx of [15, 57, 97]) {
      ctx.fillStyle = '#332316'
      ctx.fillRect(wx - 2, wy - 2, 18, 22)
      ctx.fillStyle = winCol
      ctx.fillRect(wx, wy, 14, 18)
      ctx.fillStyle = '#4a321f'
      ctx.fillRect(wx + 6, wy, 2, 18)
      ctx.fillRect(wx, wy + 8, 14, 2)
    }
  }

  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  sharedWallTex[style] = tex
  return tex
}

/** 共享瓦片紋理屋頂貼圖 */
let sharedRoofTex: THREE.CanvasTexture | null = null
function getRoofTileTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  if (sharedRoofTex) return sharedRoofTex
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 128
  const ctx = c.getContext('2d')
  if (!ctx) return null
  ctx.fillStyle = '#e8e8e8'
  ctx.fillRect(0, 0, 128, 128)
  for (let y = 0; y < 128; y += 12) {
    ctx.fillStyle = y % 24 === 0 ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.08)'
    ctx.fillRect(0, y, 128, 5)
    ctx.strokeStyle = 'rgba(0,0,0,0.22)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.lineTo(128, y)
    ctx.stroke()
    for (let x = (y % 24 === 0 ? 0 : 8); x < 128; x += 16) {
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(x, y + 12)
      ctx.stroke()
    }
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  sharedRoofTex = tex
  return tex
}

/** 建立真正帶雙坡人字形與出簷的 3D 屋頂幾何體（寬 1.18 × 高 0.65 × 深 1.14，底面在 y=0） */
function createGableRoofGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape()
  const hw = 0.6
  const h = 0.64
  shape.moveTo(-hw, 0)
  shape.lineTo(hw, 0)
  shape.lineTo(0, h)
  shape.closePath()
  const depth = 1.14
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false })
  geo.translate(0, 0, -depth / 2)
  geo.computeVertexNormals()
  return geo
}

/** 依城邦形狀與種子生成精確 2D 多邊形輪廓點（歸一化到 [-cityR, cityR]） */
function buildFootprintPolygon(shape: FootprintShape, cityR: number, seed: number, seaAngle = 0): [number, number][] {
  const rand = mulberry32(seed ^ 0x9931)
  const pts: [number, number][] = []
  if (shape === 'square') {
    const hw = cityR * 0.96
    const hd = cityR * 0.84
    // 每邊細分 3 段，方便門洞與角樓精確定位
    const corners: [number, number][] = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]]
    for (let i = 0; i < 4; i++) {
      const [x0, y0] = corners[i]!
      const [x1, y1] = corners[(i + 1) % 4]!
      for (let s = 0; s < 3; s++) {
        const t = s / 3
        pts.push([x0 + (x1 - x0) * t, y0 + (y1 - y0) * t])
      }
    }
    return pts
  }
  if (shape === 'star_fort') {
    // 六角星形軍事稜堡（外尖角＋內折角，超有辨識度！）
    const n = 12
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * Math.PI * 2 - Math.PI / 2
      const r = i % 2 === 0 ? cityR * 1.08 : cityR * 0.84
      pts.push([Math.cos(ang) * r, Math.sin(ang) * r * 0.94])
    }
    return pts
  }
  if (shape === 'irregular') {
    // 有機不規則多邊形山城／丘陵城（10 個錯落頂點）
    const n = 10
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * Math.PI * 2 + (rand() - 0.5) * 0.16
      const r = cityR * (0.76 + rand() * 0.34)
      pts.push([Math.cos(ang) * r, Math.sin(ang) * r * 0.92])
    }
    return pts
  }
  if (shape === 'crescent') {
    // 半月海灣城（自動背靠真實陸地，面向真實大海方向 seaAngle 敞開港灣！）
    const steps = 12
    const backX = -Math.cos(seaAngle) * cityR * 0.14
    const backZ = -Math.sin(seaAngle) * cityR * 0.14
    for (let i = 0; i <= steps; i++) {
      const ang = seaAngle + Math.PI * 0.44 + (i / steps) * (Math.PI * 1.12)
      const r = cityR * (0.94 + Math.sin(i * 1.1) * 0.05)
      pts.push([Math.cos(ang) * r + backX, Math.sin(ang) * r + backZ])
    }
    return pts
  }
  if (shape === 'oval') {
    const n = 18
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * Math.PI * 2
      pts.push([Math.cos(ang) * cityR * 1.08, Math.sin(ang) * cityR * 0.82])
    }
    return pts
  }
  // circle
  const n = 18
  for (let i = 0; i < n; i++) {
    const ang = (i / n) * Math.PI * 2
    pts.push([Math.cos(ang) * cityR, Math.sin(ang) * cityR])
  }
  return pts
}

/** 射線法判斷點 (x, z) 是否在多邊形內部 */
function pointInPoly(x: number, z: number, poly: [number, number][]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i]!
    const [xj, zj] = poly[j]!
    const intersect = (zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-6) + xi
    if (intersect) inside = !inside
  }
  return inside
}

/** 判斷歸一化點 (nx, ny) ∈ [-1, 1] 是否落於水體範圍 */
function isInWater(layout: WorldNode['profile']['layout'], nx: number, ny: number): boolean {
  if (layout === 'river_cut') {
    const cx = Math.sin(ny * 1.85) * 0.13 - ny * 0.2
    return Math.abs(nx - cx) < 0.085
  }
  if (layout === 'holy_rings') {
    const r = Math.hypot(nx, ny)
    if (Math.abs(r - 0.45) < 0.052) return true
    if (r > 0.42 && (Math.abs(nx) < 0.046 || Math.abs(ny) < 0.046)) return true
    return false
  }
  if (layout === 'canal_capital') {
    if (Math.abs(nx - 0.1 * Math.sin(ny * 2.1)) < 0.048) return true
    if (Math.abs(ny + 0.07 * Math.cos(nx * 2.4)) < 0.042) return true
    return false
  }
  if (layout === 'volcanic_spire') {
    const r = Math.hypot(nx, ny)
    return Math.abs(r - 0.44) < 0.048 || (nx > 0.36 && Math.abs(ny - nx * 0.42) < 0.05)
  }
  if (layout === 'undersea_dome') {
    return Math.hypot(nx, ny) > 0.46
  }
  return false
}

/** 生成 1024×1024 超高清手繪風城池與遺跡地表貼圖（外圈透明無縫融合大地形農田與等高線，城門精準接駁真實官道，內烘焙屋舍立體接觸陰影！） */
function createDioramaGroundTexture(
  node: WorldNode,
  poly: [number, number][],
  radius: number,
  gateAngles: readonly number[],
  housesForShadow: readonly { x: number; z: number; sx: number; sz: number; rot: number }[],
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const size = 768
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const rand = mulberry32(node.seed ^ 0x51a7c9)
  const { layout, footprint, walled, groundColors, waterColor, wallColor } = node.profile
  const cx = size / 2
  const cy = size / 2
  const pxScale = (size * 0.5) / radius
  const toPxX = (wx: number) => cx + wx * pxScale
  const toPxY = (wz: number) => cy + wz * pxScale
  const isDungeon = layout === 'dungeon_site'

  // 1. 僅在遺跡核心或特殊地貌繪製柔和局部底暈，外圈完全留透給 3072×2048 大戰略農田與等高線！
  if (isDungeon) {
    const bgGrad = ctx.createRadialGradient(cx, cy, size * 0.04, cx, cy, size * 0.38)
    if (footprint === 'dungeon_crypt') {
      bgGrad.addColorStop(0, 'rgba(46, 51, 56, 0.92)')
      bgGrad.addColorStop(0.6, 'rgba(59, 70, 61, 0.65)')
      bgGrad.addColorStop(1, 'rgba(45, 59, 46, 0)')
    } else if (footprint === 'dungeon_lava') {
      bgGrad.addColorStop(0, 'rgba(58, 29, 23, 0.95)')
      bgGrad.addColorStop(0.6, 'rgba(76, 44, 34, 0.68)')
      bgGrad.addColorStop(1, 'rgba(49, 32, 26, 0)')
    } else if (footprint === 'dungeon_cave') {
      bgGrad.addColorStop(0, 'rgba(70, 74, 76, 0.9)')
      bgGrad.addColorStop(0.6, 'rgba(85, 93, 83, 0.55)')
      bgGrad.addColorStop(1, 'rgba(85, 93, 83, 0)')
    } else {
      bgGrad.addColorStop(0, 'rgba(106, 101, 84, 0.9)')
      bgGrad.addColorStop(0.6, 'rgba(90, 110, 71, 0.55)')
      bgGrad.addColorStop(1, 'rgba(90, 110, 71, 0)')
    }
    ctx.fillStyle = bgGrad
    ctx.fillRect(0, 0, size, size)
  } else if (!walled) {
    // 無牆城鎮／村落柔和村基草泥過渡暈
    const townGlow = ctx.createRadialGradient(cx, cy, size * 0.05, cx, cy, size * 0.30)
    townGlow.addColorStop(0, groundColors[1])
    townGlow.addColorStop(0.55, 'rgba(138, 132, 98, 0.55)')
    townGlow.addColorStop(1, 'rgba(138, 132, 98, 0)')
    ctx.fillStyle = townGlow
    ctx.fillRect(0, 0, size, size)
  }

  // 2. 專屬地下城地表繪製（符文陣／碎石坑／古殿地磚／火山熔岩池）
  if (isDungeon) {
    // 蜿蜒荒野小徑對準實際進場角度通往地牢入口
    const dAng = gateAngles[0] ?? Math.PI * 0.5
    ctx.save()
    ctx.strokeStyle = 'rgba(48, 42, 32, 0.55)'
    ctx.lineWidth = 16
    ctx.beginPath()
    ctx.moveTo(cx + Math.cos(dAng) * size * 0.46, cy + Math.sin(dAng) * size * 0.46)
    ctx.quadraticCurveTo(
      cx + Math.cos(dAng + 0.18) * size * 0.24,
      cy + Math.sin(dAng + 0.18) * size * 0.24,
      cx,
      cy,
    )
    ctx.stroke()
    ctx.strokeStyle = '#bfb294'
    ctx.lineWidth = 10
    ctx.stroke()
    ctx.restore()

    if (footprint === 'dungeon_crypt') {
      ctx.save()
      const glow = ctx.createRadialGradient(cx, cy, 10, cx, cy, 155)
      glow.addColorStop(0, 'rgba(130, 88, 210, 0.48)')
      glow.addColorStop(0.55, 'rgba(72, 148, 132, 0.2)')
      glow.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = glow
      ctx.beginPath()
      ctx.arc(cx, cy, 155, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = 'rgba(182, 140, 255, 0.78)'
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.arc(cx, cy, 88, 0, Math.PI * 2)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(cx, cy, 118, 0, Math.PI * 2)
      ctx.stroke()
      for (let i = 0; i < 6; i++) {
        const a1 = (i / 6) * Math.PI * 2
        const a2 = ((i + 2) / 6) * Math.PI * 2
        ctx.beginPath()
        ctx.moveTo(cx + Math.cos(a1) * 88, cy + Math.sin(a1) * 88)
        ctx.lineTo(cx + Math.cos(a2) * 88, cy + Math.sin(a2) * 88)
        ctx.stroke()
      }
      ctx.restore()
    } else if (footprint === 'dungeon_lava') {
      ctx.save()
      const lava = ctx.createRadialGradient(cx, cy, 12, cx, cy, 160)
      lava.addColorStop(0, '#ffae34')
      lava.addColorStop(0.42, '#ff4814')
      lava.addColorStop(0.72, '#5a1e14')
      lava.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = lava
      ctx.beginPath()
      ctx.arc(cx, cy, 160, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = '#ff6d24'
      ctx.lineWidth = 6
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + 0.4
        ctx.beginPath()
        ctx.moveTo(cx, cy)
        ctx.lineTo(cx + Math.cos(a) * 230, cy + Math.sin(a) * 230)
        ctx.stroke()
      }
      ctx.restore()
    } else if (footprint === 'dungeon_ruin') {
      ctx.save()
      ctx.fillStyle = '#928876'
      ctx.fillRect(cx - 125, cy - 95, 250, 190)
      ctx.strokeStyle = 'rgba(46, 40, 32, 0.5)'
      ctx.lineWidth = 2
      for (let x = cx - 125; x <= cx + 125; x += 25) {
        ctx.beginPath(); ctx.moveTo(x, cy - 95); ctx.lineTo(x, cy + 95); ctx.stroke()
      }
      for (let y = cy - 95; y <= cy + 95; y += 25) {
        ctx.beginPath(); ctx.moveTo(cx - 125, y); ctx.lineTo(cx + 125, y); ctx.stroke()
      }
      ctx.restore()
    } else {
      ctx.save()
      const pit = ctx.createRadialGradient(cx, cy - 12, 10, cx, cy, 140)
      pit.addColorStop(0, '#121518')
      pit.addColorStop(0.5, '#2b3036')
      pit.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = pit
      ctx.beginPath()
      ctx.arc(cx, cy, 140, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }
  } else {
    // 3. 城牆外護城環道與牆根陰影（復刻參考視頻 #07~#09 城牆外一圈淺色環城路！）
    if (walled && poly.length >= 3) {
      ctx.save()
      ctx.beginPath()
      poly.forEach(([px, pz], i) => {
        if (i === 0) ctx.moveTo(toPxX(px), toPxY(pz))
        else ctx.lineTo(toPxX(px), toPxY(pz))
      })
      if (footprint !== 'crescent') ctx.closePath()
      ctx.lineJoin = 'round'
      // 外側護城淺草壕影
      ctx.strokeStyle = 'rgba(32, 42, 28, 0.48)'
      ctx.lineWidth = 34
      ctx.stroke()
      // 環城碎石巡邏道
      ctx.strokeStyle = '#d8cfb8'
      ctx.lineWidth = 18
      ctx.stroke()
      ctx.restore()
    }

    // 4. 城外真實官道直插城門（與世界道路 entryAngles 100% 嚴絲合縫對齊，寬度精細收斂不誇張！）
    ctx.save()
    ctx.lineCap = 'round'
    for (const ang of gateAngles) {
      const endX = cx + Math.cos(ang) * size * 0.485
      const endY = cy + Math.sin(ang) * size * 0.485
      ctx.strokeStyle = 'rgba(48, 42, 30, 0.62)'
      ctx.lineWidth = node.category === 'village' ? 10.5 : 14.5
      ctx.beginPath()
      ctx.moveTo(cx, cy)
      ctx.lineTo(endX, endY)
      ctx.stroke()

      ctx.strokeStyle = layout === 'volcanic_spire' ? '#7a5a4a' : '#e2d8c0'
      ctx.lineWidth = node.category === 'village' ? 6.8 : 9.5
      ctx.stroke()
    }
    ctx.restore()

    // 5. 城內街坊基底、放射＋環狀街巷網與集市大廣場（復刻視頻 #08/#09 細膩街區！）
    ctx.save()
    if (walled && poly.length >= 3) {
      ctx.beginPath()
      poly.forEach(([px, pz], i) => {
        if (i === 0) ctx.moveTo(toPxX(px), toPxY(pz))
        else ctx.lineTo(toPxX(px), toPxY(pz))
      })
      ctx.closePath()
      ctx.fillStyle =
        layout === 'volcanic_spire' ? '#46373a'
        : layout === 'undersea_dome' ? '#cbe3df'
        : '#cec2a6'
      ctx.fill()
      ctx.clip()

      // 街坊草院微色塊（讓屋舍後院有淡淡綠意與泥土層次）
      for (let i = 0; i < 36; i++) {
        const bx = cx + (rand() - 0.5) * size * 0.42
        const by = cy + (rand() - 0.5) * size * 0.42
        ctx.fillStyle = i % 2 === 0 ? 'rgba(98, 114, 72, 0.24)' : 'rgba(156, 142, 112, 0.25)'
        ctx.fillRect(bx - 24, by - 18, 48, 36)
      }

      // 次級街巷網（深邊＋亮石板面）
      const ringR1 = size * 0.125
      const ringR2 = size * 0.195
      ctx.strokeStyle = 'rgba(68, 56, 40, 0.42)'
      ctx.lineWidth = 9
      ctx.beginPath(); ctx.arc(cx, cy, ringR1, 0, Math.PI * 2); ctx.stroke()
      ctx.beginPath(); ctx.arc(cx, cy, ringR2, 0, Math.PI * 2); ctx.stroke()
      ctx.strokeStyle = '#dfd6be'
      ctx.lineWidth = 5.5
      ctx.beginPath(); ctx.arc(cx, cy, ringR1, 0, Math.PI * 2); ctx.stroke()
      ctx.beginPath(); ctx.arc(cx, cy, ringR2, 0, Math.PI * 2); ctx.stroke()

      // 貫通各城門的城內主幹大街
      for (const ang of gateAngles) {
        ctx.strokeStyle = 'rgba(64, 52, 36, 0.48)'
        ctx.lineWidth = 15
        ctx.beginPath()
        ctx.moveTo(cx, cy)
        ctx.lineTo(cx + Math.cos(ang) * size * 0.48, cy + Math.sin(ang) * size * 0.48)
        ctx.stroke()
        ctx.strokeStyle = '#ebe3ce'
        ctx.lineWidth = 10
        ctx.stroke()
      }

      // 中心主聖殿圓形石板廣場＋東南側方形集市大廣場（復刻視頻 #08 右下市集廣場！）
      const mainPlzX = layout === 'river_cut' ? toPxX(-radius * 0.13) : cx
      const mainPlzY = layout === 'river_cut' ? toPxY(-radius * 0.05) : cy
      ctx.fillStyle = '#e5dcc6'
      ctx.strokeStyle = 'rgba(68, 54, 38, 0.55)'
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.arc(mainPlzX, mainPlzY, 44, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()

      const mktX = cx + size * 0.085
      const mktY = cy + size * 0.075
      ctx.fillStyle = '#ddd3ba'
      ctx.fillRect(mktX - 38, mktY - 30, 76, 60)
      ctx.strokeRect(mktX - 38, mktY - 30, 76, 60)
      // 市集攤位小排紋
      ctx.fillStyle = 'rgba(150, 118, 78, 0.45)'
      for (let sy = -20; sy <= 18; sy += 12) {
        ctx.fillRect(mktX - 28, mktY + sy, 22, 6)
        ctx.fillRect(mktX + 4, mktY + sy, 22, 6)
      }
    } else {
      const plzR = node.category === 'village' ? 30 : 48
      ctx.beginPath()
      ctx.arc(cx, cy, plzR, 0, Math.PI * 2)
      ctx.fillStyle = node.category === 'village' ? '#cbb892' : '#ddd2b6'
      ctx.fill()
    }
    ctx.restore()

    // 6. 聚落河道／運河／海灣＋石砌護岸堤壩（復刻視頻 #07~#09 穿城大河與白石河堤！）
    ctx.save()
    if (layout === 'river_cut') {
      ctx.beginPath()
      for (let y = 0; y <= size; y += 10) {
        const ny = (y / size) * 2 - 1
        const nx = Math.sin(ny * 1.85) * 0.13 - ny * 0.2
        const x = (nx * 0.5 + 0.5) * size
        if (y === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.lineCap = 'butt'
      // 城內石砌護岸白石堤邊
      ctx.strokeStyle = '#d6cebc'
      ctx.lineWidth = 96
      ctx.stroke()
      ctx.strokeStyle = '#183f54'
      ctx.lineWidth = 82
      ctx.stroke()
      ctx.strokeStyle = waterColor
      ctx.lineWidth = 64
      ctx.stroke()
      ctx.strokeStyle = 'rgba(182, 232, 246, 0.28)'
      ctx.lineWidth = 20
      ctx.stroke()
    } else if (layout === 'holy_rings') {
      const rPx = size * 0.236
      const rInner = size * 0.115
      // 外聖環護城河（白石護堤＋深碧聖水，去除生硬外伸斷頭水道！）
      ctx.strokeStyle = '#d8d0be'
      ctx.lineWidth = 44
      ctx.beginPath(); ctx.arc(cx, cy, rPx, 0, Math.PI * 2); ctx.stroke()
      ctx.strokeStyle = '#1b475d'
      ctx.lineWidth = 34
      ctx.stroke()
      ctx.strokeStyle = waterColor
      ctx.lineWidth = 25
      ctx.stroke()
      // 城內聖泉內環水渠
      ctx.strokeStyle = '#d6cebc'
      ctx.lineWidth = 16
      ctx.beginPath(); ctx.arc(cx, cy, rInner, 0, Math.PI * 2); ctx.stroke()
      ctx.strokeStyle = waterColor
      ctx.lineWidth = 9
      ctx.stroke()
      // 各城門跨越外護城河的白石拱橋（與進城官道方向 100% 對齊！）
      ctx.lineCap = 'butt'
      for (const ga of gateAngles) {
        const bx0 = cx + Math.cos(ga) * (rPx - 24)
        const by0 = cy + Math.sin(ga) * (rPx - 24)
        const bx1 = cx + Math.cos(ga) * (rPx + 24)
        const by1 = cy + Math.sin(ga) * (rPx + 24)
        ctx.strokeStyle = 'rgba(42, 36, 26, 0.72)'
        ctx.lineWidth = 18
        ctx.beginPath(); ctx.moveTo(bx0, by0); ctx.lineTo(bx1, by1); ctx.stroke()
        ctx.strokeStyle = '#ebe3cf'
        ctx.lineWidth = 12
        ctx.stroke()
      }
    } else if (layout === 'canal_capital') {
      ctx.strokeStyle = '#d6cebc'
      ctx.lineWidth = 52
      ctx.beginPath()
      for (let y = 0; y <= size; y += 12) {
        const ny = (y / size) * 2 - 1
        const x = ((0.1 * Math.sin(ny * 2.1)) * 0.5 + 0.5) * size
        if (y === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.stroke()
      ctx.strokeStyle = waterColor
      ctx.lineWidth = 36
      ctx.stroke()
      ctx.beginPath()
      for (let x = 0; x <= size; x += 12) {
        const nx = (x / size) * 2 - 1
        const y = ((-0.07 * Math.cos(nx * 2.4)) * 0.5 + 0.5) * size
        if (x === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.strokeStyle = waterColor
      ctx.lineWidth = 28
      ctx.stroke()
    } else if (layout === 'volcanic_spire') {
      ctx.strokeStyle = '#ff5a1f'
      ctx.shadowColor = '#ff3800'
      ctx.shadowBlur = 22
      ctx.lineWidth = 32
      ctx.beginPath()
      ctx.arc(cx, cy, size * 0.225, 0, Math.PI * 2)
      ctx.stroke()
    } else if (layout === 'undersea_dome') {
      const seaGrad = ctx.createRadialGradient(cx, cy, size * 0.18, cx, cy, size * 0.48)
      seaGrad.addColorStop(0, 'rgba(58, 183, 198, 0.85)')
      seaGrad.addColorStop(0.5, 'rgba(29, 101, 128, 0.55)')
      seaGrad.addColorStop(1, 'rgba(16, 59, 82, 0)')
      ctx.fillStyle = seaGrad
      ctx.fillRect(0, 0, size, size)
    }
    ctx.restore()

    // 7. 為每一棟 3D 屋舍烘焙斜向立體地面接觸投影（Drop Shadow — 讓上百棟房子紮實長在街區上！）
    if (housesForShadow.length) {
      ctx.save()
      ctx.fillStyle = 'rgba(20, 16, 12, 0.42)'
      for (const h of housesForShadow) {
        ctx.save()
        ctx.translate(toPxX(h.x) + 4.2, toPxY(h.z) + 4.8)
        ctx.rotate(-h.rot)
        const pw = h.sx * pxScale * 1.06
        const pd = h.sz * pxScale * 1.06
        ctx.fillRect(-pw / 2, -pd / 2, pw, pd)
        ctx.restore()
      }
      ctx.restore()
    }
  }

  // 8. 真實海洋岸線精確裁切＋港口花崗岩海堤石岸（徹底消除假海貼片吃島，讓 L1/L2/L3 海岸線 100% 重合！）
  if (layout !== 'undersea_dome') {
    const maskStep = 4
    const mw = size / maskStep
    const oceanCanvas = document.createElement('canvas')
    oceanCanvas.width = mw
    oceanCanvas.height = mw
    const oCtx = oceanCanvas.getContext('2d')!
    const oImg = oCtx.createImageData(mw, mw)
    const oData = oImg.data

    const quayCanvas = document.createElement('canvas')
    quayCanvas.width = mw
    quayCanvas.height = mw
    const qCtx = quayCanvas.getContext('2d')!
    const qImg = qCtx.createImageData(mw, mw)
    const qData = qImg.data
    let hasOcean = false
    let hasQuay = false

    for (let my = 0; my < mw; my++) {
      const lz = ((my + 0.5) / mw * 2 - 1) * radius
      const v = Math.max(0, Math.min(1, (node.wz + lz) / WORLD_H + 0.5))
      for (let mx = 0; mx < mw; mx++) {
        const lx = ((mx + 0.5) / mw * 2 - 1) * radius
        const u = Math.max(0, Math.min(1, (node.wx + lx) / WORLD_W + 0.5))
        const cDist = sampleCoastSignedDistance(u, v)
        const idx = (my * mw + mx) * 4
        if (cDist < 0.0005) {
          hasOcean = true
          const eraseAlpha = Math.round(Math.min(1, (0.0005 - cDist) / 0.003) * 255)
          oData[idx] = oData[idx + 1] = oData[idx + 2] = 255
          oData[idx + 3] = eraseAlpha
        } else if (layout === 'harbor_bay' && cDist < 0.0055 && Math.hypot(lx, lz) < radius * 0.48) {
          hasQuay = true
          qData[idx] = 206
          qData[idx + 1] = 198
          qData[idx + 2] = 180
          qData[idx + 3] = Math.round((1 - cDist / 0.0055) * 235)
        }
      }
    }
    if (hasQuay) {
      qCtx.putImageData(qImg, 0, 0)
      ctx.save()
      ctx.drawImage(quayCanvas, 0, 0, size, size)
      ctx.restore()
    }
    if (hasOcean) {
      oCtx.putImageData(oImg, 0, 0)
      ctx.save()
      ctx.globalCompositeOperation = 'destination-out'
      ctx.drawImage(oceanCanvas, 0, 0, size, size)
      ctx.restore()
    }
    oceanCanvas.width = 0
    oceanCanvas.height = 0
    quayCanvas.width = 0
    quayCanvas.height = 0
  }

  // 9. 外緣平滑羽化遮罩（消除方形貼圖邊界）
  ctx.save()
  ctx.globalCompositeOperation = 'destination-in'
  const mask = ctx.createRadialGradient(cx, cy, size * 0.34, cx, cy, size * 0.495)
  mask.addColorStop(0, 'rgba(255,255,255,1)')
  mask.addColorStop(0.76, 'rgba(255,255,255,0.98)')
  mask.addColorStop(0.92, 'rgba(255,255,255,0.35)')
  mask.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = mask
  ctx.fillRect(0, 0, size, size)
  ctx.restore()

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  return tex
}

/** 構建專屬地下城 3D 遺跡場景（墓穴／洞窟／古殿廢墟／熔岩火山口） */
function buildDungeonMeshes(
  node: WorldNode,
  buildGroup: THREE.Group,
  radius: number,
  trackMat: <T extends THREE.Material>(m: T, base?: number) => T,
  disposables: { dispose: () => void }[],
) {
  const rand = mulberry32(node.seed ^ 0x7713)
  const fp = node.profile.footprint
  const rockMat = trackMat(new THREE.MeshStandardMaterial({ color: '#585c60', roughness: 0.92 }))
  const darkRockMat = trackMat(new THREE.MeshStandardMaterial({ color: '#2f2d32', roughness: 0.9 }))
  const mossyStoneMat = trackMat(new THREE.MeshStandardMaterial({ color: '#787564', roughness: 0.88 }))

  if (fp === 'dungeon_crypt') {
    // 墓穴石拱入口＋發光鬼火柱＋24 座錯落歪斜墓碑＋枯木
    const glowMat = trackMat(new THREE.MeshStandardMaterial({ color: '#9c78ff', emissive: '#764dff', emissiveIntensity: 1.5 }))
    const pillarG = new THREE.BoxGeometry(0.24, 0.95, 0.24)
    const lintelG = new THREE.BoxGeometry(1.15, 0.22, 0.3)
    const graveG = new THREE.BoxGeometry(0.14, 0.28, 0.06)
    const orbG = new THREE.OctahedronGeometry(0.12)
    disposables.push(pillarG, lintelG, graveG, orbG)

    // 主墓門石拱
    const pL = new THREE.Mesh(pillarG, mossyStoneMat); pL.position.set(-0.42, 0.47, -0.2)
    const pR = new THREE.Mesh(pillarG, mossyStoneMat); pR.position.set(0.42, 0.47, -0.2)
    const top = new THREE.Mesh(lintelG, mossyStoneMat); top.position.set(0, 1.0, -0.2); top.rotation.z = 0.05
    const voidDoor = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.82, 0.14), darkRockMat)
    voidDoor.position.set(0, 0.41, -0.22)
    disposables.push(voidDoor.geometry)
    buildGroup.add(pL, pR, top, voidDoor)

    // 4 顆懸浮鬼火符文石
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4
      const o = new THREE.Mesh(orbG, glowMat)
      o.position.set(Math.cos(a) * 1.05, 0.42 + (i % 2) * 0.15, Math.sin(a) * 1.05)
      buildGroup.add(o)
    }

    // 墓碑群與斷柱
    const graves = new THREE.InstancedMesh(graveG, mossyStoneMat, 26)
    const d = new THREE.Object3D()
    for (let i = 0; i < 26; i++) {
      const a = rand() * Math.PI * 2
      const r = 0.9 + rand() * (radius * 0.36)
      d.position.set(Math.cos(a) * r, 0.13, Math.sin(a) * r)
      d.rotation.set((rand() - 0.5) * 0.35, rand() * Math.PI, (rand() - 0.5) * 0.35)
      const s = 0.75 + rand() * 0.7
      d.scale.set(s, s * (0.8 + rand() * 0.6), s)
      d.updateMatrix()
      graves.setMatrixAt(i, d.matrix)
    }
    graves.instanceMatrix.needsUpdate = true
    buildGroup.add(graves)
  } else if (fp === 'dungeon_lava') {
    // 焦岩火山口＋猙獰黑曜石尖刺環＋發光岩漿心
    const lavaMat = trackMat(new THREE.MeshStandardMaterial({ color: '#ff5c1a', emissive: '#ff3400', emissiveIntensity: 1.8 }))
    const coreG = new THREE.CylinderGeometry(0.75, 0.9, 0.14, 16)
    const spikeG = new THREE.ConeGeometry(0.28, 1.35, 5)
    disposables.push(coreG, spikeG)
    const core = new THREE.Mesh(coreG, lavaMat)
    core.position.y = 0.08
    buildGroup.add(core)
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + rand() * 0.2
      const r = 0.95 + rand() * 0.85
      const sp = new THREE.Mesh(spikeG, darkRockMat)
      const sc = 0.55 + rand() * 0.85
      sp.scale.set(sc, sc * (0.8 + rand() * 0.6), sc)
      sp.position.set(Math.cos(a) * r, 0.48 * sc, Math.sin(a) * r)
      sp.rotation.set((rand() - 0.5) * 0.45, rand() * Math.PI, (rand() - 0.5) * 0.45)
      buildGroup.add(sp)
    }
  } else if (fp === 'dungeon_cave') {
    // 嶙峋巨岩山洞口＋發光晶石簇
    const crystalMat = trackMat(new THREE.MeshStandardMaterial({ color: '#58e4ff', emissive: '#22b8e6', emissiveIntensity: 1.35 }))
    const rockG = new THREE.DodecahedronGeometry(0.65, 0)
    const crysG = new THREE.ConeGeometry(0.12, 0.52, 5)
    disposables.push(rockG, crysG)
    const boulders: [number, number, number, number][] = [
      [0, 0.65, -0.55, 1.45], [-0.95, 0.42, -0.15, 1.05], [0.95, 0.45, -0.1, 1.1],
      [-0.6, 0.85, -0.7, 0.95], [0.65, 0.82, -0.65, 1.0], [0, 0.35, -0.05, 0.72],
    ]
    boulders.forEach(([x, y, z, s], idx) => {
      const m = new THREE.Mesh(rockG, idx === 5 ? darkRockMat : rockMat)
      m.position.set(x, y, z)
      m.scale.set(s * 1.1, s * 0.88, s)
      m.rotation.set(rand(), rand(), rand())
      buildGroup.add(m)
    })
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 1.4 - Math.PI * 0.2
      const cr = new THREE.Mesh(crysG, crystalMat)
      cr.position.set(Math.cos(a) * (0.9 + rand() * 0.6), 0.24, Math.sin(a) * (0.8 + rand() * 0.5) + 0.3)
      cr.rotation.set((rand() - 0.5) * 0.5, rand() * Math.PI, (rand() - 0.5) * 0.5)
      buildGroup.add(cr)
    }
  } else {
    // 古遺跡／修道院／聖殿：半塌殘垣斷壁＋傾倒柱廊＋中央祭壇
    const colG = new THREE.CylinderGeometry(0.11, 0.13, 0.9, 8)
    const wallG = new THREE.BoxGeometry(1.0, 0.65, 0.16)
    const altarG = new THREE.BoxGeometry(0.55, 0.34, 0.55)
    const gemG = new THREE.OctahedronGeometry(0.15)
    const goldMat = trackMat(new THREE.MeshStandardMaterial({ color: '#e6c266', emissive: '#946e1c', emissiveIntensity: 0.7 }))
    disposables.push(colG, wallG, altarG, gemG)

    const altar = new THREE.Mesh(altarG, mossyStoneMat); altar.position.y = 0.17
    const gem = new THREE.Mesh(gemG, goldMat); gem.position.y = 0.52
    buildGroup.add(altar, gem)

    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2
      const col = new THREE.Mesh(colG, mossyStoneMat)
      const broken = i % 3 === 0
      col.scale.set(1, broken ? 0.45 + rand() * 0.3 : 0.9 + rand() * 0.3, 1)
      col.position.set(Math.cos(a) * 1.05, 0.35, Math.sin(a) * 0.85)
      if (i === 2) { col.rotation.z = Math.PI / 2; col.position.y = 0.14 }
      buildGroup.add(col)
    }
    for (const [wx, wz, ry] of [[-1.1, -0.8, 0.15], [1.15, -0.7, -0.25], [0, -1.25, 0]] as const) {
      const w = new THREE.Mesh(wallG, mossyStoneMat)
      w.position.set(wx, 0.32, wz)
      w.rotation.y = ry
      buildGroup.add(w)
    }
  }
}

/** 創建高清 3D 城邦微縮沙盤或專屬地下城遺跡（支援真實世界官道方向 entryAngles 精準對接城門與城內主街！） */
export function createCityDiorama(node: WorldNode, entryAngles?: readonly number[]): CityDioramaHandle {
  const group = new THREE.Group()
  const rand = mulberry32(node.seed)
  const { layout, footprint, archStyle, walled, roofColors, wallColor, scale, waterColor, waterGlow } = node.profile

  const radius = 5.4 * scale
  const cityR = radius * (node.category === 'capital' ? 0.46 : node.category === 'city' ? 0.44 : node.category === 'village' ? 0.34 : 0.4)
  const seaAngle = sampleSeaDirectionWorld(node.wx, node.wz)
  const isOceanLocal = (lx: number, lz: number) => {
    if (layout === 'undersea_dome') return false
    const u = Math.max(0, Math.min(1, (node.wx + lx) / WORLD_W + 0.5))
    const v = Math.max(0, Math.min(1, (node.wz + lz) / WORLD_H + 0.5))
    return sampleCoastSignedDistance(u, v) < 0.0018
  }
  const poly = layout === 'dungeon_site' || footprint === 'open' ? [] : buildFootprintPolygon(footprint, cityR, node.seed, seaAngle)

  // 整理進城官道方向角（優先採用真實世界道路連接角，並剔除朝向大海的方向！）
  const gateAngles: number[] = []
  const normAng = (a: number) => {
    let r = a % (Math.PI * 2)
    if (r < 0) r += Math.PI * 2
    return r
  }
  const angDiff = (a: number, b: number) => {
    const d = Math.abs(normAng(a) - normAng(b))
    return Math.min(d, Math.PI * 2 - d)
  }
  if (entryAngles && entryAngles.length > 0) {
    for (const raw of entryAngles) {
      const a = normAng(raw)
      if (!gateAngles.some((g) => angDiff(g, a) < 0.36)) gateAngles.push(a)
    }
  }
  if (gateAngles.length === 0) {
    const fallbackCount = layout === 'dungeon_site' ? 1 : node.category === 'village' ? 3 : 5
    for (let k = 0; k < fallbackCount; k++) {
      const cand = normAng(seaAngle + Math.PI + ((k - (fallbackCount - 1) / 2) / Math.max(1, fallbackCount)) * Math.PI * 1.15)
      if (!isOceanLocal(Math.cos(cand) * cityR * 1.15, Math.sin(cand) * cityR * 1.15)) {
        if (!gateAngles.some((g) => angDiff(g, cand) < 0.34)) gateAngles.push(cand)
      }
    }
  }

  // 預先排布街坊 3D 屋舍（先算座標再烘焙地面接觸投影，並嚴格讓開真實大海、主幹大街與市集廣場！）
  const centerX = layout === 'river_cut' ? -cityR * 0.3 : layout === 'harbor_bay' ? -Math.cos(seaAngle) * cityR * 0.22 : 0
  const centerZ = layout === 'river_cut' ? -cityR * 0.12 : layout === 'harbor_bay' ? -Math.sin(seaAngle) * cityR * 0.22 : 0
  const mktWorldX = layout === 'harbor_bay' ? -Math.cos(seaAngle + 0.5) * radius * 0.16 : radius * 0.17
  const mktWorldZ = layout === 'harbor_bay' ? -Math.sin(seaAngle + 0.5) * radius * 0.16 : radius * 0.15

  const houses: { x: number; z: number; sx: number; sy: number; sz: number; rot: number; color: string; isL: boolean }[] = []
  if (layout !== 'dungeon_site') {
    const houseTarget =
      node.category === 'capital' ? 215
      : node.category === 'city' ? 155
      : node.category === 'port' ? 105
      : node.category === 'town' ? 82
      : node.category === 'fort' ? 44
      : 28

    const nearAvenue = (x: number, z: number) => {
      for (const ga of gateAngles) {
        const dx = Math.cos(ga)
        const dz = Math.sin(ga)
        const proj = x * dx + z * dz
        if (proj > -0.15) {
          const perp = Math.abs(x * dz - z * dx)
          if (perp < (node.category === 'village' ? 0.17 : 0.23)) return ga
        }
      }
      return null
    }

    let attempts = 0
    while (houses.length < houseTarget && attempts < houseTarget * 12) {
      attempts++
      const ang = rand() * Math.PI * 2
      const rFrac = 0.14 + Math.sqrt(rand()) * (walled ? 0.78 : 0.85)
      const x = Math.cos(ang) * cityR * rFrac + (layout === 'harbor_bay' ? -Math.cos(seaAngle) * cityR * 0.14 : 0)
      const z = Math.sin(ang) * cityR * rFrac + (layout === 'harbor_bay' ? -Math.sin(seaAngle) * cityR * 0.14 : 0)
      if (isOceanLocal(x, z)) continue
      if (walled && poly.length >= 3 && footprint !== 'crescent' && !pointInPoly(x, z, poly)) continue
      if (footprint === 'crescent' && Math.hypot(x + Math.cos(seaAngle) * cityR * 0.14, z + Math.sin(seaAngle) * cityR * 0.14) > cityR * 0.90) continue
      if (Math.hypot(x - centerX, z - centerZ) < (node.category === 'village' ? 0.42 : 0.58)) continue
      if (walled && Math.abs(x - mktWorldX) < 0.40 && Math.abs(z - mktWorldZ) < 0.32) continue
      if (isInWater(layout, x / radius, z / radius)) continue
      if (nearAvenue(x, z) !== null) continue
      if (houses.some((h) => Math.hypot(h.x - x, h.z - z) < 0.19)) continue

      // 朝向對齊最近的主街或環街切線，讓整座城池呈現真實中世紀街坊秩序感！
      let bestGate = gateAngles[0] ?? 0
      let minAngD = Infinity
      for (const ga of gateAngles) {
        const d = angDiff(ang, ga)
        if (d < minAngD) { minAngD = d; bestGate = ga }
      }
      const streetRot =
        archStyle === 'eastern' || footprint === 'square'
          ? (rand() > 0.5 ? 0 : Math.PI / 2)
          : minAngD < 0.42
            ? -bestGate + (rand() - 0.5) * 0.14
            : -ang + Math.PI * 0.5 + (rand() - 0.5) * 0.22

      const big = (node.category === 'capital' || node.category === 'city') && rand() < 0.28
      houses.push({
        x,
        z,
        sx: (big ? 0.20 : 0.135) + rand() * 0.095,
        sy: (big ? 0.19 : 0.13) + rand() * 0.105 + (1 - rFrac) * 0.06,
        sz: (big ? 0.26 : 0.175) + rand() * 0.13,
        rot: streetRot,
        color: roofColors[Math.floor(rand() * roofColors.length)]!,
        isL: big && rand() < 0.52,
      })
    }
  }

  const disposables: { dispose: () => void }[] = []
  const fadeMats: { mat: THREE.Material; baseOpacity: number }[] = []

  const trackMat = <T extends THREE.Material>(mat: T, baseOpacity = 1): T => {
    mat.transparent = true
    mat.opacity = 0
    fadeMats.push({ mat, baseOpacity })
    disposables.push(mat)
    return mat
  }

  // 1. 1024×1024 高清手繪圓形羽化地表（外圈透明接農田，內含屋舍接觸陰影與對齊城門大道！）
  const groundTex = createDioramaGroundTexture(node, poly, radius, gateAngles, houses)
  if (groundTex) disposables.push(groundTex)
  const groundGeo = new THREE.PlaneGeometry(radius * 2, radius * 2)
  disposables.push(groundGeo)
  const groundMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: groundTex,
      roughness: 0.9,
      metalness: 0.04,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
    1,
  )
  const groundMesh = new THREE.Mesh(groundGeo, groundMat)
  groundMesh.rotation.x = -Math.PI / 2
  groundMesh.position.y = 0.09
  groundMesh.receiveShadow = true
  group.add(groundMesh)

  const buildGroup = new THREE.Group()
  buildGroup.position.y = 0.1
  group.add(buildGroup)

  // 地牢遺跡直接走專屬 3D 場景分支！
  if (layout === 'dungeon_site') {
    buildDungeonMeshes(node, buildGroup, radius, trackMat, disposables)
  } else {
    const wallMat = trackMat(new THREE.MeshStandardMaterial({ color: wallColor, roughness: 0.8, metalness: 0.08 }))
    const trimMat = trackMat(new THREE.MeshStandardMaterial({ color: '#6b5a47', roughness: 0.85 }))
    const darkStoneMat = trackMat(new THREE.MeshStandardMaterial({ color: '#4d413b', roughness: 0.88 }))
    const goldMat = trackMat(new THREE.MeshStandardMaterial({ color: '#e6be60', roughness: 0.34, metalness: 0.66 }))

    // 2. 首尾無縫多邊形城牆＋真實官道城門開口＋雙子城門塔樓＋角樓
    if (walled && layout === 'undersea_dome') {
      const domeGeo = new THREE.SphereGeometry(cityR * 1.05, 32, 18, 0, Math.PI * 2, 0, Math.PI * 0.5)
      disposables.push(domeGeo)
      const domeMat = trackMat(
        new THREE.MeshPhysicalMaterial({
          color: '#8cf4ff',
          emissive: '#1e6e7a',
          emissiveIntensity: 0.4,
          roughness: 0.12,
          metalness: 0.1,
          depthWrite: false,
        }),
        0.3,
      )
      buildGroup.add(new THREE.Mesh(domeGeo, domeMat))
      const rimGeo = new THREE.TorusGeometry(cityR * 1.05, 0.09, 10, 42)
      disposables.push(rimGeo)
      const rim = new THREE.Mesh(rimGeo, goldMat)
      rim.rotation.x = Math.PI / 2
      rim.position.y = 0.06
      buildGroup.add(rim)
    } else if (walled && poly.length >= 3) {
      const wallH = node.category === 'capital' ? 0.38 : node.category === 'fort' ? 0.36 : 0.3
      const wallT = node.category === 'capital' ? 0.14 : 0.11
      const closed = footprint !== 'crescent'
      const edgeCount = closed ? poly.length : poly.length - 1
      const towerRoofMat = trackMat(new THREE.MeshStandardMaterial({ color: roofColors[0] ?? '#a94a36', roughness: 0.68 }))
      const towerGeo = footprint === 'square' ? new THREE.BoxGeometry(0.24, wallH * 1.65, 0.24) : new THREE.CylinderGeometry(0.13, 0.15, wallH * 1.62, 10)
      const roofGeo = footprint === 'square' ? new THREE.ConeGeometry(0.24, 0.22, 4) : new THREE.ConeGeometry(0.18, 0.24, 10)
      const gateTowerGeo = new THREE.CylinderGeometry(0.14, 0.16, wallH * 1.82, 10)
      const gateRoofGeo = new THREE.ConeGeometry(0.19, 0.27, 10)
      disposables.push(towerGeo, roofGeo, gateTowerGeo, gateRoofGeo)

      const addWallPiece = (ax: number, az: number, bx: number, bz: number) => {
        const len = Math.hypot(bx - ax, bz - az)
        if (len < 0.08) return
        const ang = Math.atan2(bz - az, bx - ax)
        const mx = (ax + bx) * 0.5
        const mz = (az + bz) * 0.5
        const segGeo = new THREE.BoxGeometry(len + wallT * 0.35, wallH, wallT)
        const capGeo = new THREE.BoxGeometry(len + wallT * 0.35, 0.05, wallT * 1.35)
        disposables.push(segGeo, capGeo)
        const wallSeg = new THREE.Mesh(segGeo, wallMat)
        wallSeg.position.set(mx, wallH / 2, mz)
        wallSeg.rotation.y = -ang
        const capSeg = new THREE.Mesh(capGeo, trimMat)
        capSeg.position.set(mx, wallH + 0.025, mz)
        capSeg.rotation.y = -ang
        buildGroup.add(wallSeg, capSeg)
      }

      const addGateTower = (tx: number, tz: number) => {
        const tw = new THREE.Mesh(gateTowerGeo, wallMat)
        tw.position.set(tx, wallH * 0.91, tz)
        const rf = new THREE.Mesh(gateRoofGeo, towerRoofMat)
        rf.position.set(tx, wallH * 1.82 + 0.12, tz)
        buildGroup.add(tw, rf)
      }

      for (let i = 0; i < edgeCount; i++) {
        const [x0, z0] = poly[i]!
        const [x1, z1] = poly[(i + 1) % poly.length]!
        const mx = (x0 + x1) * 0.5
        const mz = (z0 + z1) * 0.5
        if (isInWater(layout, mx / radius, mz / radius) || isOceanLocal(mx, mz)) continue

        const sx = x1 - x0
        const sz = z1 - z0
        const segLen = Math.hypot(sx, sz)
        let gateHitT: number | null = null
        for (const ga of gateAngles) {
          const rx = Math.cos(ga)
          const rz = Math.sin(ga)
          const denom = rx * sz - rz * sx
          if (Math.abs(denom) < 1e-5) continue
          const uRay = (x0 * sz - z0 * sx) / denom
          const tSeg = (x0 * rz - z0 * rx) / denom
          if (uRay > 0 && tSeg >= 0.02 && tSeg <= 0.98) {
            gateHitT = tSeg
            break
          }
        }

        if (gateHitT !== null) {
          const halfGap = Math.min(0.42, (0.24 / Math.max(0.25, segLen)))
          const tL = Math.max(0, gateHitT - halfGap)
          const tR = Math.min(1, gateHitT + halfGap)
          const gxL = x0 + sx * tL, gzL = z0 + sz * tL
          const gxR = x0 + sx * tR, gzR = z0 + sz * tR
          if (tL > 0.08) addWallPiece(x0, z0, gxL, gzL)
          if (tR < 0.92) addWallPiece(gxR, gzR, x1, z1)
          addGateTower(gxL, gzL)
          addGateTower(gxR, gzR)
        } else {
          addWallPiece(x0, z0, x1, z1)
          const placeTower = footprint === 'square' ? i % 3 === 0 : i % 2 === 0
          if (placeTower && !isInWater(layout, x0 / radius, z0 / radius)) {
            const tw = new THREE.Mesh(towerGeo, wallMat)
            tw.position.set(x0, wallH * 0.82, z0)
            const rf = new THREE.Mesh(roofGeo, towerRoofMat)
            rf.position.set(x0, wallH * 1.65 + 0.1, z0)
            if (footprint === 'square') rf.rotation.y = Math.PI / 4
            buildGroup.add(tw, rf)
          }
        }
      }
    }

    // 3. 跨河拱橋（萊茵堡、河谷鎮、龍安府、萍江府，增設中軸主橋！）
    if (layout === 'river_cut' || layout === 'canal_capital') {
      const bridgeGeo = new THREE.BoxGeometry(1.12, 0.09, 0.30)
      const railGeo = new THREE.BoxGeometry(1.12, 0.075, 0.045)
      disposables.push(bridgeGeo, railGeo)
      for (const bz of [-cityR * 0.32, 0, cityR * 0.32]) {
        const bx = layout === 'river_cut'
          ? (Math.sin((bz / radius) * 1.85) * 0.13 - (bz / radius) * 0.2) * radius
          : (0.1 * Math.sin((bz / radius) * 2.1)) * radius
        const br = new THREE.Mesh(bridgeGeo, wallMat)
        br.position.set(bx, 0.11, bz)
        const r1 = new THREE.Mesh(railGeo, trimMat); r1.position.set(bx, 0.18, bz - 0.13)
        const r2 = new THREE.Mesh(railGeo, trimMat); r2.position.set(bx, 0.18, bz + 0.13)
        buildGroup.add(br, r1, r2)
      }
    }

    // 4. 港灣木棧橋與泊岸白帆船（精準沿真實朝海方向 seaAngle 探出真實海岸線入海！）
    if (layout === 'harbor_bay') {
      const pierGeo = new THREE.BoxGeometry(1.15, 0.07, 0.2)
      const hullGeo = new THREE.BoxGeometry(0.38, 0.1, 0.15)
      const sailGeo = new THREE.ConeGeometry(0.15, 0.36, 3)
      const woodMat = trackMat(new THREE.MeshStandardMaterial({ color: '#785436', roughness: 0.88 }))
      const sailMat = trackMat(new THREE.MeshStandardMaterial({ color: '#f5eedc', roughness: 0.7 }))
      disposables.push(pierGeo, hullGeo, sailGeo)

      const dirX = Math.cos(seaAngle)
      const dirZ = Math.sin(seaAngle)
      const tanX = -dirZ
      const tanZ = dirX

      for (const lat of [-0.72, 0.0, 0.72]) {
        // 沿朝海方向搜尋真實岸線交界點
        let shoreR = 0.2
        for (let r = 0.1; r < radius * 0.9; r += 0.15) {
          if (isOceanLocal(dirX * r + tanX * lat, dirZ * r + tanZ * lat)) {
            shoreR = r
            break
          }
        }
        const pierMid = shoreR + 0.45
        const pier = new THREE.Mesh(pierGeo, woodMat)
        pier.position.set(dirX * pierMid + tanX * lat, 0.04, dirZ * pierMid + tanZ * lat)
        pier.rotation.y = -seaAngle
        buildGroup.add(pier)

        const shipR = shoreR + 1.25 + rand() * 0.45
        const shipLat = lat + (rand() - 0.5) * 0.25
        const hull = new THREE.Mesh(hullGeo, woodMat)
        hull.position.set(dirX * shipR + tanX * shipLat, 0.02, dirZ * shipR + tanZ * shipLat)
        hull.rotation.y = -seaAngle + (rand() - 0.5) * 0.6
        const sail = new THREE.Mesh(sailGeo, sailMat)
        sail.position.set(hull.position.x, 0.22, hull.position.z)
        buildGroup.add(hull, sail)
      }
    }

    // 5. 中心標誌性地標建築（村落為溫馨鐘樓／村口大樹，首都為宏偉圓頂主殿＋側翼！）
    if (node.category === 'village') {
      const trunkG = new THREE.CylinderGeometry(0.06, 0.1, 0.34, 7)
      const crownG = new THREE.DodecahedronGeometry(0.28, 1)
      const wellG = new THREE.CylinderGeometry(0.13, 0.14, 0.14, 10)
      const trunkM = trackMat(new THREE.MeshStandardMaterial({ color: '#5c3f26', roughness: 0.92 }))
      const crownM = trackMat(new THREE.MeshStandardMaterial({ color: '#467d3f', roughness: 0.85 }))
      disposables.push(trunkG, crownG, wellG)
      const tr = new THREE.Mesh(trunkG, trunkM); tr.position.set(0, 0.17, 0)
      const cr = new THREE.Mesh(crownG, crownM); cr.position.set(0, 0.42, 0)
      const wl = new THREE.Mesh(wellG, wallMat); wl.position.set(0.32, 0.07, 0.22)
      buildGroup.add(tr, cr, wl)
    } else if (layout === 'steppe_orda') {
      const baseG = new THREE.CylinderGeometry(0.56, 0.62, 0.3, 18)
      const topG = new THREE.ConeGeometry(0.62, 0.42, 18)
      disposables.push(baseG, topG)
      const bm = new THREE.Mesh(baseG, wallMat); bm.position.set(0, 0.15, 0)
      const tm = new THREE.Mesh(topG, goldMat); tm.position.set(0, 0.51, 0)
      buildGroup.add(bm, tm)
    } else if (layout === 'volcanic_spire') {
      const spireG = new THREE.ConeGeometry(0.38, 1.55, 6)
      const wingG = new THREE.ConeGeometry(0.2, 0.95, 6)
      const gemG = new THREE.OctahedronGeometry(0.18)
      const gemM = trackMat(new THREE.MeshStandardMaterial({ color: '#ff4422', emissive: '#ff2a00', emissiveIntensity: 1.5 }))
      disposables.push(spireG, wingG, gemG)
      const sp = new THREE.Mesh(spireG, darkStoneMat); sp.position.set(0, 0.78, 0)
      const gm = new THREE.Mesh(gemG, gemM); gm.position.set(0, 1.66, 0)
      buildGroup.add(sp, gm)
      for (const [wx, wz] of [[-0.45, 0.25], [0.45, 0.25], [0, -0.48]] as const) {
        const w = new THREE.Mesh(wingG, darkStoneMat); w.position.set(wx, 0.48, wz); buildGroup.add(w)
      }
    } else if (layout === 'forest_canopy') {
      const trunkG = new THREE.CylinderGeometry(0.16, 0.26, 0.78, 10)
      const crownG = new THREE.DodecahedronGeometry(0.68, 1)
      const spireG = new THREE.ConeGeometry(0.18, 1.05, 8)
      const trunkM = trackMat(new THREE.MeshStandardMaterial({ color: '#5c4028', roughness: 0.9 }))
      const crownM = trackMat(new THREE.MeshStandardMaterial({ color: '#3b7b44', roughness: 0.84 }))
      disposables.push(trunkG, crownG, spireG)
      const tr = new THREE.Mesh(trunkG, trunkM); tr.position.set(0, 0.39, 0)
      const cr = new THREE.Mesh(crownG, crownM); cr.position.set(0, 0.88, 0)
      const sp = new THREE.Mesh(spireG, wallMat); sp.position.set(0.46, 0.54, -0.28)
      buildGroup.add(tr, cr, sp)
    } else if (layout === 'mountain_keep') {
      const b1 = new THREE.BoxGeometry(0.95, 0.46, 0.95)
      const b2 = new THREE.BoxGeometry(0.54, 0.42, 0.54)
      const fireG = new THREE.CylinderGeometry(0.16, 0.19, 0.34, 12)
      const fireM = trackMat(new THREE.MeshStandardMaterial({
        color: waterGlow ? waterColor : '#ff8c3a',
        emissive: waterGlow ? waterColor : '#ff5518',
        emissiveIntensity: 1.35,
      }))
      disposables.push(b1, b2, fireG)
      const m1 = new THREE.Mesh(b1, darkStoneMat); m1.position.set(0, 0.23, 0)
      const m2 = new THREE.Mesh(b2, wallMat); m2.position.set(0, 0.66, 0)
      const fm = new THREE.Mesh(fireG, fireM); fm.position.set(0, 0.98, 0)
      buildGroup.add(m1, m2, fm)
    } else {
      const hallG = new THREE.CylinderGeometry(0.34, 0.38, 0.38, 16)
      const wingG = new THREE.BoxGeometry(0.72, 0.28, 0.36)
      const spireG = new THREE.ConeGeometry(0.38, 0.32, 16)
      const facadeM = trackMat(new THREE.MeshStandardMaterial({ map: getFacadeTexture(archStyle), roughness: 0.78 }))
      const domeM = layout === 'canal_capital'
        ? trackMat(new THREE.MeshStandardMaterial({ color: '#b42e24', roughness: 0.6 }))
        : layout === 'white_citadel' || layout === 'holy_rings'
          ? goldMat
          : trackMat(new THREE.MeshStandardMaterial({ color: '#b85b38', roughness: 0.65 }))
      disposables.push(hallG, wingG, spireG)
      const hall = new THREE.Mesh(hallG, facadeM); hall.position.set(centerX, 0.19, centerZ)
      const wing = new THREE.Mesh(wingG, facadeM); wing.position.set(centerX, 0.14, centerZ)
      const dome = new THREE.Mesh(spireG, domeM); dome.position.set(centerX, 0.54, centerZ)
      buildGroup.add(hall, wing, dome)
    }

    // 6. 實例化街坊 3D 屋舍群（已預計算並烘焙接觸陰影）
    if (houses.length) {
      const isYurt = archStyle === 'steppe'
      const isFlatDesert = archStyle === 'desert'
      const bodyGeo = isYurt ? new THREE.CylinderGeometry(0.5, 0.54, 1, 12) : new THREE.BoxGeometry(1, 1, 1)
      const roofGeo = isYurt
        ? new THREE.ConeGeometry(0.56, 0.62, 12)
        : isFlatDesert
          ? new THREE.BoxGeometry(1.06, 0.16, 1.06)
          : createGableRoofGeometry()
      const chimneyGeo = new THREE.BoxGeometry(0.22, 0.48, 0.22)

      const bodyMat = trackMat(new THREE.MeshStandardMaterial({ map: getFacadeTexture(archStyle), roughness: 0.85 }))
      const roofMat = trackMat(new THREE.MeshStandardMaterial({ map: getRoofTileTexture(), color: '#ffffff', roughness: 0.72 }))
      const chimMat = trackMat(new THREE.MeshStandardMaterial({ color: '#5c4b40', roughness: 0.9 }))
      disposables.push(bodyGeo, roofGeo, chimneyGeo)

      // 展開 L 形大宅為雙翼實例，總數不增加 DrawCall！
      const totalParts = houses.reduce((acc, h) => acc + (h.isL ? 2 : 1), 0)
      const bodies = new THREE.InstancedMesh(bodyGeo, bodyMat, totalParts)
      const roofs = new THREE.InstancedMesh(roofGeo, roofMat, totalParts)
      const chimneys = !isYurt && !isFlatDesert ? new THREE.InstancedMesh(chimneyGeo, chimMat, Math.ceil(houses.length * 0.45)) : null

      const dummy = new THREE.Object3D()
      const col = new THREE.Color()
      let idx = 0
      let cIdx = 0

      for (const h of houses) {
        // 主樓
        dummy.position.set(h.x, h.sy * 0.5, h.z)
        dummy.rotation.set(0, h.rot, 0)
        dummy.scale.set(h.sx, h.sy, h.sz)
        dummy.updateMatrix()
        bodies.setMatrixAt(idx, dummy.matrix)

        dummy.position.set(h.x, h.sy, h.z)
        dummy.rotation.set(0, h.rot, 0)
        dummy.scale.set(h.sx, h.sx * 0.85, h.sz)
        dummy.updateMatrix()
        roofs.setMatrixAt(idx, dummy.matrix)
        roofs.setColorAt(idx, col.set(h.color))
        idx++

        // L 形側翼
        if (h.isL) {
          const ox = Math.cos(h.rot) * h.sx * 0.55
          const oz = -Math.sin(h.rot) * h.sx * 0.55
          const wy = h.sy * 0.82
          dummy.position.set(h.x + ox, wy * 0.5, h.z + oz)
          dummy.rotation.set(0, h.rot + Math.PI / 2, 0)
          dummy.scale.set(h.sx * 0.78, wy, h.sz * 0.65)
          dummy.updateMatrix()
          bodies.setMatrixAt(idx, dummy.matrix)

          dummy.position.set(h.x + ox, wy, h.z + oz)
          dummy.rotation.set(0, h.rot + Math.PI / 2, 0)
          dummy.scale.set(h.sx * 0.78, h.sx * 0.72, h.sz * 0.65)
          dummy.updateMatrix()
          roofs.setMatrixAt(idx, dummy.matrix)
          roofs.setColorAt(idx, col.set(h.color))
          idx++
        }

        // 小煙囪（點綴真實生活氣息）
        if (chimneys && cIdx < chimneys.count && rand() < 0.45) {
          dummy.position.set(h.x + Math.cos(h.rot) * h.sx * 0.22, h.sy + h.sx * 0.36, h.z)
          dummy.rotation.set(0, h.rot, 0)
          dummy.scale.set(h.sx, h.sx, h.sx)
          dummy.updateMatrix()
          chimneys.setMatrixAt(cIdx++, dummy.matrix)
        }
      }

      bodies.instanceMatrix.needsUpdate = true
      roofs.instanceMatrix.needsUpdate = true
      if (roofs.instanceColor) roofs.instanceColor.needsUpdate = true
      buildGroup.add(bodies, roofs)
      if (chimneys) {
        chimneys.count = cIdx
        chimneys.instanceMatrix.needsUpdate = true
        buildGroup.add(chimneys)
      }
    }
  }

  // 7. 城外／遺跡周邊精細微縮林木（棕樹幹＋雙層錯落樹冠，告別單調綠球！）
  if (layout !== 'undersea_dome' && layout !== 'volcanic_spire' && footprint !== 'dungeon_lava') {
    const treeCount =
      layout === 'forest_canopy' ? 110
      : layout === 'desert_oasis' ? 24
      : layout === 'dungeon_site' ? 42
      : 70
    const isPine = layout === 'mountain_keep' || footprint === 'dungeon_crypt'
    const trunkGeo = new THREE.CylinderGeometry(0.025, 0.04, 0.16, 6)
    const crown1Geo = isPine ? new THREE.ConeGeometry(0.11, 0.26, 7) : new THREE.DodecahedronGeometry(0.11, 0)
    const crown2Geo = isPine ? new THREE.ConeGeometry(0.08, 0.22, 7) : new THREE.DodecahedronGeometry(0.085, 0)

    const trunkMat = trackMat(new THREE.MeshStandardMaterial({ color: '#5c4028', roughness: 0.92 }))
    const crownMat = trackMat(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.88 }))
    disposables.push(trunkGeo, crown1Geo, crown2Geo)

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount)
    const c1 = new THREE.InstancedMesh(crown1Geo, crownMat, treeCount)
    const c2 = new THREE.InstancedMesh(crown2Geo, crownMat, treeCount)
    const dummy = new THREE.Object3D()
    const col = new THREE.Color()
    const palette =
      footprint === 'dungeon_crypt' ? ['#2e3d33', '#3b4a3f', '#253028']
      : layout === 'mountain_keep' ? ['#325042', '#476956', '#698878']
      : layout === 'desert_oasis' ? ['#5d8444', '#799950', '#4d703b']
      : ['#326033', '#497c40', '#2a502d', '#628e47']

    let placed = 0
    for (let k = 0; k < treeCount * 3 && placed < treeCount; k++) {
      const ang = rand() * Math.PI * 2
      const minR = layout === 'dungeon_site' ? radius * 0.28 : cityR * 1.15
      const dist = minR + rand() * (radius * 0.86 - minR)
      const tx = Math.cos(ang) * dist
      const tz = Math.sin(ang) * dist
      if (isInWater(layout, tx / radius, tz / radius) || isOceanLocal(tx, tz)) continue
      const sc = 0.72 + rand() * 0.85

      dummy.position.set(tx, 0.08 * sc, tz)
      dummy.rotation.set(0, rand() * Math.PI * 2, 0)
      dummy.scale.setScalar(sc)
      dummy.updateMatrix()
      trunks.setMatrixAt(placed, dummy.matrix)

      dummy.position.set(tx, (isPine ? 0.2 : 0.17) * sc, tz)
      dummy.scale.set(sc, sc * (0.95 + rand() * 0.3), sc)
      dummy.updateMatrix()
      c1.setMatrixAt(placed, dummy.matrix)

      dummy.position.set(tx + (isPine ? 0 : 0.04 * sc), (isPine ? 0.34 : 0.25) * sc, tz + (isPine ? 0 : -0.03 * sc))
      dummy.scale.setScalar(sc)
      dummy.updateMatrix()
      c2.setMatrixAt(placed, dummy.matrix)

      const hex = palette[Math.floor(rand() * palette.length)]!
      c1.setColorAt(placed, col.set(hex))
      c2.setColorAt(placed, col.set(hex).offsetHSL(0.01, 0, 0.05))
      placed++
    }
    trunks.count = c1.count = c2.count = placed
    trunks.instanceMatrix.needsUpdate = c1.instanceMatrix.needsUpdate = c2.instanceMatrix.needsUpdate = true
    if (c1.instanceColor) c1.instanceColor.needsUpdate = true
    if (c2.instanceColor) c2.instanceColor.needsUpdate = true
    buildGroup.add(trunks, c1, c2)
  }

  group.visible = false

  function setProgress(t: number) {
    const clamped = Math.max(0, Math.min(1, t))
    group.visible = clamped > 0.01
    if (!group.visible) return
    const ease = clamped * clamped * (3 - 2 * clamped)
    for (const item of fadeMats) {
      item.mat.opacity = item.baseOpacity * ease
    }
    buildGroup.scale.set(1, 0.18 + 0.82 * ease, 1)
  }

  function dispose() {
    for (const d of disposables) {
      if (d instanceof THREE.Texture) disposeTexture(d)
      else d.dispose()
    }
  }

  return { nodeId: node.id, group, setProgress, dispose }
}

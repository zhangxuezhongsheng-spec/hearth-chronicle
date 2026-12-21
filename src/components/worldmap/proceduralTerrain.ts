// 高精度純程序化大陸與群島地形、差異化多邊形海島、海岸梯度與多支流水系引擎
// 座標歸一化於 1536×1024 標準世界空間（u ∈ [0,1], v ∈ [0,1]；對應等比擴大世界座標 [-WORLD_W/2, WORLD_W/2]×[-WORLD_H/2, WORLD_H/2]）
// 零外部圖片依賴，100% 確定性可重現：
// - 世界版圖等比擴大 3.2 倍（480×320，面積擴大 10.24 倍），城市與地牢保持原始人文尺度，大幅拉開城際真實曠野距離
// - 東海四大島嶼完全獨立分離、造型截然不同（風痕半月灣大島、滄月弦月小島、骷髏裂齒礁島、珊瑚潮隕雙葉連島）
// - 所有港口聚落精準貼合真實海灣邊緣，遠近景岸線 100% 一致

export const WORLD_SCALE = 3.2
export const WORLD_W = 150 * WORLD_SCALE // 480
export const WORLD_H = 100 * WORLD_SCALE // 320

export interface WaterwaySample {
  river: number
  lake: number
  inlandWater: number
  flowAngle: number
}

export interface ProceduralTerrain {
  heights: Float32Array
  colors: Float32Array
  landMask: Uint8Array
  /** 海岸有符號距離：正值為內陸距離，負值為海水深度 */
  coastField: Float32Array
  /** 內陸水系強度場 0..1 */
  waterwayField: Float32Array
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}

function hash2(ix: number, iy: number): number {
  const n = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123
  return n - Math.floor(n)
}

export function valueNoise2D(x: number, y: number): number {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const fx = x - ix
  const fy = y - iy
  const ux = fx * fx * (3 - 2 * fx)
  const uy = fy * fy * (3 - 2 * fy)
  const a = hash2(ix, iy)
  const b = hash2(ix + 1, iy)
  const c = hash2(ix, iy + 1)
  const d = hash2(ix + 1, iy + 1)
  return (a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy) * 2 - 1
}

export function fbm2D(x: number, y: number, octaves = 5): number {
  let sum = 0
  let amp = 0.5
  let freq = 1
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise2D(x * freq, y * freq)
    const nx = x * 0.8 - y * 0.6
    const ny = x * 0.6 + y * 0.8
    x = nx
    y = ny
    freq *= 2.03
    amp *= 0.5
  }
  return sum
}

export function ridgedFbm2D(x: number, y: number, octaves = 4): number {
  let sum = 0
  let amp = 0.52
  let freq = 1
  let weight = 1
  for (let i = 0; i < octaves; i++) {
    let signal = 1 - Math.abs(valueNoise2D(x * freq, y * freq))
    signal = signal * signal * weight
    weight = clamp(signal * 1.8, 0, 1)
    sum += signal * amp
    freq *= 2.12
    amp *= 0.48
  }
  return sum
}

interface PolyWithBounds {
  readonly poly: readonly (readonly [number, number])[]
  readonly minX: number
  readonly maxX: number
  readonly minY: number
  readonly maxY: number
}

function makePolyBounds(poly: readonly (readonly [number, number])[]): PolyWithBounds {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  for (let i = 0; i < poly.length; i++) {
    const [x, y] = poly[i]!
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  return { poly, minX, maxX, minY, maxY }
}

/** 有界加速版多邊形有符號距離：當點在 AABB 外且到 AABB 的最近距離已保證不可能大於 currentBest 時直接跳過（數學 100% 等價） */
function signedDistPolygonBounded(px: number, py: number, pb: PolyWithBounds, currentBest: number): number {
  const dxBox = px < pb.minX ? pb.minX - px : px > pb.maxX ? px - pb.maxX : 0
  const dyBox = py < pb.minY ? pb.minY - py : py > pb.maxY ? py - pb.maxY : 0
  if (dxBox > 0 || dyBox > 0) {
    // 點必在多邊形外，真實有符號距離 <= -hypot(dxBox, dyBox)
    if (currentBest >= 0) return -Infinity
    if (dxBox * dxBox + dyBox * dyBox >= currentBest * currentBest) return -Infinity
  }
  return signedDistPolygon(px, py, pb.poly)
}

function signedDistPolygon(px: number, py: number, poly: readonly (readonly [number, number])[]): number {
  let minDist2 = Infinity
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!
    const [xj, yj] = poly[j]!
    const dx = xj - xi
    const dy = yj - yi
    const len2 = dx * dx + dy * dy || 1e-9
    const t = clamp(((px - xi) * dx + (py - yi) * dy) / len2, 0, 1)
    const cx = xi + dx * t - px
    const cy = yi + dy * t - py
    const d2 = cx * cx + cy * cy
    if (d2 < minDist2) minDist2 = d2
    const intersect = (yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi
    if (intersect) inside = !inside
  }
  const d = Math.sqrt(minDist2)
  return inside ? d : -d
}

// 西大陸（埃隆迪亞本土）：coast_ferry(0.487,0.449) 與 ashport(0.357,0.842) 精準貼臨海灣邊緣
const WEST_CONTINENT_POLY: readonly (readonly [number, number])[] = [
  [0.015, 0.210],
  [0.068, 0.145],
  [0.118, 0.085],
  [0.205, 0.066],
  [0.285, 0.052],
  [0.365, 0.074],
  [0.432, 0.098],
  [0.455, 0.165],
  [0.438, 0.238],
  [0.468, 0.315],
  [0.486, 0.395],
  [0.4902, 0.449], // 沿海渡口良港邊緣
  [0.462, 0.515],
  [0.450, 0.592],
  [0.422, 0.678],
  [0.392, 0.762],
  [0.3602, 0.842], // 灰港鎮海灣邊緣
  [0.334, 0.936],
  [0.242, 0.946],
  [0.162, 0.912],
  [0.112, 0.835],
  [0.052, 0.768],
  [0.012, 0.712],
  [0.008, 0.535],
  [0.009, 0.275],
]

// 東大陸（炎華大陸）：quanzhou(0.8105,0.4805) 精準貼臨西海岸海灣邊緣，與東海群島留出寬闊深海海峽！
const EAST_CONTINENT_POLY: readonly (readonly [number, number])[] = [
  [0.848, 0.085],
  [0.925, 0.072],
  [0.988, 0.115],
  [0.992, 0.360],
  [0.990, 0.565],
  [0.968, 0.775],
  [0.905, 0.855],
  [0.838, 0.795],
  [0.822, 0.695],
  [0.830, 0.585],
  [0.8062, 0.481], // 瑔州港西岸深水灣口
  [0.818, 0.415],
  [0.816, 0.315],
  [0.828, 0.195],
]

// ① 潮汐港獨立大島「風痕島」：西北山巒寬厚壮闊，東岸深凹成半月灣！
// 潮汐港座標 tidehaven(0.6068, 0.4082) 精準坐落於東岸月牙灣邊緣（絕不在島中心！）
const TIDEHAVEN_BIG_ISLAND_POLY: readonly (readonly [number, number])[] = [
  [0.548, 0.326], // 西北高崖角
  [0.586, 0.318], // 北脊山岬
  [0.619, 0.346], // 東北環灣長岬（燈塔角）
  [0.611, 0.382], // 半月灣北岸
  [0.6094, 0.4082], // 潮汐港正東灣底岸線（緊貼 tidehaven u=0.6068，1.26 單位入海！）
  [0.612, 0.436], // 半月灣南岸
  [0.621, 0.468], // 東南環灣半島岬
  [0.588, 0.494], // 南岸海崖
  [0.546, 0.478], // 西南森林坡
  [0.524, 0.428], // 西岸凸岬（大島厚實腹地！）
  [0.530, 0.368], // 西北灣坡
]

// ② 滄月闕獨立小島「滄月靈嶼」：canglue(0.5508, 0.6035) 精緻彎月／玉玦形靈秀小島
const CANGYUE_SMALL_ISLAND_POLY: readonly (readonly [number, number])[] = [
  [0.535, 0.585],
  [0.552, 0.578],
  [0.568, 0.592],
  [0.563, 0.614],
  [0.556, 0.606], // 東南內凹玉灣
  [0.551, 0.626],
  [0.536, 0.622],
  [0.531, 0.602],
]

// ③ 骷髏潮島獨立島嶼：skull_isle(0.6484, 0.2422) 猙獰多爪鋸齒裂骨黑礁孤島
const SKULL_ISLE_POLY: readonly (readonly [number, number])[] = [
  [0.646, 0.208], // 北尖刺角
  [0.658, 0.224],
  [0.674, 0.222], // 東北獠牙岬
  [0.663, 0.242],
  [0.671, 0.264], // 東南裂齒岬
  [0.652, 0.258],
  [0.642, 0.275], // 南斷骨角
  [0.635, 0.252],
  [0.622, 0.248], // 西殘骸礁角
  [0.634, 0.230],
]

// ④ 珊瑚灣鎮(0.7174, 0.4746) ＋ 潮隕洞窟(0.6979, 0.5234) 共處一島：
// 斜置雙葉葫蘆／珊瑚連島（中間地峽收腰，珊瑚灣鎮貼東北灣邊緣，潮隕洞窟據西南岩岬，與瑔州、潮汐徹底隔海！）
const CORAL_TIDEFALL_ISLAND_POLY: readonly (readonly [number, number])[] = [
  [0.698, 0.448], // 北珊瑚岬
  [0.720, 0.450], // 東北灣北角
  [0.7204, 0.4746], // 珊瑚灣鎮東側岸線（緊貼 coral_bay u=0.7174！）
  [0.726, 0.494], // 東南珊瑚角
  [0.711, 0.506], // 中部收腰東峽
  [0.718, 0.534], // 南葉東崖
  [0.701, 0.552], // 潮隕南岬
  [0.680, 0.542], // 潮隕西南海蝕崖
  [0.682, 0.514], // 南葉西坡
  [0.696, 0.494], // 中部收腰西峽
  [0.686, 0.468], // 北葉西岸
]

// 外海零星無人小暗礁與西南火山離島（遠離主航道海峽，絕不造成島嶼粘連）
const MINOR_ISLETS: readonly (readonly [number, number, number, number, number])[] = [
  [0.082, 0.875, 0.034, 0.040, 0.20],  // 西南熔岩離島
  [0.695, 0.735, 0.020, 0.024, 0.35],  // 東海南端遠洋孤嶼
  [0.528, 0.215, 0.014, 0.018, -0.25], // 北海寒礁
]

// 港口精確錨點（在這些海灣口收斂橫向海岸噪聲，保證遠近景岸線 100% 精確不偏移！）
const HARBOR_ANCHORS: readonly (readonly [number, number])[] = [
  [0.6068, 0.4082], // 潮汐港
  [0.7174, 0.4746], // 珊瑚灣鎮
  [0.8105, 0.4805], // 瑔州港
  [0.4870, 0.4492], // 沿海渡口
  [0.3568, 0.8418], // 灰港鎮
]

type Polyline = readonly (readonly [number, number])[]

const RIVER_POLYLINES: readonly { pts: Polyline; width: number }[] = [
  {
    width: 0.0064,
    pts: [
      [0.312, 0.195],
      [0.348, 0.245],
      [0.365, 0.293],
      [0.349, 0.353],
      [0.354, 0.386],
      [0.368, 0.408],
      [0.389, 0.425],
      [0.408, 0.434],
      [0.445, 0.436],
      [0.495, 0.449],
    ],
  },
  {
    width: 0.0054,
    pts: [
      [0.168, 0.318],
      [0.225, 0.322],
      [0.277, 0.337],
      [0.315, 0.391],
      [0.347, 0.412],
      [0.368, 0.408],
    ],
  },
  {
    width: 0.0050,
    pts: [
      [0.292, 0.585],
      [0.311, 0.535],
      [0.362, 0.482],
      [0.375, 0.441],
      [0.368, 0.408],
    ],
  },
  {
    width: 0.0040,
    pts: [
      [0.095, 0.372],
      [0.140, 0.396],
      [0.198, 0.442],
    ],
  },
  {
    width: 0.0054,
    pts: [
      [0.804, 0.481],
      [0.862, 0.505],
      [0.932, 0.535],
      [0.905, 0.612],
      [0.866, 0.674],
      [0.832, 0.725],
    ],
  },
  {
    width: 0.0046,
    pts: [
      [0.952, 0.212],
      [0.902, 0.242],
      [0.858, 0.256],
      [0.822, 0.242],
    ],
  },
]

const INLAND_LAKES: readonly (readonly [number, number, number, number, number])[] = [
  [0.398, 0.518, 0.027, 0.020, 0.25],
  [0.205, 0.448, 0.021, 0.016, -0.30],
  [0.290, 0.585, 0.018, 0.014, 0.15],
  [0.888, 0.652, 0.023, 0.017, -0.20],
]

const LANDMASS_POLYS: readonly PolyWithBounds[] = [
  makePolyBounds(WEST_CONTINENT_POLY),
  makePolyBounds(EAST_CONTINENT_POLY),
  makePolyBounds(TIDEHAVEN_BIG_ISLAND_POLY),
  makePolyBounds(CANGYUE_SMALL_ISLAND_POLY),
  makePolyBounds(SKULL_ISLE_POLY),
  makePolyBounds(CORAL_TIDEFALL_ISLAND_POLY),
]

const MINOR_ISLETS_PRE = MINOR_ISLETS.map(([ix, iy, rx, ry, rot]) => ({
  ix, iy, rx, ry, c: Math.cos(rot), s: Math.sin(rot), minR: Math.min(rx, ry), maxR: Math.max(rx, ry),
}))

const RIVER_BOUNDS = RIVER_POLYLINES.map((r) => {
  const pad = r.width * 1.45
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  for (const [x, y] of r.pts) {
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  return { ...r, minX: minX - pad, maxX: maxX + pad, minY: minY - pad, maxY: maxY + pad }
})

const INLAND_LAKES_PRE = INLAND_LAKES.map(([lx, ly, rx, ry, rot]) => ({
  lx, ly, rx, ry, c: Math.cos(rot), s: Math.sin(rot), maxR: Math.max(rx, ry) * 1.1,
}))

export function riverV(u: number): number {
  return 0.39 + 0.06 * Math.sin(u * 9.5) + 0.025 * Math.sin(u * 22)
}

/** 查詢任意歸一化座標 (u, v) 的海岸有符號距離場（>0 為陸地，<0 為海洋） */
export function sampleCoastSignedDistance(u: number, v: number): number {
  // 在港口錨點周邊平滑收斂海岸擾動，確保港口精準貼合海灣邊緣，同時其他海岸保持豐富自然曲折
  let portCalm = 1
  if (u > 0.314 && u < 0.853 && v > 0.366 && v < 0.884) {
    for (let i = 0; i < HARBOR_ANCHORS.length; i++) {
      const anchor = HARBOR_ANCHORS[i]!
      const du = u - anchor[0]
      const dv = v - anchor[1]
      const d2 = du * du + dv * dv
      if (d2 < 0.001764) { // 0.042^2
        const d = Math.sqrt(d2)
        const val = 0.12 + 0.88 * smooth(0.008, 0.042, d)
        if (val < portCalm) portCalm = val
      }
    }
  }
  // 東海海島區使用精緻高頻岩岸擾動，避免大尺度扭曲把獨立島嶼擠變形
  const inArchipelago = smooth(0.50, 0.54, u) * (1 - smooth(0.76, 0.80, u))
  const macroAmp = (0.018 * (1 - inArchipelago * 0.68)) * portCalm
  const microAmp = (0.0062 * (1 - inArchipelago * 0.35)) * portCalm

  const warpU = u + fbm2D(u * 9.4 + 3.1, v * 9.4 - 1.7, 4) * macroAmp + fbm2D(u * 28, v * 28, 3) * microAmp
  const warpV = v + fbm2D(u * 9.4 - 4.4, v * 9.4 + 2.8, 4) * macroAmp + fbm2D(u * 28 + 5, v * 28 - 3, 3) * microAmp

  let best = -Infinity
  for (let i = 0; i < LANDMASS_POLYS.length; i++) {
    const d = signedDistPolygonBounded(warpU, warpV, LANDMASS_POLYS[i]!, best)
    if (d > best) best = d
  }

  for (let i = 0; i < MINOR_ISLETS_PRE.length; i++) {
    const isl = MINOR_ISLETS_PRE[i]!
    const dx = warpU - isl.ix
    const dy = warpV - isl.iy
    if (best >= 0 && (dx > isl.maxR || dx < -isl.maxR || dy > isl.maxR || dy < -isl.maxR)) continue
    const lx = (dx * isl.c + dy * isl.s) / isl.rx
    const ly = (-dx * isl.s + dy * isl.c) / isl.ry
    const dIsl = (1 - Math.sqrt(lx * lx + ly * ly)) * isl.minR
    if (dIsl > best) best = dIsl
  }
  return best
}

/** 查詢世界座標 (wx, wz) 指向最近大海的方向角（弧度），供港口城牆與棧橋自動朝海對齊！ */
export function sampleSeaDirectionWorld(wx: number, wz: number): number {
  const step = 2.2
  const cR = sampleCoastSignedDistance(clamp((wx + step) / WORLD_W + 0.5, 0, 1), clamp(wz / WORLD_H + 0.5, 0, 1))
  const cL = sampleCoastSignedDistance(clamp((wx - step) / WORLD_W + 0.5, 0, 1), clamp(wz / WORLD_H + 0.5, 0, 1))
  const cD = sampleCoastSignedDistance(clamp(wx / WORLD_W + 0.5, 0, 1), clamp((wz + step) / WORLD_H + 0.5, 0, 1))
  const cU = sampleCoastSignedDistance(clamp(wx / WORLD_W + 0.5, 0, 1), clamp((wz - step) / WORLD_H + 0.5, 0, 1))
  // 梯度負方向即指向海洋最深處
  const gx = -(cR - cL)
  const gz = -(cD - cU)
  if (Math.hypot(gx, gz) < 1e-6) return 0
  return Math.atan2(gz, gx)
}

const ZERO_WATERWAY: WaterwaySample = Object.freeze({ river: 0, lake: 0, inlandWater: 0, flowAngle: 0 })

export const valeChannel=(z:number)=>-.29*z+.11*Math.sin(z*1.3)
export function sampleWaterwaysUV(u: number, v: number): WaterwaySample {
  // 快速區域排除：遠離所有河谷與內陸湖泊（考慮 0.0058 擾動餘量）直接回零（零對象分配）
  const inWestWaterZone = u >= 0.075 && u <= 0.515 && v >= 0.175 && v <= 0.625
  const inEastWaterZone = u >= 0.785 && u <= 0.975 && v >= 0.195 && v <= 0.745
  if (!inWestWaterZone && !inEastWaterZone) {
    return ZERO_WATERWAY
  }
  const wu = u + fbm2D(u * 22 + 7.3, v * 22 - 2.1, 3) * 0.0058
  const wv = v + fbm2D(u * 22 - 3.9, v * 22 + 6.4, 3) * 0.0058

  let bestRiver = 0
  let bestAngle = 0
  for (let ri = 0; ri < RIVER_BOUNDS.length; ri++) {
    const r = RIVER_BOUNDS[ri]!
    if (wu < r.minX || wu > r.maxX || wv < r.minY || wv > r.maxY) continue
    const pts = r.pts
    const maxW = r.width * 1.42
    const maxW2 = maxW * maxW
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i]!
      const [bx, by] = pts[i + 1]!
      const dx = bx - ax
      const dy = by - ay
      const len2 = dx * dx + dy * dy || 1e-9
      const t = clamp(((wu - ax) * dx + (wv - ay) * dy) / len2, 0, 1)
      const ex = wu - (ax + dx * t)
      const ey = wv - (ay + dy * t)
      const d2 = ex * ex + ey * ey
      if (d2 >= maxW2) continue
      const strength = 1 - smooth(r.width * 0.42, maxW, Math.sqrt(d2))
      if (strength > bestRiver) {
        bestRiver = strength
        bestAngle = Math.atan2(dy * WORLD_H, dx * WORLD_W)
      }
    }
  }

  // Follow the original meander at each cross section. Blend the centreline
  // and bank widths before rasterisation so offset channels cannot fade apart.
  const vx=(u-560/1536)*WORLD_W,vz=(v-300/1024)*WORLD_H
  if(Math.abs(vx)<16&&Math.abs(vz)<15){
    const path=RIVER_BOUNDS[0]!
    for(let i=1;i<path.pts.length;i++){
      const [ax,ay]=path.pts[i-1]!, [bx,by]=path.pts[i]!
      if(wv<ay||wv>by||by<=ay)continue
      const slope=(bx-ax)/(by-ay)
      const native=(wu-ax-slope*(wv-ay))*WORLD_W
      const t=smooth(3.1,13.5,Math.abs(vz))
      const offset=(vx-valeChannel(vz))*(1-t)+native*t
      const half=path.width*WORLD_W*Math.sqrt(1+slope*slope)
      const water=1-smooth(.66*(1-t)+half*.42*t,1.1*(1-t)+half*1.42*t,Math.abs(offset))
      const edge=Math.max(smooth(12,16,Math.abs(vx)),smooth(12,15,Math.abs(vz)))
      bestRiver=water*(1-edge)+bestRiver*edge
      if(edge<.5)bestAngle=Math.atan2(1,(-.29+.143*Math.cos(vz*1.3))*(1-t)+slope*WORLD_W/WORLD_H*t)
      break
    }
  }
  // Soriel (565,418) stands on an alluvial terrace. Divert the four
  // tributaries around its fields instead of crossing the temple precinct.
  const sx=(u-565/1536)*WORLD_W, sz=(v-418/1024)*WORLD_H
  if(Math.abs(sx)<17 && Math.abs(sz)<17){
    const dist=Math.hypot(sx,sz)
    const angle=Math.atan2(sz,sx)
    const bend=8.7+.76*Math.sin(3*angle+.7)+.43*Math.cos(5*angle)+.23*Math.sin(sx+sz*.55)
    const channel=1-smooth(.34,1.34,Math.abs(dist-bend))
    bestRiver*=smooth(bend-.6,bend+.58,dist)
    if(channel>bestRiver){
      bestRiver=channel
      bestAngle=angle+Math.PI/2
    }
  }

  let bestLake = 0
  for (let li = 0; li < INLAND_LAKES_PRE.length; li++) {
    const lkDef = INLAND_LAKES_PRE[li]!
    const dx = wu - lkDef.lx
    const dy = wv - lkDef.ly
    if (Math.abs(dx) > lkDef.maxR || Math.abs(dy) > lkDef.maxR) continue
    const ex = (dx * lkDef.c + dy * lkDef.s) / lkDef.rx
    const ey = (-dx * lkDef.s + dy * lkDef.c) / lkDef.ry
    const d2 = ex * ex + ey * ey
    if (d2 >= 1.1236) continue // 1.06^2
    const lk = 1 - smooth(0.68, 1.06, Math.sqrt(d2))
    if (lk > bestLake) bestLake = lk
  }

  return {
    river: bestRiver,
    lake: bestLake,
    inlandWater: bestRiver > bestLake ? bestRiver : bestLake,
    flowAngle: bestAngle,
  }
}

export function sampleWaterwaysWorld(wx: number, wz: number): WaterwaySample {
  return sampleWaterwaysUV(clamp(wx / WORLD_W + 0.5, 0, 1), clamp(wz / WORLD_H + 0.5, 0, 1))
}

/** 僅查詢 inlandWater 強度（免對象分配與 atan2，供地形烘焙熱迴圈 100% 位元等價加速） */
function sampleInlandWaterUV(u: number, v: number): number {
  const inWestWaterZone = u >= 0.075 && u <= 0.515 && v >= 0.175 && v <= 0.625
  const inEastWaterZone = u >= 0.785 && u <= 0.975 && v >= 0.195 && v <= 0.745
  if (!inWestWaterZone && !inEastWaterZone) return 0

  const wu = u + fbm2D(u * 22 + 7.3, v * 22 - 2.1, 3) * 0.0058
  const wv = v + fbm2D(u * 22 - 3.9, v * 22 + 6.4, 3) * 0.0058

  let bestRiver = 0
  for (let ri = 0; ri < RIVER_BOUNDS.length; ri++) {
    const r = RIVER_BOUNDS[ri]!
    if (wu < r.minX || wu > r.maxX || wv < r.minY || wv > r.maxY) continue
    const pts = r.pts
    const maxW = r.width * 1.42
    const maxW2 = maxW * maxW
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]!
      const b = pts[i + 1]!
      const dx = b[0] - a[0]
      const dy = b[1] - a[1]
      const len2 = dx * dx + dy * dy || 1e-9
      const t = clamp(((wu - a[0]) * dx + (wv - a[1]) * dy) / len2, 0, 1)
      const ex = wu - (a[0] + dx * t)
      const ey = wv - (a[1] + dy * t)
      const d2 = ex * ex + ey * ey
      if (d2 >= maxW2) continue
      const strength = 1 - smooth(r.width * 0.42, maxW, Math.sqrt(d2))
      if (strength > bestRiver) bestRiver = strength
    }
  }

  const vx = (u - 560 / 1536) * WORLD_W
  const vz = (v - 300 / 1024) * WORLD_H
  if (Math.abs(vx) < 16 && Math.abs(vz) < 15) {
    const path = RIVER_BOUNDS[0]!
    for (let i = 1; i < path.pts.length; i++) {
      const a = path.pts[i - 1]!
      const b = path.pts[i]!
      if (wv < a[1] || wv > b[1] || b[1] <= a[1]) continue
      const slope = (b[0] - a[0]) / (b[1] - a[1])
      const native = (wu - a[0] - slope * (wv - a[1])) * WORLD_W
      const t = smooth(3.1, 13.5, Math.abs(vz))
      const offset = (vx - valeChannel(vz)) * (1 - t) + native * t
      const half = path.width * WORLD_W * Math.sqrt(1 + slope * slope)
      const water = 1 - smooth(0.66 * (1 - t) + half * 0.42 * t, 1.1 * (1 - t) + half * 1.42 * t, Math.abs(offset))
      const edge = Math.max(smooth(12, 16, Math.abs(vx)), smooth(12, 15, Math.abs(vz)))
      bestRiver = water * (1 - edge) + bestRiver * edge
      break
    }
  }

  const sx = (u - 565 / 1536) * WORLD_W
  const sz = (v - 418 / 1024) * WORLD_H
  if (Math.abs(sx) < 17 && Math.abs(sz) < 17) {
    const dist = Math.hypot(sx, sz)
    const angle = Math.atan2(sz, sx)
    const bend = 8.7 + 0.76 * Math.sin(3 * angle + 0.7) + 0.43 * Math.cos(5 * angle) + 0.23 * Math.sin(sx + sz * 0.55)
    const channel = 1 - smooth(0.34, 1.34, Math.abs(dist - bend))
    bestRiver *= smooth(bend - 0.6, bend + 0.58, dist)
    if (channel > bestRiver) bestRiver = channel
  }

  let bestLake = 0
  for (let li = 0; li < INLAND_LAKES_PRE.length; li++) {
    const lkDef = INLAND_LAKES_PRE[li]!
    const dx = wu - lkDef.lx
    const dy = wv - lkDef.ly
    if (Math.abs(dx) > lkDef.maxR || Math.abs(dy) > lkDef.maxR) continue
    const ex = (dx * lkDef.c + dy * lkDef.s) / lkDef.rx
    const ey = (-dx * lkDef.s + dy * lkDef.c) / lkDef.ry
    const d2 = ex * ex + ey * ey
    if (d2 >= 1.1236) continue
    const lk = 1 - smooth(0.68, 1.06, Math.sqrt(d2))
    if (lk > bestLake) bestLake = lk
  }

  return bestRiver > bestLake ? bestRiver : bestLake
}

/** 生成完整程序化大陸與差異化群島高程、寫實地貌底色、海陸遮罩與水系場 */
export function createProceduralTerrain(gridX: number, gridZ: number): ProceduralTerrain {
  const w = gridX + 1
  const h = gridZ + 1
  const heights = new Float32Array(w * h)
  const colors = new Float32Array(w * h * 3)
  const landMask = new Uint8Array(w * h * 4)
  const coastField = new Float32Array(w * h)
  const waterwayField = new Float32Array(w * h)

  for (let z = 0; z < h; z++) {
    const v = z / gridZ
    const rowOff = z * w
    const vNorth = 1 - smooth(0.14, 0.30, v)
    const vSouth = smooth(0.60, 0.80, v)
    const vDesert = smooth(0.20, 0.34, v) * (1 - smooth(0.74, 0.86, v))
    const vEastNorth = 1 - smooth(0.20, 0.38, v)
    const dvForest = ((v - 0.40) / 0.17) ** 2
    const dvYanhua = ((v - 0.33) / 0.09) ** 2
    const dvSwVolc = ((v - 0.875) / 0.04) ** 2
    const dvTidehaven = ((v - 0.398) / 0.058) ** 2
    const dvSkull = ((v - 0.242) / 0.026) ** 2
    const dvCangyue = ((v - 0.602) / 0.022) ** 2
    const dvTidefall = ((v - 0.525) / 0.024) ** 2
    const dvSouthSpine = ((v - 0.74) / 0.11) ** 2

    for (let x = 0; x < w; x++) {
      const u = x / gridX
      const i = rowOff + x

      const coastDist = sampleCoastSignedDistance(u, v)
      coastField[i] = coastDist
      const land = smooth(-0.005, 0.008, coastDist)

      // 純海洋頂點（約佔全圖 45%）直接短路跳過陸地山脈／水系／生物群落 19 層 FBM，高程與遮罩 100% 數學等價！
      if (land <= 0) {
        waterwayField[i] = 0
        heights[i] = -0.24 - clamp(-coastDist * 14.0, 0, 2.15)
        const shallow = 1 - smooth(0.0, 0.048, -coastDist)
        const c3 = i * 3
        colors[c3] = 0.03 + shallow * 0.09
        colors[c3 + 1] = 0.12 + shallow * 0.23
        colors[c3 + 2] = 0.22 + shallow * 0.22
        const m4 = i * 4
        landMask[m4] = landMask[m4 + 1] = landMask[m4 + 2] = 0
        landMask[m4 + 3] = 255
        continue
      }

      const inlandFactor = smooth(0.0, 0.045, coastDist)

      const baseFbm = fbm2D(u * 12.5, v * 9.0, 5)
      const detailFbm = fbm2D(u * 38 + 11, v * 28 - 7, 4)
      const microHills = fbm2D(u * 88 - 6.3, v * 62 + 4.9, 3)
      const ridgeVal = ridgedFbm2D(u * 15.5 + 2.3, v * 11.2 + 1.1, 4)
      const subRidge = ridgedFbm2D(u * 42.0 - 3.7, v * 30.0 + 5.1, 3)

      const westMainland = 1 - smooth(0.49, 0.53, u)
      const eastMainland = smooth(0.78, 0.82, u)
      const north = vNorth * westMainland
      const south = vSouth * westMainland
      const westDesert = (1 - smooth(0.05, 0.14, u)) * vDesert
      const forest = Math.exp(-(((u - 0.155) / 0.115) ** 2 + dvForest))
      const eastNorth = eastMainland * vEastNorth
      const yanhuaHills = Math.exp(-(((u - 0.86) / 0.065) ** 2 + dvYanhua))
      const swVolcanoIsle = Math.exp(-(((u - 0.082) / 0.035) ** 2 + dvSwVolc))

      // 東海四大島嶼專屬微地貌起伏（風痕西嶺、骷髏險峰、滄月靈丘、潮隕南岩）
      const tidehavenWestRidge = Math.exp(-(((u - 0.562) / 0.032) ** 2 + dvTidehaven))
      const skullCrag = Math.exp(-(((u - 0.648) / 0.022) ** 2 + dvSkull))
      const cangyueMound = Math.exp(-(((u - 0.548) / 0.018) ** 2 + dvCangyue))
      const tidefallBluff = Math.exp(-(((u - 0.698) / 0.020) ** 2 + dvTidefall))

      const northSpine = Math.exp(-(((v - (0.115 + 0.04 * Math.sin(u * 11))) / 0.075) ** 2)) * westMainland
      const southSpine = Math.exp(-(dvSouthSpine + ((u - 0.27) / 0.16) ** 2))
      const naturalHills = Math.max(0, baseFbm * 0.58 + 0.26) * 0.62 + detailFbm * 0.16 + microHills * 0.08

      const mountain =
        (northSpine * (1.42 + ridgeVal * 2.55 + subRidge * 0.42) +
          north * (ridgeVal * 1.18 + subRidge * 0.24) +
          southSpine * (0.52 + ridgeVal * 1.62 + subRidge * 0.28) +
          yanhuaHills * (0.45 + ridgeVal * 1.12 + subRidge * 0.22) +
          swVolcanoIsle * (0.85 + ridgeVal * 1.65) +
          tidehavenWestRidge * (0.48 + ridgeVal * 0.92 + subRidge * 0.18) +
          skullCrag * (0.72 + ridgeVal * 1.35) +
          cangyueMound * (0.28 + ridgeVal * 0.45) +
          tidefallBluff * (0.42 + ridgeVal * 0.78)) *
        smooth(0.0, 0.026, coastDist)

      const inlandWater = coastDist > 0.004
        ? sampleInlandWaterUV(u, v) * smooth(0.004, 0.020, coastDist)
        : 0
      waterwayField[i] = inlandWater

      const seaDepth = -0.24 - clamp(-coastDist * 14.0, 0, 2.15)
      const landElev =
        0.16 +
        inlandFactor * 0.34 +
        naturalHills * 1.48 * inlandFactor +
        mountain * 2.15 -
        inlandWater * 0.32

      heights[i] = seaDepth * (1 - land) + landElev * land

      // 寫實級自然地表基礎色（深沉腐殖草甸、風化岩褐、玄武暗礁，內聯展開免每像素閉包分配）
      let r = 0.25, g = 0.33, b = 0.19
      let a: number
      // 土壤與枯草微斑駁
      a = clamp(clamp(baseFbm * 0.65 + 0.25, 0, 1) * 0.42, 0, 1)
      r += (0.36 - r) * a; g += (0.33 - g) * a; b += (0.23 - b) * a
      // 古樹森林深邃冷杉綠
      a = clamp(forest * 0.86, 0, 1)
      r += (0.14 - r) * a; g += (0.25 - g) * a; b += (0.14 - b) * a
      // 西部荒野戈壁風化沙礫
      a = clamp(westDesert * 0.88, 0, 1)
      r += (0.58 - r) * a; g += (0.48 - g) * a; b += (0.34 - b) * a
      // 炎華北原寒旱草甸
      a = clamp(eastNorth * 0.78, 0, 1)
      r += (0.47 - r) * a; g += (0.43 - g) * a; b += (0.26 - b) * a
      // 炎華南域濕潤蒼翠山野
      a = clamp(eastMainland * (1 - eastNorth) * 0.58, 0, 1)
      r += (0.21 - r) * a; g += (0.34 - g) * a; b += (0.21 - b) * a
      // 滄月靈嶼溫潤玉竹青翠
      a = clamp(cangyueMound * 0.78, 0, 1)
      r += (0.20 - r) * a; g += (0.38 - g) * a; b += (0.33 - b) * a
      // 骷髏潮島險惡暗黑玄武礁岩
      a = clamp(skullCrag * 0.92, 0, 1)
      r += (0.22 - r) * a; g += (0.21 - g) * a; b += (0.21 - b) * a
      // 南境枯萎火山焦岩與暗赤礦脈
      const southVolc = south + swVolcanoIsle
      a = clamp(southVolc * 0.90, 0, 1)
      r += (0.22 - r) * a; g += (0.18 - g) * a; b += (0.17 - b) * a
      a = clamp(southVolc * smooth(0.9, 2.2, mountain) * 0.52, 0, 1)
      r += (0.44 - r) * a; g += (0.20 - g) * a; b += (0.13 - b) * a
      // 北境冷灰花崗岩與高山積雪
      a = clamp(north * 0.82, 0, 1)
      r += (0.38 - r) * a; g += (0.39 - g) * a; b += (0.38 - b) * a
      a = clamp(smooth(1.22, 2.45, mountain) * (0.38 + north * 0.62), 0, 1)
      r += (0.86 - r) * a; g += (0.89 - g) * a; b += (0.91 - b) * a
      // 內陸聖河與湖泊深沉青玉水色
      a = clamp(inlandWater * 0.94, 0, 1)
      r += (0.10 - r) * a; g += (0.27 - g) * a; b += (0.33 - b) * a
      // 海床底色
      const shallow = 1 - smooth(0.0, 0.048, -coastDist)
      a = clamp(1 - land, 0, 1)
      r += (0.03 + shallow * 0.09 - r) * a; g += (0.12 + shallow * 0.23 - g) * a; b += (0.22 + shallow * 0.22 - b) * a

      const variation = 1 + baseFbm * 0.12 + detailFbm * 0.08
      const c3 = i * 3
      colors[c3] = clamp(r * variation, 0, 1)
      colors[c3 + 1] = clamp(g * variation, 0, 1)
      colors[c3 + 2] = clamp(b * variation, 0, 1)

      const mask = Math.round(land * 255)
      const m4 = i * 4
      landMask[m4] = landMask[m4 + 1] = landMask[m4 + 2] = mask
      landMask[m4 + 3] = 255
    }
  }

  return { heights, colors, landMask, coastField, waterwayField }
}

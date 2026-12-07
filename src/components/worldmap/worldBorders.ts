// 世界書權威國境線與十二政權版圖資料（1536×1024 標準世界座標空間）
// 參照現實世界輿圖（歐洲與歐亞大陸真實自然國界）設計：
// - 徹底摒棄均勻正弦波浪與圓規弧線，改用「真實地理骨架（山脊／界河／湖岸／林緣／海峽中線）＋多尺度確定性分形中點位移（自然鋸齒折線）」；
// - 萊茵－晨曦國界嚴絲合縫沿 proceduralTerrain.ts 的真實中央主河道（RIVER_POLYLINES[0]）與河谷鎮行進；
// - 晨曦－奧德界繞中央大湖西岸；矮人南界沿北境雪山分水嶺與雪脊山口楔角折行；精靈東界順古樹森林林緣與風語哨所前出角延伸；
// - 聖環教廷呈現實微國／河間高地不規則多邊形領地；東海群島改用現實海洋法風格的俐落折線海疆中線（告別大泡泡圈）；
// - 全部相鄰三國交界端點 100% 鎖死無裂縫，同時服務於 3D 立體世界輿圖與 2D 經典世界總覽圖。

export type BorderKind = 'land' | 'frontline' | 'tribal' | 'maritime' | 'neutral'
export type BorderTerrainStyle = 'mountain' | 'river' | 'forest' | 'frontline' | 'enclave' | 'maritime'

export interface WorldRealm {
  id: string
  name: string
  shortName: string
  capital: string
  color: string
  continent: 'west' | 'sea' | 'east'
  borderKind: BorderKind
  labelPx: [number, number]
  polygon: readonly (readonly [number, number])[]
}

export interface WorldBorderSegment {
  id: string
  kind: BorderKind
  leftRealm?: string
  rightRealm?: string
  closed?: boolean
  points: readonly (readonly [number, number])[]
  clipToLand?: boolean
}

type Pt = readonly [number, number]

/** 確定性帶符號雜湊 -1..1（非週期，避免任何正弦波規律感） */
function hashSigned(a: number, b: number, c: number): number {
  let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 2147483647)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h = h ^ (h >>> 16)
  return ((h >>> 0) / 0xffffffff) * 2 - 1
}

/**
 * 現實世界地圖風格「多尺度分形自然國界折線」生成器：
 * - 不使用正弦波，也不做圓潤樣條平滑；
 * - 透過多層確定性遞迴中點法向位移（Midpoint Displacement），讓長段依山河大勢走向、中段呈不規則河灣與山脊折角、微段帶真實紙質地圖冊鋸齒感；
 * - 嚴格鎖死首尾三國交點與關鍵地理錨點（pinIndices，例如河谷鎮），誤差為 0。
 */
function buildNaturalBorder(
  controlPts: readonly Pt[],
  opts: {
    closed?: boolean
    style?: BorderTerrainStyle
    seed?: number
    pinIndices?: readonly number[]
    levels?: number
  } = {},
): [number, number][] {
  const { closed = false, style = 'mountain', seed = 1, pinIndices = [] } = opts

  // 海疆線採用現實海洋劃界風格：俐落折線（僅極微調或零鋸齒），絕不做波浪或泡泡！
  if (style === 'maritime') {
    return controlPts.map(([x, y]) => [x, y])
  }

  const styleParams: Record<Exclude<BorderTerrainStyle, 'maritime'>, { levels: number; roughness: number; decay: number; maxDisp: number }> = {
    mountain: { levels: 3, roughness: 0.17, decay: 0.56, maxDisp: 9.5 },
    river: { levels: 3, roughness: 0.125, decay: 0.54, maxDisp: 6.5 },
    forest: { levels: 3, roughness: 0.16, decay: 0.58, maxDisp: 8.5 },
    frontline: { levels: 3, roughness: 0.19, decay: 0.55, maxDisp: 10.5 },
    enclave: { levels: 2, roughness: 0.11, decay: 0.52, maxDisp: 4.5 },
  }
  const cfg = styleParams[style]
  const levels = opts.levels ?? cfg.levels

  const pinSet = new Set(pinIndices)
  const segCount = closed ? controlPts.length : controlPts.length - 1
  if (segCount < 1) return controlPts.map(([x, y]) => [x, y])

  const out: [number, number][] = []

  const subdivideEdge = (
    ax: number,
    ay: number,
    bx: number,
    by: number,
    depth: number,
    edgeIdx: number,
    subIdx: number,
    rough: number,
    pinStart: boolean,
    pinEnd: boolean,
  ): [number, number][] => {
    const dx = bx - ax
    const dy = by - ay
    const len = Math.hypot(dx, dy)
    if (depth <= 0 || len < 5.5) {
      return [[ax, ay]]
    }

    // 中點位置略作不對稱偏移（0.42..0.58），徹底消除規律折齒感
    const asym = 0.5 + hashSigned(seed * 97 + depth, edgeIdx * 31 + subIdx, 19) * 0.09
    const mx = ax + dx * asym
    const my = ay + dy * asym
    const nx = -dy / len
    const ny = dx / len

    // 距離鎖定端點太近時收斂微幅，保護三國交界與河谷鎮精準通過
    const endDamp = pinStart || pinEnd ? 0.58 : 1.0
    const rand = hashSigned(seed * 131 + depth * 17, edgeIdx * 53 + subIdx, 73)
    // 疊加輕微二次偏態，偶爾形成現實地圖上特有的局部小凸角／凹灣
    const skew = Math.sign(rand) * Math.pow(Math.abs(rand), 0.85)
    const disp = Math.max(-cfg.maxDisp, Math.min(cfg.maxDisp, skew * len * rough * endDamp))

    const px = mx + nx * disp
    const py = my + ny * disp

    const nextRough = rough * cfg.decay
    const left = subdivideEdge(ax, ay, px, py, depth - 1, edgeIdx, subIdx * 2 + 1, nextRough, pinStart, false)
    const right = subdivideEdge(px, py, bx, by, depth - 1, edgeIdx, subIdx * 2 + 2, nextRough, false, pinEnd)
    return [...left, ...right]
  }

  for (let i = 0; i < segCount; i++) {
    const a = controlPts[i]!
    const b = controlPts[(i + 1) % controlPts.length]!
    const pinStart = (!closed && i === 0) || pinSet.has(i)
    const pinEnd = (!closed && i === segCount - 1) || pinSet.has((i + 1) % controlPts.length)
    const pts = subdivideEdge(a[0], a[1], b[0], b[1], levels, i, 1, cfg.roughness, pinStart, pinEnd)
    for (const p of pts) out.push(p)
  }

  if (!closed) {
    const last = controlPts[controlPts.length - 1]!
    out.push([last[0], last[1]])
  }
  return out
}

function rev(pts: readonly Pt[]): [number, number][] {
  return [...pts].reverse().map(([x, y]) => [x, y])
}

/** 串接多條共享自然折線鏈成閉合多邊形，自動去除銜接處重複頂點 */
function joinChains(...chains: (readonly Pt[])[]): [number, number][] {
  const out: [number, number][] = []
  for (const ch of chains) {
    for (let i = 0; i < ch.length; i++) {
      const p = ch[i]!
      if (out.length > 0) {
        const prev = out[out.length - 1]!
        if (Math.hypot(p[0] - prev[0], p[1] - prev[1]) < 0.6) continue
      }
      out.push([p[0], p[1]])
    }
  }
  if (out.length > 1) {
    const first = out[0]!
    const last = out[out.length - 1]!
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 0.6) out.pop()
  }
  return out
}

/**
 * 折線密化採樣（保留現實地圖銳利自然折角，不再做大圓弧樣條拉圓！）：
 * 供 3D 貼地高程採樣與海岸裁斷使用；同時保持原函式簽章相容既有測試。
 */
export function smoothBorderPoints(
  points: readonly (readonly [number, number])[],
  closed = false,
  subdivisions = 4,
): [number, number][] {
  const n = points.length
  if (n < 2) return points.map(([x, y]) => [x, y])
  const steps = Math.max(1, Math.round(subdivisions))
  const out: [number, number][] = []
  const segCount = closed ? n : n - 1
  for (let i = 0; i < segCount; i++) {
    const a = points[i]!
    const b = points[(i + 1) % n]!
    for (let s = 0; s < steps; s++) {
      const t = s / steps
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
    }
  }
  if (!closed) {
    const last = points[n - 1]!
    out.push([last[0], last[1]])
  }
  return out
}

// ==============================================================================
// 西大陸與東大陸現實地形骨架三國交界錨點（嚴格對齊底圖山脈、河道、森林、湖泊與海岸）
// ==============================================================================
const P_TRIBE_NORTH: Pt = [110, 162]
const P_TRIBE_ELF_DWARF: Pt = [104, 212]
const P_ELF_DWARF_RHINE: Pt = [342, 202]
// 矮人－萊茵－晨曦三國交界：精準落在中央大河出山口 (RIVER_POLYLINES[0]: [0.348,0.245]≈[534,251])
const P_DWARF_RHINE_DAWN: Pt = [534, 246]
const P_COAST_DWARF_DAWN: Pt = [722, 218]

const P_TRIBE_ELF_DEMON: Pt = [118, 676]
const P_ELF_RHINE_AUDE: Pt = [332, 472]
const P_ELF_AUDE_DEMON: Pt = [312, 622]
const P_DAWN_AUDE_DEMON: Pt = [598, 610]
const P_COAST_DAWN_DEMON: Pt = [718, 594]

// 聖環教廷（索里耶爾 [565, 418]：依四河匯流高地劃出的現實多邊形微國領地，像梵蒂岡／盧森堡而非圓環！）
const HR_N: Pt = [551, 368]   // 北端精準銜接萊茵－晨曦界河 (RIVER_POLYLINES[0])
const HR_NE: Pt = [594, 382]  // 東北河階折角
const HR_E: Pt = [608, 414]   // 東方朝聖關口
const HR_SE: Pt = [596, 452]  // 東南大湖支流口
const HR_S: Pt = [566, 464]   // 南端精準銜接晨曦－奧德界河
const HR_SW: Pt = [528, 452]  // 西南端精準銜接萊茵－奧德分水嶺
const HR_W: Pt = [516, 418]   // 西方古道高地
const HR_NW: Pt = [528, 386]  // 西北河灣

// 東大陸（炎華之地）：媞丹汗國（鷹河榷場 [1318, 262]）－大燁朝廷（青丘屯 [1310, 345]）
// 沿鷹河南麓河谷與長城式邊塞分水嶺折行
const P_EAST_BORDER_W: Pt = [1224, 304]
const P_EAST_BORDER_E: Pt = [1528, 312]

// ==============================================================================
// 全部共享現實地形分形國境鏈
// ==============================================================================

// 1. 北境雪山南麓分水嶺（矮人氏族聯盟南界：在雪脊哨站 [430,185] 南側略凸出扼守北境山口，往東西依山腳峽谷起伏）
const C_DWARF_ELF = buildNaturalBorder(
  [P_TRIBE_ELF_DWARF, [148, 214], [192, 198], [244, 208], [286, 192], [318, 206], P_ELF_DWARF_RHINE],
  { style: 'mountain', seed: 101 },
)
const C_DWARF_RHINE = buildNaturalBorder(
  [P_ELF_DWARF_RHINE, [378, 218], [414, 224], [446, 222], [488, 232], P_DWARF_RHINE_DAWN],
  { style: 'mountain', seed: 102 },
)
const C_DWARF_DAWN = buildNaturalBorder(
  [P_DWARF_RHINE_DAWN, [568, 238], [608, 216], [648, 228], [684, 212], P_COAST_DWARF_DAWN],
  { style: 'mountain', seed: 103 },
)

// 2. 西部荒野戈壁－古樹森林林緣界（沿沙海與深林天然分界，順著苔語村 [125,395] 西麓山溪折行）
const C_TRIBE_DWARF = buildNaturalBorder(
  [P_TRIBE_NORTH, [112, 186], P_TRIBE_ELF_DWARF],
  { style: 'mountain', seed: 201, levels: 2 },
)
const C_TRIBE_ELF = buildNaturalBorder(
  [P_TRIBE_ELF_DWARF, [92, 266], [98, 326], [88, 388], [98, 448], [86, 514], [96, 578], [108, 632], P_TRIBE_ELF_DEMON],
  { style: 'forest', seed: 202 },
)

// 3. 古樹森林東緣（精靈王庭東界：風語崗哨 [300,265] 處自然突出一座林緣前哨角，往南順萊茵西麓丘陵與山谷折向西南）
const C_ELF_RHINE = buildNaturalBorder(
  [P_ELF_DWARF_RHINE, [362, 246], [356, 286], [340, 326], [352, 370], [332, 412], [344, 444], P_ELF_RHINE_AUDE],
  { style: 'forest', seed: 301 },
)
const C_ELF_AUDE = buildNaturalBorder(
  [P_ELF_RHINE_AUDE, [316, 506], [326, 548], [304, 586], P_ELF_AUDE_DEMON],
  { style: 'forest', seed: 302 },
)

// 4. 中央平原人類四國交界（嚴格依真實界河、湖岸與分水嶺劃界！）
// 4a. 萊茵帝國－晨曦王國：完全沿 proceduralTerrain.ts 真實大河 RIVER_POLYLINES[0] 行進！
//     ([534,246] → [548,274] → 河谷鎮 [560,300] → [554,332] → HR_N [551,368])
const C_RHINE_DAWN = buildNaturalBorder(
  [P_DWARF_RHINE_DAWN, [548, 274], [560, 300], [554, 334], HR_N],
  { style: 'river', seed: 401, pinIndices: [2] },
)
// 4b. 萊茵帝國－奧德聯邦：沿中央丘陵分水嶺折行（北保萊茵堡 [425,345]，南護阿爾貝納 [478,548]）
const C_RHINE_AUDE = buildNaturalBorder(
  [P_ELF_RHINE_AUDE, [374, 482], [416, 464], [456, 476], [494, 462], HR_SW],
  { style: 'river', seed: 402 },
)
// 4c. 晨曦王國－奧德聯邦：沿中央大湖 (INLAND_LAKES[0] ≈ [611,530]) 西側湖岸與谷道折行南下！
const C_DAWN_AUDE = buildNaturalBorder(
  [HR_S, [576, 498], [564, 534], [582, 570], P_DAWN_AUDE_DEMON],
  { style: 'river', seed: 403 },
)
// 4d. 聖環教廷（索里耶爾）獨立多邊形河間領地（三段閉合，嚴格共用 HR_N / HR_S / HR_SW 交點）
const C_HR_N_TO_S_EAST = buildNaturalBorder(
  [HR_N, [576, 372], HR_NE, HR_E, HR_SE, [582, 462], HR_S],
  { style: 'enclave', seed: 404 },
)
const C_HR_S_TO_SW = buildNaturalBorder(
  [HR_S, [546, 462], HR_SW],
  { style: 'enclave', seed: 405 },
)
const C_HR_SW_TO_N_WEST = buildNaturalBorder(
  [HR_SW, HR_W, HR_NW, [538, 374], HR_N],
  { style: 'enclave', seed: 406 },
)
const C_HOLY_RING_FULL = joinChains(C_HR_N_TO_S_EAST, C_HR_S_TO_SW, C_HR_SW_TO_N_WEST)

// 5. 南境枯萎荒原北界（人魔停戰前線：沿焦土斷崖、河谷防線與獸骨荒丘北麓犬牙交錯）
const C_FRONT_TRIBE_DEMON = buildNaturalBorder(
  [[10, 752], [44, 744], [82, 748], [108, 714], P_TRIBE_ELF_DEMON],
  { style: 'frontline', seed: 501 },
)
const C_FRONT_ELF_DEMON = buildNaturalBorder(
  [P_TRIBE_ELF_DEMON, [160, 662], [202, 672], [242, 646], [278, 636], P_ELF_AUDE_DEMON],
  { style: 'frontline', seed: 502 },
)
const C_FRONT_AUDE_DEMON = buildNaturalBorder(
  [P_ELF_AUDE_DEMON, [354, 610], [404, 618], [452, 604], [506, 618], [554, 606], P_DAWN_AUDE_DEMON],
  { style: 'frontline', seed: 503 },
)
const C_FRONT_DAWN_DEMON = buildNaturalBorder(
  [P_DAWN_AUDE_DEMON, [636, 618], [674, 598], P_COAST_DAWN_DEMON],
  { style: 'frontline', seed: 504 },
)

// 6. 灰港鎮中立自由港區（貼合背後丘陵防線的小巧沿海飛地）
const C_ASHPORT_NEUTRAL = buildNaturalBorder(
  [[576, 832], [544, 834], [520, 852], [522, 882], [548, 898]],
  { style: 'enclave', seed: 601 },
)

// 7. 東海群島海疆線（現實海洋法／海峽等距中線風格的俐落多邊形折線，絕不畫成圓滾滾的大泡泡！）
const C_MARITIME_SEVEN_TIDES = buildNaturalBorder(
  [
    [820, 326],
    [956, 304],
    [1044, 344],
    [1156, 424],
    [1160, 502],
    [1112, 578],
    [1024, 558],
    [946, 520],
    [838, 514],
    [792, 444],
  ],
  { closed: true, style: 'maritime' },
)
const C_MARITIME_FOUR_SEASONS = buildNaturalBorder(
  [
    [796, 566],
    [892, 554],
    [926, 604],
    [908, 668],
    [814, 672],
    [776, 620],
  ],
  { closed: true, style: 'maritime' },
)

// 8. 東大陸（炎華之地）：媞丹汗國－大燁朝廷茶馬國境線（沿鷹河南麓河谷與關隘山脊折行）
const C_TIDAN_YANYE = buildNaturalBorder(
  [P_EAST_BORDER_W, [1264, 294], [1308, 304], [1356, 290], [1406, 308], [1454, 296], [1494, 314], P_EAST_BORDER_E],
  { style: 'mountain', seed: 801 },
)

/** 十二個世界書獨立政權／領地完整疆域定義（典雅低飽和古輿圖政區色，多邊形由共享自然折線無縫拼合） */
export const WORLD_REALMS: readonly WorldRealm[] = [
  {
    id: 'dwarf_clans',
    name: '矮人氏族聯盟',
    shortName: '矮人氏族聯盟',
    capital: 'ironforge',
    color: '#88a2bd',
    continent: 'west',
    borderKind: 'land',
    labelPx: [330, 148],
    polygon: joinChains(
      [[110, 162], [182, 85], [315, 48], [445, 50], [585, 68], [685, 115], [722, 176]],
      rev(C_DWARF_DAWN),
      rev(C_DWARF_RHINE),
      rev(C_DWARF_ELF),
      rev(C_TRIBE_DWARF),
    ),
  },
  {
    id: 'wild_tribes',
    name: '荒野部落聯盟',
    shortName: '荒野部落',
    capital: 'sandcastle',
    color: '#c9924c',
    continent: 'west',
    borderKind: 'tribal',
    labelPx: [56, 476],
    polygon: joinChains(
      [[8, 204]],
      C_TRIBE_DWARF,
      C_TRIBE_ELF,
      rev(C_FRONT_TRIBE_DEMON),
      [[8, 752]],
    ),
  },
  {
    id: 'elf_court',
    name: '精靈王庭',
    shortName: '精靈王庭',
    capital: 'silvermoon',
    color: '#4e9c6b',
    continent: 'west',
    borderKind: 'land',
    labelPx: [216, 528],
    polygon: joinChains(
      C_DWARF_ELF,
      C_ELF_RHINE,
      C_ELF_AUDE,
      rev(C_FRONT_ELF_DEMON),
      rev(C_TRIBE_ELF),
    ),
  },
  {
    id: 'rhine_empire',
    name: '萊茵帝國',
    shortName: '萊茵帝國',
    capital: 'rhineburg',
    color: '#4d76ba',
    continent: 'west',
    borderKind: 'land',
    labelPx: [436, 294],
    polygon: joinChains(
      C_DWARF_RHINE,
      C_RHINE_DAWN,
      rev(C_HR_SW_TO_N_WEST),
      rev(C_RHINE_AUDE),
      rev(C_ELF_RHINE),
    ),
  },
  {
    id: 'holy_ring',
    name: '聖環教廷',
    shortName: '聖環教廷',
    capital: 'soriel',
    color: '#dfc77a',
    continent: 'west',
    borderKind: 'land',
    labelPx: [564, 386],
    polygon: C_HOLY_RING_FULL,
  },
  {
    id: 'dawn_kingdom',
    name: '晨曦王國',
    shortName: '晨曦王國',
    capital: 'dawnlight',
    color: '#d49b40',
    continent: 'west',
    borderKind: 'land',
    labelPx: [662, 355],
    polygon: joinChains(
      C_DWARF_DAWN,
      [[738, 318], [760, 405], [766, 462], [734, 534]],
      rev(C_FRONT_DAWN_DEMON),
      rev(C_DAWN_AUDE),
      rev(C_HR_N_TO_S_EAST),
      rev(C_RHINE_DAWN),
    ),
  },
  {
    id: 'aude_federation',
    name: '奧德聯邦',
    shortName: '奧德聯邦',
    capital: 'albena',
    color: '#4b9e9a',
    continent: 'west',
    borderKind: 'land',
    labelPx: [472, 510],
    polygon: joinChains(
      C_RHINE_AUDE,
      rev(C_HR_S_TO_SW),
      C_DAWN_AUDE,
      rev(C_FRONT_AUDE_DEMON),
      rev(C_ELF_AUDE),
    ),
  },
  {
    id: 'demon_council',
    name: '魔族領主議會',
    shortName: '魔族領主議會',
    capital: 'bloodplume',
    color: '#b8474c',
    continent: 'west',
    borderKind: 'frontline',
    labelPx: [358, 725],
    polygon: joinChains(
      C_FRONT_TRIBE_DEMON,
      C_FRONT_ELF_DEMON,
      C_FRONT_AUDE_DEMON,
      C_FRONT_DAWN_DEMON,
      [[666, 692], [616, 780], [572, 868], [525, 962], [375, 980], [230, 955], [95, 895], [8, 845]],
    ),
  },
  {
    id: 'seven_tides',
    name: '七潮議會',
    shortName: '七潮議會',
    capital: 'tidehaven',
    color: '#4c8fc4',
    continent: 'sea',
    borderKind: 'maritime',
    labelPx: [1015, 368],
    polygon: C_MARITIME_SEVEN_TIDES,
  },
  {
    id: 'four_seasons',
    name: '玉璘四時殿',
    shortName: '玉璘四時殿',
    capital: 'canglue',
    color: '#49a89a',
    continent: 'sea',
    borderKind: 'maritime',
    labelPx: [856, 672],
    polygon: C_MARITIME_FOUR_SEASONS,
  },
  {
    id: 'tidan_khanate',
    name: '媞丹汗國',
    shortName: '媞丹汗國',
    capital: 'jinzhang',
    color: '#c8803c',
    continent: 'east',
    borderKind: 'land',
    labelPx: [1396, 206],
    polygon: joinChains(
      [[1296, 82], [1425, 68], [1528, 108]],
      rev(C_TIDAN_YANYE),
      [[1258, 200]],
    ),
  },
  {
    id: 'yanye_court',
    name: '大燁朝廷',
    shortName: '大燁朝廷',
    capital: 'longan',
    color: '#bc4945',
    continent: 'east',
    borderKind: 'land',
    labelPx: [1355, 610],
    polygon: joinChains(
      C_TIDAN_YANYE,
      [[1528, 580], [1495, 795], [1392, 882], [1284, 820], [1255, 710], [1268, 590], [1228, 492], [1248, 415]],
    ),
  },
]

export const REALM_BY_ID: ReadonlyMap<string, WorldRealm> = new Map(WORLD_REALMS.map((r) => [r.id, r]))

/** 不重複的共享國境線段清單（每條相鄰國界只繪製一次，雙側貼合兩國柔和政區暈邊） */
export const WORLD_BORDER_SEGMENTS: readonly WorldBorderSegment[] = [
  { id: 'dwarf_elf', kind: 'land', leftRealm: 'dwarf_clans', rightRealm: 'elf_court', clipToLand: true, points: C_DWARF_ELF },
  { id: 'dwarf_rhine', kind: 'land', leftRealm: 'dwarf_clans', rightRealm: 'rhine_empire', clipToLand: true, points: C_DWARF_RHINE },
  { id: 'dwarf_dawn', kind: 'land', leftRealm: 'dwarf_clans', rightRealm: 'dawn_kingdom', clipToLand: true, points: C_DWARF_DAWN },

  { id: 'tribe_dwarf_north', kind: 'tribal', leftRealm: 'dwarf_clans', rightRealm: 'wild_tribes', clipToLand: true, points: C_TRIBE_DWARF },
  { id: 'tribe_elf', kind: 'tribal', leftRealm: 'elf_court', rightRealm: 'wild_tribes', clipToLand: true, points: C_TRIBE_ELF },

  { id: 'elf_rhine', kind: 'land', leftRealm: 'rhine_empire', rightRealm: 'elf_court', clipToLand: true, points: C_ELF_RHINE },
  { id: 'elf_aude', kind: 'land', leftRealm: 'aude_federation', rightRealm: 'elf_court', clipToLand: true, points: C_ELF_AUDE },

  { id: 'rhine_dawn', kind: 'land', leftRealm: 'dawn_kingdom', rightRealm: 'rhine_empire', clipToLand: true, points: C_RHINE_DAWN },
  { id: 'rhine_aude', kind: 'land', leftRealm: 'rhine_empire', rightRealm: 'aude_federation', clipToLand: true, points: C_RHINE_AUDE },
  { id: 'dawn_aude', kind: 'land', leftRealm: 'dawn_kingdom', rightRealm: 'aude_federation', clipToLand: true, points: C_DAWN_AUDE },
  { id: 'holy_ring_enclave', kind: 'land', rightRealm: 'holy_ring', closed: true, clipToLand: true, points: C_HOLY_RING_FULL },

  { id: 'frontline_tribe_demon', kind: 'frontline', leftRealm: 'wild_tribes', rightRealm: 'demon_council', clipToLand: true, points: C_FRONT_TRIBE_DEMON },
  { id: 'frontline_elf_demon', kind: 'frontline', leftRealm: 'elf_court', rightRealm: 'demon_council', clipToLand: true, points: C_FRONT_ELF_DEMON },
  { id: 'frontline_aude_demon', kind: 'frontline', leftRealm: 'aude_federation', rightRealm: 'demon_council', clipToLand: true, points: C_FRONT_AUDE_DEMON },
  { id: 'frontline_dawn_demon', kind: 'frontline', leftRealm: 'dawn_kingdom', rightRealm: 'demon_council', clipToLand: true, points: C_FRONT_DAWN_DEMON },

  { id: 'ashport_neutral', kind: 'neutral', clipToLand: true, points: C_ASHPORT_NEUTRAL },

  { id: 'maritime_seven_tides', kind: 'maritime', rightRealm: 'seven_tides', closed: true, clipToLand: false, points: C_MARITIME_SEVEN_TIDES },
  { id: 'maritime_four_seasons', kind: 'maritime', rightRealm: 'four_seasons', closed: true, clipToLand: false, points: C_MARITIME_FOUR_SEASONS },

  { id: 'tidan_yanye', kind: 'land', leftRealm: 'tidan_khanate', rightRealm: 'yanye_court', clipToLand: true, points: C_TIDAN_YANYE },
]

/** 射線法點在多邊形內判定 */
export function pointInPolygon(px: number, py: number, poly: readonly (readonly [number, number])[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!
    const [xj, yj] = poly[j]!
    const intersect = (yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi
    if (intersect) inside = !inside
  }
  return inside
}

/** 查詢標準 1536×1024 像素點所屬政權（優先判定嵌入平原核心的聖環教廷） */
export function realmAtPixel(px: number, py: number): WorldRealm | null {
  const holy = REALM_BY_ID.get('holy_ring')
  if (holy && pointInPolygon(px, py, holy.polygon)) return holy
  for (const r of WORLD_REALMS) {
    if (r.id === 'holy_ring') continue
    if (pointInPolygon(px, py, r.polygon)) return r
  }
  return null
}

/** 將現實自然折線點列輸出為 SVG path `d` 字串（保留所有真實鋸齒與折角） */
export function borderPointsToSvgPath(points: readonly (readonly [number, number])[], closed = false): string {
  if (!points.length) return ''
  const parts = points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`)
  if (closed) parts.push('Z')
  return parts.join(' ')
}

import * as T from 'three'

// 晨光城・子爵莊園室內 2.5D HD-2D 3D 建築與基礎家具建構器
// 支援雙層結構（29 × 19 格，gx: 0..28, gy: 0..18 → 世界座標 x = gx - 16 ∈ [-16, 12], z = gy - 10 ∈ [-10, 8]，中軸 x = -2）
// - floorLevel === 1 (manor/dawnlight/hall_1f): 一樓迎賓大廳 + 宴會餐廳 + 起居書房
// - floorLevel === 2 (manor/dawnlight/hall_2f): 二樓挑空回廊 + 子爵主臥 + 貴賓客房
export function buildManorInterior({ area, floorLevel, scene, boxes, B, roofs, label, pick, rand, flowers, tub }) {
  const level = floorLevel ?? (area?.key?.includes('2f') ? 2 : 1)
  const W = area?.width ?? 29
  const H = area?.height ?? 19

  // ── 晨光貴族莊園色盤（精準配合 villageArt.js 木紋著色與暖光自發光閾值） ──
  const PAL = {
    // 象牙石灰石與大理石
    ivory: 0xd8ccb8,
    ivoryHi: 0xe6dcc8,
    ivoryMid: 0xc9ba9f,
    ivoryShade: 0xa99a84,
    marble: 0xede5d6,
    darkStone: 0x504742,
    hearthSlate: 0x3b3538,

    // 胡桃木 / 橡木 / 蜂蜜橡木（觸發著色器木紋質感）
    walnutDark: 0x4c2d1f,
    walnut: 0x613a27,
    oakDark: 0x6e432a,
    oak: 0x7c4d32,
    oakWarm: 0x8c593b,
    oakLight: 0x9b6745,
    honeyA: 0x8e5d3a,
    honeyB: 0x9d6c45,
    honeyC: 0x7e5032,
    honeyHi: 0xa9784e,

    // 絲絨與織品
    crimson: 0x8e1f2d,
    crimsonHi: 0xa42838,
    crimsonDark: 0x641520,
    burgundy: 0x761b29,
    cream: 0xf1e6cf,
    creamShade: 0xdccbb0,
    royalBlue: 0x324e73,
    slateBlue: 0x496a91,
    emerald: 0x265942,
    emeraldHi: 0x367a58,

    // 金屬與自發光暖源
    iron: 0x2f2e36,
    brass: 0xe5ae50,
    gold: 0xdba344,
    goldBright: 0xf2c868,
    lampGlow: 0xffc14d,     // 觸發 villageArt 暖燈自發光
    sunGlass: 0xffcc54,     // 觸發晨光彩窗自發光
    sunGlassHi: 0xffdb78,
    amberGlass: 0xffa638,
    rubyGlass: 0xc8383c,
    sapphireGlass: 0x3b6ea5,
    fireCore: 0xffdf68,
    ember: 0xff621e,
    wax: 0xf8efd8,
    parchment: 0xf7e7c4,
  }

  const lamps = []
  const fxWindows = []
  const flames = []
  const embers = []
  const extraDisposables = []
  const extraSceneObjects = []

  const trackDisp = (obj) => { extraDisposables.push(obj); return obj }
  const trackObj = (obj) => { scene.add(obj); extraSceneObjects.push(obj); return obj }

  const rPick = (arr) => (pick ? pick(arr) : arr[Math.floor((rand ? rand() : Math.random()) * arr.length)])
  const rVal = () => (rand ? rand() : Math.random())

  // ── 通用精細建築 / 紋章 / 裝飾輔助 ──
  function addPlaque(x, y, z, text, scale = 0.62) {
    if (!label) return null
    const m = label(x, y, z, text)
    m.scale.setScalar(scale)
    return m
  }

  // 平鋪於 XZ 地面的像素菱形花紋（不繞 Z 軸旋轉，完全貼平地板）
  function addFloorDiamond(x, y, z, size, h, col) {
    B(x, y, z, size, h, size * 0.36, col)
    B(x, y, z, size * 0.36, h, size, col)
    B(x, y, z, size * 0.68, h, size * 0.68, col)
  }

  // 晨光太陽紋章（圓環 + 放射光芒 + 中心金菱）
  function addDawnCrest(x, y, z, r = 0.42, facingZ = 1) {
    const dz = facingZ
    const segs = 16
    for (let i = 0; i < segs; i++) {
      const a = (i * Math.PI * 2) / segs
      B(x + Math.cos(a) * r, y + Math.sin(a) * r, z + dz * 0.03, r * 0.42, r * 0.14, 0.07, PAL.gold, a + Math.PI / 2)
    }
    B(x, y, z + dz * 0.015, r * 1.55, r * 1.55, 0.05, PAL.crimson, Math.PI / 4)
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI * 2) / 12
      const len = i % 2 === 0 ? r * 0.72 : r * 0.45
      B(x + Math.cos(a) * r * 0.5, y + Math.sin(a) * r * 0.5, z + dz * 0.055, len, r * 0.12, 0.06, i % 2 === 0 ? PAL.goldBright : PAL.brass, a)
    }
    B(x, y, z + dz * 0.085, r * 0.48, r * 0.48, 0.07, PAL.goldBright, Math.PI / 4)
    B(x, y, z + dz * 0.11, r * 0.24, r * 0.24, 0.05, PAL.sunGlassHi, Math.PI / 4)
  }

  // 黃銅壁燈（壁托 + 蠟燭 + 暖光火苗 + 加入 lamps）
  function addWallSconce(x, y, z, dirX = 0, dirZ = 1, glowSize = 2.4) {
    // 壁掛底座
    B(x, y, z, dirX ? 0.07 : 0.18, 0.34, dirZ ? 0.07 : 0.18, PAL.gold)
    B(x + dirX * 0.03, y, z + dirZ * 0.03, dirX ? 0.04 : 0.11, 0.22, dirZ ? 0.04 : 0.11, PAL.walnutDark)
    // 伸出彎臂
    const ax = x + dirX * 0.14
    const az = z + dirZ * 0.14
    B(ax, y - 0.04, az, dirX ? 0.24 : 0.06, 0.055, dirZ ? 0.24 : 0.06, PAL.brass)
    const cx = x + dirX * 0.24
    const cz = z + dirZ * 0.24
    // 燭台盤與白蠟
    B(cx, y + 0.01, cz, 0.17, 0.045, 0.17, PAL.brass)
    B(cx, y + 0.14, cz, 0.075, 0.22, 0.075, PAL.wax)
    // 自發光暖焰
    B(cx, y + 0.3, cz, 0.065, 0.12, 0.065, PAL.lampGlow)
    lamps.push([cx + dirX * 0.08, y + 0.34, cz + dirZ * 0.08, glowSize])
  }

  // 科林斯凹槽石柱（北牆與側牆共用）
  function addPilaster(x, z, wallH, axis = 'north') {
    const isNorth = axis === 'north'
    const dx = axis === 'west' ? 1 : axis === 'east' ? -1 : 0
    const dz = isNorth ? 1 : 0
    const px = x + dx * 0.28
    const pz = z + dz * 0.28
    const w = isNorth ? 0.44 : 0.24
    const d = isNorth ? 0.24 : 0.44
    // 柱礎
    B(px, 0.18, pz, w + 0.14, 0.36, d + 0.14, PAL.ivoryShade)
    B(px, 0.42, pz, w + 0.08, 0.12, d + 0.08, PAL.marble)
    B(px, 0.51, pz, w + 0.04, 0.06, d + 0.04, PAL.gold)
    // 柱身
    const shaftH = wallH - 1.12
    B(px, 0.54 + shaftH * 0.5, pz, w, shaftH, d, PAL.ivory)
    // 三道凹槽飾條
    for (const s of [-0.12, 0, 0.12]) {
      B(
        px + (isNorth ? s : dx * 0.11),
        0.54 + shaftH * 0.5,
        pz + (isNorth ? 0.11 : s),
        isNorth ? 0.055 : 0.05,
        shaftH - 0.14,
        isNorth ? 0.05 : 0.055,
        PAL.marble
      )
    }
    // 科林斯金飾柱頭
    const capY = wallH - 0.58
    B(px, capY, pz, w + 0.08, 0.08, d + 0.08, PAL.gold)
    B(px, capY + 0.14, pz, w + 0.14, 0.2, d + 0.14, PAL.ivoryHi)
    B(px, capY + 0.16, pz + dz * 0.05, w + 0.16, 0.07, d + 0.16, PAL.brass)
    B(px, capY + 0.29, pz, w + 0.22, 0.12, d + 0.22, PAL.marble)
  }

  // 北牆晨光彩繪拱窗（自發光晨金玻璃 + 晨光玫瑰花格 + 石雕拱券）
  function addStainedGlassWindow(wx, baseY, winH, winW = 1.72, zWall = -9.45) {
    const cy = baseY + winH * 0.5
    const archR = winW * 0.47
    const archCy = baseY + winH - archR - 0.12
    const rectH = archCy - baseY

    // 外石窗框與厚實窗台
    B(wx, baseY - 0.07, zWall + 0.06, winW + 0.42, 0.16, 0.46, PAL.marble)
    B(wx, baseY - 0.18, zWall + 0.02, winW + 0.28, 0.09, 0.34, PAL.gold)
    for (const s of [-1, 1]) {
      B(wx + s * (winW * 0.5 + 0.08), baseY + rectH * 0.5, zWall + 0.02, 0.17, rectH + 0.16, 0.3, PAL.ivoryHi)
      B(wx + s * (winW * 0.5 - 0.01), baseY + rectH * 0.5, zWall + 0.07, 0.06, rectH, 0.22, PAL.gold)
    }

    // 下部發光晨金彩窗玻璃（分割為三道直櫺 + 彩色菱格）
    const cols = 5
    const rows = Math.max(4, Math.round(rectH / 0.38))
    const cw = (winW - 0.12) / cols
    const rh = rectH / rows
    for (let c = 0; c < cols; c++) {
      for (let r = 0; r < rows; r++) {
        const px = wx - (winW - 0.12) * 0.5 + (c + 0.5) * cw
        const py = baseY + (r + 0.5) * rh
        const borderPane = c === 0 || c === cols - 1 || r === 0
        const paneCol = borderPane
          ? ((c + r) % 2 === 0 ? PAL.amberGlass : PAL.rubyGlass)
          : ((c + r) % 3 === 0 ? PAL.sunGlassHi : PAL.sunGlass)
        B(px, py, zWall - 0.02, cw - 0.025, rh - 0.025, 0.09, paneCol)
      }
    }
    // 細木 / 鐵藝直櫺與橫櫺
    for (const s of [-0.32, 0, 0.32]) {
      B(wx + s * winW, baseY + rectH * 0.5, zWall + 0.05, 0.045, rectH, 0.09, PAL.walnutDark)
    }
    for (let r = 1; r < rows; r++) {
      B(wx, baseY + r * rh, zWall + 0.05, winW - 0.08, 0.036, 0.08, PAL.walnutDark)
    }

    // 上部半圓拱窗玻璃 + 晨光玫瑰花格
    const archSteps = 9
    for (let k = 0; k < archSteps; k++) {
      const f = (k + 0.5) / archSteps
      const yy = archCy + f * archR * 0.94
      const span = Math.sqrt(Math.max(0.01, 1 - f * f)) * archR * 1.94
      B(wx, yy, zWall - 0.02, span, (archR / archSteps) * 1.06, 0.09, k % 2 === 0 ? PAL.sunGlassHi : PAL.sunGlass)
    }
    // 拱券石雕外框與金色飾線
    const arcSegs = 14
    for (let k = 0; k < arcSegs; k++) {
      const a = ((k + 0.5) * Math.PI) / arcSegs
      const segW = (Math.PI * (archR + 0.09)) / arcSegs + 0.03
      B(wx + Math.cos(a) * (archR + 0.1), archCy + Math.sin(a) * (archR + 0.1), zWall + 0.04, segW, 0.16, 0.3, PAL.marble, a - Math.PI / 2)
      B(wx + Math.cos(a) * (archR + 0.01), archCy + Math.sin(a) * (archR + 0.01), zWall + 0.09, segW * 0.94, 0.05, 0.2, PAL.gold, a - Math.PI / 2)
    }
    // 拱頂玫瑰太陽輻條
    const roseY = archCy + archR * 0.36
    const roseR = archR * 0.34
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4
      B(wx + Math.cos(a) * roseR * 0.5, roseY + Math.sin(a) * roseR * 0.5, zWall + 0.06, roseR, 0.034, 0.07, PAL.gold, a)
    }
    B(wx, roseY, zWall + 0.075, roseR * 0.55, roseR * 0.55, 0.06, PAL.rubyGlass, Math.PI / 4)
    B(wx, roseY, zWall + 0.09, roseR * 0.26, roseR * 0.26, 0.05, PAL.sunGlassHi, Math.PI / 4)
    // 拱頂拱心石
    B(wx, archCy + archR + 0.13, zWall + 0.08, 0.22, 0.26, 0.34, PAL.ivoryHi)
    B(wx, archCy + archR + 0.13, zWall + 0.16, 0.1, 0.14, 0.12, PAL.gold)

    lamps.push([wx, cy + 0.1, zWall + 0.45, 3.1])
    fxWindows.push({ x: wx, y: cy, z: zWall })
  }

  // 晨光織錦掛毯（紅金底 + 流蘇 + 晨光太陽徽記）
  function addTapestry(wx, topY, h = 1.95, w = 1.15, zWall = -9.45) {
    const cy = topY - h * 0.5
    // 黃銅掛桿與兩端圓球
    B(wx, topY + 0.05, zWall + 0.08, w + 0.28, 0.06, 0.07, PAL.brass)
    for (const s of [-1, 1]) {
      B(wx + s * (w * 0.5 + 0.16), topY + 0.05, zWall + 0.08, 0.11, 0.11, 0.11, PAL.goldBright)
    }
    // 深紅絨底 + 雙金邊框
    B(wx, cy, zWall + 0.04, w, h, 0.05, PAL.crimson)
    B(wx, cy, zWall + 0.065, w - 0.14, h - 0.16, 0.03, PAL.gold)
    B(wx, cy, zWall + 0.08, w - 0.24, h - 0.28, 0.03, PAL.crimsonDark)
    // 下緣流蘇三角與金穗
    B(wx, topY - h - 0.14, zWall + 0.04, w * 0.65, 0.32, 0.045, PAL.crimson, Math.PI / 4)
    for (let i = -3; i <= 3; i++) {
      B(wx + i * (w * 0.13), topY - h - 0.05, zWall + 0.07, 0.04, 0.14, 0.04, PAL.goldBright)
    }
    addDawnCrest(wx, cy + 0.08, zWall + 0.08, Math.min(w, h) * 0.27, 1)
  }

  // 室內釉陶盆栽（晨光柑橘 / 翠蕨）
  function addPottedPlant(wx, wz, variant = 0) {
    // 彩釉陶盆與底座
    B(wx, 0.06, wz, 0.56, 0.12, 0.56, PAL.ivoryShade)
    B(wx, 0.24, wz, 0.46, 0.32, 0.46, variant % 2 === 0 ? 0x9c5536 : 0x3b5c6e)
    B(wx, 0.42, wz, 0.54, 0.08, 0.54, variant % 2 === 0 ? 0xb86a44 : 0x4f788c)
    B(wx, 0.36, wz, 0.5, 0.04, 0.5, PAL.gold)
    B(wx, 0.45, wz, 0.4, 0.04, 0.4, PAL.walnutDark)
    if (variant % 2 === 0) {
      // 小型室內柑橘樹
      B(wx, 0.72, wz, 0.09, 0.56, 0.09, PAL.walnut)
      const leafCols = [0x3b6e3c, 0x4e8544, 0x61994e]
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4
        const rad = 0.18 + (i % 2) * 0.06
        const ly = 0.96 + (i % 3) * 0.11
        B(wx + Math.cos(a) * rad, ly, wz + Math.sin(a) * rad, 0.24, 0.22, 0.24, leafCols[i % 3])
      }
      B(wx, 1.24, wz, 0.34, 0.26, 0.34, 0x568d48)
      // 幾顆暖橙色晨光小柑橘
      for (const [ox, oy, oz] of [[0.18, 1.02, 0.16], [-0.16, 1.12, 0.14], [0.06, 1.26, -0.14]]) {
        B(wx + ox, oy, wz + oz, 0.085, 0.085, 0.085, 0xf29f24)
      }
    } else {
      // 豐茂羽葉蕨類
      const leafCols = [0x2f6339, 0x427c44, 0x5c964d]
      for (let i = 0; i < 10; i++) {
        const a = (i * Math.PI * 2) / 10
        const dist = 0.15 + (i % 2) * 0.09
        const h = 0.28 + (i % 3) * 0.11
        B(wx + Math.cos(a) * dist, 0.56 + h * 0.35, wz + Math.sin(a) * dist, 0.16, h, 0.14, leafCols[i % 3], Math.cos(a) * 0.28)
      }
      B(wx, 0.84, wz, 0.22, 0.32, 0.22, 0x65a052)
    }
  }

  // 精緻高背餐椅 / 靠背木椅（facing: 'N'|'S'|'E'|'W'，表示椅面朝向）
  function addChair(wx, wz, facing = 'N', seatCol = PAL.crimson, scale = 1) {
    const sw = 0.42 * scale
    const sd = 0.4 * scale
    const sh = 0.44 * scale
    const bh = 0.52 * scale
    // 四隻椅腳
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        B(wx + sx * sw * 0.4, sh * 0.5, wz + sz * sd * 0.4, 0.055 * scale, sh, 0.055 * scale, PAL.walnut)
      }
    }
    // 椅座木框 + 軟墊
    B(wx, sh, wz, sw, 0.06 * scale, sd, PAL.oak)
    B(wx, sh + 0.045 * scale, wz, sw * 0.88, 0.05 * scale, sd * 0.88, seatCol)
    // 高背靠背
    const dir = facing === 'N' ? [0, 1] : facing === 'S' ? [0, -1] : facing === 'E' ? [-1, 0] : [1, 0]
    const bx = wx + dir[0] * (sw * 0.44)
    const bz = wz + dir[1] * (sd * 0.44)
    const alongX = dir[1] !== 0
    for (const s of [-1, 1]) {
      B(
        bx + (alongX ? s * sw * 0.42 : 0),
        sh + bh * 0.5,
        bz + (alongX ? 0 : s * sd * 0.42),
        0.055 * scale,
        bh,
        0.055 * scale,
        PAL.walnut
      )
    }
    // 頂橫木 + 軟墊背板
    B(bx, sh + bh - 0.04 * scale, bz, alongX ? sw : 0.06 * scale, 0.09 * scale, alongX ? 0.06 * scale : sd, PAL.oakDark)
    B(bx, sh + bh * 0.54, bz, alongX ? sw * 0.72 : 0.05 * scale, bh * 0.62, alongX ? 0.05 * scale : sd * 0.72, seatCol)
    B(bx, sh + bh + 0.02 * scale, bz, alongX ? sw * 0.36 : 0.07 * scale, 0.06 * scale, alongX ? 0.07 * scale : sd * 0.36, PAL.gold)
  }

  // 三頭鎏金燭台（宴會桌 / 邊桌共用）
  function addCandelabra(wx, wy, wz, addLamp = true) {
    B(wx, wy + 0.03, wz, 0.2, 0.06, 0.2, PAL.gold)
    B(wx, wy + 0.16, wz, 0.055, 0.24, 0.055, PAL.brass)
    B(wx, wy + 0.25, wz, 0.36, 0.04, 0.05, PAL.brass)
    for (const ox of [-0.15, 0, 0.15]) {
      const h = ox === 0 ? 0.19 : 0.14
      const by = wy + 0.27
      B(wx + ox, by, wz, 0.09, 0.035, 0.09, PAL.gold)
      B(wx + ox, by + h * 0.5 + 0.015, wz, 0.048, h, 0.048, PAL.wax)
      B(wx + ox, by + h + 0.06, wz, 0.045, 0.095, 0.045, PAL.lampGlow)
    }
    if (addLamp) lamps.push([wx, wy + 0.56, wz, 2.35])
  }

  // 書架段（支援朝西/朝南，填入豐富皮革書脊、羊皮捲軸與金書擋）
  const bookCols = [0x8c2330, 0x2c4b70, 0x2e6143, 0x9c6b2f, 0x5c3766, 0x6b3a28, 0xd4c2a1, 0x415b5e]
  function addBookshelfSpan(x0, z0, length, height, orientation = 'west', tiers = 5) {
    // orientation === 'west'：靠東牆面向西（沿 Z 延伸）
    // orientation === 'south'：靠北牆面向南（沿 X 延伸）
    const isEastWall = orientation === 'west'
    const depth = 0.58
    const w = isEastWall ? depth : length
    const d = isEastWall ? length : depth
    // 背板與頂底板
    B(x0, height * 0.5, z0, w, height, d, PAL.walnutDark)
    B(x0 + (isEastWall ? -0.04 : 0), height + 0.06, z0 + (isEastWall ? 0 : 0.04), w + 0.12, 0.14, d + 0.12, PAL.oak)
    B(x0 + (isEastWall ? -0.06 : 0), height + 0.14, z0 + (isEastWall ? 0 : 0.06), w + 0.16, 0.05, d + 0.16, PAL.gold)
    B(x0, 0.09, z0, w + 0.08, 0.18, d + 0.08, PAL.walnut)

    const tierStep = (height - 0.3) / tiers
    for (let lv = 0; lv < tiers; lv++) {
      const sy = 0.18 + lv * tierStep
      // 層板
      B(x0 + (isEastWall ? -0.04 : 0), sy, z0 + (isEastWall ? 0 : 0.04), w + 0.06, 0.065, d + 0.04, PAL.oakWarm)
      // 書本列
      const count = Math.max(3, Math.floor((length - 0.24) / 0.145))
      const startOff = -((count - 1) * 0.145) * 0.5
      for (let k = 0; k < count; k++) {
        // 偶爾留出小空隙放金書擋或捲軸
        const mod = (lv * 7 + k * 3) % 13
        const off = startOff + k * 0.145
        const bx = x0 + (isEastWall ? -0.18 : off)
        const bz = z0 + (isEastWall ? off : 0.18)
        if (mod === 0) {
          // 橫置羊皮捲軸
          B(bx, sy + 0.08, bz, isEastWall ? 0.22 : 0.12, 0.08, isEastWall ? 0.12 : 0.22, PAL.parchment)
          B(bx, sy + 0.14, bz, isEastWall ? 0.2 : 0.1, 0.06, isEastWall ? 0.1 : 0.2, PAL.gold)
          continue
        }
        const bh = 0.24 + ((lv * 5 + k * 11) % 4) * 0.048
        const col = bookCols[(lv * 3 + k * 5) % bookCols.length]
        const tilt = !isEastWall && mod === 11 ? 0.14 : 0
        B(bx, sy + 0.03 + bh * 0.5, bz, isEastWall ? 0.26 : 0.115, bh, isEastWall ? 0.115 : 0.26, col, tilt)
        // 書脊燙金細條
        if ((lv + k) % 2 === 0) {
          B(
            bx + (isEastWall ? -0.135 : 0),
            sy + 0.03 + bh * 0.72,
            bz + (isEastWall ? 0 : 0.135),
            isEastWall ? 0.018 : 0.095,
            0.03,
            isEastWall ? 0.095 : 0.018,
            PAL.gold
          )
        }
      }
    }
    // 垂直雕花分格立柱
    const bays = Math.max(1, Math.round(length / 2))
    for (let i = 0; i <= bays; i++) {
      const off = -length * 0.5 + (i * length) / bays
      B(
        x0 + (isEastWall ? -depth * 0.45 : off),
        height * 0.5,
        z0 + (isEastWall ? off : depth * 0.45),
        0.11,
        height,
        0.11,
        PAL.oak
      )
    }
  }

  // ── 動態懸吊鍛鐵黃銅水晶大吊燈（高懸於中央，總覽模式或英雄靠近時柔滑淡出） ──
  const chandelierData = { group: null, mats: [], flames: [], opacity: 1 }
  function buildChandelier(cx, cy, cz, radius = 1.25, candleCount = 8) {
    const pivot = new T.Group()
    pivot.position.set(cx, 5.4, cz) // 懸掛支點在天花處，微幅自然擺動
    const drop = 5.4 - cy

    const unitBox = trackDisp(new T.BoxGeometry(1, 1, 1))
    const mkMat = (hex, basic = false) => {
      const m = trackDisp(
        basic
          ? new T.MeshBasicMaterial({ color: hex, transparent: false, opacity: 1 })
          : new T.MeshLambertMaterial({ color: hex, transparent: false, opacity: 1 })
      )
      chandelierData.mats.push(m)
      return m
    }
    const ironMat = mkMat(PAL.iron)
    const brassMat = mkMat(PAL.brass)
    const goldMat = mkMat(PAL.goldBright)
    const waxMat = mkMat(PAL.wax)
    const flameMat = mkMat(PAL.lampGlow, true)
    const coreMat = mkMat(PAL.fireCore, true)

    const addPart = (x, y, z, w, h, d, mat, rz = 0, ry = 0) => {
      const m = new T.Mesh(unitBox, mat)
      m.position.set(x, y, z)
      m.scale.set(w, h, d)
      m.rotation.set(0, ry, rz)
      pivot.add(m)
      return m
    }

    // 吊鏈與中央鍛鐵軸心
    addPart(0, -drop * 0.5, 0, 0.08, drop, 0.08, ironMat)
    addPart(0, -0.1, 0, 0.36, 0.16, 0.36, brassMat)
    addPart(0, -drop, 0, 0.24, 0.36, 0.24, brassMat)
    addPart(0, -drop - 0.24, 0, 0.14, 0.2, 0.14, goldMat)

    // 下層鍛鐵主環 + 黃銅內環 + 斜拉鏈
    const ringY = -drop + 0.04
    const segs = 16
    for (let i = 0; i < segs; i++) {
      const a = (i * Math.PI * 2) / segs
      const segLen = (Math.PI * 2 * radius) / segs + 0.05
      addPart(Math.cos(a) * radius, ringY, Math.sin(a) * radius, 0.08, 0.11, segLen, ironMat, 0, -a)
      addPart(Math.cos(a) * (radius - 0.05), ringY + 0.04, Math.sin(a) * (radius - 0.05), 0.04, 0.05, segLen * 0.9, goldMat, 0, -a)
    }
    // 四道輻條與上拉斜鏈
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2
      addPart(Math.cos(a) * radius * 0.5, ringY, Math.sin(a) * radius * 0.5, radius, 0.055, 0.055, ironMat, 0, -a)
    }
    // 環上暖燭與跳動燭火
    for (let i = 0; i < candleCount; i++) {
      const a = (i * Math.PI * 2) / candleCount
      const px = Math.cos(a) * radius
      const pz = Math.sin(a) * radius
      addPart(px, ringY + 0.08, pz, 0.16, 0.045, 0.16, brassMat)
      addPart(px, ringY + 0.21, pz, 0.065, 0.22, 0.065, waxMat)
      const fl = addPart(px, ringY + 0.37, pz, 0.06, 0.12, 0.06, i % 2 === 0 ? flameMat : coreMat)
      chandelierData.flames.push({ mesh: fl, baseY: ringY + 0.37, phase: i * 1.15 })
    }
    // 上層精巧內環（4支副燭）
    const r2 = radius * 0.52
    const y2 = ringY + 0.42
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI * 2) / 12
      const segLen = (Math.PI * 2 * r2) / 12 + 0.04
      addPart(Math.cos(a) * r2, y2, Math.sin(a) * r2, 0.055, 0.075, segLen, brassMat, 0, -a)
    }
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4
      const px = Math.cos(a) * r2
      const pz = Math.sin(a) * r2
      addPart(px, y2 + 0.06, pz, 0.13, 0.04, 0.13, goldMat)
      addPart(px, y2 + 0.16, pz, 0.055, 0.17, 0.055, waxMat)
      const fl = addPart(px, y2 + 0.29, pz, 0.05, 0.1, 0.05, coreMat)
      chandelierData.flames.push({ mesh: fl, baseY: y2 + 0.29, phase: i * 1.7 + 0.6 })
    }

    trackObj(pivot)
    chandelierData.group = pivot
    lamps.push([cx, cy + 0.18, cz, 4.4])
  }

  // ── 動態壁爐多層跳動火焰 + 飄升火星（tick 更新） ──
  const dynBoxGeo = trackDisp(new T.BoxGeometry(1, 1, 1))
  function addFireplaceFlames(fx, fy, fz) {
    const group = new T.Group()
    group.position.set(fx, fy, fz)
    const specs = [
      { ox: 0, oz: 0, w: 0.44, h: 0.68, col: 0xff5e14, spd: 5.4, ph: 0 },
      { ox: -0.26, oz: 0.05, w: 0.3, h: 0.52, col: 0xff841c, spd: 6.2, ph: 1.3 },
      { ox: 0.26, oz: 0.04, w: 0.32, h: 0.54, col: 0xff9424, spd: 5.9, ph: 2.6 },
      { ox: -0.1, oz: 0.08, w: 0.22, h: 0.44, col: 0xffbd3a, spd: 7.1, ph: 3.8 },
      { ox: 0.12, oz: 0.07, w: 0.2, h: 0.42, col: 0xffd24c, spd: 6.8, ph: 5.1 },
      { ox: 0, oz: 0.1, w: 0.16, h: 0.32, col: 0xfff08a, spd: 8.2, ph: 0.9 },
    ]
    const parts = specs.map((sp) => {
      const mat = trackDisp(new T.MeshBasicMaterial({ color: sp.col }))
      const m = new T.Mesh(dynBoxGeo, mat)
      m.position.set(sp.ox, sp.h * 0.5, sp.oz)
      m.scale.set(sp.w, sp.h, sp.w * 0.85)
      group.add(m)
      return { mesh: m, baseY: sp.h * 0.5, baseH: sp.h, baseW: sp.w, spd: sp.spd, ph: sp.ph }
    })
    trackObj(group)
    flames.push({ group, parts })

    // 細碎跳躍火星
    for (let i = 0; i < 6; i++) {
      const mat = trackDisp(new T.MeshBasicMaterial({
        color: i % 2 === 0 ? 0xffb840 : 0xff6d22,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      }))
      const m = new T.Mesh(dynBoxGeo, mat)
      m.scale.setScalar(0.055)
      trackObj(m)
      embers.push({
        mesh: m,
        mat,
        ox: fx + (i - 2.5) * 0.18,
        oy: fy + 0.32,
        oz: fz + 0.06,
        phase: i * 0.173,
        speed: 0.55 + (i % 3) * 0.16,
      })
    }
  }

  // ── 紅金長地毯（帶雙金邊框、晨光菱花、流蘇收尾） ──
  function addGrandCarpet(gxMin, gxMax, gyMin, gyMax, centerX) {
    for (let gx = gxMin; gx <= gxMax; gx++) {
      for (let gy = gyMin; gy <= gyMax; gy++) {
        const x = gx - 16
        const z = gy - 10
        const isEdgeX = gx === gxMin || gx === gxMax
        const isEdgeY = gy === gyMin || gy === gyMax
        B(x, 0.012, z, 1.0, 0.024, 1.0, (gx + gy) % 2 === 0 ? PAL.crimson : PAL.crimsonHi)
        // 雙道金邊
        if (gx === gxMin) {
          B(x - 0.43, 0.026, z, 0.065, 0.01, 1.0, PAL.gold)
          B(x - 0.31, 0.026, z, 0.032, 0.01, 1.0, PAL.goldBright)
        }
        if (gx === gxMax) {
          B(x + 0.43, 0.026, z, 0.065, 0.01, 1.0, PAL.gold)
          B(x + 0.31, 0.026, z, 0.032, 0.01, 1.0, PAL.goldBright)
        }
        if (gy === gyMin) {
          B(x, 0.026, z - 0.43, 1.0, 0.01, 0.065, PAL.gold)
          B(x, 0.026, z - 0.31, 1.0, 0.01, 0.032, PAL.goldBright)
          // 北端金色流蘇
          for (let f = -3; f <= 3; f++) {
            B(x + f * 0.135, 0.014, z - 0.56, 0.04, 0.01, 0.14, PAL.goldBright)
          }
        }
        if (gy === gyMax) {
          B(x, 0.026, z + 0.43, 1.0, 0.01, 0.065, PAL.gold)
          B(x, 0.026, z + 0.31, 1.0, 0.01, 0.032, PAL.goldBright)
          // 南端金色流蘇
          for (let f = -3; f <= 3; f++) {
            B(x + f * 0.135, 0.014, z + 0.56, 0.04, 0.01, 0.14, PAL.goldBright)
          }
        }
        // 中軸晨光菱形金紋（平鋪於 XZ 平面）
        if (x === centerX && !isEdgeY && gy % 2 === 0) {
          addFloorDiamond(x, 0.027, z, 0.68, 0.01, PAL.gold)
          addFloorDiamond(x, 0.031, z, 0.44, 0.008, PAL.crimsonDark)
          addFloorDiamond(x, 0.035, z, 0.22, 0.008, PAL.goldBright)
        } else if (!isEdgeX && !isEdgeY && Math.abs(x - centerX) === 1 && gy % 2 === 1) {
          addFloorDiamond(x, 0.027, z, 0.18, 0.008, PAL.gold)
        }
      }
    }
  }

  // ── 室內外框南側低沿（不遮擋 2.5D 視角，呈現厚實斷面收口） ──
  function addSouthCurb(gapMinX = null, gapMaxX = null) {
    for (let gx = 0; gx < W; gx++) {
      const x = gx - 16
      if (gapMinX !== null && x >= gapMinX && x <= gapMaxX) continue
      B(x, 0.11, 8.18, 1.0, 0.22, 0.38, PAL.walnutDark)
      B(x, 0.23, 8.18, 1.0, 0.045, 0.42, PAL.ivoryMid)
    }
    // 左右角柱收頭
    for (const sx of [-16, 12]) {
      B(sx, 0.65, 8.05, 0.72, 1.3, 0.72, PAL.ivory)
      B(sx, 1.34, 8.05, 0.82, 0.1, 0.82, PAL.marble)
      B(sx, 1.43, 8.05, 0.36, 0.14, 0.36, PAL.gold)
    }
  }

  // ============================================================================
  // FLOOR 1 — 晨光莊園一樓（迎賓大廳 + 宴會餐廳 + 起居書房）
  // ============================================================================
  if (level === 1) {
    // ── 1. 分區精緻地板（中央象牙石灰石拼花 + 東西兩翼胡桃橡木人字拼木地板） ──
    for (let gy = 0; gy < H; gy++) {
      const z = gy - 10
      for (let gx = 0; gx < W; gx++) {
        const x = gx - 16
        const inWestWood = x >= -15 && x <= -7 && z >= -9 && z <= 6
        const inEastWood = x >= 3 && x <= 11 && z >= -9 && z <= 6

        if (inWestWood || inEastWood) {
          // 暖胡桃/橡木拼花木地板（3 條精緻木板拼合）
          for (let p = -1; p <= 1; p++) {
            const plankCol = (gx + gy + p) % 3 === 0 ? PAL.oak : (gx + gy + p) % 3 === 1 ? PAL.oakWarm : PAL.oakDark
            B(x, -0.075, z + p * 0.332, 0.992, 0.15, 0.318, plankCol)
          }
          // 細微木釘接縫
          if ((gx + gy) % 2 === 0) {
            B(x + 0.44, 0.002, z, 0.025, 0.006, 0.94, PAL.walnutDark)
          }
        } else {
          // 中央迎賓大廳象牙石灰石大方磚 + 深石菱形嵌花
          const tileCol = (gx + gy) % 2 === 0 ? PAL.ivory : PAL.ivoryMid
          B(x, -0.08, z, 0.985, 0.16, 0.985, tileCol)
          B(x, -0.002, z, 0.996, 0.006, 0.022, PAL.ivoryShade)
          B(x, -0.002, z, 0.022, 0.006, 0.996, PAL.ivoryShade)
          // 中央區域 (x: -6..2) 深石菱形角嵌花（平鋪於 XZ）
          if (x >= -6 && x <= 2 && z >= -9 && z <= 7 && (gx + gy) % 2 === 0) {
            addFloorDiamond(x + 0.49, 0.004, z + 0.49, 0.22, 0.01, PAL.darkStone)
            B(x + 0.49, 0.007, z + 0.49, 0.08, 0.008, 0.08, PAL.gold)
          }
        }
      }
    }
    // 廳堂與兩翼地板之間的黃銅胡桃過渡門檻條
    for (const bx of [-6.5, 2.5]) {
      B(bx, 0.006, -1.5, 0.16, 0.016, 16.0, PAL.walnutDark)
      B(bx, 0.012, -1.5, 0.055, 0.012, 16.0, PAL.gold)
    }

    // 中央迎賓紅金長地毯（gx: 12..16, gy: 4..16 → x: -4..0, z: -6..6）
    addGrandCarpet(12, 16, 4, 16, -2)

    // ── 2. 北牆（z = -10, 高 5.4）與東西側牆（x = -16, x = 12, 高 3.8） ──
    const northH = 5.4
    const sideH = 3.8

    // 北牆主體石牆 + 下部石質裙座 + 暖橡木護牆板 + 頂部暗木雕花簷線
    B(-2, northH * 0.5, -10.15, W + 0.6, northH, 0.96, PAL.ivory)
    // 石塊砌縫肌理
    for (let gx = 0; gx < W; gx++) {
      const x = gx - 16
      if ((gx % 3) === 0) {
        B(x, 2.75, -9.66, 0.98, 2.8, 0.04, PAL.ivoryMid)
      }
    }
    // 下部石裙座 & 護牆板（避開壁爐正中 x: -3.5..-0.5）
    for (const [segX, segW] of [[-9.9, 12.6], [5.9, 12.6]]) {
      B(segX, 0.24, -9.62, segW, 0.48, 0.14, PAL.ivoryShade)
      B(segX, 0.5, -9.58, segW, 0.07, 0.2, PAL.marble)
      B(segX, 0.98, -9.62, segW, 0.9, 0.12, PAL.oak)
      B(segX, 1.46, -9.56, segW, 0.09, 0.22, PAL.walnutDark)
      B(segX, 1.52, -9.54, segW, 0.04, 0.22, PAL.gold)
    }
    // 護牆板凹凸框格
    for (let x = -15; x <= 11; x += 2) {
      if (x >= -4 && x <= 0) continue
      B(x, 0.98, -9.54, 1.48, 0.62, 0.05, PAL.walnutDark)
      B(x, 0.98, -9.51, 1.3, 0.48, 0.04, PAL.oakWarm)
    }
    // 北牆頂部深胡桃木簷口與金色齒飾
    B(-2, northH - 0.14, -9.55, W + 0.8, 0.32, 0.56, PAL.walnutDark)
    B(-2, northH - 0.34, -9.54, W + 0.6, 0.09, 0.42, PAL.gold)
    B(-2, northH + 0.06, -9.65, W + 0.9, 0.14, 0.72, PAL.oakDark)

    // 北牆科林斯凹槽壁柱
    for (const px of [-15.2, -13, -9, -5, 1, 5, 9, 11.2]) {
      addPilaster(px, -9.75, northH, 'north')
    }

    // 北牆四座高挑晨光彩繪拱窗（x = -11, -7, 3, 7, z = -9.45）
    // -7 與 3 位於雙樓梯平台上方，窗台抬至 y = 2.05 與夾層自然銜接；-11 與 7 窗台 y = 1.68
    addStainedGlassWindow(-11, 1.68, 3.05, 1.72, -9.45)
    addStainedGlassWindow(-7, 2.05, 2.75, 1.66, -9.45)
    addStainedGlassWindow(3, 2.05, 2.75, 1.66, -9.45)
    addStainedGlassWindow(7, 1.68, 3.05, 1.72, -9.45)

    // 北牆晨光織錦掛毯（避開彩窗與壁爐）
    addTapestry(-13.6, 4.35, 1.85, 1.05, -9.46)
    addTapestry(-9.0, 4.35, 1.85, 1.05, -9.46)
    addTapestry(-4.45, 4.35, 2.15, 0.92, -9.46)
    addTapestry(0.45, 4.35, 2.15, 0.92, -9.46)
    addTapestry(5.0, 4.5, 1.55, 1.0, -9.46)
    addTapestry(9.5, 4.5, 1.55, 1.0, -9.46)

    // 北牆黃銅壁燈
    for (const sx of [-13, -9, -4.6, 0.6, 5, 9]) {
      addWallSconce(sx, 2.38, -9.42, 0, 1, 2.45)
    }

    // 西牆 (x = -16) 與東牆 (x = 12)
    for (const side of [-1, 1]) {
      const wx = side < 0 ? -16.12 : 12.12
      const inX = side < 0 ? -15.65 : 11.65
      const axis = side < 0 ? 'west' : 'east'
      B(wx, sideH * 0.5, -1.0, 0.92, sideH, H + 0.4, PAL.ivory)
      // 護牆板與石裙座
      B(inX, 0.22, -1.0, 0.14, 0.44, H - 0.6, PAL.ivoryShade)
      B(inX, 0.9, -1.0, 0.12, 0.92, H - 0.6, PAL.oak)
      B(inX - side * 0.04, 1.38, -1.0, 0.18, 0.08, H - 0.5, PAL.walnutDark)
      B(inX - side * 0.05, 1.44, -1.0, 0.18, 0.035, H - 0.5, PAL.gold)
      // 頂部簷線
      B(inX - side * 0.08, sideH - 0.12, -1.0, 0.36, 0.26, H + 0.2, PAL.walnutDark)
      B(inX - side * 0.06, sideH - 0.28, -1.0, 0.24, 0.07, H + 0.1, PAL.gold)
      // 側牆壁柱與壁燈
      for (const pz of [-8.5, -4, 1, 6]) {
        addPilaster(inX + side * 0.16, pz, sideH, axis)
      }
      const sconceZs = side < 0 ? [-6, -1.5, 3.5] : [-8.2, 5.6]
      for (const sz of sconceZs) {
        addWallSconce(inX - side * 0.06, 2.35, sz, -side, 0, 2.3)
      }
    }

    // 西牆高雅鎏金框風景油畫（起居室暖意裝飾）
    for (const [pz, skyCol, hillCol] of [[-3.5, 0x7ea8c9, 0x4f7a4b], [1.5, 0xe8b57c, 0x7a5c47]]) {
      B(-15.56, 2.45, pz, 0.08, 1.25, 1.72, PAL.gold)
      B(-15.52, 2.45, pz, 0.06, 1.08, 1.54, PAL.walnutDark)
      B(-15.49, 2.66, pz, 0.04, 0.52, 1.38, skyCol)
      B(-15.49, 2.22, pz, 0.04, 0.42, 1.38, hillCol)
      B(-15.47, 2.74, pz - 0.28, 0.04, 0.18, 0.18, PAL.sunGlassHi)
    }

    // 南側低矮收邊（中央 x: -3..-1 留給莊園大門）
    addSouthCurb(-3.4, -0.6)

    // ── 3. 主視覺核心：大理石雕花宏偉壁爐（gx: 13..15, gy = 1 → x: -3..-1, z = -9，中心 x = -2） ──
    {
      const fx = -2.0
      const fz = -9.05
      // 階梯式板岩象牙爐台
      B(fx, 0.06, fz + 0.15, 3.15, 0.12, 1.15, PAL.hearthSlate)
      B(fx, 0.135, fz + 0.14, 2.98, 0.045, 1.04, PAL.marble)
      // 壁爐石體與深陷燃燒室
      B(fx, 0.94, fz - 0.16, 2.86, 1.62, 0.62, PAL.ivory)
      B(fx, 0.72, fz + 0.02, 1.56, 1.12, 0.46, 0x261f22)
      B(fx, 0.68, fz - 0.14, 1.38, 0.95, 0.12, 0x5c2418) // 燒紅磚背
      // 兩側大理石浮雕壁爐柱與拱券
      for (const s of [-1, 1]) {
        B(fx + s * 1.12, 0.96, fz + 0.22, 0.52, 1.58, 0.36, PAL.marble)
        B(fx + s * 1.12, 0.96, fz + 0.41, 0.26, 1.24, 0.08, PAL.ivoryMid)
        B(fx + s * 1.12, 1.58, fz + 0.36, 0.58, 0.24, 0.26, PAL.ivoryHi)
        B(fx + s * 1.12, 1.48, fz + 0.42, 0.46, 0.07, 0.14, PAL.gold)
      }
      // 爐口上方大理石橫楣與拱心金飾
      B(fx, 1.48, fz + 0.22, 2.84, 0.36, 0.38, PAL.marble)
      B(fx, 1.48, fz + 0.42, 0.42, 0.28, 0.09, PAL.gold)
      B(fx, 1.48, fz + 0.45, 0.22, 0.16, 0.06, PAL.crimson)

      // 鍛鐵柴架 + 堆疊橡木柴火 + 餘燼炭火
      for (const s of [-0.46, 0.46]) {
        B(fx + s, 0.25, fz + 0.22, 0.08, 0.22, 0.36, PAL.iron)
        B(fx + s, 0.4, fz + 0.36, 0.1, 0.1, 0.1, PAL.brass)
      }
      B(fx, 0.26, fz + 0.14, 1.05, 0.14, 0.18, PAL.walnutDark, 0.08)
      B(fx - 0.14, 0.33, fz + 0.2, 0.86, 0.14, 0.16, PAL.walnut, -0.14)
      B(fx + 0.16, 0.34, fz + 0.1, 0.78, 0.13, 0.16, PAL.walnutDark, 0.16)
      // 發光餘燼層
      for (let i = -3; i <= 3; i++) {
        B(fx + i * 0.16, 0.21, fz + 0.18 + (i % 2) * 0.06, 0.14, 0.08, 0.14, i % 2 === 0 ? PAL.ember : PAL.lampGlow)
      }
      // 動態跳動火苗與飛升火星
      addFireplaceFlames(fx, 0.34, fz + 0.18)
      lamps.push([fx, 0.92, fz + 0.62, 4.1])

      // 雕花橡木壁爐台（Mantelpiece）
      B(fx, 1.78, fz + 0.18, 3.24, 0.18, 0.68, PAL.oak)
      B(fx, 1.89, fz + 0.18, 3.36, 0.07, 0.74, PAL.walnutDark)
      B(fx, 1.72, fz + 0.48, 3.16, 0.05, 0.09, PAL.gold)
      // 壁爐台擺設：中央鎏金座鐘 + 雙燭台 + 小花瓶
      B(fx, 2.12, fz + 0.28, 0.46, 0.38, 0.22, PAL.gold)
      B(fx, 2.34, fz + 0.28, 0.34, 0.12, 0.2, PAL.brass)
      B(fx, 2.14, fz + 0.4, 0.24, 0.24, 0.03, PAL.cream)
      B(fx, 2.16, fz + 0.42, 0.03, 0.12, 0.02, PAL.iron)
      B(fx + 0.04, 2.14, fz + 0.42, 0.09, 0.025, 0.02, PAL.iron)
      for (const s of [-1.18, 1.18]) {
        B(fx + s, 2.02, fz + 0.28, 0.14, 0.18, 0.14, PAL.brass)
        B(fx + s, 2.19, fz + 0.28, 0.06, 0.18, 0.06, PAL.wax)
        B(fx + s, 2.32, fz + 0.28, 0.055, 0.1, 0.055, PAL.lampGlow)
      }
      for (const s of [-0.66, 0.66]) {
        B(fx + s, 2.06, fz + 0.26, 0.18, 0.26, 0.18, PAL.royalBlue)
        B(fx + s, 2.22, fz + 0.26, 0.12, 0.06, 0.12, PAL.gold)
      }

      // 漸收式宏偉煙囪罩直達屋頂（y = 1.92..5.4）+ 晨光子爵家族紋章盾徽
      B(fx, 3.64, fz - 0.06, 2.66, 3.44, 0.72, PAL.ivoryHi)
      B(fx, 3.64, fz + 0.28, 2.36, 3.16, 0.12, PAL.ivory)
      for (const s of [-1, 1]) {
        B(fx + s * 1.24, 3.64, fz + 0.3, 0.16, 3.4, 0.18, PAL.marble)
      }
      B(fx, 5.2, fz + 0.12, 2.86, 0.24, 0.88, PAL.walnutDark)
      B(fx, 5.04, fz + 0.34, 2.74, 0.07, 0.22, PAL.gold)
      // 家族盾徽外框與太陽紋章
      B(fx, 3.42, fz + 0.36, 1.48, 1.56, 0.1, PAL.walnut)
      B(fx, 3.42, fz + 0.41, 1.32, 1.4, 0.06, PAL.gold)
      B(fx, 3.42, fz + 0.44, 1.18, 1.26, 0.05, PAL.royalBlue)
      addDawnCrest(fx, 3.44, fz + 0.46, 0.48, 1)
    }

    // ── 4. 雙側對稱雕花橡木大樓梯（gx: 9..10 & 18..19, gy: 2..5 → x: -7..-6 & 2..3, z: -8..-5） ──
    function addGrandStaircase(cx) {
      const steps = 11
      const zStart = -4.65
      const zEnd = -8.35
      const totalH = 2.42
      const w = 1.92
      const dz = (zEnd - zStart) / steps
      const dh = totalH / steps

      for (let i = 0; i < steps; i++) {
        const sy = (i + 1) * dh
        const sz = zStart + (i + 0.5) * dz
        // 實心橡木台階基座與踏板
        B(cx, sy * 0.5, sz, w, sy, Math.abs(dz) + 0.03, PAL.walnut)
        B(cx, sy - 0.025, sz + 0.02, w + 0.04, 0.065, Math.abs(dz) + 0.06, PAL.oakWarm)
        // 紅金樓梯地毯條 + 黃銅壓條
        B(cx, sy + 0.015, sz + 0.02, 1.06, 0.02, Math.abs(dz) + 0.04, PAL.crimson)
        for (const s of [-0.48, 0.48]) {
          B(cx + s, sy + 0.02, sz + 0.02, 0.05, 0.014, Math.abs(dz) + 0.04, PAL.gold)
        }
        B(cx, sy - dh * 0.46, sz + Math.abs(dz) * 0.52, 1.08, 0.028, 0.035, PAL.brass)

        // 兩側車削木扶手欄杆柱
        if (i % 2 === 0 || i === steps - 1) {
          for (const s of [-1, 1]) {
            B(cx + s * (w * 0.5 - 0.06), sy + 0.44, sz, 0.07, 0.88, 0.07, PAL.oakLight)
          }
        }
      }
      // 兩側斜行雕花木扶手（階梯段平滑銜接）
      for (const s of [-1, 1]) {
        const rx = cx + s * (w * 0.5 - 0.06)
        for (let i = 0; i < steps; i++) {
          const sy = (i + 1) * dh + 0.88
          const sz = zStart + (i + 0.5) * dz
          B(rx, sy, sz, 0.11, 0.09, Math.abs(dz) + 0.1, PAL.walnutDark)
          B(rx, sy + 0.045, sz, 0.13, 0.035, Math.abs(dz) + 0.08, PAL.oakWarm)
        }
        // 階梯底部與頂部雕花望柱 + 黃銅圓球
        for (const [nz, ny] of [[zStart + 0.12, 0], [zEnd - 0.05, totalH]]) {
          B(rx, ny + 0.54, nz, 0.19, 1.08, 0.19, PAL.walnut)
          B(rx, ny + 1.08, nz, 0.23, 0.08, 0.23, PAL.oakWarm)
          B(rx, ny + 1.2, nz, 0.16, 0.16, 0.16, PAL.goldBright)
        }
      }
      // 上方夾層陽台過道與雕花欄杆
      B(cx, totalH - 0.12, -8.98, 2.75, 0.24, 1.24, PAL.walnutDark)
      B(cx, totalH + 0.02, -8.98, 2.75, 0.06, 1.24, PAL.oak)
      // 陽台支撐木托架
      for (const s of [-1.12, 1.12]) {
        B(cx + s, totalH - 0.42, -8.72, 0.18, 0.48, 0.46, PAL.walnut)
      }
      // 二樓牌匾
      addPlaque(cx, totalH + 0.72, -8.35, '二樓起居室', 0.58)
    }
    addGrandStaircase(-6.5)
    addGrandStaircase(2.5)

    // ── 5. 東翼：宴會餐廳 + 藏書牆（x: 3..11） ──
    // 長形實木宴會桌（gx: 21..25, gy: 10..11 → x: 5..9, z: 0..1，中心 x = 7, z = 0.5）
    {
      const tx = 7.0
      const tz = 0.5
      const tw = 4.65
      const td = 1.32
      // 雕花桌腳與橫棖
      for (const sx of [-1.85, -0.62, 0.62, 1.85]) {
        for (const sz of [-0.46, 0.46]) {
          B(tx + sx, 0.36, tz + sz, 0.13, 0.72, 0.13, PAL.walnutDark)
          B(tx + sx, 0.12, tz + sz, 0.18, 0.1, 0.18, PAL.oak)
        }
      }
      B(tx, 0.24, tz, tw - 0.85, 0.08, 0.12, PAL.walnut)
      // 桌圍裙板 + 燙金線條
      B(tx, 0.68, tz, tw - 0.22, 0.14, td - 0.18, PAL.walnut)
      // 厚實斜邊實木桌面
      B(tx, 0.79, tz, tw, 0.11, td, PAL.oak)
      B(tx, 0.85, tz, tw - 0.12, 0.025, td - 0.1, PAL.oakWarm)
      // 酒紅絲絨桌旗 + 金邊
      B(tx, 0.868, tz, tw - 0.24, 0.018, 0.44, PAL.burgundy)
      for (const sz of [-0.21, 0.21]) {
        B(tx, 0.874, tz + sz, tw - 0.24, 0.012, 0.032, PAL.gold)
      }
      // 兩座發光三頭鎏金燭台 + 中央鮮花果盤
      addCandelabra(tx - 1.18, 0.88, tz, true)
      addCandelabra(tx + 1.18, 0.88, tz, true)
      B(tx, 0.93, tz, 0.42, 0.1, 0.36, PAL.cream)
      B(tx, 1.0, tz, 0.32, 0.12, 0.26, 0x4c8244)
      for (const [ox, oz, col] of [[-0.08, 0.04, 0xd94848], [0.09, -0.04, 0xffc84a], [0, 0.08, 0xf28b42]]) {
        B(tx + ox, 1.07, tz + oz, 0.09, 0.09, 0.09, col)
      }
      // 兩瓶深綠葡萄酒醒酒器
      for (const ox of [-0.54, 0.54]) {
        B(tx + ox, 0.99, tz + 0.06, 0.11, 0.24, 0.11, PAL.emerald)
        B(tx + ox, 1.13, tz + 0.06, 0.055, 0.09, 0.055, PAL.emeraldHi)
      }
      // 8 套餐具（象牙瓷盤 + 鎏金高腳酒杯）與內收高背橡木餐椅（嚴格貼合 gy: 10..11）
      for (const ox of [-1.65, -0.55, 0.55, 1.65]) {
        for (const side of [-1, 1]) {
          const pz = tz + side * 0.42
          B(tx + ox, 0.875, pz, 0.26, 0.025, 0.26, PAL.cream)
          B(tx + ox, 0.885, pz, 0.18, 0.015, 0.18, PAL.marble)
          B(tx + ox + 0.18, 0.94, pz - side * 0.04, 0.07, 0.14, 0.07, PAL.brass)
          addChair(tx + ox, tz + side * 0.78, side < 0 ? 'S' : 'N', PAL.crimson, 0.96)
        }
      }
    }

    // 東牆頂天立地實木書牆（gx = 27, gy: 3..14 → x = 11, z: -7..4）
    addBookshelfSpan(11.16, -1.5, 11.8, 3.28, 'west', 6)
    // 倚靠書架的實木滑軌圖書梯
    {
      const lx = 10.68
      const lz = -2.4
      for (const oz of [-0.24, 0.24]) {
        B(lx, 1.48, lz + oz, 0.06, 2.95, 0.06, PAL.oakLight, -0.14)
      }
      for (let r = 0; r < 8; r++) {
        const ry = 0.28 + r * 0.34
        B(lx - 0.17 + r * 0.048, ry, lz, 0.07, 0.045, 0.52, PAL.oakWarm)
      }
      // 上方黃銅滑軌
      B(10.82, 2.95, -1.5, 0.05, 0.05, 11.2, PAL.brass)
    }

    // 東北角書架（gx: 21..26, gy = 1 → x: 5..10, z = -9）
    // x = 7 正好在彩窗正下方，設計成矮窗台書櫃；兩側 x = 5 與 x = 9..10 為高書櫃，完美不擋採光！
    addBookshelfSpan(5.0, -9.16, 1.35, 2.75, 'south', 5)
    addBookshelfSpan(7.0, -9.16, 2.45, 1.44, 'south', 3)
    addBookshelfSpan(9.45, -9.16, 2.15, 2.75, 'south', 5)

    // 橡木餐邊櫃 / 藏酒櫃（gx: 22..24, gy = 16 → x: 6..8, z = 6）
    {
      const sx = 7.0
      const sz = 6.0
      B(sx, 0.5, sz, 2.72, 1.0, 0.68, PAL.walnut)
      B(sx, 1.03, sz, 2.86, 0.09, 0.76, PAL.marble)
      B(sx, 0.09, sz, 2.8, 0.18, 0.72, PAL.walnutDark)
      // 三扇雕花櫃門與黃銅拉環
      for (const ox of [-0.84, 0, 0.84]) {
        B(sx + ox, 0.54, sz - 0.35, 0.72, 0.68, 0.05, PAL.oak)
        B(sx + ox, 0.54, sz - 0.38, 0.56, 0.52, 0.03, PAL.oakWarm)
        B(sx + ox, 0.56, sz - 0.4, 0.08, 0.08, 0.04, PAL.brass)
      }
      // 櫃面葡萄酒瓶、黃銅托盤與高腳杯
      B(sx - 0.68, 1.1, sz, 0.68, 0.04, 0.44, PAL.brass)
      for (const [ox, oz, h, col] of [
        [-0.84, -0.06, 0.3, PAL.emerald],
        [-0.66, 0.06, 0.28, 0x5c2028],
        [-0.48, -0.04, 0.26, PAL.emeraldHi],
        [0.52, 0.02, 0.32, PAL.emerald],
        [0.72, -0.05, 0.27, 0x8c4f1e],
      ]) {
        B(sx + ox, 1.08 + h * 0.5, sz + oz, 0.1, h, 0.1, col)
        B(sx + ox, 1.08 + h + 0.04, sz + oz, 0.05, 0.08, 0.05, PAL.gold)
      }
      for (const ox of [0.06, 0.22]) {
        B(sx + ox, 1.16, sz, 0.075, 0.16, 0.075, PAL.cream)
      }
    }

    // ── 6. 西翼：溫馨會客起居區 + 貴族書房（x: -15..-7） ──
    // 會客區象牙紅邊織錦地毯（可自由行走）
    {
      const rx = -10.0
      const rz = 1.0
      B(rx, 0.011, rz, 4.3, 0.022, 2.7, PAL.crimson)
      B(rx, 0.017, rz, 3.88, 0.014, 2.28, PAL.gold)
      B(rx, 0.021, rz, 3.66, 0.012, 2.06, PAL.creamShade)
      addFloorDiamond(rx, 0.025, rz, 1.38, 0.01, PAL.crimsonHi)
      addFloorDiamond(rx, 0.029, rz, 0.76, 0.01, PAL.goldBright)
    }

    // 溫馨會客茶几與對坐絲絨扶手椅（嚴格對齊 gx: 5..7, gy = 11 → x: -11..-9, z = 1）
    {
      const cx = -10.0
      const cz = 1.0
      // 橡木低茶几
      B(cx, 0.42, cz, 1.16, 0.08, 0.72, PAL.oak)
      B(cx, 0.465, cz, 1.06, 0.02, 0.62, PAL.oakWarm)
      for (const sx of [-0.48, 0.48]) {
        for (const sz of [-0.26, 0.26]) {
          B(cx + sx, 0.2, cz + sz, 0.08, 0.4, 0.08, PAL.walnutDark)
        }
      }
      // 茶几上的黃銅茶盤、白瓷茶壺與對杯
      B(cx, 0.49, cz, 0.58, 0.03, 0.4, PAL.brass)
      B(cx - 0.1, 0.58, cz, 0.18, 0.16, 0.16, PAL.cream)
      B(cx - 0.1, 0.67, cz, 0.09, 0.05, 0.09, PAL.gold)
      B(cx + 0.12, 0.54, cz - 0.08, 0.08, 0.08, 0.08, PAL.cream)
      B(cx + 0.14, 0.54, cz + 0.09, 0.08, 0.08, 0.08, PAL.cream)

      // 左右兩張深紅絲絨胡桃木寬大扶手椅（相向而坐，位於 x = -11.08 與 x = -8.92）
      for (const side of [-1, 1]) {
        const ax = cx + side * 1.08
        // 椅座與四腳
        for (const sx of [-0.26, 0.26]) {
          for (const sz of [-0.28, 0.28]) {
            B(ax + sx, 0.16, cz + sz, 0.08, 0.32, 0.08, PAL.walnutDark)
          }
        }
        B(ax, 0.34, cz, 0.66, 0.14, 0.74, PAL.walnut)
        B(ax, 0.46, cz, 0.58, 0.14, 0.62, PAL.crimsonHi)
        // 厚實高靠背（靠外側）
        B(ax + side * 0.26, 0.78, cz, 0.18, 0.76, 0.74, PAL.walnut)
        B(ax + side * 0.18, 0.78, cz, 0.12, 0.62, 0.58, PAL.crimson)
        // 兩側雕花扶手
        for (const sz of [-0.33, 0.33]) {
          B(ax, 0.62, cz + sz, 0.64, 0.14, 0.12, PAL.oak)
          B(ax, 0.52, cz + sz, 0.56, 0.22, 0.09, PAL.crimsonDark)
        }
        // 象牙金繡抱枕
        B(ax + side * 0.09, 0.62, cz, 0.14, 0.22, 0.28, PAL.cream, -side * 0.22)
      }
    }

    // 貴族書桌（gx: 3..4, gy = 4 → x: -13..-12, z = -6，中心 x = -12.5）
    {
      const dx = -12.5
      const dz = -6.0
      // 左右抽屜櫃座 + 黃銅把手
      for (const s of [-0.66, 0.66]) {
        B(dx + s, 0.37, dz, 0.46, 0.74, 0.68, PAL.walnut)
        for (const dy of [0.22, 0.5]) {
          B(dx + s, dy, dz + 0.35, 0.36, 0.2, 0.04, PAL.oak)
          B(dx + s, dy, dz + 0.38, 0.09, 0.04, 0.03, PAL.brass)
        }
      }
      // 實木書桌面 + 墨綠皮革書寫墊
      B(dx, 0.78, dz, 1.88, 0.09, 0.78, PAL.oak)
      B(dx, 0.835, dz + 0.02, 1.05, 0.02, 0.52, PAL.emerald)
      // 展開羊皮紙、墨水瓶、羽毛筆、帳冊
      B(dx - 0.08, 0.85, dz + 0.04, 0.46, 0.015, 0.32, PAL.parchment)
      B(dx + 0.24, 0.89, dz - 0.06, 0.08, 0.09, 0.08, PAL.iron)
      B(dx + 0.28, 1.0, dz - 0.06, 0.03, 0.22, 0.05, PAL.cream, -0.35)
      B(dx + 0.66, 0.89, dz + 0.08, 0.28, 0.1, 0.34, PAL.crimsonDark)
      B(dx + 0.64, 0.96, dz + 0.06, 0.24, 0.07, 0.28, PAL.royalBlue)
      // 黃銅翠綠燈罩銀行家檯燈（加入 lamps）
      B(dx - 0.66, 0.86, dz - 0.12, 0.18, 0.05, 0.18, PAL.brass)
      B(dx - 0.66, 1.02, dz - 0.12, 0.05, 0.3, 0.05, PAL.brass)
      B(dx - 0.66, 1.18, dz - 0.08, 0.28, 0.14, 0.18, PAL.emeraldHi)
      B(dx - 0.66, 1.12, dz - 0.06, 0.18, 0.07, 0.11, PAL.lampGlow)
      lamps.push([dx - 0.66, 1.24, dz - 0.04, 2.2])
      // 內收木質書房椅（不超出 gy = 4 碰撞範圍）
      addChair(dx, dz + 0.26, 'N', PAL.emerald, 0.88)
    }

    // 鐵箍橡木儲物箱（gx = 2, gy = 14 → x = -14, z = 4）
    {
      const cx = -14.0
      const cz = 4.0
      B(cx, 0.26, cz, 0.86, 0.52, 0.62, PAL.oak)
      B(cx, 0.56, cz, 0.88, 0.16, 0.58, PAL.oakWarm)
      B(cx, 0.66, cz, 0.84, 0.07, 0.44, PAL.oak)
      // 鍛鐵加固箍條與黃銅鎖扣
      for (const ox of [-0.34, 0, 0.34]) {
        B(cx + ox, 0.36, cz, 0.07, 0.68, 0.66, PAL.iron)
      }
      B(cx, 0.48, cz + 0.33, 0.14, 0.16, 0.06, PAL.goldBright)
    }

    // 四角室內釉陶柑橘 / 翠蕨盆栽：(gx=2,gy=2), (gx=26,gy=2), (gx=11,gy=16), (gx=17,gy=16)
    addPottedPlant(-14, -8, 0)
    addPottedPlant(10, -8, 1)
    addPottedPlant(-5, 6, 0)
    addPottedPlant(1, 6, 1)

    // ── 7. 南入口門檻與迎賓燈柱（gx: 13..15, gy = 17 → x: -3..-1, z = 7） ──
    {
      const ex = -2.0
      const ez = 7.0
      // 實木雙開門框地檻與黃銅踢腳條
      B(ex, 0.04, ez + 0.72, 3.16, 0.08, 0.48, PAL.walnutDark)
      B(ex, 0.085, ez + 0.72, 3.04, 0.025, 0.14, PAL.brass)
      // 沐浴晨光的編織迎賓門墊
      B(ex, 0.018, ez + 0.12, 2.24, 0.03, 0.78, PAL.oakWarm)
      B(ex, 0.032, ez + 0.12, 2.02, 0.012, 0.58, PAL.gold)
      B(ex, 0.036, ez + 0.12, 1.84, 0.01, 0.42, PAL.crimson)
      // 入口兩側迎賓石座提燈架
      for (const s of [-1.72, 1.72]) {
        const lx = ex + s
        const lz = ez + 0.76
        B(lx, 0.32, lz, 0.44, 0.64, 0.44, PAL.ivory)
        B(lx, 0.68, lz, 0.52, 0.09, 0.52, PAL.marble)
        B(lx, 1.02, lz, 0.1, 0.64, 0.1, PAL.iron)
        B(lx, 1.38, lz, 0.24, 0.3, 0.24, PAL.lampGlow)
        B(lx, 1.56, lz, 0.32, 0.08, 0.32, PAL.iron)
        B(lx, 1.63, lz, 0.12, 0.08, 0.12, PAL.brass)
        lamps.push([lx, 1.4, lz, 2.75])
      }
      addPlaque(ex, 1.08, ez + 0.92, '返回莊園庭院', 0.56)
    }

    // ── 8. 中央高懸鍛鐵黃銅水晶吊燈 ──
    buildChandelier(-2.0, 4.3, -2.0, 1.28, 8)
  } else {
    // ============================================================================
    // FLOOR 2 — 晨光莊園二樓（挑空回廊 + 子爵主臥 + 貴賓客房）
    // ============================================================================

    // ── 1. 全區暖蜂蜜橡木拼花木地板（鏤空兩處樓梯井口） ──
    for (let gy = 0; gy < H; gy++) {
      const z = gy - 10
      for (let gx = 0; gx < W; gx++) {
        const x = gx - 16
        const inStairHole =
          ((gx === 9 || gx === 10) || (gx === 18 || gx === 19)) &&
          (gy >= 2 && gy <= 4)
        if (inStairHole) {
          // 樓梯井深處陰影底板
          B(x, -0.95, z, 1.0, 0.12, 1.0, 0x261a16)
          continue
        }
        for (let p = -1; p <= 1; p++) {
          const c = (gx + gy + p) % 3 === 0 ? PAL.honeyA : (gx + gy + p) % 3 === 1 ? PAL.honeyB : PAL.honeyC
          B(x, -0.075, z + p * 0.332, 0.992, 0.15, 0.318, c)
        }
        if ((gx + gy) % 2 === 0) {
          B(x + 0.44, 0.002, z, 0.024, 0.006, 0.94, PAL.walnut)
        }
      }
    }

    // 中央回廊紅金長地毯（gx: 12..16, gy: 3..15 → x: -4..0, z: -7..5）
    addGrandCarpet(12, 16, 3, 15, -2)

    // ── 2. 二樓北牆、東西外牆與四座晨光拱窗 ──
    const northH = 4.85
    const sideH = 3.65

    B(-2, northH * 0.5, -10.15, W + 0.6, northH, 0.96, PAL.ivoryHi)
    // 橡木半木結構護牆板 + 頂簷
    B(-2, 0.22, -9.62, W, 0.44, 0.14, PAL.walnut)
    B(-2, 0.88, -9.62, W, 0.92, 0.12, PAL.oak)
    B(-2, 1.38, -9.56, W, 0.09, 0.2, PAL.walnutDark)
    B(-2, 1.44, -9.54, W, 0.04, 0.2, PAL.gold)
    B(-2, northH - 0.14, -9.55, W + 0.8, 0.28, 0.52, PAL.walnutDark)
    B(-2, northH - 0.32, -9.54, W + 0.6, 0.08, 0.38, PAL.gold)

    // 北牆木構立柱
    for (const px of [-15.2, -9.6, -8.0, -2.0, 4.0, 5.6, 11.2]) {
      B(px, northH * 0.5, -9.58, 0.26, northH - 0.2, 0.22, PAL.walnut)
      B(px, 1.44, -9.52, 0.32, 0.08, 0.28, PAL.gold)
    }

    // 北牆四座沐浴晨光的拱形彩窗（x = -12, -4, 0, 8, z = -9.45）
    addStainedGlassWindow(-12, 1.62, 2.75, 1.72, -9.45)
    addStainedGlassWindow(-4, 1.62, 2.75, 1.62, -9.45)
    addStainedGlassWindow(0, 1.62, 2.75, 1.62, -9.45)
    addStainedGlassWindow(8, 1.62, 2.75, 1.72, -9.45)

    // 中央回廊北牆（x = -2）晨光家族肖像織錦與雅致玄關邊桌（緊貼北牆 z <= -9.15，不佔可行走格）
    addTapestry(-2.0, 4.28, 1.85, 1.24, -9.46)
    B(-2.0, 0.44, -9.28, 1.48, 0.88, 0.44, PAL.walnut)
    B(-2.0, 0.9, -9.28, 1.58, 0.07, 0.5, PAL.marble)
    addCandelabra(-2.0, 0.94, -9.24, true)
    // 二樓北牆黃銅壁燈
    for (const sx of [-14.2, -9.6, -5.8, 1.8, 5.6, 10.4]) {
      addWallSconce(sx, 2.32, -9.42, 0, 1, 2.35)
    }

    // 東西側外牆
    for (const side of [-1, 1]) {
      const wx = side < 0 ? -16.12 : 12.12
      const inX = side < 0 ? -15.65 : 11.65
      B(wx, sideH * 0.5, -1.0, 0.92, sideH, H + 0.4, PAL.ivoryHi)
      B(inX, 0.2, -1.0, 0.14, 0.4, H - 0.6, PAL.walnut)
      B(inX, 0.84, -1.0, 0.12, 0.88, H - 0.6, PAL.oak)
      B(inX - side * 0.04, 1.32, -1.0, 0.18, 0.08, H - 0.5, PAL.walnutDark)
      B(inX - side * 0.08, sideH - 0.12, -1.0, 0.32, 0.24, H + 0.2, PAL.walnutDark)
      for (const pz of [-8, -3, 2, 6.5]) {
        B(inX - side * 0.02, sideH * 0.5, pz, 0.22, sideH - 0.2, 0.22, PAL.walnut)
      }
      for (const sz of [-5.5, 4.5]) {
        addWallSconce(inX - side * 0.06, 2.28, sz, -side, 0, 2.25)
      }
    }

    // 南側低收邊
    addSouthCurb()

    // ── 3. 室內木構隔斷牆（gx = 8 → x = -8；gx = 20 → x = 4），gy = 8..11（z = -2..1）開闊拱門 ──
    function addPartitionWall(px, roomLabelText, labelDir) {
      // 北段隔牆（z = -9.5..-2.48，長 7.02，高 3.25）
      B(px, 1.62, -6.0, 0.46, 3.25, 7.04, PAL.ivoryHi)
      B(px, 0.62, -6.0, 0.54, 1.24, 7.04, PAL.oak)
      B(px, 1.28, -6.0, 0.58, 0.09, 7.08, PAL.walnutDark)
      B(px, 3.28, -6.0, 0.62, 0.18, 7.12, PAL.walnutDark)
      B(px, 3.16, -6.0, 0.56, 0.06, 7.06, PAL.gold)
      for (const pz of [-8.8, -6.0, -3.2]) {
        B(px, 1.62, pz, 0.56, 3.25, 0.22, PAL.walnut)
      }

      // 南段隔牆（z = 1.48..7.8，長 6.32，高度優雅微降至 2.55 以免遮擋主臥與客房視線）
      B(px, 1.26, 4.64, 0.46, 2.52, 6.32, PAL.ivoryHi)
      B(px, 0.62, 4.64, 0.54, 1.24, 6.32, PAL.oak)
      B(px, 1.28, 4.64, 0.58, 0.09, 6.36, PAL.walnutDark)
      B(px, 2.56, 4.64, 0.62, 0.16, 6.4, PAL.walnutDark)
      B(px, 2.45, 4.64, 0.56, 0.055, 6.34, PAL.gold)
      for (const pz of [2.2, 4.8, 7.4]) {
        B(px, 1.26, pz, 0.56, 2.52, 0.22, PAL.walnut)
      }

      // 開闊雕花拱形門洞（z = -2..1，淨寬 3.84）
      for (const pz of [-2.44, 1.44]) {
        B(px, 1.56, pz, 0.62, 3.12, 0.28, PAL.walnutDark)
        B(px, 0.24, pz, 0.72, 0.48, 0.36, PAL.ivoryShade)
        B(px, 2.66, pz, 0.7, 0.14, 0.34, PAL.gold)
      }
      // 門洞上方雕花拱楣與拱心石
      B(px, 3.04, -0.5, 0.58, 0.32, 4.16, PAL.walnutDark)
      B(px, 2.86, -0.5, 0.52, 0.08, 3.92, PAL.gold)
      for (const s of [-1, 1]) {
        B(px, 2.68, -0.5 + s * 1.62, 0.5, 0.44, 0.52, PAL.oak)
      }
      B(px, 2.98, -0.5, 0.64, 0.36, 0.34, PAL.goldBright)
      // 門旁黃銅壁燈（朝回廊內側）
      addWallSconce(px + labelDir * 0.28, 2.08, -2.95, labelDir, 0, 2.15)
      addWallSconce(px + labelDir * 0.28, 2.08, 1.95, labelDir, 0, 2.15)
      // 門牌
      addPlaque(px + labelDir * 0.42, 3.42, -0.5, roomLabelText, 0.56)
    }
    addPartitionWall(-8.0, '子爵主臥', 1)
    addPartitionWall(4.0, '貴賓客房', -1)

    // ── 4. 雙側通往一樓的樓梯井與雕花木欄杆（gx: 9..10 & 18..19, gy: 2..5 → x: -7..-6 & 2..3, z: -8..-5） ──
    function addStairwellDown(cx) {
      // 井口內可見向下延伸的 6 級橡木紅毯台階
      for (let i = 0; i < 6; i++) {
        const sy = -0.14 - i * 0.16
        const sz = -5.65 - i * 0.46
        B(cx, sy, sz, 1.88, 0.14, 0.46, PAL.oakWarm)
        B(cx, sy + 0.075, sz, 1.04, 0.02, 0.46, PAL.crimson)
        for (const s of [-0.48, 0.48]) {
          B(cx + s, sy + 0.082, sz, 0.045, 0.014, 0.46, PAL.gold)
        }
      }
      // 樓梯井口外圍木框收邊
      const xL = cx - 0.96
      const xR = cx + 0.96
      const zN = -8.46
      const zS = -5.42
      B(xL, 0.06, -6.94, 0.14, 0.12, 3.16, PAL.walnutDark)
      B(xR, 0.06, -6.94, 0.14, 0.12, 3.16, PAL.walnutDark)
      B(cx, 0.06, zN, 2.04, 0.12, 0.14, PAL.walnutDark)

      // 三面雕花回廊護欄（南側敞開供通行下樓）
      for (const rx of [xL, xR]) {
        B(rx, 0.9, -6.94, 0.12, 0.09, 3.16, PAL.walnutDark)
        B(rx, 0.96, -6.94, 0.15, 0.04, 3.18, PAL.oakWarm)
        for (let k = 0; k <= 6; k++) {
          B(rx, 0.48, zN + k * 0.5, 0.07, 0.84, 0.07, PAL.oakLight)
        }
      }
      B(cx, 0.9, zN, 2.04, 0.09, 0.12, PAL.walnutDark)
      B(cx, 0.96, zN, 2.06, 0.04, 0.15, PAL.oakWarm)
      for (let k = -2; k <= 2; k++) {
        B(cx + k * 0.4, 0.48, zN, 0.07, 0.84, 0.07, PAL.oakLight)
      }
      // 四角望柱與黃銅圓球
      for (const rx of [xL, xR]) {
        for (const rz of [zN, zS]) {
          B(rx, 0.56, rz, 0.18, 1.04, 0.18, PAL.walnut)
          B(rx, 1.12, rz, 0.15, 0.15, 0.15, PAL.goldBright)
        }
      }
      addPlaque(cx, 1.88, zN + 0.16, '一樓大廳', 0.54)
    }
    addStairwellDown(-6.5)
    addStairwellDown(2.5)

    // ── 5. 西翼：子爵主臥套房（gx: 1..7 → x: -15..-9） ──
    // 豪華奶油金邊臥室大地毯（gx: 3..5, gy: 6..8 → x: -13..-11, z: -4..-2）
    {
      const rx = -12.0
      const rz = -3.0
      B(rx, 0.011, rz, 3.1, 0.022, 2.9, PAL.gold)
      B(rx, 0.017, rz, 2.84, 0.014, 2.64, PAL.crimson)
      B(rx, 0.021, rz, 2.58, 0.012, 2.38, PAL.cream)
      addFloorDiamond(rx, 0.026, rz, 1.32, 0.01, PAL.goldBright)
      addFloorDiamond(rx, 0.03, rz, 0.78, 0.008, PAL.crimsonHi)
    }

    // 雕花四柱華蓋大床（gx: 3..5, gy: 4..5 → x: -13..-11, z: -6..-5，中心 x = -12, z = -5.5）
    {
      const bx = -12.0
      const bz = -5.5
      const bw = 2.74
      const bd = 1.88
      // 深胡桃木床架底座與床尾板
      B(bx, 0.24, bz, bw, 0.44, bd, PAL.walnut)
      B(bx, 0.34, bz + bd * 0.5 - 0.06, bw + 0.06, 0.56, 0.12, PAL.walnutDark)
      B(bx, 0.64, bz + bd * 0.5 - 0.06, bw + 0.1, 0.06, 0.15, PAL.gold)
      // 雕花高床頭板 + 晨光金徽
      B(bx, 0.92, bz - bd * 0.5 + 0.08, bw + 0.04, 1.48, 0.14, PAL.walnutDark)
      B(bx, 0.96, bz - bd * 0.5 + 0.15, bw - 0.28, 1.04, 0.06, PAL.crimsonDark)
      B(bx, 1.68, bz - bd * 0.5 + 0.08, bw + 0.12, 0.1, 0.18, PAL.gold)
      addDawnCrest(bx, 1.18, bz - bd * 0.5 + 0.16, 0.28, 1)

      // 鬆軟象牙白床墊 + 紅金織錦華蓋被褥 + 層疊軟枕
      B(bx, 0.52, bz + 0.02, bw - 0.16, 0.22, bd - 0.2, PAL.cream)
      B(bx, 0.64, bz + 0.24, bw - 0.12, 0.14, bd * 0.68, PAL.crimson)
      B(bx, 0.72, bz + 0.56, bw - 0.1, 0.04, 0.26, PAL.gold)
      B(bx, 0.72, bz - 0.24, bw - 0.14, 0.06, 0.22, PAL.marble) // 反折象牙床單邊
      // 三顆豐盈枕頭
      for (const ox of [-0.72, 0, 0.72]) {
        B(bx + ox, 0.7, bz - 0.58, 0.64, 0.17, 0.36, ox === 0 ? PAL.goldBright : PAL.cream)
      }

      // 四根高聳車削深橡木柱 + 華蓋絲絨帳幔（中空框頂，保留高雅層次且不遮視線）
      const postH = 2.66
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const px = bx + sx * (bw * 0.5 - 0.05)
          const pz = bz + sz * (bd * 0.5 - 0.05)
          B(px, postH * 0.5, pz, 0.13, postH, 0.13, PAL.walnutDark)
          B(px, postH + 0.12, pz, 0.16, 0.18, 0.16, PAL.goldBright)
          // 垂墜絲絨帷幔收束
          B(px - sx * 0.08, 1.66, pz - sz * 0.08, 0.16, 1.64, 0.16, PAL.crimsonDark)
          B(px - sx * 0.08, 1.18, pz - sz * 0.08, 0.2, 0.07, 0.2, PAL.gold)
        }
      }
      // 頂部華蓋橫框與紅金絲絨流蘇帷邊
      for (const sz of [-1, 1]) {
        B(bx, postH - 0.06, bz + sz * (bd * 0.5 - 0.05), bw + 0.12, 0.14, 0.16, PAL.walnutDark)
        B(bx, postH - 0.2, bz + sz * (bd * 0.5 - 0.05), bw + 0.06, 0.22, 0.12, PAL.crimson)
        B(bx, postH - 0.32, bz + sz * (bd * 0.5 - 0.05), bw + 0.06, 0.05, 0.13, PAL.goldBright)
      }
      for (const sx of [-1, 1]) {
        B(bx + sx * (bw * 0.5 - 0.05), postH - 0.06, bz, 0.16, 0.14, bd + 0.06, PAL.walnutDark)
        B(bx + sx * (bw * 0.5 - 0.05), postH - 0.2, bz, 0.12, 0.22, bd, PAL.crimson)
        B(bx + sx * (bw * 0.5 - 0.05), postH - 0.32, bz, 0.13, 0.05, bd, PAL.goldBright)
      }
    }

    // 雙側成對床頭櫃與溫馨床頭檯燈：(-14, -6) 與 (-10, -6)
    for (const nx of [-14.0, -10.0]) {
      const nz = -6.0
      B(nx, 0.34, nz, 0.66, 0.68, 0.6, PAL.walnut)
      B(nx, 0.71, nz, 0.74, 0.07, 0.68, PAL.oakWarm)
      for (const dy of [0.22, 0.48]) {
        B(nx, dy, nz + 0.31, 0.52, 0.2, 0.04, PAL.oak)
        B(nx, dy, nz + 0.34, 0.08, 0.04, 0.03, PAL.brass)
      }
      // 黃銅座暖光床頭燈
      B(nx, 0.82, nz - 0.04, 0.14, 0.16, 0.14, PAL.brass)
      B(nx, 1.0, nz - 0.04, 0.24, 0.22, 0.24, PAL.lampGlow)
      B(nx, 1.13, nz - 0.04, 0.18, 0.04, 0.18, PAL.gold)
      lamps.push([nx, 1.06, nz, 2.35])
    }

    // 高大雕花橡木衣櫃（gx = 1, gy: 11..13 → x = -15, z: 1..3，中心 x = -15, z = 2）
    {
      const wx = -15.08
      const wz = 2.0
      B(wx, 1.22, wz, 0.74, 2.44, 2.76, PAL.walnut)
      B(wx + 0.04, 2.48, wz, 0.86, 0.14, 2.92, PAL.walnutDark)
      B(wx + 0.06, 2.38, wz, 0.82, 0.06, 2.84, PAL.gold)
      B(wx, 0.14, wz, 0.8, 0.28, 2.84, PAL.walnutDark)
      // 三扇雕花櫃門與黃銅門把
      for (const oz of [-0.86, 0, 0.86]) {
        B(wx + 0.38, 1.38, wz + oz, 0.06, 1.72, 0.76, PAL.oak)
        B(wx + 0.41, 1.38, wz + oz, 0.04, 1.48, 0.58, PAL.oakWarm)
        B(wx + 0.44, 1.34, wz + oz + (oz > 0 ? -0.22 : 0.22), 0.04, 0.12, 0.05, PAL.brass)
      }
      // 下層亞麻抽屜
      for (const oz of [-0.66, 0.66]) {
        B(wx + 0.38, 0.34, wz + oz, 0.05, 0.24, 1.18, PAL.oak)
        B(wx + 0.42, 0.34, wz + oz, 0.04, 0.05, 0.14, PAL.brass)
      }
    }

    // 窗邊梳妝書桌與軟墊凳（gx: 3..4, gy = 15 → x: -13..-12, z = 5，中心 x = -12.5）
    {
      const vx = -12.5
      const vz = 5.0
      for (const s of [-0.76, 0.76]) {
        for (const sz of [-0.26, 0.26]) {
          B(vx + s, 0.37, vz + sz, 0.09, 0.74, 0.09, PAL.walnutDark)
        }
      }
      B(vx, 0.64, vz, 1.74, 0.2, 0.66, PAL.walnut)
      B(vx, 0.78, vz, 1.84, 0.08, 0.74, PAL.oakWarm)
      // 黃銅雕花梳妝鏡
      B(vx - 0.18, 1.18, vz + 0.22, 0.64, 0.72, 0.08, PAL.gold)
      B(vx - 0.18, 1.18, vz + 0.18, 0.5, 0.58, 0.05, 0xc7dbe6)
      // 帳本、首飾盒與燭台
      B(vx + 0.48, 0.86, vz + 0.02, 0.34, 0.08, 0.26, PAL.crimsonDark)
      B(vx - 0.68, 0.88, vz + 0.06, 0.18, 0.12, 0.14, PAL.gold)
      B(vx + 0.66, 0.94, vz + 0.14, 0.06, 0.22, 0.06, PAL.wax)
      B(vx + 0.66, 1.09, vz + 0.14, 0.055, 0.1, 0.055, PAL.lampGlow)
      lamps.push([vx + 0.66, 1.14, vz + 0.1, 2.0])
      // 內收絲絨梳妝椅
      addChair(vx, vz - 0.26, 'S', PAL.crimsonHi, 0.86)
    }

    // ── 6. 東翼：貴賓客房與閱讀茶角（gx: 21..27 → x: 5..11） ──
    // 兩張雅致木質貴賓床（gx: 24..25, gy: 4..5 → x: 8..9, z: -6..-5 與 gy: 13..14 → z: 3..4）
    function addGuestBed(bx, bz) {
      const bw = 1.82
      const bd = 1.84
      // 床側小巧藍奶油色地毯（可自由行走）
      B(bx - 1.5, 0.012, bz, 1.05, 0.02, 1.65, PAL.royalBlue)
      B(bx - 1.5, 0.018, bz, 0.84, 0.012, 1.44, PAL.cream)
      // 蜂蜜橡木床架與床頭床尾雕花板
      B(bx, 0.24, bz, bw, 0.42, bd, PAL.oak)
      B(bx, 0.66, bz - bd * 0.5 + 0.07, bw + 0.06, 1.14, 0.13, PAL.walnut)
      B(bx, 0.72, bz - bd * 0.5 + 0.14, bw - 0.22, 0.76, 0.05, PAL.oakWarm)
      B(bx, 1.24, bz - bd * 0.5 + 0.07, bw + 0.12, 0.08, 0.16, PAL.gold)
      B(bx, 0.36, bz + bd * 0.5 - 0.06, bw + 0.04, 0.58, 0.11, PAL.walnut)
      // 四角床柱圓頭
      for (const sx of [-1, 1]) {
        B(bx + sx * (bw * 0.5), 1.32, bz - bd * 0.5 + 0.07, 0.13, 0.14, 0.13, PAL.brass)
        B(bx + sx * (bw * 0.5), 0.7, bz + bd * 0.5 - 0.06, 0.11, 0.12, 0.11, PAL.brass)
      }
      // 象牙白床墊 + 皇家藍石板藍拼色被褥 + 雙軟枕
      B(bx, 0.5, bz, bw - 0.14, 0.2, bd - 0.18, PAL.cream)
      B(bx, 0.61, bz + 0.22, bw - 0.1, 0.13, bd * 0.66, PAL.royalBlue)
      B(bx, 0.68, bz + 0.52, bw - 0.08, 0.035, 0.24, PAL.slateBlue)
      B(bx, 0.69, bz - 0.22, bw - 0.12, 0.05, 0.2, PAL.cream)
      for (const ox of [-0.42, 0.42]) {
        B(bx + ox, 0.67, bz - 0.56, 0.64, 0.16, 0.36, PAL.cream)
      }
    }
    addGuestBed(8.5, -5.5)
    addGuestBed(8.5, 3.5)

    // 東牆客房書架（gx = 27, gy: 7..10 → x = 11, z: -3..0，中心 z = -1.5）
    addBookshelfSpan(11.16, -1.5, 3.85, 2.62, 'west', 5)
    lamps.push([10.55, 1.58, -1.5, 2.1])

    // 圓形橡木茶桌與對椅（gx = 22, gy = 9 → x = 6, z = -1）
    {
      const tx = 6.0
      const tz = -1.0
      // 八角形精緻圓桌底座與桌面（平鋪 XZ 切角八邊形）
      B(tx, 0.1, tz, 0.46, 0.12, 0.22, PAL.walnutDark)
      B(tx, 0.1, tz, 0.22, 0.12, 0.46, PAL.walnutDark)
      B(tx, 0.38, tz, 0.14, 0.58, 0.14, PAL.walnut)
      B(tx, 0.72, tz, 0.74, 0.08, 0.42, PAL.oak)
      B(tx, 0.72, tz, 0.42, 0.08, 0.74, PAL.oak)
      B(tx, 0.725, tz, 0.58, 0.075, 0.58, PAL.oakWarm)
      // 蕾絲桌巾 + 青花瓷茶壺與雙茶杯
      addFloorDiamond(tx, 0.77, tz, 0.48, 0.015, PAL.cream)
      B(tx, 0.85, tz, 0.16, 0.15, 0.16, PAL.cream)
      B(tx, 0.85, tz, 0.17, 0.05, 0.17, PAL.royalBlue)
      B(tx, 0.94, tz, 0.08, 0.05, 0.08, PAL.royalBlue)
      B(tx - 0.18, 0.82, tz + 0.1, 0.075, 0.08, 0.075, PAL.cream)
      B(tx + 0.18, 0.82, tz - 0.1, 0.075, 0.08, 0.075, PAL.cream)
      // 左右兩張小巧內收茶椅（緊靠茶桌，貼合 gx = 22, gy = 9）
      addChair(tx - 0.46, tz, 'E', PAL.slateBlue, 0.82)
      addChair(tx + 0.46, tz, 'W', PAL.slateBlue, 0.82)
    }

    // ── 7. 二樓回廊中央高懸黃銅吊燈 ──
    buildChandelier(-2.0, 4.3, -2.0, 1.08, 6)
  }

  return {
    floor: () => 0,
    lamps,
    trees: [],
    canopies: [],
    fxAnchors: {
      windows: fxWindows,
      fireplace: level === 1 ? { x: -2, y: 0.7, z: -8.6 } : null,
      chandelier: { x: -2, y: 4.3, z: -2 },
      bounds: { minX: -15.5, maxX: 11.5, minZ: -9.5, maxZ: 7.5 },
    },
    tick(t, ovVisual, hero, dt) {
      const stepDt = Math.min(dt || 0.016, 0.05)

      // 1. 壁爐多層跳動火苗與飛升火星（僅一樓）
      for (const f of flames) {
        for (const p of f.parts) {
          const pulse = 0.82 + Math.sin(t * p.spd + p.ph) * 0.24 + Math.cos(t * (p.spd * 1.63) + p.ph * 0.7) * 0.11
          const wScale = 1.05 - (pulse - 1) * 0.26
          p.mesh.scale.set(p.baseW * wScale, p.baseH * pulse, p.baseW * 0.85 * wScale)
          p.mesh.position.y = p.baseY * pulse
        }
      }
      for (const e of embers) {
        const cyc = (t * e.speed + e.phase) % 1
        e.mesh.position.set(
          e.ox + Math.sin(t * 2.8 + e.phase * 10) * 0.14,
          e.oy + cyc * 0.88,
          e.oz + Math.cos(t * 2.1 + e.phase * 8) * 0.08
        )
        const s = 0.065 * (1 - cyc * 0.7)
        e.mesh.scale.setScalar(s)
        e.mat.opacity = Math.sin(cyc * Math.PI) * 0.92
      }

      // 2. 吊燈微幅擺動、燭火搖曳與總覽 / 遮擋柔滑淡出
      if (chandelierData.group) {
        chandelierData.group.rotation.z = Math.sin(t * 0.72) * 0.012
        chandelierData.group.rotation.x = Math.cos(t * 0.55) * 0.009
        for (const fl of chandelierData.flames) {
          const p = 0.88 + Math.sin(t * 7.4 + fl.phase) * 0.18
          fl.mesh.scale.y = 0.11 * p
          fl.mesh.position.y = fl.baseY + (p - 1) * 0.04
        }
        // 在總覽視角或英雄位於吊燈正下方後方時柔滑淡出，絕不遮擋角色
        const nearHero =
          hero &&
          Math.abs(hero.x - (-2.0)) < 2.8 &&
          hero.z < -0.2 &&
          hero.z > -6.5
        const targetOp = ovVisual ? 0 : nearHero ? 0.22 : 1
        chandelierData.opacity = T.MathUtils.damp(chandelierData.opacity, targetOp, 8, stepDt)
        const op = chandelierData.opacity
        chandelierData.group.visible = op > 0.02
        if (chandelierData.group.visible) {
          const needTrans = op < 0.985
          for (const m of chandelierData.mats) {
            if (m.transparent !== needTrans) {
              m.transparent = needTrans
              m.needsUpdate = true
            }
            m.opacity = op
          }
        }
      }
    },
    dispose() {
      for (const obj of extraSceneObjects) scene.remove(obj)
      for (const d of extraDisposables) d.dispose?.()
    },
  }
}

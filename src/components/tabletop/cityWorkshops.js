// 大城開放式室外工坊與拱廊鋪面建築庫（晨光城 / 索里耶爾 / 萊茵堡）
// 嚴格沿用每座城市的建築風格、石材調色盤、屋瓦與紋章，並依地塊寬深與台地高差自適應建構。
// 所有建築前排 z1 均完全敞開供玩家與駐守店主步入，實體設施置於後排或角落柱位，絕不穿模。
export function cityWorkshops({
  theme, // 'dawn' | 'soriel' | 'rhine'
  B,
  arc,
  drum,
  tri,
  quad,
  opening,
  roof,
  finish,
  illuminate,
  boxes,
  roofs,
  label,
  floor,
  lamps,
  tub,
  standard,
}) {
  const tau = Math.PI * 2
  const iron = 0x3b404c
  const darkIron = 0x2a2d36
  const wood = 0x623b2c
  const oak = 0x9e663d
  const pine = 0x7a5237
  const cream = 0xf2dcb2

  const PALETTE = {
    dawn: {
      wall: 0xffebc7,
      trim: 0xd4a780,
      plinth: 0x9c826d,
      beam: 0x7c4c34,
      accent: 0xf4ac29,
      metal: 0x454959,
      awning: 0xb9422e,
      awningAlt: 0xffebc7,
      roofMain: 0xad432d,
      roofAlt: 0xc95d39,
      roofSlate: 0x39435e,
      roofHerb: 0x366f5e,
      roofMeat: 0x98352c,
      roofShoe: 0x8e4c30,
      saddle: 0xb8382c,
      saddleTrim: 0xf4ac29,
    },
    soriel: {
      wall: 0xf5e4c6,
      trim: 0xc7ac90,
      plinth: 0x8c7b74,
      beam: 0x65453c,
      accent: 0xd99b3d,
      metal: 0x2a3b58,
      awning: 0x385587,
      awningAlt: 0xf5e4c6,
      roofMain: 0x385587,
      roofAlt: 0x496ca6,
      roofSlate: 0x2c466e,
      roofHerb: 0x2d6870,
      roofMeat: 0x7e4250,
      roofShoe: 0x4a5d82,
      saddle: 0x385587,
      saddleTrim: 0xf0c15a,
    },
    rhine: {
      wall: 0xc0aea0,
      trim: 0xedd7b4,
      plinth: 0x746664,
      beam: 0x52312a,
      accent: 0xf3bb49,
      metal: 0x303a50,
      awning: 0x8d2430,
      awningAlt: 0xedd7b4,
      roofMain: 0x445672,
      roofAlt: 0x35455d,
      roofSlate: 0x303f56,
      roofHerb: 0x3b5c58,
      roofMeat: 0x8d2430,
      roofShoe: 0x6c4236,
      saddle: 0x8d2430,
      saddleTrim: 0xf3bb49,
    },
  }
  const P = PALETTE[theme] || PALETTE.dawn

  function groundAt(z, yFront) {
    return Math.max(yFront, floor(z))
  }

  function stonePillar(px, yBase, pz, h, slim = false) {
    const r = slim ? 0.14 : 0.2
    const pr = slim ? 0.21 : 0.29
    B(px, yBase + h * 0.5, pz, r, h, r, P.wall)
    B(px, yBase + 0.15, pz, pr, 0.3, pr, P.plinth)
    B(px, yBase + h - 0.1, pz, pr * 0.96, 0.18, pr * 0.96, P.trim)
    if (theme === 'rhine') {
      for (const frac of [0.32, 0.72]) B(px, yBase + h * frac, pz, r + 0.04, 0.06, r + 0.04, P.metal)
    } else if (theme === 'soriel') {
      B(px, yBase + h - 0.24, pz, pr * 0.88, 0.06, pr * 0.88, P.accent)
    } else {
      B(px, yBase + h - 0.22, pz, pr * 0.9, 0.055, pr * 0.9, P.accent)
    }
  }

  function lanternAt(lx, ly, lz, emitLight = false) {
    B(lx, ly, lz, 0.16, 0.25, 0.16, 0xffca5a)
    B(lx, ly + 0.15, lz, 0.22, 0.06, 0.22, P.metal)
    B(lx, ly - 0.14, lz, 0.2, 0.05, 0.2, P.metal)
    if (emitLight) lamps.push([lx, lz + 0.1, ly])
  }

  function awning(x, yTop, zFront, W, depth = 0.56, mainCol = P.awning, altCol = P.awningAlt) {
    const strips = Math.max(6, Math.round(W * 4.5))
    const sw = W / strips
    for (let i = 0; i < strips; i++) {
      const u = x - W * 0.5 + (i + 0.5) * sw
      const col = i % 2 ? altCol : mainCol
      for (let s = 0; s < 4; s++) {
        B(u, yTop - 0.04 - s * 0.055, zFront + 0.08 + s * (depth / 4), sw * 0.98, 0.065, depth / 3.4, col)
      }
      B(u, yTop - 0.27, zFront + 0.06 + depth, sw * 0.98, 0.14, 0.05, col)
    }
  }

  function cityEmblem(ex, ey, ez, r = 0.22) {
    if (theme === 'dawn') {
      arc(ex, ey, ez, 0, r * 0.6, P.accent, tau, 16)
      arc(ex, ey, ez + 0.015, r * 0.62, r, 0xffe388, tau, 16)
    } else if (theme === 'soriel') {
      arc(ex, ey, ez, r * 0.52, r, P.accent, tau, 18)
      arc(ex, ey, ez + 0.015, 0, r * 0.52, P.roofMain, tau, 16)
    } else if (standard) {
      standard(ex, ey - 0.15, ez + 0.05, Math.min(0.68, r * 2.5))
    }
  }

  function openRoof(x, yTop, zMid, W, D, roofCol, hip = false, ridgeBonus = 0.88) {
    // 簷樑與石楣
    B(x, yTop - 0.06, zMid, W + 0.16, 0.15, D + 0.16, P.trim)
    B(x, yTop - 0.16, zMid + D * 0.5 + 0.02, W + 0.08, 0.12, 0.14, P.beam)
    roof(x, yTop, zMid, W + 0.24, D + 0.26, ridgeBonus, roofCol, hip)
    // 屋脊飾條
    if (!hip) {
      B(x, yTop + ridgeBonus + 0.03, zMid, W + 0.22, 0.1, 0.13, P.accent)
    }
  }

  function backWall(x, yFront, yBack, zBack, W, topY, brickish = false) {
    const h = Math.max(1.2, topY - yFront)
    const wallBase = Math.min(yFront, yBack)
    const wallH = topY - wallBase
    B(x, wallBase + wallH * 0.5, zBack, W, wallH, 0.18, brickish ? P.plinth : P.wall)
    B(x, wallBase + 0.22, zBack + 0.04, W + 0.06, 0.44, 0.22, P.plinth)
    B(x, topY - 0.12, zBack + 0.04, W + 0.06, 0.14, 0.22, P.trim)
    // 細緻牆柱節奏
    const segs = Math.max(2, Math.round(W / 1.4))
    for (let i = 0; i <= segs; i++) {
      const u = x - W * 0.5 + (W * i) / segs
      B(u, wallBase + wallH * 0.5, zBack + 0.06, 0.12, wallH, 0.14, P.beam)
    }
    return h
  }

  // ---- 1. 開放式鐵匠鋪（鍛爐 + 烈焰 + 煙囪 + 鐵砧 + 兵器架 + 淬火桶）----
  function buildSmithy(lot, x, y, W, z0, z1) {
    const start = boxes.length
    const yBack = groundAt(z0, y)
    const topY = Math.max(y + 2.55, yBack + 1.98)
    const zBack = z0 - 0.42
    const zFront = z1 + 0.32
    const zMid = (zBack + zFront) * 0.5
    const D = zFront - zBack
    const wide = W >= 3.5

    // 背牆與兩側石柱拱廊
    backWall(x, y, yBack, zBack, W, topY, theme === 'rhine')
    for (const a of [-1, 1]) {
      stonePillar(x + a * (W * 0.5 - 0.14), y, zFront, topY - y, !wide)
      stonePillar(x + a * (W * 0.5 - 0.14), yBack, zBack + 0.12, topY - yBack, !wide)
      // 側邊橫樑與斜撐
      B(x + a * (W * 0.5 - 0.14), topY - 0.12, zMid, 0.16, 0.18, D, P.beam)
      B(x + a * (W * 0.5 - 0.36), topY - 0.46, zFront, 0.12, 0.66, 0.12, P.beam, -a * 0.72)
    }
    // 門面石拱裝飾（大城專屬質感）
    if (wide) {
      const arches = W >= 4.4 ? 3 : 2
      const span = (W - 0.45) / arches
      for (let i = 0; i < arches; i++) {
        const ax = x - (W - 0.45) * 0.5 + (i + 0.5) * span
        arc(ax, topY - 0.48, zFront + 0.04, span * 0.36, span * 0.48, [P.trim, P.wall, P.trim], Math.PI, 12)
      }
    }

    // 鍛爐本體（置於後排左側，台地高度自適應並略微前探，確保斜坡台地正面一眼望見熊熊爐火）
    const fz = Math.min(z0 + 0.36, z1 - 0.56)
    const fy = groundAt(fz, y) + 0.08
    const fx = x - W * (wide ? 0.22 : 0.16)
    const fw = wide ? 1.56 : 1.24
    const hoodH = topY - fy + 1.46
    const brickCols = theme === 'soriel'
      ? [0xd8ccb8, 0xc7b8a3, 0xe2d6c2, 0xb8a692]
      : theme === 'rhine'
        ? [0x595458, 0x6f6462, 0x4b484f, 0x7c584a]
        : [0x8b4c39, 0xa85f42, 0x7d4232, 0x9b573e]
    const tiers = Math.max(9, Math.round(hoodH / 0.28))
    for (let j = 0; j < tiers; j++) {
      const span = j < 5 ? fw : Math.max(0.68, fw - (j - 5) * 0.11)
      const hStep = hoodH / tiers
      for (let i = 0; i < 3; i++) {
        B(fx + (i - 1) * (span / 3), fy + (j + 0.5) * hStep, fz, span / 3 - 0.015, hStep * 0.94, 0.86, brickCols[(i + j) % 4])
      }
    }
    // 煙囪頂帽與煙道口
    B(fx, fy + hoodH + 0.08, fz, 0.86, 0.14, 0.94, P.trim)
    B(fx, fy + hoodH + 0.18, fz, 0.7, 0.08, 0.78, darkIron)
    // 爐口磚拱與熊熊火焰
    const archW = fw * 0.7
    B(fx, fy + 0.78, fz + 0.44, archW, 0.94, 0.09, 0x26120e)
    for (let i = 0; i <= 10; i++) {
      const a = (i * Math.PI) / 10
      B(fx + archW * 0.52 * Math.cos(a), fy + 1.04 + 0.46 * Math.sin(a), fz + 0.49, 0.2, 0.125, 0.17, i % 2 ? P.trim : brickCols[0], a)
    }
    B(fx, fy + 0.3, fz + 0.48, fw * 0.92, 0.18, 0.52, iron)
    const flameCount = wide ? 9 : 7
    const fireCore = theme === 'soriel' ? 0xfff4bd : 0xffe266
    const fireMid = theme === 'soriel' ? 0xffbb4d : 0xff8b1c
    for (let j = -Math.floor(flameCount / 2); j <= Math.floor(flameCount / 2); j++) {
      const u = fx + j * 0.088
      const fh = 0.5 + 0.17 * Math.sin(3.4 * j) - 0.008 * j * j
      B(u, fy + 0.62, fz + 0.5, 0.1, 0.44, 0.07, 0xf25219)
      B(u, fy + 0.68 + fh * 0.5, fz + 0.54, 0.092, fh, 0.06, fireMid)
      B(u, fy + 0.58 + fh * 0.32, fz + 0.59, 0.086, fh * 0.68, 0.04, fireCore)
    }
    lamps.push([fx, fz + 0.78, fy + 0.98])

    // 右側工作台與牆上掛列兵器
    const bx = x + W * 0.22
    const bw = Math.max(0.85, W * 0.44)
    B(bx, fy + 0.68, fz + 0.06, bw, 0.12, 0.58, oak)
    for (const a of [-1, 1]) B(bx + a * (bw * 0.42), fy + 0.34, fz + 0.08, 0.11, 0.68, 0.11, wood)
    for (let i = 0; i < Math.max(3, Math.round(bw * 3)); i++) {
      const ux = bx - bw * 0.36 + (i * bw * 0.72) / Math.max(2, Math.round(bw * 3) - 1)
      B(ux, fy + 0.8, fz + 0.1, 0.14, 0.09, 0.28, i % 2 ? iron : P.accent)
    }
    const rackCount = wide ? 4 : 3
    for (let j = 0; j < rackCount; j++) {
      const rx = bx - bw * 0.34 + (j * bw * 0.68) / Math.max(1, rackCount - 1)
      B(rx, fy + 1.44, zBack + 0.16, 0.055, 0.72, 0.06, oak, j % 2 ? 0.1 : -0.1)
      B(rx, fy + 1.66, zBack + 0.19, 0.22, 0.12, 0.09, theme === 'soriel' ? 0xd9e4f2 : iron)
    }

    // 角落鐵砧與淬火木桶（貼柱位放，不佔前排中間走道！）
    const ax = x + W * 0.5 - 0.36
    const az = zFront - 0.22
    B(ax, y + 0.25, az, 0.42, 0.5, 0.42, oak)
    B(ax, y + 0.56, az, 0.58, 0.11, 0.34, darkIron)
    B(ax, y + 0.71, az, 0.3, 0.2, 0.24, iron)
    B(ax, y + 0.84, az, 0.62, 0.12, 0.32, iron)
    B(ax, y + 0.91, az, 0.62, 0.04, 0.33, 0xb2b8c4)

    const qx = x - W * 0.5 + 0.36
    B(qx, y + 0.24, az, 0.42, 0.48, 0.42, oak)
    for (const h0 of [0.11, 0.38]) B(qx, y + h0, az, 0.45, 0.05, 0.45, darkIron)
    B(qx, y + 0.49, az, 0.35, 0.025, 0.35, 0x388897)

    // 屋頂與掛燈、旗幟
    const roofCol = theme === 'rhine' ? P.roofSlate : theme === 'soriel' ? P.roofMain : P.roofMain
    openRoof(x, topY, zMid, W, D, roofCol, false, wide ? 0.96 : 0.78)
    for (const a of [-1, 1]) lanternAt(x + a * (W * 0.5 - 0.38), topY - 0.34, zFront + 0.08, a === 1)
    if (theme === 'rhine' && standard) {
      for (const a of [-1, 1]) standard(x + a * (W * 0.5 - 0.14), topY - 0.9, zFront + 0.22, 0.58)
    } else {
      cityEmblem(x, topY + 0.42, zFront + 0.16, 0.2)
    }

    const board = label(lot.door ?? x, topY + 0.18, zFront + 0.26, lot.name)
    board.scale.setScalar(wide ? 0.88 : 0.76)
    const cap = illuminate ? illuminate(finish()) : finish()
    roofs.push({ start, end: boxes.length, x, z: zMid, w: W, f: zFront - 0.65, h: topY - y + 1.2, name: lot.name, board, arcade: true, cap })
  }

  // ---- 2. 開放式商行 / 雜貨鋪 / 朝聖補給行 / 皇家軍需雜貨 ----
  function buildShop(lot, x, y, W, z0, z1) {
    const start = boxes.length
    const yBack = groundAt(z0, y)
    const twoStory = W >= 3.5 && (z1 - z0 >= 2)
    const groundH = Math.max(2.38, yBack - y + 1.85)
    const topY = y + groundH
    const upperH = twoStory ? 1.68 : 0
    const zBack = z0 - 0.42
    const zFront = z1 + 0.3
    const zMid = (zBack + zFront) * 0.5
    const D = zFront - zBack

    // 底層背牆與三層滿載貨架
    backWall(x, y, yBack, zBack, W, topY, false)
    const shelfZ = zBack + 0.32
    const sy = groundAt(shelfZ, y)
    const shelfW = W - 0.52
    for (let lv = 0; lv < 3; lv++) {
      const ly = sy + 0.46 + lv * 0.52
      B(x, ly, shelfZ, shelfW, 0.085, 0.44, oak)
      const count = Math.max(4, Math.round(shelfW * 2.4))
      for (let i = 0; i < count; i++) {
        const u = x - shelfW * 0.45 + (i * shelfW * 0.9) / Math.max(1, count - 1)
        const col = [P.awning, P.accent, 0x3b7a75, cream, 0xc8643a, 0x5c7f43][(i + lv * 2) % 6]
        B(u, ly + 0.18, shelfZ + 0.04, 0.2, 0.27, 0.24, col)
      }
    }

    // 貼後排前緣的開放長櫃台（蔬果箱、糧袋、酒壺、補給包）
    const cz = Math.min(z0 + 0.55, z1 - 0.58)
    const cy = groundAt(cz, y)
    const cw = W - 0.72
    B(x, cy + 0.38, cz, cw, 0.76, 0.56, wood)
    B(x, cy + 0.8, cz, cw + 0.12, 0.1, 0.66, oak)
    B(x, cy + 0.66, cz + 0.3, cw + 0.04, 0.07, 0.05, P.awning)
    const slots = Math.max(3, Math.round(cw / 0.88))
    for (let i = 0; i < slots; i++) {
      const u = x - cw * 0.42 + (i * cw * 0.84) / Math.max(1, slots - 1)
      if (i % 3 === 0) {
        // 蔬果木箱
        B(u, cy + 0.93, cz, 0.56, 0.16, 0.44, pine)
        for (let k = -1; k <= 1; k++) B(u + k * 0.14, cy + 1.05, cz + 0.02, 0.13, 0.13, 0.13, [0xd84632, 0x7ea43d, 0xf0b53a][(i + k + 3) % 3])
      } else if (i % 3 === 1) {
        // 軍需／朝聖糧袋與布匹
        B(u, cy + 0.98, cz, 0.48, 0.28, 0.36, cream)
        B(u, cy + 1.14, cz, 0.34, 0.08, 0.28, P.awning)
      } else {
        // 香料與藥水瓶罐
        for (let k = -1; k <= 1; k++) {
          B(u + k * 0.16, cy + 0.97, cz, 0.11, 0.24, 0.11, [0x3d7d8a, 0xd99b3d, 0xa84b7a][k + 1])
        }
      }
    }

    // 開放式石拱前柱列
    const arches = W >= 4.4 ? 3 : W >= 3.2 ? 2 : 1
    const span = (W - 0.32) / arches
    for (let i = 0; i <= arches; i++) {
      const px = x - (W - 0.32) * 0.5 + i * span
      if (i === 0 || i === arches) {
        stonePillar(px, y, zFront, groundH, W < 2.6)
      } else {
        // 中間柱放在稍靠後或短拱座，確保前排中間完全暢通不擋腳
        B(px, topY - 0.28, zFront, 0.22, 0.48, 0.22, P.trim)
      }
      if (i < arches) {
        arc(px + span * 0.5, topY - 0.46, zFront + 0.03, span * 0.36, span * 0.48, [P.trim, P.wall, P.trim], Math.PI, 12)
      }
    }
    // 兩側石砌矮牆支撐
    for (const a of [-1, 1]) {
      stonePillar(x + a * (W * 0.5 - 0.14), yBack, zBack + 0.12, topY - yBack, W < 2.6)
      B(x + a * (W * 0.5 - 0.14), topY - 0.1, zMid, 0.16, 0.18, D, P.beam)
    }

    // 兩層大商樓上層主體（萊茵堡軍需行、索里耶爾補給行更氣派！）
    if (twoStory) {
      const uMidY = topY + upperH * 0.5
      B(x, uMidY, zMid + 0.05, W + 0.08, upperH, D + 0.08, P.wall)
      B(x, topY + 0.08, zMid + 0.05, W + 0.2, 0.16, D + 0.2, P.trim)
      B(x, topY + upperH - 0.06, zMid + 0.05, W + 0.2, 0.14, D + 0.2, P.trim)
      const wins = W >= 4.4 ? 3 : 2
      for (let i = 0; i < wins; i++) {
        const wx = x + ((i + 0.5) / wins - 0.5) * (W - 0.8)
        opening(wx, topY + 0.3, zFront + 0.1, 0.24, 1.06, false, P.trim)
      }
      if (theme === 'rhine' && standard) {
        for (const a of [-1, 1]) standard(x + a * (W * 0.5 - 0.32), topY + 0.86, zFront + 0.26, 0.62)
      }
      openRoof(x, topY + upperH, zMid + 0.05, W + 0.12, D + 0.12, P.roofMain, theme === 'soriel', 1.05)
    } else {
      openRoof(x, topY, zMid, W, D, P.roofMain, false, 0.78)
    }

    // 條紋遮陽篷 + 雙側暖燈 + 牌匾
    awning(x, topY - 0.12, zFront + 0.04, W - 0.24, 0.52, P.awning, P.awningAlt)
    for (const a of [-1, 1]) lanternAt(x + a * (W * 0.5 - 0.34), topY - 0.42, zFront + 0.16, a === -1)

    const boardY = twoStory ? topY + 0.16 : topY + 0.18
    const board = label(lot.door ?? x, boardY, zFront + 0.36, lot.name)
    board.scale.setScalar(W >= 4 ? 0.92 : W >= 3 ? 0.82 : 0.72)
    const cap = illuminate ? illuminate(finish()) : finish()
    roofs.push({
      start,
      end: boxes.length,
      x,
      z: zMid,
      w: W,
      f: zFront - 0.65,
      h: topY + upperH - y + 1.1,
      name: lot.name,
      board,
      arcade: true,
      cap,
    })
  }

  // ---- 3. 開放式大型城市馬廄（石柱拱廊 + 2 匹立體駿馬 + 城色鞍毯 + 草垛 + 飲水槽）----
  function buildStable(lot, x, y, W, z0, z1) {
    const start = boxes.length
    const yBack = groundAt(z0, y)
    const topY = Math.max(y + 2.48, yBack + 1.92)
    const zBack = z0 - 0.42
    const zFront = z1 + 0.28
    const zMid = (zBack + zFront) * 0.5
    const D = zFront - zBack

    backWall(x, y, yBack, zBack, W, topY, false)
    for (const a of [-1, 1]) {
      stonePillar(x + a * (W * 0.5 - 0.14), y, zFront, topY - y, W < 3.2)
      stonePillar(x + a * (W * 0.5 - 0.14), yBack, zBack + 0.12, topY - yBack, W < 3.2)
      B(x + a * (W * 0.5 - 0.14), topY - 0.12, zMid, 0.15, 0.18, D, P.beam)
      B(x + a * (W * 0.5 - 0.34), topY - 0.44, zFront, 0.11, 0.62, 0.11, P.beam, -a * 0.7)
    }

    // 兩座馬欄與兩匹體素駿馬（位在後排，探頭面向街道！）
    const hz = Math.min(z0 + 0.34, z1 - 0.56)
    const hy = groundAt(hz, y)
    const stallSpread = Math.max(0.78, W * 0.28)
    const horseCoats = theme === 'soriel' ? [0xeee4d2, 0x9b5a36] : theme === 'rhine' ? [0x3d3538, 0x7c452d] : [0xa35334, 0xdcc9a8]
    for (let idx = 0; idx < 2; idx++) {
      const a = idx === 0 ? -1 : 1
      const u = x + a * stallSpread
      const stallW = Math.min(1.28, W * 0.42)
      // 木柵隔欄
      for (const s of [-1, 1]) B(u + s * (stallW * 0.48), hy + 0.52, hz + 0.16, 0.09, 1.04, 1.02, wood)
      for (const barY of [0.22, 0.52, 0.78]) B(u, hy + barY, hz + 0.64, stallW, 0.09, 0.08, oak)
      // 駿馬軀幹、鞍毯、長頸、馬首、馬耳與鬃毛
      const hide = horseCoats[idx]
      const mane = idx === 0 && theme === 'soriel' ? 0xd4c3a4 : 0x2c2022
      B(u, hy + 0.78, hz - 0.06, 0.64, 0.68, 1.12, hide)
      B(u, hy + 0.86, hz - 0.06, 0.68, 0.36, 0.54, P.saddle)
      B(u, hy + 0.72, hz - 0.06, 0.7, 0.06, 0.56, P.saddleTrim)
      for (const lx of [-0.2, 0.2]) {
        for (const lz of [-0.36, 0.32]) B(u + lx, hy + 0.28, hz + lz, 0.12, 0.56, 0.12, hide)
      }
      B(u, hy + 1.14, hz + 0.44, 0.34, 0.72, 0.38, hide)
      B(u, hy + 1.38, hz + 0.66, 0.38, 0.42, 0.52, hide)
      B(u, hy + 1.18, hz + 0.92, 0.34, 0.24, 0.26, 0xd8b28c)
      B(u, hy + 1.5, hz + 0.42, 0.18, 0.34, 0.44, mane)
      B(u, hy + 1.38, hz + 0.93, 0.08, 0.3, 0.04, cream)
      for (const s of [-1, 1]) {
        B(u + s * 0.13, hy + 1.66, hz + 0.58, 0.08, 0.22, 0.1, hide, -s * 0.18)
        B(u + s * 0.14, hy + 1.42, hz + 0.88, 0.055, 0.07, 0.04, darkIron)
      }
      // 馬欄後方金黃草垛
      for (let h0 = 0; h0 < 3; h0++) B(u, hy + 0.15 + h0 * 0.24, zBack + 0.32, stallW * 0.8, 0.22, 0.48, h0 % 2 ? 0xdca544 : 0xc99238)
    }

    // 角落石飲水槽
    const tx = x + W * 0.5 - 0.42
    B(tx, y + 0.2, zFront - 0.22, 0.56, 0.4, 0.34, P.plinth)
    B(tx, y + 0.39, zFront - 0.22, 0.46, 0.05, 0.24, 0x3b8ea1)

    openRoof(x, topY, zMid, W, D, P.roofAlt, false, 0.86)
    for (const a of [-1, 1]) lanternAt(x + a * (W * 0.5 - 0.34), topY - 0.34, zFront + 0.08, a === 1)
    if (theme === 'rhine' && standard) {
      standard(x - W * 0.5 + 0.14, topY - 0.82, zFront + 0.2, 0.56)
    }
    const board = label(lot.door ?? x, topY + 0.18, zFront + 0.24, lot.name)
    board.scale.setScalar(W >= 3.5 ? 0.86 : 0.76)
    const cap = illuminate ? illuminate(finish()) : finish()
    roofs.push({ start, end: boxes.length, x, z: zMid, w: W, f: zFront - 0.65, h: topY - y + 1.1, name: lot.name, board, arcade: true, cap })
  }

  // ---- 4. 開放式草藥藥劑鋪（多層彩虹藥瓶架 + 藥草木箱 + 垂掛乾香草束）----
  function buildApothecary(lot, x, y, W, z0, z1) {
    const start = boxes.length
    const yBack = groundAt(z0, y)
    const topY = Math.max(y + 2.38, yBack + 1.88)
    const zBack = z0 - 0.42
    const zFront = z1 + 0.28
    const zMid = (zBack + zFront) * 0.5
    const D = zFront - zBack

    backWall(x, y, yBack, zBack, W, topY, false)
    for (const a of [-1, 1]) {
      stonePillar(x + a * (W * 0.5 - 0.1), y, zFront, topY - y, true)
      stonePillar(x + a * (W * 0.5 - 0.1), yBack, zBack + 0.1, topY - yBack, true)
      B(x + a * (W * 0.5 - 0.1), topY - 0.1, zMid, 0.12, 0.15, D, P.beam)
    }

    // 三層彩色藥瓶架（色彩飽滿鮮亮，街口一眼可辨）
    const sz = zBack + 0.34
    const sy = groundAt(sz, y)
    const sw = W - 0.28
    for (let j = 0; j < 3; j++) {
      B(x, sy + 0.48 + j * 0.46, sz, sw, 0.085, 0.4, oak)
      const bottles = Math.max(5, Math.round(sw * 3.6))
      for (let i = 0; i < bottles; i++) {
        const u = x - sw * 0.44 + (i * sw * 0.88) / Math.max(1, bottles - 1)
        const v = sy + 0.66 + j * 0.46
        const c = [0x35a89d, 0xe87b35, 0xa85cc4, 0x8cc248, 0xf2bf42][(i + j * 2) % 5]
        B(u, v, sz + 0.06, 0.15, 0.25, 0.15, c)
        B(u, v + 0.15, sz + 0.06, 0.075, 0.075, 0.075, P.accent)
      }
    }
    // 矮櫃與銅製研缽
    const cz = z0 + 0.22
    const cy = groundAt(cz, y)
    B(x, cy + 0.32, cz, sw, 0.64, 0.36, wood)
    B(x, cy + 0.67, cz, sw + 0.08, 0.08, 0.42, oak)
    drum(x - sw * 0.22, cy + 0.71, cz, 0.12, 0.15, 0.14, P.accent, 8)
    // 藥草開花花箱（靠兩側邊柱內）
    for (const a of [-1, 1]) {
      const fx = x + a * (W * 0.5 - 0.22)
      B(fx, cy + 0.22, cz + 0.16, 0.26, 0.44, 0.44, wood)
      B(fx, cy + 0.52, cz + 0.16, 0.22, 0.24, 0.36, 0x5d8d3b)
      B(fx, cy + 0.66, cz + 0.16, 0.16, 0.12, 0.28, a < 0 ? 0xc78cd4 : 0xffe488)
    }
    // 簷下垂掛乾香草束
    for (let i = -2; i <= 2; i++) {
      const u = x + i * (W * 0.16)
      B(u, topY - 0.34, zFront - 0.08, 0.04, 0.32, 0.04, oak)
      B(u, topY - 0.56, zFront - 0.08, 0.11, 0.28, 0.1, i % 2 ? 0x5c8438 : 0x9b6fa8, i * 0.1)
    }

    openRoof(x, topY, zMid, W, D, P.roofHerb, false, 0.72)
    lanternAt(x + W * 0.5 - 0.22, topY - 0.3, zFront + 0.08, true)
    const board = label(lot.door ?? x, topY + 0.16, zFront + 0.22, lot.name)
    board.scale.setScalar(W < 2.4 ? 0.66 : 0.78)
    const cap = illuminate ? illuminate(finish()) : finish()
    roofs.push({ start, end: boxes.length, x, z: zMid, w: W, f: zFront - 0.65, h: topY - y + 0.9, name: lot.name, board, arcade: true, cap })
  }

  // ---- 5. 開放式石窯麵包房（圓拱紅磚烤爐 + 暖橘火光 + 金黃法棍圓包架 + 麵粉袋）----
  function buildBakery(lot, x, y, W, z0, z1) {
    const start = boxes.length
    const yBack = groundAt(z0, y)
    const topY = Math.max(y + 2.38, yBack + 1.88)
    const zBack = z0 - 0.42
    const zFront = z1 + 0.28
    const zMid = (zBack + zFront) * 0.5
    const D = zFront - zBack

    backWall(x, y, yBack, zBack, W, topY, false)
    for (const a of [-1, 1]) {
      stonePillar(x + a * (W * 0.5 - 0.1), y, zFront, topY - y, true)
      stonePillar(x + a * (W * 0.5 - 0.1), yBack, zBack + 0.1, topY - yBack, true)
      B(x + a * (W * 0.5 - 0.1), topY - 0.1, zMid, 0.12, 0.15, D, P.beam)
    }

    // 左後方紅磚圓拱烤麵包爐 + 煙囪 + 暖火光源
    const oz = z0 - 0.02
    const oy = groundAt(oz, y)
    const ox = x - W * 0.22
    B(ox, oy + 0.36, oz, 0.78, 0.72, 0.64, P.plinth)
    B(ox, oy + 0.96, oz, 0.74, 0.58, 0.58, 0x9b4d38)
    B(ox, oy + 1.38, oz - 0.05, 0.52, 0.38, 0.46, 0x8a4230)
    // 貫穿屋頂的小煙囪
    B(ox, topY + 0.46, oz - 0.08, 0.32, 1.48, 0.34, 0x8e4736)
    B(ox, topY + 1.22, oz - 0.08, 0.4, 0.1, 0.42, P.trim)
    // 拱形烤爐口與橘金暖光
    arc(ox, oy + 0.84, oz + 0.31, 0, 0.24, 0xff9a2e, Math.PI, 10)
    arc(ox, oy + 0.84, oz + 0.33, 0, 0.15, 0xffe478, Math.PI, 10)
    arc(ox, oy + 0.84, oz + 0.34, 0.22, 0.3, [P.trim, 0x8a4230], Math.PI, 10)
    lamps.push([ox, oz + 0.55, oy + 0.92])

    // 右側階梯麵包櫃（金黃圓麵包、法棍、奶油糕點）+ 麵粉袋
    const rx = x + W * 0.22
    B(rx, oy + 0.36, oz + 0.1, 0.78, 0.72, 0.48, wood)
    B(rx, oy + 0.76, oz + 0.1, 0.84, 0.08, 0.54, oak)
    B(rx, oy + 0.92, oz - 0.04, 0.78, 0.22, 0.22, pine)
    for (let i = -1; i <= 1; i++) {
      // 圓麵包與法棍
      B(rx + i * 0.23, oy + 0.88, oz + 0.18, 0.18, 0.13, 0.22, i === 0 ? 0xe5a13e : 0xd0852e)
      B(rx + i * 0.22, oy + 1.08, oz - 0.04, 0.15, 0.11, 0.18, 0xf2bf58)
    }
    // 麵粉白麻袋
    B(ox, oy + 0.24, oz + 0.42, 0.34, 0.46, 0.26, 0xf5ebd2)
    B(ox, oy + 0.48, oz + 0.42, 0.18, 0.07, 0.16, 0x9b4d38)

    openRoof(x, topY, zMid, W, D, P.roofAlt, false, 0.72)
    awning(x, topY - 0.1, zFront + 0.04, W - 0.18, 0.42, 0xc7632d, 0xfff0cc)
    const board = label(lot.door ?? x, topY + 0.16, zFront + 0.22, lot.name)
    board.scale.setScalar(W < 2.4 ? 0.66 : 0.78)
    const cap = illuminate ? illuminate(finish()) : finish()
    roofs.push({ start, end: boxes.length, x, z: zMid, w: W, f: zFront - 0.65, h: topY - y + 1.1, name: lot.name, board, arcade: true, cap })
  }

  // ---- 6. 開放式鮮肉鋪（潔白肉案 + 鮮肉塊 + 鐵鉤懸吊火腿臘肉）----
  function buildButcher(lot, x, y, W, z0, z1) {
    const start = boxes.length
    const yBack = groundAt(z0, y)
    const topY = Math.max(y + 2.38, yBack + 1.88)
    const zBack = z0 - 0.42
    const zFront = z1 + 0.28
    const zMid = (zBack + zFront) * 0.5
    const D = zFront - zBack

    backWall(x, y, yBack, zBack, W, topY, false)
    for (const a of [-1, 1]) {
      stonePillar(x + a * (W * 0.5 - 0.1), y, zFront, topY - y, true)
      stonePillar(x + a * (W * 0.5 - 0.1), yBack, zBack + 0.1, topY - yBack, true)
      B(x + a * (W * 0.5 - 0.1), topY - 0.1, zMid, 0.12, 0.15, D, P.beam)
    }

    const cz = z0 + 0.08
    const cy = groundAt(cz, y)
    const cw = W - 0.3
    B(x, cy + 0.37, cz, cw, 0.74, 0.52, wood)
    B(x, cy + 0.78, cz, cw + 0.08, 0.09, 0.58, cream)
    B(x, cy + 0.65, cz + 0.28, cw, 0.07, 0.04, P.roofMeat)
    // 案板與紅白鮮肉排
    for (let i = -1; i <= 1; i++) {
      const u = x + i * (cw * 0.28)
      B(u, cy + 0.89, cz + 0.02, 0.32, 0.12, 0.34, 0xb23f35, i * 0.08)
      B(u, cy + 0.92, cz + 0.19, 0.24, 0.04, 0.04, 0xffd1b0)
    }
    // 橫梁鐵桿與懸掛火腿／鮮肉
    B(x, topY - 0.42, cz + 0.1, cw, 0.05, 0.05, iron)
    for (let i = -1; i <= 1; i++) {
      const u = x + i * (cw * 0.3)
      B(u, topY - 0.58, cz + 0.1, 0.03, 0.28, 0.03, iron)
      B(u, topY - 0.8, cz + 0.1, 0.17, 0.32, 0.15, i === 0 ? 0x9c3329 : 0xbd5343)
      B(u, topY - 0.65, cz + 0.1, 0.1, 0.07, 0.1, cream)
    }

    openRoof(x, topY, zMid, W, D, P.roofMeat, false, 0.72)
    awning(x, topY - 0.1, zFront + 0.04, W - 0.18, 0.42, 0xa8322a, 0xfff2d8)
    lanternAt(x - W * 0.5 + 0.22, topY - 0.3, zFront + 0.08, true)
    const board = label(lot.door ?? x, topY + 0.16, zFront + 0.22, lot.name)
    board.scale.setScalar(W < 2.4 ? 0.66 : 0.78)
    const cap = illuminate ? illuminate(finish()) : finish()
    roofs.push({ start, end: boxes.length, x, z: zMid, w: W, f: zFront - 0.65, h: topY - y + 0.9, name: lot.name, board, arcade: true, cap })
  }

  // ---- 7. 開放式鞋匠鋪（皮靴展示架 + 皮革卷 + 修鞋工檯）----
  function buildCobbler(lot, x, y, W, z0, z1) {
    const start = boxes.length
    const yBack = groundAt(z0, y)
    const topY = Math.max(y + 2.38, yBack + 1.88)
    const zBack = z0 - 0.42
    const zFront = z1 + 0.28
    const zMid = (zBack + zFront) * 0.5
    const D = zFront - zBack

    backWall(x, y, yBack, zBack, W, topY, false)
    for (const a of [-1, 1]) {
      stonePillar(x + a * (W * 0.5 - 0.1), y, zFront, topY - y, true)
      stonePillar(x + a * (W * 0.5 - 0.1), yBack, zBack + 0.1, topY - yBack, true)
      B(x + a * (W * 0.5 - 0.1), topY - 0.1, zMid, 0.12, 0.15, D, P.beam)
    }

    // 後排兩層長短皮靴陳列架
    const sz = zBack + 0.3
    const sy = groundAt(sz, y)
    const sw = W - 0.32
    for (let lv = 0; lv < 2; lv++) {
      const ly = sy + 0.64 + lv * 0.58
      B(x, ly, sz, sw, 0.08, 0.38, oak)
      const pairs = Math.max(3, Math.round(sw * 2.2))
      for (let i = 0; i < pairs; i++) {
        const u = x - sw * 0.4 + (i * sw * 0.8) / Math.max(1, pairs - 1)
        const leather = [0x593220, 0x8b4d2b, 0x2e2524, 0xa86c3b][(i + lv) % 4]
        // 靴筒 + 靴腳
        B(u, ly + 0.2, sz, 0.11, 0.3, 0.12, leather)
        B(u, ly + 0.08, sz + 0.09, 0.11, 0.1, 0.18, leather)
      }
    }
    // 修鞋台與捲起的鞣製皮革
    const cz = z0 + 0.22
    const cy = groundAt(cz, y)
    B(x, cy + 0.34, cz, sw, 0.68, 0.38, wood)
    B(x, cy + 0.71, cz, sw + 0.06, 0.07, 0.44, oak)
    for (let i = 0; i < 3; i++) {
      B(x - sw * 0.26 + i * 0.16, cy + 0.84, cz, 0.11, 0.18, 0.3, [0x9e5d34, 0x6f3e26, 0xc9965c][i], 0.15)
    }
    B(x + sw * 0.26, cy + 0.8, cz, 0.22, 0.12, 0.2, P.metal)

    openRoof(x, topY, zMid, W, D, P.roofShoe, false, 0.72)
    awning(x, topY - 0.1, zFront + 0.04, W - 0.18, 0.42, 0x7c462a, 0xf2dbb0)
    const board = label(lot.door ?? x, topY + 0.16, zFront + 0.22, lot.name)
    board.scale.setScalar(W < 2.4 ? 0.66 : 0.78)
    const cap = illuminate ? illuminate(finish()) : finish()
    roofs.push({ start, end: boxes.length, x, z: zMid, w: W, f: zFront - 0.65, h: topY - y + 0.9, name: lot.name, board, arcade: true, cap })
  }

  function building(lot, x, y, W) {
    const { kind, z0, z1 } = lot
    if (kind === 'smithy') {
      buildSmithy(lot, x, y, W, z0, z1)
      return true
    }
    if (kind === 'shop') {
      buildShop(lot, x, y, W, z0, z1)
      return true
    }
    if (kind === 'stable') {
      buildStable(lot, x, y, W, z0, z1)
      return true
    }
    if (kind === 'apothecary') {
      buildApothecary(lot, x, y, W, z0, z1)
      return true
    }
    if (kind === 'bakery') {
      buildBakery(lot, x, y, W, z0, z1)
      return true
    }
    if (kind === 'butcher') {
      buildButcher(lot, x, y, W, z0, z1)
      return true
    }
    if (kind === 'cobbler') {
      buildCobbler(lot, x, y, W, z0, z1)
      return true
    }
    return false
  }

  return { building }
}

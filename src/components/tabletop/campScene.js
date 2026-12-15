import * as T from 'three'

// 2.5D 長休營地專屬 3D 體素場景建構器（旅店豪華套房 / 星夜林間大營地 / 自家宅邸 / 地下城安全房與營房）
// 風格與 villageScene.js / roomFurnishings.js 100% 統一，並提供：
// 1. 4 大實體互動地標模型（烹飪灶台／篝火吊鍋、骰子棋盤桌、營地編隊案、豪華大床／彩色帳篷）
// 2. 設施專屬點擊碰撞盒（clickTargets）與地面柔和鎏金光圈（beaconRings）
// 3. 動態火焰跳動、蒸騰炊煙、繁星夜月與暖色提燈光暈（tick）
export function buildCampScene({ area, scene, B, label, pick, rand, tub }) {
  const rawTheme = area.key.split('/')[1] || 'inn'
  const theme = rawTheme === 'wild' ? 'wild' : rawTheme === 'home' ? 'home' : rawTheme === 'safe' || rawTheme === 'barracks' ? rawTheme : 'inn'
  const isWild = theme === 'wild'
  const isHome = theme === 'home'
  const isSafe = theme === 'safe' || theme === 'barracks'
  const isBarracks = theme === 'barracks'

  const w = area.width
  const h = area.height
  const cx = (w - 1) / 2 - 16
  const cz = (h - 1) / 2 - 10

  // ── 主題色盤（貼合各場域氛圍，同時保留 villageArt.js 自發光橙金門檻）
  const wood = isSafe ? 0x4b3830 : isHome ? 0x6b4534 : 0x5d372a
  const oak = isSafe ? 0x7b5c47 : isHome ? 0xb47e52 : 0xa3693e
  const cream = isSafe ? 0x9b9286 : isHome ? 0xf5e3be : 0xefd4a5
  const stone = isSafe ? 0x6c6d75 : 0x8d8376
  const darkStone = isSafe ? 0x4c4d56 : 0x5e564e
  const iron = 0x35343c
  const brass = 0xe5ae50
  const cloth = isHome ? 0x2f5389 : isSafe ? (isBarracks ? 0x784438 : 0x4e5972) : 0x993435
  const clothAlt = isHome ? 0x4777a8 : isSafe ? 0x6d473d : 0xb8523d
  const felt = isHome ? 0x246b57 : isSafe ? 0x6b3a30 : 0x1f684e
  const flameGlow = 0xff9a28
  const flameCore = 0xffdd54
  const lanternGlow = 0xffc14d
  const paper = 0xfae7c3

  const lamps = []
  const trees = []
  const flames = []
  const steamPuffs = []
  const beaconRings = []
  const clickTargets = []
  const extraDisposables = []

  const addDisposable = (obj) => { extraDisposables.push(obj); return obj }

  // ── 設施標籤：帶暖金邊框的浮空木質小牌匾，小巧精緻不擋小人
  function stationPlaque(x, y, z, text, scale = 0.66) {
    const m = label(x, y, z, text)
    m.scale.setScalar(scale * 0.84)
    return m
  }

  // ── 實體互動區地面柔和光圈 + 不可見點擊熱區（直接滑鼠左鍵點中棋盤／灶台／編隊案／床帳即可觸發！）
  const ringGeo = addDisposable(new T.RingGeometry(0.56, 0.72, 28))
  ringGeo.rotateX(-Math.PI / 2)
  const hitGeo = addDisposable(new T.BoxGeometry(1, 1, 1))
  const hitMat = addDisposable(new T.MeshBasicMaterial({ visible: false }))

  function registerStationInteractive(stationKind, gx, gy, wx, wz, hitW, hitH, hitD, ringColor, ringRadius = 1.0) {
    const ringMat = addDisposable(new T.MeshBasicMaterial({
      color: ringColor,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      side: T.DoubleSide,
    }))
    const ring = new T.Mesh(ringGeo, ringMat)
    ring.position.set(wx, 0.032, wz)
    ring.scale.setScalar(ringRadius)
    scene.add(ring)
    beaconRings.push({ mesh: ring, mat: ringMat, baseScale: ringRadius, phase: gx * 0.7 + gy * 1.1 })

    const box = new T.Mesh(hitGeo, hitMat)
    box.scale.set(hitW, hitH, hitD)
    box.position.set(wx, hitH * 0.5, wz)
    box.userData = { campStation: stationKind, gx, gy, x: wx, z: wz }
    scene.add(box)
    clickTargets.push(box)
  }

  // ── 動態跳動火苗（篝火 / 壁爐 / 火盆共用）
  const flameGeo = addDisposable(new T.BoxGeometry(1, 1, 1))
  function addDynamicFlame(wx, wy, wz, scale = 1) {
    const group = new T.Group()
    group.position.set(wx, wy, wz)
    const specs = [
      { ox: 0, oz: 0, w: 0.34, h: 0.56, col: 0xff6e1a, spd: 5.2, ph: 0 },
      { ox: -0.14, oz: 0.08, w: 0.22, h: 0.40, col: 0xff9b26, spd: 6.4, ph: 1.4 },
      { ox: 0.14, oz: -0.06, w: 0.22, h: 0.42, col: 0xffb338, spd: 5.8, ph: 2.7 },
      { ox: 0, oz: 0.02, w: 0.16, h: 0.34, col: 0xffe46b, spd: 7.3, ph: 4.1 },
    ]
    const parts = specs.map((sp) => {
      const mat = addDisposable(new T.MeshBasicMaterial({ color: sp.col }))
      const m = new T.Mesh(flameGeo, mat)
      m.position.set(sp.ox * scale, (sp.h * 0.5) * scale, sp.oz * scale)
      m.scale.set(sp.w * scale, sp.h * scale, sp.w * scale)
      group.add(m)
      return { mesh: m, baseY: sp.h * 0.5 * scale, baseH: sp.h * scale, baseW: sp.w * scale, spd: sp.spd, ph: sp.ph }
    })
    scene.add(group)
    flames.push({ group, parts })
  }

  // ── 鍋口緩緩升騰的白色炊煙粒
  function addCookSteam(wx, wy, wz) {
    for (let i = 0; i < 4; i++) {
      const mat = addDisposable(new T.MeshBasicMaterial({
        color: 0xfff4e0,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      }))
      const m = new T.Mesh(flameGeo, mat)
      m.scale.setScalar(0.11)
      m.position.set(wx, wy, wz)
      scene.add(m)
      steamPuffs.push({ mesh: m, mat, ox: wx, oy: wy, oz: wz, phase: i * 1.57 })
    }
  }

  // ── 通用小物件輔助
  function addLanternPost(wx, wz, height = 2.35) {
    B(wx, height * 0.5, wz, 0.11, height, 0.11, wood)
    B(wx, 0.14, wz, 0.28, 0.28, 0.28, darkStone)
    B(wx + 0.18, height - 0.08, wz, 0.42, 0.08, 0.08, wood)
    B(wx + 0.34, height - 0.24, wz, 0.04, 0.22, 0.04, iron)
    B(wx + 0.34, height - 0.42, wz, 0.22, 0.28, 0.22, lanternGlow)
    for (const dy of [-0.15, 0.15]) B(wx + 0.34, height - 0.42 + dy, wz, 0.28, 0.05, 0.28, iron)
    lamps.push([wx + 0.34, height - 0.4, wz, 2.9])
  }

  function addPlantPot(wx, wz) {
    B(wx, 0.21, wz, 0.44, 0.42, 0.44, 0x9b5638)
    B(wx, 0.44, wz, 0.5, 0.08, 0.5, 0xb56945)
    for (let k = 0; k < 6; k++) {
      const ang = k * Math.PI / 3
      B(wx + Math.cos(ang) * 0.14, 0.62 + (k % 2) * 0.12, wz + Math.sin(ang) * 0.14, 0.22, 0.32, 0.22, k % 2 ? 0x457540 : 0x5c8f4b)
    }
    B(wx, 0.88, wz, 0.18, 0.24, 0.18, 0x6ea354)
    if (isHome) B(wx + 0.08, 0.94, wz + 0.06, 0.1, 0.1, 0.1, 0xffe072)
  }

  function addBookshelf(wx, wz) {
    B(wx, 1.08, wz, 0.96, 2.16, 0.52, wood)
    for (let lv = 0; lv < 4; lv++) {
      const y = 0.24 + lv * 0.48
      B(wx, y, wz + 0.14, 0.92, 0.07, 0.46, oak)
      for (let b = -3; b <= 3; b++) {
        const bh = 0.26 + ((lv * 3 + b + 9) % 3) * 0.04
        B(wx + b * 0.115, y + 0.04 + bh * 0.5, wz + 0.22, 0.095, bh, 0.24, pick([0x8b3332, 0x2f5a78, 0x3b6b4a, 0x9c6e2f, 0x693e6d, 0xd4b686]))
      }
    }
    B(wx, 2.2, wz + 0.04, 1.04, 0.1, 0.58, oak)
  }

  function addWeaponRack(wx, wz) {
    for (const s of [-0.38, 0.38]) {
      B(wx + s, 0.72, wz, 0.1, 1.44, 0.12, wood)
      B(wx + s, 0.08, wz, 0.14, 0.16, 0.44, oak)
    }
    B(wx, 0.45, wz, 0.88, 0.08, 0.1, oak)
    B(wx, 1.18, wz, 0.88, 0.09, 0.1, oak)
    // 三把兵器（長劍、戰戟、圓盾）
    B(wx - 0.22, 0.86, wz + 0.08, 0.06, 1.24, 0.04, 0xcbd2dc)
    B(wx - 0.22, 0.52, wz + 0.08, 0.24, 0.06, 0.06, brass)
    B(wx, 0.96, wz + 0.08, 0.06, 1.48, 0.06, oak)
    B(wx, 1.62, wz + 0.08, 0.14, 0.3, 0.04, 0xdce3ec)
    B(wx + 0.24, 0.82, wz + 0.12, 0.34, 0.44, 0.07, cloth)
    B(wx + 0.24, 0.82, wz + 0.16, 0.14, 0.18, 0.04, brass)
  }

  function addCrateStack(wx, wz) {
    B(wx, 0.33, wz, 0.76, 0.66, 0.72, oak)
    for (const s of [-0.34, 0.34]) B(wx + s, 0.33, wz, 0.08, 0.68, 0.74, wood)
    B(wx, 0.33, wz, 0.78, 0.08, 0.74, wood)
    B(wx + 0.06, 0.82, wz - 0.04, 0.48, 0.36, 0.46, 0x9b663f)
    B(wx + 0.06, 0.82, wz - 0.04, 0.5, 0.06, 0.48, iron)
  }

  function addSupplyWagon(wx, wz) {
    // 野外行軍補給大篷車（橫跨車廂與米白弧頂帳篷）
    B(wx, 0.46, wz, 1.56, 0.42, 1.02, oak)
    for (const s of [-0.74, 0.74]) B(wx + s, 0.68, wz, 0.08, 0.48, 1.04, wood)
    for (const s of [-0.48, 0.48]) B(wx, 0.68, wz + s, 1.58, 0.42, 0.07, wood)
    // 四隻大木車輪
    for (const sx of [-0.54, 0.54]) {
      for (const sz of [-0.55, 0.55]) {
        B(wx + sx, 0.34, wz + sz, 0.56, 0.56, 0.09, wood)
        B(wx + sx, 0.34, wz + sz, 0.38, 0.38, 0.11, 0x3b261d)
        B(wx + sx, 0.34, wz + sz, 0.14, 0.14, 0.14, brass)
      }
    }
    // 弧形米白帆布車篷
    for (let k = -3; k <= 3; k++) {
      const ang = (k / 3) * 1.15
      const y = 1.46 - Math.abs(k) * 0.11
      B(wx, y, wz + Math.sin(ang) * 0.46, 1.52, 0.13, 0.24, k % 2 === 0 ? 0xe7d6b5 : 0xd9c39b)
    }
    B(wx, 1.52, wz, 1.54, 0.14, 0.42, 0xefe0c2)
    // 車內補結麻袋與桶
    B(wx + 0.35, 0.86, wz, 0.42, 0.36, 0.42, 0xc39c67)
    B(wx - 0.35, 0.84, wz, 0.36, 0.34, 0.36, 0xa87e4b)
  }

  // ── 四大核心互動設施精緻建模 ──

  // 1) 🎲 骰子棋盤桌（所有主題皆高度辨識：彩絨骰盤 + 帶點數象牙立體雙骰 + 骰杯 + 燭燈 + 圓凳）
  function buildDiceBoardStation(gx, gy, wx, wz) {
    const tableCol = isSafe ? stone : isWild ? oak : 0x6b3228
    const trimCol = isSafe ? darkStone : brass
    // 桌腿與厚實桌面
    if (isSafe) {
      B(wx - 0.52, 0.36, wz, 0.28, 0.72, 0.72, darkStone)
      B(wx + 0.52, 0.36, wz, 0.28, 0.72, 0.72, darkStone)
      B(wx, 0.76, wz, 1.52, 0.16, 1.16, stone)
    } else if (isWild) {
      // 粗圓木樁腳 + 原木拼接露天桌
      B(wx - 0.46, 0.35, wz, 0.28, 0.7, 0.28, wood)
      B(wx + 0.46, 0.35, wz, 0.28, 0.7, 0.28, wood)
      B(wx, 0.74, wz, 1.48, 0.14, 1.12, oak)
      B(wx, 0.67, wz, 1.38, 0.06, 0.98, wood)
    } else {
      for (const sx of [-0.58, 0.58]) for (const sz of [-0.42, 0.42]) B(wx + sx, 0.36, wz + sz, 0.12, 0.72, 0.12, wood)
      B(wx, 0.74, wz, 1.5, 0.12, 1.14, tableCol)
      B(wx, 0.74, wz, 1.54, 0.06, 1.18, trimCol)
    }
    // 桌心毛氈棋盤與金線格子
    B(wx, 0.825, wz, 1.14, 0.04, 0.82, felt)
    for (const s of [-0.57, 0.57]) B(wx + s, 0.84, wz, 0.04, 0.05, 0.84, brass)
    for (const s of [-0.41, 0.41]) B(wx, 0.84, wz + s, 1.16, 0.05, 0.04, brass)
    // 棋盤格線（4x3 裝飾方格）
    for (let r = -1; r <= 1; r++) {
      for (let c = -1; c <= 1; c++) {
        if ((r + c) % 2 === 0) B(wx + c * 0.28, 0.846, wz + r * 0.2, 0.22, 0.012, 0.16, 0x2a7d5f)
      }
    }
    // 兩顆超大象牙六面立體骰子（帶黑色點數！）
    const d1x = wx - 0.16, d1z = wz + 0.08
    B(d1x, 0.93, d1z, 0.19, 0.19, 0.19, 0xfff6de)
    B(d1x, 1.03, d1z, 0.042, 0.015, 0.042, 0x201c1a)
    for (const [ox, oz] of [[-0.05, -0.05], [0.05, 0.05]]) B(d1x + ox, 1.03, d1z + oz, 0.036, 0.015, 0.036, 0x201c1a)
    const d2x = wx + 0.14, d2z = wz - 0.06
    B(d2x, 0.93, d2z, 0.19, 0.19, 0.19, 0xfff6de, 0.22)
    for (const [ox, oz] of [[-0.045, -0.045], [0.045, -0.045], [-0.045, 0.045], [0.045, 0.045]]) {
      B(d2x + ox, 1.03, d2z + oz, 0.034, 0.015, 0.034, 0xa82a2a)
    }
    // 皮革搖骰筒 + 暖黃小燭燈
    B(wx - 0.44, 0.96, wz - 0.22, 0.16, 0.24, 0.16, 0x5c2e22)
    B(wx - 0.44, 1.07, wz - 0.22, 0.18, 0.04, 0.18, brass)
    B(wx + 0.48, 0.89, wz - 0.24, 0.18, 0.12, 0.18, brass)
    B(wx + 0.48, 1.04, wz - 0.24, 0.1, 0.22, 0.1, paper)
    B(wx + 0.48, 1.19, wz - 0.24, 0.075, 0.11, 0.075, flameGlow)
    lamps.push([wx + 0.48, 1.25, wz - 0.24, 2.2])

    // 周圍三張矮木凳／原木樁凳（不影響四周站立，視覺上像小酒館賭桌）
    const stoolPositions = [[-0.98, 0.12], [0.98, 0.12], [0, -0.86]]
    for (const [ox, oz] of stoolPositions) {
      if (isWild) {
        B(wx + ox, 0.22, wz + oz, 0.34, 0.44, 0.34, wood)
        B(wx + ox, 0.45, wz + oz, 0.32, 0.04, 0.32, 0xc79a66)
      } else {
        B(wx + ox, 0.22, wz + oz, 0.14, 0.42, 0.14, wood)
        B(wx + ox, 0.44, wz + oz, 0.38, 0.07, 0.38, oak)
        B(wx + ox, 0.49, wz + oz, 0.32, 0.04, 0.32, cloth)
      }
    }

    stationPlaque(wx, 1.98, wz, '🎲 骰子棋盤', 0.82)
    registerStationInteractive('dice', gx, gy, wx, wz, 1.75, 1.45, 1.4, 0xf2c96b, 1.38)
  }

  // 2) 🍳 烹飪灶台 / 篝火吊鍋（旅店與自宅 = 磚石壁爐鐵鍋；野外 = 篝火三腳吊鍋；安全房 = 大火盆野炊鍋）
  function buildCookStation(gx, gy, wx, wz) {
    if (isWild) {
      // 圓形青石火塘 + 交叉柴薪 + 三腳鐵架大燉鍋 + 跳動火焰 + 炊煙
      for (let k = 0; k < 12; k++) {
        const ang = k * Math.PI / 6
        B(wx + Math.cos(ang) * 0.62, 0.14, wz + Math.sin(ang) * 0.62, 0.28, 0.26, 0.28, k % 2 ? 0x7b7874 : 0x626063)
      }
      B(wx, 0.05, wz, 1.05, 0.08, 1.05, 0x3a261f)
      // 交叉原木柴火
      B(wx, 0.16, wz, 0.84, 0.14, 0.14, 0x5c3624, 0.12)
      B(wx, 0.18, wz, 0.14, 0.14, 0.84, 0x4e2d1d, -0.1)
      // 三腳鐵架
      for (const [ox, oz] of [[-0.68, -0.45], [0.68, -0.45], [0, 0.72]]) {
        B(wx + ox * 0.5, 0.82, wz + oz * 0.5, 0.075, 1.72, 0.075, iron)
      }
      B(wx, 1.62, wz, 0.24, 0.1, 0.24, iron)
      B(wx, 1.24, wz, 0.05, 0.68, 0.05, iron)
      // 懸吊大黑鐵燉鍋與鮮香湯面
      B(wx, 0.88, wz, 0.62, 0.42, 0.62, 0x2b2a30)
      B(wx, 1.09, wz, 0.68, 0.06, 0.68, iron)
      B(wx, 1.08, wz, 0.52, 0.05, 0.52, 0xd98a36)
      // 旁側備菜木墩與蔬果籃
      B(wx - 1.02, 0.24, wz + 0.26, 0.46, 0.48, 0.46, oak)
      B(wx - 1.02, 0.52, wz + 0.26, 0.34, 0.06, 0.24, 0xdcb985)
      B(wx - 1.08, 0.58, wz + 0.26, 0.12, 0.1, 0.12, 0xd95632)
      B(wx - 0.92, 0.58, wz + 0.24, 0.11, 0.11, 0.11, 0x6ba645)
      addDynamicFlame(wx, 0.22, wz, 1.18)
      addCookSteam(wx, 1.25, wz)
      lamps.push([wx, 1.35, wz, 4.8])
      stationPlaque(wx, 2.28, wz, '🍳 篝火烹飪', 0.84)
      registerStationInteractive('cook', gx, gy, wx, wz, 1.7, 1.9, 1.7, 0xff9b42, 1.48)
      return
    }

    if (isSafe) {
      // 地下城巨型青銅鉚釘火盆 + 野炊湯鍋
      B(wx, 0.22, wz, 1.12, 0.44, 1.12, darkStone)
      B(wx, 0.56, wz, 0.94, 0.34, 0.94, iron)
      B(wx, 0.74, wz, 1.06, 0.08, 1.06, brass)
      B(wx, 0.72, wz, 0.78, 0.1, 0.78, 0xc8431b)
      // 鐵架懸鍋
      for (const s of [-0.52, 0.52]) B(wx + s, 1.1, wz, 0.08, 0.88, 0.08, iron)
      B(wx, 1.52, wz, 1.14, 0.08, 0.08, iron)
      B(wx, 1.12, wz, 0.54, 0.34, 0.54, 0x2e2e34)
      B(wx, 1.28, wz, 0.44, 0.05, 0.44, 0xe09638)
      addDynamicFlame(wx, 0.74, wz, 0.95)
      addCookSteam(wx, 1.42, wz)
      lamps.push([wx, 1.55, wz, 4.5])
      stationPlaque(wx, 2.25, wz, '🍳 火盆烹飪', 0.82)
      registerStationInteractive('cook', gx, gy, wx, wz, 1.55, 1.8, 1.55, 0xff9b42, 1.38)
      return
    }

    // 旅店／自宅：寬大磚石烹飪灶台 + 銅燉鍋 + 鑄鐵平底鍋 + 砧板食材
    B(wx, 0.45, wz, 1.88, 0.9, 0.96, isHome ? 0xb56d4c : 0x9b5a42)
    B(wx, 0.93, wz, 1.98, 0.1, 1.04, stone)
    // 爐膛火口
    B(wx, 0.34, wz + 0.45, 0.72, 0.56, 0.14, 0x241816)
    B(wx, 0.24, wz + 0.48, 0.56, 0.28, 0.1, 0xe45a22)
    // 灶面黑鑄鐵平底鍋（帶長木柄）+ 銅燉鍋
    B(wx - 0.36, 1.04, wz + 0.08, 0.52, 0.12, 0.52, 0x28282f)
    B(wx - 0.36, 1.07, wz + 0.08, 0.4, 0.08, 0.4, 0xde9136)
    B(wx - 0.74, 1.08, wz + 0.22, 0.36, 0.06, 0.07, wood)
    B(wx + 0.32, 1.14, wz, 0.46, 0.34, 0.46, 0xc77438)
    B(wx + 0.32, 1.32, wz, 0.48, 0.05, 0.48, brass)
    // 食材蔬菜籃與香料瓶
    B(wx + 0.78, 1.06, wz + 0.14, 0.26, 0.16, 0.26, 0xd8a862)
    B(wx + 0.78, 1.16, wz + 0.14, 0.18, 0.1, 0.18, 0x62a042)
    B(wx - 0.76, 1.1, wz - 0.18, 0.12, 0.22, 0.12, 0xd9483b)
    addDynamicFlame(wx, 0.96, wz + 0.18, 0.55)
    addCookSteam(wx + 0.32, 1.44, wz)
    lamps.push([wx, 1.45, wz + 0.35, 3.6])
    stationPlaque(wx, 2.38, wz + 0.28, '🍳 烹飪灶台', 0.84)
    registerStationInteractive('cook', gx, gy, wx, wz + 0.15, 2.1, 1.8, 1.35, 0xffa64d, 1.45)
  }

  // 3) ⚔️ 營地編隊案（8 人編隊／換班／後勤預覽戰術桌 + 高聳營旗）
  function buildRosterDeskStation(gx, gy, wx, wz) {
    // 戰術桌案
    for (const sx of [-0.52, 0.52]) for (const sz of [-0.34, 0.34]) B(wx + sx, 0.38, wz + sz, 0.11, 0.76, 0.11, wood)
    B(wx, 0.78, wz, 1.36, 0.1, 0.92, oak)
    B(wx, 0.78, wz, 1.4, 0.05, 0.96, brass)
    // 展開的大陸羊皮地圖 + 彩色戰棋小人偶
    B(wx - 0.05, 0.845, wz + 0.02, 0.96, 0.03, 0.66, paper)
    B(wx - 0.22, 0.92, wz - 0.08, 0.09, 0.14, 0.09, 0x3b78b5)
    B(wx - 0.04, 0.92, wz + 0.08, 0.09, 0.14, 0.09, 0x3b78b5)
    B(wx + 0.16, 0.92, wz - 0.02, 0.09, 0.14, 0.09, 0x2e9a62)
    B(wx + 0.28, 0.92, wz + 0.12, 0.09, 0.14, 0.09, 0x2e9a62)
    // 右側高聳立式營地戰旗
    const fx = wx + 0.72, fz = wz - 0.24
    B(fx, 1.28, fz, 0.08, 2.56, 0.08, wood)
    B(fx, 2.58, fz, 0.14, 0.16, 0.14, brass)
    B(fx - 0.32, 2.38, fz, 0.66, 0.06, 0.06, brass)
    B(fx - 0.32, 1.88, fz, 0.56, 0.96, 0.05, cloth)
    B(fx - 0.32, 1.92, fz + 0.035, 0.22, 0.22, 0.03, brass, 0.785)
    // 桌角小軍需箱
    B(wx - 0.48, 0.92, wz - 0.22, 0.26, 0.18, 0.22, 0x7c4a2e)
    B(wx - 0.48, 0.92, wz - 0.1, 0.08, 0.08, 0.04, brass)

    stationPlaque(wx, 2.18, wz, '⚔️ 營地編隊', 0.82)
    registerStationInteractive('roster', gx, gy, wx, wz, 1.65, 1.85, 1.3, 0x58d49c, 1.32)
  }

  // 4) 🌙 床鋪 / 彩色帳篷（野外建人字形露營大帳篷；旅店／自宅建雕花四柱床；安全房建厚實行軍床）
  function buildWildTent(gx, gy, wx, wz, variantIdx) {
    const palettes = [
      [0xa63a35, 0xf0dbb4], // 酒紅米白條紋帳篷
      [0x2d5488, 0xe8d9b8], // 藏青米白條紋帳篷
      [0x2c6e58, 0xefe0bc], // 翡翠米白條紋帳篷
    ]
    const [cMain, cStripe] = palettes[variantIdx % palettes.length]
    // 帳篷地墊與溫暖睡袋
    B(wx, 0.04, wz, 1.72, 0.06, 1.64, 0x5d4534)
    B(wx, 0.12, wz - 0.08, 0.92, 0.12, 1.24, cMain)
    B(wx, 0.18, wz - 0.5, 0.68, 0.12, 0.32, 0xfaf0dc)
    // 兩側撐桿與脊梁
    for (const sz of [-0.78, 0.78]) B(wx, 0.84, wz + sz, 0.08, 1.68, 0.08, wood)
    B(wx, 1.66, wz, 0.1, 0.1, 1.7, wood)
    // 階梯狀體素人字形帆布雙坡帳頂
    for (let step = 0; step < 6; step++) {
      const y = 0.24 + step * 0.245
      const span = 0.88 - step * 0.14
      const col = step % 2 === 0 ? cMain : cStripe
      B(wx - span, y, wz, 0.18, 0.26, 1.64, col)
      B(wx + span, y, wz, 0.18, 0.26, 1.64, col)
    }
    B(wx, 1.64, wz, 0.28, 0.14, 1.68, cMain)
    // 帳篷背幕封閉，正南面敞開露營門簾
    B(wx, 0.72, wz - 0.78, 1.48, 1.28, 0.08, cMain)
    for (const s of [-0.62, 0.62]) B(wx + s, 0.64, wz + 0.78, 0.34, 1.18, 0.08, cStripe)
    // 帳口小提燈
    B(wx + 0.84, 0.24, wz + 0.76, 0.16, 0.22, 0.16, lanternGlow)
    B(wx + 0.84, 0.36, wz + 0.76, 0.2, 0.05, 0.2, iron)
    lamps.push([wx + 0.84, 0.4, wz + 0.76, 2.1])

    stationPlaque(wx, 2.24, wz + 0.1, '🌙 帳篷入睡', 0.78)
    registerStationInteractive('sleep', gx, gy, wx, wz, 1.8, 1.75, 1.7, 0x8db8ff, 1.45)
  }

  function buildIndoorDoubleBed(gx, gy, wx, wz, isPrimary) {
    // 合併 (gx, gy) 與 (gx, gy+1) 的 1×2 豪華大床，中心落在 wz + 0.5
    const czBed = wz + 0.5
    const quilt = isSafe ? (isBarracks ? 0x73493d : 0x4c5f78) : cloth
    const trim = isSafe ? 0x9b8e7c : brass
    // 床架與床墊
    B(wx, 0.2, czBed, 1.24, 0.28, 1.94, wood)
    B(wx, 0.38, czBed, 1.14, 0.16, 1.84, 0xf2e4c8)
    // 蓬鬆雙枕頭
    B(wx - 0.24, 0.51, czBed - 0.66, 0.42, 0.14, 0.36, 0xfff8ea)
    B(wx + 0.24, 0.51, czBed - 0.66, 0.42, 0.14, 0.36, 0xfff8ea)
    // 厚錦被與金線鑲邊
    B(wx, 0.49, czBed + 0.18, 1.18, 0.14, 1.32, quilt)
    B(wx, 0.565, czBed - 0.44, 1.18, 0.04, 0.14, trim)
    B(wx, 0.565, czBed + 0.62, 1.18, 0.04, 0.12, clothAlt)
    // 床頭板
    B(wx, 0.76, czBed - 0.94, 1.3, 1.02, 0.12, wood)
    B(wx, 1.26, czBed - 0.94, 1.34, 0.08, 0.15, trim)
    if (!isSafe) {
      // 旅店／自宅專屬：雕花四柱床柱 + 頂部帷幔框
      for (const sx of [-0.6, 0.6]) {
        for (const sz of [-0.94, 0.94]) {
          B(wx + sx, 1.02, czBed + sz, 0.1, 2.04, 0.1, wood)
          B(wx + sx, 2.08, czBed + sz, 0.14, 0.12, 0.14, brass)
        }
      }
      for (const sz of [-0.94, 0.94]) B(wx, 1.98, czBed + sz, 1.28, 0.09, 0.09, wood)
      for (const sx of [-0.6, 0.6]) B(wx + sx, 1.98, czBed, 0.09, 0.09, 1.94, wood)
      // 垂掛輕紗帷幔
      for (const sx of [-0.58, 0.58]) B(wx + sx, 1.82, czBed - 0.88, 0.24, 0.32, 0.08, cloth)
    }

    if (isPrimary) {
      stationPlaque(wx, isSafe ? 1.82 : 2.52, czBed, '🌙 就寢入睡', 0.78)
    }
    registerStationInteractive('sleep', gx, gy, wx, czBed, 1.4, 1.6, 2.0, 0x8db8ff, 1.32)
  }

  // ── 場景背景與星夜天幕 ──
  if (isWild) {
    scene.background = new T.Color(0x11172c)
    // 220 顆高空閃爍繁星
    const starPos = new Float32Array(220 * 3)
    for (let i = 0; i < 220; i++) {
      starPos[i * 3] = cx + (rand() - 0.5) * 62
      starPos[i * 3 + 1] = 10 + rand() * 18
      starPos[i * 3 + 2] = cz - 14 - rand() * 24
    }
    const starGeo = addDisposable(new T.BufferGeometry())
    starGeo.setAttribute('position', new T.BufferAttribute(starPos, 3))
    const starMat = addDisposable(new T.PointsMaterial({ color: 0xfff3cc, size: 0.22, transparent: true, opacity: 0.9, fog: false }))
    const stars = new T.Points(starGeo, starMat)
    scene.add(stars)

    // 北天一輪皎潔明月
    const moonGeo = addDisposable(new T.CircleGeometry(1.55, 24))
    const moonMat = addDisposable(new T.MeshBasicMaterial({ color: 0xfff2c2, fog: false }))
    const moon = new T.Mesh(moonGeo, moonMat)
    moon.position.set(cx + 8.5, 15.5, cz - 24)
    scene.add(moon)

    // 營地外圈擴展草地底盤（避免俯視邊緣出現黑縫）
    for (let j = -5; j < h + 5; j++) {
      for (let i = -6; i < w + 6; i++) {
        if (i >= 0 && i < w && j >= 0 && j < h) continue
        if ((i + j) % 2 !== 0) continue
        const x = i - 16, z = j - 10
        B(x, -0.09, z, 2.02, 0.14, 2.02, pick([0x2d4832, 0x263f2c, 0x314e35]))
      }
    }
  } else {
    scene.background = new T.Color(isSafe ? 0x181922 : isHome ? 0x231b24 : 0x251a1d)
  }

  // ── 掃描地圖網格建構地板、牆體、森林與家具 ──
  const bedHandled = new Set()
  let tentCounter = 0
  let bedCounter = 0

  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const cell = area.cells[j * w + i]
      if (!cell) continue
      const x = i - 16
      const z = j - 10
      const k = cell.kind

      // A) 地表材質
      if (isWild) {
        if (k === 'trail' || k === 'safe' || k === 'table' || k === 'board' || k === 'bed' || k === 'cart' || k === 'exit') {
          B(x, -0.06, z, 1.0, 0.12, 1.0, pick([0x7b634b, 0x856b52, 0x735b45, 0x80664d]))
          if (rand() < 0.22) B(x + (rand() - 0.5) * 0.5, 0.008, z + (rand() - 0.5) * 0.5, 0.18, 0.03, 0.16, 0x947c60)
        } else {
          B(x, -0.06, z, 1.0, 0.12, 1.0, pick([0x3b5e36, 0x42683b, 0x365732, 0x486e3f]))
          if (k === 'grass' && rand() < 0.35) {
            B(x + (rand() - 0.5) * 0.55, 0.06, z + (rand() - 0.5) * 0.55, 0.09, 0.14, 0.09, pick([0x5a8544, 0x6f9b4d]))
            if (rand() < 0.28) B(x + (rand() - 0.5) * 0.5, 0.14, z + (rand() - 0.5) * 0.5, 0.08, 0.08, 0.08, pick([0xffdf6d, 0xfff2c6, 0xd689b8]))
          }
        }
      } else {
        // 室內地板
        if (isSafe) {
          B(x, -0.07, z, 0.98, 0.14, 0.98, pick([0x5a5c65, 0x63656e, 0x53555e, 0x6a6b73]))
        } else {
          for (let t = -2; t <= 2; t++) {
            B(x, -0.07, z + t * 0.2, 0.99, 0.13, 0.19, pick(isHome
              ? [0x9f704c, 0xa87852, 0x966745, 0xb0805a]
              : [0x875337, 0x946040, 0x9c6948, 0x88573c]))
          }
        }
        if (k === 'carpet') {
          B(x, 0.012, z, 1.0, 0.028, 1.0, cloth)
          const nUp = area.cells[(j - 1) * w + i]?.kind !== 'carpet'
          const nDn = area.cells[(j + 1) * w + i]?.kind !== 'carpet'
          const nLt = area.cells[j * w + (i - 1)]?.kind !== 'carpet'
          const nRt = area.cells[j * w + (i + 1)]?.kind !== 'carpet'
          if (nUp) B(x, 0.03, z - 0.44, 1.0, 0.018, 0.09, brass)
          if (nDn) B(x, 0.03, z + 0.44, 1.0, 0.018, 0.09, brass)
          if (nLt) B(x - 0.44, 0.03, z, 0.09, 0.018, 1.0, brass)
          if (nRt) B(x + 0.44, 0.03, z, 0.09, 0.018, 1.0, brass)
        }
      }

      // B) 圍牆 / 森林 / 岩石 / 灌木
      if (!isWild && (k === 'wall' || k === 'torch_wall') && j < h - 1) {
        const wallH = j === 0 ? 4.6 : (i === 0 || i === w - 1 ? 3.2 : 1.2)
        if (isSafe) {
          B(x, wallH * 0.5, z, 1.0, wallH, 1.0, darkStone)
          for (let row = 0; row < Math.floor(wallH * 2.5); row++) {
            B(x, 0.22 + row * 0.4, z, 0.98, 0.36, 1.03, pick([0x5a5c66, 0x676873, 0x52545d]))
          }
          B(x, wallH, z, 1.02, 0.2, 1.12, stone)
          if (k === 'torch_wall' && j === 0) {
            // 壁掛燃燒鐵火把
            B(x, 2.25, z + 0.58, 0.14, 0.62, 0.14, iron)
            B(x, 2.66, z + 0.62, 0.22, 0.34, 0.22, flameGlow)
            B(x, 2.82, z + 0.62, 0.14, 0.2, 0.14, flameCore)
            lamps.push([x, 2.78, z + 0.72, 3.2])
          }
        } else {
          B(x, wallH * 0.5, z, 1.0, wallH, 1.0, wood)
          for (let row = 0; row < Math.floor(wallH * 2.8); row++) {
            B(x, 0.2 + row * 0.35, z, 0.98, 0.33, 1.02, pick(isHome
              ? [0xe2cfa9, 0xd9c298, 0xe8d7b5]
              : [0xcfa472, 0xc49566, 0xd6af7c]))
          }
          B(x, 0.58, z, 1.01, 1.12, 1.06, oak)
          B(x, wallH, z, 1.02, 0.22, 1.12, wood)
          if (j === 0) {
            if (i % 3 === 0) {
              // 縱向胡桃木大樑柱
              B(x, 2.35, z, 0.22, 4.7, 1.24, wood)
            } else if (i % 3 === 2 && Math.abs(i - (isHome ? 6 : 10)) > 2) {
              // 拱形星夜大窗（窗外是靛藍夜色與月光）
              B(x, 2.65, z + 0.54, 0.88, 1.66, 0.14, wood)
              B(x, 2.65, z + 0.6, 0.72, 1.46, 0.06, 0x1d2b4e)
              B(x, 2.65, z + 0.64, 0.06, 1.48, 0.05, oak)
              B(x, 2.65, z + 0.64, 0.74, 0.06, 0.05, oak)
              // 窗角小星芒與兩側窗簾
              B(x + 0.16, 2.98, z + 0.63, 0.09, 0.09, 0.04, 0xfff0b2)
              for (const s of [-0.36, 0.36]) B(x + s, 2.65, z + 0.66, 0.16, 1.56, 0.06, cloth)
              B(x, 1.82, z + 0.66, 1.02, 0.12, 0.24, oak)
            }
          }
        }
      }

      // 旅店／自宅北牆大壁爐背煙囪（F 格，y=0）
      if (!isWild && k === 'fireplace' && j === 0) {
        B(x, 2.35, z, 1.02, 4.7, 1.24, 0x7e6d61)
        B(x, 0.9, z + 0.56, 1.02, 1.8, 0.26, 0x9b5a42)
        B(x, 1.84, z + 0.64, 1.06, 0.16, 0.36, oak)
      }

      if (isWild && k === 'tree') {
        // 北、西、東三面以高大松柏與秋木環抱；最南側（j >= h - 2）改築低矮原木營欄與夜花灌叢，絕不遮擋 2.5D 前向視角！
        if (j >= h - 2) {
          if (Math.abs(i - Math.floor(w / 2)) > 2) {
            B(x, 0.32, z, 0.16, 0.64, 0.16, wood)
            B(x, 0.42, z, 0.96, 0.1, 0.1, oak)
            B(x, 0.18, z, 0.96, 0.09, 0.1, oak)
            if (i % 2 === 0) {
              B(x, 0.24, z - 0.18, 0.56, 0.36, 0.46, 0x2f5934)
              B(x + 0.1, 0.44, z - 0.18, 0.12, 0.12, 0.12, 0xffdf72)
            }
          }
        } else {
          B(x, 0.55, z, 0.32, 1.1, 0.32, 0x4f3425)
          const treeH = 3.8 + rand() * 2.1
          trees.push([x, z, treeH, rand() < 0.55 ? 4 : rand() < 0.75 ? 0 : 1, 0])
        }
      }
      if (isWild && k === 'rock') {
        B(x, 0.36, z, 0.86, 0.72, 0.82, pick([0x6c6e75, 0x7b7c82]))
        B(x + 0.14, 0.74, z - 0.08, 0.52, 0.34, 0.5, 0x898b91)
      }
      if (isWild && k === 'bush') {
        B(x, 0.3, z, 0.78, 0.56, 0.74, 0x2d5432)
        B(x + 0.1, 0.56, z + 0.06, 0.54, 0.34, 0.52, 0x42703d)
        B(x - 0.14, 0.48, z + 0.22, 0.12, 0.12, 0.12, 0xd85c68)
      }

      // C) 四大實體互動設施辨識與建構
      if (k === 'table') {
        buildDiceBoardStation(i, j, x, z)
        continue
      }
      if ((k === 'fireplace' && j > 0) || k === 'safe') {
        buildCookStation(i, j, x, z)
        continue
      }
      if (k === 'board') {
        buildRosterDeskStation(i, j, x, z)
        continue
      }
      if (k === 'bed') {
        if (isWild) {
          buildWildTent(i, j, x, z, tentCounter++)
        } else {
          const cellKey = `${i},${j}`
          if (!bedHandled.has(cellKey)) {
            bedHandled.add(cellKey)
            if (area.cells[(j + 1) * w + i]?.kind === 'bed') bedHandled.add(`${i},${j + 1}`)
            buildIndoorDoubleBed(i, j, x, z, bedCounter === 0)
            bedCounter++
          }
        }
        continue
      }

      // D) 輔助裝飾家具（書架、酒桶、盆栽、床頭燈、武器架、補給箱、大篷車）
      if (k === 'shelf') addBookshelf(x, z)
      else if (k === 'barrel') tub(x, z, 0.66)
      else if (k === 'plant') addPlantPot(x, z)
      else if (k === 'weapon_rack') addWeaponRack(x, z)
      else if (k === 'crate') addCrateStack(x, z)
      else if (k === 'cart') addSupplyWagon(x, z)
      else if (k === 'nightstand') {
        B(x, 0.34, z, 0.58, 0.68, 0.52, oak)
        B(x, 0.72, z, 0.64, 0.07, 0.58, wood)
        B(x, 0.84, z, 0.16, 0.18, 0.16, paper)
        B(x, 0.98, z, 0.08, 0.12, 0.08, flameGlow)
        lamps.push([x, 1.05, z, 2.0])
      } else if (k === 'exit') {
        // 入口／門墊裝飾
        B(x, 0.02, z, 1.24, 0.03, 0.74, isWild ? 0x6f553c : clothAlt)
        B(x, 0.036, z, 1.12, 0.014, 0.62, brass)
      }
    }
  }

  // ── 氛圍點睛：室內掛毯、兩側壁燈；野外四角營地提燈木樁與暖木圍欄 ──
  if (isWild) {
    // 營地四隅高挑營地提燈
    const postSpots = [
      [3 - 16, 3 - 10],
      [w - 4 - 16, 3 - 10],
      [3 - 16, h - 4 - 10],
      [w - 4 - 16, h - 4 - 10],
    ]
    for (const [px, pz] of postSpots) addLanternPost(px, pz, 2.4)
    // 篝火周圍放兩根原木坐凳方便同伴圍爐談心
    B(cx - 2.35, 0.22, cz - 0.15, 0.36, 0.42, 1.38, wood)
    B(cx + 2.35, 0.22, cz - 0.15, 0.36, 0.42, 1.38, wood)
    // 營地入口兩側矮木樁燈標
    for (const s of [-1.45, 1.45]) {
      B(cx + s, 0.45, (h - 2) - 10, 0.16, 0.9, 0.16, wood)
      B(cx + s, 0.98, (h - 2) - 10, 0.18, 0.22, 0.18, lanternGlow)
      lamps.push([cx + s, 1.02, (h - 2) - 10, 1.8])
    }
  } else {
    // 室內北牆題名大匾與掛旗 + 左右暖壁燈
    const hallTitle = area.name.split('・').pop() || '長休營地'
    label(cx, 3.85, -9.28, hallTitle).scale.setScalar(0.95)
    for (let j = 2; j < h - 2; j += 4) {
      const z = j - 10
      for (const a of [-1, 1]) {
        const wallX = a < 0 ? -15.36 : (w - 1) - 16 - 0.64
        B(wallX, 1.55, z, 0.2, 3.1, 0.24, wood)
        B(wallX - a * 0.2, 2.26, z, 0.2, 0.36, 0.2, lanternGlow)
        for (const dy of [-0.2, 0.2]) B(wallX - a * 0.2, 2.26 + dy, z, 0.26, 0.06, 0.26, iron)
        lamps.push([wallX - a * 0.22, 2.28, z, 2.85])
      }
    }
    // 室內中央柔和暖頂光
    lamps.push([cx, 3.4, cz - 1.2, 4.2])
  }

  return {
    theme,
    lamps,
    trees,
    clickTargets,
    tick(t) {
      // 1. 火焰躍動
      for (const f of flames) {
        for (const p of f.parts) {
          const pulse = 0.84 + Math.sin(t * p.spd + p.ph) * 0.24 + Math.cos(t * (p.spd * 1.7) + p.ph) * 0.1
          p.mesh.scale.set(p.baseW * (1.06 - (pulse - 1) * 0.28), p.baseH * pulse, p.baseW * (1.06 - (pulse - 1) * 0.28))
          p.mesh.position.y = p.baseY * pulse
        }
      }
      // 2. 燉鍋炊煙緩升消散
      for (const s of steamPuffs) {
        const cyc = (t * 0.45 + s.phase) % 1
        s.mesh.position.set(
          s.ox + Math.sin(t * 1.4 + s.phase) * 0.14,
          s.oy + cyc * 0.95,
          s.oz + Math.cos(t * 1.1 + s.phase) * 0.12,
        )
        const sc = 0.08 + cyc * 0.14
        s.mesh.scale.setScalar(sc)
        s.mat.opacity = Math.sin(cyc * Math.PI) * 0.42
      }
      // 3. 四大實體互動地標柔和呼吸光環
      for (const r of beaconRings) {
        const b = Math.sin(t * 2.4 + r.phase)
        r.mesh.scale.setScalar(r.baseScale * (1 + b * 0.055))
        r.mat.opacity = 0.26 + (b * 0.5 + 0.5) * 0.22
      }
    },
    dispose() {
      for (const d of extraDisposables) d.dispose?.()
    },
  }
}

import { dawnlightTerrainTileUrl } from './dawnlightBuildingSprites'
import { rivervaleTerrainTileUrl } from './rivervaleBuildingSprites'
import { sorielTerrainTileUrl } from './sorielBuildingSprites'
import { silvermoonTerrainTileUrl } from './silvermoonBuildingSprites'
import { albenaTerrainTileUrl } from './albenaBuildingSprites'
import { tidehavenTerrainTileUrl } from './tidehavenBuildingSprites'
import { coastFerryTerrainTileUrl } from './coastFerryBuildingSprites'
import { coralBayTerrainTileUrl } from './coralBayBuildingSprites'
import { rhineburgTerrainTileUrl } from './rhineburgBuildingSprites'

// 地圖格的高精像素圖塊：用程式繪製 32×32 頂視角 RPG 像素精靈（城牆、石橋、小巷、噴泉、綠樹、民宅、
// 以及酒館長吧台、酒桌、酒桶、壁爐、貨架、紅地毯、客房木床與床頭櫃），轉成 data URL 快取起來。

export type TileKind =
  | 'void' | 'wall_town' | 'wall_dungeon' | 'forest' | 'water'
  | 'cobble' | 'grass' | 'stone' | 'dirt' | 'wood'
  | 'tallgrass' | 'bush' | 'rock' | 'trail'
  | 'rampart' | 'alley' | 'bridge' | 'plaza' | 'tree' | 'fountain' | 'house'
  | 'well' | 'cart' | 'fence' | 'stall' | 'stable' | 'crate' | 'plant' | 'chest' | 'board'
  | 'archery_target' | 'scarecrow' | 'weapon_rack'
  | 'watch_tower' | 'tower_door' | 'cell_bars' | 'cell_gate' | 'torch_wall'
  | 'carpet' | 'counter' | 'table' | 'barrel' | 'fireplace' | 'shelf' | 'bed' | 'nightstand'
  | 'pillar' | 'puddle' | 'sand' | 'snow' | 'snow_tree'
  | 'grave_ground' | 'tombstone' | 'dead_tree'
  | 'castle_floor' | 'battlement'
  | 'ash_ground' | 'lava_pool' | 'obsidian_rock'
  | 'swamp_ground' | 'bog_mire' | 'rot_stump'
  | 'roof_red' | 'roof_blue' | 'roof_brown' | 'roof_purple' | 'roof_green' | 'roof_gold'

const SIZE = 32
const VARIANTS = 4
const cache = new Map<string, string>()

function rng(seed: number) {
  let x = (seed * 16807) % 2147483647 || 1
  return () => (x = (x * 16807) % 2147483647) / 2147483647
}

type Px = (x: number, y: number, c: string) => void

function speckle(px: Px, r: () => number, base: string[], density: number) {
  for (let y = 0; y < SIZE; y += 2) {
    for (let x = 0; x < SIZE; x += 2) {
      if (r() < density) {
        const c = base[Math.floor(r() * base.length)]!
        px(x, y, c)
        px(x + 1, y, c)
        px(x, y + 1, c)
        px(x + 1, y + 1, c)
      }
    }
  }
}

function drawWoodFloor(ctx: CanvasRenderingContext2D, r: () => number, variant: number) {
  ctx.fillStyle = '#7b5735'
  ctx.fillRect(0, 0, SIZE, SIZE)
  for (let y = 0; y < SIZE; y += 8) {
    ctx.fillStyle = '#5a3d22'
    ctx.fillRect(0, y, SIZE, 2)
    ctx.fillStyle = '#8b6540'
    ctx.fillRect(0, y + 2, SIZE, 1)
    const seam = ((variant * 9 + y * 5) % (SIZE - 6)) + 2
    ctx.fillStyle = '#5a3d22'
    ctx.fillRect(seam, y, 2, 8)
  }
  for (let i = 0; i < 14; i++) {
    ctx.fillStyle = r() < 0.5 ? '#8f6944' : '#6c4b2c'
    ctx.fillRect(Math.floor(r() * 30), Math.floor(r() * 30), 2, 1)
  }
}

function drawPlazaFloor(ctx: CanvasRenderingContext2D, r: () => number) {
  ctx.fillStyle = '#9a8c74'
  ctx.fillRect(0, 0, SIZE, SIZE)
  ctx.fillStyle = '#847660'
  ctx.fillRect(0, 0, SIZE, 2)
  ctx.fillRect(0, 16, SIZE, 2)
  ctx.fillRect(0, 0, 2, SIZE)
  ctx.fillRect(16, 0, 2, SIZE)
  ctx.fillStyle = '#aea088'
  ctx.fillRect(2, 2, 12, 2)
  ctx.fillRect(18, 18, 12, 2)
  ctx.fillStyle = '#8f816a'
  ctx.fillRect(6, 6, 4, 4)
  ctx.fillRect(22, 22, 4, 4)
  for (let i = 0; i < 12; i++) {
    ctx.fillStyle = r() < 0.5 ? '#b6a890' : '#7b6e59'
    ctx.fillRect(Math.floor(r() * 30), Math.floor(r() * 30), 2, 2)
  }
}

function drawGrassFloor(ctx: CanvasRenderingContext2D, r: () => number) {
  ctx.fillStyle = '#4a7236'
  ctx.fillRect(0, 0, SIZE, SIZE)
  for (let i = 0; i < 28; i++) {
    ctx.fillStyle = r() < 0.5 ? '#3d632c' : '#5b8a43'
    ctx.fillRect(Math.floor(r() * 30), Math.floor(r() * 30), 2, 2)
  }
  for (let i = 0; i < 7; i++) {
    const x = Math.floor(r() * 29)
    const y = 3 + Math.floor(r() * 27)
    ctx.fillStyle = '#6fa34b'
    ctx.fillRect(x, y, 2, 3)
  }
}

function drawTile(ctx: CanvasRenderingContext2D, kind: TileKind, variant: number) {
  const r = rng(variant * 97 + kind.length * 131 + kind.charCodeAt(0) * 7)
  const px: Px = (x, y, c) => { ctx.fillStyle = c; ctx.fillRect(x, y, 1, 1) }
  const fill = (c: string) => { ctx.fillStyle = c; ctx.fillRect(0, 0, SIZE, SIZE) }
  const rect = (x: number, y: number, w: number, h: number, c: string) => { ctx.fillStyle = c; ctx.fillRect(x, y, w, h) }

  switch (kind) {
    case 'void':
      fill('#0b0907'); speckle(px, r, ['#14100c'], 0.04); return

    case 'wall_town':
    case 'wall_dungeon': {
      const [base, mortar, hi] = kind === 'wall_town' ? ['#4a4038', '#2a231e', '#62564c'] : ['#2e2a30', '#18161a', '#403b45']
      fill(base)
      for (let y = 0; y < SIZE; y += 8) {
        rect(0, y, SIZE, 2, mortar)
        for (let x = (y / 8) % 2 ? 0 : 8; x < SIZE; x += 16) rect(x, y, 2, 8, mortar)
      }
      speckle(px, r, [hi], 0.08)
      return
    }

    case 'rampart': {
      // 厚重石砌城牆與上方垛口
      fill('#575350')
      for (let y = 8; y < SIZE; y += 8) {
        rect(0, y, SIZE, 2, '#2d2a28')
        for (let x = (y / 8) % 2 ? 0 : 8; x < SIZE; x += 16) rect(x, y, 2, 8, '#2d2a28')
      }
      // 城牆頂部垛口（齒狀女牆）
      rect(0, 0, SIZE, 8, '#383432')
      rect(1, 0, 7, 7, '#75706a'); rect(1, 0, 7, 2, '#928c84')
      rect(12, 0, 8, 7, '#75706a'); rect(12, 0, 8, 2, '#928c84')
      rect(24, 0, 7, 7, '#75706a'); rect(24, 0, 7, 2, '#928c84')
      rect(0, 8, SIZE, 2, '#23201e')
      speckle(px, r, ['#6b6661', '#45413e'], 0.08)
      return
    }

    case 'forest':
      drawGrassFloor(ctx, r)
      for (let i = 0; i < 4; i++) {
        const cx = 5 + Math.floor(r() * 20), cy = 6 + Math.floor(r() * 16)
        rect(cx - 5, cy + 2, 10, 6, '#1f3e19')
        rect(cx - 4, cy - 2, 8, 6, '#2f5a26')
        rect(cx - 2, cy - 4, 4, 3, '#437834')
        rect(cx - 1, cy + 7, 2, 4, '#4a3420')
      }
      return

    case 'water':
      fill('#235173')
      speckle(px, r, ['#1d4664', '#2a5f85'], 0.14)
      for (let y = 4 + (variant % 3) * 2; y < SIZE; y += 9) {
        const s = Math.floor(r() * 18)
        rect(s, y, 10, 2, '#64a2cc')
        rect((s + 10) % SIZE, y + 2, 4, 1, '#3d79a3')
      }
      return

    case 'bridge': {
      // 河面底色＋橫跨木石拱橋＋兩側石欄
      fill('#235173')
      rect(0, 3, SIZE, 26, '#8c6b45')
      // 兩側石砌護欄
      rect(0, 2, SIZE, 3, '#8e867c'); rect(0, 2, SIZE, 1, '#b3aba0')
      rect(0, 27, SIZE, 3, '#726b62'); rect(0, 29, SIZE, 1, '#4c4640')
      for (let x = 2; x < SIZE; x += 8) {
        rect(x, 1, 4, 4, '#a69e94')
        rect(x, 26, 4, 4, '#8e867c')
      }
      // 橋面木板紋路
      for (let x = 0; x < SIZE; x += 6) {
        rect(x, 5, 1, 22, '#5c4226')
        rect(x + 1, 5, 1, 22, '#9e7c54')
      }
      return
    }

    case 'cobble':
      fill('#6e604c')
      speckle(px, r, ['#61543f', '#7c6d56'], 0.28)
      for (let i = 0; i < 10; i++) {
        const x = Math.floor(r() * 27), y = Math.floor(r() * 27)
        rect(x, y, 4, 2, '#524638'); rect(x, y + 2, 4, 1, '#877761')
      }
      return

    case 'alley': {
      // 溫暖淺沙石／鵝卵石小巷（明亮暖色系，與冷灰深色城牆形成鮮明對比，一眼可辨可通行路徑）
      fill('#b3a080')
      speckle(px, r, ['#a39070', '#c4b292', '#998667'], 0.24)
      // 柔和的鵝卵石塊與陽光高光（不畫深黑磚縫，避免和城牆混淆）
      for (let y = 2; y < SIZE; y += 8) {
        const off = (y / 8) % 2 ? 4 : 0
        for (let x = off; x < SIZE; x += 10) {
          rect(x, y, 7, 5, '#c7b596')
          rect(x, y, 7, 1, '#d8c8ab')
          rect(x, y + 5, 7, 1, '#8f7d60')
          rect(x + 7, y, 1, 5, '#8f7d60')
        }
      }
      return
    }

    case 'plaza':
      drawPlazaFloor(ctx, r); return

    case 'grass':
      drawGrassFloor(ctx, r); return

    case 'tallgrass': {
      // 高草叢：一簇簇細長草葉，走過去會沙沙響
      drawGrassFloor(ctx, r)
      for (let i = 0; i < 9; i++) {
        const bx = 3 + Math.floor(r() * 26)
        const by = 6 + Math.floor(r() * 21)
        for (let k = 0; k < 4; k++) rect(bx + k, by, 1, 6 + Math.floor(r() * 5), k % 2 ? '#6f9c46' : '#548034')
        rect(bx, by + 7, 5, 2, '#3d632c')
      }
      return
    }

    case 'bush': {
      // 灌木叢：擋路的矮樹，帶幾顆紅果
      drawGrassFloor(ctx, r)
      rect(5, 25, 22, 3, '#223f1a')
      rect(6, 15, 20, 10, '#1d3a17')
      rect(7, 11, 18, 13, '#2a5220')
      rect(10, 8, 12, 11, '#38682a')
      rect(12, 10, 6, 5, '#4a7f37')
      rect(9, 19, 2, 2, '#a8443c')
      rect(19, 17, 2, 2, '#a8443c')
      rect(15, 22, 2, 2, '#8f3a34')
      return
    }

    case 'rock': {
      // 岩石：長了苔蘚的灰岩，繞不過去
      drawGrassFloor(ctx, r)
      rect(6, 22, 20, 5, '#3f4a3a')
      rect(5, 12, 22, 11, '#6d6b64')
      rect(7, 9, 16, 9, '#8b8981')
      rect(10, 11, 9, 5, '#a6a49b')
      rect(19, 15, 5, 5, '#55534d')
      rect(11, 20, 3, 2, '#5d7a4a')
      rect(23, 18, 2, 3, '#5d7a4a')
      return
    }

    case 'trail': {
      // 林間小徑：踩實的帶狀土路
      drawGrassFloor(ctx, r)
      rect(0, 11, SIZE, 10, '#6b5433')
      rect(0, 12, SIZE, 8, '#7d6440')
      rect(0, 13, SIZE, 2, '#8d744d')
      for (let i = 0; i < 10; i++) rect(Math.floor(r() * 30), 12 + Math.floor(r() * 8), 2, 1, '#5c4729')
      for (let i = 0; i < 6; i++) rect(Math.floor(r() * 30), 13 + Math.floor(r() * 7), 1, 1, '#9c8258')
      rect(0, 10, SIZE, 1, '#3d632c')
      rect(0, 21, SIZE, 1, '#3d632c')
      return
    }

    case 'tree': {
      drawGrassFloor(ctx, r)
      // 樹影
      rect(6, 22, 20, 7, '#27431d')
      // 樹幹
      rect(13, 18, 6, 10, '#5a3a20')
      rect(14, 18, 2, 9, '#744c2c')
      // 層次樹冠
      rect(5, 8, 22, 13, '#234c1d')
      rect(7, 4, 18, 14, '#2f6526')
      rect(9, 2, 14, 11, '#418033')
      rect(11, 4, 9, 5, '#599d43')
      // 小果實/亮葉點綴
      rect(10, 10, 2, 2, '#79ba58')
      rect(20, 8, 2, 2, '#79ba58')
      rect(16, 5, 2, 2, '#8ccf68')
      return
    }

    case 'fountain': {
      drawPlazaFloor(ctx, r)
      // 圓角白石噴泉外池
      rect(4, 5, 24, 22, '#6c665d')
      rect(5, 4, 22, 24, '#bfb8ac')
      rect(7, 6, 18, 20, '#d8d2c6')
      // 碧藍池水
      rect(8, 8, 16, 16, '#2e7ba8')
      rect(10, 10, 12, 12, '#4ba3d1')
      // 中央雕花石座與噴湧水花
      rect(13, 12, 6, 8, '#cfc9bc')
      rect(14, 9, 4, 6, '#e6e2d8')
      rect(15, 6, 2, 5, '#b8ecff')
      rect(12, 8, 3, 2, '#d8f6ff')
      rect(17, 8, 3, 2, '#d8f6ff')
      rect(11, 14, 2, 2, '#9ce2ff')
      rect(19, 15, 2, 2, '#9ce2ff')
      return
    }

    case 'well': {
      // 街角中世紀石砌水井＋小木屋頂
      fill('#6e604c'); speckle(px, r, ['#61543f', '#7c6d56'], 0.22)
      rect(6, 14, 20, 14, '#3a3531')
      rect(7, 15, 18, 12, '#878078')
      rect(9, 16, 14, 6, '#234c6b')
      rect(11, 17, 8, 3, '#4182b0')
      // 兩側木柱與小木頂
      rect(7, 6, 2, 12, '#5c3c20'); rect(23, 6, 2, 12, '#5c3c20')
      rect(4, 3, 24, 6, '#7a4526'); rect(5, 4, 22, 3, '#9e5d36')
      rect(14, 9, 4, 5, '#8c6036') // 吊水木桶
      return
    }

    case 'cart': {
      // 停在街邊的雙輪木貨車＋滿載麻布貨袋
      fill('#6e604c'); speckle(px, r, ['#61543f', '#7c6d56'], 0.22)
      rect(4, 18, 24, 9, '#00000044')
      // 車輪
      rect(7, 22, 5, 6, '#3b2414'); rect(8, 23, 3, 4, '#6e4728')
      rect(20, 22, 5, 6, '#3b2414'); rect(21, 23, 3, 4, '#6e4728')
      // 車身木框與車轅
      rect(2, 16, 4, 2, '#694323')
      rect(5, 11, 22, 12, '#4a2e18')
      rect(6, 12, 20, 10, '#7d522c')
      // 麻布貨袋與木桶
      rect(8, 8, 7, 7, '#d4c39c'); rect(9, 9, 5, 4, '#e6d7b3')
      rect(16, 9, 8, 6, '#b89a6a'); rect(17, 10, 6, 4, '#cfb382')
      return
    }

    case 'fence': {
      // 低矮石砌院牆＋綠藤花叢（分隔商鋪後院與生活區）
      fill('#6e604c'); speckle(px, r, ['#61543f', '#7c6d56'], 0.2)
      rect(0, 10, SIZE, 14, '#3d3834')
      rect(0, 11, SIZE, 11, '#78716a')
      rect(0, 11, SIZE, 3, '#9c958c')
      for (let x = 2; x < SIZE; x += 8) rect(x, 14, 1, 8, '#4f4a45')
      // 綠藤與小花點綴
      if (variant % 2 === 0) {
        rect(5, 12, 6, 5, '#3b6e2f'); rect(7, 13, 2, 2, '#f2c95a')
        rect(20, 13, 6, 5, '#3b6e2f'); rect(22, 14, 2, 2, '#e87a8a')
      }
      return
    }

    case 'stall': {
      // 庫滕堡風彩色條紋露天市集攤位（紅白／藍白條紋布棚＋鮮果麵包貨台）
      drawPlazaFloor(ctx, r)
      const [stripeA, stripeB] = variant % 2 === 0 ? ['#b8382c', '#f2e8d5'] : ['#325e94', '#f2e8d5']
      rect(2, 5, 28, 23, '#00000040')
      // 布棚條紋頂（上方 3..16）
      rect(2, 3, 28, 14, '#2a1d15')
      for (let x = 3; x < 29; x += 4) {
        rect(x, 4, 2, 12, stripeA)
        rect(x + 2, 4, 2, 12, stripeB)
      }
      rect(2, 15, 28, 2, '#00000044')
      // 木攤位與貨物（下方 17..27）
      rect(3, 17, 26, 10, '#5c3a1e')
      rect(4, 18, 24, 6, '#87572e')
      // 鮮果、麵包、布匹貨物色點
      rect(6, 19, 4, 4, '#d95340'); rect(12, 19, 5, 4, '#e6b84c'); rect(19, 19, 4, 4, '#5ea346'); rect(24, 19, 3, 4, '#c7b08a')
      return
    }

    case 'stable': {
      // 城市馬廄：木欄草料棚＋棕色駿馬
      fill('#735a3c'); speckle(px, r, ['#614b31', '#876b48'], 0.25)
      // 乾草鋪地
      rect(4, 14, 24, 14, '#bfa054')
      rect(6, 16, 10, 4, '#d6ba6d')
      // 北側木屋棚簷
      rect(1, 1, 30, 11, '#4f331c')
      rect(2, 2, 28, 8, '#855830')
      for (let x = 4; x < 28; x += 5) rect(x, 2, 1, 8, '#5c3a1e')
      // 柵欄中的棕色駿馬像素輪廓
      rect(10, 15, 11, 7, '#3b2110')
      rect(11, 16, 9, 5, '#7a4522') // 馬身
      rect(19, 12, 4, 7, '#7a4522') // 馬頸與頭
      rect(21, 12, 3, 3, '#5c3217')
      rect(18, 12, 2, 4, '#2b180c') // 鬃毛
      rect(11, 21, 2, 4, '#4f2c15'); rect(18, 21, 2, 4, '#4f2c15') // 馬腿
      // 前方木欄杆
      rect(2, 26, 28, 3, '#5c3a1e'); rect(4, 24, 3, 6, '#7a502c'); rect(25, 24, 3, 6, '#7a502c')
      return
    }

    case 'house': {
      // 中世紀溫馨民宅（多色屋頂變體＋白牆木樑＋窗門）
      const palettes: [string, string, string][] = [
        ['#8e4e3a', '#683627', '#ac6750'],
        ['#5f6a7a', '#434c59', '#788598'],
        ['#8a6d42', '#644d2d', '#a68757'],
        ['#7a4c5e', '#573443', '#966378'],
      ]
      const [a, b, c] = palettes[variant % palettes.length]!
      fill('#54483a')
      // 屋頂瓦片
      rect(2, 2, 28, 16, a)
      for (let y = 3; y < 18; y += 4) rect(2, y, 28, 1, b)
      for (let y = 4; y < 17; y += 4) for (let x = 3 + ((y / 4) % 2) * 3; x < 29; x += 6) rect(x, y, 2, 2, c)
      // 煙囪
      rect(22, 1, 5, 6, '#6e655d'); rect(23, 1, 3, 2, '#3a3430')
      // 下半牆體＋木樑＋門窗
      rect(3, 18, 26, 12, '#d3c29c')
      rect(3, 18, 26, 2, '#00000044')
      rect(3, 18, 2, 12, '#6b4c2e'); rect(27, 18, 2, 12, '#6b4c2e')
      // 小木門
      rect(13, 21, 6, 9, '#573a21'); rect(17, 25, 1, 2, '#e2be62')
      // 兩扇暖光窗戶
      rect(6, 22, 4, 4, '#5a3f24'); rect(7, 23, 2, 2, '#f2d374')
      rect(22, 22, 4, 4, '#5a3f24'); rect(23, 23, 2, 2, '#f2d374')
      return
    }

    case 'stone':
      fill('#4d4947')
      speckle(px, r, ['#413d3b', '#5a5552'], 0.26)
      rect(0, 15 + (variant % 2), SIZE, 2, '#383432')
      rect(15 + (variant % 3), 0, 2, SIZE, '#383432')
      return

    case 'dirt':
      fill('#7a6040'); speckle(px, r, ['#6a5236', '#8a6e4c'], 0.28); return

    case 'wood':
      drawWoodFloor(ctx, r, variant); return

    case 'carpet': {
      drawWoodFloor(ctx, r, variant)
      // 華麗酒館/客房暖紅鑲金邊地毯
      rect(2, 0, 28, SIZE, '#7d242a')
      rect(4, 0, 24, SIZE, '#962e35')
      rect(4, 0, 2, SIZE, '#d6ad58')
      rect(26, 0, 2, SIZE, '#d6ad58')
      // 中央菱紋
      rect(14, 6, 4, 4, '#b84249'); rect(15, 7, 2, 2, '#e2bf6a')
      rect(14, 22, 4, 4, '#b84249'); rect(15, 23, 2, 2, '#e2bf6a')
      return
    }

    case 'counter': {
      // 酒館實木長吧台（帶光澤桌面＋啤酒杯＋酒瓶）
      drawWoodFloor(ctx, r, variant)
      rect(0, 5, SIZE, 22, '#3a2212')
      rect(0, 6, SIZE, 18, '#6e4223')
      rect(0, 6, SIZE, 4, '#8d5932')
      rect(0, 22, SIZE, 4, '#4b2d18')
      // 吧台飾條
      for (let x = 4; x < SIZE; x += 8) rect(x, 23, 4, 2, '#694022')
      // 銅杯與酒瓶點綴
      if (variant % 2 === 0) {
        rect(6, 10, 4, 5, '#d6a84c'); rect(7, 9, 2, 2, '#fff2cf')
        rect(20, 8, 4, 8, '#2f6a3a'); rect(21, 6, 2, 3, '#c8b080')
      } else {
        rect(12, 9, 4, 6, '#d6a84c'); rect(13, 8, 2, 2, '#fff2cf')
        rect(22, 11, 5, 4, '#9c5a30')
      }
      return
    }

    case 'table': {
      // 頂視角橡木酒桌＋兩側長凳＋酒杯燭台
      drawWoodFloor(ctx, r, variant)
      // 陰影
      rect(4, 8, 24, 20, '#00000044')
      // 左右兩張木凳
      rect(2, 10, 4, 12, '#613c1f'); rect(3, 11, 2, 10, '#855630')
      rect(26, 10, 4, 12, '#613c1f'); rect(27, 11, 2, 10, '#855630')
      // 桌面
      rect(6, 6, 20, 19, '#3e2413')
      rect(7, 7, 18, 16, '#8b572f')
      rect(7, 7, 18, 3, '#a46c3f')
      rect(7, 14, 18, 1, '#6b4122')
      // 桌腳
      rect(8, 23, 3, 4, '#472a16'); rect(21, 23, 3, 4, '#472a16')
      // 桌上麥酒杯與小蠟燭
      rect(10, 10, 3, 4, '#d9ab4e'); rect(11, 9, 2, 1, '#fff3d4')
      rect(19, 15, 3, 4, '#d9ab4e'); rect(20, 14, 2, 1, '#fff3d4')
      rect(15, 11, 2, 3, '#f0e6cc'); rect(15, 9, 2, 2, '#ffbf40')
      return
    }

    case 'barrel': {
      // 橡木大酒桶（帶深色鐵箍與頂面木紋）
      drawWoodFloor(ctx, r, variant)
      rect(5, 22, 22, 7, '#00000044')
      // 左後小桶
      rect(4, 6, 13, 17, '#4c2c16')
      rect(5, 7, 11, 15, '#7e4d28')
      rect(5, 10, 11, 2, '#3a3b40'); rect(5, 17, 11, 2, '#3a3b40')
      rect(6, 6, 9, 3, '#9a6539')
      // 右前主桶
      rect(13, 10, 15, 18, '#3f2411')
      rect(14, 11, 13, 16, '#8b552c')
      rect(17, 11, 2, 16, '#a36a3c')
      rect(14, 14, 13, 2, '#35373c'); rect(14, 22, 13, 2, '#35373c')
      rect(15, 10, 11, 3, '#ad7546')
      return
    }

    case 'fireplace': {
      // 石砌暖爐＋跳動橙紅火焰＋暖光
      drawWoodFloor(ctx, r, variant)
      // 地板暖光溢散
      rect(4, 22, 24, 9, '#ff993338')
      rect(8, 24, 16, 6, '#ffcc5544')
      // 石砌壁爐主體
      rect(2, 2, 28, 22, '#4a4643')
      rect(3, 3, 26, 20, '#6a645f')
      rect(2, 2, 28, 4, '#8b847d')
      rect(4, 8, 6, 14, '#5a5550'); rect(22, 8, 6, 14, '#5a5550')
      // 黑色爐膛與燃燒木柴
      rect(9, 10, 14, 12, '#1c1512')
      rect(11, 19, 10, 3, '#57311a')
      // 火焰層次
      rect(11, 14, 10, 6, '#e0481e')
      rect(12, 12, 8, 6, '#f78a22')
      rect(14, 13, 4, 4, '#ffe169')
      rect(15, 11, 2, 2, '#fff3b0')
      return
    }

    case 'shelf': {
      // 擺滿酒瓶與書卷的實木貨架／酒櫃
      drawWoodFloor(ctx, r, variant)
      rect(2, 2, 28, 26, '#3b2313')
      rect(4, 4, 24, 22, '#5d381e')
      // 三層架板
      rect(4, 11, 24, 2, '#7d4f2b')
      rect(4, 19, 24, 2, '#7d4f2b')
      // 第一層：酒瓶與藥瓶
      rect(6, 5, 3, 6, '#398048'); rect(10, 6, 3, 5, '#b83c3c'); rect(15, 5, 3, 6, '#d9a441'); rect(20, 6, 4, 5, '#4674a6')
      // 第二層：書冊與瓷罐
      rect(6, 13, 3, 6, '#8f3333'); rect(9, 14, 3, 5, '#3b5c8a'); rect(13, 13, 3, 6, '#c4963d'); rect(19, 14, 6, 5, '#c7b89c')
      // 第三層：酒桶小罐
      rect(6, 21, 5, 5, '#9e6b3c'); rect(14, 21, 5, 5, '#8c5a2e'); rect(21, 21, 5, 5, '#6e4522')
      return
    }

    case 'bed': {
      // 二樓獨立客房的精緻木床（雪白軟枕＋暖紅／寶藍棉被）
      drawWoodFloor(ctx, r, variant)
      const [quilt, quiltDark, quiltHi] = variant % 2 === 0
        ? ['#a83238', '#7d2026', '#c7484f']
        : ['#345c8a', '#234063', '#4b79ad']
      // 床影
      rect(5, 4, 23, 26, '#00000044')
      // 橡木床框與床頭板
      rect(5, 2, 22, 27, '#4a2c16')
      rect(6, 3, 20, 4, '#7d4f2a')
      // 雪白床單與枕頭
      rect(7, 7, 18, 20, '#ebe3d3')
      rect(9, 8, 14, 5, '#ffffff')
      rect(10, 12, 12, 1, '#d1c7b6')
      // 折邊棉被
      rect(7, 14, 18, 13, quilt)
      rect(7, 14, 18, 2, '#f5efe2')
      rect(7, 24, 18, 3, quiltDark)
      rect(9, 17, 14, 2, quiltHi)
      // 床尾木欄
      rect(6, 27, 20, 2, '#694021')
      return
    }

    case 'nightstand': {
      // 客房床頭櫃與暖光蠟燭
      drawWoodFloor(ctx, r, variant)
      rect(7, 9, 18, 18, '#00000044')
      rect(7, 7, 18, 18, '#422714')
      rect(8, 8, 16, 15, '#7c4e29')
      rect(8, 8, 16, 4, '#9a6539')
      // 抽屜與銅把手
      rect(10, 14, 12, 3, '#613b1e'); rect(15, 15, 2, 1, '#e5c15d')
      rect(10, 19, 12, 3, '#613b1e'); rect(15, 20, 2, 1, '#e5c15d')
      // 桌上小燭台與微光
      rect(14, 5, 4, 5, '#f2e8cf')
      rect(15, 2, 2, 3, '#ffd24d')
      rect(13, 3, 6, 4, '#ffbe3344')
      return
    }

    case 'crate': {
      // 透明底疊加：堆疊的加固木貨箱（適用室內木地板與室外街道／小巷）
      rect(4, 24, 24, 6, 'rgba(0,0,0,0.34)')
      // 下方主箱
      rect(4, 10, 18, 18, '#3b2412')
      rect(5, 11, 16, 16, '#9c6e3c')
      rect(6, 12, 14, 3, '#b5844d')
      rect(6, 15, 14, 1, '#6e4922')
      rect(6, 20, 14, 1, '#6e4922')
      // 對角加固木條與釘頭
      for (let i = 0; i < 12; i++) rect(6 + i, 13 + i, 2, 2, '#7d5429')
      rect(6, 12, 2, 2, '#3a3530'); rect(18, 12, 2, 2, '#3a3530')
      rect(6, 24, 2, 2, '#3a3530'); rect(18, 24, 2, 2, '#3a3530')
      // 右上側小貨箱（層次感）
      rect(16, 5, 12, 13, '#3b2412')
      rect(17, 6, 10, 11, '#ad7b44')
      rect(18, 7, 8, 2, '#c7955c')
      rect(18, 11, 8, 1, '#754e25')
      rect(18, 14, 8, 1, '#754e25')
      return
    }

    case 'archery_target': {
      // 透明底疊加：演武場紅白同心圓稻草箭靶＋三腳木架＋插著的羽箭
      rect(6, 25, 20, 5, 'rgba(0,0,0,0.34)')
      // 三腳木支架
      rect(9, 18, 3, 10, '#59371b')
      rect(20, 18, 3, 10, '#59371b')
      rect(15, 20, 2, 7, '#432813')
      // 圓形草靶本體（外框稻草 → 白環 → 紅環 → 紅靶心）
      rect(8, 5, 16, 16, '#362210')
      rect(9, 6, 14, 14, '#cbb06e')
      rect(10, 7, 12, 12, '#efe7d2')
      rect(12, 9, 8, 8, '#c6382b')
      rect(14, 11, 4, 4, '#f5eedc')
      rect(15, 12, 2, 2, '#b82419')
      // 斜插在靶面上的兩支羽箭（依變體略微偏移）
      const ax = variant % 2 === 0 ? 15 : 13
      rect(ax, 12, 5, 1, '#5e4326'); rect(ax + 4, 10, 3, 2, '#e8e2d0')
      rect(11, 15, 4, 1, '#5e4326'); rect(9, 14, 2, 2, '#d65c4a')
      return
    }

    case 'scarecrow': {
      // 透明底疊加：校場練武草人／劈砍假人（十字木樁＋乾草軀幹＋破鐵盔與木盾）
      rect(7, 25, 18, 5, 'rgba(0,0,0,0.34)')
      // 十字立柱與底座
      rect(14, 4, 4, 24, '#5e3c1f')
      rect(15, 5, 2, 22, '#7d522c')
      rect(4, 12, 24, 3, '#5e3c1f')
      rect(5, 13, 22, 1, '#855931')
      // 乾草綁成的圓頭與軀幹（帶麻繩與刀劍劈痕）
      rect(12, 4, 8, 7, '#a8843e')
      rect(13, 5, 6, 5, '#d6b462')
      // 破舊鐵盔或草帽
      rect(11, 3, 10, 3, variant % 2 === 0 ? '#5c6470' : '#8a6932')
      rect(12, 2, 8, 2, variant % 2 === 0 ? '#7d8794' : '#b58d47')
      // 稻草胸腹與綁帶
      rect(10, 11, 12, 11, '#b89448')
      rect(11, 12, 10, 9, '#d8b766')
      rect(10, 15, 12, 2, '#694726')
      rect(13, 13, 6, 1, '#7a5926') // 劈砍痕
      // 橫木兩端散出的稻草束
      rect(3, 11, 3, 5, '#d1af5e')
      rect(26, 11, 3, 5, '#d1af5e')
      // 左手掛著練習破木盾
      rect(5, 14, 5, 6, '#4f331b')
      rect(6, 15, 3, 4, '#7c532e')
      return
    }

    case 'weapon_rack': {
      // 透明底疊加：灰石堡守軍武器架（厚木架＋寒光長劍、長矛與長弓，極易辨識）
      rect(3, 24, 26, 5, 'rgba(0,0,0,0.38)')
      // 木支架兩側立柱與橫樑
      rect(4, 7, 3, 20, '#4f2f16'); rect(5, 8, 1, 18, '#7a4d28')
      rect(25, 7, 3, 20, '#4f2f16'); rect(26, 8, 1, 18, '#7a4d28')
      rect(4, 11, 24, 3, '#633c1e'); rect(5, 12, 22, 1, '#8c5a30')
      rect(4, 21, 24, 3, '#633c1e'); rect(5, 22, 22, 1, '#8c5a30')
      // 寒光長劍（左）
      rect(9, 4, 2, 18, '#c8d4e0'); rect(9, 4, 1, 16, '#eef5fc')
      rect(7, 17, 6, 2, '#cfa048'); rect(9, 19, 2, 4, '#472a15')
      // 長矛（中）
      rect(15, 3, 2, 22, '#6b4724')
      rect(14, 2, 4, 5, '#b8c4d0'); rect(15, 1, 2, 4, '#eef5fc')
      // 橡木長弓（右）
      rect(21, 6, 2, 16, '#8f5d2c')
      rect(20, 8, 1, 12, '#d8cfb8') // 弓弦
      rect(22, 12, 2, 3, '#cfa048')
      return
    }

    case 'watch_tower': {
      // 灰石堡東側守望塔：厚重深灰石磚高塔＋頂部鋸齒城垛＋箭孔＋紅白灰石紋章旗幟點綴
      rect(0, 0, 32, 32, '#2d3138')
      // 頂部城垛齒口（上方立體壓頂）
      rect(0, 0, 32, 7, '#4c525e')
      rect(0, 0, 7, 5, '#68707e'); rect(1, 1, 5, 2, '#8690a0')
      rect(11, 0, 10, 5, '#68707e'); rect(12, 1, 8, 2, '#8690a0')
      rect(25, 0, 7, 5, '#68707e'); rect(26, 1, 5, 2, '#8690a0')
      rect(7, 0, 4, 5, '#1e2127')
      rect(21, 0, 4, 5, '#1e2127')
      rect(0, 6, 32, 2, '#23272e')
      // 交錯厚石磚牆身
      for (let row = 0; row < 4; row++) {
        const y = 8 + row * 6
        const shift = (row % 2) * 5
        for (let col = -1; col < 4; col++) {
          const x = col * 10 + shift
          rect(x + 1, y + 1, 8, 4, (row + col + variant) % 2 === 0 ? '#505662' : '#454b56')
          rect(x + 1, y + 1, 8, 1, '#687080')
        }
      }
      // 中央深邃箭孔（射擊狹縫）
      rect(14, 12, 4, 12, '#13161c')
      rect(13, 16, 6, 3, '#13161c')
      rect(15, 13, 2, 10, '#090b0f')
      // 底部厚石基座與橫鐵箍
      rect(0, 26, 32, 2, '#2c3038')
      rect(0, 28, 32, 4, '#393e48')
      return
    }

    case 'tower_door': {
      // 守望塔拱形地下入口門：灰石拱框＋鐵釘橡木大門＋門頂微光與暗石階
      rect(0, 0, 32, 32, '#3a3f4a')
      // 外圈石磚門框
      rect(2, 2, 28, 28, '#535a68')
      rect(4, 4, 24, 26, '#262930')
      // 拱形厚橡木門板
      rect(7, 6, 18, 22, '#4a2e18')
      rect(9, 4, 14, 4, '#4a2e18')
      rect(8, 7, 16, 20, '#6b4222')
      rect(10, 5, 12, 3, '#6b4222')
      // 豎木板縫與包鐵橫箍
      rect(12, 6, 1, 21, '#3b2210')
      rect(16, 5, 1, 22, '#3b2210')
      rect(20, 6, 1, 21, '#3b2210')
      rect(7, 11, 18, 2, '#2e333c')
      rect(7, 21, 18, 2, '#2e333c')
      // 黃銅門環與門側小壁燈火光
      rect(19, 15, 3, 3, '#d9a441')
      rect(20, 16, 1, 1, '#fff0b0')
      rect(3, 10, 3, 4, '#ff9c38'); rect(4, 11, 1, 2, '#fff2a6')
      rect(26, 10, 3, 4, '#ff9c38'); rect(27, 11, 1, 2, '#fff2a6')
      // 門前下行石階
      rect(6, 27, 20, 2, '#7c8492')
      rect(5, 29, 22, 3, '#5c6370')
      return
    }

    case 'torch_wall': {
      // 地牢火把石壁：陰冷青灰地牢磚牆＋鐵製壁托＋搖曳暖橙火焰與光暈
      rect(0, 0, 32, 32, '#23262e')
      // 磚縫與石塊
      for (let row = 0; row < 4; row++) {
        const y = row * 8
        const shift = (row % 2) * 6
        for (let col = -1; col < 4; col++) {
          const x = col * 11 + shift
          rect(x + 1, y + 1, 9, 6, (row + col + variant) % 2 === 0 ? '#363b47' : '#2f3440')
          rect(x + 1, y + 1, 9, 1, '#464d5c')
        }
      }
      // 牆面暖光暈
      rect(7, 4, 18, 18, 'rgba(255, 148, 48, 0.20)')
      rect(10, 6, 12, 12, 'rgba(255, 194, 82, 0.24)')
      // 鍛鐵壁托與木火把柄
      rect(13, 17, 6, 2, '#1a1c22')
      rect(15, 13, 2, 11, '#5a3a1e')
      rect(14, 12, 4, 3, '#332316')
      // 跳動火焰（依變體略偏）
      const fx = variant % 2 === 0 ? 13 : 14
      rect(fx, 6, 5, 7, '#e85a1c')
      rect(fx + 1, 5, 3, 6, '#ff9d2e')
      rect(fx + 1, 7, 2, 4, '#fff2a6')
      return
    }

    case 'cell_bars': {
      // 透明底疊加：地牢粗鐵柵欄（阻擋行走但能清晰看到牢內石磚與寶箱）
      rect(0, 25, 32, 5, 'rgba(0,0,0,0.42)')
      // 底部石門檻
      rect(0, 23, 32, 4, '#3e434f')
      rect(0, 23, 32, 1, '#616878')
      // 上下鍛鐵橫樑
      rect(0, 4, 32, 3, '#1f232a'); rect(0, 4, 32, 1, '#555d6d')
      rect(0, 15, 32, 2, '#1f232a'); rect(0, 15, 32, 1, '#4b5261')
      // 5 根粗鐵豎欄杆（含金屬高光與鏽斑）
      for (const bx of [3, 9, 15, 21, 27]) {
        rect(bx, 2, 3, 23, '#1a1d24')
        rect(bx + 1, 2, 1, 22, '#646e80')
        if ((bx + variant) % 3 === 0) rect(bx, 18, 2, 3, '#6e3f27') // 鏽跡
      }
      return
    }

    case 'cell_gate': {
      // 透明底疊加：半敞開的地牢鐵柵門（可通行進入牢房拿寶箱）
      rect(0, 24, 32, 4, 'rgba(0,0,0,0.28)')
      // 石質左右門柱與門檻
      rect(0, 2, 4, 24, '#383d48'); rect(1, 3, 2, 22, '#5c6475')
      rect(28, 2, 4, 24, '#383d48'); rect(29, 3, 2, 22, '#5c6475')
      rect(0, 23, 32, 3, 'rgba(54, 59, 71, 0.72)')
      // 門頂橫楣
      rect(0, 2, 32, 3, '#22262e'); rect(1, 2, 30, 1, '#565f70')
      // 向左半開的鐵柵門扇（右側敞開寬敞通道）
      rect(4, 4, 9, 20, 'rgba(20, 23, 30, 0.35)')
      rect(4, 5, 9, 2, '#22262e')
      rect(4, 15, 9, 2, '#22262e')
      rect(5, 4, 2, 20, '#20242c'); rect(6, 4, 1, 19, '#697488')
      rect(9, 4, 2, 20, '#20242c'); rect(10, 4, 1, 19, '#697488')
      // 掛著斷開鐵鎖的門框右側
      rect(26, 13, 2, 4, '#b88c3e')
      return
    }

    case 'plant': {
      // 透明底疊加：陶土花盆＋茂盛綠植與點綴小花
      rect(8, 25, 16, 5, 'rgba(0,0,0,0.30)')
      // 陶土盆身
      rect(9, 17, 14, 11, '#5c2d19')
      rect(10, 18, 12, 9, '#9e4f2c')
      rect(8, 15, 16, 4, '#6e341c')
      rect(9, 16, 14, 2, '#c26940')
      rect(11, 20, 3, 6, '#b86239')
      // 綠葉冠層
      rect(6, 8, 20, 9, '#1f4f22')
      rect(8, 5, 16, 10, '#2e6f31')
      rect(10, 3, 12, 8, '#449444')
      rect(12, 5, 6, 4, '#63b55a')
      // 小花朵（依變體微調顏色）
      const flower = variant % 2 === 0 ? '#f2798f' : '#f5cf5b'
      rect(9, 8, 3, 3, flower); rect(10, 9, 1, 1, '#fff3c4')
      rect(19, 6, 3, 3, flower); rect(20, 7, 1, 1, '#fff3c4')
      rect(15, 10, 3, 2, '#ffe082')
      return
    }

    case 'chest': {
      // 透明底疊加：鑲金包鐵橡木寶箱（明亮金邊與鎖扣，一眼可發現）
      rect(4, 23, 24, 6, 'rgba(0,0,0,0.38)')
      // 外框輪廓
      rect(4, 8, 24, 18, '#26170b')
      // 拱形箱蓋
      rect(5, 9, 22, 7, '#8c5324')
      rect(6, 9, 20, 2, '#b8763a')
      rect(5, 15, 22, 2, '#3d220e')
      // 箱身木板
      rect(5, 17, 22, 8, '#73411b')
      rect(5, 20, 22, 1, '#542e12')
      // 耀眼金色包邊與豎帶
      rect(5, 9, 3, 16, '#d4a337'); rect(6, 9, 1, 16, '#ffe27a')
      rect(24, 9, 3, 16, '#d4a337'); rect(25, 9, 1, 16, '#ffe27a')
      rect(5, 14, 22, 2, '#d4a337'); rect(6, 14, 20, 1, '#ffe27a')
      // 中央金鎖扣與鑰匙孔
      rect(13, 13, 6, 6, '#8a6214')
      rect(14, 14, 4, 4, '#ffd95e')
      rect(15, 15, 2, 2, '#2b1b0a')
      // 角落閃亮星芒
      rect(25, 5, 2, 2, '#fff5b8')
      rect(26, 4, 1, 4, '#ffe27a')
      rect(24, 6, 4, 1, '#ffe27a')
      return
    }

    case 'board': {
      // 透明底疊加：冒險者公會木製委託公告欄（橡木雙柱、小木檐、軟木板與釘滿紅蠟封的羊皮紙懸賞令）
      rect(4, 25, 24, 5, 'rgba(0,0,0,0.34)')
      // 雙側橡木立柱
      rect(5, 8, 3, 20, '#3b2210'); rect(6, 9, 1, 18, '#6e4220')
      rect(24, 8, 3, 20, '#3b2210'); rect(25, 9, 1, 18, '#6e4220')
      // 頂部小木檐
      rect(2, 4, 28, 5, '#3a2210')
      rect(3, 5, 26, 3, '#8a5529')
      rect(4, 5, 24, 1, '#b37640')
      // 公告木板外框與軟木底面
      rect(4, 9, 24, 15, '#472a14')
      rect(6, 10, 20, 12, '#996a3a')
      rect(6, 10, 20, 1, '#754d25')
      // 四張釘在板上的羊皮紙委託單與紅蠟封釘
      rect(7, 11, 5, 6, '#f2e4be'); rect(9, 11, 1, 1, '#c9382c'); rect(8, 13, 3, 1, '#8c7250'); rect(8, 15, 3, 1, '#8c7250')
      rect(13, 11, 6, 7, '#f7eccb'); rect(15, 11, 2, 1, '#c9382c'); rect(14, 13, 4, 1, '#7a5f3e'); rect(14, 15, 4, 1, '#7a5f3e'); rect(14, 16, 2, 1, '#c9382c')
      rect(20, 11, 5, 5, '#ebd8ad'); rect(22, 11, 1, 1, '#c9382c'); rect(21, 13, 3, 1, '#8c7250')
      rect(8, 18, 6, 4, '#f0dfb4'); rect(10, 18, 1, 1, '#d4a337'); rect(9, 20, 4, 1, '#8c7250')
      rect(17, 17, 7, 5, '#f5e7c1'); rect(20, 17, 1, 1, '#c9382c'); rect(18, 19, 5, 1, '#7a5f3e'); rect(18, 21, 3, 1, '#7a5f3e')
      return
    }

    case 'pillar': {
      // 透明底疊加：厚重立體石柱（頂視圓方柱體、裂紋與底部投影）
      rect(5, 23, 22, 7, 'rgba(0,0,0,0.42)')
      // 柱基
      rect(6, 18, 20, 10, '#4a4744')
      rect(7, 19, 18, 8, '#66615c')
      // 柱身
      rect(8, 8, 16, 14, '#7d7770')
      rect(9, 8, 5, 14, '#9a938b')
      rect(19, 8, 4, 14, '#59544e')
      // 柱頂石蓋與裂紋
      rect(6, 4, 20, 7, '#a8a196')
      rect(7, 5, 18, 4, '#c2bbb0')
      rect(8, 10, 16, 1, '#4c4844')
      rect(13, 13, 2, 4, '#4c4844')
      return
    }

    case 'puddle': {
      // 透明底疊加：泥沼／淺灘困難地形（深棕藍泥水、亮水紋與幾簇小苔草）
      rect(4, 10, 24, 13, 'rgba(34, 62, 74, 0.72)')
      rect(7, 7, 18, 18, 'rgba(34, 62, 74, 0.72)')
      rect(6, 11, 20, 10, 'rgba(54, 96, 110, 0.65)')
      rect(9, 13, 7, 2, 'rgba(138, 196, 212, 0.6)')
      rect(17, 18, 6, 2, 'rgba(138, 196, 212, 0.55)')
      rect(5, 9, 2, 3, '#4f6d34'); rect(24, 19, 2, 3, '#4f6d34')
      return
    }

    case 'sand': {
      // 沙漠與角斗場暖金沙地
      fill('#bfa16a')
      for (let y = 4; y < SIZE; y += 8) {
        const off = (variant * 5 + y) % 10
        rect(off, y, 14, 2, '#cfb37c')
        rect((off + 16) % SIZE, y + 3, 10, 2, '#a98b55')
      }
      speckle(px, r, ['#d9be89', '#9d804c', '#b3955f'], 0.16)
      return
    }

    case 'snow': {
      // 霜雪凍土底面
      fill('#cfdbe3')
      for (let i = 0; i < 6; i++) {
        rect(Math.floor(r() * 24), Math.floor(r() * 24), 6, 3, r() < 0.5 ? '#e4eef5' : '#b2c4d1')
      }
      speckle(px, r, ['#eef6fc', '#9eb4c4', '#dce8f0'], 0.14)
      return
    }

    case 'snow_tree': {
      // 透明底疊加：覆雪松樹（高障礙）
      rect(6, 23, 20, 6, 'rgba(20,34,46,0.38)')
      rect(13, 19, 6, 9, '#573c25')
      rect(6, 13, 20, 8, '#284a3e')
      rect(8, 8, 16, 7, '#345e4f')
      rect(11, 3, 10, 6, '#417360')
      // 覆雪頂冠
      rect(11, 3, 10, 3, '#e8f3fa')
      rect(8, 8, 16, 2, '#dcebf5')
      rect(6, 13, 20, 2, '#cfe2ef')
      return
    }

    case 'grave_ground': {
      // 陰鬱青灰墓地荒土與枯草
      fill('#3f4844')
      speckle(px, r, ['#333b38', '#4b5651', '#586259'], 0.24)
      for (let i = 0; i < 6; i++) {
        const gx = Math.floor(r() * 28), gy = Math.floor(r() * 28)
        rect(gx, gy, 2, 3, '#5d6b54')
      }
      return
    }

    case 'tombstone': {
      // 殘破古墓石碑（半掩體）
      fill('#3f4844')
      speckle(px, r, ['#333b38', '#4b5651'], 0.16)
      rect(7, 23, 18, 5, '#272d2a')
      rect(9, 10, 14, 15, '#7e8684')
      rect(11, 7, 10, 4, '#959d9b')
      rect(10, 10, 2, 14, '#a8b0ae')
      rect(21, 12, 2, 12, '#5a6160')
      // 刻痕與苔蘚
      rect(13, 13, 6, 1, '#4c5251')
      rect(14, 16, 5, 1, '#4c5251')
      rect(9, 21, 4, 3, '#4c6648')
      return
    }

    case 'dead_tree': {
      // 扭曲枯木（墓地高障礙）
      fill('#3f4844')
      speckle(px, r, ['#333b38', '#4b5651'], 0.16)
      rect(7, 24, 18, 5, '#232826')
      rect(13, 12, 6, 15, '#4b3d35')
      rect(14, 12, 2, 15, '#635247')
      // 枯枝向兩側伸展
      rect(6, 7, 8, 3, '#4b3d35')
      rect(4, 4, 4, 4, '#3d312b')
      rect(18, 9, 8, 3, '#4b3d35')
      rect(23, 5, 4, 5, '#3d312b')
      rect(12, 5, 3, 8, '#5a4a40')
      return
    }

    case 'castle_floor': {
      // 古堡深灰雕花石磚地
      fill('#545861')
      for (let y = 0; y < SIZE; y += 8) {
        rect(0, y, SIZE, 1, '#393c44')
        const off = (y / 8) % 2 ? 8 : 0
        for (let x = off; x < SIZE; x += 16) {
          rect(x, y, 1, 8, '#393c44')
          rect(x + 2, y + 2, 12, 2, '#656a75')
        }
      }
      speckle(px, r, ['#484c55', '#6e7380'], 0.14)
      return
    }

    case 'battlement': {
      // 古堡殘垣垛口／厚石防禦牆（高障礙）
      fill('#3c4048')
      rect(2, 4, 28, 24, '#6a707c')
      rect(2, 4, 28, 3, '#8b92a0')
      rect(2, 25, 28, 3, '#2d3038')
      // 頂部垛口
      rect(3, 2, 7, 6, '#9ba2b0')
      rect(13, 2, 7, 6, '#9ba2b0')
      rect(23, 2, 6, 6, '#9ba2b0')
      for (let y = 11; y < 25; y += 6) {
        rect(2, y, 28, 1, '#414650')
      }
      return
    }

    case 'ash_ground': {
      // 火山黑焦灰地與暗紅熔裂
      fill('#332c2c')
      speckle(px, r, ['#262020', '#453b3a', '#524442'], 0.25)
      // 微弱暗紅熔岩裂紋
      const rx = 5 + (variant * 6) % 16
      const ry = 8 + (variant * 5) % 14
      rect(rx, ry, 7, 2, '#a83c1c')
      rect(rx + 2, ry, 3, 1, '#e86f28')
      return
    }

    case 'lava_pool': {
      // 熾熱流動岩漿池（困難地形／炙熱危地）
      fill('#9c2810')
      rect(2, 4, 28, 24, '#c94314')
      for (let y = 5 + (variant % 3) * 2; y < SIZE - 4; y += 8) {
        const sx = Math.floor(r() * 14) + 2
        rect(sx, y, 12, 3, '#f28b24')
        rect(sx + 3, y + 1, 6, 1, '#ffe066')
      }
      speckle(px, r, ['#7a1d0a', '#e36414'], 0.16)
      return
    }

    case 'obsidian_rock': {
      // 黑曜岩熔柱（火山高障礙）
      fill('#332c2c')
      rect(6, 24, 20, 5, '#191416')
      rect(7, 8, 18, 18, '#231f29')
      rect(9, 4, 14, 10, '#342e3e')
      rect(11, 6, 4, 14, '#504761')
      // 熔岩脈絡
      rect(16, 13, 2, 9, '#d94d1a')
      rect(17, 16, 1, 4, '#ffae38')
      return
    }

    case 'swamp_ground': {
      // 腐沼幽綠濕苔泥地
      fill('#384d34')
      speckle(px, r, ['#2b3d28', '#465e3d', '#50663b'], 0.26)
      for (let i = 0; i < 6; i++) {
        rect(Math.floor(r() * 28), Math.floor(r() * 28), 3, 2, '#2d4736')
      }
      return
    }

    case 'bog_mire': {
      // 冒泡毒沼泥潭（困難地形）
      fill('#2a3f2d')
      rect(3, 5, 26, 22, '#355233')
      rect(6, 8, 20, 16, '#436939')
      // 毒氣氣泡
      const bx = 8 + (variant * 5) % 12
      const by = 10 + (variant * 4) % 10
      rect(bx, by, 4, 4, '#7ac752')
      rect(bx + 1, by + 1, 2, 1, '#c8f59a')
      rect(20 - (variant * 3) % 8, 18, 3, 3, '#69b347')
      return
    }

    case 'rot_stump': {
      // 腐朽樹樁與螢光毒蕈（沼澤掩體）
      fill('#384d34')
      speckle(px, r, ['#2b3d28', '#465e3d'], 0.16)
      rect(6, 22, 20, 6, '#233020')
      rect(7, 11, 18, 13, '#57432e')
      rect(9, 10, 14, 5, '#735a3f')
      rect(11, 11, 10, 3, '#4a3623')
      // 螢光毒蘑菇
      rect(18, 17, 6, 4, '#8d4ec4')
      rect(19, 16, 4, 2, '#c084f5')
      rect(20, 21, 2, 3, '#d6c8a8')
      rect(9, 20, 4, 3, '#6cc45a')
      return
    }

    default: {
      // 建築功能格的彩色屋頂（上面瓦片、下面牆與門窗）
      const roof: Record<string, [string, string, string]> = {
        roof_red: ['#a04a32', '#7a3422', '#c06a4a'], roof_blue: ['#3d5f8a', '#2a4466', '#5a80aa'],
        roof_brown: ['#7a5a2e', '#5a3f1e', '#9a7a44'], roof_purple: ['#5e4280', '#422c5e', '#7e60a0'],
        roof_green: ['#3f6a3a', '#2c4c28', '#5a8a50'], roof_gold: ['#a8823a', '#7a5c22', '#d0aa5a'],
      }
      const [a, b, c] = roof[kind] ?? roof.roof_brown!
      fill(a)
      for (let y = 0; y < 22; y += 6) rect(0, y, SIZE, 2, b)
      for (let y = 2; y < 22; y += 6) for (let x = ((y / 6) % 2) * 4; x < SIZE; x += 8) rect(x, y, 2, 2, c)
      rect(0, 22, SIZE, 10, '#c9b48a'); rect(0, 22, SIZE, 2, '#00000055')
      rect(12, 24, 8, 8, '#4a3420')
      rect(4, 24, 4, 4, '#e8c860'); rect(24, 24, 4, 4, '#e8c860')
    }
  }
}

export type TileTheme = 'dawnlight' | 'rivervale' | 'soriel' | 'silvermoon' | 'albena' | 'tidehaven' | 'coast_ferry' | 'coral_bay' | 'rhineburg'

/** 晨光城專屬白石與日輪紋理；只改畫面，不改格子類型或通行規則。 */
function drawDawnlightTile(ctx: CanvasRenderingContext2D, kind: TileKind, variant: number, tileX = 0, tileY = 0) {
  const rect = (x: number, y: number, w: number, h: number, color: string) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h) }
  const fill = (color: string) => rect(0, 0, SIZE, SIZE, color)
  const marble = '#e9dfc8'
  const joint = '#c9b997'
  const gold = '#c89a45'
  const drawStonePavers = () => {
    fill(marble)
    // 回到第一版暖白錯縫石板：保留原先柔亮地面，不再用密集大磚壓過建築。
    for (let row = 0; row < 4; row++) {
      const y = row * 8 + 1
      const offset = (row % 2 ? 5 : 0) + (variant * 2) % 4
      for (let x = -10 + offset; x < SIZE; x += 11) {
        rect(x + 1, y, 9, 6, row % 2 ? '#e3d8c1' : '#eee5d2')
        rect(x + 1, y, 9, 1, '#f8f0df')
        rect(x + 1, y + 5, 9, 1, joint)
        rect(x + 9, y, 1, 6, joint)
      }
    }
    rect(3, 3, 2, 1, '#fff8e8'); rect(23, 20, 2, 1, '#fff8e8')
  }
  switch (kind) {
    case 'cobble':
    case 'stone':
    case 'castle_floor': {
      drawStonePavers()
      return
    }
    case 'grass': {
      fill('#b5c987')
      rect(0, 0, SIZE, 1, '#c4d797')
      for (let i = 0; i < 9; i++) {
        const x = (i * 11 + variant * 7) % 30
        const y = (i * 7 + variant * 5) % 29
        rect(x, y, 2, 2, i % 3 === 0 ? '#e6d589' : i % 2 ? '#a3bc72' : '#c5d697')
      }
      rect(6, 23, 2, 2, '#f1e1a2'); rect(22, 8, 2, 2, '#e7b3a4')
      return
    }
    case 'alley': {
      // 主街沿用第一版暖白错缝石板；用细金色边线提示轴线，不改地面基材。
      drawStonePavers()
      rect(0, 1, SIZE, 1, '#dcc78f'); rect(0, SIZE - 2, SIZE, 1, '#dcc78f')
      return
    }
    case 'plaza': {
      drawStonePavers()
      // 日轮只刻在中心一格，纹样沿用铺石的暖暗金，不额外铺一层亮色网格。
      if (tileX === 14 && tileY === 14) {
        ctx.strokeStyle = '#a98549'; ctx.lineWidth = 1
        ctx.beginPath(); ctx.arc(16, 16, 10, 0, Math.PI * 2); ctx.stroke()
        ctx.beginPath(); ctx.arc(16, 16, 4, 0, Math.PI * 2); ctx.stroke()
        rect(15, 4, 2, 4, gold); rect(15, 24, 2, 4, gold); rect(4, 15, 4, 2, gold); rect(24, 15, 4, 2, gold)
        rect(14, 14, 4, 4, '#c7a45e'); rect(15, 15, 2, 2, '#e4d7b8')
      }
      return
    }
    case 'rampart': {
      fill('#d6cbb5')
      for (let y = 10; y < SIZE; y += 8) {
        rect(0, y, SIZE, 1, '#a99c84')
        for (let x = (y / 8) % 2 ? 0 : 8; x < SIZE; x += 16) rect(x, y, 1, 8, '#a99c84')
      }
      rect(0, 0, SIZE, 8, '#c3b69e'); rect(0, 0, SIZE, 2, '#fff3d8')
      for (let x = 1; x < SIZE; x += 10) { rect(x, 2, 6, 5, '#f1e7d1'); rect(x, 2, 6, 1, '#fff8e8') }
      rect(0, 8, SIZE, 2, '#a88a55'); return
    }
    case 'bridge': {
      fill('#3988a2'); rect(0, 3, SIZE, 26, '#e8ddc6')
      rect(0, 2, SIZE, 3, '#c3b69e'); rect(0, 2, SIZE, 1, '#fff4dd')
      rect(0, 27, SIZE, 3, '#b1a389'); rect(0, 29, SIZE, 1, '#8e7e5e')
      rect(0, 5, SIZE, 1, gold); rect(0, 26, SIZE, 1, gold)
      for (let x = 4; x < SIZE; x += 10) rect(x, 7, 1, 18, '#d2c4a5')
      return
    }
    case 'water': {
      fill('#287b9c')
      for (let y = 4 + (variant % 3) * 2; y < SIZE; y += 9) {
        const x = (y * 7 + variant * 5) % 23
        rect(x, y, 8, 1, '#9bd8d7'); rect((x + 13) % 30, y + 3, 5, 1, '#55a9ba')
      }
      rect(4, 8, 2, 1, '#d5f2e6'); rect(22, 23, 2, 1, '#d5f2e6'); return
    }
    case 'tree': {
      fill('#b9cf84'); rect(5, 24, 22, 5, '#849f55'); rect(13, 17, 6, 10, '#87623a')
      rect(8, 11, 16, 11, '#4a7d48'); rect(10, 6, 12, 10, '#639957'); rect(12, 3, 8, 7, '#82ad67')
      rect(14, 4, 4, 2, '#b7cf80')
      if (variant % 2 === 0) { rect(9, 13, 2, 2, '#f1d783'); rect(21, 16, 2, 2, '#f1d783') }
      return
    }
    case 'fountain': {
      // 噴泉精靈保持透明底，AreaMap 會在下層鋪同一張 Kenney 石板，避免舊地磚露出方塊。
      rect(4, 5, 24, 22, '#b49a66'); rect(5, 4, 22, 22, '#f7f0df'); rect(7, 6, 18, 18, '#d9c99f')
      rect(9, 8, 14, 14, '#3d9ab1'); rect(11, 10, 10, 10, '#68c1c8')
      rect(13, 11, 6, 9, '#f5ebd3'); rect(14, 8, 4, 7, '#fff8e7')
      rect(15, 5, 2, 5, '#d8f4ec'); rect(11, 7, 3, 2, '#bce6dd'); rect(18, 7, 3, 2, '#bce6dd')
      rect(6, 5, 20, 1, '#fffaf0'); return
    }
    case 'well': {
      // 水井同樣透明疊在共用石鋪上，地面不另畫一塊舊版 marble。
      rect(6, 14, 20, 14, '#b99a5b'); rect(7, 13, 18, 13, '#f4ead5')
      rect(9, 16, 14, 7, '#3d8294'); rect(11, 17, 10, 4, '#67b7bf')
      rect(7, 6, 2, 10, '#9f7540'); rect(23, 6, 2, 10, '#9f7540')
      rect(4, 3, 24, 5, '#d7b66b'); rect(6, 4, 20, 2, '#f1d88e'); rect(15, 8, 2, 5, '#9f7540'); return
    }
    case 'fence': {
      fill('#b9cf84'); rect(0, 10, SIZE, 14, '#ded3bc'); rect(0, 10, SIZE, 3, '#fff1d7')
      rect(0, 21, SIZE, 2, '#b5a789')
      for (let x = 2; x < SIZE; x += 8) { rect(x, 13, 2, 8, '#c8b99b'); rect(x, 13, 2, 2, '#fff3dc') }
      if (variant % 2 === 0) { rect(6, 15, 2, 2, '#e88186'); rect(22, 17, 2, 2, '#e8c652') }
      return
    }
    default:
      drawTile(ctx, kind, variant)
  }
}

/** 圖塊的 data URL（同一格每次都拿到同一種變化） */
export function tileUrl(kind: TileKind, x = 0, y = 0, theme?: TileTheme): string {
  // 晨光城與河谷鎮專屬手繪模組化像素地磚，與高清建築完全統一畫風。
  if (theme === 'dawnlight') {
    const hdTile = dawnlightTerrainTileUrl(kind, x, y)
    if (hdTile) return hdTile
  }
  if (theme === 'rivervale') {
    const rvTile = rivervaleTerrainTileUrl(kind, x, y)
    if (rvTile) return rvTile
  }
  if (theme === 'soriel') {
    const srTile = sorielTerrainTileUrl(kind, x, y)
    if (srTile) return srTile
  }
  if (theme === 'silvermoon') {
    const smTile = silvermoonTerrainTileUrl(kind, x, y)
    if (smTile) return smTile
  }
  if (theme === 'albena') {
    const alTile = albenaTerrainTileUrl(kind, x, y)
    if (alTile) return alTile
  }
  if (theme === 'tidehaven') {
    const thTile = tidehavenTerrainTileUrl(kind, x, y)
    if (thTile) return thTile
  }
  if (theme === 'coast_ferry') {
    const cfTile = coastFerryTerrainTileUrl(kind, x, y)
    if (cfTile) return cfTile
  }
  if (theme === 'coral_bay') {
    const cbTile = coralBayTerrainTileUrl(kind, x, y)
    if (cbTile) return cbTile
  }
  if (theme === 'rhineburg') {
    const rhTile = rhineburgTerrainTileUrl(kind, x, y)
    if (rhTile) return rhTile
  }
  const variant = Math.abs(x * 7 + y * 13) % VARIANTS
  const motif = theme === 'dawnlight' && kind === 'plaza' && x === 14 && y === 14 ? ':sunwheel' : ''
  const stoneRow = theme === 'dawnlight' && ['cobble', 'stone', 'castle_floor', 'alley', 'plaza'].includes(kind) ? `:r${y % 2}` : ''
  const key = `${theme ?? 'classic'}:${kind}:${variant}${stoneRow}${motif}`
  const hit = cache.get(key)
  if (hit) return hit
  if (typeof document === 'undefined') return ''
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIZE
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''
  if (theme === 'dawnlight') drawDawnlightTile(ctx, kind, variant, x, y)
  else drawTile(ctx, kind, variant)
  const url = canvas.toDataURL()
  cache.set(key, url)
  return url
}

// ---- 多格連體建築（如 4×3 酒館、6×4 神殿、3×2 民宅）的無縫拼接像素精靈 ----

export type BuildingRoof = 'red' | 'blue' | 'brown' | 'purple' | 'green' | 'gold' | 'slate'
export type BuildingPart = 'roof_tl' | 'roof_t' | 'roof_tr' | 'roof_l' | 'roof_c' | 'roof_r' | 'wall_l' | 'wall_c' | 'wall_r' | 'door'

const BLDG_PALETTE: Record<BuildingRoof, { main: string; dark: string; hi: string; ridge: string; wall: string; trim: string }> = {
  red: { main: '#a64732', dark: '#752e1f', hi: '#c9684c', ridge: '#e0a960', wall: '#d8c7a3', trim: '#593920' },
  blue: { main: '#3c618f', dark: '#274266', hi: '#5c84b5', ridge: '#c2cddb', wall: '#dcd3bd', trim: '#4b3b2c' },
  brown: { main: '#825e32', dark: '#593e1d', hi: '#a67d47', ridge: '#cfa96c', wall: '#cfc09e', trim: '#4d331b' },
  purple: { main: '#65458a', dark: '#442b61', hi: '#8764ad', ridge: '#d8ba68', wall: '#d9d0c1', trim: '#45324f' },
  green: { main: '#3f7044', dark: '#284d2c', hi: '#5c9461', ridge: '#c9b478', wall: '#d9cca9', trim: '#4e3a24' },
  gold: { main: '#b88f38', dark: '#85621e', hi: '#deb659', ridge: '#fff0a6', wall: '#eae3d2', trim: '#755a2c' },
  slate: { main: '#586473', dark: '#3b4450', hi: '#748294', ridge: '#9aa6b5', wall: '#d2c7ae', trim: '#543c26' },
}

const DAWNLIGHT_BLDG_PALETTE: Record<BuildingRoof, { main: string; dark: string; hi: string; ridge: string; wall: string; trim: string }> = {
  red: { main: '#bd5740', dark: '#8f3d2c', hi: '#e18765', ridge: '#f4d18a', wall: '#f1e8d5', trim: '#8d6840' },
  blue: { main: '#426d8a', dark: '#2e5068', hi: '#6a9ab2', ridge: '#f0d17a', wall: '#f4ecdb', trim: '#78613a' },
  brown: { main: '#b88642', dark: '#89612f', hi: '#d9ad66', ridge: '#f6df9a', wall: '#f4ead3', trim: '#80603a' },
  purple: { main: '#806087', dark: '#5e4565', hi: '#a882a8', ridge: '#edce82', wall: '#f3e9d7', trim: '#775b42' },
  green: { main: '#65845a', dark: '#496442', hi: '#8eaa72', ridge: '#ebd28e', wall: '#f3ead8', trim: '#78623b' },
  gold: { main: '#c89a3e', dark: '#94702a', hi: '#f0cb66', ridge: '#fff0ad', wall: '#fff3d9', trim: '#88672e' },
  slate: { main: '#62778b', dark: '#465c70', hi: '#8fa3b0', ridge: '#e7d39b', wall: '#f2eadb', trim: '#756447' },
}

const bldgCache = new Map<string, string>()

type DawnlightBuildingRole = 'temple' | 'bank' | 'guild' | 'tavern' | 'inn' | 'bakery' | 'cobbler' | 'tailor' | 'stable' | 'butcher' | 'bathhouse' | 'tattoo' | 'smithy' | 'apothecary' | 'jeweler' | 'magic' | 'brothel' | 'craft' | 'study' | 'carver' | 'shop' | 'home'

function dawnlightBuildingRole(id = ''): DawnlightBuildingRole {
  const key = id.toLowerCase()
  if (key.includes('temple')) return 'temple'
  if (key.includes('bank')) return 'bank'
  if (key.includes('guild')) return 'guild'
  if (key.includes('tavern')) return 'tavern'
  if (key.includes('inn')) return 'inn'
  if (key.includes('bakery')) return 'bakery'
  if (key.includes('cobbler')) return 'cobbler'
  if (key.includes('tailor')) return 'tailor'
  if (key.includes('stable')) return 'stable'
  if (key.includes('butcher')) return 'butcher'
  if (key.includes('bathhouse')) return 'bathhouse'
  if (key.includes('tattoo')) return 'tattoo'
  if (key.includes('smith')) return 'smithy'
  if (key.includes('apothecary')) return 'apothecary'
  if (key.includes('jeweler')) return 'jeweler'
  if (key.includes('magic')) return 'magic'
  if (key.includes('brothel')) return 'brothel'
  if (key.includes('craft')) return 'craft'
  if (key.includes('study')) return 'study'
  if (key.includes('carver')) return 'carver'
  if (key.includes('shop')) return 'shop'
  return 'home'
}

function drawDawnlightBuildingSign(ctx: CanvasRenderingContext2D, role: DawnlightBuildingRole, x: number, y: number, outline: string) {
  const rect = (rx: number, ry: number, w: number, h: number, color: string) => { ctx.fillStyle = color; ctx.fillRect(x + rx, y + ry, w, h) }
  const colors: Record<DawnlightBuildingRole, string> = {
    temple: '#f1cf72', bank: '#e5c45d', guild: '#d9ad50', tavern: '#c65a3e', inn: '#5685a1',
    bakery: '#e1a346', cobbler: '#8d6544', tailor: '#6c925e', stable: '#a87942', butcher: '#c75849',
    bathhouse: '#4c96a8', tattoo: '#78934f', smithy: '#bd6740', apothecary: '#6d9c74', jeweler: '#9b70a2',
    magic: '#7769ae', brothel: '#a35480', craft: '#987248', study: '#66849a', carver: '#b17c48', shop: '#be8f4b', home: '#c7b58d',
  }
  // 店招放大到近半格宽，地图缩放时仍能读出色块与行业标记。
  rect(-4, -1, 20, 11, outline); rect(-3, 0, 18, 9, '#f6e8c8'); rect(-2, 1, 16, 7, colors[role])
  const ink = '#493a2b'
  switch (role) {
    case 'temple': rect(4, 2, 2, 4, '#fff0aa'); rect(2, 3, 6, 2, '#fff0aa'); rect(4, 1, 2, 1, '#fff0aa'); break
    case 'bank': rect(3, 2, 4, 4, '#f7df91'); rect(2, 3, 6, 2, '#f7df91'); rect(4, 3, 2, 2, '#9c782f'); break
    case 'guild': rect(3, 2, 4, 4, '#f4d77d'); rect(4, 3, 2, 2, ink); rect(2, 3, 1, 3, ink); rect(7, 3, 1, 3, ink); break
    case 'tavern': rect(3, 2, 4, 4, '#f4d8a0'); rect(4, 1, 2, 1, '#fff8e6'); rect(7, 3, 1, 2, '#f4d8a0'); break
    case 'inn': rect(3, 2, 4, 4, '#f0dca8'); rect(4, 3, 2, 2, '#557b91'); rect(3, 5, 5, 1, '#fff0c9'); break
    case 'bakery': rect(2, 3, 6, 3, '#f6d786'); rect(3, 2, 4, 1, '#f6d786'); rect(4, 3, 1, 2, '#b96d32'); rect(6, 3, 1, 2, '#b96d32'); break
    case 'cobbler': rect(2, 4, 6, 2, '#e9c88a'); rect(5, 2, 3, 2, '#e9c88a'); rect(2, 3, 2, 2, '#e9c88a'); break
    case 'tailor': rect(3, 2, 4, 4, '#f3d29b'); rect(4, 3, 2, 2, '#a94766'); rect(3, 2, 4, 1, '#f5dfb1'); break
    case 'stable': rect(2, 2, 6, 4, '#eed29a'); rect(3, 3, 4, 2, ink); rect(4, 2, 2, 4, ink); break
    case 'butcher': rect(3, 2, 4, 4, '#f2d6a6'); rect(4, 2, 2, 3, '#b43f38'); rect(5, 5, 2, 1, '#b43f38'); break
    case 'bathhouse': rect(3, 4, 4, 2, '#d7f0e5'); rect(3, 2, 1, 2, '#d7f0e5'); rect(5, 1, 1, 2, '#d7f0e5'); rect(7, 2, 1, 2, '#d7f0e5'); break
    case 'tattoo': rect(4, 2, 2, 4, '#f4d7a4'); rect(3, 3, 4, 1, ink); rect(4, 5, 2, 1, '#b44452'); break
    case 'smithy': rect(2, 4, 6, 2, ink); rect(3, 3, 4, 1, '#f3ba54'); rect(4, 2, 2, 2, '#ed703d'); break
    case 'apothecary': rect(4, 2, 2, 1, '#f2dcaa'); rect(3, 3, 4, 3, '#c8e0b3'); rect(4, 4, 2, 2, '#70a6a1'); break
    case 'jeweler': rect(4, 2, 2, 1, '#f5e7c2'); rect(3, 3, 4, 2, '#74c6d1'); rect(4, 5, 2, 1, '#4c9eac'); break
    case 'magic': rect(4, 1, 2, 2, '#fff3bb'); rect(2, 3, 6, 1, '#fff3bb'); rect(3, 4, 4, 2, '#b5a3e3'); break
    case 'brothel': rect(3, 2, 4, 4, '#f5d7ac'); rect(4, 3, 2, 2, '#cf5889'); rect(3, 5, 4, 1, '#f4d06d'); break
    case 'craft': rect(3, 2, 1, 4, ink); rect(5, 3, 3, 2, '#f2d398'); rect(4, 4, 2, 2, '#d1934c'); break
    case 'study': rect(3, 2, 2, 4, '#e9d8a9'); rect(5, 3, 2, 3, '#fff0c4'); rect(4, 3, 1, 2, '#7d5c42'); break
    case 'carver': rect(3, 2, 2, 4, '#f1d59d'); rect(5, 3, 3, 1, ink); rect(4, 5, 4, 1, '#d3a45e'); break
    case 'shop': rect(2, 2, 6, 2, '#f6dfab'); rect(3, 4, 4, 2, '#fff0c9'); rect(3, 4, 1, 2, colors[role]); rect(6, 4, 1, 2, colors[role]); break
    default: rect(3, 3, 4, 3, '#f1e3c5'); rect(4, 2, 2, 1, '#fff5dc')
  }
}

function drawDawnlightRoofFeature(ctx: CanvasRenderingContext2D, role: DawnlightBuildingRole, part: BuildingPart, p: typeof DAWNLIGHT_BLDG_PALETTE.red, variant: number) {
  const rect = (x: number, y: number, w: number, h: number, color: string) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h) }
  if (part === 'roof_tl') {
    // 屋檐角做成階梯式挑檐，打破「平頂方塊」的外輪廓。
    rect(0, 0, 8, 3, '#514530'); rect(0, 3, 5, 2, p.dark); rect(0, 5, 3, 2, p.hi)
    rect(3, 25, 8, 2, p.ridge); rect(3, 27, 8, 2, p.dark)
  } else if (part === 'roof_tr') {
    rect(24, 0, 8, 3, '#514530'); rect(27, 3, 5, 2, p.dark); rect(29, 5, 3, 2, p.hi)
    rect(21, 25, 8, 2, p.ridge); rect(21, 27, 8, 2, p.dark)
  }
  if (part === 'roof_tl') {
    // 左前檐作为每栋建筑的轮廓锚点：工坊、商铺、澡堂等各有可辨屋顶装置。
    if (role === 'bakery' || role === 'smithy') {
      rect(11, 2, 9, 14, '#5a4937'); rect(13, 4, 5, 10, role === 'smithy' ? '#934d35' : '#ad7441')
      rect(12, 1, 7, 2, '#e5c58c'); rect(14, 6, 3, 3, role === 'smithy' ? '#f17b3e' : '#e1ad57')
      rect(20, 0, 2, 3, '#f4ead3'); rect(23, 0, 2, 2, '#f4ead3')
    } else if (role === 'cobbler') {
      rect(11, 12, 13, 5, '#efd09a'); rect(17, 8, 7, 5, '#efd09a'); rect(20, 7, 5, 4, '#efd09a')
      rect(11, 15, 12, 2, '#64482f'); rect(13, 10, 3, 2, '#f7e4bd')
    } else if (role === 'tailor') {
      rect(14, 8, 8, 10, '#f0d99e'); rect(12, 10, 12, 3, '#b04a68'); rect(15, 13, 6, 3, '#b04a68')
      rect(17, 5, 2, 4, '#f8e8c7'); rect(20, 5, 2, 4, '#f8e8c7')
    } else if (role === 'stable') {
      rect(13, 8, 11, 7, '#e1c183'); rect(17, 2, 2, 9, '#514530'); rect(13, 3, 10, 2, '#514530')
      rect(16, 1, 4, 3, '#f6dfa0'); rect(17, 4, 2, 4, p.dark)
    } else if (role === 'butcher') {
      rect(13, 6, 10, 10, '#f2d4a7'); rect(15, 8, 6, 6, '#bd4439'); rect(17, 14, 2, 3, '#8b342f')
      rect(12, 5, 12, 2, '#514530')
    } else if (role === 'bathhouse') {
      rect(12, 10, 12, 6, '#4c92a1'); rect(14, 7, 8, 3, '#e8f0d9')
      rect(14, 2, 2, 5, '#f7efdc'); rect(18, 0, 2, 7, '#f7efdc'); rect(22, 3, 2, 4, '#f7efdc')
    } else if (role === 'tattoo' || role === 'carver' || role === 'craft') {
      rect(12, 13, 12, 3, '#514530'); rect(16, 7, 3, 9, '#efd59b'); rect(19, 5, 5, 3, '#d6954f')
      rect(13, 10, 3, 5, role === 'tattoo' ? '#554c76' : '#786044')
    } else if (role === 'apothecary' || role === 'jeweler' || role === 'magic') {
      const gem = role === 'magic' ? '#d7c9ff' : role === 'jeweler' ? '#78d1d7' : '#95c78d'
      rect(15, 5, 8, 3, '#514530'); rect(13, 8, 12, 7, gem); rect(16, 15, 6, 2, p.dark)
      rect(17, 9, 2, 4, '#fff3d0'); rect(12, 7, 2, 4, '#f6e6c2')
    } else if (role === 'brothel') {
      rect(14, 7, 9, 10, '#73533d'); rect(16, 9, 5, 6, '#f2ca69'); rect(17, 11, 3, 3, '#d85c88')
      rect(16, 5, 5, 2, '#514530'); rect(18, 3, 2, 2, '#f7dda0')
    } else if (role === 'shop' || role === 'bank' || role === 'guild') {
      rect(11, 8, 14, 3, '#514530'); rect(12, 11, 12, 6, role === 'bank' ? '#e7d08a' : role === 'guild' ? '#efd08a' : '#e58a54')
      for (let x = 13; x < 24; x += 4) rect(x, 11, 2, 6, '#f7e6c3')
    } else if (role === 'home' || role === 'study' || role === 'inn' || role === 'tavern') {
      rect(13, 10, 10, 8, '#514530'); rect(15, 12, 6, 5, p.wall); rect(17, 13, 2, 4, '#f4d47b')
      rect(11, 8, 14, 3, p.dark); rect(14, 7, 8, 2, p.ridge)
    }
    return
  }
  if (part !== 'roof_t' && part !== 'roof_c') return
  if (role === 'smithy' || role === 'bakery') {
    // 工坊／麵包房的磚煙囪：紅銅色火口和分段煙縷。
    rect(21, 2, 7, 12, '#55483a'); rect(22, 3, 5, 9, role === 'smithy' ? '#824b37' : '#9a7044')
    rect(21, 1, 7, 2, '#e4c38b'); rect(23, 4, 3, 2, role === 'smithy' ? '#ed7440' : '#dca65d')
    rect(24, 0, 2, 2, '#f3e5c4')
  } else if (role === 'stable' || role === 'bathhouse') {
    // 馬廄通風閣／澡堂蒸汽窗。
    rect(10, 4, 12, 9, '#5b4936'); rect(12, 2, 8, 8, p.ridge); rect(14, 4, 4, 5, p.dark)
    if (role === 'bathhouse') { rect(12, 0, 2, 3, '#f7efdc'); rect(16, 0, 2, 3, '#f7efdc'); rect(20, 0, 2, 3, '#f7efdc') }
  } else if (role === 'tavern' || role === 'inn' || role === 'home' || role === 'study') {
    // 高起的老虎窗讓民宅屋脊有明確坡頂層次。
    rect(9, 15, 14, 12, '#514530'); rect(11, 17, 10, 9, p.wall); rect(13, 19, 6, 5, '#f4d47b')
    rect(8, 14, 16, 3, p.dark); rect(12, 18, 8, 1, p.trim); rect(15, 19, 2, 5, p.trim)
  } else if (role === 'bank' || role === 'guild' || role === 'jeweler' || role === 'magic') {
    // 城市機構以小型屋脊章徽作為遠望識別。
    const center = role === 'magic' ? '#dfd0ff' : role === 'jeweler' ? '#84d1d5' : '#f6df9a'
    rect(12, 3, 8, 2, '#514530'); rect(10, 5, 12, 2, p.ridge); rect(12, 7, 8, 5, center)
    rect(14, 9, 4, 2, role === 'guild' ? '#70513a' : '#fff1bb')
  } else if (variant % 4 === 0) {
    // 一般街屋偶爾加一扇小閣窗，避免整排屋頂完全同款。
    rect(13, 17, 6, 6, '#514530'); rect(14, 18, 4, 4, p.wall); rect(15, 19, 2, 2, '#f3d985')
  }
}

function drawBuildingTile(ctx: CanvasRenderingContext2D, roof: BuildingRoof, part: BuildingPart, variant: number, theme?: TileTheme, monument = false, buildingId?: string) {
  const p = theme === 'dawnlight' ? DAWNLIGHT_BLDG_PALETTE[roof] : BLDG_PALETTE[roof]
  const role = theme === 'dawnlight' ? dawnlightBuildingRole(buildingId) : undefined
  const rect = (x: number, y: number, w: number, h: number, c: string) => { ctx.fillStyle = c; ctx.fillRect(x, y, w, h) }
  const outline = theme === 'dawnlight' ? '#514530' : '#1e1814'
  const foundation = theme === 'dawnlight' ? '#9a8765' : '#6e675e'
  const foundationJoint = theme === 'dawnlight' ? '#786649' : '#47413b'
  const isLeft = part === 'roof_tl' || part === 'roof_l' || part === 'wall_l'
  const isRight = part === 'roof_tr' || part === 'roof_r' || part === 'wall_r'
  const isTop = part === 'roof_tl' || part === 'roof_t' || part === 'roof_tr'
  const isWall = part === 'wall_l' || part === 'wall_c' || part === 'wall_r' || part === 'door'

  if (!isWall) {
    // 連體坡屋頂（瓦片橫向無縫銜接）
    rect(0, 0, SIZE, SIZE, p.main)
    for (let y = 0; y < SIZE; y += 6) rect(0, y, SIZE, 2, p.dark)
    for (let y = 2; y < SIZE; y += 6) {
      for (let x = ((y / 6) % 2) * 4; x < SIZE; x += 8) rect(x, y, 3, 2, p.hi)
    }
    if (isTop) {
      // 北側外沿與屋脊金線
      rect(0, 0, SIZE, 3, outline)
      rect(0, 3, SIZE, 3, p.dark)
      rect(0, 12, SIZE, 3, p.ridge)
      rect(0, 15, SIZE, 2, p.dark)
      // 屋頂細節裝飾：磚砌煙囪或閣樓小老虎天窗（讓建築更有層次不單調）
      if (theme !== 'dawnlight' && variant === 1) {
        rect(19, 3, 8, 9, '#4a433e'); rect(20, 4, 6, 7, '#6f6760'); rect(21, 4, 4, 2, '#24201d')
        rect(22, 1, 2, 2, 'rgba(220,215,205,0.5)') // 淡淡炊煙
      } else if (theme !== 'dawnlight' && variant === 2 && part === 'roof_t') {
        // 閣樓老虎窗
        rect(10, 17, 12, 11, '#3b2616')
        rect(11, 18, 10, 9, p.wall)
        rect(13, 20, 6, 5, '#f2cf6d')
        rect(15, 20, 2, 5, p.trim)
        rect(9, 16, 14, 3, p.dark)
      }
    } else if (theme !== 'dawnlight' && variant === 3 && part === 'roof_c') {
      // 中層坡頂小天窗
      rect(11, 10, 10, 10, '#3b2616')
      rect(12, 11, 8, 8, '#f0cc6c')
      rect(15, 11, 2, 8, p.trim)
    }
    if (isLeft) {
      rect(0, 0, 3, SIZE, outline)
      rect(3, 0, 2, SIZE, p.hi)
    }
    if (isRight) {
      rect(SIZE - 3, 0, 3, SIZE, outline)
      rect(SIZE - 5, 0, 2, SIZE, p.dark)
    }
    if (theme === 'dawnlight' && role) drawDawnlightRoofFeature(ctx, role, part, p, variant)
    if (theme === 'dawnlight' && monument && roof === 'gold' && part === 'roof_c') {
      // 讓神殿屋頂有遠望可辨的晨曦金頂，而非與普通金瓦民居同形。
      rect(8, 15, 16, 4, '#8d6426'); rect(10, 10, 12, 7, '#c88f2f')
      rect(12, 6, 8, 7, '#e6b94e'); rect(14, 3, 4, 5, '#f4d77c')
      rect(15, 0, 2, 4, '#fff0ad'); rect(13, 9, 3, 4, '#fff0ad')
      rect(11, 16, 10, 2, '#f7e4a5')
    }
    if (theme === 'dawnlight') {
      // 斜切屋檐角露出底下的白石地面，形成不同于方块屋顶的坡檐轮廓。
      const cut = role === 'temple' ? 2 : role === 'bank' || role === 'guild' ? 4 : 7
      for (let step = 0; step < cut; step++) {
        const span = cut - step
        if (part === 'roof_tl') ctx.clearRect(0, step, span, 1)
        if (part === 'roof_tr') ctx.clearRect(SIZE - span, step, span, 1)
        if (part === 'roof_l') ctx.clearRect(0, SIZE - 1 - step, span, 1)
        if (part === 'roof_r') ctx.clearRect(SIZE - span, SIZE - 1 - step, span, 1)
      }
    }
    return
  }

  // 底排：上方垂落屋簷 + 中世紀半木結構立面外牆 + 石砌地基
  // 屋簷（0..10）
  rect(0, 0, SIZE, 10, p.main)
  rect(0, 4, SIZE, 2, p.dark)
  rect(0, 8, SIZE, 2, p.dark)
  for (let x = 2; x < SIZE; x += 8) rect(x, 1, 3, 2, p.hi)
  rect(0, 10, SIZE, 2, outline) // 屋簷投影陰影

  // 外牆（12..27）
  rect(0, 12, SIZE, 16, p.wall)
  rect(0, 12, SIZE, 2, '#00000033')
  // 石砌地基（27..32）
  rect(0, 27, SIZE, 5, foundation)
  rect(0, 27, SIZE, 1, foundationJoint)
  for (let x = 0; x < SIZE; x += 8) rect(x, 28, 1, 4, foundationJoint)

  // 左右外框與承重木柱
  if (isLeft) {
    rect(0, 0, 3, SIZE, outline)
    rect(3, 12, 3, 16, p.trim)
  } else {
    rect(0, 12, 2, 16, p.trim)
  }
  if (isRight) {
    rect(SIZE - 3, 0, 3, SIZE, outline)
    rect(SIZE - 6, 12, 3, 16, p.trim)
  } else {
    rect(SIZE - 2, 12, 2, 16, p.trim)
  }

  if (part === 'door') {
    // 唯一正門入口：拱形厚木門框＋暖色門廊燈光＋石階
    rect(6, 12, 20, 20, '#3a2414')
    rect(8, 14, 16, 16, '#5c381c')
    rect(10, 16, 12, 14, '#2a1a0e')
    // 門扉高光與暖黃門燈
    rect(11, 17, 4, 12, '#6e4524')
    rect(17, 17, 4, 12, '#6e4524')
    rect(15, 22, 2, 2, '#f5d061')
    // 兩側壁燈
    rect(4, 16, 2, 3, '#ffcf5c')
    rect(26, 16, 2, 3, '#ffcf5c')
    // 門前石階
    rect(6, 29, 20, 3, '#a69d8e')
    rect(7, 29, 18, 1, '#d1c8b8')
  } else {
    // 牆面木橫樑與亮著暖光的格子窗
    rect(3, 18, SIZE - 6, 2, p.trim)
    rect(9, 14, 14, 10, p.trim)
    rect(11, 16, 10, 6, roof === 'gold' ? '#ffe994' : '#f2cf6d')
    rect(15, 16, 2, 6, p.trim)
    rect(11, 18, 10, 1, p.trim)
    // 窗台小花台
    rect(8, 24, 16, 2, '#5c4028')
  }
  if (theme === 'dawnlight' && part === 'door' && role) drawDawnlightBuildingSign(ctx, role, 11, 1, outline)
}

export function buildingTileUrl(roof: BuildingRoof, part: BuildingPart, x = 0, y = 0, theme?: TileTheme, monument = false, buildingId?: string): string {
  const variant = Math.abs(x * 7 + y * 13) % VARIANTS
  const styleId = theme === 'dawnlight' ? buildingId : undefined
  const key = `bldg:${theme ?? 'classic'}:${monument ? 'monument:' : ''}${styleId ?? 'generic'}:${roof}:${part}:${variant}`
  const hit = bldgCache.get(key)
  if (hit) return hit
  if (typeof document === 'undefined') return ''
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIZE
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''
  drawBuildingTile(ctx, roof, part, variant, theme, monument, styleId)
  const url = canvas.toDataURL()
  bldgCache.set(key, url)
  return url
}

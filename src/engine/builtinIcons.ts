// 內建的物品與怪物圖（玩家提供的圖鑑，tools/icons/import_icons.py 匯入）。
// 圖放在 public/icons/（照原樣複製、用網址載入，不打包進 JS）；這裡只有「哪些名稱、哪些怪物有圖」的對照表。
// 說明見 docs/ITEMS.md 第 8 節、docs/MONSTERS.md。

import itemIndex from '@/assets/icons/itemIcons.json'
import monsterList from '@/assets/icons/monsterIcons.json'

const ITEMS = itemIndex as Record<string, string>
const MONSTERS = new Set(monsterList as string[])
/** 網站的根目錄（vite.config 的 base；測試與工具裡沒有時用 /） */
const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'

/** 物品名稱的內建圖網址（沒有的回傳 undefined） */
export function builtinItemIcon(name: string): string | undefined {
  const h = Object.hasOwn(ITEMS, name) ? ITEMS[name] : undefined
  return h ? `${BASE}icons/items/${h}.webp` : undefined
}

const CUSTOM_MONSTER_ICONS: Record<string, string> = {
  deprived_black_dragon: 'sprites/bosses/deprived_black_dragon/portrait.webp',
  cave_bonebreaker_troll: 'sprites/bosses/cave_bonebreaker_troll/portrait.webp',
  greyrock_soldier: 'sprites/chars/greyrock_soldier/portrait.webp',
}

const CUSTOM_BASE_ICONS: Record<string, string> = {
  mage_robe: 'a9ed8f851049',
  archmage_robe: '934d4750a98f',
  xianshi_robe: '2a6abd3d0285',
  cleric_vestments: '6ea30ad6347a',
  studded_leather: '1411f201af1d',
  ranger_coat: '9bf6806fd648',
  breastplate: '72b55a7f5ae5',
  half_plate: '9d35d3105e17',
  splint_armor: 'c8f321f368a1',
  chain_leggings: 'fd407910433a',
  chain_coif: '87fca9f222d4',
  arcane_circlet: 'f30b0f5fdad1',
  defense_bracers: 'ec1b9ff3ba24',
  monk_sandals: '8ff3716b0027',
}

/** 裝備底材的內建手繪圖網址（供打造與裝備目錄預覽用） */
export function builtinBaseIcon(baseId: string): string | undefined {
  const h = Object.hasOwn(CUSTOM_BASE_ICONS, baseId) ? CUSTOM_BASE_ICONS[baseId] : undefined
  return h ? `${BASE}icons/items/${h}.webp` : undefined
}

/** 怪物 id 的內建圖網址（沒有的回傳 undefined） */
export function builtinMonsterIcon(id: string | undefined): string | undefined {
  if (!id) return undefined
  if (CUSTOM_MONSTER_ICONS[id]) return `${BASE}${CUSTOM_MONSTER_ICONS[id]}`
  return MONSTERS.has(id) ? `${BASE}icons/monsters/${id}.webp` : undefined
}

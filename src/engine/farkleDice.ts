// 《天國：拯救》風格長休木桌六面骰（Farkle）骰子目錄、隱藏權重與 3D 外觀配置
// 設計鐵律：對玩家僅顯示名稱、材質外觀與酒館傳聞簡介，絕不直接洩露任何點數機率或隱藏效果！

import type { GameState } from './types'

export const FARKLE_TOTAL_DICE = 6
export const FARKLE_MAX_SPECIAL_DICE = 3

export type FarkleDieId =
  | 'plain'
  | 'odd_bone'
  | 'lucky_brass'
  | 'tavern_cheat'
  | 'copper_straight'
  | 'twin_silver'
  | 'saint_ivory'
  | 'weighted_six'
  | 'obsidian_devil'

export interface FarkleDieVisual {
  /** 骰體主色（3D 材質與 UI 縮圖用） */
  bodyColor: string
  /** 骰體邊框／倒角點綴色 */
  edgeColor: string
  /** 圓點／數字主色 */
  pipColor: string
  /** 1 點（或惡魔面）強調色 */
  aceColor: string
  /** Three.js PBR 參數 */
  roughness: number
  metalness: number
  /** 對應 combatSfx 的物理敲擊材質音色 */
  soundMaterial: 'ivory' | 'obsidian' | 'crimson'
  /** 1 點面是否繪製紅金惡魔面具（百搭標記） */
  devilAce?: boolean
}

export interface FarkleDieDef {
  id: FarkleDieId
  /** 對應 data/rules/items.json 的物品名稱（普通骰為 null） */
  itemName: string | null
  name: string
  /** 玩家可見的酒館傳聞簡介（不揭露任何數值／機率） */
  blurb: string
  /** 隱藏的 1..6 六面加權（僅引擎內部擲骰使用，UI 絕不暴露） */
  readonly weights: readonly [number, number, number, number, number, number]
  /** 若設定為 1，代表擲出該面時在計分階段可作為「鬼面百搭」替換任意點數參與 3+ 條或順子 */
  readonly wildFace?: 1
  readonly visual: FarkleDieVisual
}

export const PLAIN_DIE: FarkleDieDef = {
  id: 'plain',
  itemName: null,
  name: '普通木骰',
  blurb: '旅店酒館常見的六面硬木骰，方方正正，全憑手氣。',
  weights: [1, 1, 1, 1, 1, 1],
  visual: {
    bodyColor: '#ede0c4',
    edgeColor: '#8f6b3e',
    pipColor: '#23170d',
    aceColor: '#a82c24',
    roughness: 0.42,
    metalness: 0.08,
    soundMaterial: 'ivory',
  },
}

export const SPECIAL_DICE: readonly FarkleDieDef[] = [
  {
    id: 'odd_bone',
    itemName: '奇數骨骰',
    name: '奇數骨骰',
    blurb: '從老酒鬼靴筒裡翻出的舊羊骨六面骰，邊角被指腹摩挲得泛黃，掂在掌心時總覺得重心不太規矩。',
    weights: [2.6, 0.7, 2.3, 0.7, 2.5, 0.7],
    visual: {
      bodyColor: '#dfd1ae',
      edgeColor: '#7a5d3b',
      pipColor: '#3a2212',
      aceColor: '#9c251c',
      roughness: 0.48,
      metalness: 0.05,
      soundMaterial: 'ivory',
    },
  },
  {
    id: 'lucky_brass',
    itemName: '幸運黃銅骰',
    name: '幸運黃銅骰',
    blurb: '商隊護衛代代相傳的鍛打黃銅骰，敲在木盤上清脆悅耳，據說陪著原主在爐火邊贏過不少酒錢。',
    weights: [2.5, 0.85, 0.9, 0.85, 2.4, 1.0],
    visual: {
      bodyColor: '#c9973e',
      edgeColor: '#f5d98a',
      pipColor: '#241608',
      aceColor: '#8d1e18',
      roughness: 0.28,
      metalness: 0.72,
      soundMaterial: 'crimson',
    },
  },
  {
    id: 'tavern_cheat',
    itemName: '酒館老千骰',
    name: '酒館老千骰',
    blurb: '暗紅胡桃木鑲鉛的老酒館秘藏骰，外頭瞧著平平無奇，卻曾讓河谷鎮的莊家臉色鐵青地掀了桌子。',
    weights: [2.7, 0.75, 0.8, 0.8, 1.35, 2.6],
    visual: {
      bodyColor: '#6b1d1c',
      edgeColor: '#d9a44a',
      pipColor: '#f4dfb0',
      aceColor: '#ffd46b',
      roughness: 0.34,
      metalness: 0.24,
      soundMaterial: 'crimson',
    },
  },
  {
    id: 'copper_straight',
    itemName: '紅銅順子骰',
    name: '紅銅順子骰',
    blurb: '工匠行會學徒練手雕出的紅銅骰，六面棱角分明、轉動起來行雲流水，老牌客都說它最合「步步連星」的口彩。',
    weights: [1.5, 1.65, 1.75, 1.75, 1.65, 1.2],
    visual: {
      bodyColor: '#b35c37',
      edgeColor: '#f0b684',
      pipColor: '#1f120b',
      aceColor: '#ffe0a3',
      roughness: 0.3,
      metalness: 0.65,
      soundMaterial: 'crimson',
    },
  },
  {
    id: 'twin_silver',
    itemName: '雙生銀骰',
    name: '雙生銀骰',
    blurb: '鑄有雙月細紋的冷銀六面骰，成雙成對的點面擦得鋥亮，在燭火下映出微涼的銀光。',
    weights: [1.3, 2.3, 0.75, 2.4, 1.15, 2.6],
    visual: {
      bodyColor: '#b9c3cf',
      edgeColor: '#eef4fb',
      pipColor: '#182230',
      aceColor: '#315ea8',
      roughness: 0.24,
      metalness: 0.78,
      soundMaterial: 'obsidian',
    },
  },
  {
    id: 'saint_ivory',
    itemName: '聖徒象牙骰',
    name: '聖徒象牙骰',
    blurb: '相傳流落自索里耶爾朝聖旅店的古象牙骰，點槽裡嵌著細金粉，握著它總有種逢凶化吉的踏實感。',
    weights: [3.2, 0.6, 0.75, 0.65, 2.9, 1.1],
    visual: {
      bodyColor: '#f6efdc',
      edgeColor: '#e2b85b',
      pipColor: '#b8842a',
      aceColor: '#d9483b',
      roughness: 0.28,
      metalness: 0.18,
      soundMaterial: 'ivory',
    },
  },
  {
    id: 'weighted_six',
    itemName: '沉鉛六點骰',
    name: '沉鉛六點骰',
    blurb: '黑鐵混鉛精鑄的沉手骰子，落地時悶響厚重、幾乎不怎麼打滑，大城市暗巷裡的豪客最愛往袖口裡揣它。',
    weights: [2.2, 0.6, 0.7, 0.7, 1.1, 3.6],
    visual: {
      bodyColor: '#363b42',
      edgeColor: '#a6b0bc',
      pipColor: '#f0d28c',
      aceColor: '#f26a4b',
      roughness: 0.36,
      metalness: 0.68,
      soundMaterial: 'obsidian',
    },
  },
  {
    id: 'obsidian_devil',
    itemName: '黑曜惡魔骰',
    name: '黑曜惡魔骰',
    blurb: '以火山黑曜石切磨而成的異色六面骰，一點那面沒刻圓點，而是雕了一張獰笑的紅金惡魔面具——老賭徒都說它最會替人圓場。',
    weights: [2.1, 1.0, 1.0, 1.0, 1.35, 1.35],
    wildFace: 1,
    visual: {
      bodyColor: '#191418',
      edgeColor: '#d99a3c',
      pipColor: '#e8c26b',
      aceColor: '#e83d2e',
      roughness: 0.22,
      metalness: 0.45,
      soundMaterial: 'obsidian',
      devilAce: true,
    },
  },
] as const

const BY_ID: Record<FarkleDieId, FarkleDieDef> = Object.fromEntries(
  [PLAIN_DIE, ...SPECIAL_DICE].map((d) => [d.id, d]),
) as Record<FarkleDieId, FarkleDieDef>

const BY_ITEM_NAME = new Map<string, FarkleDieDef>(
  SPECIAL_DICE.filter((d) => !!d.itemName).map((d) => [d.itemName!, d]),
)

export function getFarkleDieDef(id: FarkleDieId): FarkleDieDef {
  return BY_ID[id] ?? PLAIN_DIE
}

export function farkleDieByItemName(name: string): FarkleDieDef | undefined {
  return BY_ITEM_NAME.get(name)
}

export interface OwnedSpecialDieEntry {
  die: FarkleDieDef
  qty: number
}

/** 掃描玩家行囊裡持有的特殊骰子 */
export function ownedSpecialDice(state: GameState | null | undefined): OwnedSpecialDieEntry[] {
  if (!state?.inventory?.length) return []
  const counts = new Map<FarkleDieId, number>()
  for (const item of state.inventory) {
    if (!item || item.qty <= 0) continue
    const def = BY_ITEM_NAME.get(item.name)
    if (!def) continue
    counts.set(def.id, (counts.get(def.id) ?? 0) + item.qty)
  }
  const list: OwnedSpecialDieEntry[] = []
  for (const d of SPECIAL_DICE) {
    const qty = counts.get(d.id) ?? 0
    if (qty > 0) list.push({ die: d, qty })
  }
  return list
}

/** 將玩家挑選的特殊骰清單（上限 3 顆）補齊為 6 顆上桌骰組 */
export function buildDiceLoadout(specialIds: readonly FarkleDieId[]): FarkleDieId[] {
  const chosen: FarkleDieId[] = []
  for (const id of specialIds) {
    if (chosen.length >= FARKLE_MAX_SPECIAL_DICE) break
    if (id !== 'plain' && BY_ID[id]) chosen.push(id)
  }
  while (chosen.length < FARKLE_TOTAL_DICE) chosen.push('plain')
  return chosen
}

function hashSeed(str: string): number {
  let h = 2166136261 >>> 0
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  return h >>> 0
}

/** 為 NPC 配置 0～3 顆私藏特殊骰（依 NPC 與賭注檔位決定，保持穩定人設又帶點變數） */
export function pickNpcSpecialDice(
  npcId: string,
  personality: 'steady' | 'gambler' | 'cunning' | 'playful',
  stakeTier: 'casual' | 'tavern' | 'high',
): FarkleDieId[] {
  const h = hashSeed(`${npcId}:${personality}`)
  // 每個 NPC 決定基礎特殊骰數量（0～3）：輕鬆局偏少、豪客局偏多，狡黠與賭徒更容易藏貨
  const baseMin = stakeTier === 'high' ? 1 : 0
  const baseMax = stakeTier === 'casual' ? 1 : stakeTier === 'tavern' ? 2 : 3
  const personalityBonus = (personality === 'cunning' || personality === 'gambler') ? 1 : 0
  const rawCount = baseMin + ((h + personalityBonus) % (baseMax - baseMin + 1))
  const count = Math.max(0, Math.min(FARKLE_MAX_SPECIAL_DICE, rawCount))
  if (count <= 0) return []

  const poolByPersonality: Record<typeof personality, FarkleDieId[]> = {
    steady: ['lucky_brass', 'saint_ivory', 'copper_straight', 'odd_bone'],
    gambler: ['tavern_cheat', 'weighted_six', 'obsidian_devil', 'odd_bone'],
    cunning: ['obsidian_devil', 'tavern_cheat', 'saint_ivory', 'twin_silver'],
    playful: ['copper_straight', 'twin_silver', 'lucky_brass', 'odd_bone'],
  }
  const pool = poolByPersonality[personality]
  const picked: FarkleDieId[] = []
  for (let i = 0; i < count; i++) {
    picked.push(pool[(h + i * 3) % pool.length]!)
  }
  return picked
}

/** 依骰子隱藏權重擲出 1～6 點 */
export function rollDieFace(dieId: FarkleDieId, rand: () => number = Math.random): 1 | 2 | 3 | 4 | 5 | 6 {
  const def = getFarkleDieDef(dieId)
  const w = def.weights
  let total = 0
  for (let i = 0; i < 6; i++) total += w[i]!
  let r = rand() * total
  for (let i = 0; i < 6; i++) {
    r -= w[i]!
    if (r <= 0) return (i + 1) as 1 | 2 | 3 | 4 | 5 | 6
  }
  return 6
}

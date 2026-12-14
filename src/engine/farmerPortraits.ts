// 露天菜市場菜農（老麥・青禾）與肉鋪（霍克）／麵包房（梅莉）像素立繪入口

export type FarmerId = 'npc_farmer_mai' | 'npc_farmer_qinghe'
export type FoodKeeperId = FarmerId | 'npc_butcher_hawk' | 'npc_bakery_meli'
export type FarmerMood = 'neutral' | 'happy' | 'hawk' | 'sweat'

export const ALL_FARMER_MOODS: readonly FarmerMood[] = ['neutral', 'happy', 'hawk', 'sweat']

const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'

const FOLDER: Record<FarmerId, string> = {
  npc_farmer_mai: 'farmer_mai',
  npc_farmer_qinghe: 'farmer_qinghe',
}

export function farmerPortraitUrl(farmerId: FarmerId, mood: FarmerMood = 'neutral'): string {
  return `${BASE}portraits/${FOLDER[farmerId]}/${mood}.webp?v=1`
}

export function foodKeeperPortraitUrl(keeperId: FoodKeeperId, mood: FarmerMood = 'neutral'): string {
  if (keeperId === 'npc_farmer_mai' || keeperId === 'npc_farmer_qinghe') {
    return farmerPortraitUrl(keeperId, mood)
  }
  if (keeperId === 'npc_butcher_hawk') return `${BASE}portraits/shop_keepers/butcher_hawk.webp?v=1`
  return `${BASE}portraits/shop_keepers/bakery_meli.webp?v=1`
}

export interface FarmerMeta {
  id: FarmerId
  name: string
  title: string
  stallName: string
  specialty: 'produce' | 'spice'
  greetings: Record<FarmerMood, readonly string[]>
}

export const FARMERS: Record<FarmerId, FarmerMeta> = {
  npc_farmer_mai: {
    id: 'npc_farmer_mai',
    name: '老麥',
    title: '露水菜農大叔',
    stallName: '老麥鮮菜肉蛋攤',
    specialty: 'produce',
    greetings: {
      neutral: [
        '早啊客官！今早天沒亮剛從田壟挑進城的，番茄水靈著呢，隨便挑！',
        '想下廚露一手？挑兩樣新鮮主料回去，鐵鍋一炒保準香翻整條街！',
      ],
      happy: [
        '哈哈，爽快！這幾樣都是今兒最水靈的貨，祝你炒出絕品大菜！',
        '好眼光！拿去下平底鍋，保證把同行的夥伴饞得直吞口水！',
      ],
      hawk: [
        '新鮮番茄、土雞蛋、帶皮五花肉嘞——剛摘的嫩青菜，錯過等明天！',
        '走過路過別錯過！河谷田壟直供的好菜，買回去長休煮一鍋最暖胃！',
      ],
      sweat: [
        '哎呀呀，客官錢袋好像差了一點點……別急，先挑兩把青菜試試也成！',
        '這波買的份量夠足啊，讓我擦把汗替你裝進麻布袋裡！',
      ],
    },
  },
  npc_farmer_qinghe: {
    id: 'npc_farmer_qinghe',
    name: '青禾',
    title: '香草調料姑娘',
    stallName: '青禾香草調料攤',
    specialty: 'spice',
    greetings: {
      neutral: [
        '歡迎光臨！炒菜第三輪收尾最看調料了，海鹽、胡椒、香草包這兒全齊全～',
        '菜炒得好不好，全看最後那一把料！客官今天打算燒什麼風味的菜呀？',
      ],
      happy: [
        '謝謝惠顧呀！這包料下鍋一定香氣撲鼻，記得控好火候別燒焦囉～',
        '嘻嘻，識貨！收汁時淋上這一點點，包準連鍋底都想舔乾淨！',
      ],
      hawk: [
        '粗海鹽、蔥薑蒜束、野生蜂蜜、秘製醬油——下鍋提香的寶貝全在這兒！',
        '來瞧一瞧呀！缺鹽少料炒不出好菜，帶兩罐回酒館或自家灶台準沒錯！',
      ],
      sweat: [
        '嗚哇……客官手頭白鸛好像不太夠了呢，要不先拿一包便宜的粗海鹽頂著？',
        '這、這麼誇我種的香草新鮮，我都要不好意思啦……再多送你兩瓣蒜吧！',
      ],
    },
  },
}

export function pickFarmerLine(farmerId: FarmerId, mood: FarmerMood, seed = 0): string {
  const pool = FARMERS[farmerId].greetings[mood]
  return pool[Math.abs(seed) % pool.length]!
}

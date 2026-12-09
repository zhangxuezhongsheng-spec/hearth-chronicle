// Galgame 角色立繪差分註冊表與情緒自動匹配引擎（支援任意具名角色擴充與個人化舞台位置微調）。
// - 內建琥珀（npc_amber）7 款腰以上半身無損 1K 透明背景差分（叉腰／高舉大笑／臉紅低頭／托腮打量／驚訝呼喊／握拳怒吼／低頭垂淚）。
// - 安納塔西亞、蕾婭同為 7 款半身差分；其餘角色沿用 18 款標準組（全身主立繪、半身五態、動作六態、特寫六表情）。
// - 可依劇情 mood、台詞語境與事件階段自動切換最貼合的立繪差分，並支援玩家在 Galgame 劇場右上角即時切換差分、調整縮放與 X/Y 偏移並持久化。

export type GalgameFraming = 'full' | 'half' | 'bust' | 'closeup'

export interface GalgameSpriteVariant {
  id: string
  label: string
  group: 'pose' | 'action' | 'closeup'
  url: string
  framing: GalgameFraming
  /** 建議初始縮放倍率 */
  defaultScale?: number
  /** 建議初始垂直位移（px，正數往下、負數往上） */
  defaultOffsetY?: number
}

export interface GalgameSpriteCharacterSet {
  npcId: string
  name: string
  defaultVariantId: string
  variants: readonly GalgameSpriteVariant[]
}

export interface GalgameSpritePrefs {
  scale: number
  offsetX: number
  offsetY: number
  flipX: boolean
  /** 若設為某差分 id，則暫時固定顯示該張差分（便於預覽與調校）；null／空字串表示跟隨劇情自動切換 */
  lockedVariantId: string | null
}

export const DEFAULT_GALGAME_SPRITE_PREFS: GalgameSpritePrefs = {
  scale: 1,
  offsetX: 0,
  offsetY: 0,
  flipX: false,
  lockedVariantId: null,
}

const PREFS_STORAGE_KEY = 'elondia:galgame-sprite-prefs:v1'

const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'

const STANDARD_VARIANT_DEFS: ReadonlyArray<{
  id: string
  defaultLabel: string
  group: 'pose' | 'action' | 'closeup'
  framing: GalgameFraming
  defaultScale: number
  defaultOffsetY: number
}> = [
  { id: 'default', defaultLabel: '招牌站姿', group: 'pose', framing: 'full', defaultScale: 1.0, defaultOffsetY: 18 },
  { id: 'smile', defaultLabel: '自然微笑', group: 'pose', framing: 'half', defaultScale: 1.0, defaultOffsetY: 12 },
  { id: 'smug', defaultLabel: '抱臂沉穩', group: 'pose', framing: 'half', defaultScale: 1.0, defaultOffsetY: 12 },
  { id: 'happy', defaultLabel: '開懷大笑', group: 'pose', framing: 'half', defaultScale: 1.0, defaultOffsetY: 12 },
  { id: 'tease', defaultLabel: '俏皮指點', group: 'pose', framing: 'half', defaultScale: 1.0, defaultOffsetY: 12 },
  { id: 'surprised', defaultLabel: '驚喜反應', group: 'pose', framing: 'half', defaultScale: 1.0, defaultOffsetY: 12 },

  { id: 'tender', defaultLabel: '溫柔致意', group: 'action', framing: 'bust', defaultScale: 1.0, defaultOffsetY: 6 },
  { id: 'invite', defaultLabel: '伸手邀請', group: 'action', framing: 'bust', defaultScale: 1.0, defaultOffsetY: 6 },
  { id: 'wink', defaultLabel: '思索俏皮', group: 'action', framing: 'bust', defaultScale: 1.0, defaultOffsetY: 6 },
  { id: 'drink', defaultLabel: '舉杯互動', group: 'action', framing: 'bust', defaultScale: 1.0, defaultOffsetY: 6 },
  { id: 'proud', defaultLabel: '持物自得', group: 'action', framing: 'bust', defaultScale: 1.0, defaultOffsetY: 6 },
  { id: 'sleepy', defaultLabel: '舒展放鬆', group: 'action', framing: 'bust', defaultScale: 1.0, defaultOffsetY: 6 },

  { id: 'blush', defaultLabel: '臉紅微笑', group: 'closeup', framing: 'closeup', defaultScale: 1.0, defaultOffsetY: 0 },
  { id: 'blush_shy', defaultLabel: '臉紅害羞', group: 'closeup', framing: 'closeup', defaultScale: 1.0, defaultOffsetY: 0 },
  { id: 'gentle', defaultLabel: '閉眼溫柔', group: 'closeup', framing: 'closeup', defaultScale: 1.0, defaultOffsetY: 0 },
  { id: 'angry', defaultLabel: '怒目生氣', group: 'closeup', framing: 'closeup', defaultScale: 1.0, defaultOffsetY: 0 },
  { id: 'pout', defaultLabel: '委屈不滿', group: 'closeup', framing: 'closeup', defaultScale: 1.0, defaultOffsetY: 0 },
  { id: 'sad', defaultLabel: '閉眼失落', group: 'closeup', framing: 'closeup', defaultScale: 1.0, defaultOffsetY: 0 },
]

function makeGalgameSet(
  npcId: string,
  name: string,
  labels: Partial<Record<string, string>> = {},
  query = '',
): GalgameSpriteCharacterSet {
  const base = `${BASE}sprites/galgame/${npcId}`
  return {
    npcId,
    name,
    defaultVariantId: 'default',
    variants: STANDARD_VARIANT_DEFS.map((d) => ({
      id: d.id,
      label: labels[d.id] ?? d.defaultLabel,
      group: d.group,
      url: `${base}/${d.id}.webp${query}`,
      framing: d.framing,
      defaultScale: d.defaultScale,
      defaultOffsetY: d.defaultOffsetY,
    })),
  }
}

/** 同一組「上半身」差分：指定的變體統一改用 bust 取景（避免 full/closeup 把頭頂或肩膀裁掉） */
function bustVariants(set: GalgameSpriteCharacterSet, ids: readonly string[], offsetY = 10): GalgameSpriteCharacterSet {
  return {
    ...set,
    variants: set.variants.map((v) => (ids.includes(v.id) ? { ...v, framing: 'bust' as const, defaultOffsetY: offsetY } : v)),
  }
}

export const GALGAME_SPRITE_SETS: Record<string, GalgameSpriteCharacterSet> = {
  // 琥珀 7 款腰以上半身高清透明 Galgame 立繪差分（無損 1K，未縮放）
  npc_amber: {
    npcId: 'npc_amber',
    name: '琥珀',
    defaultVariantId: 'default',
    variants: [
      { id: 'default', label: '叉腰自信', group: 'pose', url: `${BASE}sprites/galgame/npc_amber/default.webp?v=4`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 12 },
      { id: 'happy', label: '高舉大笑', group: 'pose', url: `${BASE}sprites/galgame/npc_amber/happy.webp?v=4`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 12 },
      { id: 'blush', label: '臉紅低頭', group: 'closeup', url: `${BASE}sprites/galgame/npc_amber/blush.webp?v=4`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 12 },
      { id: 'tease', label: '托腮打量', group: 'pose', url: `${BASE}sprites/galgame/npc_amber/tease.webp?v=4`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 12 },
      { id: 'surprised', label: '驚訝呼喊', group: 'pose', url: `${BASE}sprites/galgame/npc_amber/surprised.webp?v=4`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 12 },
      { id: 'angry', label: '握拳怒吼', group: 'closeup', url: `${BASE}sprites/galgame/npc_amber/angry.webp?v=4`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 12 },
      { id: 'sad', label: '低頭垂淚', group: 'closeup', url: `${BASE}sprites/galgame/npc_amber/sad.webp?v=4`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 12 },
    ],
  },

  // 露露 7 款腰以上半身高清透明 Galgame 立繪差分（紅袍尖帽小女巫）
  npc_lulu: {
    npcId: 'npc_lulu',
    name: '露露',
    defaultVariantId: 'default',
    variants: [
      { id: 'default', label: '持杖而立', group: 'pose', url: `${BASE}sprites/galgame/npc_lulu/default.webp?v=1`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 12 },
      { id: 'happy', label: '得意大笑', group: 'pose', url: `${BASE}sprites/galgame/npc_lulu/happy.webp?v=1`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 12 },
      { id: 'blush', label: '臉紅結巴', group: 'closeup', url: `${BASE}sprites/galgame/npc_lulu/blush.webp?v=1`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 12 },
      { id: 'tease', label: '戳臉思索', group: 'pose', url: `${BASE}sprites/galgame/npc_lulu/tease.webp?v=1`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 12 },
      { id: 'surprised', label: '慌張驚呼', group: 'pose', url: `${BASE}sprites/galgame/npc_lulu/surprised.webp?v=1`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 12 },
      { id: 'angry', label: '氣鼓鼓', group: 'closeup', url: `${BASE}sprites/galgame/npc_lulu/angry.webp?v=1`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 12 },
      { id: 'sad', label: '垂頭喪氣', group: 'closeup', url: `${BASE}sprites/galgame/npc_lulu/sad.webp?v=1`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 12 },
    ],
  },

  // 瓦萊莉 7 款腰以上半身高清透明 Galgame 立繪差分（黑髮眼鏡軍醫，背十字巨劍）
  npc_valerie: {
    npcId: 'npc_valerie',
    name: '瓦萊莉',
    defaultVariantId: 'default',
    variants: [
      { id: 'default', label: '持板而立', group: 'pose', url: `${BASE}sprites/galgame/npc_valerie/default.webp?v=1`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 12 },
      { id: 'happy', label: '含笑記錄', group: 'pose', url: `${BASE}sprites/galgame/npc_valerie/happy.webp?v=1`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 12 },
      { id: 'blush', label: '抬眼相看', group: 'closeup', url: `${BASE}sprites/galgame/npc_valerie/blush.webp?v=1`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 12 },
      { id: 'tease', label: '側目打量', group: 'pose', url: `${BASE}sprites/galgame/npc_valerie/tease.webp?v=1`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 12 },
      { id: 'surprised', label: '一時愕然', group: 'pose', url: `${BASE}sprites/galgame/npc_valerie/surprised.webp?v=1`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 12 },
      { id: 'angry', label: '皺眉質問', group: 'closeup', url: `${BASE}sprites/galgame/npc_valerie/angry.webp?v=1`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 12 },
      { id: 'sad', label: '眯眼無語', group: 'closeup', url: `${BASE}sprites/galgame/npc_valerie/sad.webp?v=1`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 12 },
    ],
  },

  // 河谷鎮特殊角色 Galgame 差分（8 位，各 18 款透明背景差分）
  npc_greta_silverscale: makeGalgameSet('npc_greta_silverscale', '格蕾塔・銀鱗', {
    smile: '叉腰爽朗',
    smug: '抱臂得意',
    happy: '捂腹大笑',
    tease: '指點打趣',
    surprised: '驚喜合十',
    tender: '擦手溫和',
    invite: '熱情迎客',
    wink: '晃鑰匙串',
    drink: '舉杯暢飲',
    proud: '抱帳本算帳',
    sleepy: '伸懶腰放鬆',
  }),
  npc_oswin_bridge: makeGalgameSet('npc_oswin_bridge', '奧斯溫', {
    smile: '扶杖慈笑',
    smug: '抱臂沉思',
    happy: '背囊怡然',
    tease: '指點講古',
    surprised: '舉杖示警',
    tender: '手捧野花',
    invite: '伸手相邀',
    wink: '捋鬚思索',
    drink: '舉杯品茗',
    proud: '掌心符文',
    sleepy: '抱頭小憩',
    blush: '慈祥瞇眼',
    blush_shy: '開懷暖笑',
  }),
  npc_kaspar_nord: makeGalgameSet('npc_kaspar_nord', '卡斯帕・諾德', {
    smile: '撫胸誠懇',
    smug: '抱臂從容',
    happy: '爽朗大笑',
    tease: '指點行情',
    surprised: '檢閱單據',
    tender: '遞封蠟信',
    invite: '伸手迎接',
    wink: '托腮琢磨',
    drink: '舉杯共飲',
    proud: '奉上錢袋',
    sleepy: '靠後放鬆',
  }),
  npc_brunhild: makeGalgameSet('npc_brunhild', '布倫希爾德', {
    smile: '按胸致禮',
    smug: '抱臂肅立',
    happy: '伸手展顏',
    tease: '按劍守望',
    surprised: '驚呼失措',
    tender: '回眸柔情',
    invite: '伸手相扶',
    wink: '輕抵唇思',
    drink: '捧閱聖典',
    proud: '端莊立姿',
    sleepy: '輕撫頸肩',
  }),
  npc_isadora: makeGalgameSet('npc_isadora', '伊莎朵拉', {
    smile: '執扇優雅',
    smug: '抱臂傲然',
    happy: '掩口輕笑',
    tease: '指點號令',
    surprised: '揚手示意',
    tender: '回眸柔意',
    invite: '伸手賜禮',
    wink: '托腮打量',
    drink: '搖晃紅酒',
    proud: '執鞭得意',
    sleepy: '捧卷靜閱',
    pout: '傲嬌鼓腮',
  }),
  npc_mira: makeGalgameSet('npc_mira', '米菈', {
    smile: '撫胸燦笑',
    smug: '歪頭俏皮',
    happy: '張臂歡呼',
    tease: '指點打趣',
    surprised: '張手驚喜',
    tender: '懷抱魯特琴',
    invite: '熱情拉手',
    wink: '靦腆含笑',
    drink: '舉杯痛飲',
    proud: '捧袋開心',
    sleepy: '枕手舒展',
  }),
  npc_kai: makeGalgameSet('npc_kai', '凱', {
    smile: '撓頭爽笑',
    smug: '抱臂壞笑',
    happy: '撫胸暢笑',
    tease: '指人挑釁',
    surprised: '攤手聳肩',
    tender: '倚桶耍帥',
    invite: '伸手拉你',
    wink: '彈幣壞笑',
    drink: '舉杯豪飲',
    proud: '拎袋分贓',
    sleepy: '枕手打盹',
    pout: '吐舌調皮',
  }),
  npc_sister_agathe: bustVariants(makeGalgameSet('npc_sister_agathe', '阿嘉莎', {
    default: '持杖肅立',
    smile: '抱經微笑',
    smug: '按胸誠摯',
    happy: '溫和微笑',
    tease: '沉聲提醒',
    surprised: '一時愕然',
    tender: '手捧百合',
    invite: '溫和迎請',
    wink: '輕點臉頰',
    drink: '奉茶微笑',
    proud: '持聖油瓶',
    sleepy: '倚書托腮',
    angry: '怒目斥責',
    blush: '臉紅侷促',
    sad: '垂眼失落',
  }, '?v=2'), ['default', 'happy', 'blush', 'tease', 'surprised', 'angry', 'sad']),

  // 安納塔西亞（安娜塔西亞）7 款高清透明全身 Galgame 立繪差分
  npc_anastasia: {
    npcId: 'npc_anastasia',
    name: '安納塔西亞',
    defaultVariantId: 'default',
    variants: [
      { id: 'default', label: '平靜站姿', group: 'pose', url: `${BASE}sprites/galgame/npc_anastasia/default.webp?v=4`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 12 },
      { id: 'happy', label: '開懷喜悅', group: 'pose', url: `${BASE}sprites/galgame/npc_anastasia/happy.webp?v=4`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 12 },
      { id: 'blush', label: '臉紅羞怯', group: 'closeup', url: `${BASE}sprites/galgame/npc_anastasia/blush.webp?v=4`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 12 },
      { id: 'tease', label: '歪頭思索', group: 'pose', url: `${BASE}sprites/galgame/npc_anastasia/tease.webp?v=4`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 12 },
      { id: 'surprised', label: '驚訝慌張', group: 'pose', url: `${BASE}sprites/galgame/npc_anastasia/surprised.webp?v=4`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 12 },
      { id: 'angry', label: '怒目氣鼓', group: 'closeup', url: `${BASE}sprites/galgame/npc_anastasia/angry.webp?v=4`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 12 },
      { id: 'sad', label: '低頭失落', group: 'closeup', url: `${BASE}sprites/galgame/npc_anastasia/sad.webp?v=4`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 12 },
    ],
  },

  // 蕾婭（灰石堡女百夫長）7 款腰以上半身高清透明 Galgame 立繪差分
  npc_leia: {
    npcId: 'npc_leia',
    name: '蕾婭',
    defaultVariantId: 'default',
    variants: [
      { id: 'default', label: '端莊站姿', group: 'pose', url: `${BASE}sprites/galgame/npc_leia/default.webp?v=3`, framing: 'half', defaultScale: 1.0, defaultOffsetY: 12 },
      { id: 'happy', label: '開懷大笑', group: 'pose', url: `${BASE}sprites/galgame/npc_leia/happy.webp?v=3`, framing: 'half', defaultScale: 1.0, defaultOffsetY: 12 },
      { id: 'blush', label: '臉紅羞怯', group: 'closeup', url: `${BASE}sprites/galgame/npc_leia/blush.webp?v=3`, framing: 'half', defaultScale: 1.0, defaultOffsetY: 12 },
      { id: 'tease', label: '疑惑思索', group: 'pose', url: `${BASE}sprites/galgame/npc_leia/tease.webp?v=3`, framing: 'half', defaultScale: 1.0, defaultOffsetY: 12 },
      { id: 'surprised', label: '驚訝慌張', group: 'pose', url: `${BASE}sprites/galgame/npc_leia/surprised.webp?v=3`, framing: 'half', defaultScale: 1.0, defaultOffsetY: 12 },
      { id: 'angry', label: '怒目喝斥', group: 'closeup', url: `${BASE}sprites/galgame/npc_leia/angry.webp?v=3`, framing: 'half', defaultScale: 1.0, defaultOffsetY: 12 },
      { id: 'sad', label: '委屈落淚', group: 'closeup', url: `${BASE}sprites/galgame/npc_leia/sad.webp?v=3`, framing: 'half', defaultScale: 1.0, defaultOffsetY: 12 },
    ],
  },
  // 米米（晨光城貓耳女僕）7 款腰以上半身 Galgame 立繪差分
  npc_mimi: {
    npcId: 'npc_mimi',
    name: '米米',
    defaultVariantId: 'default',
    variants: [
      { id: 'default', label: '笑眼站姿', group: 'pose', url: `${BASE}sprites/galgame/npc_mimi/default.webp?v=1`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 12 },
      { id: 'happy', label: '振奮握拳', group: 'pose', url: `${BASE}sprites/galgame/npc_mimi/happy.webp?v=1`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 12 },
      { id: 'blush', label: '臉紅羞怯', group: 'closeup', url: `${BASE}sprites/galgame/npc_mimi/blush.webp?v=1`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 12 },
      { id: 'tease', label: '合掌撒嬌', group: 'pose', url: `${BASE}sprites/galgame/npc_mimi/tease.webp?v=1`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 12 },
      { id: 'surprised', label: '舉手驚訝', group: 'pose', url: `${BASE}sprites/galgame/npc_mimi/surprised.webp?v=1`, framing: 'bust', defaultScale: 0.84, defaultOffsetY: 12 },
      { id: 'angry', label: '不滿噘嘴', group: 'closeup', url: `${BASE}sprites/galgame/npc_mimi/angry.webp?v=1`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 12 },
      { id: 'sad', label: '委屈含淚', group: 'closeup', url: `${BASE}sprites/galgame/npc_mimi/sad.webp?v=1`, framing: 'bust', defaultScale: 0.84, defaultOffsetY: 12 },
    ],
  },
}

const GALGAME_SPRITE_ALIASES: Record<string, string> = {
  npc_anastasia_traveler: 'npc_anastasia',
}

export function getGalgameSpriteSet(npcId: string | undefined | null): GalgameSpriteCharacterSet | null {
  if (!npcId) return null
  const canonical = GALGAME_SPRITE_ALIASES[npcId] ?? npcId
  return GALGAME_SPRITE_SETS[canonical] ?? null
}

/** 依情緒標籤、當前台詞／旁白與事件種類，自動挑出最傳神的立繪差分 */
export function resolveGalgameSpriteVariant(
  npcId: string | undefined | null,
  opts: {
    mood?: string
    text?: string
    decisionKind?: string
    beatIndex?: number
    manualVariantId?: string | null
  } = {},
): GalgameSpriteVariant | null {
  const set = getGalgameSpriteSet(npcId)
  if (!set) return null

  const byId = (id: string) => set.variants.find((v) => v.id === id) ?? null

  if (opts.manualVariantId) {
    const picked = byId(opts.manualVariantId)
    if (picked) return picked
  }

  const text = opts.text ?? ''
  const mood = (opts.mood ?? '').toLowerCase()

  // 1) 依具體情境關鍵詞精準匹配動作／情緒差分
  if (/乾杯|干杯|酒杯|喝一杯|麥酒|麦酒|美酒|敬你/.test(text) && byId('drink')) return byId('drink')!
  if (/打哈欠|哈欠|好睏|好困|犯睏|犯困|想睡|睡意/.test(text) && byId('sleepy')) return byId('sleepy')!
  if (/錢袋|钱袋|金幣|金币|戰利品|战利品|報酬|报酬|分贓|分赃/.test(text) && byId('proud')) return byId('proud')!
  if (/嚇一跳|吓一跳|什麼！|什么！|糟了|居然|別突然|别突然/.test(text) && byId('surprised')) return byId('surprised')!
  if (/生氣|生气|混蛋|笨蛋|可惡|可恶|找打/.test(text) && byId('angry')) return byId('angry')!
  if (/委屈|不理你|哼|欺負|欺负|嘟嘴/.test(text)) {
    const pouted = byId('pout') ?? byId('angry')
    if (pouted) return pouted
  }

  // 2) 告白與親密關係戲份：自然在回眸溫柔、伸手邀請與臉紅差分之間遞進
  if (opts.decisionKind === 'confession') {
    if (mood === 'shy') {
      if (/臉紅|脸红|滾燙|滚烫|耳尖|心跳|慌|別看|别看/.test(text) && byId('blush_shy')) return byId('blush_shy')!
      if ((opts.beatIndex ?? 0) >= 1 && byId('blush')) return byId('blush')!
      if (byId('tender')) return byId('tender')!
    }
    if (mood === 'happy') {
      if (/手|抱|牽|牵|答應|答应|一起/.test(text) && byId('invite')) return byId('invite')!
      if (byId('blush')) return byId('blush')!
    }
    if (mood === 'warm') {
      if ((opts.beatIndex ?? 0) === 0 && byId('tender')) return byId('tender')!
      if (byId('smile')) return byId('smile')!
    }
  }

  // 3) 依標準 mood 映射
  switch (mood) {
    case 'shy':
      return byId('blush') ?? byId('tender') ?? byId(set.defaultVariantId)
    case 'warm':
      return ((opts.beatIndex ?? 0) % 2 === 1 ? byId('tender') : byId('smile')) ?? byId('blush') ?? byId('happy') ?? byId(set.defaultVariantId)
    case 'happy':
      return (/拉|牽|牵|走吧|一起|跟我/.test(text) ? byId('invite') : byId('happy')) ?? byId('happy') ?? byId(set.defaultVariantId)
    case 'tease':
      return (/秘密|猜|噓|嘘/.test(text) ? byId('tease') : byId('wink')) ?? byId('tease') ?? byId('smug') ?? byId(set.defaultVariantId)
    case 'serious':
      return byId('smug') ?? byId('default') ?? byId(set.defaultVariantId)
    case 'angry':
      return byId('angry') ?? byId('pout') ?? byId(set.defaultVariantId)
    case 'surprised':
      return byId('surprised') ?? byId(set.defaultVariantId)
    case 'sad':
      return byId('sad') ?? byId('gentle') ?? byId(set.defaultVariantId)
    default:
      return byId(set.defaultVariantId) ?? set.variants[0] ?? null
  }
}

function readAllPrefs(): Record<string, Partial<GalgameSpritePrefs>> {
  if (typeof localStorage === 'undefined') return {}
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

export function loadGalgameSpritePrefs(npcId: string): GalgameSpritePrefs {
  const all = readAllPrefs()
  const p = all[npcId]
  if (!p) return { ...DEFAULT_GALGAME_SPRITE_PREFS }
  return {
    scale: typeof p.scale === 'number' && Number.isFinite(p.scale) ? Math.max(0.55, Math.min(1.65, p.scale)) : 1,
    offsetX: typeof p.offsetX === 'number' && Number.isFinite(p.offsetX) ? Math.max(-240, Math.min(240, p.offsetX)) : 0,
    offsetY: typeof p.offsetY === 'number' && Number.isFinite(p.offsetY) ? Math.max(-160, Math.min(160, p.offsetY)) : 0,
    flipX: !!p.flipX,
    lockedVariantId: typeof p.lockedVariantId === 'string' && p.lockedVariantId ? p.lockedVariantId : null,
  }
}

export function saveGalgameSpritePrefs(npcId: string, prefs: GalgameSpritePrefs): void {
  if (typeof localStorage === 'undefined' || !npcId) return
  try {
    const all = readAllPrefs()
    all[npcId] = {
      scale: Math.round(Math.max(0.55, Math.min(1.65, prefs.scale)) * 100) / 100,
      offsetX: Math.round(Math.max(-240, Math.min(240, prefs.offsetX))),
      offsetY: Math.round(Math.max(-160, Math.min(160, prefs.offsetY))),
      flipX: !!prefs.flipX,
      lockedVariantId: prefs.lockedVariantId || null,
    }
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(all))
  } catch {
    // ignore storage quota
  }
}

export function resetGalgameSpritePrefs(npcId: string): GalgameSpritePrefs {
  const fresh = { ...DEFAULT_GALGAME_SPRITE_PREFS }
  saveGalgameSpritePrefs(npcId, fresh)
  return fresh
}

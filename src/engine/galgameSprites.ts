// Galgame 角色立繪差分註冊表與情緒自動匹配引擎（支援任意具名角色擴充與個人化舞台位置微調）。
// - 內建琥珀（npc_amber）全套 18 款高清透明背景差分（全身主立繪、半身五態、動作六態、特寫六表情）。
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

const AMBER_BASE = '/sprites/galgame/npc_amber'

const AMBER_VARIANTS: readonly GalgameSpriteVariant[] = [
  { id: 'default', label: '招牌站姿', group: 'pose', url: `${AMBER_BASE}/default.webp?v=hd2`, framing: 'full', defaultScale: 1.0, defaultOffsetY: 18 },
  { id: 'smile', label: '自然微笑', group: 'pose', url: `${AMBER_BASE}/smile.webp?v=hd2`, framing: 'half', defaultScale: 1.0, defaultOffsetY: 12 },
  { id: 'smug', label: '抱臂得意', group: 'pose', url: `${AMBER_BASE}/smug.webp?v=hd2`, framing: 'half', defaultScale: 1.0, defaultOffsetY: 12 },
  { id: 'happy', label: '開懷大笑', group: 'pose', url: `${AMBER_BASE}/happy.webp?v=hd2`, framing: 'half', defaultScale: 1.0, defaultOffsetY: 12 },
  { id: 'tease', label: '食指俏皮', group: 'pose', url: `${AMBER_BASE}/tease.webp?v=hd2`, framing: 'half', defaultScale: 1.0, defaultOffsetY: 12 },
  { id: 'surprised', label: '驚呼慌張', group: 'pose', url: `${AMBER_BASE}/surprised.webp?v=hd2`, framing: 'half', defaultScale: 1.0, defaultOffsetY: 12 },

  { id: 'tender', label: '回眸溫柔', group: 'action', url: `${AMBER_BASE}/tender.webp?v=hd2`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 6 },
  { id: 'invite', label: '伸手邀請', group: 'action', url: `${AMBER_BASE}/invite.webp?v=hd2`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 6 },
  { id: 'wink', label: '眨眼提醒', group: 'action', url: `${AMBER_BASE}/wink.webp?v=hd2`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 6 },
  { id: 'drink', label: '舉杯乾杯', group: 'action', url: `${AMBER_BASE}/drink.webp?v=hd2`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 6 },
  { id: 'proud', label: '拎袋滿意', group: 'action', url: `${AMBER_BASE}/proud.webp?v=hd2`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 6 },
  { id: 'sleepy', label: '托腮犯睏', group: 'action', url: `${AMBER_BASE}/sleepy.webp?v=hd2`, framing: 'bust', defaultScale: 1.0, defaultOffsetY: 6 },

  { id: 'blush', label: '臉紅微笑', group: 'closeup', url: `${AMBER_BASE}/blush.webp?v=hd2`, framing: 'closeup', defaultScale: 1.0, defaultOffsetY: 0 },
  { id: 'blush_shy', label: '臉紅害羞', group: 'closeup', url: `${AMBER_BASE}/blush_shy.webp?v=hd2`, framing: 'closeup', defaultScale: 1.0, defaultOffsetY: 0 },
  { id: 'gentle', label: '閉眼溫柔', group: 'closeup', url: `${AMBER_BASE}/gentle.webp?v=hd2`, framing: 'closeup', defaultScale: 1.0, defaultOffsetY: 0 },
  { id: 'angry', label: '炸毛生氣', group: 'closeup', url: `${AMBER_BASE}/angry.webp?v=hd2`, framing: 'closeup', defaultScale: 1.0, defaultOffsetY: 0 },
  { id: 'pout', label: '委屈嘟嘴', group: 'closeup', url: `${AMBER_BASE}/pout.webp?v=hd2`, framing: 'closeup', defaultScale: 1.0, defaultOffsetY: 0 },
  { id: 'sad', label: '閉眼失落', group: 'closeup', url: `${AMBER_BASE}/sad.webp?v=hd2`, framing: 'closeup', defaultScale: 1.0, defaultOffsetY: 0 },
]

export const GALGAME_SPRITE_SETS: Record<string, GalgameSpriteCharacterSet> = {
  npc_amber: {
    npcId: 'npc_amber',
    name: '琥珀',
    defaultVariantId: 'default',
    variants: AMBER_VARIANTS,
  },
}

export function getGalgameSpriteSet(npcId: string | undefined | null): GalgameSpriteCharacterSet | null {
  if (!npcId) return null
  return GALGAME_SPRITE_SETS[npcId] ?? null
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
  if (/委屈|不理你|哼|欺負|欺负|嘟嘴/.test(text) && byId('pout')) return byId('pout')!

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
      return ((opts.beatIndex ?? 0) % 2 === 1 ? byId('tender') : byId('smile')) ?? byId(set.defaultVariantId)
    case 'happy':
      return (/拉|牽|牵|走吧|一起|跟我/.test(text) ? byId('invite') : byId('happy')) ?? byId(set.defaultVariantId)
    case 'tease':
      return (/秘密|猜|噓|嘘/.test(text) ? byId('tease') : byId('wink')) ?? byId('smug') ?? byId(set.defaultVariantId)
    case 'serious':
      return byId('smug') ?? byId('default') ?? byId(set.defaultVariantId)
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

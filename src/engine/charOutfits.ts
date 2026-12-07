import type { Area, GameState } from './types'

export interface CharOutfitOption {
  /** 裝束模式鍵：'auto' 為依場景自動切換，其餘為指定固定裝束 */
  mode: string
  /** 顯示名稱 */
  label: string
  /** 對應的立繪與精靈變體 ID（'auto' 模式不設） */
  variantId?: string
  /** 懸停或副標說明 */
  hint: string
}

export interface CharOutfitSpec {
  /** 城內預設變體 ID */
  defaultVariantId: string
  /** 郊外／野外／旅途預設變體 ID */
  outskirtsVariantId: string
  /** 入隊後可自由選擇的裝束清單（第一項通常為 auto） */
  options: readonly CharOutfitOption[]
}

export interface CharOutfitContext {
  state?: Pick<GameState, 'area' | 'areas' | 'party' | 'travel' | 'charOutfits'> | null
  area?: Pick<Area, 'kind' | 'key'> | { kind?: string; key?: string } | null
  /** 顯式指定是否處於郊外／旅途（例如大世界行軍或 NPC 城際旅途） */
  outskirts?: boolean
  /** 顯式覆寫模式（測試或預覽用） */
  outfitMode?: string
}

export const CHAR_OUTFIT_SPECS: Readonly<Record<string, CharOutfitSpec>> = {
  npc_anastasia: {
    defaultVariantId: 'npc_anastasia',
    outskirtsVariantId: 'npc_anastasia_traveler',
    options: [
      { mode: 'auto', label: '自動', hint: '城內白金王冠・郊外旅人便服' },
      { mode: 'royal', label: '白金王冠', variantId: 'npc_anastasia', hint: '始終穿著白金王冠聖裝' },
      { mode: 'traveler', label: '旅人便服', variantId: 'npc_anastasia_traveler', hint: '始終穿著旅人便服' },
    ],
  },
}

/** 該角色是否支援多套裝束切換 */
export function hasCharOutfitOptions(id?: string): boolean {
  if (!id) return false
  return id.toLowerCase() in CHAR_OUTFIT_SPECS
}

/** 取得該角色的裝束選項規格 */
export function charOutfitSpecOf(id?: string): CharOutfitSpec | undefined {
  if (!id) return undefined
  return CHAR_OUTFIT_SPECS[id.toLowerCase()]
}

/** 判斷角色目前是否在玩家隊伍中 */
export function isCharInParty(state: Pick<GameState, 'party'> | null | undefined, id?: string): boolean {
  if (!state?.party || !id) return false
  const target = id.toLowerCase()
  return state.party.some((m) => m.id.toLowerCase() === target)
}

/** 判斷指定區域是否屬於郊外／野外／旅途／地下城（非城內聚落） */
export function isOutskirtsArea(area?: { kind?: string; key?: string } | null): boolean {
  if (!area) return false
  const key = area.key ?? ''
  if (key.startsWith('home/') || key.startsWith('camp/inn') || key.startsWith('camp/home')) return false
  if (
    key.endsWith('/outskirts')
    || /\/L\d+$/.test(key)
    || key.startsWith('sm/')
    || key.startsWith('road/')
    || key.startsWith('side/')
    || key.startsWith('camp/wild')
  ) {
    return true
  }
  if (area.kind === 'settlement') return false
  if (
    area.kind === 'wild'
    || area.kind === 'road'
    || area.kind === 'dungeon'
    || area.kind === 'side'
    || area.kind === 'special'
  ) {
    return true
  }
  return false
}

/** 依目前遊戲狀態或指定區域判斷是否處於郊外／旅途環境 */
export function isOutskirtsContext(
  state?: Pick<GameState, 'area' | 'areas' | 'travel'> | null,
  areaOverride?: { kind?: string; key?: string } | null,
): boolean {
  if (areaOverride) return isOutskirtsArea(areaOverride)
  if (!state) return false
  if (state.travel) return true
  const areaObj = state.area ? state.areas?.[state.area] : undefined
  if (areaObj) return isOutskirtsArea(areaObj)
  if (state.area) return isOutskirtsArea({ key: state.area })
  return false
}

/** 取得角色目前保存的裝束模式（未設定或無效時為 'auto'） */
export function getCharOutfitMode(
  state: Pick<GameState, 'charOutfits'> | null | undefined,
  id?: string,
): string {
  if (!id) return 'auto'
  const key = id.toLowerCase()
  const spec = CHAR_OUTFIT_SPECS[key]
  if (!spec) return 'auto'
  const raw = state?.charOutfits?.[key]
  if (raw && spec.options.some((o) => o.mode === raw)) return raw
  return 'auto'
}

/** 設定入隊角色的外觀裝束模式（選回 'auto' 時清除覆寫鍵以保持存檔整潔） */
export function setCharOutfitMode(state: GameState, id: string, mode: string): boolean {
  const key = id.toLowerCase()
  const spec = CHAR_OUTFIT_SPECS[key]
  if (!spec || !spec.options.some((o) => o.mode === mode)) return false
  if (mode === 'auto') {
    if (state.charOutfits) {
      delete state.charOutfits[key]
      if (Object.keys(state.charOutfits).length === 0) delete state.charOutfits
    }
    return true
  }
  if (!state.charOutfits) state.charOutfits = {}
  state.charOutfits[key] = mode
  return true
}

/**
 * 解析角色在目前情境下實際應使用的立繪／像素精靈 ID：
 * - 非多裝束角色：原樣回傳
 * - 入隊且玩家已自選固定裝束：採用玩家選擇
 * - 其餘情況（未入隊或選為 'auto'）：城內採 defaultVariantId、郊外／旅途採 outskirtsVariantId
 */
export function resolveCharVariantId(id: string | undefined, ctx?: CharOutfitContext): string | undefined {
  if (!id) return id
  const key = id.toLowerCase()
  const spec = CHAR_OUTFIT_SPECS[key]
  if (!spec) return id

  const effectiveMode = ctx?.outfitMode
    ?? (isCharInParty(ctx?.state, key) ? getCharOutfitMode(ctx?.state, key) : 'auto')

  if (effectiveMode !== 'auto') {
    const opt = spec.options.find((o) => o.mode === effectiveMode)
    if (opt?.variantId) return opt.variantId
  }

  const outskirts = ctx?.outskirts ?? isOutskirtsContext(ctx?.state, ctx?.area)
  return outskirts ? spec.outskirtsVariantId : spec.defaultVariantId
}

/** 取得目前實際生效的裝束名稱（例如「白金王冠」或「旅人便服」） */
export function activeCharOutfitLabel(id: string | undefined, ctx?: CharOutfitContext): string {
  if (!id) return ''
  const spec = CHAR_OUTFIT_SPECS[id.toLowerCase()]
  if (!spec) return ''
  const vid = resolveCharVariantId(id, ctx)
  return spec.options.find((o) => o.variantId === vid)?.label ?? ''
}

// 通用角色立繪隨機池：依「職業 + 性別」為沒有自訂圖／固定 NPC 專屬圖的角色分配穩定立繪。
// - 圖片清單由 tools/portraits/build_pool.py 掃描 _portrait_pool_raw/ 自動產生至 src/data/portraitPoolManifest.json。
// - 每筆條目同時提供：
//   1. full：完整全身立繪（角色詳情「角色設定」頁、關係詳情大框與點開放大）
//   2. avatar：精準裁剪「頭部＋頸肩一小部分」的 1:1 正方形頭像（左上角大圓框與全遊戲小頭像）

import manifestJson from '@/data/portraitPoolManifest.json'
import { npcRecord } from './npcs'
import type { Character, GameState, NpcRecord } from './types'

export type PoolGender = 'male' | 'female'

export interface PoolPortraitEntry {
  id: string
  /** 相對 public/ 的全身立繪路徑 */
  full: string
  /** 相對 public/ 的頭部特寫頭像路徑 */
  avatar: string
}

export interface ResolvedPoolPortrait {
  id: string
  classId: string
  gender: PoolGender
  /** 加上 BASE_URL 後可直接放進 <img :src> 的全身立繪網址 */
  full: string
  /** 加上 BASE_URL 後可直接放進 <img :src> 的頭部特寫頭像網址 */
  avatar: string
  /** 在該職業＋性別池中的 0-based 索引與總數 */
  index: number
  total: number
}

interface PortraitPoolManifest {
  version: number
  classes: Record<string, { male: PoolPortraitEntry[]; female: PoolPortraitEntry[] }>
}

const MANIFEST = manifestJson as PortraitPoolManifest
const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'

function withBase(rel: string): string {
  return `${BASE}${rel.replace(/^\/+/, '')}`
}

/** 穩定 32-bit FNV-1a 雜湊，確保同一存檔的同一角色每次開啟都抽到同一張立繪 */
function fnv1a(text: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** 將角色性別欄位歸一為 'male' | 'female'；未指定時以穩定雜湊決定 */
export function normalizePoolGender(gender: string | undefined, fallbackSeed = ''): PoolGender {
  const g = (gender ?? '').trim().toLowerCase()
  if (g === 'female' || g === 'f' || g === '女' || g === '女性' || g === 'woman' || g === 'girl') return 'female'
  if (g === 'male' || g === 'm' || g === '男' || g === '男性' || g === 'man' || g === 'boy') return 'male'
  // 跨性別或特殊性別字樣按常見傾向匹配
  if (g.includes('女') || g.includes('futa') || g.includes('扶她') || g.includes('娘')) return 'female'
  if (g.includes('男')) return 'male'
  return fnv1a(`gender:${fallbackSeed}`) % 2 === 0 ? 'male' : 'female'
}

/** 查詢指定職業＋性別在通用角色池中可用的立繪清單 */
export function poolEntriesFor(classId: string | undefined, gender: PoolGender): PoolPortraitEntry[] {
  if (!classId) return []
  const bucket = MANIFEST.classes[classId]
  if (!bucket) return []
  return bucket[gender] ?? []
}

/** 找出角色（隊伍成員或 NPC）的職業、性別與手動挑選的池中立繪 ID */
function subjectMeta(state: Pick<GameState, 'party' | 'npcs'>, id: string): {
  classId?: string
  gender?: string
  preferredId?: string
  member?: Character
  rec?: NpcRecord
} | undefined {
  const member = state.party?.find((m) => m.id === id)
  if (member) {
    return { classId: member.class, gender: member.gender, preferredId: member.poolPortraitId, member }
  }
  const rec = npcRecord(state as GameState, id)
  if (rec) {
    return {
      classId: rec.character?.class ?? rec.class,
      gender: rec.character?.gender ?? rec.gender,
      preferredId: rec.character?.poolPortraitId ?? rec.poolPortraitId,
      rec,
    }
  }
  return undefined
}

/** 依角色職業與性別從通用立繪池解析出對應的全身立繪與頭部頭像（該職業池暫無圖時回傳 undefined） */
export function resolvePoolPortrait(
  state: Pick<GameState, 'seed' | 'party' | 'npcs'> | null | undefined,
  id: string,
): ResolvedPoolPortrait | undefined {
  if (!state || !id) return undefined
  const meta = subjectMeta(state, id)
  if (!meta?.classId) return undefined
  const gender = normalizePoolGender(meta.gender, `${state.seed}:${id}`)
  const entries = poolEntriesFor(meta.classId, gender)
  if (!entries.length) return undefined

  let idx = meta.preferredId ? entries.findIndex((e) => e.id === meta.preferredId) : -1
  if (idx < 0) {
    idx = fnv1a(`${state.seed}:${id}:${meta.classId}:${gender}`) % entries.length
  }
  const picked = entries[idx]!
  return {
    id: picked.id,
    classId: meta.classId,
    gender,
    full: withBase(picked.full),
    avatar: withBase(picked.avatar),
    index: idx,
    total: entries.length,
  }
}

/** 在同職業＋性別的通用立繪池中切換下一張（或上一張），寫入角色記錄以保持持久 */
export function cyclePoolPortrait(state: GameState, id: string, step = 1): ResolvedPoolPortrait | undefined {
  const cur = resolvePoolPortrait(state, id)
  if (!cur || cur.total <= 1) return cur
  const entries = poolEntriesFor(cur.classId, cur.gender)
  const nextIdx = (cur.index + step + entries.length) % entries.length
  const next = entries[nextIdx]!
  const meta = subjectMeta(state, id)
  if (meta?.member) meta.member.poolPortraitId = next.id
  if (meta?.rec) {
    meta.rec.poolPortraitId = next.id
    if (meta.rec.character) meta.rec.character.poolPortraitId = next.id
  }
  return resolvePoolPortrait(state, id)
}

/** 回傳目前已入庫的通用角色池統計（總張數與各職業男女數量） */
export function poolStats(): { total: number; byClass: Record<string, { male: number; female: number }> } {
  let total = 0
  const byClass: Record<string, { male: number; female: number }> = {}
  for (const [cls, genders] of Object.entries(MANIFEST.classes)) {
    const m = genders.male?.length ?? 0
    const f = genders.female?.length ?? 0
    byClass[cls] = { male: m, female: f }
    total += m + f
  }
  return { total, byClass }
}

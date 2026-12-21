// 冒險日誌 AI 正文的收藏：將喜歡的 AI 正文快照存在存檔裡（GameState.favoriteLogs），
// 即使該則舊日誌日後被封存或重新改寫，收藏的內容依然保留。
import type { FavoriteLogEntry, GameState } from './types'

export function favoriteLogsOf(state: GameState | null | undefined): FavoriteLogEntry[] {
  return state?.favoriteLogs ?? []
}

export function isFavoriteLog(state: GameState | null | undefined, reportId: string): boolean {
  return !!state?.favoriteLogs?.some((item) => item.id === reportId)
}

/** 切換收藏狀態：已存在則取消收藏，否則存為最新一筆；回傳切換後是否為已收藏。 */
export function toggleFavoriteLog(
  state: GameState,
  entry: Omit<FavoriteLogEntry, 'savedAt'> & { savedAt?: number },
  on = !isFavoriteLog(state, entry.id),
): boolean {
  const rest = (state.favoriteLogs ?? []).filter((item) => item.id !== entry.id)
  if (on) {
    const images = entry.images?.length ? entry.images.map((img) => ({ ...img })) : undefined
    const cg = entry.cg?.length ? entry.cg.map((c) => ({ ...c })) : undefined
    const next: FavoriteLogEntry = {
      id: entry.id,
      kind: entry.kind,
      time: { ...entry.time },
      scene: entry.scene,
      summary: entry.summary,
      story: entry.story,
      ...(images ? { images } : {}),
      ...(cg ? { cg } : {}),
      savedAt: entry.savedAt ?? Date.now(),
    }
    state.favoriteLogs = [next, ...rest]
    return true
  }
  if (rest.length) state.favoriteLogs = rest
  else delete state.favoriteLogs
  return false
}

/** 從收藏清單移除指定日誌。 */
export function removeFavoriteLog(state: GameState, reportId: string): boolean {
  const prev = state.favoriteLogs
  if (!prev?.length) return false
  const rest = prev.filter((item) => item.id !== reportId)
  if (rest.length === prev.length) return false
  if (rest.length) state.favoriteLogs = rest
  else delete state.favoriteLogs
  return true
}

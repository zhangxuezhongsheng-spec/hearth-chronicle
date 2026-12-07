/**
 * 跑團桌面懸浮 HUD 等比例縮放計算：
 * - 以 1600×940（展開日誌書本）或 1140×940（收起書本全屏賞桌）為 1:1 基準畫布
 * - 視窗化變窄或變矮時平滑等比例縮小（最低 0.52），確保左上欄、左下主角卡、頂部 DM 三卡、
 *   中央沙盒地圖板、底部快捷條與右側日誌書本在任何桌面視窗尺寸下互不重疊、不遮擋按鈕
 */
export const HUD_DESIGN_W_TOME = 1600
export const HUD_DESIGN_W_SOLO = 1140
export const HUD_DESIGN_H = 940
export const HUD_MIN_SCALE = 0.52

export function computeTabletopHudScale(viewportW: number, viewportH: number, tomeOpen: boolean): number {
  if (!Number.isFinite(viewportW) || !Number.isFinite(viewportH) || viewportW <= 0 || viewportH <= 0) {
    return 1
  }
  const designW = tomeOpen ? HUD_DESIGN_W_TOME : HUD_DESIGN_W_SOLO
  const raw = Math.min(1, viewportW / designW, viewportH / HUD_DESIGN_H)
  const clamped = Math.max(HUD_MIN_SCALE, raw)
  return Math.round(clamped * 1000) / 1000
}

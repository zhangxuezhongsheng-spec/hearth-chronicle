/** 桌面战棋的纯视觉参数；不进入战斗规则或存档。 */
export const PSEUDO_3D_TILT_DEG = 44
export const PSEUDO_3D_PERSPECTIVE_PX = 1150

/**
 * 在桌面容器内计算倾斜棋盘的原格尺寸。
 * 既考虑 rotateX 后纵向压缩，也考虑透视下前排底边被放大的横向宽幅，避免棋盘左右被裁切。
 */
export function pseudo3dCellSize(width: number, height: number, cols: number, rows: number): number | null {
  if (width < 80 || height < 80 || cols < 1 || rows < 1) return null
  const rad = (PSEUDO_3D_TILT_DEG * Math.PI) / 180
  const padX = 40
  const padY = 28
  // 预留前排透视横向放大系数（约 1.12~1.16），保证最宽底边稳稳落在容器内
  const maxW = Math.floor(((width - padX) * 0.87 - (cols - 1)) / cols)
  // 旋转后的纵向占用约为 rows * cos(tilt)，另留 1.55 格给后排直立卡牌顶部与前排 3D 底座厚度
  const projectedRows = rows * Math.cos(rad) + 1.55
  const maxH = Math.floor((height - padY) / projectedRows)
  return Math.max(28, Math.min(maxW, maxH))
}

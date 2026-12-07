import type { Area, Cell, FurnitureDir } from './grid'

/**
 * 家具真實占地格數（以 down 基準朝向計 [w, h]）與精細視覺比例。
 * - 旋轉至 left / right（90° 橫豎切換）時自動互換為 [h, w]。
 * - 讓大床（2×2、1×2↔2×1）、長桌與工坊（2×1↔1×2）、標準櫃架（1×1）、
 *   以及小盆栽／地球儀／石燈籠／醃缸等小擺件拉開清晰真實的體量層次。
 */

export interface FootprintSpec {
  /** 朝下（down）時的 [寬格數, 高格數] */
  size: readonly [number, number]
  /** 在所占格框內的視覺比例（小物件 0.72~0.82，標準 0.90~1.05） */
  scale: number
}

const FOOTPRINTS: Record<string, FootprintSpec> = {
  // === 2×2 大型核心家具 ===
  四柱大床: { size: [2, 2], scale: 1.02 },
  噴水池: { size: [2, 2], scale: 0.98 },

  // === 1×2 豎床（橫擺旋轉自動變 2×1）===
  木板床: { size: [1, 2], scale: 0.98 },
  羽毛床: { size: [1, 2], scale: 1.0 },
  真空拘束床: { size: [1, 2], scale: 0.96 },

  // === 2×1 長桌、大型工坊、大地毯與屏風（豎擺旋轉自動變 1×2）===
  書桌: { size: [2, 1], scale: 0.98 },
  茶几: { size: [2, 1], scale: 0.94 },
  羊毛地毯: { size: [2, 1], scale: 1.0 },
  屏風: { size: [2, 1], scale: 0.98 },
  石砌大灶: { size: [2, 1], scale: 1.02 },
  鍛造爐: { size: [2, 1], scale: 1.02 },
  木工坊: { size: [2, 1], scale: 0.98 },
  鞣皮工坊: { size: [2, 1], scale: 0.98 },
  珠寶工作台: { size: [2, 1], scale: 0.98 },
  煉金實驗室: { size: [2, 1], scale: 1.0 },
  燻製架: { size: [2, 1], scale: 0.96 },
  拘束台: { size: [2, 1], scale: 0.94 },

  // === 1×1 飽滿立櫃／壁爐／大型機具 ===
  壁爐: { size: [1, 1], scale: 1.08 },
  大型織布機: { size: [1, 1], scale: 1.06 },
  書架: { size: [1, 1], scale: 1.04 },
  地窖貨架: { size: [1, 1], scale: 1.04 },
  衣櫃: { size: [1, 1], scale: 1.04 },
  石雕像: { size: [1, 1], scale: 1.04 },
  傳送陣: { size: [1, 1], scale: 1.06 },

  // === 1×1 標準中件 ===
  鐵皮櫃: { size: [1, 1], scale: 0.96 },
  保險箱: { size: [1, 1], scale: 0.90 },
  木箱: { size: [1, 1], scale: 0.88 },
  橡木桶: { size: [1, 1], scale: 0.92 },
  搖籃: { size: [1, 1], scale: 0.90 },
  菜圃: { size: [1, 1], scale: 0.98 },
  菇床: { size: [1, 1], scale: 0.98 },
  織錦掛毯: { size: [1, 1], scale: 0.96 },
  竹簾: { size: [1, 1], scale: 0.96 },
  犬籠: { size: [1, 1], scale: 0.94 },
  刑架: { size: [1, 1], scale: 0.94 },
  調教台: { size: [1, 1], scale: 0.88 },
  三角木馬: { size: [1, 1], scale: 0.88 },

  // === 1×1 精緻小擺件（明顯小一圈，拉開空間層次）===
  石燈籠: { size: [1, 1], scale: 0.82 },
  盆栽: { size: [1, 1], scale: 0.76 },
  醃缸: { size: [1, 1], scale: 0.76 },
  地球儀: { size: [1, 1], scale: 0.74 },
  罰跪板: { size: [1, 1], scale: 0.72 },
}

export function furnitureBaseSize(name: string | undefined | null): readonly [number, number] {
  if (!name) return [1, 1]
  return FOOTPRINTS[name]?.size ?? [1, 1]
}

export function furnitureFootprint(name: string | undefined | null, dir?: FurnitureDir): { w: number; h: number } {
  const [bw, bh] = furnitureBaseSize(name)
  if (dir === 'left' || dir === 'right') return { w: bh, h: bw }
  return { w: bw, h: bh }
}

export function furnitureVisualScale(name: string | undefined | null): number {
  if (!name) return 0.94
  return FOOTPRINTS[name]?.scale ?? 0.94
}

export function furnitureCells(ax: number, ay: number, w: number, h: number): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = []
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      out.push({ x: ax + dx, y: ay + dy })
    }
  }
  return out
}

/** 站在多格家具的任一格（主格或附屬格）時，回傳該家具的主格座標與 Cell */
export function resolveFurnitureAnchor(
  area: Area | undefined,
  x: number,
  y: number,
): { x: number; y: number; cell: Cell } | undefined {
  if (!area || x < 0 || y < 0 || x >= area.width || y >= area.height) return undefined
  const c = area.cells[y * area.width + x]
  if (!c) return undefined
  if (c.furniture) return { x, y, cell: c }
  if (c.furnitureAnchor) {
    const { x: ax, y: ay } = c.furnitureAnchor
    if (ax >= 0 && ay >= 0 && ax < area.width && ay < area.height) {
      const ac = area.cells[ay * area.width + ax]
      if (ac?.furniture) return { x: ax, y: ay, cell: ac }
    }
  }
  return undefined
}

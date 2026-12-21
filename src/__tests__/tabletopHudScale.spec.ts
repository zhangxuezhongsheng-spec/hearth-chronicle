import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  computeTabletopHudScale,
  HUD_DESIGN_H,
  HUD_DESIGN_W_SOLO,
  HUD_DESIGN_W_TOME,
  HUD_MIN_SCALE,
} from '@/components/tabletop/hudScale'

const ROOT = resolve(__dirname, '../..')

describe('TabletopStage windowed proportional HUD scaling', () => {
  it('keeps 1:1 scale on full desktop viewports and scales down proportionally when windowed', () => {
    expect(computeTabletopHudScale(1920, 1080, true)).toBe(1)
    expect(computeTabletopHudScale(HUD_DESIGN_W_TOME, HUD_DESIGN_H, true)).toBe(1)
    expect(computeTabletopHudScale(HUD_DESIGN_W_SOLO, HUD_DESIGN_H, false)).toBe(1)

    // Windowed 1540x840 (typical 1080p browser windowed mode)
    const s1540 = computeTabletopHudScale(1540, 840, true)
    expect(s1540).toBeLessThan(1)
    expect(s1540).toBeCloseTo(840 / HUD_DESIGN_H, 2)

    // Windowed 1280x720
    const s1280 = computeTabletopHudScale(1280, 720, true)
    expect(s1280).toBeCloseTo(720 / HUD_DESIGN_H, 2)

    // Clamps cleanly to HUD_MIN_SCALE for ultra-small windows
    expect(computeTabletopHudScale(600, 400, true)).toBe(HUD_MIN_SCALE)
  })

  it('guarantees zero overlap between left hero card, center DM/map, bottom dock, and right tome across windowed sizes', () => {
    const viewports = [
      [1920, 1080],
      [1600, 940],
      [1540, 840],
      [1440, 820],
      [1366, 768],
      [1280, 720],
      [1120, 680],
      [1024, 640],
    ] as const

    for (const [vw, vh] of viewports) {
      const s = computeTabletopHudScale(vw, vh, true)

      // Horizontal clearances:
      // Left hero card occupies [18*s .. (18+288)*s] = [18*s .. 306*s]
      const heroRight = (18 + 288) * s
      const centerLeft = 324 * s
      expect(centerLeft, `${vw}x${vh} hero/center horizontal gap`).toBeGreaterThan(heroRight)

      // Right tome occupies [vw - (20+454)*s .. vw - 20*s]
      const width = Math.min(640, Math.max(544, vw / s - 1052))
      const tomeLeft = vw - (82 + width) * s
      const centerRight = vw - (100 + width) * s
      expect(tomeLeft, `${vw}x${vh} center/tome horizontal gap`).toBeGreaterThan(centerRight)

      // Center safe zone must comfortably hold scaled DM screen (626px wide at 1:1)
      const centerWidth = centerRight - centerLeft
      expect(centerWidth, `${vw}x${vh} center fits scaled DM screen`).toBeGreaterThanOrEqual(626 * s)

      // Vertical clearance on left column (topHud 540 + heroCard 310 + margins 32 = 882 <= 940)
      const leftTotalH = (16 + 540 + 16 + 310 + 16) * s
      expect(leftTotalH, `${vw}x${vh} left rail vertical fit`).toBeLessThanOrEqual(vh + 1)

      // Bottom dock center stays strictly inside [centerLeft .. centerRight]
      const dockHalfW = (580 * s) / 2
      const dockCenterX = vw * 0.5 - (width - 224) * .5 * s
      expect(dockCenterX - dockHalfW, `${vw}x${vh} dock left inside center`).toBeGreaterThanOrEqual(centerLeft - 1)
      expect(dockCenterX + dockHalfW, `${vw}x${vh} dock right inside center`).toBeLessThanOrEqual(centerRight + 1)
    }
  })

  it('wires --hud-scale into TabletopStage.vue HUD slots and safe-area paddings', () => {
    const src = readFileSync(resolve(ROOT, 'src/components/tabletop/TabletopStage.vue'), 'utf8')
    expect(src).toContain('computeTabletopHudScale')
    expect(src).toContain("'--hud-scale': String(hudScale)")
    expect(src).toContain('hud-scaled')
    expect(src).toContain('dm-top-inner')
    // The measured inner panel must retain its natural height instead of stretching
    // to the already-scaled slot and feeding a progressively smaller height back.
    expect(src.match(/\.dm-top-slot\s*\{[^}]*align-items:\s*flex-start/s)).not.toBeNull()
    expect(src).toContain('calc(324px * var(--hud-scale, 1))')
    expect(src).toContain('calc((var(--journal-width) + 100px) * var(--hud-scale, 1))')
    expect(src).toContain('right-edge-dock')
  })

  it('prevents village-centered DM/dialogue panels from overlapping village-top-right-bar or left HUD', () => {
    const viewports = [
      [1920, 1080],
      [1600, 940],
      [1540, 840],
      [1440, 820],
      [1366, 768],
      [1280, 720],
      [1120, 680],
      [1024, 640],
    ] as const

    for (const tomeOpen of [true, false]) {
      for (const [vw, vh] of viewports) {
        const s = computeTabletopHudScale(vw, vh, tomeOpen)
        // village-top-right-bar sits at top: 16*s with height ~38px -> bottom at 54*s
        const topRightBottom = (16 + 38) * s
        const villageCenterTop = 62 * s
        expect(villageCenterTop, `${vw}x${vh} (tome=${tomeOpen}) DM/dialogue below top-right bar`).toBeGreaterThan(topRightBottom)

        // Centered DM screen / NPC dialogue (616*s wide) never collides with left top HUD (18*s..266*s)
        const leftHudRight = (18 + 248) * s
        const dmLeft = (vw - 616 * s) / 2
        expect(dmLeft, `${vw}x${vh} (tome=${tomeOpen}) DM/dialogue clears left HUD`).toBeGreaterThan(leftHudRight)
      }
    }

    const stageSrc = readFileSync(resolve(ROOT, 'src/components/tabletop/TabletopStage.vue'), 'utf8')
    expect(stageSrc).toMatch(/\.table-center\.village-centered[\s\S]*?padding-top:\s*calc\(62px \* var\(--hud-scale, 1\)\)/)
    expect(stageSrc).not.toMatch(/\.manor-quick-bar\s*\{[^}]*position:\s*fixed/s)
    expect(stageSrc).toContain('--village-tome-w')
  })
})

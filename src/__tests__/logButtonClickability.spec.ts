import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const srcRoot = resolve(__dirname, '..')

function readSrc(relPath: string): string {
  return readFileSync(resolve(srcRoot, relPath), 'utf8')
}

function getCssBlock(source: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`)
  const match = source.match(re)
  if (!match) throw new Error(`CSS selector not found: ${selector}`)
  return match[1]!
}

function getZIndex(source: string, selector: string): number {
  const block = getCssBlock(source, selector)
  const match = block.match(/z-index:\s*(\d+)/)
  if (!match) throw new Error(`z-index not found for selector: ${selector}`)
  return Number(match[1])
}

function getPx(block: string, prop: string): number {
  const re = new RegExp(`${prop}:\\s*(-?\\d+(?:\\.\\d+)?)px`)
  const match = block.match(re)
  if (!match) throw new Error(`${prop} not found in CSS block: ${block}`)
  return Number(match[1])
}

describe('log button clickability regressions', () => {
  it('keeps TabletopStage log tome and restore tab above dialogue center and below modal backdrop', () => {
    const stage = readSrc('components/tabletop/TabletopStage.vue')

    const vtrZ = getZIndex(stage, '.village-top-right-bar')
    const hasDialogueZ = getZIndex(stage, '.table-center.has-dialogue')
    const tomeZ = getZIndex(stage, '.floating-tome')
    const restoreZ = getZIndex(stage, '.tome-restore-tab')
    const drawerZ = getZIndex(stage, '.drawer-backdrop')

    expect(hasDialogueZ).toBeGreaterThan(vtrZ)
    expect(tomeZ).toBeGreaterThan(hasDialogueZ)
    expect(restoreZ).toBeGreaterThan(hasDialogueZ)
    expect(drawerZ).toBeGreaterThan(restoreZ)

    const cornerBlock = getCssBlock(stage, '.tome-resize-corner')
    expect(getPx(cornerBlock, 'width')).toBeLessThanOrEqual(16)
    expect(getPx(cornerBlock, 'height')).toBeLessThanOrEqual(16)
    expect(getPx(cornerBlock, 'top')).toBe(-6)
    expect(getPx(cornerBlock, 'left')).toBe(-6)

    const topBlock = getCssBlock(stage, '.tome-resize-top')
    expect(getPx(topBlock, 'top')).toBeLessThanOrEqual(-6)

    const leftBlock = getCssBlock(stage, '.tome-resize-left')
    expect(getPx(leftBlock, 'left')).toBeLessThanOrEqual(-6)
  })

  it('keeps MobileGame floating log orb resilient to WebView pointer quirks and finger jitter', () => {
    const mobile = readSrc('components/mobile/MobileGame.vue')

    expect(mobile).toContain('@click="onOrbClick"')
    const thresholdMatch = mobile.match(/const ORB_DRAG_THRESHOLD = (\d+)/)
    expect(thresholdMatch).not.toBeNull()
    expect(Number(thresholdMatch![1])).toBeGreaterThanOrEqual(12)

    const pointerDownMatch = mobile.match(/function onOrbPointerDown\(e: PointerEvent\)\s*\{([\s\S]*?)\n\}/)
    expect(pointerDownMatch).not.toBeNull()
    const body = pointerDownMatch![1]!
    const stateIdx = body.indexOf('orbDragState = {')
    const captureIdx = body.indexOf('setPointerCapture')
    expect(stateIdx).toBeGreaterThan(-1)
    expect(captureIdx).toBeGreaterThan(stateIdx)
    expect(body).toMatch(/try\s*\{[\s\S]*setPointerCapture[\s\S]*\}\s*catch/)

    expect(mobile).toContain('clearSkipNextClick()')
  })

  it('explicitly hides closed favorite log lightbox dialog', () => {
    const fav = readSrc('components/FavoriteLogsDialog.vue')
    const closedBlock = getCssBlock(fav, '.fav-lightbox:not([open])')
    expect(closedBlock).toMatch(/display:\s*none/)
  })
})

// 5E 衍生子職業 72 技能專屬 VFX 完整渲染＆管線驗證套件
// 覆蓋：
// 1. data/rules/abilities.json 全部 72 個 sc_* 技能 100% 雙鍵映射（abilityId ＋ 繁體技能名 ＋ 戰鬥日誌前綴）
// 2. 18 套 SubclassVfxPreset 全數啟用無閒置原型
// 3. 72/72 技能專屬音效 sfxKindForElement 精準對齊 sfxHint
// 4. 針對全部 72 個技能逐幀執行 initSubclassVfx + renderSubclassVfx（2D 棋盤／3D 桌遊棋盤／多目標暴擊／空目標＆零距離極端情境），
//    嚴格斷言 0 例外、0 NaN/Infinity、0 負半徑、ctx.save()/restore() 完全配對，且每個技能皆有真實繪製輸出！

import { describe, expect, it } from 'vitest'
import abilitiesData from '../../data/rules/abilities.json'
import { sfxKindForElement } from '../fx/combatSfx'
import type { MartialRenderHelpers, MartialRenderHost } from '../fx/martialVfxRenderer'
import { SUBCLASS_VFX_ALL_ENTRIES, resolveSubclassVfx } from '../fx/subclassVfxCatalog'
import { initSubclassVfx, isSubclassVfxPreset, renderSubclassVfx } from '../fx/subclassVfxRenderer'
import { SUBCLASS_VFX_PRESET_SET } from '../fx/subclassVfx/types'

interface RawAbility {
  id: string
  name: string
  source?: string
}

const ALL_SC_ABILITIES: RawAbility[] = (abilitiesData.abilities as RawAbility[]).filter(
  (a) => a.id.startsWith('sc_') || a.source === 'subclass',
)

function createSpyCanvasCtx() {
  const issues: string[] = []
  let saveDepth = 0
  let drawOps = 0

  const assertFinite = (method: string, vals: number[]) => {
    for (let i = 0; i < vals.length; i++) {
      if (!Number.isFinite(vals[i]!)) {
        issues.push(`${method} arg[${i}] is non-finite: ${vals[i]}`)
      }
    }
  }

  const gradStub = {
    addColorStop: (_offset: number, _color: string) => {
      if (!Number.isFinite(_offset) || _offset < 0 || _offset > 1) {
        issues.push(`addColorStop invalid offset: ${_offset}`)
      }
    },
  }

  const ctx: Record<string, unknown> = {
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    shadowBlur: 0,
    shadowColor: 'transparent',
    font: '12px sans-serif',
    textAlign: 'center',
    textBaseline: 'middle',
    save: () => { saveDepth++ },
    restore: () => {
      saveDepth--
      if (saveDepth < 0) issues.push(`restore() underflow: depth=${saveDepth}`)
    },
    translate: (x: number, y: number) => assertFinite('translate', [x, y]),
    rotate: (a: number) => assertFinite('rotate', [a]),
    scale: (x: number, y: number) => assertFinite('scale', [x, y]),
    setLineDash: (_d: number[]) => {},
    beginPath: () => {},
    closePath: () => {},
    moveTo: (x: number, y: number) => assertFinite('moveTo', [x, y]),
    lineTo: (x: number, y: number) => assertFinite('lineTo', [x, y]),
    quadraticCurveTo: (cpx: number, cpy: number, x: number, y: number) =>
      assertFinite('quadraticCurveTo', [cpx, cpy, x, y]),
    bezierCurveTo: (cp1x: number, cp1y: number, cp2x: number, cp2y: number, x: number, y: number) =>
      assertFinite('bezierCurveTo', [cp1x, cp1y, cp2x, cp2y, x, y]),
    arc: (x: number, y: number, r: number, s: number, e: number) => {
      assertFinite('arc', [x, y, r, s, e])
      if (r < 0) issues.push(`arc negative radius: ${r}`)
    },
    ellipse: (x: number, y: number, rx: number, ry: number, rot: number, s: number, e: number) => {
      assertFinite('ellipse', [x, y, rx, ry, rot, s, e])
      if (rx < 0 || ry < 0) issues.push(`ellipse negative radius: rx=${rx}, ry=${ry}`)
    },
    rect: (x: number, y: number, w: number, h: number) => assertFinite('rect', [x, y, w, h]),
    fillRect: (x: number, y: number, w: number, h: number) => {
      assertFinite('fillRect', [x, y, w, h])
      drawOps++
    },
    strokeRect: (x: number, y: number, w: number, h: number) => {
      assertFinite('strokeRect', [x, y, w, h])
      drawOps++
    },
    fill: () => { drawOps++ },
    stroke: () => { drawOps++ },
    fillText: (_txt: string, x: number, y: number) => {
      assertFinite('fillText', [x, y])
      drawOps++
    },
    strokeText: (_txt: string, x: number, y: number) => {
      assertFinite('strokeText', [x, y])
      drawOps++
    },
    createLinearGradient: (x0: number, y0: number, x1: number, y1: number) => {
      assertFinite('createLinearGradient', [x0, y0, x1, y1])
      return gradStub
    },
    createRadialGradient: (x0: number, y0: number, r0: number, x1: number, y1: number, r1: number) => {
      assertFinite('createRadialGradient', [x0, y0, r0, x1, y1, r1])
      if (r0 < 0 || r1 < 0) issues.push(`createRadialGradient negative radius: r0=${r0}, r1=${r1}`)
      return gradStub
    },
  }

  return {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    getIssues: () => issues,
    getSaveDepth: () => saveDepth,
    getDrawOps: () => drawOps,
  }
}

function makeHelpers(sp: MartialRenderHost): MartialRenderHelpers {
  const rand = (seed: number) => {
    const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123
    return x - Math.floor(x)
  }
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
  return {
    rand,
    clamp,
    easeOutCubic: (t: number) => {
      const u = 1 - clamp(t, 0, 1)
      return 1 - u * u * u
    },
    easeInQuad: (t: number) => {
      const u = clamp(t, 0, 1)
      return u * u
    },
    drawShockRing: (ctx, x, y, r, lineW, color, alpha, tiltY = 0.72) => {
      if (r <= 0.1 || alpha <= 0.01) return
      ctx.save()
      ctx.translate(x, y)
      ctx.scale(1, tiltY)
      ctx.strokeStyle = color
      ctx.lineWidth = Math.max(1, lineW)
      ctx.beginPath()
      ctx.arc(0, 0, r, 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()
    },
    drawGlowOrb: (ctx, x, y, r, core, mid, outer, alpha = 1) => {
      if (r <= 0.1 || alpha <= 0.01) return
      ctx.save()
      const g = ctx.createRadialGradient(x, y, 0, x, y, r)
      g.addColorStop(0, core)
      g.addColorStop(0.5, mid)
      g.addColorStop(1, outer)
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    },
    burstParticles: (cx, cy, count, nowT, opts) => {
      for (let i = 0; i < count; i++) {
        sp.particles.push({
          x: cx,
          y: cy,
          vx: 0,
          vy: 0,
          size: opts.sizeMin,
          color: opts.colors[i % opts.colors.length] ?? '#fff',
          alpha: 1,
          born: nowT,
          life: opts.lifeMin,
          shape: opts.shape,
          gravity: opts.gravity ?? 0,
          drag: opts.drag ?? 0.95,
          rot: 0,
          vrot: 0,
        })
      }
    },
    triggerShakeOnce: () => {
      sp.shaken = true
    },
    emitShake: () => {},
  }
}

describe('5E 衍生子職業 72 技能專屬 VFX 完整驗證', () => {
  it('abilities.json 全部 72 個 sc_* 子職技能皆有專屬 VFX 映射且支援 ID／中文名／帶前綴日誌查詢', () => {
    expect(ALL_SC_ABILITIES.length).toBe(72)
    expect(SUBCLASS_VFX_ALL_ENTRIES.length).toBe(72)

    const usedPresets = new Set<string>()
    for (const ab of ALL_SC_ABILITIES) {
      const byId = resolveSubclassVfx({ abilityId: ab.id })
      const byName = resolveSubclassVfx({ action: ab.name })
      const byPrefixed = resolveSubclassVfx({ action: `（反擊）${ab.name}` })

      expect(byId, `abilityId ${ab.id} 未映射`).not.toBeNull()
      expect(byName, `中文技能名 ${ab.name} 未映射`).not.toBeNull()
      expect(byPrefixed, `帶前綴名稱 （反擊）${ab.name} 未映射`).not.toBeNull()

      expect(byName!.abilityId).toBe(ab.id)
      expect(byId!.preset).toBe(byName!.preset)
      expect(byId!.variant).toBe(byName!.variant)
      expect(isSubclassVfxPreset(byName!.preset)).toBe(true)
      expect(byName!.durationMs).toBeGreaterThanOrEqual(600)
      expect(byName!.primary).toMatch(/^#/)
      expect(byName!.ink).toMatch(/^#/)
      expect(byName!.sfxHint).toBeTruthy()

      usedPresets.add(byName!.preset)
    }

    // 全部 18 套子職 VFX 原型都必須有對應技能使用（0 閒置原型）
    expect(usedPresets.size).toBe(SUBCLASS_VFX_PRESET_SET.size)
    for (const preset of SUBCLASS_VFX_PRESET_SET) {
      expect(usedPresets.has(preset), `原型 ${preset} 未被任何技能使用`).toBe(true)
    }
  })

  it('全部 72 個子職技能透過 sfxKindForElement 皆精準回傳對應主題音效（非盲目降級）', () => {
    for (const ab of ALL_SC_ABILITIES) {
      const spec = resolveSubclassVfx({ action: ab.name })!
      const sfx = sfxKindForElement(undefined, ab.name)
      expect(sfx, `技能 ${ab.name} 音效不符`).toBe(spec.sfxHint)
    }
  })

  it('全部 72 個技能於 2D 棋盤／3D 桌遊棋盤／空目標＆零距離極端情境下逐幀渲染 0 錯誤、0 NaN、堆疊完全平衡且皆有真實繪製輸出', () => {
    const sampleTs = [0, 0.12, 0.28, 0.42, 0.58, 0.76, 0.94]

    const scenarios = [
      {
        label: '2D_single',
        cw: 640,
        ch: 420,
        unitR: 36,
        fromX: 160,
        fromY: 220,
        targets: [{ x: 460, y: 190 }],
        crit: false,
      },
      {
        label: '3D_multi_crit',
        cw: 1600,
        ch: 1000,
        unitR: 88,
        fromX: 380,
        fromY: 560,
        targets: [
          { x: 1020, y: 420 },
          { x: 1140, y: 540 },
          { x: 960, y: 660 },
          { x: 1220, y: 480 },
        ],
        crit: true,
      },
      {
        label: 'edge_empty_targets',
        cw: 800,
        ch: 600,
        unitR: 48,
        fromX: 400,
        fromY: 300,
        targets: [],
        crit: false,
      },
      {
        label: 'edge_zero_distance',
        cw: 800,
        ch: 600,
        unitR: 48,
        fromX: 400,
        fromY: 300,
        targets: [{ x: 400, y: 300 }],
        crit: false,
      },
    ]

    for (const ab of ALL_SC_ABILITIES) {
      const spec = resolveSubclassVfx({ action: ab.name })!
      for (const sc of scenarios) {
        const sp: MartialRenderHost = {
          ev: {
            id: 1,
            spec,
            fromX: (sc.fromX / sc.cw) * 100,
            fromY: (sc.fromY / sc.ch) * 100,
            targets: sc.targets.map((pt) => ({ x: (pt.x / sc.cw) * 100, y: (pt.y / sc.ch) * 100 })),
            crit: sc.crit,
            speedScale: 1,
            actionName: ab.name,
          },
          seed: 42.7,
          particles: [],
          meteors: [],
          shaken: false,
          burstFlags: {},
        }

        const helpers = makeHelpers(sp)
        initSubclassVfx(sp, sc.cw, sc.ch, helpers)

        const spy = createSpyCanvasCtx()
        for (const t of sampleTs) {
          const handled = renderSubclassVfx(
            spy.ctx,
            sp,
            sc.cw,
            sc.ch,
            sc.fromX,
            sc.fromY,
            sc.targets,
            sc.unitR,
            t,
            helpers,
          )
          expect(handled, `${ab.name} (${spec.preset}/${spec.variant}) 未被渲染器接管`).toBe(true)
          expect(spy.getSaveDepth(), `${ab.name} [${sc.label}] t=${t} save/restore 不平衡`).toBe(0)
        }

        expect(
          spy.getIssues(),
          `${ab.name} [${sc.label}] 繪製異常: ${spy.getIssues().join('; ')}`,
        ).toEqual([])
        expect(
          spy.getDrawOps(),
          `${ab.name} [${sc.label}] 全動畫週期無任何 Canvas 繪製輸出`,
        ).toBeGreaterThan(0)
      }
    }
  })

  it('非子職技能（普攻／火球術）回傳 null，不誤判接管原法術與武技系統', () => {
    expect(resolveSubclassVfx({ action: '火球術' })).toBeNull()
    expect(resolveSubclassVfx({ action: '長劍揮砍' })).toBeNull()
    expect(resolveSubclassVfx({ action: '推擠' })).toBeNull()
    expect(resolveSubclassVfx({ action: '' })).toBeNull()
  })
})

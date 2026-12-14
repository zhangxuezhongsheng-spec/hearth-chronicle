<script setup lang="ts">
import { computed } from 'vue'
import type { AttackDieStyle } from '@/engine/combat'
import { defaultSkinForSlot, getDiceSkinDef, type DiceSkinId } from '@/engine/diceSkins'
import type { AttackDiceTelemetry } from './tabletopAttackDice3D'

const props = defineProps<{
  telemetry: AttackDiceTelemetry | null
  viewportWidth: number
  viewportHeight: number
}>()

const visible = computed(() => !!props.telemetry?.active)
const phase = computed(() => props.telemetry?.phase ?? 'idle')
const isSettled = computed(() => phase.value === 'settled' || phase.value === 'fading')
const isCrit = computed(() => !!props.telemetry?.meta?.crit)

const box = computed(() => props.telemetry?.box ?? { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 })

const rollItems = computed(() => {
  const vals = props.telemetry?.values ?? []
  const styles = props.telemetry?.styles ?? []
  const skins = props.telemetry?.skins ?? []
  return vals.map((v, i) => {
    const style = (styles[i] ?? 'obsidian') as AttackDieStyle
    const skinId = (skins[i] ?? defaultSkinForSlot(style)) as DiceSkinId
    const skinDef = getDiceSkinDef(skinId)
    return { value: v, style, skinDef }
  })
})

const totalVal = computed(() => props.telemetry?.total ?? rollItems.value.reduce((a, b) => a + b.value, 0))
const dmg = computed(() => props.telemetry?.damageSummary ?? null)

/** 合計平直加值（屬性調整、裝備、骰式常數） */
const flatDelta = computed(() => (dmg.value?.flatMods ?? []).reduce((s, m) => s + m.value, 0))
const flatLabel = computed(() => {
  const mods = dmg.value?.flatMods ?? []
  if (!mods.length) return ''
  return mods.map((m) => `${m.value > 0 ? '+' : ''}${m.value} ${m.label}`).join(' / ')
})
const hasPercentOrCut = computed(() => {
  const d = dmg.value
  if (!d) return false
  return d.percentMods.length > 0 || d.cutParts.length > 0
})
const baseDisplayVal = computed(() => dmg.value ? dmg.value.baseTotal : totalVal.value)
const finalDisplayVal = computed(() => dmg.value ? dmg.value.finalDamage : totalVal.value)

/** 本輪登場的骰子種類圖例（依玩家自訂的武器／技能／附傷皮膚即時著色） */
const styleLegend = computed(() => {
  const styles = props.telemetry?.styles ?? []
  const skins = props.telemetry?.skins ?? []
  const slotSkin = new Map<AttackDieStyle, DiceSkinId>()
  for (let i = 0; i < styles.length; i++) {
    const st = styles[i]!
    if (!slotSkin.has(st)) {
      slotSkin.set(st, skins[i] ?? defaultSkinForSlot(st))
    }
  }
  const out: { style: AttackDieStyle; label: string; bg: string; border: string }[] = []
  const add = (st: AttackDieStyle, label: string) => {
    const sk = slotSkin.get(st)
    if (!sk) return
    const def = getDiceSkinDef(sk)
    out.push({ style: st, label, bg: def.swatchBg, border: def.swatchBorder })
  }
  add('crimson', '武器')
  add('obsidian', '技能')
  add('ivory', '附傷')
  return out
})

/** 羊皮紙算式字串（用於動態估算標籤寬度） */
const sumText = computed(() => {
  const vals = props.telemetry?.values ?? []
  if (!vals.length) return ''
  const flatStr = flatDelta.value > 0 ? ` + ${flatDelta.value}` : flatDelta.value < 0 ? ` - ${Math.abs(flatDelta.value)}` : ''
  const needsEq = vals.length > 1 || flatDelta.value !== 0
  if (!needsEq) return String(baseDisplayVal.value)
  const sep = vals.length <= 6 ? ' + ' : '+'
  return `${vals.join(sep)}${flatStr} = ${baseDisplayVal.value}`
})

const modsTextLen = computed(() => {
  const d = dmg.value
  if (!d || !hasPercentOrCut.value) return 0
  const pLen = d.percentMods.reduce((s, m) => s + m.label.length * 1.8 + m.text.length + 3, 0)
  const cLen = d.cutParts.reduce((s, c) => s + c.label.length * 1.8 + String(c.value).length + 3, 0)
  return Math.round(pLen + cLen + 10)
})

const compactText = computed(() => (props.telemetry?.values.length ?? 0) >= 7)

/** 羊皮紙標籤自動避讓右側戰鬥隊伍欄，緊貼右上角黃銅框外側 */
const tagPos = computed(() => {
  const b = box.value
  const vw = Math.max(320, props.viewportWidth)
  const vh = Math.max(240, props.viewportHeight)
  const formulaLen = (props.telemetry?.meta?.formulaText ?? '').length
  const maxChars = Math.max(sumText.value.length, formulaLen + 6, modsTextLen.value)
  const narrow = vw <= 768
  const estW = Math.min(narrow ? vw - 24 : 390, Math.max(168, Math.round(maxChars * 7.8 + 48)))
  const estH = 54 + (styleLegend.value.length > 0 ? 15 : 0) + (isSettled.value && hasPercentOrCut.value ? 30 : 0)
  if (narrow) {
    const x = Math.max(12, Math.min(vw - estW - 12, (b.left + b.right - estW) * 0.5))
    const y = Math.max(88, Math.min(vh - estH - 170, b.top - estH - 14))
    return { x, y, w: estW, h: estH, placedAbove: true }
  }
  // 右側保留戰鬥隊伍欄寬度，優先放右上外側（與參考影片構圖一致），放不下才貼右上角框上方內收
  const rightSafe = vw - Math.min(340, vw * 0.28)
  let x = b.right + 24
  let y = b.top - 6
  let placedAbove = false
  if (x + estW > rightSafe) {
    placedAbove = true
    x = Math.max(24, Math.min(rightSafe - estW, b.right - estW + 14))
    y = Math.max(146, b.top - estH - 18)
  }
  y = Math.max(114, Math.min(vh - estH - 180, y))
  return { x, y, w: estW, h: estH, placedAbove }
})

/** 從右上黃銅角框拉向羊皮紙銅眼孔的雙股細繩路徑 */
const twinePaths = computed(() => {
  const b = box.value
  const tp = tagPos.value
  const x1 = tp.placedAbove ? Math.min(b.right - 6, tp.x + 28) : b.right - 6
  const y1 = b.top + 8
  const x2 = tp.x + 15
  const y2 = tp.y + tp.h * 0.5
  const mx = (x1 + x2) * 0.5
  const my = (y1 + y2) * 0.5
  return {
    p1: `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${(mx - 4).toFixed(1)} ${(my - 4).toFixed(1)} ${x2.toFixed(1)} ${(y2 - 2.0).toFixed(1)}`,
    p2: `M ${(x1 + 2.2).toFixed(1)} ${(y1 + 2.2).toFixed(1)} Q ${(mx + 4).toFixed(1)} ${(my + 4).toFixed(1)} ${x2.toFixed(1)} ${(y2 + 2.0).toFixed(1)}`,
  }
})
</script>

<template>
  <Teleport to="body">
    <div
      v-if="visible && telemetry"
      class="attack-dice-hud"
      :class="[`phase-${phase}`, { crit: isCrit }]"
      :style="{ opacity: telemetry.opacity }"
      aria-live="polite"
    >
    <!-- 雙股細繩（拴在右上黃銅框與羊皮紙銅眼孔之間） -->
    <svg
      class="twine-svg"
      :width="viewportWidth"
      :height="viewportHeight"
      :viewBox="`0 0 ${Math.max(1, viewportWidth)} ${Math.max(1, viewportHeight)}`"
      aria-hidden="true"
    >
      <path :d="twinePaths.p1" class="twine-shadow" />
      <path :d="twinePaths.p2" class="twine-shadow" />
      <path :d="twinePaths.p1" class="twine-strand" />
      <path :d="twinePaths.p2" class="twine-strand strand-b" />
    </svg>

    <!-- 四枚立體復古黃銅箭鏃角框（緊緊框住桌上滾停的 3D 骰子） -->
    <div
      class="brass-frame"
      :style="{
        left: `${box.left}px`,
        top: `${box.top}px`,
        width: `${box.width}px`,
        height: `${box.height}px`,
      }"
    >
      <svg
        v-for="corner in ['tl', 'tr', 'bl', 'br']"
        :key="corner"
        class="brass-corner"
        :class="`c-${corner}`"
        viewBox="0 0 38 38"
        aria-hidden="true"
      >
        <defs>
          <linearGradient :id="`bg-${corner}`" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#f7da84" />
            <stop offset="48%" stop-color="#c9933c" />
            <stop offset="100%" stop-color="#6b4614" />
          </linearGradient>
        </defs>
        <!-- L 形黃銅主臂 -->
        <path
          d="M 7 31 L 7 7 L 31 7"
          fill="none"
          :stroke="`url(#bg-${corner})`"
          stroke-width="4.4"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
        <!-- 高光細線 -->
        <path
          d="M 6.2 29 L 6.2 6.2 L 29 6.2"
          fill="none"
          stroke="#fff2c2"
          stroke-opacity="0.72"
          stroke-width="1.15"
          stroke-linecap="round"
        />
        <!-- 轉角鉚釘圓珠 -->
        <circle cx="7" cy="7" r="3.6" :fill="`url(#bg-${corner})`" stroke="#3d2409" stroke-width="0.9" />
        <circle cx="6.2" cy="6.2" r="1.2" fill="#fff4cc" />
        <!-- 水平端箭鏃端頭 -->
        <polygon points="36.5,7 30,3.2 27.5,7 30,10.8" :fill="`url(#bg-${corner})`" stroke="#3d2409" stroke-width="0.85" />
        <!-- 垂直端箭鏃端頭 -->
        <polygon points="7,36.5 3.2,30 7,27.5 10.8,30" :fill="`url(#bg-${corner})`" stroke="#3d2409" stroke-width="0.85" />
      </svg>
    </div>

    <!-- 切角復古羊皮紙計算標籤（滾動時留白，停穩瞬間浮現每顆真實骰子相加算式） -->
    <div
      class="parchment-tag"
      :class="{ compact: compactText, settled: isSettled }"
      :style="{
        left: `${tagPos.x}px`,
        top: `${tagPos.y}px`,
        minWidth: `${tagPos.w}px`,
      }"
    >
      <span class="tag-eyelet" aria-hidden="true" />
      <div class="tag-body">
        <div class="tag-header">
          <span class="alea">ALEA</span>
          <span class="dot">·</span>
          <span class="formula">{{ telemetry.meta?.formulaText || '攻擊骰' }}</span>
          <span v-if="isCrit" class="crit-star" title="幸運一擊翻倍骰">★</span>
        </div>
        <div class="tag-sum">
          <transition name="sum-pop">
            <span v-if="isSettled && rollItems.length" :key="sumText" class="sum-val">
              <template v-if="rollItems.length === 1 && flatDelta === 0">
                <span :class="`die-num is-${rollItems[0]!.style}`" :style="{ color: rollItems[0]!.skinDef.hudNumColor }">{{ baseDisplayVal }}</span>
              </template>
              <template v-else>
                <template v-for="(it, idx) in rollItems" :key="idx">
                  <span v-if="idx > 0" class="sum-op">{{ compactText ? '+' : ' + ' }}</span>
                  <span :class="`die-num is-${it.style}`" :style="{ color: it.skinDef.hudNumColor }">{{ it.value }}</span>
                </template>
                <template v-if="flatDelta !== 0">
                  <span class="sum-op">{{ flatDelta > 0 ? ' + ' : ' − ' }}</span>
                  <span class="flat-num" :title="flatLabel">{{ Math.abs(flatDelta) }}</span>
                </template>
                <span class="sum-op"> = </span>
                <span class="sum-total">{{ baseDisplayVal }}</span>
              </template>
              <span v-if="!hasPercentOrCut && dmg" class="dmg-unit">傷</span>
            </span>
          </transition>
        </div>
        <div v-if="isSettled && dmg && hasPercentOrCut" class="tag-mods">
          <span
            v-for="(pm, idx) in dmg.percentMods"
            :key="`pm-${idx}`"
            class="mod-pill"
            :class="pm.positive ? 'is-pos' : 'is-neg'"
          >
            {{ pm.label }} {{ pm.text }}
          </span>
          <span
            v-for="(cp, idx) in dmg.cutParts"
            :key="`cp-${idx}`"
            class="mod-pill is-cut"
          >
            {{ cp.label }} {{ cp.value > 0 ? `+${cp.value}` : cp.value }}
          </span>
          <span class="final-arrow">→</span>
          <span class="final-dmg">{{ finalDisplayVal }}<small>傷</small></span>
          <span v-if="dmg.targetCount > 1" class="aoe-note">×{{ dmg.targetCount }}</span>
        </div>
        <div v-else-if="isSettled && dmg && dmg.targetCount > 1" class="tag-mods">
          <span class="aoe-note">命中 {{ dmg.targetCount }} 目標・共 {{ dmg.totalAllTargetsDamage }} 傷</span>
        </div>
        <div v-if="styleLegend.length > 0" class="tag-legend">
          <span v-for="lg in styleLegend" :key="lg.style" class="legend-chip">
            <i class="legend-gem" :style="{ background: lg.bg, borderColor: lg.border }" />
            <span>{{ lg.label }}</span>
          </span>
        </div>
      </div>
    </div>
    </div>
  </Teleport>
</template>

<style scoped>
.attack-dice-hud {
  position: fixed;
  inset: 0;
  z-index: 260;
  pointer-events: none;
  user-select: none;
  transition: opacity 0.12s linear;
}

.twine-svg {
  position: absolute;
  inset: 0;
  overflow: visible;
}

.twine-shadow {
  fill: none;
  stroke: rgba(12, 8, 4, 0.55);
  stroke-width: 2.6;
  transform: translate(1px, 2px);
}

.twine-strand {
  fill: none;
  stroke: #e4d9c4;
  stroke-width: 1.5;
  stroke-linecap: round;
  opacity: 0.92;
}

.twine-strand.strand-b {
  stroke: #c7b89c;
  stroke-width: 1.25;
}

.brass-frame {
  position: absolute;
  transition: left 0.06s linear, top 0.06s linear, width 0.06s linear, height 0.06s linear;
}

.brass-corner {
  position: absolute;
  width: 34px;
  height: 34px;
  filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.78));
  transition: transform 0.22s cubic-bezier(0.2, 1.38, 0.4, 1), filter 0.22s ease;
}

.c-tl { top: -8px; left: -8px; }
.c-tr { top: -8px; right: -8px; transform: scaleX(-1); }
.c-bl { bottom: -8px; left: -8px; transform: scaleY(-1); }
.c-br { bottom: -8px; right: -8px; transform: scale(-1, -1); }

/* 滾動中黃銅四角框微微張開，停穩瞬間咔哒鎖緊 */
.phase-rolling .c-tl { transform: translate(-5px, -5px); }
.phase-rolling .c-tr { transform: translate(5px, -5px) scaleX(-1); }
.phase-rolling .c-bl { transform: translate(-5px, 5px) scaleY(-1); }
.phase-rolling .c-br { transform: translate(5px, 5px) scale(-1, -1); }

.phase-settled .brass-corner,
.phase-fading .brass-corner {
  filter: drop-shadow(0 2px 5px rgba(0, 0, 0, 0.82)) drop-shadow(0 0 8px rgba(240, 194, 92, 0.52));
}

.attack-dice-hud.crit.phase-settled .brass-corner {
  filter: drop-shadow(0 2px 5px rgba(0, 0, 0, 0.85)) drop-shadow(0 0 12px rgba(255, 214, 102, 0.88));
}

.parchment-tag {
  position: absolute;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 16px 8px 11px;
  min-height: 52px;
  background:
    radial-gradient(circle at 22% 24%, rgba(255, 250, 236, 0.88), rgba(240, 224, 190, 0.96) 56%, rgba(214, 189, 144, 0.98) 100%);
  color: #341f11;
  clip-path: polygon(13px 0, 100% 0, 100% 100%, 13px 100%, 0 50%);
  box-shadow:
    inset 0 0 0 1.5px rgba(132, 92, 42, 0.48),
    0 6px 18px rgba(0, 0, 0, 0.55);
  filter: drop-shadow(0 4px 10px rgba(0, 0, 0, 0.62));
  transition: left 0.08s linear, top 0.08s linear, transform 0.2s cubic-bezier(0.2, 1.3, 0.4, 1);
}

.parchment-tag.settled {
  box-shadow:
    inset 0 0 0 1.5px rgba(176, 118, 38, 0.68),
    0 8px 22px rgba(0, 0, 0, 0.6);
}

.tag-eyelet {
  flex: none;
  width: 13px;
  height: 13px;
  border-radius: 50%;
  background: radial-gradient(circle at 40% 35%, #23160a 35%, #0c0703 70%);
  border: 2.5px solid #9e7030;
  box-shadow:
    inset 0 1px 2px rgba(0, 0, 0, 0.85),
    0 0 0 1px rgba(255, 236, 182, 0.55);
}

.tag-body {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  flex: 1;
  min-width: 96px;
}

.tag-header {
  display: flex;
  align-items: center;
  gap: 5px;
  font-family: "Noto Serif TC", "Georgia", serif;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.14em;
  color: #9e3121;
  line-height: 1.15;
  white-space: nowrap;
}

.tag-header .dot {
  opacity: 0.65;
}

.tag-header .formula {
  letter-spacing: 0.06em;
  color: #7c2a1b;
}

.crit-star {
  color: #c87b08;
  font-size: 12px;
  margin-left: 1px;
}

.tag-sum {
  min-height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-top: 2px;
}

.sum-val {
  font-family: "Noto Serif TC", "Georgia", serif;
  font-size: 19px;
  font-weight: 800;
  color: #2c180b;
  letter-spacing: 0.04em;
  line-height: 1.15;
  white-space: nowrap;
  text-shadow: 0 1px 0 rgba(255, 248, 226, 0.7);
}

.parchment-tag.compact .sum-val {
  font-size: 14.5px;
  letter-spacing: 0.01em;
}

.die-num.is-crimson {
  color: #c23108;
}
.die-num.is-obsidian {
  color: #12369c;
}
.die-num.is-ivory {
  color: #8f5c10;
}
.sum-op {
  color: #6b4b2a;
  font-weight: 700;
}
.sum-total {
  color: #241309;
}
.flat-num {
  color: #7c4a12;
  font-weight: 800;
}
.dmg-unit {
  margin-left: 3px;
  font-size: 11px;
  font-weight: 700;
  color: #7c2a1b;
  letter-spacing: 0.02em;
}
.tag-mods {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 4px;
  margin-top: 3px;
  padding-top: 3px;
  border-top: 1px dashed rgba(132, 92, 42, 0.42);
  font-family: "Noto Serif TC", "Georgia", serif;
  font-size: 11px;
  font-weight: 700;
  line-height: 1.15;
}
.mod-pill {
  display: inline-flex;
  align-items: center;
  padding: 1px 5px;
  border-radius: 3px;
  white-space: nowrap;
  letter-spacing: 0.02em;
}
.mod-pill.is-pos {
  background: rgba(186, 46, 28, 0.14);
  color: #961e12;
  border: 1px solid rgba(186, 46, 28, 0.36);
}
.mod-pill.is-neg {
  background: rgba(41, 78, 122, 0.14);
  color: #21456e;
  border: 1px solid rgba(41, 78, 122, 0.34);
}
.mod-pill.is-cut {
  background: rgba(78, 66, 52, 0.14);
  color: #4f3d2b;
  border: 1px solid rgba(92, 74, 54, 0.34);
}
.final-arrow {
  color: #7c4a12;
  font-weight: 800;
}
.final-dmg {
  font-size: 15px;
  font-weight: 800;
  color: #9e1b18;
  text-shadow: 0 1px 0 rgba(255, 248, 226, 0.8);
  white-space: nowrap;
}
.final-dmg small {
  margin-left: 1px;
  font-size: 10.5px;
  font-weight: 700;
}
.aoe-note {
  font-size: 10.5px;
  color: #6b4b2a;
  font-weight: 700;
  white-space: nowrap;
}

.tag-legend {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  margin-top: 2px;
  font-family: "Noto Serif TC", "Georgia", serif;
  font-size: 10px;
  font-weight: 700;
  color: #5c3e22;
  letter-spacing: 0.05em;
}
.legend-chip {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}
.legend-gem {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.35);
}
.legend-gem.is-crimson {
  background: radial-gradient(circle at 32% 28%, #ffcf4d, #e84b0c 52%, #8e1106 90%);
  border: 1px solid #f0be64;
}
.legend-gem.is-obsidian {
  background: radial-gradient(circle at 35% 30%, #3d74ff, #0b2488 78%);
  border: 1px solid #f0a280;
}
.legend-gem.is-ivory {
  background: conic-gradient(from 40deg, #b8f6ff, #ffc2ef, #fff3a6, #b7ffd8, #d2bcff, #b8f6ff);
  border: 1px solid #d4a346;
}

.sum-pop-enter-active {
  transition: opacity 0.18s ease, transform 0.22s cubic-bezier(0.2, 1.45, 0.4, 1);
}
.sum-pop-enter-from {
  opacity: 0;
  transform: scale(0.76) translateY(3px);
}
</style>

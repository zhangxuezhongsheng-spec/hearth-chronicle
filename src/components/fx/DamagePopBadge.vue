<script setup lang="ts">
// 戰棋側置高衝擊力傷害跳字＋幸運一擊暴擊星爆徽章
// 設計重點：
// - 置於受擊單位「身旁側上方」，絕不糊住怪物臉部與血條；
// - 普通扣血：彈性砸出＋厚實雙層描邊＋依傷害元素上色，辨識度極高；
// - 幸運一擊（暴擊）：漫畫／JRPG 銳利 16 芒金焰星爆背板＋斜切燙金「暴擊！」戰徽＋超大金焰漸變數字＋衝擊微顫，打擊感拉滿！

export type DamagePopKind = 'damage' | 'crit' | 'heal' | 'miss' | 'ff' | 'flank'

export interface DamagePopData {
  id: number
  /** 2D 百分比座標 (0..100) */
  x: number
  y: number
  /** 邏輯格座標（給 3D 賞桌 BoardStandee 垂直立於怪物身旁） */
  gridX: number
  gridY: number
  /** 側置方向：1＝置於單位右側、-1＝置於單位左側 */
  sideDir: 1 | -1
  /** 多段連擊防重疊微偏移 (px) */
  jitterX: number
  jitterY: number
  /** 核心大字，例如 "-68"、"-124!"、"+35"、"閃避" */
  value: string
  /** 頂部小戰術徽章，例如 "幸運一擊・暴擊"、"背襲"、"側襲"、"火焰"、"弱點" */
  badge?: string
  kind: DamagePopKind
  /** 主強調色（依元素：火焰橘／寒冰青／閃電金／奧術紫／物理赤白等） */
  color: string
  /** 暴擊／大字模式 */
  crit?: boolean
  /** 3D 賞桌模式（內部填滿 BoardStandee 空間） */
  standee?: boolean
}

defineProps<{
  pop: DamagePopData
}>()
</script>

<template>
  <div
    class="dmg-pop"
    :class="[
      `kind-${pop.kind}`,
      {
        'is-crit': pop.crit,
        'is-standee': pop.standee,
        'side-left': pop.sideDir < 0,
      },
    ]"
    :style="{
      '--pop-color': pop.color,
      '--dir': pop.sideDir,
      ...(!pop.standee
        ? {
            left: `calc(${pop.x}% + ${pop.sideDir * 30 + pop.jitterX}px)`,
            top: `calc(${pop.y}% + ${-12 + pop.jitterY}px)`,
          }
        : {}),
    }"
    aria-hidden="true"
  >
    <!-- 幸運一擊暴擊專屬：16 芒銳角金焰星爆背板＋四散金星 -->
    <svg v-if="pop.crit" class="crit-starburst" viewBox="0 0 180 140" aria-hidden="true">
      <defs>
        <radialGradient :id="`cg-${pop.id}`" cx="50%" cy="50%" r="55%">
          <stop offset="0%" stop-color="#fff8d6" stop-opacity="0.96" />
          <stop offset="38%" stop-color="#ffb82e" stop-opacity="0.92" />
          <stop offset="76%" stop-color="#e63917" stop-opacity="0.72" />
          <stop offset="100%" stop-color="#7c1208" stop-opacity="0" />
        </radialGradient>
      </defs>
      <!-- 外層深赤描邊衝擊芒 -->
      <polygon
        class="burst-outer"
        points="90,4 103,38 134,12 124,47 168,34 140,65 178,74 139,86 168,116 125,99 135,134 103,106 90,138 77,106 45,134 55,99 12,116 41,86 2,74 40,65 12,34 56,47 46,12 77,38"
        :fill="`url(#cg-${pop.id})`"
        stroke="#2b0804"
        stroke-width="3.5"
        stroke-linejoin="miter"
      />
      <!-- 內層熾白高光鋒芒 -->
      <polygon
        class="burst-inner"
        points="90,22 99,48 122,30 113,56 146,50 123,71 150,78 121,85 141,105 112,92 117,118 98,96 90,120 82,96 63,118 68,92 39,105 59,85 30,78 57,71 34,50 67,56 58,30 81,48"
        fill="#fff5c0"
        fill-opacity="0.72"
      />
      <!-- 飛濺尖星碎芒 -->
      <circle cx="24" cy="24" r="3.4" fill="#ffe680" />
      <circle cx="158" cy="20" r="3.8" fill="#fff2b2" />
      <circle cx="164" cy="118" r="3.2" fill="#ff9e3b" />
      <circle cx="18" cy="112" r="2.8" fill="#ffd25a" />
    </svg>

    <!-- 暴擊斜切金紅戰徽／普通元素與側背襲角標 -->
    <span v-if="pop.badge" class="pop-badge" :class="{ crit: pop.crit }">
      <span v-if="pop.crit" class="crit-star">★</span>{{ pop.badge }}<span v-if="pop.crit" class="crit-star">★</span>
    </span>

    <!-- 主體超高衝擊力數字 -->
    <span class="pop-num-wrap">
      <!-- 深黑加粗描邊底層（保證在淺米色棋盤與炫麗法陣前都如刀刻般清晰！） -->
      <span class="pop-num-stroke" aria-hidden="true">{{ pop.value }}</span>
      <span class="pop-num">{{ pop.value }}</span>
    </span>
  </div>
</template>

<style scoped>
.dmg-pop {
  position: absolute;
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  user-select: none;
  white-space: nowrap;
  z-index: 26;
  transform: translate(-50%, -50%);
  animation: pop-impact 1.05s cubic-bezier(0.18, 1.32, 0.3, 1) forwards;
}

/* 3D 賞桌 BoardStandee 模式：居中直立於怪物正身旁空中 */
.dmg-pop.is-standee {
  position: relative;
  left: auto;
  top: auto;
  margin-bottom: 24%;
  transform: none;
  animation-name: pop-impact-standee;
}

.dmg-pop.is-crit {
  z-index: 32;
  animation: pop-crit-impact 1.35s cubic-bezier(0.14, 1.42, 0.28, 1) forwards;
}
.dmg-pop.is-crit.is-standee {
  margin-bottom: 20%;
  animation-name: pop-crit-impact-standee;
}

.crit-starburst {
  position: absolute;
  width: 146px;
  height: 114px;
  left: 50%;
  top: 52%;
  transform: translate(-50%, -50%);
  pointer-events: none;
  filter: drop-shadow(0 0 12px rgba(255, 168, 36, 0.92)) drop-shadow(0 4px 10px rgba(0, 0, 0, 0.72));
  animation: starburst-pop 1.35s ease-out forwards;
}
.dmg-pop.is-standee .crit-starburst {
  width: 185px;
  height: 145px;
}

.pop-badge {
  position: relative;
  z-index: 2;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 7px;
  margin-bottom: -4px;
  border-radius: 3px;
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.08em;
  color: #fff6dc;
  background: linear-gradient(180deg, rgba(28, 18, 12, 0.94), rgba(14, 9, 6, 0.96));
  border: 1px solid var(--pop-color, #ff9a3c);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.78);
  transform: skewX(-10deg);
}
.dmg-pop.is-standee .pop-badge {
  font-size: 14px;
  padding: 2px 9px;
}

.pop-badge.crit {
  margin-bottom: -6px;
  padding: 2px 10px;
  font-size: 13px;
  letter-spacing: 0.12em;
  color: #fffbe6;
  background: linear-gradient(135deg, #d92b1a 0%, #ff7b1c 52%, #b81d13 100%);
  border: 1.5px solid #ffe784;
  box-shadow:
    0 0 12px rgba(255, 194, 62, 0.92),
    0 3px 10px rgba(0, 0, 0, 0.85),
    inset 0 1px 0 rgba(255, 255, 255, 0.55);
  text-shadow: 0 1px 2px rgba(42, 6, 2, 0.95);
  transform: skewX(-12deg) rotate(-3deg);
}
.dmg-pop.is-standee .pop-badge.crit {
  font-size: 17px;
  padding: 3px 13px;
}
.crit-star {
  color: #fff08a;
  font-size: 0.92em;
}

.pop-num-wrap {
  position: relative;
  z-index: 2;
  display: inline-block;
  line-height: 1;
  transform: skewX(-8deg);
}

.pop-num,
.pop-num-stroke {
  display: inline-block;
  font-family: 'Impact', 'Arial Black', 'Noto Sans TC', sans-serif;
  font-size: 30px;
  font-weight: 800;
  letter-spacing: -0.02em;
  line-height: 1.02;
}
.dmg-pop.is-standee .pop-num,
.dmg-pop.is-standee .pop-num-stroke {
  font-size: 40px;
}

.pop-num-stroke {
  position: absolute;
  inset: 0;
  color: #140905;
  -webkit-text-stroke: 6px #140905;
  text-shadow: 0 4px 10px rgba(0, 0, 0, 0.92);
}
.dmg-pop.is-standee .pop-num-stroke {
  -webkit-text-stroke: 8px #140905;
}

.pop-num {
  position: relative;
  color: var(--pop-color, #ff6c54);
  filter: drop-shadow(0 0 6px color-mix(in srgb, var(--pop-color, #ff6c54) 68%, transparent));
}

/* 暴擊超大金焰漸變字體！ */
.dmg-pop.is-crit .pop-num,
.dmg-pop.is-crit .pop-num-stroke {
  font-size: 44px;
  letter-spacing: -0.01em;
}
.dmg-pop.is-crit.is-standee .pop-num,
.dmg-pop.is-crit.is-standee .pop-num-stroke {
  font-size: 58px;
}
.dmg-pop.is-crit .pop-num-stroke {
  -webkit-text-stroke: 8px #260602;
  text-shadow:
    0 5px 14px rgba(0, 0, 0, 0.96),
    0 0 18px rgba(255, 118, 26, 0.95);
}
.dmg-pop.is-crit.is-standee .pop-num-stroke {
  -webkit-text-stroke: 10px #260602;
}
.dmg-pop.is-crit .pop-num {
  background: linear-gradient(180deg, #ffffff 0%, #fff18f 34%, #ff9d1c 74%, #ff471a 100%);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  filter: drop-shadow(0 0 10px rgba(255, 208, 66, 0.95));
}

/* 治療與閃避字體比例微調 */
.dmg-pop.kind-heal .pop-num {
  background: linear-gradient(180deg, #f2fff5 0%, #86f7a2 48%, #2dc964 100%);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}
.dmg-pop.kind-miss .pop-num,
.dmg-pop.kind-miss .pop-num-stroke {
  font-size: 20px;
  letter-spacing: 0.08em;
}
.dmg-pop.kind-miss.is-standee .pop-num,
.dmg-pop.kind-miss.is-standee .pop-num-stroke {
  font-size: 26px;
}

/* 普通扣血：從怪物旁斜彈砸出 → 懸停讀數 → 輕盈淡出 */
@keyframes pop-impact {
  0% {
    transform: translate(calc(-50% - var(--dir, 1) * 14px), 10%) scale(0.35);
    opacity: 0;
  }
  16% {
    transform: translate(calc(-50% + var(--dir, 1) * 6px), -54%) scale(1.26);
    opacity: 1;
  }
  30% {
    transform: translate(calc(-50% + var(--dir, 1) * 4px), -50%) scale(0.98);
    opacity: 1;
  }
  74% {
    transform: translate(calc(-50% + var(--dir, 1) * 8px), -68%) scale(1);
    opacity: 1;
  }
  100% {
    transform: translate(calc(-50% + var(--dir, 1) * 14px), -108%) scale(0.9);
    opacity: 0;
  }
}

@keyframes pop-impact-standee {
  0% {
    transform: translate(calc(var(--dir, 1) * -14px), 26px) scale(0.35);
    opacity: 0;
  }
  16% {
    transform: translate(calc(var(--dir, 1) * 6px), -14px) scale(1.28);
    opacity: 1;
  }
  30% {
    transform: translate(calc(var(--dir, 1) * 4px), -10px) scale(0.98);
    opacity: 1;
  }
  74% {
    transform: translate(calc(var(--dir, 1) * 10px), -26px) scale(1);
    opacity: 1;
  }
  100% {
    transform: translate(calc(var(--dir, 1) * 18px), -54px) scale(0.9);
    opacity: 0;
  }
}

/* 幸運一擊暴擊：極速暴砸 → 高頻衝擊微顫 → 霸氣滯空 → 華麗消散！ */
@keyframes pop-crit-impact {
  0% {
    transform: translate(calc(-50% - var(--dir, 1) * 18px), 8%) scale(0.22) rotate(-10deg);
    opacity: 0;
  }
  13% {
    transform: translate(calc(-50% + var(--dir, 1) * 10px), -58%) scale(1.42) rotate(4deg);
    opacity: 1;
  }
  20% {
    transform: translate(calc(-50% + var(--dir, 1) * 4px), -52%) scale(1.06) rotate(-3deg);
    opacity: 1;
  }
  27% {
    transform: translate(calc(-50% + var(--dir, 1) * 11px), -57%) scale(1.14) rotate(2deg);
    opacity: 1;
  }
  34% {
    transform: translate(calc(-50% + var(--dir, 1) * 7px), -55%) scale(1.06) rotate(0deg);
    opacity: 1;
  }
  78% {
    transform: translate(calc(-50% + var(--dir, 1) * 10px), -74%) scale(1.04) rotate(0deg);
    opacity: 1;
  }
  100% {
    transform: translate(calc(-50% + var(--dir, 1) * 18px), -118%) scale(0.92) rotate(2deg);
    opacity: 0;
  }
}

@keyframes pop-crit-impact-standee {
  0% {
    transform: translate(calc(var(--dir, 1) * -18px), 30px) scale(0.22) rotate(-10deg);
    opacity: 0;
  }
  13% {
    transform: translate(calc(var(--dir, 1) * 10px), -20px) scale(1.44) rotate(4deg);
    opacity: 1;
  }
  20% {
    transform: translate(calc(var(--dir, 1) * 3px), -12px) scale(1.06) rotate(-3deg);
    opacity: 1;
  }
  27% {
    transform: translate(calc(var(--dir, 1) * 12px), -18px) scale(1.14) rotate(2deg);
    opacity: 1;
  }
  34% {
    transform: translate(calc(var(--dir, 1) * 7px), -16px) scale(1.06) rotate(0deg);
    opacity: 1;
  }
  78% {
    transform: translate(calc(var(--dir, 1) * 12px), -36px) scale(1.04) rotate(0deg);
    opacity: 1;
  }
  100% {
    transform: translate(calc(var(--dir, 1) * 20px), -68px) scale(0.92) rotate(2deg);
    opacity: 0;
  }
}

@keyframes starburst-pop {
  0% { transform: translate(-50%, -50%) scale(0.18) rotate(-26deg); opacity: 0; }
  14% { transform: translate(-50%, -50%) scale(1.22) rotate(8deg); opacity: 1; }
  32% { transform: translate(-50%, -50%) scale(0.98) rotate(0deg); opacity: 0.96; }
  74% { transform: translate(-50%, -50%) scale(1.05) rotate(6deg); opacity: 0.88; }
  100% { transform: translate(-50%, -50%) scale(1.32) rotate(16deg); opacity: 0; }
}
</style>

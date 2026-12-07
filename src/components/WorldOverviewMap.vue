<script setup lang="ts">
// 世界總覽圖：預設啟用 3D 立體互動輿圖（WorldMap3D，支援 L1 大陸浮雕→L2 區域→L3 城邦微縮沙盤無級縮放），並保留一鍵切換 2D 經典平面圖。
import { computed, defineAsyncComponent, h, ref } from 'vue'
import overviewUrl from '../../assets/map/world-overview.webp'
import overview from '../../assets/map/world-overview.json'
import { geography, locationById } from '@/engine/data'
import { isMobile } from './mobile/mobile'
import { borderPointsToSvgPath, REALM_BY_ID, WORLD_BORDER_SEGMENTS, WORLD_REALMS } from './worldmap/worldBorders'

// 3D 世界輿圖依賴 Three.js，僅在切換到 3D 模式時按需載入，手機端預設直開輕量 2D 平面圖
const WorldMap3D = defineAsyncComponent({
  loader: () => import('./worldmap/WorldMap3D.vue'),
  delay: 120,
  loadingComponent: {
    render: () => h('div', { style: 'padding:40px 16px;text-align:center;color:var(--muted);' }, '正在載入 3D 世界輿圖…'),
  },
})

const props = defineProps<{ here: string }>()
const emit = defineEmits<{ close: [] }>()
const mode = ref<'3d' | '2d'>(isMobile.value ? '2d' : '3d')
const show2dBorders = ref(false)

const realmPaths = WORLD_REALMS.map((r) => ({
  ...r,
  d: borderPointsToSvgPath(r.polygon, true),
}))
const borderSegments = WORLD_BORDER_SEGMENTS.map((seg) => ({
  ...seg,
  d: borderPointsToSvgPath(seg.points, !!seg.closed),
  strokeColor:
    seg.kind === 'frontline'
      ? '#cf464a'
      : seg.kind === 'tribal'
        ? '#d6aa6a'
        : seg.kind === 'maritime'
          ? (REALM_BY_ID.get(seg.rightRealm ?? seg.leftRealm ?? '')?.color ?? '#7cb8e0')
          : seg.kind === 'neutral'
            ? '#e8dfd0'
            : '#f2e4c2',
}))

type Shape = 'capital' | 'city' | 'town' | 'port' | 'village' | 'fort'
const SHAPE: Record<string, Shape> = { capital: 'capital', city: 'city', town: 'town', port: 'port', village: 'village', fortress: 'fort', outpost: 'fort' }
const LEGEND: { shape: Shape; name: string }[] = [
  { shape: 'capital', name: '首都' }, { shape: 'city', name: '城市' }, { shape: 'town', name: '城鎮' },
  { shape: 'port', name: '港口' }, { shape: 'village', name: '村落' }, { shape: 'fort', name: '要塞、哨站' },
]
const places = overview.places as Record<string, number[]>
const labeled = new Set(overview.labeled)

const marks = computed(() => geography.locations
  .filter((l) => l.type !== 'dungeon' && places[l.id])
  .map((l) => {
    const [x = 0, y = 0] = places[l.id]!
    return { id: l.id, name: l.name, x, y, shape: SHAPE[l.type] ?? 'town', label: !labeled.has(l.id), region: geography.regions.find((r) => r.id === l.region)?.name ?? '' }
  }))
/** 目前的聚落；在地下城時標出路線相連的聚落 */
const hereMark = computed(() => {
  const loc = locationById(props.here)
  const id = places[loc.id] ? loc.id : geography.routes.map((r) => (r.a === loc.id ? r.b : r.b === loc.id ? r.a : '')).find((x) => places[x])
  return marks.value.find((m) => m.id === id)
})
</script>

<template>
  <figure class="overview">
    <div class="mode-bar">
      <button
        v-if="mode === '2d'"
        type="button"
        class="border-toggle-btn small"
        :class="{ on: show2dBorders }"
        title="開啟／關閉現實風格世界國境線（預設關閉）"
        @click="show2dBorders = !show2dBorders"
      >
        {{ show2dBorders ? '🏳 國境線：開' : '🏳 顯示國境線' }}
      </button>
      <div class="mode-pills" role="group" aria-label="世界地圖顯示模式">
        <button type="button" class="small" :class="{ on: mode === '3d' }" @click="mode = '3d'">🌍 3D 立體輿圖<span class="desktop-only">（支援推近城邦沙盤）</span></button>
        <button type="button" class="small" :class="{ on: mode === '2d' }" @click="mode = '2d'">🗺 2D 平面圖</button>
      </div>
    </div>

    <WorldMap3D v-if="mode === '3d'" :here="here" @close="emit('close')" />

    <template v-else>
      <div class="scroll">
      <svg :viewBox="`0 0 ${overview.width} ${overview.height}`" role="img" aria-label="世界總覽圖：埃隆迪亞大陸、東海與炎華之地">
        <image :href="overviewUrl" x="0" y="0" :width="overview.width" :height="overview.height" />
        <g v-if="show2dBorders" class="borders-layer">
          <!-- 十二勢力現實地圖冊式通透淡彩（絕不壓暗山川筆觸） -->
          <path
            v-for="r in realmPaths"
            :key="`fill-${r.id}`"
            :d="r.d"
            :fill="r.color"
            :fill-opacity="r.continent === 'sea' ? 0.06 : 0.11"
            stroke="none"
          />
          <!-- 共享國境線（底層墨邊＋上層國界線，精準對齊世界書邊界） -->
          <g v-for="seg in borderSegments" :key="seg.id">
            <path
              :d="seg.d"
              fill="none"
              class="border-casing"
              :class="seg.kind"
            />
            <path
              :d="seg.d"
              fill="none"
              class="border-core"
              :class="seg.kind"
              :stroke="seg.strokeColor"
            />
          </g>
          <!-- 十二政權國號標記 -->
          <g
            v-for="r in realmPaths"
            :key="`lbl-${r.id}`"
            class="realm-svg-label"
            :transform="`translate(${r.labelPx[0]} ${r.labelPx[1]})`"
          >
            <text text-anchor="middle" dominant-baseline="central" :fill="r.color">{{ r.shortName }}</text>
          </g>
        </g>
        <g v-if="hereMark" :transform="`translate(${hereMark.x} ${hereMark.y})`"><circle class="here-bg" r="22" /><circle class="here" r="22" /></g>
        <g v-for="m in marks" :key="m.id" :class="['mark', m.shape]" :transform="`translate(${m.x} ${m.y})`">
          <title>{{ m.name }}（{{ m.region }}）</title>
          <template v-if="m.shape === 'capital'">
            <circle r="13" class="ring" />
            <circle r="7" />
          </template>
          <circle v-else-if="m.shape === 'city'" r="9" />
          <rect v-else-if="m.shape === 'town' || m.shape === 'port'" x="-8" y="-8" width="16" height="16" />
          <polygon v-else-if="m.shape === 'village'" points="0,-11 10,7 -10,7" />
          <polygon v-else points="0,-11 10,0 0,11 -10,0" />
          <text v-if="m.label" x="16" y="7">{{ m.name }}</text>
        </g>
      </svg>
      </div>
      <figcaption class="legend small">
        <span v-for="l in LEGEND" :key="l.shape" class="item">
          <svg viewBox="-14 -14 28 28" width="16" height="16" :class="['mark', l.shape]" aria-hidden="true">
            <template v-if="l.shape === 'capital'"><circle r="12" class="ring" /><circle r="6" /></template>
            <circle v-else-if="l.shape === 'city'" r="9" />
            <rect v-else-if="l.shape === 'town' || l.shape === 'port'" x="-8" y="-8" width="16" height="16" />
            <polygon v-else-if="l.shape === 'village'" points="0,-11 10,7 -10,7" />
            <polygon v-else points="0,-11 10,0 0,11 -10,0" />
          </svg>{{ l.name }}
        </span>
        <span class="item"><svg viewBox="-14 -14 28 28" width="16" height="16" aria-hidden="true"><circle r="9" class="here-bg" /><circle r="9" class="here" /></svg>目前位置</span>
        <template v-if="show2dBorders">
          <span class="item"><i class="svg-b-line land" />主權國界</span>
          <span class="item"><i class="svg-b-line frontline" />魔族停戰前線</span>
          <span class="item"><i class="svg-b-line tribal" />部落疆界</span>
          <span class="item"><i class="svg-b-line maritime" />東海海疆線</span>
        </template>
      </figcaption>
    </template>
  </figure>
</template>

<style scoped>
.overview { margin: 0; min-width: 0; max-width: 100%; }
.mode-bar { display: flex; align-items: center; justify-content: flex-end; gap: 12px; flex-wrap: wrap; margin-bottom: 6px; }
.border-toggle-btn { cursor: pointer; user-select: none; }
.border-toggle-btn.on { background: var(--accent); color: #1f140a; border-color: var(--accent); font-weight: 700; }
.mode-pills { display: inline-flex; gap: 4px; flex-wrap: wrap; }
.borders-layer { pointer-events: none; }
.border-casing { stroke: rgba(24, 16, 10, 0.78); stroke-linecap: round; stroke-linejoin: miter; stroke-miterlimit: 3; }
.border-casing.land { stroke-width: 4.8; }
.border-casing.frontline { stroke-width: 5.6; stroke: rgba(30, 10, 10, 0.86); }
.border-casing.tribal { stroke-width: 4.2; stroke-dasharray: 12 6 3 6; }
.border-casing.maritime { stroke-width: 3.6; stroke: rgba(12, 28, 44, 0.48); stroke-dasharray: 14 9; }
.border-casing.neutral { stroke-width: 3.8; stroke-dasharray: 6 5; }
.border-core { stroke-linecap: round; stroke-linejoin: miter; stroke-miterlimit: 3; }
.border-core.land { stroke-width: 2.3; stroke-dasharray: 16 5 2.5 5; }
.border-core.frontline { stroke-width: 2.8; stroke-dasharray: 12 6; }
.border-core.tribal { stroke-width: 2.0; stroke-dasharray: 12 6 3 6; }
.border-core.maritime { stroke-width: 1.9; stroke-dasharray: 14 9; }
.border-core.neutral { stroke-width: 1.8; stroke-dasharray: 6 5; }
.realm-svg-label text { font-size: 20px; font-weight: 800; letter-spacing: 5px; filter: brightness(1.22); stroke: rgba(14, 10, 6, 0.94); stroke-width: 4.8px; paint-order: stroke; opacity: 0.94; }
.svg-b-line { display: inline-block; width: 18px; height: 0; vertical-align: middle; }
.svg-b-line.land { border-top: 2.5px solid #f2e4c2; }
.svg-b-line.frontline { border-top: 2.5px dashed #cf464a; }
.svg-b-line.tribal { border-top: 2.5px dotted #d6aa6a; }
.svg-b-line.maritime { border-top: 2.5px dashed #4c8fc4; }
.mode-pills button.on { background: var(--accent); color: #1f140a; border-color: var(--accent); font-weight: 700; }
.scroll { overflow-x: auto; max-width: 100%; border-radius: var(--radius); }
.scroll > svg { width: 100%; height: auto; display: block; }
/* 手機：地圖放大到看得清楚字，左右捲動；頂部模式按鈕壓縮成緊湊單行不佔垂直空間 */
@media (max-width: 768px), (max-height: 500px) and (pointer: coarse) {
  .desktop-only { display: none; }
  .mode-bar { justify-content: space-between; gap: 6px; margin-bottom: 5px; }
  .mode-pills { flex: 1; display: grid; grid-template-columns: 1fr 1fr; gap: 5px; }
  .mode-pills button { min-height: 32px; padding: 4px 6px; font-size: var(--fs-xs); white-space: nowrap; }
  .border-toggle-btn { min-height: 32px; padding: 4px 8px; font-size: var(--fs-xs); }
  .scroll { -webkit-overflow-scrolling: touch; }
  .scroll > svg { width: 900px; max-width: none; }
}
.mark circle, .mark rect, .mark polygon { stroke: #fff; stroke-width: 2.5; }
.mark.capital circle, .mark.city circle { fill: #b3261e; }
.mark.capital .ring { fill: none; stroke-width: 3.5; }
.mark.town rect { fill: #c47a12; }
.mark.port rect { fill: #1f5fa8; }
.mark.village polygon { fill: #2e7d32; }
.mark.fort polygon { fill: #5d4037; }
.mark text { font-size: 20px; font-weight: 700; fill: #fff; stroke: #2b1d0e; stroke-width: 4px; paint-order: stroke; pointer-events: none; }
.here-bg { fill: none; stroke: #2b1d0e; stroke-width: 9; }
.here { fill: none; stroke: #ffc107; stroke-width: 5; animation: pulse 1.6s ease-in-out infinite; }
@keyframes pulse { 50% { stroke: #fff3c4; } }
@media (prefers-reduced-motion: reduce) { .here { animation: none; } }
.legend { display: flex; flex-wrap: wrap; gap: 4px 14px; margin-top: 6px; }
.legend .item { display: inline-flex; align-items: center; gap: 4px; }
</style>

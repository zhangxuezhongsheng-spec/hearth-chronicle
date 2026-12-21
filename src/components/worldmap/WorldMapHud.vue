<script setup lang="ts">
// 3D 酒館大木桌世界輿圖全屏懸浮 HUD（與 Tabletop3DScene 內的真 3D 沙盤桌無縫配合）
import { computed, reactive, ref, watch } from 'vue'
import { charmLevel, charmName } from '@/engine/charm'
import { formatMoney } from '@/engine/money'
import { factionName } from '@/engine/security'
import { MODE_NAME } from '@/engine/travel'
import { shortestPath, type Path } from '@/engine/world'
import { openFor } from '@/engine/storyFlags'
import { useGame } from '@/stores/game'
import GameIcon from '@/components/ui/GameIcon.vue'
import { buildWorldGraph, LEGEND_ITEMS, type PlaceCategory, type WorldNode } from './worldMapData'
import type { ManorScreenLabel, NpcTravelerScreenLabel, RealmScreenLabel, RegionScreenLabel, ScreenLabel } from './worldAtlas3D'
import { hasOwnedManor, manorDefForCity } from '@/engine/manor'
import type { RoadJourneySnapshot, RoadScoutInfo } from '@/engine/road'
import { evaluateWorldMapTravel } from './worldTravel'
import WorldTravelTopClock from './WorldTravelTopClock.vue'
import WorldTravelEventCard from './WorldTravelEventCard.vue'
import WorldTravelLogPanel from './WorldTravelLogPanel.vue'

const props = defineProps<{
  here: string
  inManorCityId?: string
  visible: boolean
  screenLabels: ScreenLabel[]
  regionLabels: RegionScreenLabel[]
  realmLabels?: RealmScreenLabel[]
  npcTravelerLabels?: NpcTravelerScreenLabel[]
  manorLabels?: ManorScreenLabel[]
  /** 有進行中任務點（近郊／地下城／官道／特殊地圖）的地點 id：這些點沒有格子可標，只能標在地點牌上 */
  storyLocations?: string[]
  /** 當前活躍月度大事件或已追蹤《白鸛月報》新聞所在的城邦清單（在節點旁顯示暗紅火漆 📰 標） */
  newsLocations?: { id: string; tag: string; headline: string; major: boolean }[]
  activeDioramaNode: WorldNode | null
  camDist: number
  camYaw: number
  journey?: RoadJourneySnapshot | null
  speedMode?: 1 | 2
  paused?: boolean
  slowingForEvent?: boolean
  followingCamera?: boolean
  activeEncounter?: RoadScoutInfo | null
  encounterCountdownRatio?: number
  encounterCountdownSeconds?: number
  ambientActivity?: string
  ambientKey?: number
}>()

const emit = defineEmits<{
  close: []
  travelled: [destinationId: string]
  open2dMaps: []
  flyOverview: []
  flyNode: [nodeId: string, closeUp: boolean]
  focusPoint: [wx: number, wz: number]
  zoom: [factor: number]
  resetNorth: []
  setTopDown: [on: boolean]
  setLightMood: [mood: 'morning' | 'noon' | 'dusk']
  setRoutesVisible: [on: boolean]
  setBordersVisible: [on: boolean]
  setFilters: [filters: Record<PlaceCategory, boolean>]
  setSelection: [selectedId: string, path: Path | null]
  toggleSpeed: []
  togglePause: []
  refocusTraveler: []
  engageEncounter: []
  bypassEncounter: []
  openManor: [cityId: string]
  returnToCity: [cityId: string]
}>()

const game = useGame()
const { nodes, routes, nodeMap } = buildWorldGraph()
const storyLocationSet = computed(() => new Set(props.storyLocations ?? []))
const newsLocationMap = computed(() => {
  const m = new Map<string, { id: string; tag: string; headline: string; major: boolean }>()
  for (const item of props.newsLocations ?? []) m.set(item.id, item)
  return m
})
const displayScreenLabels = computed(() => {
  const stories = storyLocationSet.value
  const newsMap = newsLocationMap.value
  return props.screenLabels.map((lb) => ({
    lb,
    hasStory: stories.has(lb.id),
    news: newsMap.get(lb.id) ?? null,
  }))
})

const hereNode = computed<WorldNode>(() => {
  const direct = nodeMap.get(props.here)
  if (direct) return direct
  const linked = routes.find((r) => r.a.id === props.here || r.b.id === props.here)
  if (linked) return linked.a.id === props.here ? linked.b : linked.a
  return nodeMap.get('dawnlight') ?? nodes[0]!
})

const selectedId = ref<string>(hereNode.value.id)
const selectedNode = computed<WorldNode>(() => nodeMap.get(selectedId.value) ?? hereNode.value)

watch(() => props.here, () => {
  selectedId.value = hereNode.value.id
})

const selectedRoute = computed(() => {
  if (!selectedNode.value || selectedNode.value.id === props.here) return null
  const open = game.state ? openFor(game.state) : undefined
  return shortestPath(props.here, selectedNode.value.id, open)
})
const selectedRouteDays = computed(() => {
  const p = selectedRoute.value
  if (!p) return ''
  return p.days[0] === p.days[1] ? `${p.days[0]} 天` : `${p.days[0]}～${p.days[1]} 天`
})
const selectedRouteModes = computed(() => {
  const p = selectedRoute.value
  if (!p) return ''
  return [...new Set(p.legs.map((l) => MODE_NAME[l.mode]))].join('／')
})
const travelInfo = computed(() => evaluateWorldMapTravel(game.state, selectedNode.value.id, selectedRoute.value))
const travelFeedback = ref('')
const selectedManorDef = computed(() => (selectedNode.value.rawType !== 'dungeon' ? manorDefForCity(selectedNode.value.id) : null))
const selectedManorOwned = computed(() => (game.state && selectedManorDef.value ? hasOwnedManor(game.state, selectedNode.value.id) : false))

watch([selectedId, () => props.visible], () => {
  travelFeedback.value = ''
})

function embarkSelected() {
  const dest = selectedNode.value
  if (!dest || !travelInfo.value.canTravel) return
  travelFeedback.value = ''
  const prevReports = game.state?.reports.length ?? 0
  game.travel(dest.id, game.intent || undefined)
  if (game.state?.road) {
    game.intent = ''
    emit('travelled', dest.id)
    return
  }
  if (game.error) {
    travelFeedback.value = game.error
    return
  }
  if ((game.state?.reports.length ?? 0) > prevReports) {
    emit('close')
  }
}

watch([selectedId, selectedRoute], () => {
  emit('setSelection', selectedNode.value.id, selectedRoute.value)
}, { immediate: true })

const legendOpen = ref(true)
const showRoutes = ref(true)
const showBorders = ref(false)
const filters = reactive<Record<PlaceCategory, boolean>>({
  capital: true,
  city: true,
  town: true,
  port: true,
  village: true,
  fort: true,
  dungeon: true,
})

watch(showRoutes, (v) => emit('setRoutesVisible', v))
watch(showBorders, (v) => emit('setBordersVisible', v), { immediate: true })
watch(filters, () => emit('setFilters', { ...filters }))

type LightMood = 'morning' | 'noon' | 'dusk'
const lightMood = ref<LightMood>('noon')
const topDownMode = ref(false)

function toggleTopDown() {
  topDownMode.value = !topDownMode.value
  emit('setTopDown', topDownMode.value)
}

function cycleLightMood() {
  const order: LightMood[] = ['morning', 'noon', 'dusk']
  lightMood.value = order[(order.indexOf(lightMood.value) + 1) % order.length]!
  emit('setLightMood', lightMood.value)
}

const zoomLevel = computed<'L1' | 'L2' | 'L3'>(() => (props.camDist > 175 ? 'L1' : props.camDist > 58 ? 'L2' : 'L3'))
const zoomLevelText = computed(() => (zoomLevel.value === 'L1' ? 'L1 大陸全景' : zoomLevel.value === 'L2' ? 'L2 區域山河' : 'L3 城邦街巷'))

let lastClickAt = 0
let lastClickNodeId = ''
function onLabelClick(node: WorldNode) {
  const now = performance.now()
  if (lastClickNodeId === node.id && now - lastClickAt < 380) {
    selectedId.value = node.id
    emit('flyNode', node.id, true)
    lastClickAt = 0
    return
  }
  lastClickNodeId = node.id
  lastClickAt = now
  selectedId.value = node.id
  if (props.camDist < 62) {
    emit('flyNode', node.id, true)
  }
}
</script>

<template>
  <Transition name="hud-fade">
    <div v-if="visible" class="table-atlas-hud">
      <!-- 3D 投影大區域標題與十二政權國號浮標 -->
      <div class="overlay-layer" aria-hidden="true">
        <span
          v-for="r in regionLabels"
          v-show="r.visible"
          :key="r.id"
          class="region-tag"
          :style="{ transform: `translate3d(${r.x}px, ${r.y}px, 0) translate(-50%, -50%)` }"
        >
          {{ r.name }}
        </span>
        <span
          v-for="rm in (realmLabels ?? [])"
          v-show="rm.visible && showBorders"
          :key="`realm-${rm.id}`"
          class="realm-tag"
          :style="{
            transform: `translate3d(${rm.x}px, ${rm.y}px, 0) translate(-50%, -50%)`,
            color: rm.color,
          }"
        >
          {{ rm.name }}
        </span>
      </div>

      <!-- 3D 投影銳利城邦／地下城標牌 -->
      <div class="overlay-layer labels-layer">
        <button
          v-for="item in displayScreenLabels"
          v-show="item.lb.visible"
          :key="item.lb.id"
          type="button"
          class="pin-label"
          :class="[item.lb.cat, { here: item.lb.isHere, selected: item.lb.isSelected }]"
          :style="{ transform: `translate3d(${item.lb.x}px, ${item.lb.y}px, 0) translate(-50%, -100%) scale(${item.lb.scale})` }"
          :title="`${item.lb.name}（單擊查看路線・雙擊推近俯瞰 3D 沙盤）`"
          @pointerdown.stop
          @click.stop="onLabelClick(nodeMap.get(item.lb.id)!)"
        >
          <i class="pin-dot" />
          <span v-if="item.hasStory" class="story-star" title="這裡有進行中的任務目標">★</span>
          <span>{{ item.lb.name }}</span>
          <span
            v-if="item.news"
            class="news-seal"
            :class="{ major: item.news.major }"
            :title="`【${item.news.tag}】${item.news.headline}`"
          >📰</span>
          <em v-if="item.lb.isHere" class="here-pill">當前</em>
        </button>

        <!-- 城外附屬莊園 3D 地標名牌（例如晨光城外子爵莊園，點擊查看／前往） -->
        <button
          v-for="ml in (manorLabels ?? [])"
          v-show="ml.visible"
          :key="`manor-${ml.cityId}`"
          type="button"
          class="pin-label manor-pin"
          :style="{ transform: `translate3d(${ml.x}px, ${ml.y}px, 0) translate(-50%, -100%)` }"
          :title="`${ml.manorName}（附屬於 ${ml.cityName}・城外獨立領地，點擊查看／參觀）`"
          @pointerdown.stop
          @click.stop="emit('openManor', ml.cityId)"
        >
          <span class="manor-crest">🏛️</span>
          <span>{{ ml.manorName }}</span>
        </button>

        <!-- 大世界官道上正在跨城旅行的 NPC 名牌（熟人恆常金邊高亮，陌生旅人近中距顯示，點擊可飛往觀摩） -->
        <button
          v-for="nt in (npcTravelerLabels ?? [])"
          v-show="nt.visible && (nt.known || camDist < 220)"
          :key="`npc-tr-${nt.id}`"
          type="button"
          class="npc-traveler-tag"
          :class="{ known: nt.known }"
          :style="{ transform: `translate3d(${nt.x}px, ${nt.y}px, 0) translate(-50%, -100%)` }"
          :title="`${nt.name}（Lv.${nt.level} ${nt.title}）｜正在從 ${nt.originName} 前往 ${nt.destinationName}（點擊推近查看）`"
          @pointerdown.stop
          @click.stop="emit('focusPoint', nt.wx, nt.wz)"
        >
          <span class="nt-icon">{{ nt.known ? '★' : '🚶' }}</span>
          <span class="nt-name">{{ nt.name }}</span>
          <span class="nt-dest">→{{ nt.destinationName }}</span>
        </button>
      </div>

      <!-- 類《天國：拯救》大世界快速旅行頂部《魔獸爭霸3》滑降刻度鐘懸浮窗 -->
      <WorldTravelTopClock
        :journey="journey ?? null"
        :speed-mode="speedMode ?? 1"
        :paused="!!paused"
        :slowing-for-event="!!slowingForEvent"
        :following-camera="followingCamera !== false"
        :ambient-activity="ambientActivity"
        :ambient-key="ambientKey"
        @toggle-speed="emit('toggleSpeed')"
        @toggle-pause="emit('togglePause')"
        @refocus="emit('refocusTraveler')"
      />

      <!-- 右側直向懸浮雙框：上方為遭遇事件抉擇窗，正下方為旅途紀事懸浮框（位於右下縮放／指南針之上） -->
      <div v-if="journey?.onWorldMap" class="wc3-travel-right-stack">
        <WorldTravelEventCard
          :encounter="activeEncounter ?? null"
          :countdown-ratio="encounterCountdownRatio"
          :countdown-seconds="encounterCountdownSeconds"
          docked
          @engage="emit('engageEncounter')"
          @bypass="emit('bypassEncounter')"
        />
        <WorldTravelLogPanel
          :journey="journey ?? null"
          docked
        />
      </div>

      <!-- 左上角：選中城邦／地牢徽章詳情卡（快速行軍途中自動收起，讓視野清爽聚焦主角與刻度鐘！） -->
      <aside v-if="!journey?.onWorldMap" class="wm-hud hud-tl">
        <div class="crest-card">
          <div class="crest-head">
            <div class="crest-shield" :class="selectedNode.category">
              <GameIcon :name="selectedNode.category === 'dungeon' ? 'skull' : selectedNode.category === 'port' ? 'compass' : 'flag'" :size="18" />
            </div>
            <div class="crest-titles">
              <strong>{{ selectedNode.name }}</strong>
              <span>{{ selectedNode.regionName }}<template v-if="selectedNode.faction">・{{ factionName(selectedNode.faction) }}</template></span>
            </div>
          </div>
          <p class="crest-lore">{{ selectedNode.profile.lore }}</p>
          <div v-if="selectedNode.profile.landmarks.length" class="crest-landmarks">
            <span v-for="lm in selectedNode.profile.landmarks.slice(0, 4)" :key="lm" class="lm-chip">{{ lm }}</span>
          </div>
          <div class="crest-meta">
            <span v-if="selectedNode.rawType !== 'dungeon'">魅氣・{{ charmName(charmLevel(selectedNode.id)) }}</span>
            <span v-if="inManorCityId && selectedNode.id === inManorCityId" class="meta-here">📍 目前位於城外莊園（附屬此城）</span>
            <span v-else-if="selectedNode.id === hereNode.id" class="meta-here">📍 你目前正身處此地</span>
            <template v-else-if="selectedRoute">
              <span class="meta-route">
                🧭 距此約 <b>{{ selectedRouteDays }}</b>（{{ selectedRouteModes }}）
              </span>
              <span v-if="travelInfo.viaText" class="meta-sub">途經：{{ travelInfo.viaText }}</span>
              <span v-if="travelInfo.totalFare > 0" class="meta-fare">
                ⛵ 船資：全隊 <b>{{ formatMoney(travelInfo.totalFare) }}</b><template v-if="travelInfo.partySize > 1">（每人 {{ formatMoney(travelInfo.perPersonFare) }}）</template>
              </span>
              <span v-if="travelInfo.overdueHint" class="meta-warn" :class="{ hard: travelInfo.overdue === 'will' }">
                ⏳ {{ travelInfo.overdueHint }}
              </span>
            </template>
            <span v-else class="meta-muted">尚未探明直達航線</span>
          </div>
          <button
            v-if="inManorCityId && selectedNode.id === inManorCityId"
            type="button"
            class="travel-go-btn"
            :title="`離開莊園並直接進入 ${selectedNode.name}`"
            @click="emit('returnToCity', selectedNode.id)"
          >
            <span>🏘️ 離開莊園・進入{{ selectedNode.name }}</span>
          </button>
          <button
            v-else-if="selectedNode.id !== hereNode.id && selectedRoute"
            type="button"
            class="travel-go-btn"
            :disabled="!travelInfo.canTravel"
            :title="travelInfo.canTravel ? `直接啟程前往 ${selectedNode.name}` : travelInfo.reason"
            @click="embarkSelected"
          >
            <GameIcon name="compass" :size="14" />
            <span>{{ travelInfo.canTravel ? `啟程前往・${selectedNode.name}` : travelInfo.reason }}</span>
          </button>
          <p v-if="travelFeedback" class="travel-err">{{ travelFeedback }}</p>
          <div class="crest-actions">
            <button type="button" class="gold-act primary" @click="emit('flyNode', selectedNode.id, true)">
              <GameIcon name="search" :size="13" />俯瞰 3D {{ selectedNode.category === 'dungeon' ? '遺跡' : '城邦' }}
            </button>
            <button type="button" class="gold-act" @click="emit('flyOverview')">
              <GameIcon name="map" :size="13" />全大陸全景
            </button>
          </div>
          <button
            v-if="selectedManorDef"
            type="button"
            class="manor-entry-btn"
            :class="{ owned: selectedManorOwned }"
            @click="emit('openManor', selectedNode.id)"
          >
            <span>🏛️</span>
            <span>{{ selectedManorOwned ? `前往我的莊園・${selectedManorDef.title}` : `城外附屬莊園・${selectedManorDef.title}` }}</span>
            <small>{{ selectedManorOwned ? '已持有' : '子爵解鎖 / 參觀' }}</small>
          </button>
        </div>
      </aside>

      <!-- 左下角：圖例與篩選面板 -->
      <aside class="wm-hud hud-bl">
        <div class="legend-card">
          <button type="button" class="legend-head" @click="legendOpen = !legendOpen">
            <span><GameIcon name="eye" :size="12" /> 圖例與篩選</span>
            <small>{{ legendOpen ? '收起' : '展開' }}</small>
          </button>
          <div v-if="legendOpen" class="legend-list">
            <label v-for="item in LEGEND_ITEMS" :key="item.cat" class="leg-row">
              <input v-model="filters[item.cat]" type="checkbox" />
              <i class="leg-dot" :style="{ background: item.color }" />
              <span>{{ item.name }}</span>
            </label>
            <label class="leg-row route-row">
              <input v-model="showRoutes" type="checkbox" />
              <i class="leg-line" />
              <span>商路與海航線</span>
            </label>
            <label class="leg-row border-row">
              <input v-model="showBorders" type="checkbox" />
              <i class="leg-border" />
              <span>國境線與勢力版圖</span>
            </label>
            <div v-if="showBorders" class="border-sub-legend">
              <span><i class="b-sample land" />主權國界</span>
              <span><i class="b-sample front" />魔族前線</span>
              <span><i class="b-sample sea" />東海海疆</span>
            </div>
            <div class="leg-row story-hint">
              <i class="leg-star">★</i>
              <span>任務目標就在這座城（近郊／地下城／特殊地圖）</span>
            </div>
          </div>
        </div>
      </aside>

      <!-- 右上角：視角、光影、平面圖與收起世界地圖 -->
      <aside class="wm-hud hud-tr">
        <div class="ctrl-bar">
          <button type="button" class="ctrl-btn" title="一鍵拉遠俯瞰整張 3D 沙盤大木桌" @click="emit('flyOverview')">
            <GameIcon name="map" :size="13" />全景
          </button>
          <button type="button" class="ctrl-btn" :title="`定位目前所在地：${hereNode.name}`" @click="emit('flyNode', hereNode.id, false)">
            <GameIcon name="pin" :size="13" />定位我
          </button>
          <button type="button" class="ctrl-btn" :class="{ on: showBorders }" title="切換現實風格世界國境線與十二政權版圖（預設關閉）" @click="showBorders = !showBorders">
            <GameIcon name="flag" :size="13" />{{ showBorders ? '國境線：開' : '國境線' }}
          </button>
          <button type="button" class="ctrl-btn" :class="{ on: topDownMode }" title="切換 3D 斜視立體／垂直戰略俯瞰" @click="toggleTopDown">
            <GameIcon name="compass" :size="13" />{{ topDownMode ? '俯瞰中' : '3D斜視' }}
          </button>
          <button type="button" class="ctrl-btn" title="切換晨光／正午／暮色日照" @click="cycleLightMood">
            <GameIcon :name="lightMood === 'dusk' ? 'moon' : 'sun'" :size="13" />
            {{ lightMood === 'morning' ? '晨光' : lightMood === 'noon' ? '正午' : '暮色' }}
          </button>
          <button type="button" class="ctrl-btn" title="查看西大陸／東大陸 2D 平面詳圖" @click="emit('open2dMaps')">
            <GameIcon name="scroll" :size="13" />平面詳圖
          </button>
          <button
            v-if="!journey?.onWorldMap"
            type="button"
            class="ctrl-btn close-atlas"
            title="合上木質隔斷門並收起 3D 世界地圖（Esc）"
            @click="emit('close')"
          >
            <span>✕ 收起地圖</span>
          </button>
        </div>
        <div v-if="activeDioramaNode" class="diorama-banner">
          <span>{{ activeDioramaNode.category === 'dungeon' ? '🕳 正在俯瞰 3D 地牢遺跡' : '🏰 正在俯瞰 3D 城邦沙盤' }}</span>
          <b>{{ activeDioramaNode.name }}</b>
        </div>
      </aside>

      <!-- 右下角：LOD 層級、縮放與復古指南針 -->
      <aside class="wm-hud hud-br">
        <div class="zoom-pill">
          <span class="lod-tag" :class="zoomLevel.toLowerCase()">{{ zoomLevelText }}</span>
          <div class="zoom-btns">
            <button type="button" title="放大（深入城邦 3D 沙盤）" @click="emit('zoom', 0.75)">＋</button>
            <button type="button" title="縮小（拉回大陸全景）" @click="emit('zoom', 1.32)">－</button>
          </div>
        </div>
        <button type="button" class="compass-dial" title="點擊復位正北朝向（中鍵拖曳可自由旋轉 3D 視角）" @click="emit('resetNorth')">
          <span class="compass-n">北</span>
          <span class="compass-needle" :style="{ transform: `rotate(${-camYaw}rad)` }" />
        </button>
      </aside>

      <!-- 底部操作提示 -->
      <div class="wm-hint" aria-hidden="true">
        WASD / 左鍵拖動調整地圖位置 · 滾輪縮放進 3D 沙盤 · 中鍵拖動旋轉視角 · 啟程後於大世界自動行軍
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.table-atlas-hud {
  position: fixed;
  inset: 0;
  z-index: 25;
  pointer-events: none;
  user-select: none;
}

.hud-fade-enter-active,
.hud-fade-leave-active {
  transition: opacity 0.28s ease;
}
.hud-fade-enter-from,
.hud-fade-leave-to {
  opacity: 0;
}

.overlay-layer {
  position: absolute;
  inset: 0;
  pointer-events: none;
  overflow: hidden;
}
.labels-layer { z-index: 2; }

.region-tag {
  position: absolute;
  top: 0;
  left: 0;
  padding: 2px 9px;
  border-radius: 999px;
  background: rgba(18, 13, 9, 0.56);
  border: 1px solid rgba(226, 186, 108, 0.38);
  color: #f4dca6;
  font-size: 0.78rem;
  font-weight: 800;
  letter-spacing: 0.14em;
  text-shadow: 0 1px 4px #000;
  white-space: nowrap;
}
.realm-tag {
  position: absolute;
  top: 0;
  left: 0;
  font-size: 0.86rem;
  font-weight: 800;
  letter-spacing: 0.24em;
  filter: brightness(1.26) saturate(1.08);
  text-shadow:
    0 1px 2px rgba(8, 6, 4, 0.98),
    0 0 8px rgba(8, 6, 4, 0.95),
    0 0 16px rgba(8, 6, 4, 0.78);
  opacity: 0.94;
  white-space: nowrap;
}

.pin-label {
  position: absolute;
  top: 0;
  left: 0;
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px 2px 6px;
  min-height: 0;
  border-radius: 999px;
  border: 1px solid rgba(235, 200, 128, 0.58);
  background: rgba(20, 15, 11, 0.8);
  color: #faf0d7;
  font-size: 0.74rem;
  font-weight: 700;
  line-height: 1.25;
  white-space: nowrap;
  cursor: pointer;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.65);
  transition: background 0.15s, border-color 0.15s;
}
.pin-label:hover {
  background: rgba(54, 34, 18, 0.94);
  border-color: #ffd97a;
}
.pin-label.selected {
  background: rgba(34, 58, 76, 0.94);
  border-color: #7ee5ff;
  box-shadow: 0 0 12px rgba(126, 229, 255, 0.45);
}
.pin-label.here {
  border-color: #ffd04a;
  box-shadow: 0 0 12px rgba(255, 208, 74, 0.55);
}
.pin-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #d99a2e;
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.7);
}
.pin-label.capital .pin-dot { background: #e04a3a; width: 8px; height: 8px; }
.pin-label.city .pin-dot { background: #d46b3b; }
.pin-label.port .pin-dot { background: #3986cc; }
.pin-label.village .pin-dot { background: #4ea352; }
.pin-label.fort .pin-dot { background: #9c7e66; }
.pin-label.dungeon .pin-dot { background: #b174e0; }
.story-hint {
  align-items: flex-start;
  gap: 6px;
  padding-top: 4px;
  border-top: 1px dashed rgba(255, 208, 74, 0.28);
  color: #e9d6a8;
  font-size: 0.72rem;
  line-height: 1.35;
}
.leg-star {
  color: #ffd04a;
  font-style: normal;
  font-weight: 700;
  text-shadow: 0 0 6px rgba(255, 208, 74, 0.8);
}

.story-star {
  color: #ffd04a;
  font-size: 0.72rem;
  line-height: 1;
  text-shadow: 0 0 6px rgba(255, 208, 74, 0.85), 0 1px 2px rgba(0, 0, 0, 0.9);
  animation: story-star-pulse 1.8s ease-in-out infinite;
}
@keyframes story-star-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.45; }
}

.news-seal {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0 4px;
  height: 16px;
  border-radius: 999px;
  background: radial-gradient(circle at 35% 30%, #b82f24, #6f150f);
  border: 1px solid rgba(255, 206, 168, 0.72);
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.65), 0 0 6px rgba(184, 47, 36, 0.55);
  font-size: 0.62rem;
  line-height: 1;
}
.news-seal.major {
  background: radial-gradient(circle at 35% 30%, #d93b2b, #851810);
  border-color: #ffd59e;
  box-shadow: 0 1px 5px rgba(0, 0, 0, 0.7), 0 0 8px rgba(226, 68, 48, 0.72);
}

.here-pill {
  font-style: normal;
  font-size: 0.6rem;
  padding: 0 4px;
  border-radius: 3px;
  background: #ffd04a;
  color: #261608;
  font-weight: 800;
}

.wm-hud {
  position: absolute;
  z-index: 6;
  pointer-events: auto;
}
.hud-tl { top: 20px; left: 20px; width: 266px; max-width: calc(100vw - 40px); }
.hud-bl { bottom: 34px; left: 20px; }
.hud-tr { top: 20px; right: 20px; display: flex; flex-direction: column; align-items: flex-end; gap: 8px; }
.hud-br { bottom: 34px; right: 20px; display: flex; align-items: flex-end; gap: 10px; }

.wc3-travel-right-stack {
  position: fixed;
  right: 0;
  top: 86px;
  bottom: 104px;
  z-index: 52;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  align-items: flex-end;
  gap: 12px;
  pointer-events: none;
}

.crest-card,
.legend-card {
  background: linear-gradient(175deg, rgba(32, 23, 16, 0.95), rgba(20, 14, 10, 0.96));
  border: 1px solid rgba(208, 166, 86, 0.65);
  border-radius: 6px;
  color: #f4e6c8;
  box-shadow: 0 10px 26px rgba(0, 0, 0, 0.62);
}
.crest-card { padding: 11px 13px; display: grid; gap: 7px; }
.crest-head { display: flex; align-items: center; gap: 9px; }
.crest-shield {
  flex: none;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: radial-gradient(circle at 35% 30%, #c44a34, #5c1b12);
  border: 2px solid #e4bc69;
  color: #fff2cc;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.5);
}
.crest-shield.port { background: radial-gradient(circle at 35% 30%, #3a7cb5, #183a5c); }
.crest-shield.village { background: radial-gradient(circle at 35% 30%, #4b8f4c, #1d4420); }
.crest-shield.dungeon { background: radial-gradient(circle at 35% 30%, #864db8, #361952); }
.crest-titles { display: flex; flex-direction: column; min-width: 0; }
.crest-titles strong { font-size: 1rem; color: #fce4aa; line-height: 1.2; }
.crest-titles span { font-size: 0.72rem; color: #ccb68c; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

.crest-lore { margin: 0; font-size: 0.75rem; line-height: 1.5; color: #e6d7ba; }
.crest-landmarks { display: flex; flex-wrap: wrap; gap: 4px; }
.lm-chip {
  padding: 1px 6px;
  border-radius: 3px;
  background: rgba(214, 170, 88, 0.14);
  border: 1px solid rgba(214, 170, 88, 0.35);
  color: #f0d494;
  font-size: 0.65rem;
}
.crest-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 0.72rem;
  color: #cbb894;
  padding-top: 4px;
  border-top: 1px dashed rgba(214, 170, 88, 0.28);
}
.meta-here { color: #ffd460; font-weight: 700; }
.meta-route { color: #8fe8ff; }
.meta-sub { color: #c7b89c; font-size: 0.68rem; }
.meta-fare { color: #f6d57a; }
.meta-warn { color: #f5b963; font-size: 0.69rem; }
.meta-warn.hard { color: #ff8e7a; font-weight: 700; }
.meta-muted { color: #9c8c72; }

.travel-go-btn {
  width: 100%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 7px 10px;
  min-height: 0;
  border-radius: 5px;
  border: 1px solid #82d9a4;
  background: linear-gradient(180deg, #2d7a52, #1b4d34);
  color: #f4fff7;
  font-size: 0.79rem;
  font-weight: 800;
  letter-spacing: 0.03em;
  cursor: pointer;
  box-shadow: 0 3px 12px rgba(24, 96, 58, 0.5), inset 0 1px 0 rgba(255, 255, 255, 0.22);
  transition: filter 0.14s, transform 0.12s;
}
.travel-go-btn:hover:not(:disabled) {
  filter: brightness(1.12);
  transform: translateY(-1px);
}
.travel-go-btn:active:not(:disabled) {
  transform: translateY(0);
}
.travel-go-btn:disabled {
  border-color: rgba(186, 160, 114, 0.34);
  background: rgba(58, 48, 38, 0.74);
  color: #b4a38a;
  box-shadow: none;
  cursor: not-allowed;
}
.travel-err {
  margin: 0;
  padding: 4px 7px;
  border-radius: 4px;
  border: 1px solid rgba(235, 112, 92, 0.55);
  background: rgba(132, 34, 24, 0.36);
  color: #ffd0c6;
  font-size: 0.7rem;
  line-height: 1.4;
}

.crest-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.gold-act {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 5px 8px;
  min-height: 0;
  border-radius: 4px;
  border: 1px solid rgba(208, 166, 86, 0.6);
  background: rgba(244, 214, 146, 0.12);
  color: #f6e1b2;
  font-size: 0.72rem;
  font-weight: 700;
  cursor: pointer;
}
.gold-act:hover { background: rgba(244, 214, 146, 0.24); }
.gold-act.primary {
  border-color: #d99d43;
  background: linear-gradient(180deg, #b8422b, #7d2415);
  color: #fff2d6;
}
.gold-act.primary:hover { filter: brightness(1.1); }

.legend-card { padding: 6px 9px; min-width: 146px; }
.legend-head {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 0;
  min-height: 0;
  border: none;
  background: transparent;
  color: #f2d79a;
  font-size: 0.74rem;
  font-weight: 700;
  cursor: pointer;
}
.legend-head small { color: #bda57b; font-weight: 400; }
.legend-list { display: grid; gap: 4px; margin-top: 6px; padding-top: 6px; border-top: 1px dashed rgba(208, 166, 86, 0.28); }
.leg-row { display: flex; align-items: center; gap: 6px; font-size: 0.71rem; color: #e6d8bc; cursor: pointer; }
.leg-row input { margin: 0; accent-color: #d9a043; }
.leg-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; }
.leg-line { width: 14px; height: 0; border-top: 2px dashed #e6cf92; flex: none; }
.leg-border { width: 14px; height: 0; border-top: 2px solid #f4da90; box-shadow: 0 0 0 1px rgba(24, 16, 10, 0.8); flex: none; }
.route-row { margin-top: 2px; padding-top: 4px; border-top: 1px solid rgba(255, 255, 255, 0.08); }
.border-sub-legend { display: flex; flex-wrap: wrap; gap: 4px 8px; padding-left: 18px; font-size: 0.64rem; color: #ccb892; }
.border-sub-legend span { display: inline-flex; align-items: center; gap: 4px; }
.b-sample { width: 12px; height: 0; flex: none; }
.b-sample.land { border-top: 2px solid #f6e09e; }
.b-sample.front { border-top: 2px dashed #ff545c; }
.b-sample.sea { border-top: 2px dotted #58c6ff; }

.ctrl-bar { display: flex; flex-wrap: wrap; gap: 5px; justify-content: flex-end; }
.ctrl-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 6px 10px;
  min-height: 0;
  border-radius: 999px;
  border: 1px solid rgba(212, 170, 92, 0.64);
  background: rgba(24, 17, 12, 0.94);
  color: #f3dfb4;
  font-size: 0.74rem;
  font-weight: 700;
  cursor: pointer;
}
.ctrl-btn:hover,
.ctrl-btn.on {
  background: rgba(150, 52, 32, 0.9);
  border-color: #f3cb78;
  color: #fff6dc;
}
.ctrl-btn.close-atlas {
  border-color: #e49464;
  background: linear-gradient(180deg, #9c2b1e, #63170e);
  color: #fff0d8;
}
.ctrl-btn.close-atlas:hover { filter: brightness(1.12); }

.diorama-banner {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 11px;
  border-radius: 999px;
  background: rgba(28, 48, 38, 0.9);
  border: 1px solid rgba(136, 218, 170, 0.62);
  color: #daf8e4;
  font-size: 0.74rem;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.45);
}
.diorama-banner b { color: #ffe799; }

.zoom-pill {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 9px;
  border-radius: 999px;
  background: rgba(24, 17, 12, 0.88);
  border: 1px solid rgba(208, 166, 86, 0.58);
  color: #f3dfb4;
  font-size: 0.72rem;
}
.lod-tag { font-weight: 700; white-space: nowrap; }
.lod-tag.l3 { color: #8cf0b4; }
.lod-tag.l2 { color: #8adfff; }
.zoom-btns { display: inline-flex; gap: 3px; }
.zoom-btns button {
  width: 22px;
  height: 22px;
  padding: 0;
  min-height: 0;
  border-radius: 50%;
  border: 1px solid rgba(212, 170, 92, 0.55);
  background: rgba(255, 240, 200, 0.1);
  color: #fae5b4;
  font-weight: 800;
  cursor: pointer;
}
.zoom-btns button:hover { background: rgba(212, 170, 92, 0.32); }

.compass-dial {
  position: relative;
  width: 50px;
  height: 50px;
  padding: 0;
  min-height: 0;
  border-radius: 50%;
  border: 2px solid #d5aa56;
  background: radial-gradient(circle, #2a1e15 0%, #140e0a 80%);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.65), inset 0 0 0 2px rgba(255, 224, 146, 0.22);
  cursor: pointer;
}
.compass-n {
  position: absolute;
  top: 2px;
  left: 50%;
  transform: translateX(-50%);
  font-size: 0.56rem;
  font-weight: 800;
  color: #f2ca74;
}
.compass-needle {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 4px;
  height: 26px;
  margin-left: -2px;
  margin-top: -13px;
  background: linear-gradient(180deg, #e04632 0 50%, #d8cbb0 50% 100%);
  clip-path: polygon(50% 0, 100% 50%, 50% 100%, 0 50%);
}

.npc-traveler-tag {
  position: absolute;
  left: 0;
  top: 0;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid rgba(196, 174, 134, 0.52);
  background: rgba(24, 19, 14, 0.78);
  color: #efe2c4;
  font-size: 0.67rem;
  line-height: 1.25;
  white-space: nowrap;
  cursor: pointer;
  pointer-events: auto;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.52);
  transition: border-color 0.16s ease, background 0.16s ease;
}
.npc-traveler-tag:hover {
  border-color: #f4d382;
  background: rgba(42, 30, 18, 0.92);
}
.npc-traveler-tag.known {
  border-color: rgba(246, 204, 102, 0.85);
  background: linear-gradient(180deg, rgba(64, 44, 18, 0.92), rgba(34, 23, 12, 0.92));
  color: #fff2c6;
  font-weight: 700;
}
.npc-traveler-tag .nt-icon {
  font-size: 0.72rem;
}
.npc-traveler-tag .nt-dest {
  opacity: 0.82;
  font-size: 0.62rem;
}

.wm-hint {
  position: absolute;
  left: 50%;
  bottom: 8px;
  transform: translateX(-50%);
  z-index: 5;
  padding: 3px 12px;
  border-radius: 999px;
  background: rgba(12, 10, 8, 0.72);
  border: 1px solid rgba(208, 166, 86, 0.28);
  color: #e4d2ad;
  font-size: 0.68rem;
  white-space: nowrap;
  pointer-events: none;
}

.pin-label.manor-pin {
  border-color: rgba(244, 198, 96, 0.92);
  background: linear-gradient(180deg, rgba(66, 42, 20, 0.92), rgba(32, 20, 12, 0.92));
  color: #ffefc4;
  box-shadow: 0 2px 12px rgba(244, 172, 41, 0.34), 0 2px 6px rgba(0, 0, 0, 0.6);
}
.pin-label.manor-pin:hover {
  border-color: #ffe388;
  background: linear-gradient(180deg, rgba(96, 60, 24, 0.96), rgba(48, 28, 14, 0.96));
}
.manor-crest {
  font-size: 0.78rem;
  line-height: 1;
}

.manor-entry-btn {
  margin-top: 8px;
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 10px;
  border-radius: 8px;
  border: 1px solid rgba(212, 168, 83, 0.62);
  background: linear-gradient(180deg, rgba(58, 38, 20, 0.92), rgba(30, 19, 12, 0.94));
  color: #fce7b2;
  font-size: 0.76rem;
  font-weight: 700;
  cursor: pointer;
  transition: border-color 0.16s ease, filter 0.16s ease, transform 0.12s ease;
}
.manor-entry-btn:hover {
  border-color: #f4d382;
  filter: brightness(1.1);
}
.manor-entry-btn.owned {
  border-color: rgba(110, 231, 183, 0.72);
  background: linear-gradient(180deg, rgba(24, 58, 42, 0.92), rgba(14, 34, 25, 0.94));
  color: #d1fae5;
}
.manor-entry-btn small {
  margin-left: auto;
  padding: 1px 6px;
  border-radius: 999px;
  background: rgba(192, 132, 252, 0.22);
  border: 1px solid rgba(192, 132, 252, 0.45);
  color: #e9d5ff;
  font-size: 0.65rem;
  white-space: nowrap;
}
.manor-entry-btn.owned small {
  background: rgba(16, 185, 129, 0.25);
  border-color: rgba(110, 231, 183, 0.5);
  color: #a7f3d0;
}
</style>

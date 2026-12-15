<script setup lang="ts">
import { computed, nextTick, ref, toRaw, watch } from 'vue'
import { searchBuildings, type BuildingCategory, type BuildingLocatorEntry } from '@/engine/buildingLocator'
import { searchNpcLocations, type NpcLocatorEntry, type NpcLocatorScope } from '@/engine/npcLocator'
import { commissionBadgeForNpc } from '@/engine/commissions'
import { useGame } from '@/stores/game'
import { useSettings } from '@/stores/settings'
import GameIcon from '@/components/ui/GameIcon.vue'

const props = defineProps<{
  /** 嵌入手機端 BottomSheet 時預設展開、免折疊按鈕並自動撐滿寬度 */
  embedded?: boolean
}>()

const emit = defineEmits<{
  focusWorldNode: [locationId: string]
  located: []
}>()

const game = useGame()
const settings = useSettings()
const open = ref(!!props.embedded)
const mode = ref<'npc' | 'building'>('npc')
const query = ref('')
const scope = ref<NpcLocatorScope>('all')
const buildingCategory = ref<BuildingCategory>('all')
const refreshSeq = ref(0)
const inputEl = ref<HTMLInputElement | null>(null)

const SCOPES: { id: NpcLocatorScope; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'named', label: '具名' },
  { id: 'town', label: '本城' },
  { id: 'area', label: '同區' },
  { id: 'known', label: '認識' },
]

const BUILDING_CATEGORIES: { id: BuildingCategory; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'service', label: '服務' },
  { id: 'shop', label: '商店' },
  { id: 'landmark', label: '地標' },
]

function toggleOpen() {
  open.value = !open.value
  if (open.value) {
    void nextTick(() => inputEl.value?.focus())
  }
}

function switchMode(nextMode: 'npc' | 'building') {
  if (mode.value === nextMode) return
  mode.value = nextMode
  query.value = ''
  void nextTick(() => inputEl.value?.focus())
}

function closePanel() {
  open.value = false
}

watch(() => game.state?.combat, (combat) => {
  if (combat) open.value = false
})

const npcResult = computed(() => {
  if (!open.value || mode.value !== 'npc' || !game.state) return { total: 0, items: [] as NpcLocatorEntry[] }
  // 僅追蹤關鍵狀態版本，內部以 toRaw() 純只讀查詢，避免對 2,500+ NPC 建立 Proxy 追蹤開銷
  void refreshSeq.value
  void game.state.location
  void game.state.position?.area
  void game.state.position?.x
  void game.state.position?.y
  void game.state.time.day
  void game.state.time.hour
  void game.state.time.minute
  void game.state.party.length
  return searchNpcLocations(toRaw(game.state), {
    query: query.value,
    scope: scope.value,
    limit: 60,
  })
})

const buildingResult = computed(() => {
  if (!open.value || mode.value !== 'building' || !game.state) return { total: 0, items: [] as BuildingLocatorEntry[] }
  void refreshSeq.value
  void game.state.location
  void game.state.position?.area
  void game.state.position?.x
  void game.state.position?.y
  void settings.adultContent
  return searchBuildings(toRaw(game.state), {
    query: query.value,
    category: buildingCategory.value,
    adultContent: settings.adultContent,
    limit: 80,
  })
})

function focusOnMap(entry: NpcLocatorEntry) {
  if (entry.status !== 'here') return
  game.panCameraToNpc(entry.id)
  emit('located')
}

function walkToNpc(entry: NpcLocatorEntry) {
  if (entry.status !== 'here') return
  game.walkSmoothToNpc(entry.id)
  emit('located')
}

function showOnWorldMap(entry: NpcLocatorEntry) {
  if (!entry.locationId) return
  emit('focusWorldNode', entry.locationId)
}

function focusBuilding(entry: BuildingLocatorEntry) {
  if (!entry.inCurrentArea) return
  game.panCameraToSpot(entry.coords.x, entry.coords.y, entry.name)
  emit('located')
}

function walkToBuilding(entry: BuildingLocatorEntry) {
  if (entry.blockedReason) {
    game.blockedOnMap(entry.blockedReason)
    return
  }
  if (!entry.route.length) return
  if (entry.inCurrentArea && entry.dist === 0) {
    game.panCameraToSpot(entry.coords.x, entry.coords.y, entry.name)
    game.flash(`🧭 你已經就在「${entry.name}」旁，可直接互動或打開場所面板`, 2600)
    emit('located')
    return
  }
  game.walkSmoothToBuilding(entry.name, entry.route)
  emit('located')
}

function onInputKeydown(e: KeyboardEvent) {
  e.stopPropagation()
  if (e.key === 'Escape') {
    if (query.value) query.value = ''
    else closePanel()
  }
}
</script>

<template>
  <div class="npc-locator" :class="{ expanded: open, embedded }">
    <button
      v-if="!embedded"
      type="button"
      class="locator-toggle"
      :class="{ on: open }"
      :title="open ? '收起 NPC 與功能建築查找器' : '展開左側查找器（搜尋 NPC 位置／城市功能建築一鍵自動尋路）'"
      @click="toggleOpen"
    >
      <GameIcon name="search" :size="13" />
      <span>查找 NPC / 建築</span>
      <span class="toggle-caret" aria-hidden="true">{{ open ? '▴' : '▾' }}</span>
    </button>

    <section v-if="open || embedded" class="locator-panel" aria-label="NPC 與功能建築查找器">
      <div class="loc-mode-tabs" role="tablist" aria-label="查找分類">
        <button
          type="button"
          role="tab"
          class="mode-tab"
          :class="{ on: mode === 'npc' }"
          :aria-selected="mode === 'npc'"
          @click="switchMode('npc')"
        >
          <span>👤 查找 NPC</span>
        </button>
        <button
          type="button"
          role="tab"
          class="mode-tab"
          :class="{ on: mode === 'building' }"
          :aria-selected="mode === 'building'"
          @click="switchMode('building')"
        >
          <span>🏛️ 功能建築</span>
        </button>
      </div>

      <header class="loc-head">
        <div class="loc-search-wrap">
          <GameIcon name="search" :size="12" class="search-ico" />
          <input
            ref="inputEl"
            v-model="query"
            type="text"
            class="loc-input"
            :placeholder="mode === 'npc' ? '搜名字 / 城市 / 職業 / ID…' : '搜建築名 / 用途（如旅店、鐵匠、出城）…'"
            autocomplete="off"
            @keydown="onInputKeydown"
          />
          <button
            v-if="query"
            type="button"
            class="loc-clear"
            title="清空搜尋"
            aria-label="清空搜尋"
            @click="query = ''"
          >✕</button>
        </div>
        <button
          type="button"
          class="loc-icon-btn"
          title="重新整理位置"
          aria-label="重新整理位置"
          @click="refreshSeq++"
        >↻</button>
      </header>

      <!-- NPC 模式 -->
      <template v-if="mode === 'npc'">
        <nav class="loc-scopes" role="tablist" aria-label="篩選範圍">
          <button
            v-for="sc in SCOPES"
            :key="sc.id"
            type="button"
            role="tab"
            class="scope-pill"
            :class="{ on: scope === sc.id }"
            :aria-selected="scope === sc.id"
            @click="scope = sc.id"
          >{{ sc.label }}</button>
        </nav>

        <div class="loc-meta">
          <span>找到 <b>{{ npcResult.total }}</b> 位</span>
          <span v-if="npcResult.total > npcResult.items.length" class="loc-meta-hint">顯示前 {{ npcResult.items.length }} 位</span>
        </div>

        <div class="loc-list">
          <div v-if="!npcResult.items.length" class="loc-empty">
            找不到符合「{{ query || '目前篩選' }}」的角色
          </div>
          <article
            v-for="item in npcResult.items"
            :key="item.id"
            class="loc-item"
            :class="[`st-${item.status}`, { clickable: item.status === 'here' }]"
            @click="item.status === 'here' ? focusOnMap(item) : undefined"
          >
            <div class="item-top">
              <span class="item-dot" :class="`dot-${item.status}`" aria-hidden="true" />
              <strong class="item-name" :title="`${item.name}（${item.id}）`">
                <span v-if="item.named" class="named-star" title="具名角色">★</span>{{ item.name }}
              </strong>
              <span
                v-if="game.state && (commissionBadgeForNpc(game.state, item.id) === 'offer' || commissionBadgeForNpc(game.state, item.id) === 'ready')"
                class="loc-comm-pill"
                :class="commissionBadgeForNpc(game.state, item.id)"
                :title="commissionBadgeForNpc(game.state, item.id) === 'ready' ? '臨時委託可交付' : '有臨時委託'"
              >{{ commissionBadgeForNpc(game.state, item.id) === 'ready' ? '?' : '!' }}</span>
              <span class="item-title">{{ item.title }}</span>
              <span class="item-badge" :class="`badge-${item.status}`">{{ item.statusLabel }}</span>
            </div>

            <div class="item-where" :title="item.whereText">
              <span class="where-pin" aria-hidden="true">📍</span>
              <span class="where-text">{{ item.whereText }}</span>
            </div>

            <div v-if="item.activity || item.squadName" class="item-sub">
              <span v-if="item.squadName" class="squad-tag">{{ item.squadName }}</span>
              <span v-if="item.activity" class="act-text">{{ item.activity }}</span>
            </div>

            <div v-if="item.status === 'here' || (item.locationId && item.status !== 'party')" class="item-acts">
              <template v-if="item.status === 'here'">
                <button
                  type="button"
                  class="act-btn primary"
                  title="直接把地圖視角移到這位 NPC 所在的位置"
                  @click.stop="focusOnMap(item)"
                >聚焦視角</button>
                <button
                  v-if="item.coords"
                  type="button"
                  class="act-btn"
                  title="讓主角正常步行平滑走到他身邊"
                  @click.stop="walkToNpc(item)"
                >走過去</button>
              </template>
              <button
                v-else-if="item.locationId && item.locationId !== game.state?.location"
                type="button"
                class="act-btn"
                :title="`在 3D 世界地圖中定位到 ${item.locationName}`"
                @click.stop="showOnWorldMap(item)"
              >🗺️ 世界圖定位</button>
            </div>
          </article>
        </div>
      </template>

      <!-- 功能建築模式 -->
      <template v-else>
        <nav class="loc-scopes" role="tablist" aria-label="建築分類">
          <button
            v-for="cat in BUILDING_CATEGORIES"
            :key="cat.id"
            type="button"
            role="tab"
            class="scope-pill"
            :class="{ on: buildingCategory === cat.id }"
            :aria-selected="buildingCategory === cat.id"
            @click="buildingCategory = cat.id"
          >{{ cat.label }}</button>
        </nav>

        <div class="loc-meta">
          <span>找到 <b>{{ buildingResult.total }}</b> 處建築</span>
          <button
            v-if="game.activeAutoRoute"
            type="button"
            class="meta-cancel-btn"
            title="取消目前的自動尋路"
            @click="game.cancelAutoRoute()"
          >🧭 取消尋路</button>
          <span v-else-if="buildingResult.total > buildingResult.items.length" class="loc-meta-hint">顯示前 {{ buildingResult.items.length }} 處</span>
        </div>

        <div class="loc-list">
          <div v-if="!buildingResult.items.length" class="loc-empty">
            {{ query ? `找不到符合「${query}」的功能建築` : '此區域暫無可導航的功能建築' }}
          </div>
          <article
            v-for="item in buildingResult.items"
            :key="item.id"
            class="loc-item bldg-item"
            :class="{
              'st-here': item.inCurrentArea && !item.blockedReason,
              'st-blocked': !!item.blockedReason,
              clickable: item.inCurrentArea,
            }"
            @click="item.inCurrentArea ? focusBuilding(item) : undefined"
          >
            <div class="item-top">
              <span class="bldg-ico" aria-hidden="true">{{ item.icon }}</span>
              <strong class="item-name" :title="`${item.name}（${item.areaName}）`">{{ item.name }}</strong>
              <span
                class="item-badge"
                :class="item.blockedReason ? 'badge-dead' : item.inCurrentArea ? 'badge-here' : 'badge-same_town'"
              >{{ item.blockedReason ? '受限' : item.inCurrentArea ? '本區' : '跨區' }}</span>
            </div>

            <div class="item-sub">
              <span class="bldg-sub">{{ item.subtitle }}</span>
            </div>

            <div class="item-where" :title="item.blockedReason || item.whereText">
              <span class="where-pin" aria-hidden="true">{{ item.blockedReason ? '🔒' : '📍' }}</span>
              <span class="where-text">{{ item.blockedReason ? item.blockedReason : item.whereText }}</span>
            </div>

            <div class="item-acts">
              <button
                v-if="item.inCurrentArea"
                type="button"
                class="act-btn"
                title="直接把大地圖視角移到這處建築位置"
                @click.stop="focusBuilding(item)"
              >聚焦視角</button>
              <button
                type="button"
                class="act-btn"
                :class="item.blockedReason ? 'disabled' : 'primary'"
                :disabled="!!item.blockedReason"
                :title="item.blockedReason || (item.inCurrentArea ? '讓主角平滑步行自動走到建築門口' : '自動跨門／跨街區平滑步行前往該建築')"
                @click.stop="walkToBuilding(item)"
              >{{ item.inCurrentArea ? '🧭 自動尋路' : '🧭 跨區尋路' }}</button>
            </div>
          </article>
        </div>
      </template>
    </section>
  </div>
</template>

<style scoped>
.npc-locator {
  margin-top: 8px;
  width: 268px;
  pointer-events: auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.locator-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  align-self: flex-start;
  padding: 5px 11px;
  min-height: 0;
  border-radius: 999px;
  border: 1px solid rgba(164, 126, 62, 0.72);
  background: rgba(14, 10, 8, 0.84);
  backdrop-filter: blur(6px);
  color: #f4dfb0;
  font-size: 0.75rem;
  font-weight: 700;
  cursor: pointer;
  box-shadow: 0 5px 16px rgba(0, 0, 0, 0.62);
  transition: border-color 0.14s, background 0.14s, color 0.14s;
}
.locator-toggle:hover,
.locator-toggle.on {
  border-color: #e4ba62;
  background: linear-gradient(180deg, rgba(46, 33, 20, 0.94), rgba(22, 16, 11, 0.94));
  color: #fff3d2;
}
.toggle-caret {
  font-size: 0.7rem;
  color: #cfa658;
  margin-left: 2px;
}

.locator-panel {
  display: flex;
  flex-direction: column;
  width: 278px;
  max-height: max(240px, min(440px, calc(100vh - 440px)));
  border-radius: 10px;
  border: 1.5px solid rgba(182, 138, 68, 0.8);
  background: linear-gradient(180deg, rgba(24, 18, 13, 0.95), rgba(14, 10, 8, 0.96));
  backdrop-filter: blur(8px);
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.82), inset 0 1px 0 rgba(255, 232, 180, 0.16);
  overflow: hidden;
  color: #ecdcba;
}

.loc-mode-tabs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  border-bottom: 1px solid rgba(176, 134, 68, 0.34);
  background: rgba(12, 9, 6, 0.7);
}
.mode-tab {
  padding: 6px 8px;
  min-height: 0;
  border: none;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: #a99574;
  font-size: 0.74rem;
  font-weight: 700;
  cursor: pointer;
  transition: color 0.14s, background 0.14s, border-color 0.14s;
}
.mode-tab:hover {
  color: #f3dfb6;
  background: rgba(176, 134, 68, 0.12);
}
.mode-tab.on {
  color: #ffe7a8;
  border-bottom-color: #e6bd64;
  background: linear-gradient(180deg, rgba(176, 134, 68, 0.22), rgba(176, 134, 68, 0.08));
}

.loc-head {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 7px 8px 5px;
  border-bottom: 1px solid rgba(176, 134, 68, 0.28);
}

.loc-search-wrap {
  position: relative;
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
}
.search-ico {
  position: absolute;
  left: 7px;
  color: #b79658;
  pointer-events: none;
}
.loc-input {
  width: 100%;
  min-height: 0;
  padding: 4px 22px 4px 23px;
  border-radius: 6px;
  border: 1px solid rgba(164, 126, 62, 0.55);
  background: rgba(8, 6, 5, 0.72);
  color: #f7ead0;
  font-size: 0.74rem;
  outline: none;
}
.loc-input::placeholder {
  color: #8f7f67;
}
.loc-input:focus {
  border-color: #e4b960;
  box-shadow: 0 0 0 1px rgba(228, 185, 96, 0.3);
}
.loc-clear {
  position: absolute;
  right: 4px;
  width: 16px;
  height: 16px;
  padding: 0;
  min-height: 0;
  border: none;
  border-radius: 50%;
  background: rgba(180, 145, 90, 0.22);
  color: #e7d2a7;
  font-size: 0.62rem;
  line-height: 1;
  cursor: pointer;
}
.loc-clear:hover {
  background: rgba(214, 92, 68, 0.5);
  color: #fff;
}

.loc-icon-btn {
  width: 24px;
  height: 24px;
  padding: 0;
  min-height: 0;
  border-radius: 6px;
  border: 1px solid rgba(164, 126, 62, 0.55);
  background: rgba(34, 25, 17, 0.85);
  color: #e6c57f;
  font-size: 0.8rem;
  cursor: pointer;
}
.loc-icon-btn:hover {
  border-color: #e6bd68;
  color: #fff5d6;
}

.loc-scopes {
  display: flex;
  gap: 3px;
  padding: 5px 8px 4px;
}
.scope-pill {
  flex: 1;
  padding: 2px 4px;
  min-height: 0;
  border-radius: 5px;
  border: 1px solid rgba(140, 108, 56, 0.4);
  background: rgba(20, 15, 11, 0.75);
  color: #b7a483;
  font-size: 0.68rem;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
}
.scope-pill:hover {
  color: #f3dfb6;
  border-color: rgba(208, 164, 86, 0.7);
}
.scope-pill.on {
  background: linear-gradient(180deg, #e7c67e, #be9042);
  border-color: #f2d48f;
  color: #261608;
}

.loc-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 1px 9px 4px;
  font-size: 0.67rem;
  color: #a99778;
}
.loc-meta b {
  color: #f0cf88;
}
.loc-meta-hint {
  color: #8f7f64;
}
.meta-cancel-btn {
  padding: 1px 6px;
  min-height: 0;
  border-radius: 4px;
  border: 1px solid rgba(226, 174, 82, 0.65);
  background: rgba(186, 128, 36, 0.24);
  color: #ffe39e;
  font-size: 0.63rem;
  font-weight: 700;
  cursor: pointer;
}
.meta-cancel-btn:hover {
  background: rgba(214, 92, 68, 0.45);
  border-color: rgba(236, 132, 108, 0.8);
  color: #fff;
}

.loc-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 2px 7px 8px;
  display: flex;
  flex-direction: column;
  gap: 5px;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  scrollbar-color: #8c6a34 rgba(0, 0, 0, 0.25);
}

.loc-empty {
  padding: 18px 8px;
  text-align: center;
  color: #9e8d72;
  font-size: 0.74rem;
}

.loc-item {
  padding: 6px 7px;
  border-radius: 7px;
  border: 1px solid rgba(148, 114, 58, 0.34);
  background: rgba(30, 23, 17, 0.78);
  display: flex;
  flex-direction: column;
  gap: 3px;
  transition: border-color 0.14s, background 0.14s;
}
.loc-item.clickable {
  cursor: pointer;
}
.loc-item:hover {
  border-color: rgba(224, 180, 92, 0.72);
  background: rgba(42, 31, 21, 0.9);
}
.loc-item.st-here {
  border-color: rgba(114, 204, 132, 0.45);
}
.loc-item.st-dead,
.loc-item.st-blocked {
  opacity: 0.7;
}

.item-top {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}
.bldg-ico {
  flex: none;
  font-size: 0.82rem;
  line-height: 1;
}
.item-dot {
  flex: none;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #8c8274;
}
.dot-here { background: #5ee28a; box-shadow: 0 0 6px #5ee28a; }
.dot-party { background: #ffd464; box-shadow: 0 0 6px #ffd464; }
.dot-same_town { background: #ebb252; }
.dot-journey { background: #6fd3f5; }
.dot-other_town { background: #8da5c4; }
.dot-sleeping { background: #8e86d8; }
.dot-captive { background: #e87a64; }
.dot-dead { background: #9c4a4a; }

.item-name {
  font-size: 0.76rem;
  font-weight: 800;
  color: #f8ebd0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.bldg-item .item-name {
  flex: 1;
  min-width: 0;
}
.named-star {
  color: #f4c653;
  margin-right: 2px;
  font-size: 0.7rem;
}
.item-title {
  font-size: 0.66rem;
  color: #b4a182;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  flex: 1;
  min-width: 0;
}
.item-badge {
  flex: none;
  padding: 0 5px;
  border-radius: 4px;
  font-size: 0.62rem;
  font-weight: 700;
  line-height: 1.45;
  background: rgba(120, 102, 76, 0.32);
  color: #d7c5a3;
}
.badge-here { background: rgba(48, 146, 78, 0.34); color: #9cf0b4; }
.badge-party { background: rgba(196, 144, 42, 0.34); color: #ffe294; }
.badge-same_town { background: rgba(178, 122, 42, 0.3); color: #f5cd82; }
.badge-journey { background: rgba(54, 134, 170, 0.32); color: #9de2ff; }
.badge-sleeping { background: rgba(88, 80, 152, 0.36); color: #c7c0ff; }
.badge-dead { background: rgba(130, 44, 44, 0.35); color: #e89c9c; }
.loc-comm-pill {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 8px 8px 8px 2px;
  background: #ffffff;
  border: 1.5px solid #2b2118;
  color: #1a120a;
  font-size: 10px;
  font-weight: 900;
  line-height: 1;
}
.loc-comm-pill.ready {
  background: #f5c84b;
  border-color: #5b3608;
  color: #3a1f00;
}

.item-where {
  display: flex;
  align-items: flex-start;
  gap: 3px;
  font-size: 0.7rem;
  line-height: 1.32;
  color: #dfcca8;
}
.where-pin {
  flex: none;
  font-size: 0.66rem;
  margin-top: 1px;
}
.where-text {
  word-break: break-word;
}

.item-sub {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
  font-size: 0.65rem;
  color: #a99878;
}
.bldg-sub {
  color: #bfa982;
}
.squad-tag {
  padding: 0 4px;
  border-radius: 3px;
  background: rgba(164, 120, 46, 0.25);
  border: 1px solid rgba(196, 150, 74, 0.35);
  color: #e6c782;
}
.act-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.item-acts {
  display: flex;
  gap: 5px;
  margin-top: 2px;
}
.act-btn {
  padding: 2px 7px;
  min-height: 0;
  border-radius: 4px;
  border: 1px solid rgba(164, 126, 62, 0.55);
  background: rgba(20, 15, 11, 0.85);
  color: #e8d2a6;
  font-size: 0.66rem;
  font-weight: 700;
  cursor: pointer;
}
.act-btn:hover:not(:disabled) {
  border-color: #eab95c;
  color: #fff6dc;
  background: rgba(180, 134, 54, 0.25);
}
.act-btn.primary {
  background: rgba(68, 150, 90, 0.3);
  border-color: rgba(114, 214, 140, 0.65);
  color: #bff5ce;
}
.act-btn.primary:hover:not(:disabled) {
  background: rgba(82, 178, 108, 0.45);
  color: #fff;
}
.act-btn.disabled,
.act-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

/* 手機端 BottomSheet 嵌入模式：滿寬、觸控大按鈕、與外層面板自然融合 */
.npc-locator.embedded {
  margin-top: 0;
  width: 100%;
}
.npc-locator.embedded .locator-panel {
  width: 100%;
  max-height: none;
  border-color: rgba(182, 138, 68, 0.45);
  box-shadow: none;
}
.npc-locator.embedded .mode-tab {
  padding: 10px 8px;
  font-size: 0.85rem;
}
.npc-locator.embedded .loc-head {
  padding: 9px 10px 7px;
  gap: 8px;
}
.npc-locator.embedded .loc-input {
  padding: 8px 28px 8px 28px;
  font-size: 16px;
}
.npc-locator.embedded .loc-icon-btn {
  width: 36px;
  height: 36px;
  font-size: 1rem;
}
.npc-locator.embedded .scope-pill {
  padding: 6px 6px;
  font-size: 0.78rem;
}
.npc-locator.embedded .loc-list {
  max-height: 48dvh;
  padding: 4px 8px 10px;
  gap: 8px;
}
.npc-locator.embedded .loc-item {
  padding: 9px 10px;
  gap: 5px;
}
.npc-locator.embedded .item-name {
  font-size: 0.88rem;
}
.npc-locator.embedded .item-where {
  font-size: 0.8rem;
}
.npc-locator.embedded .item-acts {
  gap: 8px;
  margin-top: 4px;
}
.npc-locator.embedded .act-btn {
  flex: 1;
  padding: 7px 10px;
  font-size: 0.8rem;
  min-height: 36px;
}
</style>

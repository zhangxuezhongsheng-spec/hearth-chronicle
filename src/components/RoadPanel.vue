<script setup lang="ts">
import { computed, ref } from 'vue'
import { locationById } from '@/engine/data'
import { formatMoney } from '@/engine/money'
import { roadProgress, roadTemplate } from '@/engine/road'
import { MODE_NAME } from '@/engine/travel'
import { useGame } from '@/stores/game'
import { eventDialogOpen } from './events/eventQueue'
import GameIcon from './ui/GameIcon.vue'
import Hint from './ui/Hint.vue'
import { isMobile } from './mobile/mobile'

const props = withDefaults(
  defineProps<{
    /** 在旅途臨時局部地圖（如神秘洞窟、遺跡廢墟、驛站、林畔空地等）中啟用單行精簡模式，避免長文案把下方地圖擠成一條縫 */
    compact?: boolean
  }>(),
  {
    compact: false,
  },
)

// 旅途：單行道一格一天往前走；事件出發時就擲好放在格子上（事件、戰鬥）
const game = useGame()
const s = computed(() => game.state!)
const progress = computed(() => {
  void s.value.time.hour
  return roadProgress(s.value)
})
const cell = computed(() => game.cell)
const area = computed(() => game.area)
const atEnd = computed(() => position.value >= area.value.width - 1)
const position = computed(() => s.value.position?.x ?? 0)
const pending = computed(() => (s.value.roadEvent ? roadTemplate(s.value.roadEvent.template) : undefined))
const busy = computed(() => !!s.value.roadEvent || !!s.value.combat || !!s.value.pendingMasterEvent || !!s.value.standoff || !!s.value.pendingAction || game.judging)
const legs = computed(() => [...new Set((s.value.road?.modes ?? []).map((m) => MODE_NAME[m as keyof typeof MODE_NAME]))].join('、'))
const detailsOpen = ref(false)
const ROAD_HINT = '旅途是單行道，一格一天。地圖上的圖示：問號是事件、劍是戰鬥、星星是特殊事件、鎖是主人的事件、房子是途經的地點、靶心是目的地。'
</script>

<template>
  <section v-if="progress" class="panel road-panel" :class="{ compact: props.compact }">
    <!-- 精簡模式：在旅途隨機遭遇／任務局部地圖中以單行橫條展示，不搶奪下方地圖視口高度 -->
    <template v-if="props.compact">
      <div class="compact-bar">
        <div class="compact-info">
          <GameIcon name="compass" :size="15" />
          <span class="compact-title">前往{{ locationById(progress.to).name }}</span>
          <span class="compact-meta">第 {{ progress.day }}/{{ progress.days }} 天・正探索「<b>{{ area.name }}</b>」</span>
        </div>
        <div class="compact-acts">
          <button v-if="pending" type="button" class="small primary" @click="eventDialogOpen = true">
            <GameIcon name="bell" :size="13" /> 決定怎麼應付
          </button>
          <button v-else-if="area.kind !== 'road'" type="button" class="small primary" :disabled="busy" @click="game.leaveSide()">
            <GameIcon name="compass" :size="13" /> 返回大世界繼續旅途
          </button>
          <button
            type="button"
            class="small ghost compact-toggle"
            :aria-expanded="detailsOpen"
            @click="detailsOpen = !detailsOpen"
          >
            {{ detailsOpen ? '收起 ▴' : '旅途見聞 ▾' }}
          </button>
        </div>
      </div>
      <div v-if="detailsOpen" class="compact-details">
        <p class="small muted">
          {{ legs }}
          <template v-if="progress.fare">・船資 {{ formatMoney(progress.fare) }}已付清</template>
          <template v-if="progress.money < 0">・食宿累計 {{ formatMoney(-progress.money) }}（抵達結算）</template>
        </p>
        <ul v-if="progress.recent.length > 1" class="plain small muted recent">
          <li v-for="(t, i) in progress.recent.slice(1)" :key="i">・{{ t }}</li>
        </ul>
      </div>
    </template>

    <template v-else>
      <!-- 手機版：地圖面板的標題已經寫了「前往○○的旅途」 -->
      <h3 v-if="!isMobile" class="title"><GameIcon name="compass" :size="16" />前往{{ locationById(progress.to).name }}的旅途<Hint :text="ROAD_HINT" /></h3>
      <p class="small">
        <Hint v-if="isMobile" :text="ROAD_HINT" />
        第 {{ progress.day }} 天（全程約 {{ progress.days }} 天）・{{ legs }}
        <template v-if="cell.town">・{{ cell.kind === 'waypoint' ? '途經' : '從' }}{{ locationById(cell.town).name }}{{ cell.kind === 'waypoint' ? '' : '出發' }}</template>
      </p>
      <p class="small muted">
        <template v-if="progress.fare">船資 {{ formatMoney(progress.fare) }}出發時已付清。</template>
        <template v-if="progress.money < 0">到目前為止的食宿 {{ formatMoney(-progress.money) }}，抵達時一起結算。</template>
        <template v-else-if="!progress.fare">到目前為止沒有花費。</template>
      </p>
      <ul v-if="progress.recent.length > 1" class="plain small muted recent">
        <li v-for="(t, i) in progress.recent.slice(1)" :key="i">・{{ t }}</li>
      </ul>

      <div v-if="pending" class="event">
        <b>{{ pending.title }}</b>
        <button class="small primary" @click="eventDialogOpen = true"><GameIcon name="bell" :size="14" /> 決定怎麼應付</button>
      </div>

      <div v-else-if="area.kind !== 'road'" class="side-return-bar">
        <span class="small">目前位於隨機遭遇局部地圖「<b>{{ area.name }}</b>」——探索或事件完成後即可返回大世界繼續行進。</span>
        <button type="button" class="small primary" :disabled="busy" @click="game.leaveSide()">
          <GameIcon name="compass" :size="14" /> 返回大世界繼續旅途
        </button>
      </div>
      <!-- 手機版：往前走的按鈕在畫面下方的情境按鈕（MobileGame） -->
      <div v-else-if="!isMobile" class="row">
        <button class="primary" :disabled="busy || atEnd" @click="game.move(1, 0)">往前走一天 <GameIcon name="arrowRight" :size="14" /></button>
        <button :disabled="busy || atEnd" title="遇到事件、戰鬥或抵達時停下" @click="game.walkRoad()">一路走下去 <GameIcon name="play" :size="14" /></button>
      </div>
    </template>
  </section>
</template>

<style scoped>
.road-panel { display: grid; gap: 6px; }
.road-panel.compact { gap: 4px; padding: 6px 10px; }
.road-panel h3, .road-panel p { margin: 0; }
.title { display: flex; align-items: center; gap: 6px; }
.title :deep(.game-icon) { color: var(--accent); }
.row button { display: inline-flex; align-items: center; gap: 4px; }
.event { border: 1px dashed var(--accent); border-radius: var(--radius); padding: 6px 8px; display: grid; gap: 4px; }
.event p { margin: 0; line-height: 1.6; }
.row { display: flex; flex-wrap: wrap; gap: 6px; }
.side-return-bar { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; padding-top: 2px; }
.side-return-bar button { display: inline-flex; align-items: center; gap: 5px; }
.recent { margin: 0; }
.compact-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 10px;
}
.compact-info {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  min-width: 0;
  font-size: 0.82rem;
  line-height: 1.3;
}
.compact-info :deep(.game-icon) { color: var(--accent); flex-shrink: 0; }
.compact-title { font-weight: 700; color: var(--accent); }
.compact-meta { color: var(--muted); }
.compact-meta b { color: var(--fg); }
.compact-acts {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}
.compact-acts button {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 26px;
  padding: 2px 9px;
  font-size: 0.78rem;
  white-space: nowrap;
}
.compact-details {
  padding-top: 4px;
  border-top: 1px dashed rgba(212, 174, 102, 0.32);
  max-height: 96px;
  overflow-y: auto;
  display: grid;
  gap: 3px;
}
</style>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useGame } from '@/stores/game'
import GameIcon from '../ui/GameIcon.vue'
import AppDialog from '../AppDialog.vue'
import Hint from '../ui/Hint.vue'
import DefeatEventPanel from '../DefeatEventPanel.vue'
import MasterEventPanel from '../MasterEventPanel.vue'
import StandoffPanel from '../StandoffPanel.vue'
import CaptivesPanel from '../CaptivesPanel.vue'
import LevelUpPanel from './LevelUpPanel.vue'
import MarkingPanel from './MarkingPanel.vue'
import PerkOfferPanel from './PerkOfferPanel.vue'
import RoadEventPanel from './RoadEventPanel.vue'
import SuggestionPanel from './SuggestionPanel.vue'
import JoinPanel from './JoinPanel.vue'
import ClassRebalancePanel from './ClassRebalancePanel.vue'
import BirthPanel from './BirthPanel.vue'
import BroodBirthPanel from './BroodBirthPanel.vue'
import QuestChainOfferPanel from './QuestChainOfferPanel.vue'
import StoryNodeCard from '../StoryNodeCard.vue'
import { blockingNode } from '@/engine/story'
import { eventDialogOpen, snoozed, type GameEvent } from './eventQueue'

// 事件視窗：需要回應的事件（見 eventQueue.ts）一件一件處理。有新的事件時自動打開；
// 擋住行動的事件排在前面，不能「稍後」；關掉視窗後畫面上方顯示待處理的件數，移動或休息被擋住時再打開
const emit = defineEmits<{ 'open-party': [member?: string]; 'open-relations': [] }>()
const game = useGame()
const events = computed(() => game.activeEventsList)
const current = computed(() => events.value[0])
const next = computed(() => events.value.slice(1))
const storyNode = computed(() => (current.value?.kind === 'story' && game.state ? blockingNode(game.state) : undefined))

// 出現新的事件就打開；升級選了一部分（剩下的能力或屬性點變少）不算新的事件，免得蓋住正在用的隊伍視窗
const seen = ref(new Set<string>())
const levelUpLeft = new Map<string, number>()
function isFresh(e: GameEvent): boolean {
  if (e.kind !== 'levelup') return !seen.value.has(e.id)
  const [, member, level, choices, points, awaken] = e.id.split(':')
  const key = `${member}:${level}`
  const left = Number(choices) + Number(points) + Number(awaken ?? 0)
  const before = levelUpLeft.get(key)
  levelUpLeft.set(key, left)
  return before === undefined || left > before
}
watch(events, (list) => {
  // 稍候之後離開、再回到特殊任務的任務點：當成新的事件，再打開一次
  const ids = new Set(list.map((e) => e.id))
  for (const id of seen.value) if (id.startsWith('story:') && !ids.has(id)) seen.value.delete(id)
  const fresh = list.filter(isFresh)
  if (fresh.length) {
    seen.value = new Set([...seen.value, ...fresh.map((e) => e.id)])
    eventDialogOpen.value = true
  }
  if (!list.length) eventDialogOpen.value = false
}, { immediate: true })

// 被擋住（撞到「先回應主人的要求」之類）時再打開
watch(() => game.bump, () => {
  if (events.value.some((e) => e.blocking)) eventDialogOpen.value = true
})

function later() {
  const e = current.value
  if (!e || e.blocking) return
  snoozed.value = new Set([...snoozed.value, e.id])
}
function openParty(member?: string) {
  eventDialogOpen.value = false
  emit('open-party', member)
}
function openSubclass(memberId: string) {
  eventDialogOpen.value = false
  game.openSubclassDialog(memberId)
}
</script>

<template>
  <AppDialog :open="eventDialogOpen && !!current" :title="events.length > 1 ? `需要你處理的事（還有 ${events.length - 1} 件）` : '需要你處理的事'" icon="bell" width="720px" @close="eventDialogOpen = false">
    <div v-if="current" class="event-center">
      <DefeatEventPanel v-if="current.kind === 'defeat'" />
      <StandoffPanel v-else-if="current.kind === 'standoff'" />
      <CaptivesPanel v-else-if="current.kind === 'captives'" />
      <MarkingPanel v-else-if="current.kind === 'mark'" />
      <MasterEventPanel v-else-if="current.kind === 'master'" />
      <RoadEventPanel v-else-if="current.kind === 'road'" />
      <RoadEventPanel v-else-if="current.kind === 'town'" town />
      <RoadEventPanel v-else-if="current.kind === 'dungeon'" dungeon />
      <RoadEventPanel v-else-if="current.kind === 'lead'" lead />
      <section v-else-if="current.kind === 'lure'" class="panel lure">
        <h3 class="title"><GameIcon name="warning" :size="16" />察覺到的陷阱</h3>
        <p class="small">你們及時發現了機關。要主動踩上去，看看會發生什麼事嗎？</p>
        <div class="row">
          <button class="small" @click="game.acceptTrapLure()">主動觸發</button>
          <button class="small" @click="game.declineTrapLure()">繞過去</button>
        </div>
      </section>
      <RoadEventPanel v-else-if="current.kind === 'parasite'" parasite />
      <RoadEventPanel v-else-if="current.kind === 'pregnancy'" pregnancy />
      <BirthPanel v-else-if="current.kind === 'birth'" />
      <BroodBirthPanel v-else-if="current.kind === 'brood'" />
      <section v-else-if="current.kind === 'family'" class="panel lure">
        <h3 class="title">🍼 家人的消息</h3>
        <p v-for="(t, i) in game.state?.familyNotices ?? []" :key="i" class="small">{{ t }}</p>
        <div class="row"><button class="small" @click="game.acknowledgeFamilyNotices()">知道了</button></div>
      </section>
      <StoryNodeCard v-else-if="current.kind === 'story' && storyNode" :n="storyNode" prompt />
      <QuestChainOfferPanel v-else-if="current.kind === 'chain_offer'" />
      <JoinPanel v-else-if="current.kind === 'join'" :id="current.ref!" />
      <SuggestionPanel v-else-if="current.kind === 'suggestion'" :id="current.ref!" />
      <LevelUpPanel v-else-if="current.kind === 'levelup'" :id="current.ref!" @open-party="openParty" @open-subclass="openSubclass" />
      <PerkOfferPanel v-else-if="current.kind === 'perk'" :refid="current.ref!" />
      <ClassRebalancePanel v-else-if="current.kind === 'classes'" />

      <div class="row foot">
        <span v-if="current.blocking" class="small muted">這件事要先處理，才能繼續移動或休息。<Hint text="可以先關掉視窗看看周圍，右上角的「待處理」可以再打開。" /></span>
        <template v-else>
          <button class="small" @click="later">稍後再說</button>
          <button v-if="current.kind === 'suggestion'" class="small" @click="eventDialogOpen = false; emit('open-relations')">開啟人際關係</button>
        </template>
      </div>
      <p v-if="next.length" class="small muted">接下來：{{ next.map((e) => `${e.icon} ${e.title}`).join('・') }}</p>
    </div>
  </AppDialog>

  <!-- 測試專用 AI 任務鏈思維鏈檢視框（正常遊玩 debugCot 為 false，絕不會顯示） -->
  <AppDialog
    :open="!!game.lastGeneratedChainCot"
    title="🧪 任務鏈生成思維鏈（僅測試模式顯示）"
    icon="sparkles"
    width="760px"
    @close="game.clearGeneratedChainCot()"
  >
    <div v-if="game.lastGeneratedChainCot" class="cot-box">
      <div class="cot-head">
        <b>{{ game.lastGeneratedChainCot.title }}</b>
        <span class="cot-tag">{{ game.lastGeneratedChainCot.generatedBy === 'ai' ? '外部 AI API 生成' : '本地測試範本生成' }}</span>
        <span class="muted small">{{ game.lastGeneratedChainCot.nodeCount }} 環・主題：{{ game.lastGeneratedChainCot.themeName }}・容錯上限 {{ game.lastGeneratedChainCot.maxFailures }} 次失敗</span>
      </div>
      <div class="cot-label">AI 構思思維鏈（Chain of Thought）</div>
      <pre class="cot-text">{{ game.lastGeneratedChainCot.cot }}</pre>
      <div class="cot-label">生成的節點結構</div>
      <ol class="cot-nodes small">
        <li v-for="n in game.lastGeneratedChainCot.nodes" :key="n.id">
          <b>{{ n.title }}</b>（{{ n.kind }}・{{ n.where }}）
          <span v-if="n.optionsSummary" class="muted"> — {{ n.optionsSummary }}</span>
        </li>
      </ol>
      <div class="cot-label">預設三檔報酬（依檢定成功／失敗次數結算，不走隨機池）</div>
      <div class="cot-rewards small">
        <div>🥇 <b>金檔（0 次檢定失敗）</b>：{{ game.lastGeneratedChainCot.tiers.gold }}</div>
        <div>🥈 <b>銀檔（1 次檢定失敗）</b>：{{ game.lastGeneratedChainCot.tiers.silver }}</div>
        <div>🥉 <b>銅檔（2 次檢定失敗）</b>：{{ game.lastGeneratedChainCot.tiers.bronze }}</div>
        <div class="warn">💀 <b>累計滿 {{ game.lastGeneratedChainCot.maxFailures }} 次檢定失敗</b>：任務鏈直接失敗，無完成獎金並扣聲望／體力。</div>
      </div>
      <div class="row foot">
        <button class="small primary" @click="game.clearGeneratedChainCot()">開始體驗這條任務鏈</button>
      </div>
    </div>
  </AppDialog>
</template>

<style scoped>
.event-center { display: grid; gap: 10px; grid-template-columns: minmax(0, 1fr); }
.lure { display: grid; gap: 6px; border-color: var(--accent); }
.lure h3, .lure p { margin: 0; }
.lure .title { display: flex; align-items: center; gap: 6px; }
.lure .row { display: flex; flex-wrap: wrap; gap: 6px; }
.event-center p { margin: 0; }
.foot { gap: 8px; align-items: center; flex-wrap: wrap; }
.cot-box { display: grid; gap: 10px; }
.cot-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.cot-tag {
  font-size: 0.72rem; padding: 1px 7px; border-radius: 999px; font-weight: 700;
  background: rgba(212, 165, 52, 0.22); border: 1px solid rgba(212, 165, 52, 0.55); color: #8c5c06;
}
.cot-label { font-size: 0.78rem; font-weight: 700; color: var(--accent); }
.cot-text {
  margin: 0; padding: 10px 12px; border-radius: 6px; white-space: pre-wrap; word-break: break-word;
  font-family: inherit; font-size: 0.84rem; line-height: 1.65;
  background: rgba(0, 0, 0, 0.08); border: 1px solid rgba(150, 112, 54, 0.38);
  max-height: 220px; overflow-y: auto;
}
.cot-nodes { margin: 0; padding-left: 20px; display: grid; gap: 4px; line-height: 1.5; }
.cot-rewards {
  padding: 8px 10px; border-radius: 6px; display: grid; gap: 4px; line-height: 1.5;
  background: rgba(180, 140, 72, 0.1); border: 1px dashed rgba(180, 140, 72, 0.45);
}
.warn { color: var(--danger); }
</style>

<script setup lang="ts">
import { textHas } from '@/engine/script'
import ContentTagChips from './ContentTagChips.vue'
import { deadlineText, hoursLeft, storyDeadline } from '@/engine/deadlines'
import { computed, reactive, ref, watch } from 'vue'
import { enemies, locationById, stories } from '@/engine/data'
import { expireIntel, intelPlace, KEEP_OLD_POINTS } from '@/engine/intel'
import { canTurnIn, isMaterialQuest, layerName, questProgressText } from '@/engine/materialQuests'
import { formatMoney } from '@/engine/money'
import { pcWords } from '@/engine/pcWords'
import { examsFirst } from '@/engine/guild'
import { formatTime } from '@/engine/state'
import { activeNodes, isDynamicStory, nodesWaitingForDays, placeText, storyDef, storyHints, storyPauseReason, storyUnlockLevel } from '@/engine/story'
import { CHAIN_THEMES, chainTierInfo, evaluateChainTier } from '@/engine/questChain'
import { questScene, questTemplate } from '@/engine/town'
import type { Intel, Quest } from '@/engine/types'
import { storyBoard } from '@/engine/storyBoard'
import { STORY_CATEGORY_NAME, storyCategory, storyCategoryLabel, type StoryCategory } from '@/engine/storyPins'
import { isTaskTracked } from '@/engine/taskTracker'
import { COMMISSION_CATEGORY_NAME, COMMISSION_RISK_NAME, commissionCurrentObjective } from '@/engine/commissions'
import type { TemporaryCommission } from '@/engine/types'
import { useGame } from '@/stores/game'
import { useSettings } from '@/stores/settings'
import BestiaryPanel from './BestiaryPanel.vue'
import FoldMenu from './ui/FoldMenu.vue'
import GameIcon from './ui/GameIcon.vue'
import FactionPanel from './FactionPanel.vue'

// 冒險筆記：收藏的特殊任務、一般委託、臨時委託、特殊任務（目前的目標與經過）、情報（買到的與打聽到的傳聞）、勢力（聲望、警戒與通緝）、怪物圖鑑
const game = useGame()
const settings = useSettings()
const s = computed(() => game.state!)
type Tab = 'pinned' | 'quests' | 'commissions' | 'stories' | 'intel' | 'factions' | 'bestiary'
// 有收藏中、還在進行的特殊任務時，一打開就是收藏頁
const pinnedActive = () => (game.state?.pinnedStories ?? []).filter((id) => game.state?.stories?.[id]?.status === 'active').length
const tab = ref<Tab>(pinnedActive() ? 'pinned' : 'quests')

// ---- 每一頁的篩選：上次選的狀態記在這個瀏覽器；搜尋不記 ----
type QuestView = 'active' | 'completed'
type CommissionView = 'active' | 'revealed' | 'history'
type StoryView = 'active' | 'available' | 'completed' | 'failed'
type IntelView = 'active' | 'rumor' | 'old'
interface Views { quests: QuestView; commissions: CommissionView; stories: StoryView; intel: IntelView }
const VIEW_KEY = 'elondia.notebookViews'
function readViews(): Views {
  let v: Partial<Views> = {}
  try {
    v = JSON.parse(localStorage.getItem(VIEW_KEY) ?? '{}') as Partial<Views>
  } catch {
    // 讀不到就用預設
  }
  return {
    quests: v.quests === 'completed' ? 'completed' : 'active',
    commissions: v.commissions === 'revealed' || v.commissions === 'history' ? v.commissions : 'active',
    stories: v.stories === 'completed' || v.stories === 'failed' || v.stories === 'available' ? v.stories : 'active',
    intel: v.intel === 'rumor' || v.intel === 'old' ? v.intel : 'active',
  }
}
const views = reactive(readViews())
watch(views, (v) => {
  try {
    localStorage.setItem(VIEW_KEY, JSON.stringify(v))
  } catch {
    // 記不住也沒關係
  }
})
const search = reactive({ quests: '', commissions: '', stories: '', intel: '' })
/** 搜尋字有沒有出現在這些文字裡（沒輸入時都算） */
function matches(query: string, ...texts: (string | undefined)[]): boolean {
  const q = query.trim().toLowerCase()
  return !q || texts.some((t) => textHas(t?.toLowerCase(), q))
}

// ---- 一般委託 ----
const AREA: Record<Quest['area'], string> = { town: '城內', outskirts: '近郊', dungeon: '冒險區域' }
const active = computed(() => examsFirst(s.value.quests.filter((q) => q.status === 'accepted' || q.status === 'ready')))
const finished = computed(() => s.value.quests.filter((q) => q.status === 'completed').reverse())
const questViews = computed(() => [
  { id: 'active' as const, label: '進行中', n: active.value.length },
  { id: 'completed' as const, label: '完成', n: finished.value.length },
])
const questMatch = (q: Quest) => matches(search.quests, q.title, q.rank, where(q), q.monster ? enemies[q.monster]?.name : undefined)
const shownActive = computed(() => active.value.filter(questMatch))
const shownFinished = computed(() => finished.value.filter(questMatch))
function where(q: Quest): string {
  if (q.area === 'dungeon') return `${locationById(q.target).name}${q.layer ? `・${layerName(q.layer)}` : ''}`
  if (q.area === 'outskirts') return `${locationById(q.target).name}近郊`
  return questTemplate(q) ? questScene(q) : `${locationById(q.target).name}・城內`
}

function abandonQuest(q: Quest) {
  if (confirm(`放棄委託「${q.title}」？公會聲望 -1。`)) game.abandonQuest(q.id)
}

// ---- 臨時委託 ----
const allCommissions = computed(() => {
  void game.stepTick
  return s.value.commissions ?? []
})
const commActive = computed(() =>
  allCommissions.value.filter((c) => c.status === 'accepted' || c.status === 'ready').sort((a, b) => (a.status === 'ready' ? -1 : 0) - (b.status === 'ready' ? -1 : 0) || a.expireDay - b.expireDay),
)
const commRevealed = computed(() =>
  allCommissions.value.filter((c) => c.status === 'revealed' && s.value.time.day <= c.expireDay),
)
const commHistory = computed(() =>
  allCommissions.value.filter((c) => c.status === 'completed' || c.status === 'failed' || c.status === 'betrayed').slice().reverse(),
)
const commissionViews = computed(() => [
  { id: 'active' as const, label: '進行中', n: commActive.value.length },
  { id: 'revealed' as const, label: '已聽聞', n: commRevealed.value.length },
  { id: 'history' as const, label: '已結束', n: commHistory.value.length },
])
const commMatch = (c: TemporaryCommission) =>
  matches(search.commissions, c.title, c.giverName, c.brief, c.pitch, c.targetNpcName, c.targetItem, locationById(c.location)?.name)
const shownCommissions = computed(() => {
  const src = views.commissions === 'active' ? commActive.value : views.commissions === 'revealed' ? commRevealed.value : commHistory.value
  return src.filter(commMatch)
})
const COMM_STATUS_LABEL: Record<TemporaryCommission['status'], string> = {
  offered: '待探問',
  revealed: '已揭露・未接取',
  accepted: '進行中',
  ready: '可交付',
  completed: '已完成',
  failed: '已失敗',
  betrayed: '反水舉報',
}
function abandonCommissionItem(c: TemporaryCommission) {
  if (confirm(`確定要放棄臨時委託「${c.title}」？`)) game.abandonCommission(c.id)
}
function locateCommissionNpc(npcId?: string) {
  if (!npcId) return
  game.panCameraToNpc(npcId)
}
function commissionOwnedQty(itemName?: string): number {
  if (!itemName) return 0
  return s.value.inventory.filter((i) => i.name === itemName).reduce((sum, i) => sum + i.qty, 0)
}

// ---- 特殊任務 ----
const myStories = computed(() => {
  void s.value.time.minute
  void s.value.flags
  const nodes = activeNodes(s.value)
  // 只差「幾天之後」的任務點：寫出第幾天以後再來
  const later = nodesWaitingForDays(s.value)
  return Object.values(s.value.stories ?? {})
    .map((p) => ({ p, def: storyDef(p.id, s.value), goals: nodes.filter((n) => n.def.id === p.id), later: later.filter((n) => n.def.id === p.id) }))
    .filter((x) => x.def)
})
// 還沒接的（engine/storyBoard.ts）：只在打開特殊任務頁時算（要掃過全部任務）
const board = computed(() => {
  if (tab.value !== 'stories') return []
  void s.value.time.minute
  void s.value.flags
  return storyBoard(s.value, settings.storyBoard)
})
const boardNow = computed(() => board.value.filter((e) => e.state === 'now' && matches(search.stories, e.def.title, e.def.summary, e.where, e.line?.name, e.def.rank)))
const boardSoon = computed(() => board.value.filter((e) => e.state === 'soon' && matches(search.stories, e.def.title, e.def.summary, e.where, e.line?.name, e.def.rank)))
const storyViews = computed(() => (['active', 'available', 'completed', 'failed'] as const).map((id) => ({
  id, label: { active: '進行中', available: '可以接', completed: '完成', failed: '失敗' }[id],
  n: id === 'available' ? board.value.length : myStories.value.filter((x) => x.p.status === id).length,
})))
// 收藏（engine/storyPins.ts）：收藏頁只列進行中的；進行中的清單裡收藏的排在最前面
const pinnedIds = computed(() => s.value.pinnedStories ?? [])
const isPinned = (id: string) => pinnedIds.value.includes(id)
const pinnedStories = computed(() => pinnedIds.value
  .map((id) => myStories.value.find((x) => x.p.id === id))
  .filter((x): x is NonNullable<typeof x> => !!x && x.p.status === 'active'))
// 分類：角色線、公會的委託、情報商的消息、其他
const storyCat = ref<StoryCategory | ''>('')
const inView = computed(() => myStories.value.filter((x) => x.p.status === views.stories && matches(search.stories, x.def!.title, x.def!.summary, x.def!.rank, storyCategoryLabel(s.value, x.def!))))
const catCount = (c: StoryCategory | '') => inView.value.filter((x) => !c || storyCategory(x.def!) === c).length
const shownStories = computed(() => {
  const list = inView.value.filter((x) => !storyCat.value || storyCategory(x.def!) === storyCat.value)
  return [...list.filter((x) => isPinned(x.p.id)), ...list.filter((x) => !isPinned(x.p.id))]
})
/** 要列出的任務卡：收藏頁列收藏的，特殊任務頁列篩選後的 */
const cardList = computed(() => (tab.value === 'pinned' ? pinnedStories.value : views.stories === 'available' ? [] : shownStories.value))
function abandon(id: string, title: string) {
  if (confirm(`放棄特殊任務「${title}」？放棄後不能再接。`)) game.abandonStory(id)
}

// ---- 情報 ----
const intel = computed(() => {
  void s.value.time.day
  expireIntel(s.value)
  return [...(s.value.intel ?? [])].sort((a, b) => b.time.day - a.time.day || (b.time.hour ?? 0) - (a.time.hour ?? 0))
})
/** 有效（還能去的事件點、特殊任務的消息）、傳聞、已完成或過期 */
const intelGroup = (it: Intel): IntelView => it.kind === 'rumor' ? 'rumor' : it.status === 'active' ? 'active' : 'old'
const intelViews = computed(() => (['active', 'rumor', 'old'] as const).map((id) => ({
  id, label: { active: '有效', rumor: '傳聞', old: '已完成・過期' }[id], n: intel.value.filter((it) => intelGroup(it) === id).length,
})))
const shownIntel = computed(() => intel.value.filter((it) => intelGroup(it) === views.intel &&
  matches(search.intel, it.title, it.text, it.npc, intelPlace(it), it.location ? locationById(it.location).name : undefined, it.monster ? enemies[it.monster]?.name : undefined)))
const EVENT: Record<string, string> = { combat: '💀 盤踞的強敵', chest: '🎁 藏寶處', merchant: '🧳 流浪商人', relic: '⚰️ 冒險者的遺物', event: '🔎 線索事件' }
const STATUS: Record<string, string> = { active: '有效', done: '已完成', expired: '已過期' }

const counts = computed(() => ({
  pinned: pinnedStories.value.length,
  quests: active.value.length,
  commissions: commActive.value.length,
  commReady: commActive.value.filter((c) => c.status === 'ready').length,
  stories: myStories.value.filter((x) => x.p.status === 'active').length,
  intel: intel.value.filter((i) => i.status === 'active' && i.kind === 'point').length,
  wanted: Object.keys(s.value.wanted ?? {}).filter((f) => s.value.wanted?.[f]).length,
}))
</script>

<template>
  <div class="notebook">
    <nav class="row tabs">
      <button :class="{ active: tab === 'pinned' }" title="收藏的特殊任務：在特殊任務的卡片上按 ☆ 收藏" @click="tab = 'pinned'"><span class="pin-mark">★</span>收藏 <span v-if="counts.pinned" class="tag">{{ counts.pinned }}</span></button>
      <button :class="{ active: tab === 'quests' }" @click="tab = 'quests'"><GameIcon name="scroll" :size="15" />一般委託 <span v-if="counts.quests" class="tag">{{ counts.quests }}</span></button>
      <button :class="{ active: tab === 'commissions' }" title="城鎮居民在每次長休後主動產生的活人臨時委託（小人右上角顯示白色「！」氣泡）" @click="tab = 'commissions'"><span class="comm-tab-icon">!</span>臨時委託 <span v-if="counts.commissions" class="tag" :class="{ ok: counts.commReady > 0 }">{{ counts.commissions }}</span></button>
      <button :class="{ active: tab === 'stories' }" @click="tab = 'stories'"><GameIcon name="star" :size="15" />特殊任務 <span v-if="counts.stories" class="tag">{{ counts.stories }}</span></button>
      <button :class="{ active: tab === 'intel' }" @click="tab = 'intel'"><GameIcon name="eye" :size="15" />情報 <span v-if="counts.intel" class="tag">{{ counts.intel }}</span></button>
      <button :class="{ active: tab === 'factions' }" @click="tab = 'factions'"><GameIcon name="flag" :size="15" />勢力 <span v-if="counts.wanted" class="tag bad">通緝 {{ counts.wanted }}</span></button>
      <button :class="{ active: tab === 'bestiary' }" @click="tab = 'bestiary'"><GameIcon name="skull" :size="15" />圖鑑</button>
    </nav>

    <template v-if="tab === 'quests'">
      <div class="row filters">
        <button v-for="o in questViews" :key="o.id" class="small" :class="{ active: views.quests === o.id }" @click="views.quests = o.id">{{ o.label }} {{ o.n }}</button>
        <input v-model="search.quests" class="grow" type="search" placeholder="搜尋名稱、等級、地點或目標" />
      </div>
      <template v-if="views.quests === 'active'">
        <p v-if="!active.length" class="muted">沒有進行中的委託。到冒險者公會接委託吧。</p>
        <p v-else-if="!shownActive.length" class="muted small">沒有符合的委託。</p>
        <div v-for="q in shownActive" :key="q.id" class="card" :class="{ tracked: isTaskTracked(s, { kind: 'quest', id: q.id }) }">
          <div class="row">
            <span class="tag">{{ q.rank }}</span><span class="tag">{{ AREA[q.area] }}</span><b class="grow">{{ q.title }}</b>
            <span v-if="canTurnIn(s, q)" class="tag ok">可以交付</span>
            <span v-else-if="q.deadline" class="tag" :class="{ warn: hoursLeft(s, q.deadline) < 24 }" :title="`期限：第 ${q.deadline.day} 天 ${q.deadline.hour ?? 0} 時`"><GameIcon name="hourglass" :size="12" />{{ deadlineText(s, q.deadline) }}</span>
            <button
              class="small track-btn"
              :class="{ on: isTaskTracked(s, { kind: 'quest', id: q.id }) }"
              :aria-pressed="isTaskTracked(s, { kind: 'quest', id: q.id })"
              :title="isTaskTracked(s, { kind: 'quest', id: q.id }) ? '取消追蹤（恢復自動顯示優先委託）' : '釘選追蹤：固定顯示在主畫面頂部「當前委託」與狀態列'"
              @click="game.toggleTrackedTask({ kind: 'quest', id: q.id })"
            >
              <GameIcon name="target" :size="12" />{{ isTaskTracked(s, { kind: 'quest', id: q.id }) ? '追蹤中' : '追蹤' }}
            </button>
            <button class="small" @click="abandonQuest(q)">放棄</button>
          </div>
          <div class="small">進度：{{ questProgressText(s, q) }}・報酬 {{ formatMoney(q.reward_cc) }}{{ isMaterialQuest(q) && (q.max ?? q.goal) > q.goal ? '（可以多交，報酬依數量增加）' : '' }}</div>
          <div class="small muted">
            地點：{{ where(q) }}<template v-if="q.monster">・目標：{{ enemies[q.monster]?.name ?? q.monster }}</template>・交付：{{ locationById(q.giver).name }}的冒險者公會
            <span v-if="q.flags?.lead" class="tag">有線索 +5</span>
          </div>
        </div>
      </template>
      <template v-else>
        <p v-if="!finished.length" class="muted">還沒有完成的委託。</p>
        <p v-else-if="!shownFinished.length" class="muted small">沒有符合的委託。</p>
        <ul class="plain small finished">
          <li v-for="q in shownFinished" :key="q.id"><span class="tag">{{ q.rank }}</span> {{ q.title }}<template v-if="q.delivered && q.delivered > q.goal">（交了 {{ q.delivered }} 份）</template> <span class="muted">・{{ where(q) }}</span></li>
        </ul>
      </template>
    </template>

    <template v-else-if="tab === 'commissions'">
      <div class="row filters">
        <button v-for="o in commissionViews" :key="o.id" class="small" :class="{ active: views.commissions === o.id }" @click="views.commissions = o.id">{{ o.label }} {{ o.n }}</button>
        <input v-model="search.commissions" class="grow" type="search" placeholder="搜尋委託標題、委託人、城鎮或目標" />
      </div>
      <p v-if="!shownCommissions.length" class="muted">
        <template v-if="search.commissions.trim()">沒有符合的臨時委託。</template>
        <template v-else-if="views.commissions === 'active'">目前沒有進行中的臨時委託。在城鎮逛逛，尋找右上角掛著白色「！」氣泡的居民主動搭話吧（每次於城內或郊外長休都會刷新本城臨時委託）。</template>
        <template v-else-if="views.commissions === 'revealed'">沒有已聽聞但尚未接取的臨時委託。</template>
        <template v-else>還沒有已結束的臨時委託記錄。</template>
      </p>
      <div
        v-for="c in shownCommissions"
        :key="c.id"
        class="card comm-notebook-card"
        :class="[c.status, { ready: c.status === 'ready', shady: c.risk === 'shady' || c.risk === 'deadly' }]"
      >
        <div class="row">
          <span class="tag">{{ COMMISSION_CATEGORY_NAME[c.category] }}</span>
          <span class="tag" :class="{ warn: c.risk === 'shady' || c.risk === 'deadly' }">{{ COMMISSION_RISK_NAME[c.risk] }}</span>
          <b class="grow">{{ c.title }}</b>
          <span class="tag" :class="{ ok: c.status === 'ready' || c.status === 'completed', warn: c.status === 'failed' || c.status === 'betrayed' }">{{ COMM_STATUS_LABEL[c.status] }}</span>
          <span v-if="c.status === 'accepted' || c.status === 'revealed'" class="tag">第 {{ c.expireDay }} 天前</span>
          <button v-if="c.status === 'revealed'" class="small" @click="game.acceptCommission(c.id)">接下</button>
          <button v-if="c.status === 'accepted' || c.status === 'ready' || c.status === 'revealed'" class="small" @click="locateCommissionNpc(c.giverId)">定位委託人</button>
          <button v-if="c.targetNpcId && (c.status === 'accepted' || c.status === 'revealed')" class="small" @click="locateCommissionNpc(c.targetNpcId)">定位當前目標</button>
          <button v-if="c.status === 'accepted'" class="small" @click="abandonCommissionItem(c)">放棄</button>
        </div>
        <div
          v-if="c.status === 'accepted' || c.status === 'ready' || c.status === 'revealed'"
          class="comm-obj-bar"
          :class="{ ready: c.status === 'ready' }"
        >
          <span class="comm-obj-label">{{ c.status === 'ready' ? '✓ 交付指引' : '🎯 當前目標' }}</span>
          <strong class="comm-obj-text">{{ commissionCurrentObjective(c) }}</strong>
        </div>
        <div class="small muted">
          委託人：{{ c.giverName }}・地點：{{ locationById(c.location)?.name ?? c.location }}
          <template v-if="c.targetNpcName">・當前關聯人物：{{ c.targetNpcName }}</template>
          <template v-if="c.targetItem">・需求物品：{{ c.targetItem }}（{{ commissionOwnedQty(c.targetItem) }}/{{ c.targetQty ?? 1 }}）</template>
          <template v-if="c.questItemName">・任務信物：{{ c.questItemName }}</template>
        </div>
        <ol v-if="c.progressNotes.length" class="comm-steps small">
          <li v-for="(note, idx) in c.progressNotes" :key="idx">{{ note }}</li>
        </ol>
        <p class="small muted">最初請託：{{ c.brief }}（原話：「{{ c.pitch }}」）</p>
        <p v-if="c.resolution" class="small">結案：{{ c.resolution }}</p>
      </div>
    </template>

    <template v-else-if="tab === 'stories' || tab === 'pinned'">
      <div v-if="tab === 'stories'" class="row filters">
        <button v-for="o in storyViews" :key="o.id" class="small" :class="{ active: views.stories === o.id }" @click="views.stories = o.id">{{ o.label }} {{ o.n }}</button>
        <input v-model="search.stories" class="grow" type="search" placeholder="搜尋任務名稱、簡介或誰的線" />
        <select v-if="views.stories !== 'available'" v-model="storyCat" class="small" aria-label="分類">
          <option value="">所有分類 {{ catCount('') }}</option>
          <option v-for="(n, k) in STORY_CATEGORY_NAME" :key="k" :value="k">{{ n }} {{ catCount(k) }}</option>
        </select>
      </div>
      <p v-if="tab === 'pinned'" class="muted small">收藏中、還在進行的特殊任務。在「特殊任務」的卡片上按 ☆ 收藏，按 ★ 取消；完成或失敗之後就不列在這裡。</p>
      <template v-if="tab === 'stories' && views.stories === 'available'">
        <div class="setting row small">
          <label for="story-board-mode">冒險筆記顯示還沒接的特殊任務</label>
          <select id="story-board-mode" v-model="settings.storyBoard">
            <option value="off">不顯示</option>
            <option value="now">只顯示現在能接的</option>
            <option value="soon">也顯示快要能接的</option>
          </select>
        </div>
        <p v-if="settings.storyBoard === 'off'" class="muted small">設定關掉了，這裡不顯示還沒接的特殊任務。</p>
        <template v-else>
          <p v-if="!boardNow.length && !boardSoon.length" class="muted small">{{ search.stories.trim() ? '沒有符合的任務。' : '現在沒有可以接的特殊任務。和更多人打交道、提高親密度或等級之後再來看看。' }}</p>
          <template v-if="boardNow.length">
            <div class="group-h"><b>現在就能接</b><span class="muted small">條件都符合，到那裡就會出現</span></div>
            <div v-for="e in boardNow" :key="e.def.id" class="card board">
              <div class="row">
                <span v-if="e.def.rank" class="tag">{{ e.def.rank }}</span>
                <b class="grow">{{ e.def.title }} <ContentTagChips :tags="e.def.tags" /></b>
                <span class="tag">{{ e.line ? `${e.line.name}的角色線・第 ${e.line.index} 段` : e.def.start.kind === 'guild' ? '公會' : '情報' }}</span>
              </div>
              <p class="small"><span class="muted">去哪裡：</span>{{ e.where }}</p>
            </div>
          </template>
          <template v-if="boardSoon.length">
            <div class="group-h"><b>快要能接</b><span class="muted small">只差等級、親密度或冒險者階級；要先完成別的劇情的不列出</span></div>
            <div v-for="e in boardSoon" :key="e.def.id" class="card board soon">
              <div class="row">
                <span v-if="e.def.rank" class="tag">{{ e.def.rank }}</span>
                <b class="grow">{{ e.def.title }} <ContentTagChips :tags="e.def.tags" /></b>
                <span class="tag">{{ e.line ? `${e.line.name}的角色線・第 ${e.line.index} 段` : e.def.start.kind === 'guild' ? '公會' : '情報' }}</span>
              </div>
              <p class="small"><span class="muted">去哪裡：</span>{{ e.where }}</p>
              <ul class="plain needs small">
                <li v-for="n in e.needs" :key="n.label" :class="n.ok ? 'ok' : 'no'">
                  <span class="mk">{{ n.ok ? '✓' : '○' }}</span>
                  <span>{{ n.label }}（{{ n.have }}）<span v-if="n.ratio !== undefined && !n.ok" class="prog"><i :style="{ width: `${Math.round(n.ratio * 100)}%` }" /></span></span>
                </li>
              </ul>
            </div>
          </template>
          <p class="muted small note">只列見過的人、去過的城鎮。內容篩選關掉的、這個體型接不到的、委託人已經死了的不列。</p>
        </template>
      </template>
      <p v-else-if="tab === 'pinned' && !pinnedStories.length" class="muted">還沒有收藏的任務。到「特殊任務」的進行中，在正在追的任務卡上按 ☆ 收藏，之後打開冒險筆記就會先看到它們。</p>
      <p v-else-if="tab === 'stories' && !myStories.length" class="muted">還沒有特殊任務。固定的人物、公會、旅途上的事件或情報商都可能帶來特別的委託。</p>
      <p v-else-if="tab === 'stories' && !shownStories.length" class="muted small">{{ search.stories.trim() ? '沒有符合的任務。' : `沒有${storyViews.find((o) => o.id === views.stories)!.label}的特殊任務。` }}</p>
      <div v-for="{ p, def, goals, later } in cardList" :key="`${tab}-${p.id}`" class="card" :class="[p.status, { pinned: isPinned(p.id), 'level-locked': p.status === 'active' && storyPauseReason(s, def!) === 'level', tracked: p.status === 'active' && storyPauseReason(s, def!) !== 'level' && isTaskTracked(s, { kind: 'story', id: p.id }) }]">
        <div class="row">
          <button
            v-if="p.status === 'active'" class="ghost small pin" :class="{ on: isPinned(p.id) }" :aria-pressed="isPinned(p.id)"
            :aria-label="isPinned(p.id) ? '取消收藏' : '收藏'" :title="isPinned(p.id) ? '取消收藏' : '收藏：列在冒險筆記最前面的「★ 收藏」，進行中的清單也排在最前面'"
            @click="game.toggleStoryPin(p.id)"
          >{{ isPinned(p.id) ? '★' : '☆' }}</button>
          <span v-if="def!.rank" class="tag">{{ def!.rank }}</span>
          <b class="grow">{{ def!.title }} <ContentTagChips :tags="def!.tags" /></b>
          <span class="tag cat">{{ storyCategoryLabel(s, def!) }}</span>
          <span v-if="p.status === 'active' && storyDeadline(s, p.id)" class="tag" :class="{ warn: hoursLeft(s, storyDeadline(s, p.id)!) < 24 }"><GameIcon name="hourglass" :size="12" />{{ deadlineText(s, storyDeadline(s, p.id)) }}</span>
          <span v-if="p.status === 'active' && storyPauseReason(s, def!) === 'level'" class="tag locked-tag">
            🔒 Lv.{{ storyUnlockLevel(s, def!) }} 解鎖（目前 Lv.{{ s.party.find((m) => m.isPlayer)?.level ?? 1 }}）
          </span>
          <span v-else class="tag" :class="{ ok: p.status === 'completed' }">{{ p.status === 'active' ? '進行中' : p.status === 'completed' ? '完成' : '失敗' }}</span>
          <button
            v-if="p.status === 'active' && storyPauseReason(s, def!) !== 'level'"
            class="small track-btn"
            :class="{ on: isTaskTracked(s, { kind: 'story', id: p.id }) }"
            :aria-pressed="isTaskTracked(s, { kind: 'story', id: p.id })"
            :title="isTaskTracked(s, { kind: 'story', id: p.id }) ? '取消追蹤（恢復自動顯示優先委託）' : '釘選追蹤：固定顯示在主畫面頂部「當前委託」與狀態列'"
            @click="game.toggleTrackedTask({ kind: 'story', id: p.id })"
          >
            <GameIcon name="target" :size="12" />{{ isTaskTracked(s, { kind: 'story', id: p.id }) ? '追蹤中' : '追蹤' }}
          </button>
          <button v-if="p.status === 'active' && storyPauseReason(s, def!) !== 'level'" class="small" @click="abandon(p.id, def!.title)">放棄</button>
        </div>
        <p class="small">{{ pcWords(game.state ?? undefined, def!.summary) }}</p>
        <div v-if="isDynamicStory(def)" class="small chain-meta">
          <span class="tag">AI 任務鏈・{{ CHAIN_THEMES[def.dynamic.theme] }}</span>
          <span class="muted">
            檢定 {{ p.chainStats?.checksPassed ?? 0 }} 勝／{{ p.chainStats?.checksFailed ?? 0 }} 敗（容錯 {{ def.dynamic.maxFailures }} 次）・{{
              p.status === 'failed'
                ? '已失敗'
                : p.status === 'completed'
                  ? `結算：${chainTierInfo(p.chainStats?.tier ?? evaluateChainTier(p.chainStats, def.dynamic.maxFailures)).short}`
                  : `目前預期：${chainTierInfo(evaluateChainTier(p.chainStats, def.dynamic.maxFailures)).short}`
            }}
          </span>
        </div>
        <details v-if="isDynamicStory(def) && def.dynamic.debugCot && def.dynamic.chainOfThought" class="cot-fold small">
          <summary>🧪 測試用：檢視 AI 生成思維鏈（正常遊玩隱藏）</summary>
          <pre class="cot-pre">{{ def.dynamic.chainOfThought }}</pre>
        </details>
        <div v-if="p.status === 'active'" class="small">
          <b>目前的目標</b>
          <ul class="plain goals">
            <li v-for="g in goals" :key="g.ref"><GameIcon name="target" :size="12" /> {{ g.node.title }} <span class="muted">（{{ placeText(g.node, s) }}）</span></li>
            <li v-for="g in later" :key="g.ref" class="muted"><GameIcon name="hourglass" :size="12" /> {{ g.node.title }}（{{ placeText(g.node, s) }}・{{ formatTime(g.from) }} 以後）</li>
            <li v-for="(h, i) in storyHints(s, def!)" :key="`h${i}`"><GameIcon name="compass" :size="12" /> {{ h }}</li>
            <li v-if="storyPauseReason(s, def!) === 'level'" class="muted lock-msg">🔒 此主線目前無法進行，須待主角達到 <b>Lv.{{ storyUnlockLevel(s, def!) }}</b> 後自動解鎖（在此之前也無法前往「白銀堡」）。</li>
            <li v-else-if="storyPauseReason(s, def!) === 'tags'" class="muted">（設定的內容篩選關掉了這個任務的標籤，任務暫停中；重新開啟後接著進行）</li>
            <li v-else-if="storyPauseReason(s, def!) === 'body'" class="muted">（這個任務只給陰柔、中性體型的主角，任務暫停中；打開設定「陽剛體型也能遇到『只給陰柔、中性』的成人內容」或改回體型後接著進行）</li>
            <li v-else-if="!goals.length && !later.length && !storyHints(s, def!).length" class="muted">（現在沒有可以進行的目標）</li>
          </ul>
        </div>
        <FoldMenu class="history" icon="notes" label="經過" :detail="p.log.length ? `最近：${p.log.at(-1)!.text.slice(0, 24)}${p.log.at(-1)!.text.length > 24 ? '…' : ''}` : ''" :badge="p.log.length" :open="tab === 'pinned'">
          <ul class="plain small log">
            <li v-for="(l, i) in [...p.log].reverse()" :key="i"><span class="muted">{{ formatTime(l.time) }}</span> {{ l.text }}</li>
          </ul>
        </FoldMenu>
      </div>
    </template>

    <BestiaryPanel v-else-if="tab === 'bestiary'" />
    <FactionPanel v-else-if="tab === 'factions'" />

    <template v-else>
      <div v-if="intel.length" class="row filters">
        <button v-for="o in intelViews" :key="o.id" class="small" :class="{ active: views.intel === o.id }" @click="views.intel = o.id">{{ o.label }} {{ o.n }}</button>
        <input v-model="search.intel" class="grow" type="search" placeholder="搜尋標題、內容、地點或怪物" />
      </div>
      <p v-if="!intel.length" class="muted">還沒有情報。情報商賣附近的事件點與特殊任務的消息；向人打聽到的傳聞也記在這裡。</p>
      <p v-else-if="!shownIntel.length" class="muted small">{{ search.intel.trim() ? '沒有符合的情報。' : `沒有${intelViews.find((o) => o.id === views.intel)!.label}的情報。` }}</p>
      <p v-if="views.intel === 'old' && shownIntel.length" class="muted small">完成、過期的事件點只留最近 {{ KEEP_OLD_POINTS }} 筆。</p>
      <div v-for="it in shownIntel" :key="it.id" class="card" :class="it.status">
        <div class="row">
          <b class="grow"><GameIcon v-if="it.kind === 'story'" name="star" :size="13" /><GameIcon v-else-if="it.kind === 'rumor'" name="message" :size="13" /> {{ it.title }}</b>
          <span v-if="it.event" class="tag">{{ EVENT[it.event] }}</span>
          <span v-if="it.kind === 'rumor'" class="tag">傳聞</span>
          <span v-else class="tag" :class="{ ok: it.status === 'active' }">{{ STATUS[it.status] }}</span>
        </div>
        <p v-if="it.text" class="small">{{ it.text }}</p>
        <div class="small muted">
          <template v-if="it.kind === 'point'">地點：{{ intelPlace(it) }}・第 {{ it.until }} 天前有效・</template>
          <template v-else-if="it.location">地點：{{ locationById(it.location).name }}・</template>
          <template v-if="it.monster && enemies[it.monster]">怪物：{{ enemies[it.monster]!.name }}・</template>
          {{ formatTime(it.time) }}{{ it.npc ? `在${locationById(it.from).name}聽${it.npc}說的` : it.source === '自己遇到' ? `在${locationById(it.location ?? it.from).name}${it.layer ? '' : '附近'}自己遇到的` : it.source ? `在${locationById(it.from).name}解讀「${it.source}」得到` : `在${locationById(it.from).name}的情報商買到` }}
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.notebook { display: grid; gap: 8px; }
.tabs { gap: 6px; }
.tabs button { display: inline-flex; align-items: center; gap: 6px; }
.tabs button.active, .filters button.active { border-color: var(--accent); color: var(--accent); }
.filters { gap: 6px; }
.filters button.active { background: color-mix(in srgb, var(--accent) 14%, transparent); font-weight: 700; }
.filters input { min-width: 140px; }
.finished { display: grid; gap: 4px; margin: 0; }
.row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.grow { flex: 1; min-width: 120px; }
.card { border: 1px solid var(--border); border-radius: var(--radius); padding: 6px 10px; display: grid; gap: 4px; }
.card.board.soon { border-style: dashed; }
.group-h { display: flex; flex-wrap: wrap; gap: 4px 8px; align-items: baseline; margin-top: 4px; }
.setting { gap: 6px; padding: 4px 8px; border-radius: var(--radius); background: color-mix(in srgb, currentColor 6%, transparent); }
.needs { display: grid; gap: 2px; }
.needs li { border: none; padding: 0; display: grid; grid-template-columns: 14px minmax(0, 1fr); gap: 4px; }
.needs .ok .mk { color: var(--good); }
.needs .no .mk { color: var(--accent); }
.needs .prog { display: block; height: 5px; border-radius: 3px; margin-top: 2px; max-width: 220px; background: color-mix(in srgb, currentColor 12%, transparent); overflow: hidden; }
.needs .prog i { display: block; height: 100%; background: var(--accent); }
.note { border-top: 1px dashed var(--border); padding-top: 6px; }
.card p { margin: 0; line-height: 1.6; }
.card.completed, .card.failed, .card.done, .card.expired { opacity: 0.65; }
.card.level-locked {
  opacity: 0.56;
  filter: grayscale(0.85);
  border-style: dashed;
  border-color: rgba(160, 160, 168, 0.42);
  background: color-mix(in srgb, #787c86 10%, transparent);
}
.tag.locked-tag {
  border-color: rgba(168, 172, 180, 0.55);
  color: #aeb4be;
  background: rgba(120, 124, 134, 0.16);
}
.lock-msg { color: #b4bac4; }
.card.pinned { border-color: var(--gold, #c9a227); box-shadow: inset 3px 0 0 var(--gold, #c9a227); }
.card.tracked { border-color: var(--accent); box-shadow: inset 3px 0 0 var(--accent); background: color-mix(in srgb, var(--accent) 6%, transparent); }
.track-btn { display: inline-flex; align-items: center; gap: 3px; }
.track-btn.on { border-color: var(--accent); color: var(--accent); background: color-mix(in srgb, var(--accent) 16%, transparent); font-weight: 700; }
.pin { padding: 0 4px; font-size: 1.1em; line-height: 1; color: var(--muted); }
.pin.on, .pin-mark { color: var(--gold, #c9a227); }
.pin-mark { margin-right: 2px; }
.comm-tab-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 15px;
  height: 15px;
  border-radius: 8px 8px 8px 2px;
  background: #ffffff;
  border: 1.5px solid #2b2118;
  color: #1c130a;
  font-size: 10px;
  font-weight: 900;
  line-height: 1;
}
.comm-notebook-card.ready {
  border-color: var(--gold, #c9a227);
  box-shadow: inset 3px 0 0 var(--gold, #c9a227);
}
.comm-notebook-card.shady {
  border-color: color-mix(in srgb, var(--danger) 55%, var(--border));
}
.comm-obj-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px;
  padding: 5px 8px;
  border-radius: 6px;
  background: color-mix(in srgb, var(--accent) 12%, transparent);
  border-left: 3px solid var(--accent);
  font-size: 0.86rem;
  line-height: 1.45;
}
.comm-obj-bar.ready {
  background: color-mix(in srgb, var(--gold, #c9a227) 18%, transparent);
  border-left-color: var(--gold, #c9a227);
}
.comm-obj-label {
  font-size: 0.74rem;
  font-weight: 800;
  color: var(--accent);
  white-space: nowrap;
}
.comm-obj-bar.ready .comm-obj-label {
  color: var(--gold, #b27a12);
}
.comm-steps {
  margin: 2px 0 0;
  padding-left: 18px;
  display: grid;
  gap: 2px;
}
.tag.cat { opacity: 0.85; }
.tag.ok { border-color: var(--accent); color: var(--accent); }
.tag.warn { border-color: var(--danger); color: var(--danger); }
.goals :deep(.game-icon) { color: var(--accent); }
.goals, .log { margin: 2px 0 0; display: grid; gap: 2px; }
.chain-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.cot-fold {
  padding: 5px 8px; border-radius: 6px; background: rgba(180, 140, 72, 0.1);
  border: 1px dashed rgba(180, 140, 72, 0.45);
}
.cot-fold summary { cursor: pointer; font-weight: 700; color: var(--accent); }
.cot-pre {
  margin: 6px 0 0; white-space: pre-wrap; word-break: break-word; font-family: inherit;
  font-size: 0.78rem; line-height: 1.55; max-height: 160px; overflow-y: auto;
}
</style>

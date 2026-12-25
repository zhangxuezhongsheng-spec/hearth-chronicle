<script setup lang="ts">
// 冒險記憶與羈絆成因時間軸清單（人際關係「冒險記憶」與人物詳情「共同記憶」共用）：
// 一次 30 筆、依天分段（新的在前）、顯示記憶標籤／永不磨滅／已淡忘／轉變催化等徽記；
// 內容最多兩行，點一下展開編輯或刪除；已淡忘的記憶點右側釘選即可重新珍藏並永不消退。
import { computed, ref, watch } from 'vue'
import {
  BOND_MEMORY_TAG_META,
  classifyMemoryTag,
  type BondMemoryTag,
  type BondType,
} from '@/engine/bondWeb'
import { locationName } from '@/engine/data'
import { nameOf as npcName, type Memory } from '@/engine/social'
import { useGame } from '@/stores/game'
import GameIcon from './ui/GameIcon.vue'

/** items：已經篩好、新的在前；resetKey 變了（換篩選、換人）就回到第一頁 */
const props = defineProps<{
  items: Memory[]
  resetKey?: string
  /** 可選：當前角色正在推進關係轉變的催化記憶 ID 列表 */
  catalystIds?: readonly string[]
  /** 可選：當前角色的羈絆類型，用於標記核心成因記憶 */
  coreBondType?: BondType
}>()

const game = useGame()
const s = computed(() => game.state!)
const nameOf = (id: string) => npcName(s.value, id)

const PAGE = 30
const limit = ref(PAGE)
const openMemory = ref<string | null>(null)
const editingMemory = ref<string | null>(null)
const memoryDraft = ref('')

watch(
  () => props.resetKey,
  () => {
    limit.value = PAGE
    openMemory.value = null
    editingMemory.value = null
  },
)

const catalystSet = computed(() => new Set(props.catalystIds ?? []))

/** 這一頁的記憶依天分段 */
const days = computed(() => {
  const out: { day: number; items: Memory[] }[] = []
  for (const m of props.items.slice(0, limit.value)) {
    const last = out.at(-1)
    if (last && last.day === m.time.day) last.items.push(m)
    else out.push({ day: m.time.day, items: [m] })
  }
  return out
})

const hhmm = (t: Memory['time']) =>
  `${String(t.hour ?? 0).padStart(2, '0')}:${String(t.minute ?? 0).padStart(2, '0')}`
const STARS = { 1: '★', 2: '★★', 3: '★★★' } as const

function resolvedTag(m: Memory): BondMemoryTag | undefined {
  if (m.merged) return m.bondTag
  return m.bondTag ?? classifyMemoryTag(m.summary, m.scene).bondTag
}

function bondTagMeta(m: Memory) {
  const tag = resolvedTag(m)
  return tag ? BOND_MEMORY_TAG_META[tag] : undefined
}

function isIndelible(m: Memory): boolean {
  return !m.faded && (!!m.indelible || m.importance >= 3 || !!m.pinned)
}

function isCatalyst(m: Memory): boolean {
  return !m.faded && catalystSet.value.has(m.id)
}

function isCoreMemory(m: Memory): boolean {
  if (m.faded || !props.coreBondType) return false
  const tag = resolvedTag(m)
  if (!tag || isCatalyst(m)) return false
  const target = BOND_MEMORY_TAG_META[tag].targetBond
  if (target === props.coreBondType) return true
  if (props.coreBondType === 'confidant' && tag === 'heart_talk') return true
  if (
    props.coreBondType === 'kin' &&
    (tag === 'household' || tag === 'heart_talk' || tag === 'rescue')
  ) {
    return true
  }
  if (
    props.coreBondType === 'spouse' &&
    (tag === 'romance' || tag === 'heart_talk' || tag === 'household' || tag === 'rescue')
  ) {
    return true
  }
  return false
}

function togglePin(m: Memory) {
  if (m.faded) {
    game.editMemory(m.id, { pinned: true, faded: false })
  } else {
    game.editMemory(m.id, { pinned: !m.pinned })
  }
}

function pinTitle(m: Memory): string {
  if (m.faded) return '點一下釘選即可喚回並珍藏這段已淡忘的記憶，從此永不消退'
  if (m.pinned) return '已釘選（點一下取消）'
  return '釘選：交給 AI 時一定找得到，並化為永不磨滅記憶'
}

function editSummary(m: Memory) {
  editingMemory.value = m.id
  memoryDraft.value = m.summary
}

function saveSummary(id: string) {
  const next = memoryDraft.value.trim()
  if (next) game.editMemory(id, { summary: next })
  editingMemory.value = null
}

function removeMemory(id: string) {
  if (confirm('刪除這段記憶？')) game.deleteMemory(id)
}
</script>

<template>
  <div class="memory-list">
    <template v-for="g in days" :key="g.day">
      <div class="day small">
        <span class="day-diamond" aria-hidden="true">◆</span>
        <span>第 {{ g.day }} 天</span>
        <span class="day-rule" aria-hidden="true" />
      </div>
      <ul class="plain mem-group">
        <li
          v-for="m in g.items"
          :key="m.id"
          class="memory"
          :class="{
            merged: m.merged,
            indelible: isIndelible(m),
            catalyst: isCatalyst(m),
            faded: !!m.faded,
          }"
        >
          <div class="row small meta">
            <span class="time-chip">{{ m.merged ? `合併 ${m.merged} 筆` : hhmm(m.time) }}</span>
            <b class="place">{{ m.scene ?? locationName(m.location) }}</b>
            <span class="who muted" :title="m.participants.map(nameOf).join('、')">
              {{ m.participants.map(nameOf).join('、') }}
            </span>
            <span class="spacer" />
            <button
              class="small icon star"
              :title="'重要程度：' + ['', '日常', '重要', '難忘'][m.importance] + '（點一下換）'"
              @click="game.editMemory(m.id, { importance: ((m.importance % 3) + 1) as Memory['importance'] })"
            >{{ STARS[m.importance] }}</button>
            <button
              class="small icon"
              :class="{ pinned: m.pinned, revive: m.faded }"
              :title="pinTitle(m)"
              :aria-label="m.faded ? '釘選喚回記憶' : m.pinned ? '取消釘選' : '釘選'"
              @click="togglePin(m)"
            >
              <GameIcon name="bookmark" :size="12" />
            </button>
          </div>

          <div
            v-if="bondTagMeta(m) || isIndelible(m) || isCatalyst(m) || isCoreMemory(m) || m.faded"
            class="badges"
          >
            <span
              v-if="bondTagMeta(m)"
              class="tag-pill"
              :style="{ '--tag-c': bondTagMeta(m)!.color }"
            >
              <span class="tag-ic">{{ bondTagMeta(m)!.icon }}</span>
              <span>{{ bondTagMeta(m)!.label }}</span>
            </span>
            <span
              v-if="isIndelible(m)"
              class="state-chip indelible-chip"
              title="重要誓言或深層記憶永不隨時間消退"
            >🔒 永不磨滅</span>
            <span
              v-if="isCatalyst(m)"
              class="state-chip catalyst-chip"
              title="這段記憶正推動彼此關係發生轉變"
            >🔄 推動轉變</span>
            <span
              v-else-if="isCoreMemory(m)"
              class="state-chip core-chip"
              title="構築當前羈絆的核心成因記憶"
            >✦ 核心成因</span>
            <span
              v-if="m.faded"
              class="state-chip faded-chip"
              title="未確立正式關係前的淺層日常記憶已隨時間淡化，點擊右側釘選即可重新珍藏並永不消退！"
            >🌫️ 已淡忘</span>
          </div>

          <div
            v-if="editingMemory !== m.id"
            class="summary"
            :class="{ open: openMemory === m.id }"
            :title="openMemory === m.id ? '' : '點一下看完整內容'"
            @click="openMemory = openMemory === m.id ? null : m.id"
          >{{ m.summary }}</div>

          <div v-if="openMemory === m.id && editingMemory !== m.id" class="row edit-bar">
            <button class="small" @click="editSummary(m)">
              <GameIcon name="edit" :size="12" /> 編輯
            </button>
            <button
              v-if="m.faded"
              class="small revive-btn"
              title="釘選珍藏並立即喚回此段記憶"
              @click="togglePin(m)"
            >
              <GameIcon name="bookmark" :size="12" /> 釘選喚回珍藏
            </button>
          </div>
          <div v-else-if="editingMemory === m.id" class="row edit-form">
            <textarea v-model="memoryDraft" rows="3" style="flex: 1" />
            <div class="col-btns">
              <button class="small primary" @click="saveSummary(m.id)">儲存</button>
              <button class="small" @click="editingMemory = null">取消</button>
              <button class="small danger" @click="removeMemory(m.id)">刪除</button>
            </div>
          </div>
        </li>
      </ul>
    </template>

    <div v-if="items.length > limit" class="more-mem">
      <button class="small" @click="limit += PAGE">
        顯示更早的 {{ Math.min(PAGE, items.length - limit) }} 筆（還有 {{ items.length - limit }} 筆）
      </button>
    </div>
  </div>
</template>

<style scoped>
.memory-list {
  display: grid;
  gap: 2px;
}
.row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}
.day {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--accent);
  font-weight: 800;
  letter-spacing: 0.06em;
  margin: 10px 0 3px;
}
.day:first-child {
  margin-top: 2px;
}
.day-diamond {
  font-size: 0.72em;
  color: #b5832f;
}
.day-rule {
  flex: 1;
  height: 1px;
  background: linear-gradient(90deg, color-mix(in srgb, var(--border) 85%, transparent), transparent);
}

.mem-group > li.memory {
  display: grid;
  gap: 4px;
  padding: 7px 8px 7px 10px;
  border-bottom: 1px solid color-mix(in srgb, var(--border) 68%, transparent);
  border-left: 2.5px solid transparent;
  border-radius: 3px;
  transition: background 0.15s ease, border-color 0.15s ease;
}
.mem-group > li.memory:hover {
  background: #c99a4512;
}
.mem-group > li.memory.indelible {
  border-left-color: #c9963b;
  background: linear-gradient(90deg, rgba(217, 165, 74, 0.1), transparent 55%);
}
.mem-group > li.memory.catalyst {
  border-left-color: #c45f82;
  background: linear-gradient(90deg, rgba(224, 108, 148, 0.1), transparent 55%);
}
.mem-group > li.memory.faded {
  border-left-color: rgba(128, 120, 110, 0.45);
  border-bottom-style: dashed;
  background: rgba(110, 100, 88, 0.06);
  opacity: 0.74;
}
.mem-group > li.memory.faded:hover {
  opacity: 0.94;
}
.mem-group > li.memory.merged .summary {
  color: var(--muted);
}

.meta {
  gap: 7px;
  flex-wrap: nowrap;
  min-width: 0;
}
.time-chip {
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
  color: var(--muted);
  font-size: 0.88em;
}
.place {
  font-weight: 700;
  white-space: nowrap;
  color: var(--title, var(--text));
}
.meta .who {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.spacer {
  flex: 1;
}
.icon {
  padding: 0 6px;
  min-height: 0;
  height: 24px;
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.star {
  color: #b4781f;
  letter-spacing: -1px;
}
.pinned {
  border-color: #b57b24;
  color: #8a4a1e;
  background: linear-gradient(180deg, #fff0c4, #e7c985);
}
.revive {
  border-style: dashed;
  border-color: #9e7d4a;
  color: #7a5724;
}
.revive:hover {
  border-style: solid;
  border-color: #b57b24;
  background: linear-gradient(180deg, #fff4d4, #e8cb89);
  color: #7a3e12;
}

/* 記憶標籤與狀態徽記列 */
.badges {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
}
.tag-pill {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 11px;
  line-height: 1.45;
  font-weight: 700;
  color: color-mix(in srgb, var(--tag-c) 45%, #2b180b);
  background: color-mix(in srgb, var(--tag-c) 17%, #fff8e8);
  border: 1px solid color-mix(in srgb, var(--tag-c) 56%, #7d5b2d);
  white-space: nowrap;
}
.tag-ic {
  font-size: 11px;
  line-height: 1;
}
.state-chip {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 11px;
  line-height: 1.45;
  font-weight: 700;
  white-space: nowrap;
}
.indelible-chip {
  color: #6b3f08;
  background: linear-gradient(180deg, #fff3c9, #efd48b);
  border: 1px solid #c39235;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.55);
}
.catalyst-chip {
  color: #8a2348;
  background: linear-gradient(180deg, #ffe7ef, #f8ccdc);
  border: 1px solid #cf6b90;
}
.core-chip {
  color: #275845;
  background: rgba(52, 168, 128, 0.14);
  border: 1px solid rgba(46, 125, 96, 0.45);
}
.faded-chip {
  color: #675e54;
  background: rgba(120, 112, 102, 0.14);
  border: 1px dashed rgba(120, 112, 102, 0.55);
  font-weight: 600;
}

/* 內容最多兩行，點一下展開 */
.summary {
  cursor: pointer;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  line-height: 1.55;
  font-size: 0.92rem;
}
.memory.faded .summary {
  color: #70665b;
  font-style: italic;
}
.summary.open {
  display: block;
  overflow: visible;
}
.summary:hover {
  color: var(--accent);
}
.edit-bar {
  margin-top: 2px;
}
.revive-btn {
  border-color: #b57b24;
  color: #7c4412;
  background: linear-gradient(180deg, #fff4d4, #edd08c);
}
.edit-form {
  align-items: flex-start;
  margin-top: 2px;
}
.col-btns {
  display: grid;
  gap: 4px;
}
.more-mem {
  text-align: center;
  margin-top: 10px;
}
</style>

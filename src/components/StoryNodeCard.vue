<script setup lang="ts">
import ContentTagChips from './ContentTagChips.vue'
import { computed, ref } from 'vue'
import { attrName, enemies, type StoryCheck, type StoryOption } from '@/engine/data'
import { npcRecord } from '@/engine/npcs'
import { formatMoney } from '@/engine/money'
import { pcWords } from '@/engine/pcWords'
import { chainTierInfo, evaluateChainTier } from '@/engine/questChain'
import { isDynamicStory, npcFree, optionOpen, storyAffinity, storyCostGate, storyCosts, wearGate, type ActiveNode } from '@/engine/story'
import { parseUse, useGame } from '@/stores/game'
import AbilityPicker from './AbilityPicker.vue'
import GameIcon from './ui/GameIcon.vue'

// 一個任務點：劇情按「繼續」、判定按「嘗試」、戰鬥按「開始戰鬥」、選擇按選項。
// prompt：走到任務點時跳出來的事件視窗（多一個「稍候」或「放棄」，見 eventQueue.ts）
const props = defineProps<{ n: ActiveNode; prompt?: boolean }>()
const game = useGame()
const s = computed(() => game.state!)
const busy = computed(() => game.judging || !!s.value.pendingAction || !!s.value.combat)
const text = ref('')
const use = ref('')

const dynamicMeta = computed(() => (isDynamicStory(props.n.def) ? props.n.def.dynamic : null))
const chainStats = computed(() => s.value.stories?.[props.n.def.id]?.chainStats)
const projectedTier = computed(() => {
  if (!dynamicMeta.value) return null
  const tier = evaluateChainTier(chainStats.value, dynamicMeta.value.maxFailures)
  return chainTierInfo(tier)
})

/** 檢定的說明：單／雙屬性與 DC；參考好感時加上好感的加值，沒到門檻時說會直接失敗 */
function checkLabel(c: StoryCheck) {
  const attrLabel = c.attrs && c.attrs.length >= 2 ? c.attrs.map((a) => attrName(a)).join('＋') : attrName(c.attr)
  const base = `${attrLabel}檢定・DC ${c.dc}`
  if (!c.affinity) return base
  const a = storyAffinity(s.value, c.affinity)
  if (a.blocked) return `${base}・${a.name}的好感 ${a.affinity}，不到 ${a.min}：會直接失敗`
  return `${base}・${a.name}的好感 ${a.bonus >= 0 ? '+' : ''}${a.bonus}`
}

function optionTagText(o: StoryOption, index: number): string {
  const parts: string[] = []
  if (o.combat) {
    const names = (o.combat.enemies ?? []).map(([id, k]) => `${enemies[id]?.name ?? id}${k > 1 ? `×${k}` : ''}`).join('、')
    parts.push(`⚔️ 直接開戰${names ? `：${names}` : ''}`)
  }
  if (o.check) {
    parts.push(checkLabel(o.check))
    if (o.fail?.combat) parts.push('失敗將開戰')
  }
  const cost = costLabel(index)
  if (cost) parts.push(cost)
  return parts.join('・')
}
/** 要付錢的任務點、選項：按鈕寫出金額（檢定寫成功或失敗時付） */
function costLabel(option?: number) {
  const c = storyCosts(props.n.node, option)
  const check = option === undefined ? props.n.node.kind === 'check' : !!props.n.node.options?.[option]?.check
  if (!c.success && !c.fail) return ''
  if (!check || c.success === c.fail) return `付 ${formatMoney(Math.max(c.success, c.fail))}`
  return [c.success ? `成功要付 ${formatMoney(c.success)}` : '', c.fail ? `失敗要付 ${formatMoney(c.fail)}` : ''].filter(Boolean).join('・')
}
/** 限定穿著還沒穿上時的說明（所有按鈕停用） */
const dress = computed(() => wearGate(s.value, props.n.node))
/** 錢不夠、或還沒穿上限定穿著時的說明（按鈕停用） */
function costGate(option?: number) {
  void s.value.money_cc
  return dress.value ?? storyCostGate(s.value, props.n.node, option)
}
// 已經死了、被制伏的角色不上場
const foes = computed(() => [
  ...(props.n.node.enemies ?? []).map(([id, k]) => `${enemies[id]?.name ?? id}${k > 1 ? `×${k}` : ''}`),
  ...(props.n.node.foes ?? []).filter((id) => npcFree(s.value, id)).map((id) => npcRecord(s.value, id)?.name ?? id),
].join('、'))
function attempt(option?: number) {
  void game.attemptStory(option === undefined ? props.n.ref : `${props.n.ref}:${option}`, text.value, parseUse(use.value))
  text.value = ''
  use.value = ''
}
function play(option?: number) {
  game.playStoryNode(props.n.ref, option, text.value.trim() || undefined)
  text.value = ''
}
function abandon() {
  if (confirm(`放棄特殊任務「${props.n.def.title}」？放棄後不能再接。`)) game.abandonStory(props.n.def.id)
}
</script>

<template>
  <div class="card" :class="{ prompt }">
    <div class="head-line">
      <span class="small muted">{{ n.def.title }}</span>
      <span v-if="dynamicMeta && projectedTier" class="chain-pill">
        動態任務鏈・檢定 {{ chainStats?.checksPassed ?? 0 }}勝/{{ chainStats?.checksFailed ?? 0 }}敗（上限 {{ dynamicMeta.maxFailures }} 敗）・目前{{ projectedTier.short }}
      </span>
    </div>
    <div><b>{{ n.node.title }}</b></div>
    <p v-if="n.node.text" class="small">{{ pcWords(s, n.node.text) }}</p>
    <details v-if="dynamicMeta?.debugCot && dynamicMeta.chainOfThought" class="cot-fold">
      <summary class="small">🧪 測試用：檢視此任務鏈的 AI 思維鏈（正常遊玩隱藏）</summary>
      <pre class="cot-pre">{{ dynamicMeta.chainOfThought }}</pre>
    </details>
    <p v-if="dress" class="small warn">{{ dress }}</p>
    <template v-if="n.node.kind === 'story'">
      <div class="row"><button class="small primary" :disabled="busy || !!costGate()" :title="costGate()" @click="play()">繼續<template v-if="costLabel()">（{{ costLabel() }}）</template></button></div>
      <p v-if="!dress && costGate()" class="small warn">{{ costGate() }}</p>
    </template>
    <template v-else-if="n.node.kind === 'combat'">
      <p class="small"><GameIcon name="sword" :size="13" class="foe" /> {{ foes || '對手已經不在了' }}</p>
      <div class="row"><button class="small primary" :disabled="busy || !!dress" :title="dress" @click="play()">{{ foes ? '開始戰鬥' : '繼續' }}</button></div>
    </template>
    <template v-else>
      <input v-model="text" class="grow" :placeholder="n.node.kind === 'check' ? '怎麼做（選填；AI 判定時參考）' : '補充你的做法（選填）'" />
      <AbilityPicker v-if="n.node.kind === 'check' || n.node.options?.some((o) => o.check)" v-model="use" />
      <div v-if="n.node.kind === 'check' && n.node.check" class="row">
        <button class="small primary" :disabled="busy || !!costGate()" :title="costGate()" @click="attempt()">嘗試（{{ checkLabel(n.node.check) }}<template v-if="costLabel()">・{{ costLabel() }}</template>）</button>
      </div>
      <p v-if="n.node.kind === 'check' && !dress && costGate()" class="small warn">{{ costGate() }}</p>
      <div v-else class="row">
        <template v-for="(o, i) in n.node.options ?? []" :key="i">
          <!-- 有好感、旗標條件的選項：條件成立才出現 -->
          <button
            v-if="optionOpen(s, n.node, i)" class="small" :class="{ primary: !o.check && !o.combat, danger: !!o.combat }" :disabled="busy || !!costGate(i)" :title="costGate(i)"
            @click="o.check ? attempt(i) : play(i)"
          >{{ pcWords(s, o.label) }}<template v-if="optionTagText(o, i)">（{{ optionTagText(o, i) }}）</template> <ContentTagChips :tags="o.tags" /></button>
        </template>
      </div>
      <p v-if="n.node.kind === 'choice' && !dress && (n.node.options ?? []).some((_, i) => optionOpen(s, n.node, i) && costGate(i))" class="small warn">身上只有 {{ formatMoney(s.money_cc) }}，付不起的選項不能選</p>
    </template>
    <div v-if="prompt" class="row later">
      <button v-if="!n.node.urgent" class="small" :disabled="busy" title="這次先略過，不記在日誌；離開這裡之後再來還會遇到" @click="game.waitStory(n.ref)">稍候</button>
      <button v-else class="small danger" :disabled="busy" title="任務線中斷，之後不能再接" @click="abandon">放棄任務</button>
    </div>
  </div>
</template>

<style scoped>
.card { border: 1px dashed var(--accent); border-radius: var(--radius); padding: 6px 8px; display: grid; gap: 4px; grid-template-columns: minmax(0, 1fr); }
.card.prompt { border: none; padding: 0; gap: 8px; }
.head-line { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px; }
.chain-pill {
  font-size: 0.7rem; padding: 1px 6px; border-radius: 999px; font-weight: 700;
  background: rgba(212, 165, 52, 0.16); border: 1px solid rgba(212, 165, 52, 0.48); color: var(--accent);
}
.cot-fold {
  padding: 5px 8px; border-radius: 6px; background: rgba(180, 140, 72, 0.1);
  border: 1px dashed rgba(180, 140, 72, 0.45);
}
.cot-fold summary { cursor: pointer; font-weight: 700; color: var(--accent); }
.cot-pre {
  margin: 6px 0 0; white-space: pre-wrap; word-break: break-word; font-family: inherit;
  font-size: 0.78rem; line-height: 1.55; max-height: 160px; overflow-y: auto;
}
.card p { margin: 0; line-height: 1.6; }
.foe { color: var(--danger); vertical-align: -2px; }
.warn { color: var(--danger); margin: 0; }
.row { display: flex; flex-wrap: wrap; gap: 6px; }
.later { justify-content: flex-end; }
.grow { width: 100%; }
</style>

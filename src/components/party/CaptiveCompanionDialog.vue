<script setup lang="ts">
import { computed, ref } from 'vue'
import { affinityStage } from '@/engine/character'
import {
  ENSLAVE_CAPTIVE_AFFINITY_DROP,
  PERSUADE_CAPTIVE_MIN_AFFINITY,
  VIOLATE_CAPTIVE_AFFINITY_DROP,
} from '@/engine/captives'
import { isEnslaved } from '@/engine/party'
import { useGame } from '@/stores/game'
import AppDialog from '@/components/AppDialog.vue'

const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'

const props = defineProps<{ memberId: string | null }>()
const emit = defineEmits<{ close: [] }>()
const game = useGame()
const message = ref('')
const member = computed(() => game.state?.party.find((m) => m.id === props.memberId && !m.isPlayer))
const busy = computed(() => !game.state || !!game.state.pendingAction || game.judging || !!game.state.pendingMark)
const affinity = computed(() => game.state?.relationships?.[props.memberId ?? '']?.affinity ?? member.value?.affinity ?? 0)
const canPersuade = computed(() => affinity.value >= PERSUADE_CAPTIVE_MIN_AFFINITY)
const playerEnslaved = computed(() => !!game.state && isEnslaved(game.state))

const leiaPortraitUrl = computed(() => {
  if (props.memberId !== 'npc_leia') return null
  const mood = affinity.value >= 15 ? 'smile' : affinity.value >= 0 ? 'neutral' : affinity.value <= -30 ? 'angry' : 'shy'
  return `${BASE}portraits/leia/${mood}.webp?v=3`
})

const history = computed(() => {
  const id = props.memberId
  if (!id || !game.state) return []
  return game.state.reports.filter((r) => r.others?.some((o) => o.id === id)).slice(-6).reverse()
})

function talk() {
  const id = props.memberId
  const text = message.value.trim().slice(0, 400)
  if (!id || !text || busy.value) return
  message.value = ''
  void game.perform({ kind: 'free', target: id, text })
}
function persuade() {
  if (!props.memberId || busy.value || !canPersuade.value) return
  game.persuadeCaptive(props.memberId)
}
function enslave() {
  if (!props.memberId || busy.value || playerEnslaved.value) return
  game.enslaveCaptive(props.memberId)
}
function violate() {
  if (!props.memberId || busy.value) return
  const text = message.value.trim().slice(0, 400)
  message.value = ''
  game.violateCaptive(props.memberId, text)
}
</script>

<template>
  <AppDialog :open="!!memberId && !!member" :title="member ? `處置隨隊俘虜・${member.name}` : '俘虜互動'" icon="💬" width="660px" stay @close="emit('close')">
    <div v-if="member" class="captive-dialog">
      <header class="cap-head">
        <div class="cap-ident">
          <div v-if="leiaPortraitUrl" class="cap-bust">
            <img :src="leiaPortraitUrl" :alt="member.name" />
          </div>
          <div class="cap-title">
            <strong>{{ member.name }}</strong>
            <small>隨隊俘虜・不可參戰（需透過下列方式決定她的去向）</small>
          </div>
        </div>
        <div class="aff-pill" :class="{ ok: canPersuade, low: !canPersuade }">
          <span>好感度</span>
          <b>{{ affinity }}</b>
          <small>{{ affinityStage(affinity) }}</small>
        </div>
      </header>

      <section class="history" aria-label="互動紀錄">
        <p v-if="!history.length" class="empty">她被五花大綁帶在隊伍裡，暫時無法參戰。你可以先透過「主動行動」和她交談提升好感，或直接處置。</p>
        <article v-for="entry in history" :key="entry.report_id" class="entry">
          <p v-if="entry.narration?.player_intent" class="intent">你：{{ entry.narration.player_intent }}</p>
          <p>{{ entry.outcome.summary }}</p>
          <small v-if="entry.changes.affinity?.length">好感變化：{{ entry.changes.affinity.map((a) => `${a.delta > 0 ? '+' : ''}${a.delta}`).join('、') }}</small>
        </article>
      </section>

      <form class="talk-form" @submit.prevent="talk">
        <textarea
          v-model="message"
          rows="3"
          maxlength="400"
          placeholder="寫下你的主動行動或想對她說的話（交給 AI 判定結果與好感變化；若點下方「侵犯」，這裡填的內容也會作為過程描述）"
          :disabled="busy"
        />
        <button type="submit" class="act-ai" :disabled="busy || !message.trim()">主動行動（交給 AI）</button>
      </form>

      <div class="choice-grid">
        <button
          type="button"
          class="choice-card persuade"
          :class="{ locked: !canPersuade }"
          :disabled="busy || !canPersuade"
          :title="canPersuade ? '好感度已達 0 以上，進行魅力 DC 15 說服檢定' : `需要好感度 ${PERSUADE_CAPTIVE_MIN_AFFINITY} 以上才能說服加入（目前 ${affinity}）`"
          @click="persuade"
        >
          <span class="c-title">說服加入隊伍（魅力 DC 15）</span>
          <span class="c-req" :class="{ met: canPersuade, unmet: !canPersuade }">
            {{ canPersuade
              ? `✓ 已達門檻（需好感度 ${PERSUADE_CAPTIVE_MIN_AFFINITY} 以上）`
              : `🔒 必須好感度 ${PERSUADE_CAPTIVE_MIN_AFFINITY} 以上（目前 ${affinity}，還差 ${PERSUADE_CAPTIVE_MIN_AFFINITY - affinity} 點）` }}
          </span>
          <small class="c-desc">成功後解除俘虜狀態，成為可參戰的自願隊友。</small>
        </button>

        <button
          type="button"
          class="choice-card danger"
          :disabled="busy || playerEnslaved"
          :title="playerEnslaved ? '你身上還有奴隸印記，無法擁有奴隸' : `無需好感度，但會大幅降低親密度（${ENSLAVE_CAPTIVE_AFFINITY_DROP}）`"
          @click="enslave"
        >
          <span class="c-title">強行刻印為奴隸</span>
          <span class="c-req warn">無需好感度・親密度大幅下降（{{ ENSLAVE_CAPTIVE_AFFINITY_DROP }}）</span>
          <small class="c-desc">{{ playerEnslaved ? '你自身處於奴隸契約下，暫時無法刻印他人。' : '刻上奴隸契約印記，強制轉為可驅使的奴隸隊員。' }}</small>
        </button>

        <button
          type="button"
          class="choice-card violate"
          :disabled="busy"
          :title="`無需好感度，對俘虜強行侵犯並記入冒險日誌（親密度 ${VIOLATE_CAPTIVE_AFFINITY_DROP}）`"
          @click="violate"
        >
          <span class="c-title">侵犯</span>
          <span class="c-req warn">無需好感度・親密度大幅下降（{{ VIOLATE_CAPTIVE_AFFINITY_DROP }}）</span>
          <small class="c-desc">趁其受縛無力反抗時強行佔有，記入冒險日誌並保留俘虜身分。</small>
        </button>
      </div>
    </div>
  </AppDialog>
</template>

<style scoped>
.captive-dialog { display: grid; gap: 14px; color: #332719; }
.cap-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding-bottom: 10px; border-bottom: 1px solid #b89a67; }
.cap-ident { display: flex; align-items: center; gap: 12px; min-width: 0; }
.cap-bust {
  width: 64px; height: 64px; flex: 0 0 64px; border-radius: 10px; overflow: hidden;
  background: radial-gradient(circle at 50% 35%, #3b2d24 0%, #1a1412 100%);
  border: 1.5px solid #b89452; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25);
}
.cap-bust img { width: 100%; height: 100%; object-fit: cover; object-position: 50% 10%; display: block; }
.cap-title { display: grid; gap: 3px; }
.cap-title strong { font-size: 1.15rem; }
.cap-title small, .entry small { color: #78674e; }
.aff-pill {
  display: inline-flex; align-items: baseline; gap: 5px; padding: 6px 11px; border-radius: 999px;
  font-variant-numeric: tabular-nums; border: 1px solid #b89a67; background: #f8efd8; color: #7c5624; white-space: nowrap;
}
.aff-pill.ok { border-color: #5b8c5a; background: #e8f4e6; color: #2b5e2e; }
.aff-pill.low { border-color: #b46a55; background: #fae8e2; color: #843424; }
.aff-pill b { font-size: 1.05rem; }
.aff-pill small { font-size: 0.78rem; opacity: 0.85; }
.history { display: grid; gap: 8px; max-height: 220px; overflow: auto; }
.empty { margin: 0; color: #78674e; font-size: 0.92rem; }
.entry { padding: 9px 11px; border: 1px solid #d4c19b; border-radius: 8px; background: #fff9e9a8; }
.entry p { margin: 0 0 4px; white-space: pre-wrap; }
.entry .intent { color: #72552e; font-weight: 700; }
.talk-form { display: grid; grid-template-columns: 1fr auto; align-items: end; gap: 8px; }
textarea { resize: vertical; min-width: 0; padding: 9px; border: 1px solid #a78a5c; border-radius: 7px; background: #fffaf0; color: inherit; font: inherit; }
button { border: 1px solid #8e6b38; border-radius: 8px; padding: 9px 13px; color: #382814; background: #ead7aa; font: inherit; cursor: pointer; transition: filter 0.14s ease, transform 0.12s ease; }
button:hover:not(:disabled) { filter: brightness(1.04); }
button:disabled { opacity: 0.58; cursor: not-allowed; }
.act-ai { background: #dcebd9; border-color: #5f8c60; color: #224626; font-weight: 700; }
.choice-grid { display: grid; gap: 9px; }
.choice-card {
  display: grid; gap: 3px; text-align: left; padding: 10px 13px;
}
.choice-card .c-title { font-weight: 700; font-size: 0.96rem; }
.choice-card .c-req { font-size: 0.8rem; font-weight: 700; }
.choice-card .c-req.met { color: #2b6b32; }
.choice-card .c-req.unmet { color: #a13422; }
.choice-card .c-req.warn { color: #8d2f22; }
.choice-card .c-desc { color: #67553e; font-size: 0.82rem; }
.choice-card.persuade { background: #f3ead0; border-color: #a6864c; }
.choice-card.persuade.locked { background: #ede6da; border-color: #b8aa96; }
.choice-card.danger { border-color: #9b5947; color: #5f2218; background: #f2d7cd; }
.choice-card.violate { border-color: #92435e; color: #5a1c34; background: #f3d2de; }
@media (max-width: 520px) { .talk-form { grid-template-columns: 1fr; } .cap-head { flex-direction: column; align-items: flex-start; } }
</style>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { useGame } from '@/stores/game'
import {
  canMarry,
  MARRIAGE_AFFINITY_THRESHOLD,
  marriageCandidates,
  spousesOf,
  TEMPLE_WEDDING_FEE_CC,
  type WeddingVenue,
} from '@/engine/marriage'
import { isLover } from '@/engine/campEvents'
import { locationById } from '@/engine/data'
import { formatMoney } from '@/engine/money'

const props = defineProps<{ venue: Exclude<WeddingVenue, 'companion'> }>()
const game = useGame()
const s = computed(() => game.state!)

const spouses = computed(() => spousesOf(s.value))
const readyCandidates = computed(() => marriageCandidates(s.value))

/** 其他已成為戀人或同隊但暫未滿足結婚條件的對象（方便玩家查看還差什麼） */
const upcomingCandidates = computed(() => {
  const readyIds = new Set(readyCandidates.value.map((c) => c.id))
  const seen = new Set<string>()
  const out: { id: string; name: string; affinity: number; reason: string; isLover: boolean }[] = []

  const consider = (id: string, fallbackName: string) => {
    if (readyIds.has(id) || seen.has(id)) return
    const check = canMarry(s.value, id)
    if (check.ok || check.reason === '你們已經結為配偶了') return
    seen.add(id)
    const rel = s.value.relationships?.[id]
    const lover = isLover(s.value, id)
    const inParty = s.value.party.some((m) => m.id === id && !m.isPlayer)
    if (!lover && !inParty) return
    out.push({
      id,
      name: rel?.name || fallbackName,
      affinity: rel?.affinity ?? 0,
      reason: check.reason || '尚未滿足條件',
      isLover: lover,
    })
  }

  for (const m of s.value.party) {
    if (!m.isPlayer) consider(m.id, m.name)
  }
  for (const [id, rel] of Object.entries(s.value.relationships ?? {})) {
    if (rel.romance === 'lover') consider(id, rel.name || id)
  }
  return out.sort((a, b) => Number(b.isLover) - Number(a.isLover) || b.affinity - a.affinity)
})

const vows = reactive<Record<string, string>>({})
const justMarried = ref('')

const fee = computed(() => (props.venue === 'temple' ? TEMPLE_WEDDING_FEE_CC : 0))
const venueLabel = computed(() => (props.venue === 'temple' ? '神殿婚禮' : '家宴婚禮'))
const venueDesc = computed(() =>
  props.venue === 'temple'
    ? `在神官見證與鐘聲下舉辦正式婚禮（費用 ${formatMoney(TEMPLE_WEDDING_FEE_CC)}），與親密度 ≥ ${MARRIAGE_AFFINITY_THRESHOLD} 的戀人結為配偶，雙方獲得「新婚祝福」（檢定 +2）。`
    : `在自己的家裡與親密度 ≥ ${MARRIAGE_AFFINITY_THRESHOLD} 的戀人免費舉辦溫馨家宴婚禮，正式結為配偶並獲得「新婚祝福」（檢定 +2）。`,
)

function placeName(locId: string): string {
  try {
    return locationById(locId).name
  } catch {
    return locId
  }
}

function submitWedding(npcId: string, name: string) {
  if (fee.value > 0 && s.value.money_cc < fee.value) return
  const vow = (vows[npcId] ?? '').trim()
  const ok = confirm(
    fee.value > 0
      ? `確定花費 ${formatMoney(fee.value)} 與 ${name} 舉辦神殿婚禮、正式結為配偶？`
      : `確定在家中與 ${name} 舉辦溫馨家宴婚禮、正式結為配偶？`,
  )
  if (!ok) return
  game.marryCompanion(npcId, props.venue, vow || undefined)
  vows[npcId] = ''
  justMarried.value = `💍 恭喜！你與 ${name} 已正式結為配偶！`
}
</script>

<template>
  <div class="wedding small">
    <p class="muted">{{ venueDesc }}</p>
    <p v-if="justMarried" class="banner">{{ justMarried }}</p>

    <div v-if="spouses.length" class="block">
      <h4 class="sub">💍 已結為配偶（{{ spouses.length }}）</h4>
      <ul class="plain list">
        <li v-for="sp in spouses" :key="sp.id" class="card spouse-card">
          <div class="row-top">
            <strong>💍 {{ sp.name }}</strong>
            <span class="muted">
              親密度 {{ sp.affinity }}
              <template v-if="sp.record">・第 {{ sp.record.day }} 天於{{ placeName(sp.record.location) }}完婚</template>
            </span>
          </div>
          <p v-if="sp.record?.vow" class="vow-quote">「{{ sp.record.vow }}」</p>
        </li>
      </ul>
    </div>

    <div class="block">
      <h4 class="sub">✨ 可以舉辦{{ venueLabel }}的戀人</h4>
      <ul v-if="readyCandidates.length" class="plain list">
        <li v-for="c in readyCandidates" :key="c.id" class="card">
          <div class="row-top">
            <span>
              <strong>♥ {{ c.name }}</strong>
              <span class="muted">（親密度 {{ c.affinity }}{{ c.inParty ? '・在隊伍中' : '' }}）</span>
            </span>
            <button
              class="small primary"
              :disabled="fee > 0 && s.money_cc < fee"
              :title="fee > 0 && s.money_cc < fee ? `錢不夠（需要 ${formatMoney(fee)}）` : ''"
              @click="submitWedding(c.id, c.name)"
            >
              💍 結為配偶<template v-if="fee > 0">（{{ formatMoney(fee) }}）</template><template v-else>（免費）</template>
            </button>
          </div>
          <input
            v-model="vows[c.id]"
            type="text"
            maxlength="120"
            class="vow-input"
            :placeholder="`可選：寫下你想對 ${c.name} 許下的婚禮誓言…`"
          />
        </li>
      </ul>
      <p v-else class="muted">目前沒有尚未完婚且滿足條件（已成為戀人、親密度 ≥ {{ MARRIAGE_AFFINITY_THRESHOLD }}）的對象。</p>
    </div>

    <div v-if="upcomingCandidates.length" class="block">
      <h4 class="sub">⏳ 尚待達成條件的夥伴／戀人</h4>
      <ul class="plain list">
        <li v-for="u in upcomingCandidates" :key="u.id" class="row-top muted">
          <span>{{ u.isLover ? '♥' : '•' }} {{ u.name }}（親密度 {{ u.affinity }}）</span>
          <span>{{ u.reason }}</span>
        </li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.wedding { display: grid; gap: 10px; }
.wedding p, .wedding ul, .wedding h4 { margin: 0; }
.block { display: grid; gap: 6px; }
.sub { font-size: 0.92em; color: var(--accent); }
.list { display: grid; gap: 6px; }
.card {
  display: grid;
  gap: 6px;
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.03);
}
.spouse-card {
  border-color: rgba(232, 185, 84, 0.45);
  background: rgba(232, 185, 84, 0.06);
}
.row-top {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  justify-content: space-between;
}
.vow-input { width: 100%; box-sizing: border-box; }
.vow-quote { font-style: italic; opacity: 0.9; }
.banner {
  padding: 6px 10px;
  border-radius: 6px;
  border: 1px solid rgba(232, 185, 84, 0.55);
  background: rgba(232, 185, 84, 0.14);
  color: var(--fg);
  font-weight: 600;
}
</style>

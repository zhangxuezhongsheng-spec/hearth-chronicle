<script setup lang="ts">
import { computed, ref } from 'vue'
import { className, skillTrackRules } from '@/engine/data'
import { formatMoney } from '@/engine/money'
import { isNoncombatant } from '@/engine/party'
import { mentorCatalogFor, mentorsAtSpot } from '@/engine/skillTracks'
import { useGame } from '@/stores/game'

const props = withDefaults(defineProps<{ spot?: string }>(), { spot: 'guild' })

const game = useGame()
const s = computed(() => game.state!)
const members = computed(() => s.value.party.filter((m) => !isNoncombatant(m) && !m.nonCombatant))
const selectedMemberId = ref(members.value[0]?.id ?? 'pc')
const member = computed(() => members.value.find((m) => m.id === selectedMemberId.value) ?? members.value[0])

const schools = computed(() => mentorsAtSpot(props.spot))
const selectedSchoolId = ref<string>('all')

const QUALITY_NAME: Record<string, string> = {
  common: '普通', uncommon: '精良', rare: '稀有', epic: '史詩', legendary: '傳說', mythic: '神話',
}

const offers = computed(() => {
  if (!member.value) return []
  const allowedIds = new Set(schools.value.map((x) => x.id))
  const list = mentorCatalogFor(s.value, member.value, selectedSchoolId.value === 'all' ? undefined : selectedSchoolId.value)
  return list.filter((o) => allowedIds.has(o.school.id))
})

function learn(abilityId: string, schoolName: string) {
  if (!member.value) return
  void game.learnFromMentor(member.value.id, abilityId, schoolName)
}
</script>

<template>
  <div v-if="member" class="mentor-panel">
    <p class="muted small intro">
      10 級之後升級不再贈送技能，中高階戰技與高環法術需向城鎮導師潛心求學（每次耗時 {{ skillTrackRules.tracks.mentor_hours }} 小時）。
      副職業亦可向導師修習最高至<b>史詩（epic）</b>品質的能力；傳說與神話能力為主職業專屬。
    </p>

    <div v-if="members.length > 1" class="tabs">
      <button
        v-for="m in members"
        :key="m.id"
        class="small"
        :class="{ primary: m.id === member.id }"
        @click="selectedMemberId = m.id"
      >
        {{ m.name }}（{{ className(m.class) }}<template v-if="m.activeSubClass"> / {{ className(m.activeSubClass) }}</template>・Lv.{{ m.level }}）
      </button>
    </div>

    <div v-if="schools.length > 1" class="tabs">
      <button class="small" :class="{ primary: selectedSchoolId === 'all' }" @click="selectedSchoolId = 'all'">全部導師</button>
      <button
        v-for="sc in schools"
        :key="sc.id"
        class="small"
        :class="{ primary: selectedSchoolId === sc.id }"
        :title="sc.desc"
        @click="selectedSchoolId = sc.id"
      >
        {{ sc.name }}
      </button>
    </div>

    <div v-if="!offers.length" class="muted small empty">
      此處導師暫無適合 {{ member.name }} 目前主／副職業的高階傳授課程。
    </div>

    <div v-else class="list">
      <article v-for="o in offers" :key="o.ability.id" class="row-card" :class="[`q-${o.quality}`, { learned: o.learned }]">
        <header class="head">
          <div class="title">
            <b>{{ o.ability.name }}</b>
            <span class="tag">{{ QUALITY_NAME[o.quality] ?? o.quality }}</span>
            <span class="tag" :class="o.via === 'main' ? 'main' : 'sub'">{{ o.via === 'main' ? '主職' : '副職' }}</span>
            <span class="small muted">
              {{ o.ability.type === 'spell' ? `${o.ability.circle} 環法術` : `Lv.${o.ability.unlock ?? 1} 戰技` }}・{{ o.school.name }}
            </span>
          </div>
          <div class="action">
            <span v-if="o.learned" class="small muted">已習得</span>
            <button
              v-else
              class="small"
              :class="{ primary: !o.blocked }"
              :disabled="!!o.blocked"
              :title="o.blocked ?? `支付 ${formatMoney(o.cost)} 學習`"
              @click="learn(o.ability.id, o.school.name)"
            >
              {{ o.blocked ? o.blocked : `求學（${formatMoney(o.cost)}）` }}
            </button>
          </div>
        </header>
        <p class="small desc">{{ o.ability.desc }}</p>
      </article>
    </div>
  </div>
</template>

<style scoped>
.mentor-panel { display: grid; gap: 10px; }
.intro { margin: 0; line-height: 1.5; }
.tabs { display: flex; flex-wrap: wrap; gap: 6px; }
.empty { padding: 12px 0; }
.list { display: grid; gap: 8px; max-height: 54vh; overflow-y: auto; padding-right: 2px; }
.row-card {
  border: 1px solid var(--border); border-radius: var(--radius);
  padding: 8px 10px; display: grid; gap: 4px; background: var(--surface-2, rgba(255,255,255,0.03));
}
.row-card.learned { opacity: 0.65; }
.head { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
.title { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.tag.main { border-color: var(--accent); color: var(--accent); }
.tag.sub { border-color: #7dc4ff; color: #b7dfff; }
.desc { margin: 0; line-height: 1.45; }
</style>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { abilities, classDef, className, classPassiveDef, combatClasses, subClassRules } from '@/engine/data'
import { formatMoney } from '@/engine/money'
import { isNoncombatant } from '@/engine/party'
import { subClassMasteryLabel, unlockSubClassBlocked } from '@/engine/subclasses'
import { useGame } from '@/stores/game'

const game = useGame()
const s = computed(() => game.state!)
const members = computed(() => s.value.party.filter((m) => !isNoncombatant(m) && !m.nonCombatant))
const selectedId = ref(members.value[0]?.id ?? 'pc')
const member = computed(() => members.value.find((m) => m.id === selectedId.value) ?? members.value[0])

const allClassEntries = computed(() =>
  Object.entries(combatClasses)
    .filter(([id]) => !!classPassiveDef(id))
    .map(([id, def]) => {
      const m = member.value
      const isMain = m?.class === id
      const unlocked = !!m?.unlockedSubClasses?.includes(id)
      const active = m?.activeSubClass === id
      const blocked = m ? unlockSubClassBlocked(s.value, m.id, id) : '無法選擇'
      const mastery = m?.subClassMastery?.[id] ?? 0
      const passive = classPassiveDef(id)!
      const startNames = (def.start ?? []).map((abId) => abilities[abId]?.name).filter(Boolean)
      return { id, def, isMain, unlocked, active, blocked, mastery, passive, startNames }
    }),
)

function unlock(classId: string) {
  if (!member.value) return
  void game.unlockSubClass(member.value.id, classId, { source: '公會導師指導' })
}

function equip(classId: string | null) {
  if (!member.value) return
  void game.equipSubClass(member.value.id, classId)
}
</script>

<template>
  <div v-if="member" class="subclass-panel">
    <p class="muted small intro">
      每位戰鬥成員天生啟動主職業本命核心被動；達 <b>Lv.{{ subClassRules.min_level }}</b> 後可向導師支付
      <b>{{ formatMoney(subClassRules.unlock_cost_cc) }}</b> 拜師解鎖副職業，自動習得其基礎入門技能並開啟對應核心機制被動。
      同時僅可裝備 <b>1</b> 個生效副職（非戰鬥狀態於角色詳情或此處隨時切換）；副職業技能最高限史詩（epic），傳說／神話為主職專屬。
    </p>

    <div v-if="members.length > 1" class="member-tabs">
      <button
        v-for="m in members"
        :key="m.id"
        class="small"
        :class="{ primary: m.id === member.id }"
        @click="selectedId = m.id"
      >
        {{ m.name }}（{{ className(m.class) }} Lv.{{ m.level }}）
      </button>
    </div>

    <div class="current-summary small">
      <span>主職業：<b>{{ classDef(member.class).emoji }} {{ className(member.class) }}</b>【{{ classPassiveDef(member.class)?.name }}】</span>
      <span>・</span>
      <span>
        當前副職：
        <template v-if="member.activeSubClass">
          <b>{{ classDef(member.activeSubClass).emoji }} {{ className(member.activeSubClass) }}</b>【{{ classPassiveDef(member.activeSubClass)?.name }}】
          <button class="small ghost" :disabled="!!s.combat" @click="equip(null)">卸下</button>
        </template>
        <span v-else class="muted">未裝備</span>
      </span>
    </div>

    <div class="cards">
      <article
        v-for="item in allClassEntries"
        :key="item.id"
        class="card"
        :class="{ main: item.isMain, active: item.active, unlocked: item.unlocked }"
      >
        <header class="card-head">
          <div class="title">
            <span class="emoji">{{ item.def.emoji }}</span>
            <b>{{ item.def.name }}</b>
            <span class="passive-tag">【{{ item.passive.name }}】</span>
          </div>
          <div class="actions">
            <span v-if="item.isMain" class="pill main">主職業</span>
            <template v-else-if="item.unlocked">
              <span class="pill mastery">{{ subClassMasteryLabel(item.mastery) }} {{ item.mastery }}/{{ subClassRules.mastery_max }}</span>
              <button v-if="item.active" class="small ghost" :disabled="!!s.combat" @click="equip(null)">生效中（卸下）</button>
              <button v-else class="small primary" :disabled="!!s.combat" @click="equip(item.id)">切換生效</button>
            </template>
            <button
              v-else
              class="small"
              :class="{ primary: !item.blocked }"
              :disabled="!!item.blocked"
              :title="item.blocked ?? `支付 ${formatMoney(subClassRules.unlock_cost_cc)} 拜師解鎖`"
              @click="unlock(item.id)"
            >
              {{ item.blocked ? item.blocked : `拜師解鎖（${formatMoney(subClassRules.unlock_cost_cc)}）` }}
            </button>
          </div>
        </header>
        <p class="small desc">{{ item.passive.desc }}</p>
        <div v-if="!item.isMain && item.startNames.length" class="small muted skills">
          解鎖附贈基礎能力：{{ item.startNames.join('、') }}
        </div>
      </article>
    </div>
  </div>
</template>

<style scoped>
.subclass-panel { display: grid; gap: 10px; }
.intro { margin: 0; line-height: 1.5; }
.member-tabs { display: flex; flex-wrap: wrap; gap: 6px; }
.current-summary {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
  padding: 6px 10px; border: 1px dashed var(--accent); border-radius: var(--radius);
}
.cards { display: grid; gap: 8px; max-height: 56vh; overflow-y: auto; padding-right: 2px; }
.card {
  border: 1px solid var(--border); border-radius: var(--radius);
  padding: 8px 10px; display: grid; gap: 4px; background: var(--surface-2, rgba(255,255,255,0.03));
}
.card.active { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent) inset; }
.card.main { opacity: 0.9; border-style: dashed; }
.card-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
.title { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.emoji { font-size: 16px; }
.passive-tag { color: var(--accent); font-size: 0.9em; }
.actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.pill { font-size: 0.78em; padding: 2px 6px; border-radius: 999px; border: 1px solid var(--border); }
.pill.main { border-color: var(--accent); color: var(--accent); }
.pill.mastery { color: var(--muted); }
.desc { margin: 0; line-height: 1.45; }
.skills { font-size: 0.85em; }
</style>

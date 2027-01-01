<script setup lang="ts">
import { computed } from 'vue'
import { useGame } from '@/stores/game'
import GameIcon from '../ui/GameIcon.vue'
import { sinkPending } from '@/engine/xpSinks'
import { className, progression } from '@/engine/data'
import { listSubclassesForClass, needsSubclassChoice } from '@/engine/subclasses'

// 升級：能力三選一、屬性點與 Lv.3 5E 職業分支覺醒入口
const props = defineProps<{ id: string }>()
const emit = defineEmits<{
  'open-party': [member: string]
  'open-subclass': [member: string]
}>()
const game = useGame()
const m = computed(() => game.state?.party.find((x) => x.id === props.id))
const inCombat = computed(() => !!game.state?.combat)
// 用經驗換來的（鑽研技能、苦練屬性）和升級給的分開寫
const sink = computed(() => (m.value ? sinkPending(m.value) : { ability: 0, attr: 0 }))
const lvAbility = computed(() => (m.value?.pendingAbilityChoices?.length ?? 0) - sink.value.ability)
// 神殿洗點退回來的點（respec.ts）分開寫，不寫成升級
const respec = computed(() => Math.min(m.value?.respecPoints ?? 0, Math.max(0, (m.value?.attrPoints ?? 0) - sink.value.attr)))
const lvAttr = computed(() => Math.max(0, m.value?.attrPoints ?? 0) - sink.value.attr - respec.value)
const canAwaken = computed(() => (m.value ? needsSubclassChoice(m.value) : false))
const branches = computed(() => (m.value ? listSubclassesForClass(m.value.class) : []))
const hasOtherPending = computed(() => (m.value?.pendingAbilityChoices?.length ?? 0) > 0 || (m.value?.attrPoints ?? 0) > 0)
const fromLevel = computed(() => lvAbility.value > 0 || lvAttr.value > 0 || canAwaken.value)
const names = progression.xp_sinks
</script>

<template>
  <section v-if="m" class="panel level-up">
    <h3 class="title">
      <GameIcon name="sparkles" :size="16" />
      {{ fromLevel ? `${m.name}升到 Lv.${m.level}` : respec > 0 ? `${m.name}在神殿洗點` : `${m.name}用經驗換來的成長` }}
    </h3>

    <div v-if="canAwaken" class="subclass-callout">
      <div class="sc-head">
        <span class="sc-badge">🌟 Lv.3 職業分支覺醒</span>
        <b>{{ m.name }} 已可為【{{ className(m.class) }}】覺醒專屬子職業！</b>
      </div>
      <div v-if="branches.length" class="sc-branches">
        <div v-for="sub in branches" :key="sub.id" class="sc-branch-chip">
          <span class="sc-emoji">{{ sub.emoji }}</span>
          <div class="sc-branch-text">
            <b>{{ sub.name }}</b>
            <span class="small muted">{{ sub.role }}</span>
          </div>
        </div>
      </div>
      <p class="small muted sc-hint">
        免費擇一覺醒，立即解鎖已達等級的里程碑被動與專屬招牌能力（日後亦可於城鎮轉修）。
      </p>
      <div class="sc-actions">
        <button class="small primary awaken-cta" :disabled="inCombat" @click="emit('open-subclass', m.id)">
          ✨ 立即覺醒子職業
        </button>
        <span v-if="inCombat" class="small muted">戰鬥中無法覺醒，請於戰後開啟</span>
      </div>
    </div>

    <p v-if="hasOtherPending" class="small">
      <template v-if="lvAbility > 0">有 {{ lvAbility }} 項能力要從三個選項裡挑一個。</template>
      <template v-if="lvAttr > 0">還有 {{ lvAttr }} 點屬性可以分配。</template>
      <template v-if="respec > 0">{{ m.name }}在神殿洗點，還有 {{ respec }} 點屬性可以分配。</template>
      <template v-if="sink.ability">{{ names.ability.name }}：有 {{ sink.ability }} 項新技能要從三個選項裡挑一個。</template>
      <template v-if="sink.attr">{{ names.attr.name }}：有 {{ sink.attr }} 點屬性可以分配。</template>
    </p>
    <div v-if="hasOtherPending" class="row">
      <button class="small primary" @click="emit('open-party', m.id)">到角色詳情選擇</button>
    </div>
  </section>
</template>

<style scoped>
.level-up { display: grid; gap: 10px; }
.level-up h3, .level-up p { margin: 0; }
.title { display: flex; align-items: center; gap: 6px; }
.title :deep(.game-icon) { color: var(--accent); }
.subclass-callout {
  display: grid; gap: 8px; padding: 12px 14px; border-radius: var(--radius);
  background: linear-gradient(135deg, rgba(255, 243, 207, 0.92), rgba(238, 211, 152, 0.72));
  border: 1.5px solid #b8893b;
  box-shadow: inset 0 1px 0 rgba(255, 252, 240, 0.8), 0 3px 10px rgba(122, 74, 16, 0.14);
  color: #3a230b;
}
.sc-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.sc-badge {
  display: inline-flex; align-items: center; padding: 2px 8px; border-radius: 999px;
  font-size: 0.78rem; font-weight: 800;
  background: linear-gradient(180deg, #b85e19, #863810); color: #fff6de;
  border: 1px solid #f0c46b;
}
.sc-branches { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 8px; }
.sc-branch-chip {
  display: flex; align-items: center; gap: 8px; padding: 6px 10px; border-radius: 6px;
  background: rgba(255, 250, 236, 0.82); border: 1px solid rgba(184, 137, 59, 0.55);
}
.sc-emoji { font-size: 1.25rem; line-height: 1; }
.sc-branch-text { display: grid; gap: 1px; min-width: 0; }
.sc-branch-text b { color: #542d09; font-size: 0.92rem; }
.sc-hint { color: #5c3e1d; line-height: 1.45; }
.sc-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.awaken-cta {
  font-weight: 800; padding: 6px 14px; min-height: 36px;
  background: linear-gradient(180deg, #c66a22, #8e3816); color: #fff7e2;
  border: 1px solid #f0c46b;
}
.awaken-cta:hover:not(:disabled) { filter: brightness(1.08); }
</style>

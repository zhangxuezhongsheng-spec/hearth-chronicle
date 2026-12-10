<script setup lang="ts">
import { computed } from 'vue'
import { effectiveLustMax, type Combatant } from '@/engine/combat'

const props = defineProps<{ combatant: Combatant }>()
const max = computed(() => props.combatant.lustMax ? effectiveLustMax(props.combatant) : 0)
const value = computed(() => props.combatant.lust ?? 0)
const width = computed(() => `${max.value > 0 ? Math.min(100, Math.max(0, value.value / max.value * 100)) : 0}%`)
</script>

<template>
  <div v-if="max > 0" class="lust-row" :title="`慾望 ${value}/${max}`">
    <span>慾望</span><span class="track"><span :style="{ width }" /></span><span>{{ value }}/{{ max }}</span>
  </div>
</template>

<style scoped>
.lust-row { display: flex; align-items: center; gap: 5px; color: #e0508f; font-size: var(--fs-xs); font-variant-numeric: tabular-nums; }
.track { flex: 1; height: 5px; overflow: hidden; border-radius: 3px; background: var(--border); }
.track > span { display: block; height: 100%; background: linear-gradient(180deg, #ff9ccb, #e0508f 50%, #9a2a5c); }
</style>

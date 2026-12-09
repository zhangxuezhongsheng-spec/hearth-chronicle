<script setup lang="ts">
import { computed, onMounted, watch } from 'vue'
import { genderDef } from '@/engine/data'
import { npcRecord } from '@/engine/npcs'
import { resolvePoolPortrait } from '@/engine/portraitPool'
import { useGame } from '@/stores/game'
import { portraitKey, resolveBuiltinPortrait, usePortraits } from '@/stores/portraits'

// 小頭像：有自訂／固定 NPC 形象圖時優先顯示，其次自動顯示通用職業立繪池的「頭部特寫頭像」，都沒有時顯示姓氏印章
const props = withDefaults(defineProps<{ id: string; size?: number }>(), { size: 44 })
const game = useGame()
const portraits = usePortraits()
const key = computed(() => (game.state ? portraitKey(game.state, props.id) : ''))
const customOrBuiltinUrl = computed(() => {
  if (!key.value) return null
  if (portraits.records[key.value]) return portraits.urls[key.value] ?? null
  return resolveBuiltinPortrait(props.id, { state: game.state, area: game.area }) ?? portraits.urls[key.value] ?? null
})
const pool = computed(() => (customOrBuiltinUrl.value ? undefined : resolvePoolPortrait(game.state, props.id)))
const url = computed(() => customOrBuiltinUrl.value || pool.value?.avatar || null)
const isPoolHead = computed(() => !customOrBuiltinUrl.value && !!pool.value?.avatar)
const who = computed(() => {
  const s = game.state
  if (!s) return undefined
  return s.party.find((m) => m.id === props.id) ?? npcRecord(s, props.id)
})
const glyph = computed(() => [...(who.value?.name ?? '?')][0])
const color = computed(() => genderDef(who.value?.gender)?.color ?? 'var(--accent)')

onMounted(() => key.value && void portraits.load(key.value))
watch(key, (k) => k && void portraits.load(k))
</script>

<template>
  <span class="avatar" :class="{ 'has-pool': isPoolHead }" :style="{ width: `${size}px`, height: `${size}px`, '--seal': color }">
    <img v-if="url" :src="url" :class="{ 'pool-head': isPoolHead }" alt="" />
    <span v-else class="seal" :style="{ fontSize: `${Math.round(size * 0.48)}px` }">{{ glyph }}</span>
  </span>
</template>

<style scoped>
.avatar {
  display: grid; place-items: center; flex: none; overflow: hidden;
  border: 1px solid #000; box-shadow: 0 0 0 1px var(--gold-lo);
  background: radial-gradient(circle at 50% 35%, #4a3a2a, #1d1610);
}
.avatar.has-pool { background: #f8f3eb; }
.avatar img { width: 100%; height: 100%; object-fit: cover; object-position: top; }
.avatar img.pool-head { object-position: center; }
.seal { font-weight: 800; color: var(--seal); text-shadow: 0 1px 0 #000, 0 0 8px color-mix(in srgb, var(--seal) 40%, transparent); line-height: 1; }
</style>

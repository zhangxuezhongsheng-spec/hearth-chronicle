<script setup lang="ts">
import LeiaDefeatCutscene from './LeiaDefeatCutscene.vue'

const emit = defineEmits<{ done: [] }>()
</script>

<template>
  <LeiaDefeatCutscene mode="assembly" @done="emit('done')" />
</template>

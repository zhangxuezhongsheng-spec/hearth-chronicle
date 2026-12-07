<script setup lang="ts">
import { inject, onBeforeUnmount, shallowRef, watch } from 'vue'
import { combatProjectionKey, type StandeeHandle } from './combatProjection'

const props = withDefaults(defineProps<{
  enabled: boolean
  kind: 'unit' | 'obstacle'
  x: number
  y: number
  width: number
  height: number
}>(), { enabled: true })
const projection = inject(combatProjectionKey, shallowRef(null))
const handle = shallowRef<StandeeHandle | null>(null)
function update() {
  handle.value?.update({ x: props.x, y: props.y, width: props.width, height: props.height })
}
function dispose() {
  handle.value?.dispose()
  handle.value = null
}
watch([() => props.enabled, () => projection.value], () => {
  dispose()
  if (props.enabled && projection.value) {
    handle.value = projection.value.createStandee(props.kind)
    update()
  }
}, { immediate: true, flush: 'post' })
watch(() => props.kind, () => {
  dispose()
  if (props.enabled && projection.value) {
    handle.value = projection.value.createStandee(props.kind)
    update()
  }
}, { flush: 'post' })
watch(() => [props.x, props.y, props.width, props.height], update, { flush: 'sync' })
onBeforeUnmount(dispose)
</script>

<template>
  <Teleport v-if="enabled && handle" :to="handle.element">
    <div class="standee-content"><slot /></div>
  </Teleport>
  <slot v-else-if="!enabled" />
</template>

<style scoped>
.standee-content {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  box-sizing: border-box;
}
</style>

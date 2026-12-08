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
  /** 放地上當殘留物的立牌（屍體等）：整層穿透點擊，讓底下的格子正常選取；只有救治模式才打開 */
  passThrough?: boolean
}>(), { enabled: true, passThrough: false })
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
    handle.value.setPassThrough?.(props.passThrough)
    update()
  }
}, { immediate: true, flush: 'post' })
watch(() => props.passThrough, (v) => {
  handle.value?.setPassThrough?.(v)
}, { flush: 'post' })
watch(() => props.kind, () => {
  dispose()
  if (props.enabled && projection.value) {
    handle.value = projection.value.createStandee(props.kind)
    handle.value.setPassThrough?.(props.passThrough)
    update()
  }
}, { flush: 'post' })
watch(() => [props.x, props.y, props.width, props.height], update, { flush: 'sync' })
onBeforeUnmount(dispose)
</script>

<template>
  <Teleport v-if="enabled && handle" :to="handle.element">
    <div class="standee-content" :class="{ 'pass-through': props.passThrough }"><slot /></div>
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
/* 屍體等殘留物：整個立牌容器不接任何滑鼠事件，點擊直接落到下面的格子 */
.standee-content.pass-through {
  pointer-events: none;
}
</style>

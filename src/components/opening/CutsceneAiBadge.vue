<script setup lang="ts">
defineProps<{
  visible: boolean
  elapsedMs: number
}>()
const emit = defineEmits<{ retry: []; skip: [] }>()
</script>

<template>
  <transition name="cutscene-ai-fade">
    <div v-if="visible" class="cutscene-ai-badge" role="status">
      <span class="ic">⏳</span>
      <span class="msg">AI 正在寫這段過場… 已等 {{ Math.max(1, Math.floor(elapsedMs / 1000)) }} 秒還沒動靜</span>
      <button type="button" class="act" @click="emit('retry')">重新生成</button>
      <button type="button" class="act ghost" @click="emit('skip')">改用預設台詞</button>
    </div>
  </transition>
</template>

<style scoped>
.cutscene-ai-badge {
  position: fixed;
  left: 50%;
  bottom: 26px;
  transform: translateX(-50%);
  z-index: 70;
  display: flex;
  align-items: center;
  gap: 10px;
  max-width: min(92vw, 720px);
  padding: 10px 14px;
  border-radius: 999px;
  border: 1px solid rgba(217, 180, 94, 0.55);
  background: rgba(18, 14, 10, 0.92);
  color: #efe3c8;
  font-size: 13px;
  line-height: 1.4;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45);
  backdrop-filter: blur(6px);
}
.ic {
  flex: none;
}
.msg {
  flex: 1;
  min-width: 0;
}
.act {
  flex: none;
  cursor: pointer;
  border-radius: 999px;
  border: 1px solid rgba(217, 180, 94, 0.6);
  background: rgba(217, 180, 94, 0.16);
  color: #f3e6c4;
  padding: 5px 12px;
  font-size: 12px;
  transition: background 0.15s, border-color 0.15s;
}
.act:hover {
  background: rgba(217, 180, 94, 0.3);
  border-color: rgba(217, 180, 94, 0.9);
}
.act.ghost {
  background: transparent;
  color: #cbb98f;
  border-color: rgba(203, 185, 143, 0.45);
}
.act.ghost:hover {
  background: rgba(203, 185, 143, 0.12);
}
.cutscene-ai-fade-enter-active,
.cutscene-ai-fade-leave-active {
  transition: opacity 0.2s, transform 0.2s;
}
.cutscene-ai-fade-enter-from,
.cutscene-ai-fade-leave-to {
  opacity: 0;
  transform: translateX(-50%) translateY(8px);
}
</style>

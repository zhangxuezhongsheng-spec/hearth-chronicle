<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { CURRENT_RELEASE, HISTORY_RELEASES } from '@/data/releaseNotes'
import GameIcon from '../ui/GameIcon.vue'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: [] }>()
const showHistory = ref(false)

function onKey(e: KeyboardEvent) {
  if (props.open && e.key === 'Escape') {
    e.stopPropagation()
    emit('close')
  }
}

onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <Transition name="rn-fade">
    <div
      v-if="open"
      class="rn-backdrop"
      role="dialog"
      aria-modal="true"
      :aria-label="`版本更新說明 ${CURRENT_RELEASE.version}`"
      @click.stop="emit('close')"
    >
      <article class="rn-card" @click.stop>
        <header class="rn-head">
          <div class="rn-title-group">
            <span class="rn-ver-badge">{{ CURRENT_RELEASE.version }}</span>
            <div>
              <h2>更新說明</h2>
              <p class="rn-sub">{{ CURRENT_RELEASE.title }} · {{ CURRENT_RELEASE.date }}</p>
            </div>
          </div>
          <button type="button" class="rn-close" aria-label="關閉更新說明" @click="emit('close')">✕</button>
        </header>

        <div class="rn-body">
          <section class="rn-section">
            <h3><GameIcon name="spark" :size="15" /> 本次更新內容</h3>
            <ul class="rn-list">
              <li v-for="(item, idx) in CURRENT_RELEASE.highlights" :key="idx">{{ item }}</li>
            </ul>
          </section>

          <section v-if="CURRENT_RELEASE.updateTips?.length" class="rn-tips">
            <h3>📌 更新與存檔說明提示</h3>
            <ul>
              <li v-for="(tip, idx) in CURRENT_RELEASE.updateTips" :key="idx">{{ tip }}</li>
            </ul>
          </section>

          <section v-if="HISTORY_RELEASES.length" class="rn-history">
            <button type="button" class="rn-hist-toggle" @click="showHistory = !showHistory">
              {{ showHistory ? '▾ 收起歷史版本記錄' : '▸ 查看近期歷史版本記錄' }}
            </button>
            <div v-if="showHistory" class="rn-hist-list">
              <div v-for="entry in HISTORY_RELEASES" :key="entry.version" class="rn-hist-item">
                <div class="rn-hist-head">
                  <strong>{{ entry.version }}</strong>
                  <span>{{ entry.title }}</span>
                  <small>{{ entry.date }}</small>
                </div>
                <ul>
                  <li v-for="(h, i) in entry.highlights" :key="i">{{ h }}</li>
                </ul>
              </div>
            </div>
          </section>
        </div>

        <footer class="rn-foot">
          <span class="rn-foot-hint">此視窗每個版本僅自動彈出一次，隨時可點大門右下角版本號重看</span>
          <button type="button" class="rn-ok" @click="emit('close')">我知道了，開始冒險</button>
        </footer>
      </article>
    </div>
  </Transition>
</template>

<style scoped>
.rn-backdrop {
  position: fixed;
  inset: 0;
  z-index: 95;
  display: grid;
  place-items: center;
  padding: 18px;
  background: rgba(6, 4, 3, 0.72);
  backdrop-filter: blur(4px);
}

.rn-card {
  width: min(640px, 94vw);
  max-height: min(84vh, 720px);
  display: flex;
  flex-direction: column;
  border-radius: 12px;
  color: #f3e4c4;
  background:
    radial-gradient(ellipse 90% 45% at 50% 0%, rgba(196, 138, 52, 0.22), transparent 62%),
    linear-gradient(180deg, #241810 0%, #170f0a 100%);
  border: 1.5px solid rgba(224, 178, 96, 0.62);
  box-shadow:
    0 24px 60px rgba(0, 0, 0, 0.85),
    inset 0 1px 0 rgba(255, 232, 178, 0.26);
  overflow: hidden;
  user-select: text;
}

.rn-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 16px 18px 12px;
  border-bottom: 1px solid rgba(214, 168, 92, 0.28);
}

.rn-title-group {
  display: flex;
  align-items: center;
  gap: 12px;
}

.rn-ver-badge {
  flex: none;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 0.82rem;
  font-weight: 800;
  letter-spacing: 0.05em;
  color: #1d1208;
  background: linear-gradient(180deg, #ffe299, #d99b3d);
  box-shadow: 0 2px 10px rgba(217, 155, 61, 0.4);
}

.rn-head h2 {
  margin: 0;
  font-size: 1.15rem;
  color: #ffefc8;
  letter-spacing: 0.06em;
}

.rn-sub {
  margin: 3px 0 0;
  font-size: 0.82rem;
  color: #cbb58d;
}

.rn-close {
  flex: none;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  border: 1px solid rgba(214, 168, 92, 0.36);
  background: rgba(16, 10, 6, 0.65);
  color: #dec89c;
  font-size: 0.9rem;
  cursor: pointer;
}
.rn-close:hover {
  border-color: rgba(246, 206, 126, 0.85);
  color: #fff3d2;
}

.rn-body {
  padding: 14px 18px;
  overflow-y: auto;
  display: grid;
  gap: 14px;
  line-height: 1.6;
}

.rn-section h3,
.rn-tips h3 {
  margin: 0 0 8px;
  font-size: 0.92rem;
  color: #ffd982;
  display: flex;
  align-items: center;
  gap: 6px;
}

.rn-list,
.rn-tips ul,
.rn-hist-item ul {
  margin: 0;
  padding-left: 18px;
  display: grid;
  gap: 6px;
  font-size: 0.86rem;
}

.rn-list li {
  color: #f0e1c2;
}

.rn-tips {
  padding: 11px 13px;
  border-radius: 8px;
  background: rgba(196, 134, 42, 0.14);
  border: 1px solid rgba(232, 178, 84, 0.45);
}

.rn-tips li {
  color: #ffe9be;
}

.rn-history {
  border-top: 1px dashed rgba(214, 168, 92, 0.26);
  padding-top: 10px;
}

.rn-hist-toggle {
  border: 0;
  background: transparent;
  color: #d6ba88;
  font-size: 0.82rem;
  cursor: pointer;
  padding: 2px 0;
}
.rn-hist-toggle:hover {
  color: #ffe4a6;
}

.rn-hist-list {
  margin-top: 8px;
  display: grid;
  gap: 10px;
}

.rn-hist-item {
  padding: 9px 11px;
  border-radius: 7px;
  background: rgba(10, 7, 5, 0.5);
  border: 1px solid rgba(204, 162, 92, 0.2);
}

.rn-hist-head {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 5px;
  font-size: 0.84rem;
}
.rn-hist-head strong {
  color: #ffd982;
}
.rn-hist-head small {
  color: #a89270;
  margin-left: auto;
}
.rn-hist-item li {
  font-size: 0.8rem;
  color: #d7c4a0;
}

.rn-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 12px 18px;
  border-top: 1px solid rgba(214, 168, 92, 0.28);
  background: rgba(12, 8, 5, 0.65);
}

.rn-foot-hint {
  font-size: 0.76rem;
  color: #b7a07b;
}

.rn-ok {
  padding: 8px 18px;
  border-radius: 999px;
  border: 1px solid rgba(255, 224, 146, 0.8);
  background: linear-gradient(180deg, #e0a342, #9b5e18);
  color: #fff8e2;
  font-size: 0.88rem;
  font-weight: 700;
  cursor: pointer;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.5);
}
.rn-ok:hover {
  filter: brightness(1.08);
}

.rn-fade-enter-active,
.rn-fade-leave-active {
  transition: opacity 0.2s ease;
}
.rn-fade-enter-from,
.rn-fade-leave-to {
  opacity: 0;
}

@media (max-width: 600px) {
  .rn-foot {
    justify-content: center;
  }
  .rn-ok {
    width: 100%;
  }
}
</style>

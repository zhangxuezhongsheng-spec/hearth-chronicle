<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import {
  ALL_ORIGINS,
  SANDBOX_ORIGIN,
  STORY_ORIGINS,
  storyOriginById,
  type StoryOriginDef,
  type StoryOriginId,
} from '@/engine/storyOrigins'
import { charSpriteUrl, preloadCharSpriteSet } from '@/components/ui/charSprites'
import { useSettings } from '@/stores/settings'
import GameIcon from '@/components/ui/GameIcon.vue'

const props = withDefaults(defineProps<{
  initialOrigin?: StoryOriginId
}>(), {
  initialOrigin: 'deprived',
})

const emit = defineEmits<{
  choose: [originId: StoryOriginId]
  back: []
  load: []
  settings: []
}>()

const settings = useSettings()
const availableIds = ALL_ORIGINS.filter((o) => !o.comingSoon).map((o) => o.id)
const resolvedInitial: StoryOriginId = storyOriginById(props.initialOrigin).comingSoon
  ? (availableIds[0] ?? 'deprived')
  : props.initialOrigin
const selectedId = ref<StoryOriginId>(resolvedInitial)
const hoveredId = ref<StoryOriginId | null>(null)
const walkPhase = ref(0)

const selectedOrigin = computed<StoryOriginDef>(() => storyOriginById(selectedId.value))

// 預載四張卡片的角色像素精靈，讓懸停與選取切換步態零閃爍
for (const o of ALL_ORIGINS) {
  preloadCharSpriteSet(o.spriteId)
}

function spriteUrlFor(o: StoryOriginDef): string {
  if (o.comingSoon) return charSpriteUrl(o.spriteId, 'idle_down')
  const active = selectedId.value === o.id || hoveredId.value === o.id
  if (!active) return charSpriteUrl(o.spriteId, 'idle_down')
  return charSpriteUrl(o.spriteId, walkPhase.value % 2 === 0 ? 'walk_down' : 'idle_down')
}

function selectOrigin(id: StoryOriginId) {
  if (storyOriginById(id).comingSoon) return
  selectedId.value = id
}

function launch(id: StoryOriginId = selectedId.value) {
  if (storyOriginById(id).comingSoon) return
  selectedId.value = id
  emit('choose', id)
}

let walkTimer = 0
function onKeyDown(e: KeyboardEvent) {
  if (e.target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return
  const ids = availableIds
  if (!ids.length) return
  const idx = Math.max(0, ids.indexOf(selectedId.value))
  if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
    e.preventDefault()
    selectedId.value = ids[(idx + 1) % ids.length]!
  } else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
    e.preventDefault()
    selectedId.value = ids[(idx - 1 + ids.length) % ids.length]!
  } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
    e.preventDefault()
    if (!SANDBOX_ORIGIN.comingSoon) selectedId.value = 'sandbox'
  } else if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
    e.preventDefault()
    if (selectedId.value === 'sandbox' && !storyOriginById('deprived').comingSoon) selectedId.value = 'deprived'
  } else if (e.key === 'Enter') {
    e.preventDefault()
    launch()
  } else if (e.key === 'Escape') {
    e.preventDefault()
    emit('back')
  }
}

onMounted(() => {
  walkTimer = window.setInterval(() => {
    walkPhase.value = (walkPhase.value + 1) % 4
  }, 420)
  window.addEventListener('keydown', onKeyDown)
})

onBeforeUnmount(() => {
  window.clearInterval(walkTimer)
  window.removeEventListener('keydown', onKeyDown)
})
</script>

<template>
  <main class="origin-stage" :data-theme="selectedOrigin.theme">
    <!-- 背景氛圍光暈與紙紋暗角 -->
    <div class="stage-bg" aria-hidden="true" />
    <div class="stage-vignette" aria-hidden="true" />

    <div class="origin-shell">
      <!-- 頂部導覽與主標題 -->
      <header class="origin-top">
        <button type="button" class="nav-pill" @click="emit('back')">
          <GameIcon name="right" :size="14" class="flip" />
          <span>返回大門</span>
        </button>

        <div class="origin-heading">
          <p class="en-kicker">HEARTHFIRE LEGENDS · CHOOSE YOUR ORIGIN</p>
          <h1>選擇你的命運開端</h1>
          <p class="lead">三段風格迥異的長線故事，或不受拘束的自由沙盒——推開大門之後，這趟旅程由你定調。</p>
        </div>

        <div class="top-actions">
          <label class="nav-pill lang-pill" title="介面語言">
            <GameIcon name="globe" :size="14" />
            <select v-model="settings.uiLanguage" data-no-convert aria-label="介面語言">
              <option value="zh-Hant">繁體</option>
              <option value="zh-Hans">简体</option>
            </select>
          </label>
          <button type="button" class="nav-pill" title="讀取既有存檔" @click="emit('load')">
            <GameIcon name="saves" :size="14" />
            <span>讀檔</span>
          </button>
          <button type="button" class="nav-pill" title="遊戲與模型設定" @click="emit('settings')">
            <GameIcon name="settings" :size="14" />
            <span>設定</span>
          </button>
        </div>
      </header>

      <!-- 三大長線故事主卡片列 -->
      <section class="story-grid" aria-label="長線故事選擇">
        <article
          v-for="item in STORY_ORIGINS"
          :key="item.id"
          class="origin-card"
          :class="[`theme-${item.theme}`, { selected: !item.comingSoon && selectedId === item.id, disabled: item.comingSoon }]"
          role="button"
          :tabindex="item.comingSoon ? -1 : 0"
          :aria-disabled="item.comingSoon ? 'true' : undefined"
          :aria-pressed="!item.comingSoon && selectedId === item.id"
          @click="selectOrigin(item.id)"
          @dblclick="launch(item.id)"
          @mouseenter="!item.comingSoon && (hoveredId = item.id)"
          @mouseleave="hoveredId = null"
          @keydown.enter.prevent="launch(item.id)"
          @keydown.space.prevent="selectOrigin(item.id)"
        >
          <span class="corner tl" aria-hidden="true" />
          <span class="corner tr" aria-hidden="true" />
          <span class="corner bl" aria-hidden="true" />
          <span class="corner br" aria-hidden="true" />

          <div class="card-head">
            <span class="eyebrow">{{ item.eyebrow }}</span>
            <span v-if="item.comingSoon" class="coming-soon-badge">即將推出</span>
            <span v-else-if="selectedId === item.id" class="picked-badge">✓ 已選定</span>
            <span v-else class="pace-chip">{{ item.paceLabel.split('・')[0] }}</span>
          </div>

          <div class="pedestal">
            <span class="pedestal-halo" aria-hidden="true" />
            <img
              class="origin-sprite"
              :class="{ bob: !item.comingSoon && (selectedId === item.id || hoveredId === item.id) }"
              :src="spriteUrlFor(item)"
              :alt="item.title"
              draggable="false"
            />
            <span class="pedestal-shadow" aria-hidden="true" />
            <span v-if="item.comingSoon" class="coming-soon-ribbon">即將推出</span>
          </div>

          <div class="card-copy">
            <h2>{{ item.title }}<span v-if="item.comingSoon" class="title-soon">（即將推出）</span></h2>
            <p class="en-sub">{{ item.enTitle }}</p>
            <p class="tagline">「{{ item.tagline }}」</p>
            <p class="summary">{{ item.summary }}</p>
          </div>

          <div class="tag-row">
            <span v-for="t in item.tags" :key="t" class="o-tag">{{ t }}</span>
          </div>
        </article>
      </section>

      <!-- 自由沙盒模式獨立橫幅卡 -->
      <section aria-label="自由沙盒模式">
        <article
          class="sandbox-card"
          :class="[`theme-${SANDBOX_ORIGIN.theme}`, { selected: selectedId === SANDBOX_ORIGIN.id }]"
          role="button"
          tabindex="0"
          :aria-pressed="selectedId === SANDBOX_ORIGIN.id"
          @click="selectOrigin(SANDBOX_ORIGIN.id)"
          @dblclick="launch(SANDBOX_ORIGIN.id)"
          @mouseenter="hoveredId = SANDBOX_ORIGIN.id"
          @mouseleave="hoveredId = null"
          @keydown.enter.prevent="launch(SANDBOX_ORIGIN.id)"
          @keydown.space.prevent="selectOrigin(SANDBOX_ORIGIN.id)"
        >
          <div class="sb-left">
            <div class="pedestal mini">
              <span class="pedestal-halo" aria-hidden="true" />
              <img
                class="origin-sprite"
                :class="{ bob: selectedId === SANDBOX_ORIGIN.id || hoveredId === SANDBOX_ORIGIN.id }"
                :src="spriteUrlFor(SANDBOX_ORIGIN)"
                :alt="SANDBOX_ORIGIN.title"
                draggable="false"
              />
              <span class="pedestal-shadow" aria-hidden="true" />
            </div>
            <div class="sb-titles">
              <div class="sb-kicker-row">
                <span class="eyebrow">{{ SANDBOX_ORIGIN.eyebrow }}</span>
                <span class="en-sub inline">{{ SANDBOX_ORIGIN.enTitle }}</span>
                <span v-if="selectedId === SANDBOX_ORIGIN.id" class="picked-badge">✓ 已選定</span>
              </div>
              <h2>{{ SANDBOX_ORIGIN.title }}</h2>
              <p class="summary">{{ SANDBOX_ORIGIN.summary }}</p>
            </div>
          </div>

          <div class="sb-right">
            <div class="tag-row">
              <span v-for="t in SANDBOX_ORIGIN.tags" :key="t" class="o-tag">{{ t }}</span>
            </div>
            <span class="sb-hint">自訂種族、職業、出身城邦與難度規則</span>
          </div>
        </article>
      </section>

      <!-- 底部選定亮點與啟程按鈕列 -->
      <footer class="origin-dock" :class="`theme-${selectedOrigin.theme}`">
        <div class="dock-info">
          <div class="dock-title-row">
            <strong>{{ selectedOrigin.title }}</strong>
            <span class="dock-pace">{{ selectedOrigin.paceLabel }}</span>
          </div>
          <ul class="dock-highlights">
            <li v-for="h in selectedOrigin.highlights" :key="h">{{ h }}</li>
          </ul>
        </div>

        <div class="dock-cta">
          <button type="button" class="launch-btn" :disabled="!!selectedOrigin.comingSoon" @click="launch()">
            <GameIcon :name="selectedOrigin.kind === 'sandbox' ? 'world' : 'sword'" :size="17" />
            <span>{{ selectedOrigin.kind === 'sandbox' ? '進入自由沙盒創角' : `以「${selectedOrigin.title}」啟程` }}</span>
            <GameIcon name="right" :size="15" />
          </button>
          <span class="key-hint">點擊卡片切換・雙擊或按 Enter 直接啟程</span>
        </div>
      </footer>
    </div>
  </main>
</template>

<style scoped>
.origin-stage {
  position: relative;
  min-height: 100dvh;
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: clamp(14px, 2.4vh, 28px) clamp(14px, 3vw, 36px);
  box-sizing: border-box;
  overflow-x: hidden;
  color: #efe2c6;
  background: radial-gradient(circle at 50% 18%, #2a1d13 0%, #150f0b 58%, #0b0806 100%);
}

.stage-bg {
  position: fixed;
  inset: 0;
  pointer-events: none;
  opacity: 0.72;
  transition: background 0.45s ease;
  background:
    radial-gradient(ellipse 68% 42% at 50% 12%, rgba(235, 176, 82, 0.16), transparent 70%),
    radial-gradient(ellipse 46% 36% at 15% 84%, rgba(168, 72, 42, 0.14), transparent 72%),
    radial-gradient(ellipse 46% 36% at 86% 80%, rgba(68, 108, 176, 0.13), transparent 72%);
}
.origin-stage[data-theme='crimson'] .stage-bg {
  background:
    radial-gradient(ellipse 68% 44% at 50% 14%, rgba(204, 68, 52, 0.2), transparent 70%),
    radial-gradient(ellipse 50% 40% at 50% 88%, rgba(145, 42, 28, 0.16), transparent 72%);
}
.origin-stage[data-theme='arcane'] .stage-bg {
  background:
    radial-gradient(ellipse 68% 44% at 50% 14%, rgba(86, 134, 224, 0.2), transparent 70%),
    radial-gradient(ellipse 50% 40% at 78% 85%, rgba(122, 82, 206, 0.16), transparent 72%);
}
.origin-stage[data-theme='emerald'] .stage-bg {
  background:
    radial-gradient(ellipse 68% 44% at 50% 14%, rgba(76, 168, 118, 0.18), transparent 70%),
    radial-gradient(ellipse 50% 40% at 50% 88%, rgba(196, 150, 74, 0.14), transparent 72%);
}

.stage-vignette {
  position: fixed;
  inset: 0;
  pointer-events: none;
  background: radial-gradient(circle at 50% 48%, transparent 52%, rgba(5, 3, 2, 0.72) 100%);
}

.origin-shell {
  position: relative;
  z-index: 2;
  width: min(1240px, 100%);
  display: flex;
  flex-direction: column;
  gap: 16px;
}

/* 頂部列 */
.origin-top {
  display: grid;
  grid-template-columns: minmax(110px, 1fr) minmax(0, 2.6fr) minmax(110px, 1fr);
  align-items: start;
  gap: 12px;
}

.origin-heading {
  text-align: center;
}
.en-kicker {
  margin: 0 0 4px;
  font-size: 0.7rem;
  letter-spacing: 0.24em;
  color: #c8a25a;
  font-weight: 700;
}
.origin-heading h1 {
  margin: 0;
  font-size: clamp(1.48rem, 2.6vw, 2.05rem);
  font-weight: 800;
  letter-spacing: 0.1em;
  color: #fae5b5;
  text-shadow: 0 3px 16px rgba(0, 0, 0, 0.78), 0 0 22px rgba(235, 184, 88, 0.24);
}
.origin-heading .lead {
  margin: 6px auto 0;
  max-width: 620px;
  font-size: 0.85rem;
  line-height: 1.5;
  color: #c5b498;
}

.top-actions {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.nav-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  width: fit-content;
  padding: 6px 11px;
  border-radius: 7px;
  border: 1px solid rgba(164, 128, 68, 0.48);
  background: linear-gradient(180deg, rgba(32, 24, 18, 0.88), rgba(18, 13, 10, 0.92));
  color: #dfd0b2;
  font-size: 0.78rem;
  cursor: pointer;
  transition: border-color 0.16s ease, color 0.16s ease, transform 0.16s ease;
}
.nav-pill:hover {
  border-color: #e6bd6b;
  color: #fff3d4;
}
.nav-pill .flip {
  transform: rotate(180deg);
}
.lang-pill select {
  background: transparent;
  border: none;
  color: inherit;
  font-size: inherit;
  padding: 0;
  cursor: pointer;
  outline: none;
}
.lang-pill select option {
  background: #1c1510;
  color: #f3e4c4;
}

/* 三大長線故事卡 */
.story-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 16px;
}

.origin-card {
  --accent: #e5b85c;
  --accent-soft: rgba(229, 184, 92, 0.2);
  --accent-bg: rgba(74, 50, 20, 0.34);
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px 18px 16px;
  border-radius: 12px;
  border: 1.5px solid rgba(154, 122, 72, 0.42);
  background:
    radial-gradient(circle at 50% 24%, var(--accent-bg), transparent 62%),
    linear-gradient(180deg, rgba(30, 22, 17, 0.94), rgba(16, 12, 10, 0.96));
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.52), inset 0 1px 0 rgba(255, 232, 180, 0.1);
  cursor: pointer;
  outline: none;
  transition: transform 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease;
}
.origin-card.theme-crimson,
.origin-dock.theme-crimson {
  --accent: #e86b56;
  --accent-soft: rgba(232, 107, 86, 0.22);
  --accent-bg: rgba(114, 34, 28, 0.36);
}
.origin-card.theme-arcane,
.origin-dock.theme-arcane {
  --accent: #7cb2ff;
  --accent-soft: rgba(124, 178, 255, 0.22);
  --accent-bg: rgba(34, 58, 114, 0.38);
}
.sandbox-card.theme-emerald,
.origin-dock.theme-emerald {
  --accent: #74d498;
  --accent-soft: rgba(116, 212, 152, 0.2);
  --accent-bg: rgba(26, 78, 52, 0.32);
}

.origin-card:hover {
  transform: translateY(-3px);
  border-color: color-mix(in srgb, var(--accent) 72%, #fff 10%);
}
.origin-card.disabled {
  cursor: not-allowed;
  opacity: 0.56;
  filter: saturate(0.42);
  border-color: rgba(132, 118, 96, 0.34);
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.42);
}
.origin-card.disabled:hover {
  transform: none;
  border-color: rgba(132, 118, 96, 0.34);
}
.coming-soon-badge {
  font-size: 0.68rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  padding: 2px 9px;
  border-radius: 999px;
  border: 1px solid rgba(214, 182, 118, 0.45);
  background: rgba(24, 18, 13, 0.82);
  color: #d8c296;
}
.coming-soon-ribbon {
  position: absolute;
  z-index: 4;
  bottom: 4px;
  padding: 3px 14px;
  border-radius: 999px;
  border: 1px solid rgba(220, 186, 120, 0.52);
  background: rgba(16, 12, 9, 0.88);
  color: #ead3a4;
  font-size: 0.74rem;
  font-weight: 800;
  letter-spacing: 0.16em;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.65);
  pointer-events: none;
}
.title-soon {
  font-size: 0.84rem;
  font-weight: 700;
  color: #b7a37e;
  letter-spacing: 0.02em;
}
.origin-card.selected {
  transform: translateY(-5px);
  border-color: var(--accent);
  box-shadow:
    0 18px 36px rgba(0, 0, 0, 0.68),
    0 0 0 1px var(--accent),
    0 0 26px var(--accent-soft),
    inset 0 1px 0 rgba(255, 240, 200, 0.22);
}

/* 四角古典飾框 */
.corner {
  position: absolute;
  width: 11px;
  height: 11px;
  pointer-events: none;
  border-color: color-mix(in srgb, var(--accent) 55%, transparent);
  border-style: solid;
  border-width: 0;
  transition: border-color 0.2s ease;
}
.origin-card.selected .corner { border-color: var(--accent); }
.corner.tl { top: 6px; left: 6px; border-top-width: 2px; border-left-width: 2px; }
.corner.tr { top: 6px; right: 6px; border-top-width: 2px; border-right-width: 2px; }
.corner.bl { bottom: 6px; left: 6px; border-bottom-width: 2px; border-left-width: 2px; }
.corner.br { bottom: 6px; right: 6px; border-bottom-width: 2px; border-right-width: 2px; }

.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.eyebrow {
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: var(--accent);
}
.pace-chip {
  font-size: 0.68rem;
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid rgba(255, 232, 188, 0.16);
  background: rgba(0, 0, 0, 0.34);
  color: #bfb095;
}
.picked-badge {
  font-size: 0.7rem;
  font-weight: 800;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--accent);
  color: #181008;
  box-shadow: 0 0 10px var(--accent-soft);
}

/* 像素角色展示台 */
.pedestal {
  position: relative;
  height: 122px;
  display: grid;
  place-items: center;
  margin: 2px 0;
}
.pedestal.mini {
  height: 78px;
  width: 78px;
  flex: none;
  margin: 0;
}
.pedestal-halo {
  position: absolute;
  width: 108px;
  height: 108px;
  border-radius: 50%;
  background: radial-gradient(circle, var(--accent-soft) 0%, transparent 70%);
  border: 1px solid color-mix(in srgb, var(--accent) 34%, transparent);
  transition: transform 0.25s ease, border-color 0.25s ease;
}
.pedestal.mini .pedestal-halo {
  width: 72px;
  height: 72px;
}
.origin-card.selected .pedestal-halo,
.sandbox-card.selected .pedestal-halo {
  transform: scale(1.06);
  border-color: var(--accent);
}
.origin-sprite {
  position: relative;
  z-index: 2;
  width: 98px;
  height: 98px;
  object-fit: contain;
  image-rendering: pixelated;
  filter: drop-shadow(0 6px 10px rgba(0, 0, 0, 0.75));
  transition: transform 0.2s ease;
}
.pedestal.mini .origin-sprite {
  width: 68px;
  height: 68px;
}
.origin-sprite.bob {
  animation: origin-bob 0.84s ease-in-out infinite;
}
@keyframes origin-bob {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-4px); }
}
.pedestal-shadow {
  position: absolute;
  bottom: 8px;
  width: 62px;
  height: 14px;
  border-radius: 50%;
  background: radial-gradient(ellipse at center, rgba(0, 0, 0, 0.65), transparent 72%);
}
.pedestal.mini .pedestal-shadow {
  bottom: 4px;
  width: 44px;
  height: 10px;
}

.card-copy {
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1;
}
.card-copy h2,
.sb-titles h2 {
  margin: 0;
  font-size: 1.28rem;
  font-weight: 800;
  letter-spacing: 0.06em;
  color: #fff2d2;
}
.en-sub {
  margin: 0;
  font-size: 0.64rem;
  letter-spacing: 0.16em;
  color: #9e8c6e;
  font-weight: 700;
}
.en-sub.inline {
  opacity: 0.85;
}
.tagline {
  margin: 4px 0 2px;
  font-size: 0.84rem;
  font-weight: 700;
  color: color-mix(in srgb, var(--accent) 82%, #fff 18%);
  line-height: 1.4;
}
.summary {
  margin: 0;
  font-size: 0.8rem;
  line-height: 1.56;
  color: #c8baa0;
}

.tag-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.o-tag {
  font-size: 0.72rem;
  padding: 2px 8px;
  border-radius: 4px;
  border: 1px solid color-mix(in srgb, var(--accent) 44%, transparent);
  background: color-mix(in srgb, var(--accent) 12%, rgba(0, 0, 0, 0.4));
  color: #efe2c6;
}

/* 自由沙盒模式橫幅卡 */
.sandbox-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  padding: 13px 20px;
  border-radius: 12px;
  border: 1.5px solid rgba(116, 178, 138, 0.36);
  background:
    radial-gradient(ellipse 35% 120% at 8% 50%, var(--accent-bg), transparent 72%),
    linear-gradient(90deg, rgba(22, 26, 22, 0.94), rgba(16, 14, 12, 0.96));
  box-shadow: 0 10px 24px rgba(0, 0, 0, 0.45);
  cursor: pointer;
  outline: none;
  transition: transform 0.18s ease, border-color 0.18s ease, box-shadow 0.18s ease;
}
.sandbox-card:hover {
  transform: translateY(-2px);
  border-color: color-mix(in srgb, var(--accent) 70%, #fff 10%);
}
.sandbox-card.selected {
  border-color: var(--accent);
  box-shadow:
    0 12px 28px rgba(0, 0, 0, 0.6),
    0 0 0 1px var(--accent),
    0 0 22px var(--accent-soft);
}
.sb-left {
  display: flex;
  align-items: center;
  gap: 16px;
  min-width: 0;
  flex: 1;
}
.sb-titles {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}
.sb-kicker-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.sb-right {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
  flex-shrink: 0;
}
.sb-hint {
  font-size: 0.74rem;
  color: #9bb8a4;
}

/* 底部亮點與啟程列 */
.origin-dock {
  --accent: #e5b85c;
  --accent-soft: rgba(229, 184, 92, 0.22);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  padding: 14px 20px;
  border-radius: 12px;
  border: 1.5px solid color-mix(in srgb, var(--accent) 48%, rgba(160, 124, 68, 0.4));
  background: linear-gradient(180deg, rgba(28, 21, 16, 0.94), rgba(15, 11, 9, 0.97));
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.56);
}
.dock-info {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  flex: 1;
}
.dock-title-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.dock-title-row strong {
  font-size: 1rem;
  color: #fae3b0;
  letter-spacing: 0.05em;
}
.dock-pace {
  font-size: 0.74rem;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--accent) 50%, transparent);
  color: color-mix(in srgb, var(--accent) 85%, #fff 15%);
  background: rgba(0, 0, 0, 0.32);
}
.dock-highlights {
  margin: 0;
  padding-left: 18px;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px 16px;
  font-size: 0.78rem;
  line-height: 1.45;
  color: #d2c3a8;
}
.dock-highlights li::marker {
  color: var(--accent);
}

.dock-cta {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 5px;
  flex-shrink: 0;
}
.launch-btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 11px 24px;
  border-radius: 9px;
  border: 1.5px solid #f6d586;
  background: linear-gradient(180deg, #d7a444, #9f6d1e);
  color: #1b1006;
  font-size: 0.96rem;
  font-weight: 800;
  letter-spacing: 0.06em;
  cursor: pointer;
  box-shadow: 0 6px 20px rgba(215, 164, 68, 0.34), inset 0 1px 0 rgba(255, 245, 212, 0.65);
  transition: transform 0.16s ease, filter 0.16s ease, box-shadow 0.16s ease;
}
.launch-btn:hover {
  transform: translateY(-1px);
  filter: brightness(1.08);
  box-shadow: 0 10px 26px rgba(235, 184, 82, 0.48), inset 0 1px 0 rgba(255, 248, 224, 0.8);
}
.key-hint {
  font-size: 0.7rem;
  color: #9e8e72;
}

/* 響應式適配 */
@media (max-width: 960px) {
  .origin-top {
    grid-template-columns: 1fr;
    justify-items: center;
  }
  .top-actions {
    justify-content: center;
  }
  .story-grid {
    grid-template-columns: 1fr;
  }
  .sandbox-card {
    flex-direction: column;
    align-items: stretch;
  }
  .sb-right {
    align-items: flex-start;
  }
  .origin-dock {
    flex-direction: column;
    align-items: stretch;
  }
  .dock-highlights {
    grid-template-columns: 1fr;
  }
  .dock-cta {
    align-items: stretch;
  }
  .launch-btn {
    justify-content: center;
  }
  .key-hint {
    text-align: center;
  }
}

@media (max-width: 768px), (max-height: 500px) and (pointer: coarse) {
  .origin-stage {
    align-items: flex-start;
    padding:
      max(12px, env(safe-area-inset-top, 0px))
      max(12px, env(safe-area-inset-right, 0px))
      max(18px, env(safe-area-inset-bottom, 0px))
      max(12px, env(safe-area-inset-left, 0px));
  }
  .origin-shell { gap: 12px; }
  .origin-heading h1 { font-size: 1.35rem; }
  .origin-heading .lead { font-size: 0.8rem; }
  .origin-dock { padding: 12px 14px; gap: 12px; }
  .launch-btn { width: 100%; min-height: 46px; font-size: 0.94rem; }
  .key-hint { display: none; }
}

@media (prefers-reduced-motion: reduce) {
  .origin-sprite.bob {
    animation: none;
  }
}
</style>

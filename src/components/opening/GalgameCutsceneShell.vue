<script setup lang="ts">
// 統一全屏 Galgame 過場演出基座：
// 統一管理全屏舞台、多主題大氣背景、立繪同台排布（說話高亮／非說話壓暗）、
// 底部全寬對話框、音效觸發、全屏畫面抖動／閃光特效與 AI 潤色徽章。

import { onBeforeUnmount, ref, watch } from 'vue'
import GameIcon from '@/components/ui/GameIcon.vue'
import type { IconName } from '@/components/ui/GameIcon.vue'
import { playCutsceneSfx, type CutsceneSfxKind } from '@/fx/cutsceneSfx'
import CutsceneAiBadge from './CutsceneAiBadge.vue'

export type GalgameTheme = 'barracks' | 'fire' | 'dark' | 'torch' | 'cave' | 'meadow' | 'dungeon'

export interface GalgameActor {
  id: string
  src: string
  alt: string
  active?: boolean
  dim?: boolean
  /** 較大或特殊立繪（例如洞窟巨魔 Boss） */
  variant?: 'bust' | 'boss'
  tag?: string
}

const props = withDefaults(
  defineProps<{
    ariaLabel: string
    theme: GalgameTheme
    badgeText: string
    badgeIcon?: IconName
    hintPill?: string
    skipLabel?: string
    showSkip?: boolean
    actors: readonly GalgameActor[]
    speakerName: string
    speakerTone?: 'narrator' | 'rune' | 'leia' | 'player'
    dialogueText: string
    progressText?: string
    tipText?: string
    /** 每次此 key 變化即觸發對應音效與畫面震動／閃光 */
    fxKey?: string | number
    sfx?: CutsceneSfxKind
    shake?: 'light' | 'heavy'
    flash?: 'hit' | 'fire' | 'torch' | 'warm'
    /** CutsceneAiBadge 狀態 */
    aiNoticeVisible?: boolean
    aiElapsedMs?: number
  }>(),
  {
    badgeIcon: 'sparkles',
    showSkip: true,
    skipLabel: '跳過過場',
    speakerTone: 'narrator',
    aiNoticeVisible: false,
    aiElapsedMs: 0,
  },
)

const emit = defineEmits<{
  advance: []
  skip: []
  aiRetry: []
  aiSkip: []
}>()

const stageFx = ref('')
let fxTimer: ReturnType<typeof setTimeout> | undefined

function runFx() {
  if (props.sfx) playCutsceneSfx(props.sfx)
  clearTimeout(fxTimer)
  const cls = [
    props.shake ? `shake-${props.shake}` : '',
    props.flash ? `flash-${props.flash}` : '',
  ]
    .filter(Boolean)
    .join(' ')
  stageFx.value = ''
  if (cls) {
    requestAnimationFrame(() => {
      stageFx.value = cls
      fxTimer = setTimeout(() => {
        stageFx.value = ''
      }, 540)
    })
  }
}

watch(
  () => props.fxKey,
  () => runFx(),
  { immediate: true },
)

onBeforeUnmount(() => clearTimeout(fxTimer))
</script>

<template>
  <div
    class="gal-fullscreen"
    :class="[`theme-${theme}`, stageFx]"
    role="dialog"
    aria-modal="true"
    :aria-label="ariaLabel"
  >
    <!-- 頂部狀態條 -->
    <header class="gal-topbar">
      <div class="top-left">
        <span class="top-badge">
          <GameIcon :name="badgeIcon" :size="14" />
          {{ badgeText }}
        </span>
        <span v-if="hintPill" class="hint-pill">{{ hintPill }}</span>
      </div>
      <button v-if="showSkip" type="button" class="skip-btn" @click="emit('skip')">
        {{ skipLabel }}
      </button>
    </header>

    <!-- 上半部：100% 全屏視覺舞台與立繪層 -->
    <div class="gal-stage" @click="emit('advance')">
      <div class="gal-bg" aria-hidden="true">
        <div class="bg-glow" />
        <div class="bg-accent" />
        <div class="bg-vignette" />
      </div>

      <div class="cast-row">
        <TransitionGroup name="gal-actor">
          <div
            v-for="actor in actors"
            :key="actor.id"
            class="actor-slot"
            :class="[
              actor.variant === 'boss' ? 'is-boss' : 'is-bust',
              { active: actor.active, dim: actor.dim },
            ]"
          >
            <img :src="actor.src" :alt="actor.alt" class="actor-img" draggable="false" />
            <div v-if="actor.tag" class="actor-tag">{{ actor.tag }}</div>
          </div>
        </TransitionGroup>
      </div>

      <!-- 舞台懸浮插槽（新手指引卡／便簽等） -->
      <div v-if="$slots.overlay" class="stage-overlay" @click.stop>
        <slot name="overlay" />
      </div>
    </div>

    <!-- 下半部：全寬 Galgame 對話框 -->
    <section class="gal-panel" @click="emit('advance')">
      <div class="panel-inner">
        <div class="speaker-line">
          <span class="speaker-name" :class="speakerTone">{{ speakerName }}</span>
          <span v-if="progressText" class="progress-dots">{{ progressText }}</span>
        </div>

        <p class="dialogue-text">{{ dialogueText }}</p>

        <!-- 自訂選項／按鈕區域（未提供時渲染預設「繼續」條） -->
        <div class="action-wrap" @click.stop>
          <slot name="actions">
            <div class="action-bar">
              <span class="tip-text">{{ tipText || '點擊畫面或按下「繼續」推進劇情' }}</span>
              <button type="button" class="btn-primary" @click="emit('advance')">繼續 →</button>
            </div>
          </slot>
        </div>
      </div>
    </section>

    <CutsceneAiBadge
      :visible="aiNoticeVisible"
      :elapsed-ms="aiElapsedMs"
      @retry="emit('aiRetry')"
      @skip="emit('aiSkip')"
    />
  </div>
</template>

<style scoped>
.gal-fullscreen {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100dvh;
  z-index: 2147483500;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: #0d0a08;
  user-select: none;
}

/* ===== 畫面抖動與閃光特效 ===== */
.gal-fullscreen.shake-light { animation: gf-shake-light 0.34s ease-out; }
.gal-fullscreen.shake-heavy { animation: gf-shake-heavy 0.46s ease-out; }
.gal-fullscreen.flash-hit::after,
.gal-fullscreen.flash-fire::after,
.gal-fullscreen.flash-torch::after,
.gal-fullscreen.flash-warm::after {
  content: '';
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 40;
  animation: gf-flash 0.54s ease-out forwards;
}
.gal-fullscreen.flash-hit::after { background: radial-gradient(circle, rgba(255, 84, 62, 0.42), rgba(28, 6, 4, 0.52)); }
.gal-fullscreen.flash-fire::after { background: radial-gradient(circle, rgba(255, 118, 36, 0.45), rgba(44, 10, 4, 0.48)); }
.gal-fullscreen.flash-torch::after { background: radial-gradient(circle at 50% 45%, rgba(255, 206, 98, 0.72), rgba(255, 120, 28, 0.25) 55%, transparent 80%); }
.gal-fullscreen.flash-warm::after { background: radial-gradient(circle, rgba(255, 214, 132, 0.32), transparent 72%); }

@keyframes gf-shake-light {
  0%, 100% { transform: translate3d(0, 0, 0); }
  20% { transform: translate3d(-6px, 3px, 0); }
  45% { transform: translate3d(6px, -3px, 0); }
  70% { transform: translate3d(-3px, 2px, 0); }
}
@keyframes gf-shake-heavy {
  0%, 100% { transform: translate3d(0, 0, 0); }
  15% { transform: translate3d(-13px, 7px, 0); }
  35% { transform: translate3d(12px, -7px, 0); }
  55% { transform: translate3d(-8px, 5px, 0); }
  75% { transform: translate3d(6px, -3px, 0); }
}
@keyframes gf-flash {
  0% { opacity: 1; }
  100% { opacity: 0; }
}

/* ===== 頂欄 ===== */
.gal-topbar {
  position: relative;
  z-index: 10;
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 22px;
  background: linear-gradient(180deg, rgba(10, 8, 6, 0.86), rgba(10, 8, 6, 0));
}
.top-left { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.top-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 14px;
  border-radius: 999px;
  background: rgba(24, 17, 12, 0.88);
  border: 1px solid #a87e40;
  color: #f6e4bc;
  font-size: 0.84rem;
  font-weight: 800;
  letter-spacing: 0.03em;
}
.hint-pill {
  padding: 4px 12px;
  border-radius: 999px;
  background: rgba(28, 36, 48, 0.86);
  border: 1px solid rgba(132, 176, 224, 0.55);
  color: #d6ebff;
  font-size: 0.78rem;
  font-weight: 700;
}
.skip-btn {
  padding: 6px 14px;
  border-radius: 999px;
  background: rgba(22, 16, 11, 0.82);
  border: 1px solid rgba(196, 158, 98, 0.62);
  color: #ecd7aa;
  font-size: 0.82rem;
  font-weight: 700;
  cursor: pointer;
  transition: background 0.14s, color 0.14s, border-color 0.14s;
}
.skip-btn:hover { background: rgba(84, 58, 28, 0.9); border-color: #ffd782; color: #fff6dc; }

/* ===== 全屏舞台與多主題背景 ===== */
.gal-stage {
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  align-items: center;
  overflow: hidden;
  cursor: pointer;
}
.gal-bg { position: absolute; inset: 0; pointer-events: none; transition: background 0.6s ease; }
.bg-glow, .bg-accent, .bg-vignette { position: absolute; inset: 0; }
.bg-vignette { box-shadow: inset 0 0 140px rgba(0, 0, 0, 0.78); }

.theme-barracks .gal-bg {
  background:
    radial-gradient(circle at 26% 35%, rgba(212, 134, 58, 0.22), transparent 52%),
    radial-gradient(circle at 76% 28%, rgba(120, 56, 42, 0.24), transparent 54%),
    linear-gradient(180deg, #1d1510 0%, #120d0a 65%, #0b0806 100%);
}
.theme-barracks .bg-glow {
  background: radial-gradient(circle at 50% 44%, rgba(246, 178, 86, 0.16), transparent 60%);
  animation: bg-breathe 3.2s ease-in-out infinite;
}

.theme-fire .gal-bg {
  background:
    radial-gradient(circle at 20% 25%, rgba(255, 102, 32, 0.34), transparent 52%),
    radial-gradient(circle at 80% 30%, rgba(224, 62, 24, 0.28), transparent 54%),
    linear-gradient(180deg, #281109 0%, #160906 66%, #0b0504 100%);
}
.theme-fire .bg-glow {
  background: radial-gradient(circle at 50% 82%, rgba(255, 148, 56, 0.24), transparent 62%);
  animation: bg-breathe 2s ease-in-out infinite;
}

.theme-dark .gal-bg {
  background: radial-gradient(circle at 50% 50%, #0d0d10 0%, #050507 75%, #020203 100%);
}
.theme-dark .actor-img { filter: brightness(0.24) contrast(1.1) drop-shadow(0 14px 32px rgba(0, 0, 0, 0.9)); }

.theme-torch .gal-bg {
  background:
    radial-gradient(circle at 50% 42%, rgba(255, 166, 62, 0.32), rgba(140, 62, 18, 0.15) 46%, #0b0806 82%);
}
.theme-torch .bg-glow {
  background: radial-gradient(circle at 50% 44%, rgba(255, 192, 92, 0.18), transparent 56%);
  animation: bg-breathe 2.4s ease-in-out infinite;
}

.theme-cave .gal-bg {
  background:
    radial-gradient(circle at 72% 38%, rgba(72, 198, 255, 0.24), transparent 48%),
    radial-gradient(circle at 24% 64%, rgba(240, 128, 48, 0.18), transparent 52%),
    linear-gradient(180deg, #0d1624 0%, #0b1018 65%, #070a10 100%);
}

.theme-meadow .gal-bg {
  background:
    radial-gradient(circle at 50% 18%, rgba(255, 226, 152, 0.34), transparent 52%),
    linear-gradient(180deg, #2d4c68 0%, #3d636e 38%, #284232 72%, #14221a 100%);
}
.theme-meadow .bg-vignette { box-shadow: inset 0 0 110px rgba(8, 16, 12, 0.62); }

.theme-dungeon .gal-bg {
  background:
    radial-gradient(circle at 50% 36%, rgba(164, 96, 56, 0.22), transparent 55%),
    linear-gradient(180deg, #181416 0%, #100d10 68%, #090708 100%);
}

@keyframes bg-breathe {
  0%, 100% { opacity: 0.72; }
  50% { opacity: 1; }
}

/* ===== 立繪排布（絕對定位鋪滿舞台，徹底避免手機端 Flex 高度塌陷或被指引卡擠出畫面） ===== */
.cast-row {
  position: absolute;
  inset: 0;
  z-index: 4;
  width: min(1320px, 100%);
  height: 100%;
  margin: 0 auto;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  gap: clamp(8px, 3.6vw, 60px);
  padding: 6px 12px 0;
  box-sizing: border-box;
  pointer-events: none;
}
.actor-slot {
  position: relative;
  flex: 0 1 48%;
  min-width: 0;
  height: 100%;
  max-width: min(88vw, 520px);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-end;
  transition: transform 0.28s ease, filter 0.28s ease, opacity 0.28s ease;
}
.actor-slot:only-child {
  flex: 0 1 92%;
  max-width: min(92vw, 560px);
}
.actor-slot.active { transform: translateY(-6px) scale(1.03); z-index: 6; }
.actor-slot.dim { filter: brightness(0.56) saturate(0.8); transform: scale(0.96); }
.actor-img {
  display: block;
  height: 100%;
  max-height: 96%;
  width: auto;
  max-width: 100%;
  object-fit: contain;
  object-position: bottom center;
  filter: drop-shadow(0 14px 36px rgba(0, 0, 0, 0.82));
  transition: filter 0.45s ease;
}
.actor-slot.is-boss .actor-img {
  max-height: 88%;
  filter: drop-shadow(0 16px 40px rgba(0, 0, 0, 0.9)) drop-shadow(0 0 24px rgba(72, 200, 255, 0.25));
}
.actor-tag {
  position: absolute;
  bottom: 14px;
  padding: 4px 12px;
  border-radius: 999px;
  background: rgba(16, 12, 18, 0.9);
  border: 1px solid #d46a6a;
  color: #ffe2e2;
  font-size: 0.82rem;
  font-weight: 800;
  white-space: nowrap;
}

.gal-actor-enter-active, .gal-actor-leave-active { transition: opacity 0.35s ease, transform 0.35s ease; }
.gal-actor-enter-from, .gal-actor-leave-to { opacity: 0; transform: translateY(16px) scale(0.96); }

.stage-overlay {
  position: relative;
  z-index: 8;
  width: min(920px, calc(100% - 24px));
  max-height: 62%;
  overflow-y: auto;
  margin: 0 auto 10px;
}

/* ===== 底部全寬 Galgame 對話框 ===== */
.gal-panel {
  position: relative;
  z-index: 12;
  flex: none;
  width: 100%;
  background: linear-gradient(180deg, rgba(22, 16, 12, 0.94), rgba(11, 8, 6, 0.98));
  border-top: 2px solid #9f7940;
  box-shadow: 0 -16px 44px rgba(0, 0, 0, 0.78);
  padding: 16px 24px 20px;
  cursor: pointer;
}
.panel-inner {
  width: min(1160px, 100%);
  margin: 0 auto;
}
.speaker-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}
.speaker-name {
  display: inline-flex;
  align-items: center;
  padding: 3px 14px;
  border-radius: 999px;
  font-size: 0.9rem;
  font-weight: 800;
  letter-spacing: 0.04em;
  background: #3d2c1b;
  color: #f6e0b6;
  border: 1px solid #ad8344;
}
.speaker-name.leia { background: #5c1c1c; border-color: #db6e6e; color: #ffe5e5; }
.speaker-name.rune { background: #1e3b2e; border-color: #6ab58d; color: #e2fff0; }
.speaker-name.player { background: #26344a; border-color: #7ca8dc; color: #e6f2ff; }
.progress-dots { font-size: 0.8rem; color: #bca174; font-variant-numeric: tabular-nums; }

.dialogue-text {
  margin: 0 0 14px;
  color: #f7ecd6;
  font-size: clamp(0.98rem, 1.25vw, 1.12rem);
  line-height: 1.76;
  white-space: pre-wrap;
  min-height: 3.4em;
}
.action-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.tip-text { font-size: 0.8rem; color: #b79c72; }
.btn-primary {
  padding: 8px 22px;
  border-radius: 9px;
  border: 1.5px solid #e0ad52;
  background: linear-gradient(180deg, #954b1c, #612b0d);
  color: #fff3d2;
  font-size: 0.92rem;
  font-weight: 800;
  cursor: pointer;
  transition: transform 0.12s, background 0.14s;
}
.btn-primary:hover { background: linear-gradient(180deg, #b05a22, #783510); transform: translateY(-1px); }

@media (max-width: 768px) {
  .gal-topbar {
    padding: max(8px, env(safe-area-inset-top, 0px)) 10px 6px;
    gap: 8px;
  }
  .top-badge { padding: 4px 10px; font-size: 0.76rem; }
  .hint-pill { font-size: 0.72rem; padding: 3px 9px; }
  .skip-btn { padding: 5px 11px; font-size: 0.76rem; white-space: nowrap; }
  .gal-stage { min-height: 44dvh; }
  .cast-row { padding: 4px 6px 0; gap: 4px; }
  .actor-slot { flex: 0 1 50%; max-width: 50%; }
  .actor-slot:only-child { flex: 0 1 94%; max-width: 94vw; }
  .actor-img { max-height: 98%; }
  .stage-overlay { width: calc(100% - 16px); max-height: 54%; margin-bottom: 6px; }
  .gal-panel {
    max-height: 50dvh;
    overflow-y: auto;
    padding: 10px 12px max(14px, env(safe-area-inset-bottom, 0px));
  }
  .dialogue-text {
    margin-bottom: 10px;
    font-size: 0.94rem;
    line-height: 1.62;
    min-height: 2.6em;
  }
  .btn-primary { padding: 8px 16px; font-size: 0.86rem; }
}
@media (max-height: 500px) and (pointer: coarse) {
  .gal-topbar { padding: 5px 12px 4px; }
  .top-badge { padding: 3px 9px; font-size: 0.74rem; }
  .skip-btn { padding: 4px 10px; font-size: 0.74rem; }
  .gal-stage { min-height: 46dvh; }
  .actor-slot { flex: 0 1 44%; max-width: 44%; }
  .actor-slot:only-child { flex: 0 1 60%; max-width: 60vw; }
  .gal-panel {
    max-height: 46dvh;
    overflow-y: auto;
    padding: 8px 14px max(8px, env(safe-area-inset-bottom, 0px));
  }
  .speaker-line { margin-bottom: 4px; }
  .dialogue-text { margin-bottom: 8px; font-size: 0.88rem; line-height: 1.5; min-height: 2em; }
  .tip-text { display: none; }
}
</style>

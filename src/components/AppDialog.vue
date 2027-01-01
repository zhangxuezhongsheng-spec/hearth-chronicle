<script lang="ts">
// 最近一次操作是滑鼠還是鍵盤（所有對話框共用）
let lastInputWasPointer = false
// 單調遞增的對話框層級計數器：確保後開啟的子對話框永遠渲染在父對話框之上
let dialogZCounter = 2000
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', () => { lastInputWasPointer = true }, true)
  window.addEventListener('keydown', () => { lastInputWasPointer = false }, true)
}
</script>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useGame } from '@/stores/game'
import { isMobile, pushLayer } from './mobile/mobile'
import GameIcon from './ui/GameIcon.vue'
import { ICON_PATHS, type IconName } from './ui/iconPaths'

// 以原生 <dialog> 實作的對話框（羊皮紙樣式）：Esc 或點背景關閉。
// icon 可以是介面圖示的名稱（見 ui/iconPaths.ts），也可以是 emoji。
// fixed：有分頁的對話框固定高度（等於視窗高度），切分頁時標題與分頁列不會跳動
// stay：不要因為開始了談判或等待中的行動而自動關掉（談判自己的對話框）
// variant：對話框多一個樣式類別 variant-<名稱>，搭配 frame 插槽放邊框裝飾（例如成人用品店的 AdultDeco）
const props = withDefaults(defineProps<{ open: boolean; title: string; icon?: string; width?: string; inlineError?: boolean; fixed?: boolean; stay?: boolean; variant?: string }>(), { width: '960px', icon: undefined, variant: undefined })
const emit = defineEmits<{ close: [] }>()
const el = ref<HTMLDialogElement | null>(null)
const fallbackMode = ref(false)
const myZ = ref(2000)
let suppressCloseEmit = false

function bumpDialogZ() {
  dialogZCounter += 2
  myZ.value = dialogZCounter
}

const isIconName = (s: string | undefined): s is IconName => !!s && s in ICON_PATHS

// 用滑鼠打開的對話框關掉後，焦點回到原本的按鈕時不要留著焦點框（鍵盤操作時保留）
let opener: HTMLElement | null = null
function onFallbackKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && props.open) emit('close')
}
function sync() {
  const d = el.value
  if (!d) return
  const hasNative = typeof d.showModal === 'function' && typeof d.close === 'function'
  fallbackMode.value = !hasNative
  if (!hasNative) {
    if (props.open) {
      d.setAttribute('open', '')
      window.addEventListener('keydown', onFallbackKeydown)
    } else {
      d.removeAttribute('open')
      window.removeEventListener('keydown', onFallbackKeydown)
    }
    return
  }
  if (props.open) {
    if (!d.isConnected) return
    if (d.open) {
      // 若曾以非模態或舊層級開啟，先靜默關閉再重新 showModal 以置頂於 Top Layer 最前層
      suppressCloseEmit = true
      try {
        d.close()
      } catch {
        d.removeAttribute('open')
      } finally {
        suppressCloseEmit = false
      }
    }
    opener = lastInputWasPointer && document.activeElement instanceof HTMLElement ? document.activeElement : null
    try {
      d.showModal()
    } catch {
      // 極端競態下避免 showModal 拋 InvalidStateError 鎖死介面
      d.setAttribute('open', '')
      fallbackMode.value = true
      window.addEventListener('keydown', onFallbackKeydown)
      return
    }
    // 瀏覽器會聚焦對話框裡第一個能聚焦的東西：是「?」說明時拿掉焦點，不要一打開就跳出說明蓋住內容
    const f = document.activeElement
    if (f instanceof HTMLElement && f.classList.contains('hint') && d.contains(f)) f.blur()
  } else if (d.open) {
    try {
      d.close()
    } catch {
      d.removeAttribute('open')
    }
  }
}
function onClose() {
  if (suppressCloseEmit) return
  emit('close')
  const o = opener
  opener = null
  if (o) setTimeout(() => { if (document.activeElement === o) o.blur() })
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) bumpDialogZ()
    void nextTick(sync)
  },
  { immediate: true },
)
onMounted(sync)

// 手機版：全螢幕頁面，左上角「←返回」；手機的返回鍵也關這一頁（mobile/mobile.ts）
let dropLayer: (() => void) | null = null
watch(() => props.open && isMobile.value, (on) => {
  if (on && !dropLayer) dropLayer = pushLayer(() => emit('close'))
  else if (!on && dropLayer) {
    dropLayer()
    dropLayer = null
  }
}, { immediate: true })
onBeforeUnmount(() => {
  dropLayer?.()
  window.removeEventListener('keydown', onFallbackKeydown)
  const d = el.value
  if (d?.open) {
    try {
      d.close()
    } catch {
      d.removeAttribute('open')
    }
  }
})

// 對話框在瀏覽器的最上層，頁面上的東西都被蓋住：
// - 錯誤訊息在對話框裡也顯示一份（inline 時表示裡面的內容自己會顯示，例如交易視窗）
// - 在對話框裡開始了談判或等待中的行動（它們在頁面上）時，關掉對話框讓玩家看得到
const game = useGame()
const busy = computed(() => (game.state?.negotiations?.length ?? 0) + (game.state?.pendingAction ? 1 : 0))
watch(busy, (now, before) => {
  if (props.open && !props.stay && now > before) emit('close')
})

function onClick(e: MouseEvent) {
  // 點到對話框外的背景才關閉
  if (e.target === el.value) emit('close')
}
</script>

<template>
  <Teleport to="body">
    <div v-if="fallbackMode && open" class="dialog-fallback-backdrop" :style="{ zIndex: myZ }" @click="emit('close')" />
    <dialog
      ref="el"
      class="app-dialog parchment paper"
      :class="[{ fixed, mobile: isMobile, 'dialog-fallback': fallbackMode }, variant ? `variant-${variant}` : '']"
      :style="{ '--dialog-width': width, zIndex: myZ + 1 }"
      :data-dialog-z="myZ + 1"
      @close="onClose"
      @click="onClick"
    >
      <slot v-if="open" name="frame" />
      <div class="dialog-inner">
        <header class="dialog-head">
          <button v-if="isMobile" class="back ghost" @click="emit('close')"><GameIcon name="right" :size="16" class="flip" />返回</button>
          <h2>
            <GameIcon v-if="isIconName(icon)" class="icon" :name="icon" :size="22" />
            <span v-else-if="icon" class="icon">{{ icon }}</span>{{ title }}
          </h2>
          <slot name="head" />
          <button v-if="!isMobile" class="close ghost" aria-label="關閉" @click="emit('close')"><GameIcon name="close" :size="16" /></button>
        </header>
        <div class="dialog-body">
          <slot v-if="open" />
        </div>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.app-dialog {
  width: min(var(--dialog-width), calc(100vw - 24px));
  max-height: calc(100vh - 40px);
  padding: 0;
  border: 6px solid #3a2818;
  border-image: linear-gradient(180deg, #5b3f24, #2e1f12) 1;
  border-radius: 0;
  box-shadow: 0 0 0 1px #000, inset 0 0 0 1px #c99a45, 0 20px 60px #000;
  text-align: left;
}
.app-dialog::backdrop { background: #000b; }
/* 打開時從 96% 放大到 100%、淡入 */
.app-dialog[open] { animation: dialog-in 0.15s ease-out; }
.app-dialog[open]::backdrop { animation: backdrop-in 0.15s ease-out; }
@keyframes dialog-in { from { opacity: 0; transform: scale(0.96); } }
@keyframes backdrop-in { from { opacity: 0; } }
.dialog-inner { display: flex; flex-direction: column; max-height: calc(100vh - 52px); }
.app-dialog.fixed { height: calc(100vh - 40px); }
.app-dialog.fixed .dialog-inner { height: 100%; }
.app-dialog.fixed .dialog-body { flex: 1; min-height: 0; }
.dialog-head {
  display: flex; align-items: center; gap: 10px;
  padding: 10px 16px 8px; position: relative;
}
.dialog-head::after {
  content: ''; position: absolute; left: 16px; right: 16px; bottom: 0; height: 1px;
  background: linear-gradient(90deg, transparent, #8a6a3a, transparent);
}
.dialog-head h2 { margin: 0; font-size: var(--fs-xl); letter-spacing: 0.16em; display: flex; align-items: center; }
.icon { margin-right: 8px; color: var(--accent); }
.close { margin-left: auto; width: 30px; height: 30px; padding: 0; display: grid; place-items: center; border-color: #8a6a3a; color: #5b3a1e; }
.close:hover:not(:disabled) { background: #7a4a1e; color: var(--parchment); }
.dialog-body { padding: 14px 18px 18px; overflow-y: auto; }
.dialog-error { color: var(--danger); margin: 0 0 10px; }

/* 手機版：佔滿整個畫面，左上角返回（同時避開劉海與橫屏左右安全區） */
.app-dialog.mobile {
  width: 100vw; max-width: 100vw; height: 100vh; height: 100dvh; max-height: 100vh; max-height: 100dvh; margin: 0; border: none;
  box-shadow: none;
  padding: env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px) env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px);
  box-sizing: border-box;
}
/* 舊版 Safari (< 15.4) / Firefox (< 98) / 舊 Android WebView 不支援原生 <dialog>.showModal() 時的相容定位 */
.dialog-fallback-backdrop {
  position: fixed; top: 0; right: 0; bottom: 0; left: 0;
  background: rgba(0, 0, 0, 0.72);
  z-index: 9990;
}
.app-dialog.dialog-fallback {
  display: none;
  position: fixed;
  top: 50%; left: 50%;
  transform: translate(-50%, -50%);
  margin: 0;
  z-index: 9991;
}
.app-dialog.dialog-fallback[open] {
  display: block;
}
.app-dialog.dialog-fallback.mobile {
  top: 0; left: 0;
  transform: none;
}
.app-dialog.mobile[open] { animation: page-in 0.2s ease-out; }
@keyframes page-in { from { opacity: 0.3; transform: translateX(24%); } }
.app-dialog.mobile .dialog-inner { height: 100%; max-height: none; }
.app-dialog.mobile .dialog-body { flex: 1; min-height: 0; padding: 12px 14px 18px; }
.app-dialog.mobile .dialog-head { padding: 6px 10px; min-height: 48px; box-sizing: border-box; flex-wrap: wrap; }
.app-dialog.mobile .dialog-head h2 { font-size: var(--fs-lg); letter-spacing: 0.08em; flex: 1; min-width: 0; }
.back .flip { transform: scaleX(-1); }
.back { display: inline-flex; align-items: center; gap: 2px; min-height: 40px; padding: 0 8px 0 2px; border: none; color: var(--accent); font-size: var(--fs-md); }
</style>

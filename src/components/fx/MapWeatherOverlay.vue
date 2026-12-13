<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { AtmosphereState } from '@/engine/atmosphere'
import { useGame } from '@/stores/game'
import { useSettings } from '@/stores/settings'
import { isMobile } from '@/components/mobile/mobile'

// 區域地圖的晝夜光影與天氣（只在露天的地方掛載；室內、地牢內不表現）。
// - 早上／傍晚／晚上三層天色各自依 atmosphere.mix 的權重調整不透明度，時段交界前後慢慢漸變；
//   遊戲時間跳格（休息、趕路）時再由 CSS transition 補間，不會一下子跳色。
// - 天氣的陰天／風沙色調也是用不透明度漸入漸出；粒子換種類時先淡出舊的再淡入新的。

const props = defineProps<{
  atmosphere: AtmosphereState
}>()

const game = useGame()
const settings = useSettings()
const canvas = ref<HTMLCanvasElement | null>(null)
const full = computed(() => settings.effectsLevel() === 'full')

type ParticleMode = 'rain' | 'snow' | 'mist' | 'sand' | 'fireflies' | 'motes'

const wantedMode = computed<ParticleMode | null>(() => {
  if (!full.value || !props.atmosphere.outdoor) return null
  const { weather, phase } = props.atmosphere
  if (weather === 'rain') return 'rain'
  if (weather === 'snow') return 'snow'
  if (weather === 'mist') return 'mist'
  if (weather === 'sand') return 'sand'
  if (weather === 'clear' && phase === 'night') return 'fireflies'
  if (weather === 'clear' && (phase === 'morning' || phase === 'dusk')) return 'motes'
  return null
})
/** 目前畫布上真正在跑的粒子（換天氣時先淡出舊的，再換成新的淡入） */
const runningMode = ref<ParticleMode | null>(null)
const canvasOpacity = ref(0)

const mix = computed(() => props.atmosphere.mix)
/** 陰雲色調強度（下雨最陰、多雲次之、落雪與薄霧帶一點灰） */
const overcast = computed(() => ({ rain: 1, cloudy: 0.65, snow: 0.45, mist: 0.5, sand: 0, clear: 0 })[props.atmosphere.weather] ?? 0)
const sandHaze = computed(() => (props.atmosphere.weather === 'sand' ? 1 : 0))
const fmt = (n: number) => Math.max(0, Math.min(1, n)).toFixed(3)

interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  phase: number
  alpha: number
}

let parts: Particle[] = []
let ripples: { x: number; y: number; r: number; maxR: number; a: number }[] = []
let raf = 0
let lastTs = 0
let lastDrawTs = 0
let lastVisCheckTs = 0
let cachedHidden = false
let swapTimer: ReturnType<typeof setTimeout> | undefined

const rnd = (a: number, b: number) => a + Math.random() * (b - a)
const FADE_MS = 1200

function seedParticles(mode: ParticleMode, w: number, h: number) {
  parts = []
  ripples = []
  const baseCount =
    mode === 'rain' ? 68
      : mode === 'snow' ? 46
        : mode === 'sand' ? 42
          : mode === 'mist' ? 10
            : mode === 'fireflies' ? 18
              : 16
  const count = isMobile.value ? Math.max(6, Math.round(baseCount * 0.45)) : baseCount

  for (let i = 0; i < count; i++) {
    if (mode === 'rain') {
      parts.push({ x: rnd(0, w), y: rnd(0, h), vx: -65, vy: rnd(260, 360), size: rnd(8, 14), phase: 0, alpha: rnd(0.28, 0.55) })
    } else if (mode === 'snow') {
      parts.push({ x: rnd(0, w), y: rnd(0, h), vx: rnd(-10, 10), vy: rnd(22, 46), size: Math.round(rnd(2, 4)), phase: rnd(0, 6.28), alpha: rnd(0.55, 0.92) })
    } else if (mode === 'sand') {
      parts.push({ x: rnd(0, w), y: rnd(0, h), vx: rnd(90, 160), vy: rnd(8, 22), size: Math.round(rnd(2, 3)), phase: 0, alpha: rnd(0.30, 0.58) })
    } else if (mode === 'mist') {
      parts.push({ x: rnd(-w * 0.2, w), y: rnd(0, h), vx: rnd(10, 22), vy: rnd(-2, 2), size: rnd(90, 170), phase: rnd(0, 6.28), alpha: rnd(0.08, 0.16) })
    } else if (mode === 'fireflies') {
      parts.push({ x: rnd(0, w), y: rnd(0, h), vx: rnd(-12, 12), vy: rnd(-10, 10), size: rnd(2, 3.5), phase: rnd(0, 6.28), alpha: rnd(0.45, 0.95) })
    } else {
      parts.push({ x: rnd(0, w), y: rnd(0, h), vx: rnd(4, 14), vy: rnd(-6, 6), size: rnd(1.5, 2.8), phase: rnd(0, 6.28), alpha: rnd(0.22, 0.48) })
    }
  }
}

function tick(now: number) {
  raf = 0
  const c = canvas.value
  const mode = runningMode.value
  if (!c || !mode || document.hidden) return
  const minInterval = isMobile.value ? 40 : 33
  if (lastDrawTs && now - lastDrawTs < minInterval) {
    raf = requestAnimationFrame(tick)
    return
  }
  if (now - lastVisCheckTs >= 300) {
    lastVisCheckTs = now
    cachedHidden = c.offsetParent === null
  }
  // 全屏過場動畫播映或地圖板隱藏時跳過天氣粒子重繪；平時平滑節流至 30fps 大幅降低 CPU/GPU 負擔
  if (game.state?.pendingCutscene || cachedHidden) {
    lastTs = now
    lastDrawTs = now
    raf = requestAnimationFrame(tick)
    return
  }
  lastDrawTs = now
  const ctx = c.getContext('2d')
  if (!ctx) return
  const dt = Math.min(0.05, (now - (lastTs || now)) / 1000)
  lastTs = now
  const w = c.width
  const h = c.height
  ctx.clearRect(0, 0, w, h)

  const phase = props.atmosphere.phase

  if (mode === 'rain') {
    ctx.strokeStyle = phase === 'night' ? 'rgba(155, 200, 255, 0.42)' : phase === 'dusk' ? 'rgba(255, 210, 185, 0.44)' : 'rgba(198, 228, 255, 0.48)'
    ctx.lineWidth = 1.2
    for (const p of parts) {
      p.x += p.vx * dt
      p.y += p.vy * dt
      if (p.y > h + 16) {
        if (ripples.length < 18 && Math.random() < 0.35) {
          ripples.push({ x: p.x, y: rnd(h * 0.25, h - 10), r: 1, maxR: rnd(5, 9), a: 0.42 })
        }
        p.y = -14
        p.x = rnd(-20, w + 40)
      }
      if (p.x < -20) p.x = w + 10
      ctx.beginPath()
      ctx.moveTo(p.x, p.y)
      ctx.lineTo(p.x - 3, p.y + p.size)
      ctx.stroke()
    }
    // 雨滴落地小漣漪
    for (let i = ripples.length - 1; i >= 0; i--) {
      const rp = ripples[i]!
      rp.r += dt * 16
      rp.a -= dt * 0.9
      if (rp.a <= 0 || rp.r >= rp.maxR) { ripples.splice(i, 1); continue }
      ctx.strokeStyle = `rgba(210, 236, 255, ${rp.a.toFixed(2)})`
      ctx.beginPath()
      ctx.ellipse(rp.x, rp.y, rp.r, rp.r * 0.45, 0, 0, Math.PI * 2)
      ctx.stroke()
    }
  } else if (mode === 'snow') {
    for (const p of parts) {
      p.phase += dt * 1.8
      p.x += (p.vx + Math.sin(p.phase) * 14) * dt
      p.y += p.vy * dt
      if (p.y > h + 6) { p.y = -6; p.x = rnd(0, w) }
      if (p.x > w + 6) p.x = -6
      if (p.x < -6) p.x = w + 6
      ctx.fillStyle = phase === 'dusk' ? `rgba(255, 232, 214, ${p.alpha})` : `rgba(242, 248, 255, ${p.alpha})`
      ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size)
    }
  } else if (mode === 'sand') {
    for (const p of parts) {
      p.x += p.vx * dt
      p.y += p.vy * dt
      if (p.x > w + 8) { p.x = -8; p.y = rnd(0, h) }
      if (p.y > h + 8) p.y = -8
      ctx.fillStyle = `rgba(232, 192, 128, ${p.alpha})`
      ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size + 2, p.size)
    }
  } else if (mode === 'mist') {
    for (const p of parts) {
      p.x += p.vx * dt
      if (p.x - p.size > w) p.x = -p.size
      const grad = ctx.createRadialGradient(p.x, p.y, 4, p.x, p.y, p.size)
      const col = phase === 'night' ? '170, 195, 235' : phase === 'dusk' ? '255, 210, 185' : '242, 246, 250'
      grad.addColorStop(0, `rgba(${col}, ${p.alpha})`)
      grad.addColorStop(1, `rgba(${col}, 0)`)
      ctx.fillStyle = grad
      ctx.fillRect(p.x - p.size, p.y - p.size * 0.5, p.size * 2, p.size)
    }
  } else if (mode === 'fireflies') {
    for (const p of parts) {
      p.phase += dt * 2.4
      p.x += (p.vx + Math.cos(p.phase * 0.7) * 8) * dt
      p.y += (p.vy + Math.sin(p.phase * 0.9) * 8) * dt
      if (p.x < 0) p.x = w
      if (p.x > w) p.x = 0
      if (p.y < 0) p.y = h
      if (p.y > h) p.y = 0
      const pulse = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(p.phase))
      const a = p.alpha * pulse
      const g = ctx.createRadialGradient(p.x, p.y, 0.5, p.x, p.y, p.size * 3.2)
      g.addColorStop(0, `rgba(255, 240, 150, ${a.toFixed(2)})`)
      g.addColorStop(0.5, `rgba(255, 198, 72, ${(a * 0.45).toFixed(2)})`)
      g.addColorStop(1, 'rgba(255, 198, 72, 0)')
      ctx.fillStyle = g
      ctx.fillRect(p.x - p.size * 3.5, p.y - p.size * 3.5, p.size * 7, p.size * 7)
    }
  } else {
    // 晨光／夕陽柔金微塵
    const rgb = phase === 'dusk' ? '255, 198, 120' : '255, 244, 198'
    for (const p of parts) {
      p.phase += dt * 1.4
      p.x += p.vx * dt
      p.y += (p.vy + Math.sin(p.phase) * 4) * dt
      if (p.x > w + 6) p.x = -6
      if (p.y > h + 6) p.y = -6
      if (p.y < -6) p.y = h + 6
      const a = p.alpha * (0.5 + 0.5 * Math.sin(p.phase))
      ctx.fillStyle = `rgba(${rgb}, ${a.toFixed(2)})`
      ctx.fillRect(Math.round(p.x), Math.round(p.y), Math.ceil(p.size), Math.ceil(p.size))
    }
  }

  raf = requestAnimationFrame(tick)
}

function stopLoop() {
  if (raf) cancelAnimationFrame(raf)
  raf = 0
}

/** 依目前 runningMode 重設畫布尺寸並重新灑粒子 */
function startRunning() {
  stopLoop()
  const c = canvas.value
  if (!c) return
  const rect = c.getBoundingClientRect()
  c.width = Math.max(240, Math.round(rect.width || 640))
  c.height = Math.max(180, Math.round(rect.height || 440))
  c.getContext('2d')?.clearRect(0, 0, c.width, c.height)
  const mode = runningMode.value
  if (!mode) return
  seedParticles(mode, c.width, c.height)
  lastTs = 0
  lastDrawTs = 0
  raf = requestAnimationFrame(tick)
}

/** 換天氣：舊粒子先淡出，再換成新粒子淡入 */
function swapTo(mode: ParticleMode | null, immediate = false) {
  if (swapTimer) clearTimeout(swapTimer)
  swapTimer = undefined
  if (mode === runningMode.value && mode) {
    canvasOpacity.value = 1
    return
  }
  const apply = () => {
    swapTimer = undefined
    runningMode.value = mode
    startRunning()
    // 下一幀再把不透明度拉回 1，讓 CSS transition 生效
    requestAnimationFrame(() => { canvasOpacity.value = mode ? 1 : 0 })
  }
  if (immediate || !runningMode.value) {
    canvasOpacity.value = 0
    apply()
    return
  }
  canvasOpacity.value = 0
  swapTimer = setTimeout(apply, FADE_MS)
}

function onResize() {
  if (runningMode.value) startRunning()
}

function onVisible() {
  if (document.hidden) stopLoop()
  else if (runningMode.value && !raf) {
    lastTs = 0
    raf = requestAnimationFrame(tick)
  }
}

watch(wantedMode, (m) => swapTo(m))
onMounted(() => {
  swapTo(wantedMode.value, true)
  window.addEventListener('resize', onResize)
  document.addEventListener('visibilitychange', onVisible)
})
onBeforeUnmount(() => {
  stopLoop()
  if (swapTimer) clearTimeout(swapTimer)
  window.removeEventListener('resize', onResize)
  document.removeEventListener('visibilitychange', onVisible)
})
</script>

<template>
  <div class="map-atmo" aria-hidden="true">
    <div class="atmo-layer morning-wash" :style="{ opacity: fmt(mix.morning) }" />
    <div class="atmo-layer morning-beam" :style="{ opacity: fmt(mix.morning) }" />
    <div class="atmo-layer dusk-wash" :style="{ opacity: fmt(mix.dusk) }" />
    <div class="atmo-layer dusk-beam" :style="{ opacity: fmt(mix.dusk) }" />
    <div class="atmo-layer night-wash" :style="{ opacity: fmt(mix.night) }" />
    <div class="atmo-layer night-beam" :style="{ opacity: fmt(mix.night) }" />
    <div class="atmo-layer overcast" :style="{ opacity: fmt(overcast) }" />
    <div class="atmo-layer sand-haze" :style="{ opacity: fmt(sandHaze) }" />
    <canvas ref="canvas" class="atmo-layer atmo-canvas" :style="{ opacity: canvasOpacity }" />
  </div>
</template>

<style scoped>
.map-atmo {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 45;
  overflow: hidden;
}

.atmo-layer {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  /* 遊戲時間每跳一格（或休息、趕路一下子跳好幾小時）都用不透明度慢慢補間 */
  transition: opacity 4s linear;
  will-change: opacity;
}
.atmo-canvas {
  transition: opacity 1.2s ease;
}

/* === 早上：清透晨曦微金日光 === */
.morning-wash {
  background: linear-gradient(180deg, rgba(255, 246, 214, 0.09) 0%, rgba(255, 250, 232, 0.02) 55%, rgba(210, 232, 255, 0.05) 100%);
}
.morning-beam {
  background: radial-gradient(ellipse 72% 58% at 16% 10%, rgba(255, 242, 188, 0.20) 0%, rgba(255, 236, 175, 0.06) 46%, transparent 74%);
}

/* === 傍晚：星露谷落日橘金晚霞 === */
.dusk-wash {
  background: linear-gradient(125deg, rgba(255, 146, 62, 0.22) 0%, rgba(218, 92, 64, 0.18) 52%, rgba(96, 48, 98, 0.24) 100%);
}
.dusk-beam {
  background:
    radial-gradient(ellipse 78% 64% at 86% 14%, rgba(255, 178, 86, 0.30) 0%, rgba(255, 118, 56, 0.12) 44%, transparent 76%),
    radial-gradient(ellipse at center, transparent 58%, rgba(72, 26, 38, 0.24) 100%);
}

/* === 晚上：深邃月藍夜色 === */
.night-wash {
  background: linear-gradient(180deg, rgba(16, 28, 72, 0.46) 0%, rgba(22, 38, 88, 0.40) 60%, rgba(12, 20, 52, 0.52) 100%);
}
.night-beam {
  background:
    radial-gradient(ellipse 58% 48% at 50% 48%, rgba(255, 202, 118, 0.10) 0%, transparent 56%),
    radial-gradient(ellipse at center, transparent 44%, rgba(6, 10, 28, 0.46) 100%);
}

/* === 天氣色調 === */
.overcast {
  background: linear-gradient(180deg, rgba(40, 52, 72, 0.20) 0%, rgba(34, 46, 66, 0.10) 70%, rgba(34, 46, 66, 0.16) 100%);
  box-shadow: inset 0 0 90px rgba(24, 44, 72, 0.26);
}
.sand-haze {
  background: linear-gradient(100deg, rgba(214, 168, 96, 0.16) 0%, rgba(232, 196, 132, 0.10) 60%, rgba(196, 150, 86, 0.18) 100%);
}
</style>

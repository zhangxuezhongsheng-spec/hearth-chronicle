<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { locationById } from '@/engine/data'
import { useContent } from '@/stores/content'
import { useGame } from '@/stores/game'
import { usePrompts } from '@/stores/prompts'
import { APP_VERSION, hasSeenCurrentRelease, markCurrentReleaseSeen } from '@/data/releaseNotes'
import CreditsDialog from '../home/CreditsDialog.vue'
import ReleaseNotesDialog from '../home/ReleaseNotesDialog.vue'
import GameIcon from '../ui/GameIcon.vue'

// 寫實厚重中世紀石砌拱門開場舞台：
// 1. closed    ：寫實石砌拱門＋藍星芒掛旗＋搖曳鐵藝壁燈＋雙開哥德鐵藝百年橡木大門緊閉，門前懸浮「點擊開始遊戲」
// 2. unlocking ：厚重鐵栓解扣低沉悶響，門縫微透暖橘爐火
// 3. opening   ：柯南 OP 式沉穩緩慢向內雙開厚重木門（3.1 秒）＋多軌重型鐵軸隆隆摩擦吱呀音效，鏡頭緩緩穿門步入酒館
// 4. reveal    ：《爐火傳說 · HEARTHFIRE LEGENDS》看板在壁爐暖光、搖曳提燈與升騰火星中定格（2.6 秒）
// 5. blackout  ：沉穩黑屏轉場後無縫切入「創建角色」畫面

const emit = defineEmits<{ new: []; load: []; worlds: []; prompts: []; settings: [] }>()

const game = useGame()
const content = useContent()
const prompts = usePrompts()

type Stage = 'closed' | 'unlocking' | 'opening' | 'reveal' | 'blackout'
const stage = ref<Stage>('closed')
const showCredits = ref(false)
const showReleaseNotes = ref(false)
const canvasRef = ref<HTMLCanvasElement | null>(null)

function closeReleaseNotes() {
  showReleaseNotes.value = false
  markCurrentReleaseSeen()
}

const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'
const frameUrl = `${BASE}opening/gate-frame.webp`
const leftDoorUrl = `${BASE}opening/gate-door-left.webp`
const rightDoorUrl = `${BASE}opening/gate-door-right.webp`
const logoUrl = `${BASE}opening/hearthfire-logo.webp`

const cur = computed(() => game.resumeMeta)
const place = (id: string) => {
  try {
    return locationById(id).name
  } catch {
    return id
  }
}

const timers: number[] = []
function after(ms: number, fn: () => void) {
  const t = window.setTimeout(fn, ms)
  timers.push(t)
}
function clearTimers() {
  while (timers.length) window.clearTimeout(timers.pop()!)
}

/**
 * 多軌物理合成「厚重百年橡木鐵門緩緩開啟＋壁爐烈火」音效：
 * 1. 0.00s 沉重鐵栓撥開低頻撞擊（CLANG-THUD）
 * 2. 0.18s~3.20s 百斤木門拖動石門軸的次低頻隆隆震顫（45Hz~135Hz Brown Noise）
 * 3. 0.35s~2.85s 三段斷續低沉生鏽重鐵鉸鏈「咯吱……嘎吱……」共鳴
 * 4. 2.95s 重門抵住內牆的沉悶低頻餘震
 * 5. 0.50s~5.60s 門後撲面而來的溫暖壁爐火鳴與木柴劈啪聲
 */
function playHeavyGateSfx() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const now = ctx.currentTime

    // 總音量保護與溫暖壓縮
    const master = ctx.createGain()
    master.gain.setValueAtTime(0.85, now)
    master.connect(ctx.destination)

    // ── 聲軌 1：沉重鐵門栓拉開「咔—咚！」──
    const thudOsc = ctx.createOscillator()
    const thudGain = ctx.createGain()
    thudOsc.type = 'triangle'
    thudOsc.frequency.setValueAtTime(112, now)
    thudOsc.frequency.exponentialRampToValueAtTime(34, now + 0.24)
    thudGain.gain.setValueAtTime(0.32, now)
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28)
    thudOsc.connect(thudGain).connect(master)
    thudOsc.start(now)
    thudOsc.stop(now + 0.3)

    // 金屬門栓短促冷響
    for (const [freq, delay, vol] of [[420, 0.0, 0.08], [760, 0.015, 0.05], [1180, 0.02, 0.03]] as const) {
      const mOsc = ctx.createOscillator()
      const mGain = ctx.createGain()
      mOsc.type = 'square'
      mOsc.frequency.setValueAtTime(freq, now + delay)
      mOsc.frequency.exponentialRampToValueAtTime(freq * 0.78, now + delay + 0.12)
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.setValueAtTime(freq, now + delay)
      bp.Q.setValueAtTime(6, now + delay)
      mGain.gain.setValueAtTime(vol, now + delay)
      mGain.gain.exponentialRampToValueAtTime(0.0005, now + delay + 0.14)
      mOsc.connect(bp).connect(mGain).connect(master)
      mOsc.start(now + delay)
      mOsc.stop(now + delay + 0.16)
    }

    // ── 聲軌 2：巨石門框＋重型木軸次低頻隆隆摩擦（Brown Noise）──
    const rumbleLen = Math.floor(ctx.sampleRate * 3.4)
    const rumbleBuf = ctx.createBuffer(1, rumbleLen, ctx.sampleRate)
    const rData = rumbleBuf.getChannelData(0)
    let lastOut = 0
    for (let i = 0; i < rumbleLen; i++) {
      const white = Math.random() * 2 - 1
      lastOut = (lastOut + 0.02 * white) / 1.02
      rData[i] = lastOut * 3.8
    }
    const rumbleSrc = ctx.createBufferSource()
    rumbleSrc.buffer = rumbleBuf
    const rumbleLp = ctx.createBiquadFilter()
    rumbleLp.type = 'lowpass'
    rumbleLp.frequency.setValueAtTime(92, now + 0.18)
    rumbleLp.frequency.linearRampToValueAtTime(148, now + 1.5)
    rumbleLp.frequency.linearRampToValueAtTime(74, now + 3.2)
    const rumbleGain = ctx.createGain()
    rumbleGain.gain.setValueAtTime(0.0001, now + 0.18)
    rumbleGain.gain.linearRampToValueAtTime(0.42, now + 0.65)
    rumbleGain.gain.linearRampToValueAtTime(0.32, now + 2.4)
    rumbleGain.gain.exponentialRampToValueAtTime(0.0001, now + 3.35)
    rumbleSrc.connect(rumbleLp).connect(rumbleGain).connect(master)
    rumbleSrc.start(now + 0.18)
    rumbleSrc.stop(now + 3.45)

    // ── 聲軌 3：三段低沉厚重老鐵鉸鏈「咯吱……嘎吱……」──
    const creaks = [
      { t0: 0.34, dur: 0.78, fStart: 58, fPeak: 82, fEnd: 64, q: 7.5, gain: 0.085, res: 215 },
      { t0: 1.22, dur: 0.92, fStart: 66, fPeak: 94, fEnd: 56, q: 8.2, gain: 0.095, res: 245 },
      { t0: 2.28, dur: 0.68, fStart: 54, fPeak: 72, fEnd: 46, q: 6.8, gain: 0.068, res: 185 },
    ]
    for (const c of creaks) {
      const osc = ctx.createOscillator()
      const lfo = ctx.createOscillator()
      const lfoGain = ctx.createGain()
      const filt1 = ctx.createBiquadFilter()
      const filt2 = ctx.createBiquadFilter()
      const g = ctx.createGain()

      osc.type = 'sawtooth'
      osc.frequency.setValueAtTime(c.fStart, now + c.t0)
      osc.frequency.linearRampToValueAtTime(c.fPeak, now + c.t0 + c.dur * 0.45)
      osc.frequency.linearRampToValueAtTime(c.fEnd, now + c.t0 + c.dur)

      // 慢速不規則粘滑摩擦顫動（stick-slip）
      lfo.frequency.setValueAtTime(11, now + c.t0)
      lfo.frequency.linearRampToValueAtTime(6.5, now + c.t0 + c.dur)
      lfoGain.gain.setValueAtTime(7.5, now + c.t0)
      lfo.connect(lfoGain).connect(osc.frequency)

      filt1.type = 'bandpass'
      filt1.frequency.setValueAtTime(c.res, now + c.t0)
      filt1.Q.setValueAtTime(c.q, now + c.t0)

      filt2.type = 'lowpass'
      filt2.frequency.setValueAtTime(520, now + c.t0)

      g.gain.setValueAtTime(0.0001, now + c.t0)
      g.gain.linearRampToValueAtTime(c.gain, now + c.t0 + c.dur * 0.25)
      g.gain.linearRampToValueAtTime(c.gain * 0.75, now + c.t0 + c.dur * 0.72)
      g.gain.exponentialRampToValueAtTime(0.0001, now + c.t0 + c.dur)

      osc.connect(filt1).connect(filt2).connect(g).connect(master)
      osc.start(now + c.t0)
      lfo.start(now + c.t0)
      osc.stop(now + c.t0 + c.dur + 0.05)
      lfo.stop(now + c.t0 + c.dur + 0.05)
    }

    // ── 聲軌 4：重門完全敞開抵住石牆的低沉餘震「咚……」──
    const stopOsc = ctx.createOscillator()
    const stopGain = ctx.createGain()
    stopOsc.type = 'sine'
    stopOsc.frequency.setValueAtTime(58, now + 2.95)
    stopOsc.frequency.exponentialRampToValueAtTime(24, now + 3.48)
    stopGain.gain.setValueAtTime(0.0001, now + 2.92)
    stopGain.gain.linearRampToValueAtTime(0.24, now + 2.98)
    stopGain.gain.exponentialRampToValueAtTime(0.0005, now + 3.55)
    stopOsc.connect(stopGain).connect(master)
    stopOsc.start(now + 2.92)
    stopOsc.stop(now + 3.6)

    // ── 聲軌 5：門後壁爐烈火呼嘯與干柴噼啪聲 ──
    const fireLen = Math.floor(ctx.sampleRate * 5.2)
    const fireBuf = ctx.createBuffer(1, fireLen, ctx.sampleRate)
    const fData = fireBuf.getChannelData(0)
    let b0 = 0, b1 = 0, b2 = 0
    for (let i = 0; i < fireLen; i++) {
      const w = Math.random() * 2 - 1
      b0 = 0.997 * b0 + w * 0.029
      b1 = 0.985 * b1 + w * 0.032
      b2 = 0.950 * b2 + w * 0.048
      const crackle = Math.random() < 0.002 ? (Math.random() - 0.5) * 0.72 : 0
      fData[i] = (b0 + b1 + b2) * 0.48 + crackle
    }
    const fireSrc = ctx.createBufferSource()
    fireSrc.buffer = fireBuf
    const fireLp = ctx.createBiquadFilter()
    fireLp.type = 'lowpass'
    fireLp.frequency.setValueAtTime(340, now + 0.45)
    fireLp.frequency.linearRampToValueAtTime(1250, now + 3.1)
    const fireGain = ctx.createGain()
    fireGain.gain.setValueAtTime(0.0001, now + 0.45)
    fireGain.gain.linearRampToValueAtTime(0.14, now + 2.9)
    fireGain.gain.linearRampToValueAtTime(0.11, now + 4.9)
    fireGain.gain.exponentialRampToValueAtTime(0.0001, now + 5.7)
    fireSrc.connect(fireLp).connect(fireGain).connect(master)
    fireSrc.start(now + 0.45)
    fireSrc.stop(now + 5.75)

    window.setTimeout(() => { void ctx.close().catch(() => {}) }, 6400)
  } catch {
    // 靜默略過無音效環境
  }
}

function beginOpening() {
  if (stage.value !== 'closed') return
  playHeavyGateSfx()
  // 1) 重型鐵栓拉開蓄力，門縫初露微弱爐火光
  stage.value = 'unlocking'
  // 2) 沉穩緩慢向內雙開百年橡木鐵門（約 3.1 秒）
  after(260, () => {
    stage.value = 'opening'
  })
  // 3) 鏡頭穿過拱門，酒館壁爐招牌《爐火傳說 · HEARTHFIRE LEGENDS》完全定格展示
  after(2850, () => {
    stage.value = 'reveal'
  })
  // 4) 優雅黑屏轉場
  after(5750, () => {
    stage.value = 'blackout'
  })
  // 5) 黑幕落定後無縫切入創建角色
  after(6750, () => {
    emit('new')
  })
}

function skipToCreate() {
  if (stage.value === 'closed' || stage.value === 'blackout') return
  clearTimers()
  stage.value = 'blackout'
  after(650, () => emit('new'))
}

function onKeyDown(e: KeyboardEvent) {
  if (showCredits.value || showReleaseNotes.value) return
  if (e.key === 'Enter' || e.key === ' ') {
    if (stage.value === 'closed') {
      e.preventDefault()
      beginOpening()
    } else if (stage.value === 'opening' || stage.value === 'reveal') {
      e.preventDefault()
      skipToCreate()
    }
  }
}

// ---- 實時 Canvas 爐火餘燼火星與微塵粒子 ----
interface Ember {
  x: number
  y: number
  r: number
  vx: number
  vy: number
  alpha: number
  life: number
  maxLife: number
  hue: number
  swayPhase: number
  swayAmp: number
}

let rafId = 0
function startEmbers() {
  const canvas = canvasRef.value
  if (!canvas) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  let w = 0
  let h = 0
  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    w = window.innerWidth
    h = window.innerHeight
    canvas.width = Math.floor(w * dpr)
    canvas.height = Math.floor(h * dpr)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  }
  resize()
  window.addEventListener('resize', resize)

  const embers: Ember[] = []
  const spawn = (active: boolean): Ember => {
    const spread = active ? w * 0.62 : w
    const baseX = active ? w * 0.5 + (Math.random() - 0.5) * spread : Math.random() * w
    return {
      x: baseX,
      y: h + 10 + Math.random() * 80,
      r: 1.0 + Math.random() * 2.6,
      vx: (Math.random() - 0.5) * 0.3,
      vy: -(0.45 + Math.random() * 1.35),
      alpha: 0.4 + Math.random() * 0.55,
      life: 0,
      maxLife: 190 + Math.random() * 230,
      hue: 22 + Math.random() * 24,
      swayPhase: Math.random() * Math.PI * 2,
      swayAmp: 0.3 + Math.random() * 0.78,
    }
  }

  for (let i = 0; i < 36; i++) {
    const e = spawn(false)
    e.y = Math.random() * h
    e.life = Math.random() * e.maxLife * 0.7
    embers.push(e)
  }

  const tick = () => {
    ctx.clearRect(0, 0, w, h)
    const active = stage.value === 'opening' || stage.value === 'reveal'
    const targetCount = active ? 82 : 24
    while (embers.length < targetCount) embers.push(spawn(active))

    for (let i = embers.length - 1; i >= 0; i--) {
      const e = embers[i]!
      e.life++
      e.swayPhase += 0.024
      e.x += e.vx + Math.sin(e.swayPhase) * e.swayAmp * (active ? 1.15 : 0.45)
      e.y += e.vy * (active ? 1.25 : 0.55)
      if (e.life > e.maxLife || e.y < -20) {
        embers[i] = spawn(active)
        continue
      }
      const prog = e.life / e.maxLife
      const fade = prog < 0.15 ? prog / 0.15 : prog > 0.7 ? (1 - prog) / 0.3 : 1
      const a = Math.max(0, Math.min(1, e.alpha * fade * (active ? 1 : 0.38)))

      const grad = ctx.createRadialGradient(e.x, e.y, 0, e.x, e.y, e.r * 3.4)
      grad.addColorStop(0, `hsla(${e.hue + 14}, 100%, 88%, ${a})`)
      grad.addColorStop(0.4, `hsla(${e.hue}, 100%, 56%, ${a * 0.72})`)
      grad.addColorStop(1, `hsla(${e.hue - 8}, 100%, 38%, 0)`)
      ctx.fillStyle = grad
      ctx.beginPath()
      ctx.arc(e.x, e.y, e.r * 3.4, 0, Math.PI * 2)
      ctx.fill()
    }
    rafId = window.requestAnimationFrame(tick)
  }
  rafId = window.requestAnimationFrame(tick)

  onBeforeUnmount(() => {
    window.removeEventListener('resize', resize)
  })
}

onMounted(() => {
  window.addEventListener('keydown', onKeyDown)
  startEmbers()
  if (!hasSeenCurrentRelease()) {
    showReleaseNotes.value = true
  }
})

onBeforeUnmount(() => {
  clearTimers()
  window.cancelAnimationFrame(rafId)
  window.removeEventListener('keydown', onKeyDown)
})
</script>

<template>
  <section
    class="opening-stage"
    :class="`stage-${stage}`"
    aria-label="爐火傳說開場大門"
  >
    <!-- 1. 門後幽深溫暖的壁爐酒館大廳與《爐火傳說》招牌 -->
    <div class="tavern-interior">
      <div class="hearth-glow" aria-hidden="true" />
      <div class="light-rays" aria-hidden="true" />

      <div class="logo-stage">
        <div class="logo-aura" aria-hidden="true" />
        <div class="logo-wrap">
          <img :src="logoUrl" alt="爐火傳說 HEARTHFIRE LEGENDS" class="logo-img" draggable="false" />
          <span class="lantern-glow left" aria-hidden="true" />
          <span class="lantern-glow right" aria-hidden="true" />
          <span class="logo-sheen" aria-hidden="true" />
        </div>
      </div>
    </div>

    <!-- 2. 寫實厚重石砌拱門＋雙開哥德鐵藝百年橡木大門（1:1 亞像素精準咬合） -->
    <div class="gate-camera" aria-hidden="true">
      <div class="gate-assembly">
        <!-- 門洞 3D 透視空腔：兩扇寫實橡木門在此繞石柱合頁沉穩向內旋轉 -->
        <div class="door-cavity">
          <!-- 開鎖蓄力時門縫洩出的暖橘爐火細光 -->
          <div class="seam-glint" />

          <!-- 左扇百年橡木哥德鐵藝門（含門內側厚重木邊） -->
          <div class="door-wing left">
            <img :src="leftDoorUrl" alt="" class="door-tex" draggable="false" />
            <div class="door-shade" />
            <div class="door-edge" />
          </div>

          <!-- 右扇百年橡木哥德鐵藝門（含門內側厚重木邊） -->
          <div class="door-wing right">
            <img :src="rightDoorUrl" alt="" class="door-tex" draggable="false" />
            <div class="door-shade" />
            <div class="door-edge" />
          </div>
        </div>

        <!-- 石砌拱門外框（壓在兩扇木門前方，讓木門向內推開時真實收入石拱門洞深處！） -->
        <img :src="frameUrl" alt="" class="gate-frame" draggable="false" />

        <!-- 石柱兩側哥德鐵藝壁燈的實時搖曳暖橘火光 -->
        <span class="wall-torch left" />
        <span class="wall-torch right" />
      </div>
      <!-- 電影級暗角壓邊 -->
      <div class="cinema-vignette" />
    </div>

    <!-- 3. 實時升騰的爐火餘燼粒子層 -->
    <canvas ref="canvasRef" class="embers-canvas" aria-hidden="true" />

    <!-- 4. 門緊閉時的前景互動層：與底部快捷欄同處垂直 Flex 文件流，手機豎屏／橫屏絕不重疊 -->
    <div
      v-if="stage === 'closed'"
      class="closed-overlay"
      @click="beginOpening"
    >
      <!-- 手機豎屏頂部克制標題徽記（電腦寬屏維持純淨大門構圖） -->
      <div class="mobile-crest" aria-hidden="true">
        <span class="crest-title">爐火傳說</span>
        <span class="crest-en">HEARTHFIRE LEGENDS</span>
      </div>

      <div class="closed-spacer" aria-hidden="true" />

      <div class="closed-bottom">
        <button type="button" class="start-trigger" @click.stop="beginOpening">
          <span class="start-ornament" aria-hidden="true">❖</span>
          <span class="start-main">點擊開始遊戲</span>
          <span class="start-sub">推開百年橡木大門・踏入爐火與骰子的世界</span>
        </button>

        <!-- 5. 門前底部極克制快捷欄 -->
        <footer
          class="gate-dock"
          @click.stop
        >
          <div class="dock-links">
            <button v-if="cur" type="button" class="dock-btn resume" @click="game.continueGame()">
              <GameIcon name="right" :size="14" />
              <span>繼續冒險（{{ cur.pcName }} Lv.{{ cur.level }}・{{ place(cur.location) }}）</span>
            </button>
            <button type="button" class="dock-btn" @click="emit('load')">
              <GameIcon name="saves" :size="14" />
              <span>讀取存檔</span>
            </button>
            <button type="button" class="dock-btn" @click="emit('worlds')">
              <GameIcon name="world" :size="14" />
              <span>世界（{{ content.activeName }}）</span>
            </button>
            <button type="button" class="dock-btn" @click="emit('prompts')">
              <GameIcon name="script" :size="14" />
              <span>提示詞（{{ prompts.activeName }}）</span>
            </button>
            <button type="button" class="dock-btn" @click="emit('settings')">
              <GameIcon name="settings" :size="14" />
              <span>設定</span>
            </button>
            <button type="button" class="dock-btn" @click="showCredits = true">
              <GameIcon name="info" :size="14" />
              <span>致謝</span>
            </button>
          </div>
          <div class="dock-right">
            <button
              type="button"
              class="dock-btn version-pill"
              title="查看當前版本與更新說明"
              @click="showReleaseNotes = true"
            >
              <span class="ver-dot" aria-hidden="true" />
              <span class="ver-num">{{ APP_VERSION }}</span>
              <span class="ver-label">更新說明</span>
            </button>
            <div class="dock-age" title="本遊戲含成人向內容，僅供年滿 18 歲的玩家遊玩。可在「設定」中調整內容篩選。">
              <span class="age-pill">18+</span>
            </div>
          </div>
        </footer>
      </div>
    </div>

    <!-- 6. 播放中點擊任意處跳過轉場 -->
    <button
      v-if="stage === 'opening' || stage === 'reveal'"
      type="button"
      class="skip-hint"
      @click="skipToCreate"
    >
      點擊任意處跳過轉場 →
    </button>
    <div
      v-if="stage === 'opening' || stage === 'reveal'"
      class="skip-surface"
      aria-hidden="true"
      @click="skipToCreate"
    />

    <!-- 7. 黑屏轉場幕布 -->
    <div class="blackout-veil" aria-hidden="true" />

    <CreditsDialog :open="showCredits" @close="showCredits = false" />
    <ReleaseNotesDialog :open="showReleaseNotes" @close="closeReleaseNotes" />
  </section>
</template>

<style scoped>
.opening-stage {
  position: fixed;
  inset: 0;
  z-index: 60;
  overflow: hidden;
  background: #0b0705;
  user-select: none;
}

/* ── 1. 門後壁爐酒館大廳與《爐火傳說》招牌 ── */
.tavern-interior {
  position: absolute;
  inset: 0;
  z-index: 1;
  display: grid;
  place-items: center;
  background:
    radial-gradient(ellipse 68% 60% at 50% 54%, rgba(182, 78, 18, 0.44), rgba(56, 20, 8, 0.78) 54%, #0b0503 94%),
    radial-gradient(circle at 50% 106%, rgba(255, 134, 34, 0.56), transparent 52%),
    linear-gradient(180deg, #100704 0%, #241108 56%, #140804 100%);
  transform: scale(0.92);
  transition: transform 3.8s cubic-bezier(0.22, 0.58, 0.26, 1);
}
.stage-opening .tavern-interior,
.stage-reveal .tavern-interior,
.stage-blackout .tavern-interior {
  transform: scale(1.03);
}

.hearth-glow {
  position: absolute;
  left: 50%;
  bottom: -14%;
  width: 112vw;
  height: 62vh;
  transform: translateX(-50%);
  background: radial-gradient(ellipse at 50% 78%, rgba(255, 132, 28, 0.62), rgba(224, 72, 14, 0.28) 44%, transparent 72%);
  filter: blur(22px);
  opacity: 0.42;
  animation: hearthBreath 3.1s ease-in-out infinite alternate;
  pointer-events: none;
}
.stage-opening .hearth-glow,
.stage-reveal .hearth-glow {
  opacity: 0.94;
}

.light-rays {
  position: absolute;
  inset: -10%;
  background:
    conic-gradient(from 195deg at 50% 42%,
      transparent 0deg,
      rgba(255, 194, 102, 0.14) 14deg,
      transparent 30deg,
      rgba(255, 162, 66, 0.11) 46deg,
      transparent 66deg,
      rgba(255, 206, 118, 0.14) 84deg,
      transparent 104deg);
  filter: blur(18px);
  opacity: 0;
  transform: scale(0.9);
  transition: opacity 2.2s ease, transform 3.4s ease;
  pointer-events: none;
}
.stage-opening .light-rays,
.stage-reveal .light-rays {
  opacity: 0.88;
  transform: scale(1.08);
}

.logo-stage {
  position: relative;
  width: min(76vw, 820px);
  display: grid;
  place-items: center;
  opacity: 0;
  transform: translateY(16px) scale(0.72);
  filter: brightness(0.55);
  transition:
    opacity 2.1s cubic-bezier(0.22, 0.61, 0.36, 1) 0.45s,
    transform 3.1s cubic-bezier(0.2, 0.56, 0.24, 1) 0.3s,
    filter 2.4s ease 0.45s;
}
.stage-opening .logo-stage {
  opacity: 1;
  transform: translateY(0) scale(0.94);
  filter: brightness(1.03);
}
.stage-reveal .logo-stage,
.stage-blackout .logo-stage {
  opacity: 1;
  transform: translateY(-4px) scale(1.02);
  filter: brightness(1.08);
}

.logo-aura {
  position: absolute;
  inset: -12% -14%;
  background: radial-gradient(ellipse at 50% 52%, rgba(255, 146, 40, 0.44), rgba(196, 68, 16, 0.16) 52%, transparent 74%);
  filter: blur(28px);
  animation: auraPulse 2.8s ease-in-out infinite alternate;
  pointer-events: none;
}

.logo-wrap {
  position: relative;
  width: 100%;
  overflow: hidden;
  border-radius: 18px;
}
.logo-img {
  display: block;
  width: 100%;
  height: auto;
  filter: drop-shadow(0 18px 34px rgba(0, 0, 0, 0.88)) drop-shadow(0 0 26px rgba(255, 142, 36, 0.34));
}

.lantern-glow {
  position: absolute;
  top: 40.5%;
  width: 9%;
  aspect-ratio: 1;
  border-radius: 50%;
  transform: translate(-50%, -50%);
  background: radial-gradient(circle, rgba(255, 232, 152, 0.88) 0%, rgba(255, 148, 38, 0.5) 42%, transparent 74%);
  mix-blend-mode: screen;
  filter: blur(4px);
  pointer-events: none;
  animation: lanternFlicker 1.9s ease-in-out infinite alternate;
}
.lantern-glow.left { left: 11.4%; }
.lantern-glow.right { left: 88.6%; animation-delay: -0.85s; }

.logo-sheen {
  position: absolute;
  inset: 0;
  background: linear-gradient(112deg, transparent 36%, rgba(255, 234, 174, 0.26) 49%, rgba(255, 196, 98, 0.11) 54%, transparent 66%);
  transform: translateX(-115%);
  mix-blend-mode: screen;
  pointer-events: none;
}
.stage-reveal .logo-sheen {
  animation: logoSweep 2.1s cubic-bezier(0.25, 0.46, 0.45, 0.94) forwards;
}

/* ── 2. 寫實石砌拱門與百年橡木鐵藝雙開門舞台 ── */
.gate-camera {
  position: absolute;
  inset: 0;
  z-index: 4;
  overflow: hidden;
  pointer-events: none;
  /* 鏡頭在門開後半段緩慢穿過石砌拱門步入酒館大廳 */
  transform: scale(1);
  opacity: 1;
  transition:
    transform 3.4s cubic-bezier(0.25, 0.46, 0.28, 1),
    opacity 1.15s ease 1.95s;
}
.stage-opening .gate-camera,
.stage-reveal .gate-camera,
.stage-blackout .gate-camera {
  transform: scale(1.62);
  opacity: 0;
}

/* 以原圖 1218:990 嚴格 cover 全螢幕並強制幾何正中對齊（修正手機豎屏 Grid 左對齊導致只看得到左旗幟的問題） */
.gate-assembly {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  width: max(100vw, calc(100dvh * 1218 / 990));
  aspect-ratio: 1218 / 990;
}

/* 門洞 3D 透視區（對應原圖 1218x990 裡精準測得的門洞矩形） */
.door-cavity {
  position: absolute;
  left: 22.9885%;
  top: 8.8889%;
  width: 53.7767%;
  height: 87.8788%;
  z-index: 2;
  perspective: 1350px;
  perspective-origin: 50% 50%;
  transform-style: preserve-3d;
}

/* 開鎖瞬間門縫洩出的細微暖橘爐火，開門立刻消散不留豎條 */
.seam-glint {
  position: absolute;
  top: 1%;
  bottom: 1%;
  left: 50.22%;
  width: 4px;
  transform: translateX(-50%);
  z-index: 4;
  background: linear-gradient(180deg, transparent, rgba(255, 166, 62, 0.55) 38%, rgba(255, 132, 32, 0.8) 78%, transparent);
  box-shadow: 0 0 14px 3px rgba(255, 136, 36, 0.42);
  opacity: 0.35;
  transition: opacity 0.35s ease, width 0.3s ease, box-shadow 0.3s ease;
}
.stage-unlocking .seam-glint {
  width: 12px;
  opacity: 0.95;
  box-shadow: 0 0 42px 14px rgba(255, 162, 54, 0.85);
}
.stage-opening .seam-glint,
.stage-reveal .seam-glint,
.stage-blackout .seam-glint {
  opacity: 0;
  width: 24px;
}

/* 左右寫實百年橡木哥德鐵藝門扇 */
.door-wing {
  position: absolute;
  top: 0;
  height: 100%;
  transform-style: preserve-3d;
  backface-visibility: visible;
  /* 柯南 OP 式沉穩厚重緩慢向內雙開（約 3.1 秒） */
  transition: transform 3.1s cubic-bezier(0.24, 0.46, 0.22, 1);
}
.door-wing.left {
  left: 0;
  width: 50.2290%; /* 329 / 655 */
  transform-origin: left center;
}
.door-wing.right {
  right: 0;
  width: 49.7710%; /* 326 / 655 */
  transform-origin: right center;
}

.stage-opening .door-wing.left,
.stage-reveal .door-wing.left,
.stage-blackout .door-wing.left {
  transform: rotateY(80deg);
}
.stage-opening .door-wing.right,
.stage-reveal .door-wing.right,
.stage-blackout .door-wing.right {
  transform: rotateY(-80deg);
}

.door-tex {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: fill;
  transition: filter 2.8s ease;
}
/* 門扇旋入拱門內部幽暗處時呈現真實環境光遮蔽壓暗 */
.stage-opening .door-tex,
.stage-reveal .door-tex,
.stage-blackout .door-tex {
  filter: brightness(0.42) contrast(1.08);
}

/* 門扇旋轉時加強內側立體壓暗漸變 */
.door-shade {
  position: absolute;
  inset: 0;
  opacity: 0;
  transition: opacity 2.6s ease;
  pointer-events: none;
}
.door-wing.left .door-shade {
  background: linear-gradient(90deg, rgba(0, 0, 0, 0.65), rgba(0, 0, 0, 0.15) 65%, rgba(255, 152, 52, 0.12));
}
.door-wing.right .door-shade {
  background: linear-gradient(270deg, rgba(0, 0, 0, 0.65), rgba(0, 0, 0, 0.15) 65%, rgba(255, 152, 52, 0.12));
}
.stage-opening .door-shade,
.stage-reveal .door-shade {
  opacity: 1;
}

/* 厚重百年橡木門的真實 3D 側邊厚度面（開門時可清楚看到厚實門板切面！） */
.door-edge {
  position: absolute;
  top: 28%;
  bottom: 0.4%;
  width: 18px;
  background: linear-gradient(180deg, #2a180d 0%, #3b2314 35%, #24140a 72%, #190d06 100%);
  box-shadow: inset 0 0 6px rgba(0, 0, 0, 0.85), inset 0 0 2px rgba(255, 174, 82, 0.22);
}
.door-wing.left .door-edge {
  right: 0;
  transform-origin: right center;
  transform: rotateY(-90deg);
}
.door-wing.right .door-edge {
  left: 0;
  transform-origin: left center;
  transform: rotateY(90deg);
}

/* 石砌拱門前景外框（壓在兩扇木門前方！） */
.gate-frame {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: fill;
  z-index: 5;
  pointer-events: none;
}

/* 石柱兩側鐵藝壁燈的實時搖曳暖火微光 */
.wall-torch {
  position: absolute;
  z-index: 6;
  width: 12%;
  aspect-ratio: 1;
  border-radius: 50%;
  transform: translate(-50%, -50%);
  background: radial-gradient(circle, rgba(255, 224, 136, 0.68) 0%, rgba(255, 138, 32, 0.36) 36%, rgba(210, 74, 14, 0.12) 62%, transparent 78%);
  mix-blend-mode: screen;
  filter: blur(6px);
  pointer-events: none;
  animation: torchFlicker 2.1s ease-in-out infinite alternate;
}
.wall-torch.left { left: 14.61%; top: 45.15%; }
.wall-torch.right { left: 85.47%; top: 45.35%; animation-delay: -1.05s; }

.cinema-vignette {
  position: absolute;
  inset: 0;
  z-index: 7;
  box-shadow: inset 0 0 130px 28px rgba(0, 0, 0, 0.72);
  pointer-events: none;
}

/* ── 3. 餘燼粒子 Canvas ── */
.embers-canvas {
  position: absolute;
  inset: 0;
  z-index: 8;
  pointer-events: none;
}

/* ── 4. 門緊閉時「點擊開始遊戲」與底部快捷欄（同一垂直文件流，徹底杜絕重疊） ── */
.closed-overlay {
  position: absolute;
  inset: 0;
  z-index: 15;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  justify-content: space-between;
  padding-top: env(safe-area-inset-top, 0px);
  cursor: pointer;
}
.mobile-crest {
  display: none;
  flex: none;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  padding: 22px 16px 12px;
  background: linear-gradient(180deg, rgba(8, 5, 3, 0.72), transparent);
  pointer-events: none;
}
.crest-title {
  font-family: 'Noto Serif TC', 'Noto Serif SC', Georgia, serif;
  font-size: 1.85rem;
  font-weight: 800;
  letter-spacing: 0.36em;
  padding-left: 0.36em;
  background: linear-gradient(180deg, #fff6d6 0%, #ebbe62 56%, #a66c22 100%);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  filter: drop-shadow(0 2px 8px rgba(0, 0, 0, 0.92));
}
.crest-en {
  font-size: 0.68rem;
  letter-spacing: 0.28em;
  padding-left: 0.28em;
  color: rgba(232, 198, 136, 0.78);
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.9);
}
.closed-spacer {
  flex: 1 1 auto;
  min-height: 24px;
}
.closed-bottom {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 18px;
  width: 100%;
  background: linear-gradient(180deg, transparent 0%, rgba(8, 5, 3, 0.72) 45%, rgba(8, 5, 3, 0.95) 100%);
  padding-top: 24px;
}

.start-trigger {
  all: unset;
  cursor: pointer;
  box-sizing: border-box;
  max-width: calc(100vw - 28px);
  display: grid;
  justify-items: center;
  text-align: center;
  gap: 6px;
  padding: 15px 46px 16px;
  border-radius: 8px;
  background: linear-gradient(180deg, rgba(22, 13, 8, 0.86), rgba(12, 7, 4, 0.94));
  border: 1px solid rgba(208, 164, 92, 0.62);
  box-shadow:
    0 14px 36px rgba(0, 0, 0, 0.86),
    0 0 28px rgba(214, 126, 36, 0.24),
    inset 0 1px 0 rgba(255, 224, 164, 0.28),
    inset 0 -1px 0 rgba(0, 0, 0, 0.8);
  transition: transform 0.28s ease, border-color 0.28s ease, box-shadow 0.28s ease;
  animation: startBreath 2.8s ease-in-out infinite alternate;
}
.start-trigger:hover {
  transform: translateY(-2px) scale(1.025);
  border-color: rgba(248, 206, 126, 0.92);
  box-shadow:
    0 18px 42px rgba(0, 0, 0, 0.9),
    0 0 44px rgba(242, 152, 48, 0.52),
    inset 0 1px 0 rgba(255, 236, 186, 0.45);
}

.start-ornament {
  font-size: 0.72rem;
  color: rgba(232, 184, 98, 0.78);
  letter-spacing: 0.2em;
  line-height: 1;
}

.start-main {
  font-family: 'Noto Serif SC', 'Source Han Serif SC', Georgia, serif;
  font-size: clamp(1.38rem, 2.4vw, 2.05rem);
  font-weight: 800;
  letter-spacing: 0.34em;
  padding-left: 0.34em;
  background: linear-gradient(180deg, #fff5d4 0%, #e9ba62 54%, #a86c22 100%);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  filter: drop-shadow(0 2px 3px rgba(0, 0, 0, 0.95));
}

.start-sub {
  font-size: 0.82rem;
  letter-spacing: 0.14em;
  color: rgba(224, 198, 156, 0.82);
  line-height: 1.45;
}

/* ── 5. 門前底部極克制快捷欄（自然接在開始按鈕下方，不再覆蓋按鈕） ── */
.gate-dock {
  width: 100%;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 20px calc(14px + env(safe-area-inset-bottom, 0px));
  opacity: 0.86;
  cursor: default;
  transition: opacity 0.25s ease;
}
.gate-dock:hover { opacity: 1; }

.dock-links {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.dock-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  font-size: 0.82rem;
  border-radius: 999px;
  color: #e2caa0;
  background: rgba(22, 14, 9, 0.8);
  border: 1px solid rgba(196, 154, 82, 0.32);
  cursor: pointer;
  transition: border-color 0.2s ease, background 0.2s ease, color 0.2s ease;
}
.dock-btn:hover {
  border-color: rgba(240, 194, 110, 0.82);
  background: rgba(48, 28, 15, 0.92);
  color: #fff2ce;
}
.dock-btn.resume {
  border-color: rgba(232, 178, 84, 0.65);
  background: rgba(88, 48, 16, 0.82);
  color: #ffebc0;
  font-weight: 700;
}

.dock-right {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.version-pill {
  border-color: rgba(232, 186, 98, 0.56);
  background: rgba(34, 21, 11, 0.86);
  color: #f6dc9f;
  font-weight: 700;
  gap: 6px;
}
.ver-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #f5b942;
  box-shadow: 0 0 8px rgba(245, 185, 66, 0.85);
}
.ver-num {
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.03em;
}
.ver-label {
  font-weight: 500;
  opacity: 0.86;
}

.age-pill {
  display: inline-grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  border: 1.5px solid rgba(208, 86, 72, 0.72);
  color: rgba(226, 108, 92, 0.88);
  font-size: 0.7rem;
  font-weight: 800;
  background: rgba(10, 6, 4, 0.72);
  cursor: help;
}

/* ── 6. 跳過提示 ── */
.skip-surface {
  position: absolute;
  inset: 0;
  z-index: 16;
  cursor: pointer;
}
.skip-hint {
  position: fixed;
  right: 22px;
  bottom: 18px;
  z-index: 18;
  padding: 6px 14px;
  border-radius: 999px;
  font-size: 0.78rem;
  letter-spacing: 0.08em;
  color: rgba(240, 218, 178, 0.68);
  background: rgba(14, 9, 5, 0.56);
  border: 1px solid rgba(214, 170, 96, 0.28);
  cursor: pointer;
  transition: color 0.2s ease, border-color 0.2s ease;
}
.skip-hint:hover {
  color: #fff2d0;
  border-color: rgba(244, 200, 118, 0.75);
}

/* ── 7. 優雅黑屏轉場幕布 ── */
.blackout-veil {
  position: absolute;
  inset: 0;
  z-index: 30;
  background: #040302;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.88s cubic-bezier(0.4, 0, 0.2, 1);
}
.stage-blackout .blackout-veil {
  opacity: 1;
  pointer-events: auto;
}

/* ── 關鍵影格 ── */
@keyframes hearthBreath {
  0% { transform: translateX(-50%) scale(0.96); filter: blur(22px) brightness(0.92); }
  100% { transform: translateX(-50%) scale(1.06); filter: blur(26px) brightness(1.16); }
}
@keyframes auraPulse {
  0% { opacity: 0.68; transform: scale(0.96); }
  100% { opacity: 1; transform: scale(1.05); }
}
@keyframes lanternFlicker {
  0% { opacity: 0.68; transform: translate(-50%, -50%) scale(0.9); }
  45% { opacity: 1; transform: translate(-50%, -50%) scale(1.12); }
  72% { opacity: 0.78; transform: translate(-50%, -50%) scale(0.96); }
  100% { opacity: 0.96; transform: translate(-50%, -50%) scale(1.06); }
}
@keyframes torchFlicker {
  0% { opacity: 0.62; transform: translate(-50%, -50%) scale(0.92); }
  40% { opacity: 0.95; transform: translate(-50%, -50%) scale(1.08); }
  75% { opacity: 0.72; transform: translate(-50%, -50%) scale(0.97); }
  100% { opacity: 0.92; transform: translate(-50%, -50%) scale(1.05); }
}
@keyframes logoSweep {
  0% { transform: translateX(-115%); }
  100% { transform: translateX(125%); }
}
@keyframes startBreath {
  0% { box-shadow: 0 14px 36px rgba(0, 0, 0, 0.86), 0 0 22px rgba(214, 126, 36, 0.2), inset 0 1px 0 rgba(255, 224, 164, 0.25); }
  100% { box-shadow: 0 16px 40px rgba(0, 0, 0, 0.9), 0 0 38px rgba(238, 148, 44, 0.42), inset 0 1px 0 rgba(255, 236, 186, 0.4); }
}

@media (max-width: 768px), (max-height: 500px) and (pointer: coarse) {
  .mobile-crest { display: flex; }
  .closed-bottom { gap: 12px; padding-top: 16px; }
  .start-trigger {
    width: min(92vw, 380px);
    padding: 13px 18px 14px;
    min-height: 48px;
  }
  .start-main {
    font-size: 1.42rem;
    letter-spacing: 0.24em;
    padding-left: 0.24em;
  }
  .start-sub {
    font-size: 0.74rem;
    letter-spacing: 0.06em;
  }
  .gate-dock {
    flex-direction: column;
    align-items: center;
    gap: 10px;
    padding: 4px 12px max(14px, env(safe-area-inset-bottom, 0px));
    opacity: 1;
  }
  .dock-links {
    width: min(96vw, 420px);
    justify-content: center;
    gap: 7px;
  }
  .dock-btn {
    padding: 6px 11px;
    font-size: 0.78rem;
    min-height: 34px;
  }
  .dock-btn.resume {
    width: 100%;
    justify-content: center;
  }
  .dock-age { align-self: center; }
}
@media (max-height: 500px) and (pointer: coarse) {
  .mobile-crest { display: none; }
  .closed-bottom { gap: 8px; padding-top: 8px; }
  .start-trigger { width: auto; padding: 9px 22px; min-height: 40px; }
  .start-main { font-size: 1.2rem; }
  .start-sub { display: none; }
  .gate-dock {
    flex-direction: row;
    justify-content: space-between;
    padding: 4px 14px max(8px, env(safe-area-inset-bottom, 0px));
  }
  .dock-links { width: auto; justify-content: flex-start; }
  .dock-btn.resume { width: auto; }
}
</style>

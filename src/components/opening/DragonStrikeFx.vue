<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { charSpriteUrl } from '@/components/ui/charSprites'
import { dragonFrameUrl, dragonFxUrl, preloadDragonSprites } from '@/components/ui/dragonSprites'
import GameIcon from '@/components/ui/GameIcon.vue'

const emit = defineEmits<{ done: [] }>()

type StrikeBeat = 0 | 1 | 2 | 3
// 0: 隊長訓話 & 天色驟暗
// 1: 天降巨型烈焰火柱直接噴死霍克隊長！
// 2: 黑翼災龍・沃爾卡斯從天而降！
// 3: 魯恩衝過來大喊「快去東邊武器架找武器！」
const beat = ref<StrikeBeat>(0)
const canvasRef = ref<HTMLCanvasElement | null>(null)

const captainSpriteUrl = charSpriteUrl('paladin_m', 'idle_down')
const runeSpriteUrl = charSpriteUrl('npc_rune', 'attack_right')
preloadDragonSprites()

const caption = computed(() => {
  switch (beat.value) {
    case 0:
      return {
        speaker: '灰石堡隊長・霍克',
        badge: '灰石堡・北側點將台',
        text: '「新押來的奴隸？收起你那副發愣的模樣，灰石堡不養閒人！等會兒乖乖去東邊扛石頭修城垛——」',
        cta: '繼續',
      }
    case 1:
      return {
        speaker: '突變・天降龍焰',
        badge: '熾烈火柱從天而降！',
        text: '話音未落，一團熾白轉橘紅的滔天烈焰自鉛雲轟然貫落！灰石堡隊長霍克連拔劍都來不及，當場被烈焰吞沒焚成焦燼！',
        cta: '繼續',
      }
    case 2:
      return {
        speaker: '黑翼災龍・沃爾卡斯',
        badge: '災龍降臨灰石堡！',
        text: '漫天碎石與滾滾黑煙之間，一頭遮天蔽日的黑翼巨龍張開燃燒雙翼重重砸落北側城垛，震天龍嘯席捲整座校場！',
        cta: '繼續',
      }
    case 3:
      return {
        speaker: '魯恩',
        badge: '新任務：趕緊挑選武器',
        text: '「隊長被直接噴死了！！那是黑龍——別傻站著！！快跟我衝去東側武器架挑一把武器，不然咱們全得葬身在這兒！！」',
        cta: '衝向東側武器架 →',
      }
  }
})

let timers: number[] = []
let beatElapsed = 0

function playFireBlastSfx() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const now = ctx.currentTime

    // 白噪聲烈焰衝擊波
    const bufferSize = Math.floor(ctx.sampleRate * 1.4)
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < bufferSize; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.45))

    const noise = ctx.createBufferSource()
    noise.buffer = buffer
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.setValueAtTime(1600, now)
    lp.frequency.exponentialRampToValueAtTime(160, now + 1.3)

    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0.01, now)
    gain.gain.linearRampToValueAtTime(0.65, now + 0.06)
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.35)
    noise.connect(lp).connect(gain).connect(ctx.destination)
    noise.start(now)

    // 低頻轟鳴重擊
    const osc = ctx.createOscillator()
    const og = ctx.createGain()
    osc.type = 'sawtooth'
    osc.frequency.setValueAtTime(120, now)
    osc.frequency.exponentialRampToValueAtTime(34, now + 1.1)
    og.gain.setValueAtTime(0.45, now)
    og.gain.exponentialRampToValueAtTime(0.001, now + 1.1)
    osc.connect(og).connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 1.15)
    window.setTimeout(() => void ctx.close().catch(() => undefined), 1600)
  } catch {
    // 瀏覽器未解鎖音訊時靜默略過
  }
}

function playDragonRoarSfx() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    const lp = ctx.createBiquadFilter()
    osc.type = 'sawtooth'
    osc.frequency.setValueAtTime(165, now)
    osc.frequency.exponentialRampToValueAtTime(42, now + 1.45)
    lp.type = 'lowpass'
    lp.frequency.setValueAtTime(520, now)
    lp.frequency.exponentialRampToValueAtTime(100, now + 1.45)
    gain.gain.setValueAtTime(0.01, now)
    gain.gain.linearRampToValueAtTime(0.5, now + 0.1)
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.5)
    osc.connect(lp).connect(gain).connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 1.55)
    window.setTimeout(() => void ctx.close().catch(() => undefined), 1750)
  } catch {
    // 靜默略過
  }
}

function setBeat(next: StrikeBeat) {
  if (beat.value === next) return
  beat.value = next
  beatElapsed = 0
  if (next === 1) playFireBlastSfx()
  if (next === 2) playDragonRoarSfx()
}

function advance() {
  for (const id of timers) window.clearTimeout(id)
  timers = []
  if (beat.value < 3) {
    setBeat((beat.value + 1) as StrikeBeat)
    if (beat.value === 1) {
      timers.push(window.setTimeout(() => setBeat(2), 1900))
      timers.push(window.setTimeout(() => setBeat(3), 3800))
    } else if (beat.value === 2) {
      timers.push(window.setTimeout(() => setBeat(3), 1900))
    }
  } else {
    emit('done')
  }
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault()
    advance()
  } else if (e.key === 'Escape') {
    e.preventDefault()
    emit('done')
  }
}

interface FireParticle {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  life: number
  maxLife: number
  kind: 'flame' | 'ember' | 'smoke'
}

let rafId = 0

onMounted(() => {
  window.addEventListener('keydown', onKey)

  timers.push(window.setTimeout(() => setBeat(1), 1900))
  timers.push(window.setTimeout(() => setBeat(2), 3800))
  timers.push(window.setTimeout(() => setBeat(3), 5700))

  const captainImg = new Image()
  captainImg.src = captainSpriteUrl
  const runeImg = new Image()
  runeImg.src = runeSpriteUrl
  const dragonIdleImgs = [0, 1, 2, 3].map((i) => {
    const img = new Image()
    img.src = dragonFrameUrl('idle', i)
    return img
  })
  const dragonBreathImg = new Image()
  dragonBreathImg.src = dragonFrameUrl('breath', 3)
  const crackImg = new Image()
  crackImg.src = dragonFxUrl('crack')
  const flameFxImg = new Image()
  flameFxImg.src = dragonFxUrl('flame')

  const canvas = canvasRef.value
  if (!canvas) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const particles: FireParticle[] = []
  let spawnedBurst = false
  let t = 0

  const spawnParticle = (cx: number, cy: number, kind: FireParticle['kind'], spreadX: number, upSpeed: number) => {
    const angle = Math.random() * Math.PI * 2
    const spd = Math.random()
    particles.push({
      x: cx + (Math.random() - 0.5) * spreadX,
      y: cy + (Math.random() - 0.5) * 28,
      vx: Math.cos(angle) * (kind === 'ember' ? 4 + spd * 8 : 1.2 + spd * 3.2),
      vy: -upSpeed * (0.4 + Math.random() * 0.9) + (kind === 'ember' ? Math.sin(angle) * 3 : 0),
      size: kind === 'smoke' ? 22 + Math.random() * 34 : kind === 'flame' ? 12 + Math.random() * 24 : 2.5 + Math.random() * 4.5,
      life: 0,
      maxLife: kind === 'smoke' ? 1.4 + Math.random() * 0.9 : kind === 'flame' ? 0.5 + Math.random() * 0.45 : 0.9 + Math.random() * 1.0,
      kind,
    })
  }

  const draw = () => {
    rafId = requestAnimationFrame(draw)
    const w = canvas.clientWidth || 1280
    const h = canvas.clientHeight || 720
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }

    const dt = 0.016
    t += dt
    beatElapsed += dt
    const b = beat.value

    // 劇烈震屏量（天降火柱與黑龍砸落時最強）
    let shake = 0
    if (b === 0 && beatElapsed > 1.1) shake = (beatElapsed - 1.1) * 5
    else if (b === 1) shake = Math.max(2, 22 * Math.exp(-beatElapsed * 1.6))
    else if (b === 2) shake = Math.max(1.5, 16 * Math.exp(-beatElapsed * 2.2))
    const sx = (Math.random() - 0.5) * shake * 2
    const sy = (Math.random() - 0.5) * shake * 2

    ctx.save()
    ctx.translate(sx, sy)

    const cx = w * 0.5
    const groundY = h * 0.64

    // 1. 背景天空（從鉛灰驟暗成灼燒猩紅夜空）
    const sky = ctx.createLinearGradient(0, 0, 0, h)
    if (b === 0) {
      const dark = Math.min(1, beatElapsed / 1.8)
      sky.addColorStop(0, dark > 0.6 ? '#1b1114' : '#212b38')
      sky.addColorStop(0.65, dark > 0.6 ? '#3a1b16' : '#3d4652')
      sky.addColorStop(1, '#1a1715')
    } else {
      sky.addColorStop(0, '#1d0706')
      sky.addColorStop(0.55, '#59160d')
      sky.addColorStop(1, '#1b0d09')
    }
    ctx.fillStyle = sky
    ctx.fillRect(-30, -30, w + 60, h + 60)

    // 2. 灰石堡北側城垛與石板點將台
    ctx.fillStyle = b >= 1 ? '#201513' : '#2a2f36'
    ctx.fillRect(0, groundY - 96, w, 96)
    // 城牆垛口
    ctx.fillStyle = b >= 1 ? '#291a16' : '#353c45'
    for (let x = 20; x < w; x += 54) {
      ctx.fillRect(x, groundY - 116, 30, 22)
    }
    // 校場石板地面
    const floorGrad = ctx.createLinearGradient(0, groundY, 0, h)
    floorGrad.addColorStop(0, b >= 1 ? '#2c1e1a' : '#4a453e')
    floorGrad.addColorStop(1, '#14110f')
    ctx.fillStyle = floorGrad
    ctx.fillRect(0, groundY, w, h - groundY + 40)

    // 焦黑隕坑與灼熱裂痕（火焰擊中後出現！）
    if (b >= 1) {
      const craterR = Math.min(210, 60 + (b === 1 ? beatElapsed * 140 : 150))
      const crater = ctx.createRadialGradient(cx, groundY + 12, 10, cx, groundY + 12, craterR)
      crater.addColorStop(0, 'rgba(255, 136, 34, 0.72)')
      crater.addColorStop(0.35, 'rgba(42, 14, 8, 0.92)')
      crater.addColorStop(0.72, 'rgba(18, 12, 10, 0.85)')
      crater.addColorStop(1, 'rgba(18, 12, 10, 0)')
      ctx.fillStyle = crater
      ctx.beginPath()
      ctx.ellipse(cx, groundY + 12, craterR, craterR * 0.28, 0, 0, Math.PI * 2)
      ctx.fill()
    }

    // 3. Beat 0 & Beat 1 初段：灰石堡隊長・霍克站在點將台中央（火焰砸下時被焚化消散！）
    if (b === 0 || (b === 1 && beatElapsed < 0.55)) {
      const burnFade = b === 1 ? Math.max(0, 1 - beatElapsed / 0.45) : 1
      if (captainImg.complete && captainImg.naturalWidth > 0) {
        ctx.save()
        ctx.globalAlpha = burnFade
        ctx.imageSmoothingEnabled = false
        const size = 112
        ctx.drawImage(captainImg, cx - size / 2, groundY - size + 16, size, size)
        ctx.restore()
      }
      if (b === 0) {
        // 高空即將墜落的赤紅預兆火光
        const warn = Math.max(0, (beatElapsed - 0.85) / 0.95)
        if (warn > 0) {
          const wg = ctx.createRadialGradient(cx, 0, 8, cx, h * 0.14, 240 * warn)
          wg.addColorStop(0, `rgba(255, 245, 200, ${0.9 * warn})`)
          wg.addColorStop(0.45, `rgba(255, 118, 28, ${0.65 * warn})`)
          wg.addColorStop(1, 'rgba(255, 40, 0, 0)')
          ctx.fillStyle = wg
          ctx.fillRect(0, 0, w, h * 0.6)
        }
      }
    }

    // 4. Beat 1：核心「天降巨型烈焰火柱」特效！！
    if (b === 1) {
      if (!spawnedBurst) {
        spawnedBurst = true
        for (let i = 0; i < 65; i++) spawnParticle(cx, groundY + 6, 'ember', 160, 7.5)
        for (let i = 0; i < 40; i++) spawnParticle(cx, groundY + 4, 'flame', 140, 5.2)
        for (let i = 0; i < 24; i++) spawnParticle(cx, groundY, 'smoke', 190, 2.8)
      }
      // 持續湧出烈焰與火星
      if (beatElapsed < 1.35) {
        for (let i = 0; i < 4; i++) spawnParticle(cx, groundY + 4, 'flame', 120, 4.8)
        for (let i = 0; i < 5; i++) spawnParticle(cx, groundY + 4, 'ember', 140, 6.2)
      }

      const beamAlpha = Math.max(0, 1 - Math.max(0, beatElapsed - 0.85) / 0.85)
      const beamWidth = (155 + Math.sin(t * 48) * 18) * (0.4 + 0.6 * beamAlpha)
      if (beamAlpha > 0.02) {
        // 外層橘紅巨焰柱
        const outer = ctx.createLinearGradient(cx - beamWidth, 0, cx + beamWidth, 0)
        outer.addColorStop(0, 'rgba(255, 62, 12, 0)')
        outer.addColorStop(0.22, `rgba(255, 92, 20, ${0.78 * beamAlpha})`)
        outer.addColorStop(0.5, `rgba(255, 248, 212, ${0.98 * beamAlpha})`)
        outer.addColorStop(0.78, `rgba(255, 92, 20, ${0.78 * beamAlpha})`)
        outer.addColorStop(1, 'rgba(255, 62, 12, 0)')
        ctx.fillStyle = outer
        ctx.fillRect(cx - beamWidth, -20, beamWidth * 2, groundY + 40)

        // 落地熾白爆燃火球
        const blastR = 135 + Math.sin(t * 40) * 20
        const blast = ctx.createRadialGradient(cx, groundY + 6, 8, cx, groundY + 6, blastR)
        blast.addColorStop(0, `rgba(255, 255, 238, ${0.98 * beamAlpha})`)
        blast.addColorStop(0.35, `rgba(255, 186, 56, ${0.9 * beamAlpha})`)
        blast.addColorStop(0.7, `rgba(232, 58, 16, ${0.65 * beamAlpha})`)
        blast.addColorStop(1, 'rgba(180, 20, 0, 0)')
        ctx.fillStyle = blast
        ctx.beginPath()
        ctx.arc(cx, groundY + 6, blastR, 0, Math.PI * 2)
        ctx.fill()
      }

      // 雙重橫向衝擊波圓環
      const ringProgress = Math.min(1, beatElapsed / 1.1)
      if (ringProgress < 1) {
        ctx.strokeStyle = `rgba(255, 204, 102, ${(1 - ringProgress) * 0.9})`
        ctx.lineWidth = 6 * (1 - ringProgress) + 1
        ctx.beginPath()
        ctx.ellipse(cx, groundY + 10, 40 + ringProgress * 440, 14 + ringProgress * 96, 0, 0, Math.PI * 2)
        ctx.stroke()
      }
    }

    // 5. Beat 2 & Beat 3：黑翼災龍從天而降盤踞點將台！
    if (b >= 2) {
      // 持續燃燒的地面餘焰與飄散火星
      if (Math.random() < 0.65) spawnParticle(cx, groundY + 8, 'ember', 340, 3.6)
      if (Math.random() < 0.4) spawnParticle(cx, groundY + 6, 'flame', 220, 2.8)

      const dropT = b === 2 ? Math.min(1, beatElapsed / 0.55) : 1
      const easeOut = 1 - Math.pow(1 - dropT, 3)
      const dragonY = -160 + (groundY - 120 + 160) * easeOut + Math.sin(t * 3.2) * 5
      const dragonSize = Math.min(320, Math.max(210, h * 0.44))

      // 背後猩紅熱浪光輪與焦土地裂
      if (crackImg.complete && crackImg.naturalWidth > 0) {
        ctx.save()
        ctx.imageSmoothingEnabled = false
        ctx.globalAlpha = 0.85
        const cw = dragonSize * 1.15
        const ch = cw * (crackImg.naturalHeight / Math.max(1, crackImg.naturalWidth))
        ctx.drawImage(crackImg, cx - cw / 2, groundY - ch * 0.45 + 12, cw, ch)
        ctx.restore()
      }
      if (flameFxImg.complete && flameFxImg.naturalWidth > 0) {
        ctx.save()
        ctx.imageSmoothingEnabled = false
        ctx.globalAlpha = 0.72 + Math.sin(t * 14) * 0.16
        ctx.drawImage(flameFxImg, cx - dragonSize * 0.56, groundY - 88, 96, 108)
        ctx.drawImage(flameFxImg, cx + dragonSize * 0.24, groundY - 82, 88, 100)
        ctx.restore()
      }
      const aura = ctx.createRadialGradient(cx, dragonY, 16, cx, dragonY, dragonSize * 0.85)
      aura.addColorStop(0, 'rgba(255, 126, 44, 0.52)')
      aura.addColorStop(0.55, 'rgba(196, 36, 18, 0.25)')
      aura.addColorStop(1, 'rgba(0, 0, 0, 0)')
      ctx.fillStyle = aura
      ctx.beginPath()
      ctx.arc(cx, dragonY, dragonSize * 0.85, 0, Math.PI * 2)
      ctx.fill()

      const dImg = b === 2 && beatElapsed < 0.85 ? dragonBreathImg : dragonIdleImgs[Math.floor(t * 5) % dragonIdleImgs.length]!
      if (dImg && dImg.complete && dImg.naturalWidth > 0) {
        ctx.save()
        ctx.imageSmoothingEnabled = false
        ctx.shadowColor = 'rgba(255, 78, 22, 0.78)'
        ctx.shadowBlur = 24
        const dw = dragonSize * (dImg === dragonBreathImg ? 1.85 : 1.38)
        const dh = dw * (dImg.naturalHeight / Math.max(1, dImg.naturalWidth))
        ctx.drawImage(dImg, cx - dw * 0.42, dragonY - dh * 0.52, dw, dh)
        ctx.restore()
      }
    }

    // 6. Beat 3：魯恩衝到前景左側催促主角拿武器！
    if (b === 3 && runeImg.complete && runeImg.naturalWidth > 0) {
      ctx.save()
      ctx.imageSmoothingEnabled = false
      const rs = 118
      ctx.drawImage(runeImg, Math.max(36, cx - 280), groundY - rs + 38, rs, rs)
      ctx.restore()
    }

    // 7. 更新與繪製全部火焰／火星／黑煙粒子
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i]!
      p.life += dt
      if (p.life >= p.maxLife) {
        particles.splice(i, 1)
        continue
      }
      p.x += p.vx
      p.y += p.vy
      if (p.kind === 'ember') p.vy += 0.14
      const ratio = 1 - p.life / p.maxLife

      if (p.kind === 'smoke') {
        ctx.fillStyle = `rgba(34, 24, 22, ${ratio * 0.45})`
        ctx.beginPath()
        ctx.arc(p.x, p.y, p.size * (1.4 - ratio * 0.4), 0, Math.PI * 2)
        ctx.fill()
      } else if (p.kind === 'flame') {
        const g = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, p.size * ratio)
        g.addColorStop(0, `rgba(255, 248, 198, ${ratio * 0.92})`)
        g.addColorStop(0.45, `rgba(255, 134, 28, ${ratio * 0.8})`)
        g.addColorStop(1, 'rgba(200, 32, 8, 0)')
        ctx.fillStyle = g
        ctx.beginPath()
        ctx.arc(p.x, p.y, p.size * ratio, 0, Math.PI * 2)
        ctx.fill()
      } else {
        ctx.fillStyle = `rgba(255, ${150 + Math.floor(ratio * 105)}, 62, ${ratio})`
        ctx.beginPath()
        ctx.arc(p.x, p.y, p.size * ratio, 0, Math.PI * 2)
        ctx.fill()
      }
    }

    // 8. 瞬爆白閃（剛被龍焰砸中前 0.28 秒）
    if (b === 1 && beatElapsed < 0.28) {
      ctx.fillStyle = `rgba(255, 242, 210, ${(1 - beatElapsed / 0.28) * 0.82})`
      ctx.fillRect(-30, -30, w + 60, h + 60)
    }

    ctx.restore()
  }

  rafId = requestAnimationFrame(draw)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  cancelAnimationFrame(rafId)
  for (const id of timers) window.clearTimeout(id)
})
</script>

<template>
  <div class="strike-fx" role="dialog" aria-modal="true" aria-label="天降龍焰・黑翼災龍襲城" @click="advance">
    <canvas ref="canvasRef" class="strike-canvas" />

    <div class="strike-top" @click.stop>
      <span class="strike-badge" :class="{ danger: beat >= 1 }">
        <GameIcon name="sparkles" :size="13" />
        {{ caption.badge }}
      </span>
      <button type="button" class="skip-btn" @click="emit('done')">跳過演出</button>
    </div>

    <div class="strike-dialogue" @click.stop="advance">
      <div class="speaker-row">
        <span class="speaker-name" :class="{ alert: beat === 1 || beat === 2 }">{{ caption.speaker }}</span>
        <span class="step-dots">{{ beat + 1 }} / 4</span>
      </div>
      <p class="dialogue-text">{{ caption.text }}</p>
      <div class="cta-row">
        <button type="button" class="cta-btn" :class="{ final: beat === 3 }" @click.stop="advance">
          {{ caption.cta }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.strike-fx {
  position: fixed;
  inset: 0;
  z-index: 960;
  background: #0d0706;
  color: #f6ead8;
  font-family: var(--font-body, "Noto Serif TC", "Microsoft JhengHei", serif);
  cursor: pointer;
  overflow: hidden;
}

.strike-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.strike-top {
  position: absolute;
  top: 14px;
  left: 18px;
  right: 18px;
  z-index: 4;
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.strike-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 14px;
  border-radius: 999px;
  background: rgba(20, 20, 26, 0.8);
  border: 1px solid rgba(228, 192, 122, 0.45);
  color: #f3d89c;
  font-size: 12px;
  backdrop-filter: blur(6px);
}
.strike-badge.danger {
  background: rgba(74, 16, 10, 0.86);
  border-color: rgba(255, 134, 62, 0.78);
  color: #ffd7a6;
  box-shadow: 0 0 18px rgba(255, 92, 24, 0.4);
}

.skip-btn {
  padding: 5px 14px;
  border-radius: 999px;
  border: 1px solid rgba(240, 224, 198, 0.34);
  background: rgba(18, 14, 14, 0.75);
  color: #e2d4be;
  font-size: 12px;
  cursor: pointer;
}
.skip-btn:hover {
  background: rgba(72, 28, 18, 0.9);
  color: #fff;
}

.strike-dialogue {
  position: absolute;
  left: 50%;
  bottom: 22px;
  transform: translateX(-50%);
  width: min(860px, calc(100vw - 32px));
  z-index: 4;
  padding: 16px 22px 14px;
  border-radius: 14px;
  background: linear-gradient(180deg, rgba(24, 14, 12, 0.92), rgba(14, 9, 8, 0.96));
  border: 1px solid rgba(242, 168, 86, 0.55);
  box-shadow: 0 12px 36px rgba(0, 0, 0, 0.65);
}

.speaker-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
}

.speaker-name {
  font-size: 15px;
  font-weight: 700;
  color: #f4d38a;
  letter-spacing: 0.04em;
}
.speaker-name.alert {
  color: #ff9c5a;
}

.step-dots {
  font-size: 12px;
  color: #b8a388;
}

.dialogue-text {
  margin: 0;
  font-size: 16px;
  line-height: 1.72;
  color: #fbf2e4;
}

.cta-row {
  margin-top: 12px;
  display: flex;
  justify-content: flex-end;
}

.cta-btn {
  padding: 7px 18px;
  border-radius: 8px;
  border: 1px solid rgba(240, 190, 108, 0.65);
  background: rgba(68, 36, 18, 0.92);
  color: #ffebd0;
  font-size: 13.5px;
  font-weight: 700;
  cursor: pointer;
}
.cta-btn.final {
  background: linear-gradient(135deg, #c9481e, #8f2210);
  border-color: #ffbc6e;
  color: #fff8ec;
  box-shadow: 0 0 18px rgba(235, 88, 30, 0.5);
}
.cta-btn:hover {
  filter: brightness(1.12);
}
</style>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import Avatar from '@/components/ui/Avatar.vue'
import { charSpriteUrl } from '@/components/ui/charSprites'
import { classifyNpcSprite } from '@/components/ui/npcSprites'
import { extractPartyVisualMembers } from '@/components/worldmap/partyCartoonModels'
import { resolveDebateNpcRecord, type DebateEnemyArchetype, type DebateVenueKind } from '@/engine/debate'
import { playDebateIntroReady, playDebateIntroStart } from '@/fx/debateSfx'
import { useGame } from '@/stores/game'

const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'
const CREST_URL = `${BASE}assets/debate/debate_vs_crest.jpg`

const game = useGame()
const meta = computed(() => game.debateLoadingMeta)
const visible = computed(() => !!meta.value)
const isReady = computed(() => meta.value?.stage === 'ready')

const canvasEl = ref<HTMLCanvasElement | null>(null)
const progress = ref(0)
const tipIndex = ref(0)
const showCancelBtn = ref(false)
const activeTimers = new Set<number>()
let isUnmounted = false

function trackTimeout(fn: () => void, ms: number): number {
  const id = window.setTimeout(() => {
    activeTimers.delete(id)
    if (isUnmounted) return
    fn()
  }, ms)
  activeTimers.add(id)
  return id
}

function clearTimers(): void {
  for (const id of activeTimers) {
    window.clearTimeout(id)
  }
  activeTimers.clear()
}

const ARCHETYPE_LABEL: Record<DebateEnemyArchetype, string> = {
  merchant: '精明商賈',
  guard: '鐵面衛士',
  noble: '驕傲貴族',
  cleric: '嚴肅神官',
  thug: '街頭惡漢',
  keeper: '務實掌櫃',
}

const VENUE_ICON: Record<DebateVenueKind, string> = {
  plaza: '🏛️',
  hall: '👑',
  tavern: '🔥',
  market: '⛵',
  camp: '⛺',
}

const STAGE_STEPS = [
  { threshold: 0, icon: '📜', label: '審視雙方身分與籌碼' },
  { threshold: 30, icon: '🏛️', label: '構築專屬舌戰舞台' },
  { threshold: 62, icon: '🃏', label: '洗勻話術典籍與技能卡' },
  { threshold: 92, icon: '✨', label: '雙方就位・舌戰將啟！' },
]

const TACTICAL_TIPS = [
  '💡 邏輯打空、威懾打空、心防填滿——三條防線任破其一即刻勝出！',
  '💡 點擊右側「對話氣泡論點」可精準鎖定集火，擊碎【破綻】論點會觸發額外爆發！',
  '💡 敵方心防條過半將陷入【動搖】狀態，所有魅惑牌收益額外 +20%！',
  '💡 主角已學會的主動技能會自動轉化為金色【技能卡】洗進抽牌堆中！',
  '💡 每場可使用 2 次不耗能量的【⚡ 自由插嘴】，切中對方軟肋將獲得奇效！',
  '💡 抽牌堆見底時會自動將棄牌堆高速洗回繼續抽，點擊右下角牌堆隨時可檢視！',
]

const currentStepIdx = computed(() => {
  if (isReady.value) return 3
  const p = progress.value
  if (p >= 62) return 2
  if (p >= 30) return 1
  return 0
})

const currentStepText = computed(() => STAGE_STEPS[currentStepIdx.value]!.label)
const venueBgUrl = computed(() => (meta.value ? `${BASE}assets/debate/venues/venue_${meta.value.venueKind}.jpg` : ''))

const playerSpriteImg = computed(() => {
  const st = game.state
  if (!st) return ''
  const visuals = extractPartyVisualMembers(st.party)
  const sid = visuals[0]?.spriteId || 'fighter_m'
  return charSpriteUrl(sid, 'idle_right' as never)
})

const enemySpriteImg = computed(() => {
  const st = game.state
  const m = meta.value
  if (!st || !m) return ''
  const member = [...st.party, ...(st.campReserve ?? [])].find((p) => p.id === m.npcId && !p.isPlayer)
  if (member) {
    const memberSid = extractPartyVisualMembers([member])[0]?.spriteId
    if (memberSid) return charSpriteUrl(memberSid, 'idle_left' as never)
  }
  const rec = resolveDebateNpcRecord(st, m.npcId)
  const sid = rec ? classifyNpcSprite(rec).spriteId : 'commoner_m'
  return charSpriteUrl(sid, 'idle_left' as never)
})

// ── 進度條絲滑漸進 ＋ 60fps 鎏金與紅藍火星粒子畫布 ──
let progressRaf = 0
let particleRaf = 0
let startedAt = 0

function startProgressAnim() {
  stopProgressAnim()
  startedAt = performance.now()
  progress.value = 6
  const step = (now: number) => {
    if (!meta.value) return
    if (meta.value.stage === 'ready') {
      progress.value = 100
      return
    }
    const elapsed = (now - startedAt) / 1000
    // 平滑曲線快速推進並優雅漸近至 93%，等 AI 研判就緒後一舉衝滿 100%
    const target = Math.min(93, 10 + 84 * (1 - Math.exp(-elapsed * 1.65)))
    progress.value = Math.max(progress.value, target)
    progressRaf = requestAnimationFrame(step)
  }
  progressRaf = requestAnimationFrame(step)
}

function stopProgressAnim() {
  if (progressRaf) {
    cancelAnimationFrame(progressRaf)
    progressRaf = 0
  }
}

interface IntroSpark {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  alpha: number
  life: number
  maxLife: number
  color: string
}

function startParticles() {
  stopParticles()
  const canvas = canvasEl.value
  if (!canvas) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const resize = () => {
    canvas.width = window.innerWidth
    canvas.height = window.innerHeight
  }
  resize()

  const sparks: IntroSpark[] = []
  const spawn = (side: 'left' | 'right' | 'gold') => {
    const w = canvas.width
    const h = canvas.height
    const isLeft = side === 'left'
    const isRight = side === 'right'
    const x = isLeft ? Math.random() * w * 0.45 : isRight ? w * 0.55 + Math.random() * w * 0.45 : Math.random() * w
    const y = h * (0.2 + Math.random() * 0.78)
    const vx = isLeft ? 0.5 + Math.random() * 1.4 : isRight ? -(0.5 + Math.random() * 1.4) : (Math.random() - 0.5) * 0.6
    const vy = -(0.35 + Math.random() * 1.25)
    const color =
      side === 'left'
        ? 'rgba(110, 192, 255,'
        : side === 'right'
          ? 'rgba(255, 118, 86,'
          : 'rgba(255, 222, 134,'
    sparks.push({
      x,
      y,
      vx,
      vy,
      size: 1.5 + Math.random() * 3.2,
      alpha: 0.35 + Math.random() * 0.65,
      life: 0,
      maxLife: 1.2 + Math.random() * 1.8,
      color,
    })
  }
  for (let i = 0; i < 60; i++) {
    spawn(i % 3 === 0 ? 'left' : i % 3 === 1 ? 'right' : 'gold')
  }

  let last = performance.now()
  const loop = (now: number) => {
    const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000))
    last = now
    if (canvas.width !== window.innerWidth || canvas.height !== window.innerHeight) resize()
    ctx.clearRect(0, 0, canvas.width, canvas.height)

    if (sparks.length < 85 && Math.random() < 0.75) {
      const r = Math.random()
      spawn(r < 0.34 ? 'left' : r < 0.68 ? 'right' : 'gold')
    }

    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i]!
      s.life += dt
      if (s.life >= s.maxLife) {
        sparks.splice(i, 1)
        continue
      }
      s.x += s.vx * (dt * 60)
      s.y += s.vy * (dt * 60)
      const u = s.life / s.maxLife
      const fade = u < 0.2 ? u / 0.2 : u > 0.7 ? (1 - u) / 0.3 : 1
      const a = Math.max(0, Math.min(1, s.alpha * fade))
      const grad = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.size * 2.6)
      grad.addColorStop(0, `${s.color}${a.toFixed(3)})`)
      grad.addColorStop(0.45, `${s.color}${(a * 0.45).toFixed(3)})`)
      grad.addColorStop(1, `${s.color}0)`)
      ctx.fillStyle = grad
      ctx.beginPath()
      ctx.arc(s.x, s.y, s.size * 2.6, 0, Math.PI * 2)
      ctx.fill()
    }
    particleRaf = requestAnimationFrame(loop)
  }
  particleRaf = requestAnimationFrame(loop)
}

function stopParticles() {
  if (particleRaf) {
    cancelAnimationFrame(particleRaf)
    particleRaf = 0
  }
}

watch(
  visible,
  (on, wasOn) => {
    if (on && !wasOn) {
      tipIndex.value = Math.floor(Math.random() * TACTICAL_TIPS.length)
      showCancelBtn.value = false
      clearTimers()
      trackTimeout(() => {
        if (meta.value && meta.value.stage === 'analyzing') {
          showCancelBtn.value = true
        }
      }, 3500)
      playDebateIntroStart()
      startProgressAnim()
      trackTimeout(() => startParticles(), 16)
    } else if (!on) {
      showCancelBtn.value = false
      clearTimers()
      stopProgressAnim()
      stopParticles()
    }
  },
  { immediate: true },
)

watch(
  isReady,
  (ready, prev) => {
    if (ready && !prev) {
      progress.value = 100
      playDebateIntroReady()
    }
  },
)

onBeforeUnmount(() => {
  isUnmounted = true
  clearTimers()
  stopProgressAnim()
  stopParticles()
})
</script>

<template>
  <Teleport to="body">
    <div v-if="meta" class="debate-intro-overlay" :class="{ 'is-ready': isReady }">
      <!-- 1) 景深油畫場地背景（緩慢 Ken Burns 推鏡縮放） -->
      <div class="intro-bg-img" :style="{ backgroundImage: `url(${venueBgUrl})` }" />
      <div class="intro-bg-veil" />

      <!-- 2) 60fps 藍金／赤紅交鋒火星粒子畫布 -->
      <canvas ref="canvasEl" class="intro-sparks" aria-hidden="true" />

      <!-- 3) 頂部場地金飾捲軸 -->
      <header class="intro-top-crest">
        <span class="crest-line" />
        <span class="crest-label">{{ VENUE_ICON[meta.venueKind] }} {{ meta.venueName }}・爐火舌戰</span>
        <span class="crest-line" />
      </header>

      <!-- 4) 電影級左右雙翼斜切對峙舞台（退場時如劇院鎏金帷幕向兩側拉開！） -->
      <main class="versus-wings">
        <!-- 左翼：主角（皇家深藍×鎏金光幕） -->
        <section class="wing wing-left">
          <div class="wing-backdrop" />
          <div class="wing-content">
            <span class="role-kicker">⚔️ 交涉發起者</span>
            <div class="portrait-cluster">
              <div class="medallion-frame left-medallion">
                <span class="medallion-ring" />
                <Avatar id="pc" :size="108" />
              </div>
              <img v-if="playerSpriteImg" :src="playerSpriteImg" alt="" class="pixel-actor actor-left" />
            </div>
            <h2 class="fighter-name">{{ meta.playerName }}</h2>
            <div class="fighter-sub">
              <span class="sub-tag">Lv.{{ meta.playerLevel }}</span>
              <span class="sub-tag">{{ meta.playerClassName }}</span>
            </div>
            <div class="goal-banner">
              <small>我方交涉訴求</small>
              <p>「{{ meta.playerGoal }}」</p>
            </div>
          </div>
        </section>

        <!-- 中央：旋轉鎏金羅盤法陣＋鍛金「舌戰」紋章＋閃電衝擊環 -->
        <div class="center-emblem">
          <div class="shock-ring" />
          <svg class="compass-svg" viewBox="0 0 240 240" aria-hidden="true">
            <circle cx="120" cy="120" r="108" fill="none" stroke="rgba(244,202,114,0.45)" stroke-width="1.5" stroke-dasharray="10 6" />
            <circle cx="120" cy="120" r="94" fill="none" stroke="rgba(244,202,114,0.72)" stroke-width="2" />
            <polygon points="120,16 142,88 216,120 142,152 120,224 98,152 24,120 98,88" fill="none" stroke="rgba(255,214,122,0.5)" stroke-width="1.4" />
          </svg>
          <img :src="CREST_URL" alt="" class="crest-art" />
          <div class="vs-seal">
            <span class="vs-en">DEBATE</span>
            <strong class="vs-zh">舌戰</strong>
          </div>
        </div>

        <!-- 右翼：NPC 對手（緋紅×鎏金光幕） -->
        <section class="wing wing-right">
          <div class="wing-backdrop" />
          <div class="wing-content">
            <span class="role-kicker enemy-kicker">🛡️ 交涉對手</span>
            <div class="portrait-cluster right-cluster">
              <img v-if="enemySpriteImg" :src="enemySpriteImg" alt="" class="pixel-actor actor-right" />
              <div class="medallion-frame right-medallion">
                <span class="medallion-ring" />
                <Avatar :id="meta.npcId" :size="108" />
              </div>
            </div>
            <h2 class="fighter-name">{{ meta.npcName }}</h2>
            <div class="fighter-sub">
              <span class="sub-tag enemy-tag">{{ ARCHETYPE_LABEL[meta.archetype] }}</span>
              <span class="sub-tag enemy-tag">Lv.{{ meta.npcLevel }}・{{ meta.socialTierLabel }}</span>
            </div>
            <div class="goal-banner enemy-goal">
              <small>對手身分與氣場</small>
              <p>{{ meta.npcTitle }}・嚴陣以待</p>
            </div>
          </div>
        </section>
      </main>

      <!-- 5) 底部：古銅雕花鎏金捲軸進度條＋4 階段符文燈＋戰術小貼士 -->
      <footer class="intro-progress-dock">
        <div class="step-nodes">
          <span
            v-for="(st, idx) in STAGE_STEPS"
            :key="st.label"
            class="step-node"
            :class="{ done: idx < currentStepIdx || isReady, active: idx === currentStepIdx && !isReady }"
          >
            <i class="sn-ic">{{ st.icon }}</i>
            <span>{{ st.label }}</span>
          </span>
        </div>

        <div class="alchemy-bar-wrap">
          <span class="bar-gem left-gem" />
          <div class="alchemy-track">
            <div class="alchemy-fill" :style="{ width: `${Math.round(progress)}%` }">
              <span class="fill-sheen" />
              <span class="fill-spark" />
            </div>
          </div>
          <span class="bar-gem right-gem" />
        </div>

        <div class="progress-status-row">
          <span class="status-text">{{ isReady ? '✨ 舌戰舞台已就緒，即刻開戰！' : currentStepText }}</span>
          <strong class="status-pct">{{ Math.round(progress) }}%</strong>
        </div>

        <p class="tactical-tip">{{ TACTICAL_TIPS[tipIndex] }}</p>
        <div v-if="showCancelBtn && !isReady" class="cancel-row">
          <button type="button" class="intro-cancel-btn" @click="game.cancelDebateLoading()">取消並返回</button>
        </div>
      </footer>
    </div>
  </Teleport>
</template>

<style scoped>
.debate-intro-overlay {
  position: fixed; inset: 0; z-index: 320;
  background: #0d0805;
  overflow: hidden;
  display: flex; flex-direction: column; justify-content: space-between;
  font-family: 'Noto Serif TC', 'LXGW WenKai TC', Georgia, serif;
  color: #f9ebd0;
  user-select: none;
  animation: introFadeIn 0.28s ease-out;
  transition: opacity 0.48s ease 0.08s;
}
@keyframes introFadeIn {
  from { opacity: 0; }
  to { opacity: 1; }
}
.debate-intro-overlay.is-ready {
  opacity: 0;
  pointer-events: none;
}

/* 景深場地油畫背景＋Ken Burns 推鏡 */
.intro-bg-img {
  position: absolute; inset: -4%; z-index: 0;
  background-size: cover; background-position: center;
  filter: blur(4px) saturate(1.1) brightness(0.42);
  animation: kenBurns 6s ease-out forwards;
}
@keyframes kenBurns {
  0% { transform: scale(1.02); }
  100% { transform: scale(1.11); }
}
.intro-bg-veil {
  position: absolute; inset: 0; z-index: 1;
  background:
    radial-gradient(ellipse at 50% 48%, rgba(28, 16, 8, 0.25) 0%, rgba(10, 6, 3, 0.86) 86%),
    linear-gradient(108deg, rgba(22, 62, 128, 0.36) 0%, rgba(12, 8, 5, 0.1) 48%, rgba(140, 30, 24, 0.38) 100%);
}
.intro-sparks {
  position: absolute; inset: 0; z-index: 2; pointer-events: none;
}

/* 頂部場地金飾銘牌 */
.intro-top-crest {
  position: relative; z-index: 10;
  display: flex; align-items: center; justify-content: center; gap: 16px;
  padding: 20px 28px 6px;
  transition: transform 0.45s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.38s;
}
.is-ready .intro-top-crest { transform: translateY(-28px); opacity: 0; }
.crest-line {
  width: min(180px, 20vw); height: 2px;
  background: linear-gradient(90deg, rgba(228, 178, 86, 0), rgba(242, 200, 108, 0.9), rgba(228, 178, 86, 0));
}
.crest-label {
  padding: 5px 22px; border-radius: 999px; font-size: 14px; font-weight: 900; letter-spacing: 2.5px;
  background: linear-gradient(180deg, rgba(56, 34, 16, 0.92), rgba(24, 14, 7, 0.94));
  border: 1.5px solid #e6b85c; color: #ffe7a8;
  box-shadow: 0 6px 22px rgba(0, 0, 0, 0.55);
}

/* ═══ 左右雙翼斜切對峙舞台 ═══ */
.versus-wings {
  position: relative; z-index: 10; flex: 1;
  display: grid; grid-template-columns: 1fr auto 1fr; align-items: center;
  padding: 0 3vw;
  gap: 12px;
}

.wing {
  position: relative;
  display: flex; justify-content: center;
  padding: 24px 26px;
  transition: transform 0.5s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.42s ease;
}
.wing-left { animation: wingSlideLeft 0.56s cubic-bezier(0.18, 1.05, 0.32, 1) both; }
.wing-right { animation: wingSlideRight 0.56s cubic-bezier(0.18, 1.05, 0.32, 1) both; }
@keyframes wingSlideLeft {
  0% { opacity: 0; transform: translateX(-110px) scale(0.92); }
  100% { opacity: 1; transform: translateX(0) scale(1); }
}
@keyframes wingSlideRight {
  0% { opacity: 0; transform: translateX(110px) scale(0.92); }
  100% { opacity: 1; transform: translateX(0) scale(1); }
}
/* 過場就緒：左右雙翼如劇院帷幕華麗向兩側拉開！ */
.is-ready .wing-left { transform: translateX(-120px) scale(1.04); opacity: 0; }
.is-ready .wing-right { transform: translateX(120px) scale(1.04); opacity: 0; }

.wing-backdrop {
  position: absolute; inset: 0; border-radius: 20px; pointer-events: none;
  border: 1.5px solid rgba(226, 178, 88, 0.48);
  box-shadow: 0 18px 46px rgba(0, 0, 0, 0.55), inset 0 0 30px rgba(255, 224, 152, 0.08);
}
.wing-left .wing-backdrop {
  background: linear-gradient(135deg, rgba(24, 58, 114, 0.68) 0%, rgba(16, 26, 48, 0.78) 100%);
  transform: skewX(-6deg);
}
.wing-right .wing-backdrop {
  background: linear-gradient(225deg, rgba(124, 28, 22, 0.68) 0%, rgba(44, 14, 12, 0.78) 100%);
  transform: skewX(-6deg);
}

.wing-content {
  position: relative; z-index: 2;
  display: flex; flex-direction: column; align-items: center; gap: 10px;
  width: 100%; max-width: 380px; text-align: center;
}
.role-kicker {
  padding: 2px 12px; border-radius: 999px; font-size: 11.5px; font-weight: 900; letter-spacing: 1.5px;
  background: rgba(66, 153, 255, 0.22); color: #a8d8ff; border: 1px solid rgba(110, 188, 255, 0.55);
}
.enemy-kicker {
  background: rgba(242, 92, 68, 0.24); color: #ffc2b0; border-color: rgba(255, 134, 108, 0.55);
}

.portrait-cluster {
  display: flex; align-items: flex-end; justify-content: center; gap: 12px; margin-top: 2px;
}
.medallion-frame {
  position: relative; padding: 6px; border-radius: 50%;
  background: radial-gradient(circle at 30% 25%, #ffe9a8, #b57c24 62%, #4a2a08 100%);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.65), 0 0 24px rgba(242, 188, 78, 0.42);
}
.medallion-frame :deep(.avatar) { border-radius: 50%; border: 2px solid #241407; }
.medallion-ring {
  position: absolute; inset: -7px; border-radius: 50%; pointer-events: none;
  border: 2px dashed rgba(255, 224, 138, 0.62);
  animation: spinSlow 18s linear infinite;
}
.right-medallion .medallion-ring { border-color: rgba(255, 152, 120, 0.65); animation-direction: reverse; }
@keyframes spinSlow { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }

.pixel-actor {
  width: 82px; height: 82px; image-rendering: pixelated; object-fit: contain;
  filter: drop-shadow(0 8px 12px rgba(0, 0, 0, 0.72));
  animation: actorHover 2.2s ease-in-out infinite;
}
.actor-right { animation-delay: 0.7s; }
@keyframes actorHover {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-5px); }
}

.fighter-name {
  margin: 0; font-size: 26px; font-weight: 900; letter-spacing: 1.5px; color: #fff8e4;
  text-shadow: 0 3px 12px rgba(0, 0, 0, 0.85);
}
.fighter-sub { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; }
.sub-tag {
  padding: 2px 10px; border-radius: 999px; font-size: 12px; font-weight: 800;
  background: rgba(18, 36, 68, 0.78); color: #cde6ff; border: 1px solid rgba(118, 182, 255, 0.45);
}
.enemy-tag {
  background: rgba(68, 18, 16, 0.78); color: #ffd4c4; border-color: rgba(255, 140, 114, 0.45);
}

.goal-banner {
  width: 100%; padding: 9px 14px; border-radius: 12px;
  background: rgba(18, 12, 7, 0.65); border: 1px solid rgba(228, 182, 92, 0.42);
}
.goal-banner small { display: block; font-size: 10.5px; color: #d6bc8c; margin-bottom: 3px; letter-spacing: 1px; }
.goal-banner p { margin: 0; font-size: 13.5px; font-weight: 800; color: #ffefc4; line-height: 1.45; }

/* ═══ 中央鍛金「舌戰」紋章與旋轉羅盤 ═══ */
.center-emblem {
  position: relative; width: 220px; height: 220px;
  display: grid; place-items: center;
  animation: emblemImpact 0.62s cubic-bezier(0.2, 1.25, 0.36, 1) both;
  transition: transform 0.45s ease, opacity 0.35s ease;
}
@keyframes emblemImpact {
  0% { opacity: 0; transform: scale(2.1) rotate(-18deg); }
  65% { opacity: 1; transform: scale(0.94) rotate(3deg); }
  100% { opacity: 1; transform: scale(1) rotate(0deg); }
}
.is-ready .center-emblem { transform: scale(1.38); opacity: 0; }

.shock-ring {
  position: absolute; inset: 12px; border-radius: 50%;
  border: 3px solid rgba(255, 224, 130, 0.85);
  box-shadow: 0 0 36px rgba(255, 186, 62, 0.8);
  animation: shockExpand 1.3s ease-out infinite;
}
@keyframes shockExpand {
  0% { transform: scale(0.75); opacity: 0.9; }
  100% { transform: scale(1.48); opacity: 0; }
}
.compass-svg {
  position: absolute; inset: -10px; width: 240px; height: 240px;
  animation: spinSlow 24s linear infinite;
}
.crest-art {
  position: absolute; inset: -8px; width: 236px; height: 236px; object-fit: contain;
  mix-blend-mode: screen; pointer-events: none;
  filter: drop-shadow(0 0 22px rgba(255, 188, 66, 0.65));
}
.vs-seal {
  position: relative; z-index: 4;
  display: flex; flex-direction: column; align-items: center; line-height: 1;
  padding: 14px 20px; border-radius: 50%;
  background: radial-gradient(circle, rgba(36, 20, 8, 0.82) 0%, rgba(20, 10, 4, 0.35) 72%, rgba(0, 0, 0, 0) 100%);
}
.vs-en { font-size: 10.5px; font-weight: 900; letter-spacing: 3px; color: #ffd982; opacity: 0.9; }
.vs-zh {
  font-size: 40px; font-weight: 900; letter-spacing: 3px; margin-top: 2px;
  background: linear-gradient(180deg, #fffdf0 0%, #ffd56b 48%, #c77614 100%);
  -webkit-background-clip: text; background-clip: text; color: transparent;
  filter: drop-shadow(0 4px 10px rgba(0, 0, 0, 0.95));
}

/* ═══ 底部古銅雕花鎏金捲軸進度條 ═══ */
.intro-progress-dock {
  position: relative; z-index: 10;
  width: min(860px, 92vw); margin: 0 auto 24px;
  padding: 14px 22px 12px; border-radius: 16px;
  background: rgba(20, 12, 7, 0.84); backdrop-filter: blur(10px);
  border: 1.5px solid rgba(226, 178, 88, 0.56);
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.62);
  display: flex; flex-direction: column; gap: 9px;
  transition: transform 0.45s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.38s;
}
.is-ready .intro-progress-dock { transform: translateY(36px); opacity: 0; }

.step-nodes {
  display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px;
}
.step-node {
  display: flex; align-items: center; justify-content: center; gap: 5px;
  padding: 4px 8px; border-radius: 999px; font-size: 11.5px; font-weight: 700;
  color: rgba(235, 212, 172, 0.45);
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid rgba(212, 161, 77, 0.14);
  transition: all 0.28s ease;
}
.step-node .sn-ic { font-style: normal; }
.step-node.active {
  color: #fff3cf; background: rgba(224, 162, 56, 0.24);
  border-color: #f4c868; box-shadow: 0 0 14px rgba(244, 200, 104, 0.32);
}
.step-node.done {
  color: #9effb8; background: rgba(34, 138, 76, 0.22); border-color: rgba(89, 255, 136, 0.45);
}

.alchemy-bar-wrap {
  display: flex; align-items: center; gap: 8px;
}
.bar-gem {
  width: 14px; height: 14px; transform: rotate(45deg); flex: none;
  border: 2px solid #f7d98c; box-shadow: 0 0 10px rgba(247, 217, 140, 0.65);
}
.left-gem { background: linear-gradient(135deg, #88d8ff, #1f5ec2); }
.right-gem { background: linear-gradient(135deg, #ff9c7a, #b82218); }

.alchemy-track {
  flex: 1; height: 14px; border-radius: 999px; overflow: hidden;
  background: linear-gradient(180deg, #1a1008, #2b1a0d);
  border: 2px solid #b58438;
  box-shadow: inset 0 2px 6px rgba(0, 0, 0, 0.8);
}
.alchemy-fill {
  position: relative; height: 100%; border-radius: 999px;
  background: linear-gradient(90deg, #2d7be0 0%, #e5a330 52%, #ff6b3d 100%);
  box-shadow: 0 0 16px rgba(245, 178, 62, 0.85);
  transition: width 0.2s ease-out;
}
.fill-sheen {
  position: absolute; inset: 0;
  background: linear-gradient(110deg, rgba(255, 255, 255, 0) 25%, rgba(255, 255, 255, 0.5) 50%, rgba(255, 255, 255, 0) 75%);
  background-size: 200% 100%;
  animation: sheenSlide 1.3s linear infinite;
}
@keyframes sheenSlide {
  from { background-position: 200% 0; }
  to { background-position: -200% 0; }
}
.fill-spark {
  position: absolute; right: -4px; top: 50%; transform: translateY(-50%);
  width: 14px; height: 14px; border-radius: 50%;
  background: radial-gradient(circle, #fffef5 0%, #ffd56b 55%, rgba(255, 152, 42, 0) 100%);
}

.progress-status-row {
  display: flex; justify-content: space-between; align-items: center; font-size: 12.5px;
}
.status-text { color: #ffe6ad; font-weight: 800; letter-spacing: 0.5px; }
.status-pct { color: #ffd066; font-size: 14px; font-weight: 900; }
.tactical-tip {
  margin: 0; padding-top: 6px; border-top: 1px dashed rgba(212, 161, 77, 0.25);
  font-size: 12px; color: #d8c096; text-align: center;
}
.cancel-row {
  display: flex; justify-content: center; margin-top: 4px;
}
.intro-cancel-btn {
  padding: 5px 16px; border-radius: 999px; cursor: pointer;
  font-size: 12px; font-weight: 800; letter-spacing: 1px;
  color: #ffe2c6; background: rgba(76, 30, 22, 0.9);
  border: 1px solid rgba(255, 164, 128, 0.65);
}
.intro-cancel-btn:hover { filter: brightness(1.15); }

@media (max-width: 900px) {
  .versus-wings { grid-template-columns: 1fr; padding: 8px 16px; gap: 8px; }
  .center-emblem { width: 130px; height: 130px; margin: -12px auto; }
  .compass-svg, .crest-art { width: 144px; height: 144px; inset: -7px; }
  .vs-zh { font-size: 28px; }
  .pixel-actor { display: none; }
  .step-nodes { grid-template-columns: repeat(2, 1fr); }
}
</style>

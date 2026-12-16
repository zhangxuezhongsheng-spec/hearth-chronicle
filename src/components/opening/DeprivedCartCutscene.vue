<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { charSpriteUrl, resolveCharSpriteId } from '@/components/ui/charSprites'
import GameIcon from '@/components/ui/GameIcon.vue'
import { useGame } from '@/stores/game'
import { useSettings } from '@/stores/settings'
import {
  askRuneOnCart,
  RUNE_CART_PRESETS,
  RUNE_OPENING_LINE,
  type CartChatTurn,
  type CartPresetOption,
} from '@/engine/runeCartChat'

const emit = defineEmits<{ done: [] }>()

const game = useGame()
const settings = useSettings()

type CutscenePhase = 'waking' | 'chat' | 'arriving'
const phase = ref<CutscenePhase>('waking')
const wakeProgress = ref(0)

const messages = ref<CartChatTurn[]>([
  { role: 'rune', text: RUNE_OPENING_LINE, source: 'preset' },
])
const usedPresets = ref<Set<string>>(new Set())
const inputText = ref('')
const sending = ref(false)
const statusNote = ref('')
const canProceed = ref(false)
const arriveText = ref('押送兵高喝一聲勒緊韁繩，厚重的木輪嘎吱軋過護城河石橋——遠方高聳的灰石堡城門在寒霧中緩緩敞開……')

const logEl = ref<HTMLDivElement | null>(null)
const inputEl = ref<HTMLInputElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)

let abortCtrl: AbortController | null = null
let arriveTimer = 0
let wakeTimer = 0

const pc = computed(() => game.state?.party.find((m) => m.isPlayer) ?? game.state?.party[0])
const playerName = computed(() => pc.value?.name || '無名者')
const aiReady = computed(() => settings.ready('cutscene'))

const pcSpriteId = computed(() =>
  resolveCharSpriteId({
    role: 'pc',
    classId: pc.value?.class,
    gender: pc.value?.gender,
  }),
)

function scrollLogToBottom() {
  void nextTick(() => {
    const el = logEl.value
    if (el) el.scrollTop = el.scrollHeight
  })
}

function finishWake() {
  if (phase.value !== 'waking') return
  window.clearTimeout(wakeTimer)
  wakeProgress.value = 1
  phase.value = 'chat'
  void nextTick(() => inputEl.value?.focus())
}

function choosePreset(preset: CartPresetOption) {
  if (sending.value || phase.value === 'arriving') return
  if (phase.value === 'waking') finishWake()
  usedPresets.value = new Set([...usedPresets.value, preset.key])
  statusNote.value = ''
  messages.value.push({ role: 'player', text: preset.playerLine, source: 'preset' })
  messages.value.push({ role: 'rune', text: preset.runeReply, source: 'preset' })
  canProceed.value = true
  scrollLogToBottom()
}

const lastAsk = ref<{ raw: string; history: RuneCartTurn[]; replyIndex: number } | null>(null)

async function runRuneAsk(ask: { raw: string; history: RuneCartTurn[]; replyIndex: number }) {
  statusNote.value = ''
  const target = messages.value[ask.replyIndex]
  if (target) {
    target.text = '……'
    target.source = aiReady.value ? 'ai' : 'fallback'
  }
  sending.value = true
  scrollLogToBottom()

  abortCtrl?.abort()
  abortCtrl = new AbortController()
  const src = settings.sourceFor('cutscene')
  const ctx = game.buildGalgameContextFor({
    participants: ['pc', 'npc_rune'],
    includeContinuity: false,
    jsonMode: false,
  })
  try {
    const res = await askRuneOnCart({
      playerName: playerName.value,
      history: ask.history,
      message: ask.raw,
      language: settings.language,
      contextBundle: ctx,
      ai: {
        ready: aiReady.value,
        provider: src.provider,
        config: src.config,
        onUsage: (u) => game.trackGalgameUsage('cutscene', src, u),
      },
      signal: abortCtrl.signal,
      onChunk: (acc) => {
        const entry = messages.value[ask.replyIndex]
        if (entry) entry.text = acc
        scrollLogToBottom()
      },
    })
    const entry = messages.value[ask.replyIndex]
    if (entry) {
      entry.text = res.text
      entry.source = res.source
    }
    if (res.note) statusNote.value = res.note
    game.commitGalgameNarrative({
      sceneKey: 'cutscene_deprived_cart_rune',
      sceneTitle: '奴隸囚車・與魯恩同行',
      summary: `在押往灰石堡的囚車上與魯恩交談`,
      text: `${playerName.value}：「${ask.raw}」\n\n魯恩：${res.text}`,
      kind: 'social',
      tags: ['過場對話', '魯恩'],
      participants: [{ id: 'npc_rune', name: '魯恩' }],
      updates: res.updates,
      intimate: res.intimate,
    })
    canProceed.value = true
    scrollLogToBottom()
  } catch {
    // 使用者取消或跳過時靜默結束
  } finally {
    sending.value = false
    abortCtrl = null
  }
}

async function sendCustomMessage() {
  const raw = inputText.value.trim()
  if (!raw || sending.value || phase.value === 'arriving') return
  if (phase.value === 'waking') finishWake()

  inputText.value = ''
  const historySnapshot = [...messages.value]
  messages.value.push({ role: 'player', text: `「${raw}」` })
  const replyIndex = messages.value.length
  messages.value.push({ role: 'rune', text: '……', source: aiReady.value ? 'ai' : 'fallback' })
  const ask = { raw, history: historySnapshot, replyIndex }
  lastAsk.value = ask
  await runRuneAsk(ask)
}

async function regenerateLastReply() {
  if (!lastAsk.value || sending.value || phase.value === 'arriving') return
  await runRuneAsk(lastAsk.value)
}

function proceedToKeep() {
  if (phase.value === 'arriving') {
    emit('done')
    return
  }
  abortCtrl?.abort()
  sending.value = false
  phase.value = 'arriving'
  arriveText.value = '「前面就是灰石堡了！全部給我老實點，下車後跟著士兵去奴隸集合點！」押送車夫甩響長鞭，囚車緩緩駛入灰石堡厚重的石拱門……'
  arriveTimer = window.setTimeout(() => {
    emit('done')
  }, 3400)
}

function skip() {
  abortCtrl?.abort()
  window.clearTimeout(arriveTimer)
  window.clearTimeout(wakeTimer)
  emit('done')
}

// ---- 預載像素小人精靈至 HTMLImageElement 供 Canvas 直接繪製在囚車與押送隊列中 ----
interface LoadedSprites {
  pc: HTMLImageElement
  rune: HTMLImageElement
  slaveOld: HTMLImageElement
  slaveGirl: HTMLImageElement
  slaveThin: HTMLImageElement
  guardFront: HTMLImageElement
  guardBack: HTMLImageElement
  driver: HTMLImageElement
}

function loadImg(url: string): HTMLImageElement {
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.src = url
  return img
}

function drawSprite(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  cx: number,
  footY: number,
  size: number,
  flipX = false,
  alpha = 1,
) {
  if (!img.complete || img.naturalWidth <= 0) return
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.imageSmoothingEnabled = false
  ctx.translate(cx, footY)
  if (flipX) ctx.scale(-1, 1)
  ctx.drawImage(img, -size / 2, -size, size, size)
  ctx.restore()
}

function drawNameTag(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, highlight = false) {
  ctx.save()
  ctx.font = highlight ? 'bold 12px "Noto Serif TC", "Microsoft JhengHei", sans-serif' : '11px "Noto Serif TC", "Microsoft JhengHei", sans-serif'
  const w = ctx.measureText(text).width + 16
  const h = 20
  ctx.fillStyle = highlight ? 'rgba(32, 22, 12, 0.88)' : 'rgba(18, 16, 14, 0.72)'
  ctx.strokeStyle = highlight ? 'rgba(232, 188, 102, 0.85)' : 'rgba(180, 165, 140, 0.35)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.roundRect(x - w / 2, y - h / 2, w, h, 10)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = highlight ? '#f5dca4' : '#cfc5b4'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, x, y + 0.5)
  ctx.restore()
}

function drawHorse(ctx: CanvasRenderingContext2D, x: number, y: number, t: number, phaseOffset: number, coat: string, mane: string) {
  const gallop = Math.sin(t * 10 + phaseOffset)
  const bob = Math.abs(Math.cos(t * 10 + phaseOffset)) * 4
  ctx.save()
  ctx.translate(x, y - bob)

  // 陰影
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)'
  ctx.beginPath()
  ctx.ellipse(0, 34 + bob, 42, 8, 0, 0, Math.PI * 2)
  ctx.fill()

  // 四條奔跑的馬腿
  const drawLeg = (ox: number, swing: number, dark: boolean) => {
    ctx.save()
    ctx.translate(ox, 10)
    ctx.rotate(swing * 0.42)
    ctx.fillStyle = dark ? '#3c2414' : coat
    ctx.fillRect(-4, 0, 8, 22)
    ctx.fillStyle = '#1f140d'
    ctx.fillRect(-4, 19, 8, 5)
    ctx.restore()
  }
  drawLeg(-22, -gallop, true)
  drawLeg(18, gallop, true)
  drawLeg(-14, gallop, false)
  drawLeg(25, -gallop, false)

  // 馬尾
  ctx.strokeStyle = mane
  ctx.lineWidth = 5
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(-34, -4)
  ctx.quadraticCurveTo(-50, -2 + gallop * 4, -56, 12 + gallop * 3)
  ctx.stroke()

  // 馬身
  ctx.fillStyle = coat
  ctx.beginPath()
  ctx.roundRect(-36, -16, 72, 32, 14)
  ctx.fill()
  // 鞍帶與挽具
  ctx.fillStyle = '#382518'
  ctx.fillRect(-10, -16, 12, 32)
  ctx.fillStyle = '#b98b48'
  ctx.fillRect(-6, -10, 4, 6)

  // 馬頸與馬頭（朝右奔跑）
  ctx.fillStyle = coat
  ctx.beginPath()
  ctx.moveTo(22, -10)
  ctx.lineTo(42, -32)
  ctx.lineTo(54, -26)
  ctx.lineTo(38, 4)
  ctx.closePath()
  ctx.fill()
  // 馬臉
  ctx.beginPath()
  ctx.roundRect(38, -34, 24, 14, 5)
  ctx.fill()
  // 馬耳
  ctx.beginPath()
  ctx.moveTo(41, -33)
  ctx.lineTo(44, -42)
  ctx.lineTo(49, -33)
  ctx.closePath()
  ctx.fill()
  // 馬鬃
  ctx.fillStyle = mane
  ctx.beginPath()
  ctx.moveTo(22, -12)
  ctx.lineTo(40, -34)
  ctx.lineTo(34, -34)
  ctx.lineTo(16, -12)
  ctx.closePath()
  ctx.fill()
  // 馬眼與籠頭
  ctx.fillStyle = '#140e0a'
  ctx.fillRect(50, -30, 3, 3)
  ctx.strokeStyle = '#6c4928'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(57, -26)
  ctx.lineTo(42, -26)
  ctx.stroke()

  ctx.restore()
}

function drawWoodWheel(ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number, angle: number) {
  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate(angle)
  // 外鐵箍與木輪圈
  ctx.strokeStyle = '#2c231c'
  ctx.lineWidth = 7
  ctx.beginPath()
  ctx.arc(0, 0, radius, 0, Math.PI * 2)
  ctx.stroke()
  ctx.strokeStyle = '#7c4f28'
  ctx.lineWidth = 5
  ctx.beginPath()
  ctx.arc(0, 0, radius - 3, 0, Math.PI * 2)
  ctx.stroke()
  // 八根木輻條
  ctx.strokeStyle = '#6a411f'
  ctx.lineWidth = 3.5
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.lineTo(Math.cos(a) * (radius - 4), Math.sin(a) * (radius - 4))
    ctx.stroke()
  }
  // 輪轂鐵軸
  ctx.fillStyle = '#3b2b1d'
  ctx.beginPath()
  ctx.arc(0, 0, 8, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#a88c66'
  ctx.beginPath()
  ctx.arc(0, 0, 3.5, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

function drawKeepSilhouette(ctx: CanvasRenderingContext2D, cx: number, groundY: number, scale: number, alpha: number) {
  if (alpha <= 0.01) return
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.translate(cx, groundY)
  ctx.scale(scale, scale)

  // 厚重灰石城牆
  ctx.fillStyle = '#2a3038'
  ctx.fillRect(-190, -108, 380, 108)
  // 左右角樓與中央主塔
  ctx.fillStyle = '#232830'
  ctx.fillRect(-182, -182, 58, 182)
  ctx.fillRect(124, -182, 58, 182)
  ctx.fillStyle = '#2e3540'
  ctx.fillRect(-52, -214, 104, 214)

  // 垛口
  ctx.fillStyle = '#38414e'
  for (let bx = -184; bx <= 168; bx += 22) {
    ctx.fillRect(bx, -118, 13, 12)
  }
  // 城門拱洞與火把暖光
  ctx.fillStyle = '#12151a'
  ctx.beginPath()
  ctx.arc(0, -40, 28, Math.PI, 0)
  ctx.lineTo(28, 0)
  ctx.lineTo(-28, 0)
  ctx.closePath()
  ctx.fill()

  // 塔樓與城門暖橘窗火
  const torches = [[-36, -34], [36, -34], [-153, -148], [153, -148], [0, -162]]
  for (const [tx, ty] of torches) {
    const g = ctx.createRadialGradient(tx!, ty!, 2, tx!, ty!, 26)
    g.addColorStop(0, 'rgba(255, 194, 92, 0.85)')
    g.addColorStop(1, 'rgba(255, 120, 40, 0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(tx!, ty!, 26, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#ffdf9e'
    ctx.fillRect(tx! - 3, ty! - 4, 6, 8)
  }

  // 城頭戰旗
  ctx.fillStyle = '#9c2d25'
  ctx.fillRect(-154, -206, 2, 26)
  ctx.beginPath()
  ctx.moveTo(-152, -206)
  ctx.lineTo(-124, -198)
  ctx.lineTo(-152, -190)
  ctx.closePath()
  ctx.fill()

  ctx.fillRect(152, -206, 2, 26)
  ctx.beginPath()
  ctx.moveTo(154, -206)
  ctx.lineTo(182, -198)
  ctx.lineTo(154, -190)
  ctx.closePath()
  ctx.fill()

  ctx.restore()
}

let rafId = 0
interface DustParticle { x: number; y: number; vx: number; vy: number; r: number; a: number }

onMounted(() => {
  wakeTimer = window.setTimeout(() => {
    finishWake()
  }, 1450)

  const sprites: LoadedSprites = {
    pc: loadImg(charSpriteUrl(pcSpriteId.value, 'idle_right')),
    rune: loadImg(charSpriteUrl('npc_rune', 'idle_left')),
    slaveOld: loadImg(charSpriteUrl('commoner_m', 'idle_down')),
    slaveGirl: loadImg(charSpriteUrl('commoner_f', 'idle_down')),
    slaveThin: loadImg(charSpriteUrl('commoner_m', 'idle_right')),
    guardFront: loadImg(charSpriteUrl('paladin_m', 'walk_right_1')),
    guardBack: loadImg(charSpriteUrl('paladin_m', 'walk_right_2')),
    driver: loadImg(charSpriteUrl('fighter_m', 'idle_right')),
  }

  const canvas = canvasRef.value
  if (!canvas) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const dusts: DustParticle[] = Array.from({ length: 34 }, () => ({
    x: Math.random(),
    y: Math.random(),
    vx: -0.002 - Math.random() * 0.004,
    vy: -0.0005 - Math.random() * 0.001,
    r: 2 + Math.random() * 4.5,
    a: 0.14 + Math.random() * 0.28,
  }))

  let t = 0
  let wheelAngle = 0
  let arriveBlend = 0

  const draw = () => {
    rafId = requestAnimationFrame(draw)
    const w = canvas.clientWidth || 1280
    const h = canvas.clientHeight || 420
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }

    t += 0.016
    if (phase.value === 'waking') {
      wakeProgress.value = Math.min(1, wakeProgress.value + 0.014)
    } else {
      wakeProgress.value = 1
    }
    if (phase.value === 'arriving') {
      arriveBlend = Math.min(1, arriveBlend + 0.0085)
    }

    const speedFactor = phase.value === 'arriving' ? Math.max(0.28, 1 - arriveBlend * 0.72) : 1
    wheelAngle += 0.065 * speedFactor
    const cartBounce = Math.sin(t * 8.5) * 2.8 * speedFactor + Math.cos(t * 17) * 1.1 * speedFactor

    // 1. 晨霧暮藍天空漸層（明暗對比柔和清晰，不再漆黑一片）
    const sky = ctx.createLinearGradient(0, 0, 0, h)
    sky.addColorStop(0, '#162030')
    sky.addColorStop(0.45, '#2b3a4d')
    sky.addColorStop(0.76, '#565963')
    sky.addColorStop(1, '#2a241e')
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, w, h)

    // 柔和寒月／微曦光暈
    const sunGlow = ctx.createRadialGradient(w * 0.78, h * 0.24, 12, w * 0.78, h * 0.24, Math.min(w, h) * 0.55)
    sunGlow.addColorStop(0, 'rgba(244, 212, 160, 0.32)')
    sunGlow.addColorStop(0.45, 'rgba(180, 152, 124, 0.12)')
    sunGlow.addColorStop(1, 'rgba(0, 0, 0, 0)')
    ctx.fillStyle = sunGlow
    ctx.fillRect(0, 0, w, h)

    const groundY = h * 0.78

    // 2. 遠方群山輪廓
    ctx.fillStyle = '#202b38'
    ctx.beginPath()
    ctx.moveTo(0, groundY)
    for (let x = 0; x <= w + 48; x += 48) {
      const scroll = t * 14 * speedFactor
      const mh = Math.sin((x + scroll) * 0.0045) * 34 + Math.cos((x + scroll) * 0.011) * 16
      ctx.lineTo(x, groundY - 82 + mh)
    }
    ctx.lineTo(w, groundY)
    ctx.closePath()
    ctx.fill()

    // 3. 抵達階段在遠方浮現宏偉的灰石堡城門
    if (arriveBlend > 0.02) {
      drawKeepSilhouette(ctx, w * (0.88 - arriveBlend * 0.14), groundY - 4, 0.7 + arriveBlend * 0.35, Math.min(1, arriveBlend * 1.4))
    }

    // 4. 中景層疊滾動松林
    ctx.fillStyle = '#182226'
    const pineSpacing = 74
    const pineCount = Math.ceil((w + 220) / pineSpacing)
    for (let i = 0; i < pineCount; i++) {
      const px = ((i * pineSpacing - t * 72 * speedFactor) % (w + 180) + (w + 180)) % (w + 180) - 90
      const th = 72 + (i % 4) * 20
      ctx.beginPath()
      ctx.moveTo(px, groundY - th)
      ctx.lineTo(px - 22, groundY)
      ctx.lineTo(px + 22, groundY)
      ctx.closePath()
      ctx.fill()
    }

    // 5. 邊境碎石泥土山道 + 車轍印
    const roadGrad = ctx.createLinearGradient(0, groundY - 8, 0, h)
    roadGrad.addColorStop(0, '#4f4335')
    roadGrad.addColorStop(0.35, '#3b3127')
    roadGrad.addColorStop(1, '#201a15')
    ctx.fillStyle = roadGrad
    ctx.fillRect(0, groundY - 8, w, h - groundY + 8)

    // 滾動碎石與車轍紋理
    ctx.fillStyle = 'rgba(20, 15, 11, 0.35)'
    ctx.fillRect(0, groundY + 14, w, 4)
    ctx.fillRect(0, groundY + 26, w, 3)
    ctx.fillStyle = 'rgba(170, 148, 118, 0.28)'
    for (let i = 0; i < 26; i++) {
      const sx = ((i * 96 - t * 175 * speedFactor) % (w + 120) + (w + 120)) % (w + 120) - 60
      const sy = groundY + 4 + (i % 5) * 9
      ctx.fillRect(sx, sy, 10 + (i % 3) * 6, 3)
    }

    // =========================================================================
    // 6. 核心主體：整支清晰的奴隸囚車車隊（等比縮放居中，任何螢幕都完整可見！）
    //    設計基準寬 780 × 高 250，原點 (0, 0) 在車隊底盤路面中心
    // =========================================================================
    const scale = Math.max(0.42, Math.min(1.18, Math.min((w * 0.9) / 780, (h * 0.72) / 245)))
    const convoyX = w * 0.5 + (arriveBlend * 64)
    const convoyY = groundY + 14

    ctx.save()
    ctx.translate(convoyX, convoyY)
    ctx.scale(scale, scale)

    // 車隊落地陰影
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)'
    ctx.beginPath()
    ctx.ellipse(-28, 6, 175, 16, 0, 0, Math.PI * 2)
    ctx.fill()

    // --- 6A. 後方持矛押送士兵（走在囚車尾側） ---
    const guardBob = Math.abs(Math.sin(t * 7 * speedFactor)) * 3.5
    drawSprite(ctx, sprites.guardBack, -248, 4 - guardBob, 72, false, 0.96)
    // 長矛與火把
    ctx.strokeStyle = '#6d4c2c'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(-234, -4 - guardBob)
    ctx.lineTo(-228, -82 - guardBob)
    ctx.stroke()
    ctx.fillStyle = '#c8d0d8'
    ctx.beginPath()
    ctx.moveTo(-228, -94 - guardBob)
    ctx.lineTo(-233, -78 - guardBob)
    ctx.lineTo(-223, -78 - guardBob)
    ctx.closePath()
    ctx.fill()
    drawNameTag(ctx, '押送兵', -248, -82 - guardBob)

    // --- 6B. 前方兩匹奔跑挽馬 + 木車轅 ---
    drawHorse(ctx, 250, -34, t * speedFactor, 0.8, '#5f371d', '#24140b')
    drawHorse(ctx, 218, -28, t * speedFactor, 0, '#7c4824', '#2c170b')

    // 連接馬匹與囚車的雙車轅與韁繩
    ctx.strokeStyle = '#5a381d'
    ctx.lineWidth = 6
    ctx.beginPath()
    ctx.moveTo(118, -32 + cartBounce)
    ctx.lineTo(222, -32)
    ctx.stroke()
    ctx.strokeStyle = '#9c784c'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(112, -88 + cartBounce)
    ctx.quadraticCurveTo(180, -68, 258, -56)
    ctx.stroke()

    // --- 6C. 囚車木質車廂主體（清晰暖橡木色 + 鐵鉚釘 + 開放柵欄可見全部乘客） ---
    ctx.save()
    ctx.translate(0, cartBounce)

    // 車廂背板（木板紋理）
    ctx.fillStyle = '#472c18'
    ctx.strokeStyle = '#24150a'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.roundRect(-186, -158, 276, 118, 6)
    ctx.fill()
    ctx.stroke()

    // 內壁暖木條紋（微微被馬燈照亮）
    const lampGlow = ctx.createRadialGradient(74, -124, 10, 10, -100, 210)
    lampGlow.addColorStop(0, 'rgba(255, 198, 105, 0.44)')
    lampGlow.addColorStop(0.55, 'rgba(220, 138, 56, 0.16)')
    lampGlow.addColorStop(1, 'rgba(0, 0, 0, 0)')
    ctx.fillStyle = lampGlow
    ctx.fillRect(-184, -156, 272, 114)

    // 車內橫向木長凳
    ctx.fillStyle = '#6c4524'
    ctx.fillRect(-178, -66, 260, 10)

    // --- 6D. 車廂裡的所有人（同車奴隸 3 名 + 主角 + 魯恩，整車熱鬧又寫實！） ---
    drawSprite(ctx, sprites.slaveOld, -148, -48, 68, false, 0.92)
    drawSprite(ctx, sprites.slaveGirl, -104, -46, 66, false, 0.94)
    drawSprite(ctx, sprites.slaveThin, 48, -48, 64, true, 0.88)

    // 主角（坐於左側面向魯恩）
    drawSprite(ctx, sprites.pc, -52, -42, 76, false, 1)

    // 魯恩（坐於右側面向主角，帶溫暖柔光暈）
    const runeAura = ctx.createRadialGradient(4, -76, 6, 4, -76, 48)
    runeAura.addColorStop(0, 'rgba(255, 214, 138, 0.36)')
    runeAura.addColorStop(1, 'rgba(255, 214, 138, 0)')
    ctx.fillStyle = runeAura
    ctx.beginPath()
    ctx.arc(4, -76, 48, 0, Math.PI * 2)
    ctx.fill()
    drawSprite(ctx, sprites.rune, 4, -42, 78, false, 1)

    // 前置囚籠鐵柵欄與木框（讓人清楚看出這是奴隸囚車，但不擋住角色臉！）
    ctx.strokeStyle = 'rgba(34, 30, 28, 0.72)'
    ctx.lineWidth = 3.5
    for (let gx = -168; gx <= 76; gx += 30) {
      ctx.beginPath()
      ctx.moveTo(gx, -156)
      ctx.lineTo(gx, -68)
      ctx.stroke()
    }
    // 囚車下半實木護板（帶斜撐木條與鐵鉚釘）
    ctx.fillStyle = '#6f4623'
    ctx.strokeStyle = '#2b180b'
    ctx.lineWidth = 3
    ctx.fillRect(-190, -72, 284, 36)
    ctx.strokeRect(-190, -72, 284, 36)
    ctx.fillStyle = '#8a592e'
    ctx.fillRect(-186, -68, 276, 7)
    ctx.fillRect(-186, -46, 276, 6)
    // 鐵箍鉚釘
    ctx.fillStyle = '#2d2824'
    for (const rx of [-174, -92, -10, 72]) {
      ctx.fillRect(rx, -72, 8, 36)
    }

    // 囚車木頂棚（微拱厚木頂）
    ctx.fillStyle = '#5a371b'
    ctx.strokeStyle = '#221308'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.roundRect(-198, -172, 300, 18, 6)
    ctx.fill()
    ctx.stroke()

    // 車頭駕駛座 + 押送車夫
    ctx.fillStyle = '#5e3b1e'
    ctx.fillRect(92, -74, 42, 34)
    ctx.strokeRect(92, -74, 42, 34)
    drawSprite(ctx, sprites.driver, 114, -64, 68, false, 0.98)

    // 晃動的車頭暖橘色馬燈
    const lanternSwing = Math.sin(t * 6.5) * 4
    ctx.strokeStyle = '#2f2720'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(92, -152)
    ctx.lineTo(92 + lanternSwing, -134)
    ctx.stroke()
    const lg = ctx.createRadialGradient(92 + lanternSwing, -126, 2, 92 + lanternSwing, -126, 36)
    lg.addColorStop(0, 'rgba(255, 224, 132, 0.95)')
    lg.addColorStop(0.4, 'rgba(255, 148, 48, 0.42)')
    lg.addColorStop(1, 'rgba(255, 120, 20, 0)')
    ctx.fillStyle = lg
    ctx.beginPath()
    ctx.arc(92 + lanternSwing, -126, 36, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#ffe59c'
    ctx.fillRect(87 + lanternSwing, -133, 10, 13)

    // 角色清晰名牌
    drawNameTag(ctx, '同車奴隸', -126, -122)
    drawNameTag(ctx, playerName.value, -52, -126)
    drawNameTag(ctx, '魯恩', 4, -128, true)
    drawNameTag(ctx, '車夫', 114, -138)

    ctx.restore() // 結束車廂顛簸變換

    // --- 6E. 兩個旋轉的大木車輪（清晰醒目！） ---
    drawWoodWheel(ctx, -126, -24 + cartBounce * 0.35, 34, wheelAngle)
    drawWoodWheel(ctx, 56, -24 + cartBounce * 0.35, 34, wheelAngle)

    // --- 6F. 車頭右側隨行押送兵 ---
    const guardFrontBob = Math.abs(Math.cos(t * 7 * speedFactor)) * 3.5
    drawSprite(ctx, sprites.guardFront, 316, 4 - guardFrontBob, 72, false, 0.96)
    drawNameTag(ctx, '灰石堡押送兵', 316, -82 - guardFrontBob)

    ctx.restore() // 結束車隊縮放平移

    // 7. 輪下飛揚的塵土與寒霧微粒
    for (const d of dusts) {
      d.x = (d.x + d.vx * speedFactor + 1) % 1
      d.y = (d.y + d.vy + 1) % 1
      ctx.fillStyle = `rgba(218, 204, 182, ${d.a})`
      ctx.beginPath()
      ctx.arc(d.x * w, groundY - 12 + d.y * 56, d.r, 0, Math.PI * 2)
      ctx.fill()
    }

    // 8. 甦醒眼瞼漸開效果（waking 階段）
    if (wakeProgress.value < 1) {
      const closed = 1 - Math.min(1, wakeProgress.value * 1.15)
      const lidH = (h * 0.54) * closed
      ctx.fillStyle = '#060607'
      ctx.fillRect(0, 0, w, lidH)
      ctx.fillRect(0, h - lidH, w, lidH)
    }
  }

  rafId = requestAnimationFrame(draw)
})

onBeforeUnmount(() => {
  cancelAnimationFrame(rafId)
  abortCtrl?.abort()
  window.clearTimeout(arriveTimer)
  window.clearTimeout(wakeTimer)
})
</script>

<template>
  <div class="cart-cutscene" role="dialog" aria-modal="true" aria-label="一無所有者序章・奴隸囚車">
    <!-- 頂部場景標籤與跳過按鈕 -->
    <div class="cart-topbar">
      <span class="cart-badge">
        <GameIcon name="sparkles" :size="13" />
        {{ phase === 'arriving' ? '抵達邊境要塞・灰石堡城門' : '一無所有者・奴隸囚車（駛往灰石堡）' }}
      </span>
      <button type="button" class="skip-btn" @click="skip">
        跳過過場
      </button>
    </div>

    <!-- 上半部：完整馬車與同車眾人動畫主舞台 -->
    <div class="cart-stage" @click="phase === 'waking' && finishWake()">
      <canvas ref="canvasRef" class="cart-canvas" />
      <div v-if="phase === 'waking'" class="wake-hint">
        視線從昏沉中漸漸清晰……（點擊任意處睜眼）
      </div>
    </div>

    <!-- 下半部：車上魯恩互動對話框（雙預設選項 + AI 自由輸入） -->
    <div class="cart-panel">
      <template v-if="phase === 'arriving'">
        <div class="arrive-card">
          <div class="arrive-head">
            <span class="speaker-pill">灰石堡・城門外</span>
            <span class="sub-hint">即將進入自由探索</span>
          </div>
          <p class="arrive-text">{{ arriveText }}</p>
          <div class="arrive-actions">
            <button type="button" class="proceed-btn" @click="emit('done')">
              踏入灰石堡校場 →
            </button>
          </div>
        </div>
      </template>

      <template v-else>
        <div ref="logEl" class="chat-log">
          <div
            v-for="(m, idx) in messages"
            :key="idx"
            class="chat-row"
            :class="m.role"
          >
            <div class="chat-meta">
              <span class="chat-speaker">{{ m.role === 'rune' ? '魯恩' : playerName }}</span>
              <span v-if="m.role === 'rune' && m.source === 'ai'" class="src-tag ai">AI 回應</span>
              <span v-else-if="m.role === 'rune' && m.source === 'fallback'" class="src-tag fallback">備援劇本</span>
            </div>
            <p class="chat-bubble">
              {{ m.text }}<span v-if="sending && idx === messages.length - 1" class="caret" />
            </p>
          </div>
        </div>

        <p v-if="statusNote" class="status-note">{{ statusNote }}</p>

        <!-- 三路回應操作：兩個預設問題 + 玩家自由輸入給 AI + 繼續趕路 -->
        <div class="chat-controls">
          <div class="preset-row">
            <button
              v-for="p in RUNE_CART_PRESETS"
              :key="p.key"
              type="button"
              class="preset-btn"
              :class="{ asked: usedPresets.has(p.key) }"
              :disabled="sending"
              @click="choosePreset(p)"
            >
              「{{ p.label }}」
            </button>
            <button
              v-if="canProceed"
              type="button"
              class="proceed-btn"
              :disabled="sending"
              @click="proceedToKeep"
            >
              繼續趕路・抵達灰石堡 →
            </button>
          </div>

          <form class="input-row" @submit.prevent="sendCustomMessage">
            <input
              ref="inputEl"
              v-model="inputText"
              type="text"
              class="chat-input"
              maxlength="180"
              :disabled="sending"
              :placeholder="aiReady ? '自己打字對魯恩說點什麼…（交給 AI 由魯恩即時回答）' : '自己打字對魯恩說點什麼…（未配 API Key 時將自動走備援回應）'"
            />
            <button type="submit" class="send-btn" :disabled="sending || !inputText.trim()">
              {{ sending ? '魯恩回應中…' : '發送給 AI' }}
            </button>
            <button
              v-if="lastAsk"
              type="button"
              class="regen-btn"
              :disabled="sending"
              title="對上一句回應不滿意或未成功破甲？帶入最新破甲提示詞原地重新生成"
              @click="regenerateLastReply"
            >
              🔄 重新生成
            </button>
          </form>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.cart-cutscene {
  position: fixed;
  inset: 0;
  z-index: 950;
  display: flex;
  flex-direction: column;
  background: #0d1118;
  color: #efe6d5;
  font-family: var(--font-body, "Noto Serif TC", "Microsoft JhengHei", serif);
  overflow: hidden;
}

.cart-topbar {
  position: absolute;
  top: 12px;
  left: 16px;
  right: 16px;
  z-index: 5;
  display: flex;
  align-items: center;
  justify-content: space-between;
  pointer-events: none;
}
.cart-topbar > * {
  pointer-events: auto;
}

.cart-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 12px;
  border-radius: 999px;
  background: rgba(16, 18, 24, 0.78);
  border: 1px solid rgba(226, 188, 118, 0.45);
  color: #f3d79e;
  font-size: 12px;
  letter-spacing: 0.04em;
  backdrop-filter: blur(6px);
}

.skip-btn {
  padding: 5px 14px;
  border-radius: 999px;
  border: 1px solid rgba(235, 224, 200, 0.32);
  background: rgba(18, 18, 22, 0.72);
  color: #dcd1bc;
  font-size: 12px;
  cursor: pointer;
  transition: all 0.16s ease;
}
.skip-btn:hover {
  background: rgba(58, 46, 30, 0.88);
  color: #fff6e2;
  border-color: rgba(238, 198, 122, 0.7);
}

.cart-stage {
  position: relative;
  flex: 1 1 56%;
  min-height: 220px;
  width: 100%;
  overflow: hidden;
}

.cart-canvas {
  display: block;
  width: 100%;
  height: 100%;
}

.wake-hint {
  position: absolute;
  bottom: 14px;
  left: 50%;
  transform: translateX(-50%);
  padding: 5px 14px;
  border-radius: 999px;
  background: rgba(10, 10, 14, 0.68);
  color: rgba(242, 226, 194, 0.86);
  font-size: 12px;
  pointer-events: none;
}

.cart-panel {
  flex: 0 0 auto;
  height: clamp(230px, 41vh, 360px);
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px max(16px, calc((100vw - 980px) / 2)) 14px;
  background: linear-gradient(180deg, rgba(22, 18, 14, 0.96) 0%, rgba(14, 12, 10, 0.99) 100%);
  border-top: 1px solid rgba(218, 178, 104, 0.42);
  box-shadow: 0 -10px 30px rgba(0, 0, 0, 0.55);
}

.chat-log {
  flex: 1 1 auto;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-right: 4px;
}

.chat-row {
  display: flex;
  flex-direction: column;
  gap: 3px;
  max-width: 92%;
}
.chat-row.player {
  align-self: flex-end;
  align-items: flex-end;
}
.chat-row.rune {
  align-self: flex-start;
  align-items: flex-start;
}

.chat-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: #bda988;
}
.chat-speaker {
  font-weight: 700;
  color: #ecc984;
}
.chat-row.player .chat-speaker {
  color: #a8d2f4;
}

.src-tag {
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.16);
}
.src-tag.ai {
  background: rgba(48, 128, 92, 0.25);
  border-color: rgba(102, 214, 162, 0.45);
  color: #9ce8c2;
}
.src-tag.fallback {
  background: rgba(146, 106, 46, 0.24);
  border-color: rgba(228, 186, 108, 0.4);
  color: #e4c488;
}

.chat-bubble {
  margin: 0;
  padding: 8px 13px;
  border-radius: 10px;
  font-size: 14px;
  line-height: 1.62;
  background: rgba(42, 34, 24, 0.86);
  border: 1px solid rgba(214, 178, 114, 0.26);
  color: #f4ebd8;
  white-space: pre-wrap;
}
.chat-row.player .chat-bubble {
  background: rgba(30, 48, 66, 0.78);
  border-color: rgba(128, 178, 224, 0.34);
  color: #e2f0fc;
}

.caret {
  display: inline-block;
  width: 7px;
  height: 14px;
  margin-left: 3px;
  vertical-align: -2px;
  background: #f0cc82;
  animation: blink 0.8s steps(1) infinite;
}
@keyframes blink {
  50% { opacity: 0; }
}

.status-note {
  margin: 0;
  font-size: 11px;
  color: #d6b67c;
  opacity: 0.85;
}

.chat-controls {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.preset-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.preset-btn {
  padding: 6px 14px;
  border-radius: 8px;
  border: 1px solid rgba(224, 188, 118, 0.5);
  background: rgba(54, 41, 26, 0.88);
  color: #f6e4bc;
  font-size: 13px;
  cursor: pointer;
  transition: all 0.15s ease;
}
.preset-btn:hover:not(:disabled) {
  background: rgba(84, 62, 34, 0.95);
  border-color: #f0cc82;
}
.preset-btn.asked {
  opacity: 0.65;
  border-style: dashed;
}
.preset-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.proceed-btn {
  margin-left: auto;
  padding: 7px 18px;
  border-radius: 8px;
  border: 1px solid #f0c975;
  background: linear-gradient(135deg, #b87e2d, #8d581a);
  color: #fff7e6;
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.03em;
  cursor: pointer;
  box-shadow: 0 3px 12px rgba(184, 126, 45, 0.35);
  transition: transform 0.14s ease, filter 0.14s ease;
}
.proceed-btn:hover:not(:disabled) {
  filter: brightness(1.12);
  transform: translateY(-1px);
}
.proceed-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.input-row {
  display: flex;
  gap: 8px;
}

.chat-input {
  flex: 1 1 auto;
  padding: 8px 12px;
  border-radius: 8px;
  border: 1px solid rgba(208, 180, 130, 0.38);
  background: rgba(24, 21, 18, 0.95);
  color: #f5ebd8;
  font-size: 13.5px;
  outline: none;
}
.chat-input:focus {
  border-color: #eab968;
  box-shadow: 0 0 0 2px rgba(234, 185, 104, 0.2);
}

.send-btn {
  flex: 0 0 auto;
  padding: 8px 16px;
  border-radius: 8px;
  border: 1px solid rgba(114, 198, 162, 0.55);
  background: rgba(30, 74, 58, 0.9);
  color: #d6f7e7;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.15s ease;
}
.send-btn:hover:not(:disabled) {
  background: rgba(42, 102, 80, 0.96);
}
.send-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.regen-btn {
  padding: 9px 14px;
  border-radius: 9px;
  border: 1px solid rgba(236, 192, 108, 0.52);
  background: rgba(88, 60, 26, 0.72);
  color: #fae5b8;
  font-size: 0.84rem;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.16s ease, border-color 0.16s ease;
}
.regen-btn:hover:not(:disabled) {
  background: rgba(120, 82, 34, 0.88);
  border-color: rgba(248, 212, 134, 0.82);
}
.regen-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.arrive-card {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 12px;
  height: 100%;
  padding: 8px 12px;
}
.arrive-head {
  display: flex;
  align-items: center;
  gap: 10px;
}
.speaker-pill {
  padding: 3px 10px;
  border-radius: 999px;
  background: rgba(214, 168, 88, 0.2);
  border: 1px solid rgba(232, 188, 106, 0.55);
  color: #f4d898;
  font-size: 12px;
  font-weight: 700;
}
.sub-hint {
  font-size: 12px;
  color: #b7aa96;
}
.arrive-text {
  margin: 0;
  font-size: 16px;
  line-height: 1.75;
  color: #f7efe0;
}
.arrive-actions {
  display: flex;
  justify-content: flex-end;
}

@media (max-width: 768px), (max-height: 500px) and (pointer: coarse) {
  .cart-topbar {
    top: max(10px, env(safe-area-inset-top, 0px));
    left: max(10px, env(safe-area-inset-left, 0px));
    right: max(10px, env(safe-area-inset-right, 0px));
    gap: 6px;
  }
  .cart-badge { font-size: 11px; padding: 4px 10px; }
  .skip-btn { min-height: 32px; padding: 4px 12px; }
  .cart-stage { min-height: 160px; flex: 1 1 46%; }
  .cart-panel {
    height: clamp(240px, 48dvh, 420px);
    padding: 10px 12px max(12px, env(safe-area-inset-bottom, 0px));
  }
  .preset-row { gap: 6px; }
  .preset-btn { padding: 7px 10px; font-size: 12.5px; min-height: 36px; }
  .proceed-btn { width: 100%; margin-left: 0; min-height: 40px; }
  .chat-input { font-size: 16px; padding: 8px 10px; }
  .send-btn { min-height: 40px; padding: 8px 14px; }
  .arrive-text { font-size: 14.5px; line-height: 1.65; }
}
@media (max-height: 500px) and (pointer: coarse) {
  .cart-stage { min-height: 110px; flex: 1 1 42%; }
  .cart-panel { height: 54dvh; }
  .proceed-btn { width: auto; margin-left: auto; }
}
</style>

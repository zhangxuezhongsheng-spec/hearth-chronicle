// 羊皮紙星軌人際關係網合成音效引擎（純 Web Audio API，零外部音檔依賴）。
// 依 useSettings().effectsLevel() 動態縮放音量（full = 1.0、lite = 0.55、off = 靜音），
// 複用單例 AudioContext 與防削波壓縮總線，在單元測試或無音訊環境安全靜默略過。

import { useSettings, type FxLevel } from '@/stores/settings'

let audioCtx: AudioContext | null = null
let masterBus: AudioNode | null = null
let cachedNoiseBuf: { ac: AudioContext; buf: AudioBuffer } | null = null
let lastHoverTs = 0
let selectNoteCursor = 0

const HOVER_COOLDOWN_MS = 120

// D 大調五聲古琴／豎琴音階循環，讓連續選取節點如輕撥星圖琴弦般溫潤悅耳
const SELECT_SCALE_HZ = [440.0, 493.88, 587.33, 493.88, 369.99, 587.33] as const
const HOVER_SHIMMER_HZ = [659.25, 739.99, 880.0, 987.77] as const

/** 讀取畫面特效等級並換算成音量倍率 */
function volumeScale(): number {
  let lv: FxLevel = 'off'
  try {
    lv = useSettings().effectsLevel()
  } catch {
    return 0
  }
  if (lv === 'off') return 0
  return lv === 'lite' ? 0.55 : 1
}

function ctx(): { ac: AudioContext; scale: number } | null {
  const scale = volumeScale()
  if (scale <= 0) return null
  if (typeof window === 'undefined') return null
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  if (!audioCtx) {
    try {
      audioCtx = new Ctor()
      masterBus = null
    } catch {
      return null
    }
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {})
  }
  return { ac: audioCtx, scale }
}

/** 輕量防削波壓縮總線，確保連續撥弦與和弦疊音始終柔和圓潤 */
function bus(ac: AudioContext): AudioNode {
  if (masterBus && audioCtx === ac) return masterBus
  if (typeof ac.createDynamicsCompressor === 'function') {
    const comp = ac.createDynamicsCompressor()
    comp.threshold.value = -12
    comp.knee.value = 14
    comp.ratio.value = 5
    comp.attack.value = 0.004
    comp.release.value = 0.14
    comp.connect(ac.destination)
    masterBus = comp
    return comp
  }
  masterBus = ac.destination
  return ac.destination
}

/** 共用 0.8 秒白噪緩衝，用於細膩撥弦指尖摩擦與絲線繃斷瞬態 */
function sharedNoise(ac: AudioContext): AudioBuffer {
  if (cachedNoiseBuf && cachedNoiseBuf.ac === ac) return cachedNoiseBuf.buf
  const dur = 0.8
  const len = Math.max(1, Math.floor(ac.sampleRate * dur))
  const buf = ac.createBuffer(1, len, ac.sampleRate)
  const data = buf.getChannelData(0)
  for (let i = 0; i < len; i++) {
    data[i] = Math.random() * 2 - 1
  }
  cachedNoiseBuf = { ac, buf }
  return buf
}

function clampPan(pan: number): number {
  if (!Number.isFinite(pan)) return 0
  return Math.max(-0.72, Math.min(0.72, pan))
}

function connectPanned(ac: AudioContext, node: AudioNode, pan = 0): void {
  const dest = bus(ac)
  const p = clampPan(pan)
  if (Math.abs(p) > 0.02 && typeof ac.createStereoPanner === 'function') {
    const panner = ac.createStereoPanner()
    panner.pan.value = p
    node.connect(panner)
    panner.connect(dest)
    return
  }
  node.connect(dest)
}

interface ToneOpts {
  type: OscillatorType
  f0: number
  f1?: number
  dur: number
  vol?: number
  delay?: number
  attack?: number
  pan?: number
  lowpass?: number
  highpass?: number
}

function tone(ac: AudioContext, scale: number, opts: ToneOpts): void {
  const delay = opts.delay ?? 0
  const dur = Math.max(0.015, opts.dur)
  const vol = Math.max(0.0002, (opts.vol ?? 0.06) * scale)
  const attack = Math.min(opts.attack ?? 0.008, dur * 0.45)
  const f0 = Math.max(20, opts.f0)
  const f1 = Math.max(20, opts.f1 ?? opts.f0)
  const t = ac.currentTime + delay

  const osc = ac.createOscillator()
  osc.type = opts.type
  osc.frequency.setValueAtTime(f0, t)
  if (f1 !== f0) {
    osc.frequency.exponentialRampToValueAtTime(f1, t + dur)
  }

  const gain = ac.createGain()
  gain.gain.setValueAtTime(0.0001, t)
  gain.gain.linearRampToValueAtTime(vol, t + Math.max(0.002, attack))
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur)

  let tail: AudioNode = osc
  if (opts.highpass && opts.highpass > 40) {
    const hp = ac.createBiquadFilter()
    hp.type = 'highpass'
    hp.frequency.setValueAtTime(opts.highpass, t)
    tail.connect(hp)
    tail = hp
  }
  if (opts.lowpass && opts.lowpass > 40) {
    const lp = ac.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.setValueAtTime(opts.lowpass, t)
    tail.connect(lp)
    tail = lp
  }
  tail.connect(gain)
  connectPanned(ac, gain, opts.pan ?? 0)

  osc.start(t)
  osc.stop(t + dur + 0.03)
}

interface NoiseOpts {
  dur: number
  filterType: BiquadFilterType
  freq0: number
  freq1?: number
  q?: number
  vol?: number
  delay?: number
  attack?: number
  pan?: number
}

function noiseBurst(ac: AudioContext, scale: number, opts: NoiseOpts): void {
  const delay = opts.delay ?? 0
  const dur = Math.max(0.012, opts.dur)
  const vol = Math.max(0.0002, (opts.vol ?? 0.04) * scale)
  const attack = Math.min(opts.attack ?? 0.006, dur * 0.45)
  const freq0 = Math.max(40, opts.freq0)
  const freq1 = Math.max(40, opts.freq1 ?? opts.freq0)
  const t = ac.currentTime + delay

  const buf = sharedNoise(ac)
  const src = ac.createBufferSource()
  src.buffer = buf

  const flt = ac.createBiquadFilter()
  flt.type = opts.filterType
  flt.Q.setValueAtTime(opts.q ?? 1.4, t)
  flt.frequency.setValueAtTime(freq0, t)
  if (freq1 !== freq0) {
    flt.frequency.exponentialRampToValueAtTime(freq1, t + dur)
  }

  const gain = ac.createGain()
  gain.gain.setValueAtTime(0.0001, t)
  gain.gain.linearRampToValueAtTime(vol, t + Math.max(0.002, attack))
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur)

  src.connect(flt)
  flt.connect(gain)
  connectPanned(ac, gain, opts.pan ?? 0)

  const maxOffset = Math.max(0, buf.duration - dur - 0.03)
  const offset = maxOffset > 0 ? Math.random() * maxOffset : 0
  src.start(t, offset, dur + 0.02)
}

/**
 * 選中某個 NPC 節點或羈絆連線：
 * 柔和豎琴／古琴泛音單撥（溫潤基音＋澄澈八度／十二度泛音＋極輕指尖觸弦瞬態）
 */
export function playBondSelect(pan = 0): void {
  const env = ctx()
  if (!env) return
  const { ac, scale } = env
  try {
    const base = SELECT_SCALE_HZ[selectNoteCursor % SELECT_SCALE_HZ.length] ?? 440.0
    selectNoteCursor = (selectNoteCursor + 1) % SELECT_SCALE_HZ.length
    const jitter = 0.995 + Math.random() * 0.01
    const f = base * jitter
    const p = clampPan(pan)

    // 1. 指腹輕觸絲弦的細膩瞬態
    noiseBurst(ac, scale, {
      dur: 0.02,
      filterType: 'bandpass',
      freq0: 1480 * jitter,
      freq1: 680 * jitter,
      q: 1.8,
      vol: 0.022,
      attack: 0.002,
      pan: p,
    })

    // 2. 溫潤主弦體（微幅撥弦張力回落）
    tone(ac, scale, {
      type: 'triangle',
      f0: f * 1.006,
      f1: f,
      dur: 0.62,
      vol: 0.08,
      attack: 0.004,
      lowpass: 1950,
      pan: p,
    })

    // 3. 古琴／豎琴八度清越泛音（立體聲略偏一側）
    tone(ac, scale, {
      type: 'sine',
      f0: f * 2,
      f1: f * 1.996,
      dur: 0.44,
      vol: 0.044,
      delay: 0.003,
      attack: 0.005,
      pan: p + 0.08,
    })

    // 4. 空氣感高次泛音微光（十二度）
    tone(ac, scale, {
      type: 'sine',
      f0: f * 3,
      f1: f * 2.99,
      dur: 0.24,
      vol: 0.015,
      delay: 0.006,
      attack: 0.004,
      pan: p - 0.08,
    })

    // 5. 桐木琴箱低八度暖共振底韻
    tone(ac, scale, {
      type: 'sine',
      f0: f * 0.5,
      f1: f * 0.498,
      dur: 0.36,
      vol: 0.024,
      delay: 0.008,
      attack: 0.014,
      pan: p * 0.5,
    })
  } catch {
    // 靜默忽略不支援的音訊節點例外
  }
}

/**
 * 懸停節點或羈絆連線：
 * 極輕絲線輕顫音（內建 120ms 防刷屏節流，掠過群星不刺耳）
 */
export function playBondHover(pan = 0): void {
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
  if (now - lastHoverTs < HOVER_COOLDOWN_MS) return
  lastHoverTs = now

  const env = ctx()
  if (!env) return
  const { ac, scale } = env
  try {
    const idx = Math.floor(Math.random() * HOVER_SHIMMER_HZ.length)
    const base = HOVER_SHIMMER_HZ[idx] ?? 739.99
    const jitter = 0.97 + Math.random() * 0.06
    const f = base * jitter
    const p = clampPan(pan || (Math.random() - 0.5) * 0.24)

    // 1. 絲線微風輕掠氣息
    noiseBurst(ac, scale, {
      dur: 0.026,
      filterType: 'bandpass',
      freq0: 1560 * jitter,
      freq1: 960 * jitter,
      q: 2.2,
      vol: 0.016,
      attack: 0.005,
      pan: p,
    })

    // 2. 極細絲弦共鳴顫音
    tone(ac, scale, {
      type: 'sine',
      f0: f,
      f1: f * 0.992,
      dur: 0.145,
      vol: 0.021,
      attack: 0.006,
      pan: p,
    })

    // 3. 淡淡五度泛音尾輝
    tone(ac, scale, {
      type: 'sine',
      f0: f * 1.5,
      f1: f * 1.488,
      dur: 0.095,
      vol: 0.008,
      delay: 0.006,
      attack: 0.005,
      pan: p * 0.6,
    })
  } catch {
    // 靜默略過
  }
}

/**
 * 點擊轉變中的連線或觸發 AI 關係解讀：
 * 溫暖雙音和弦共鳴（星軌金環齊鳴的暖五度雙音＋柔美大三度微光延音）
 */
export function playBondTransitionChime(pan = 0): void {
  const env = ctx()
  if (!env) return
  const { ac, scale } = env
  try {
    const p = clampPan(pan)

    // 1. 古卷星盤轉動的輕柔空氣微光
    noiseBurst(ac, scale, {
      dur: 0.16,
      filterType: 'bandpass',
      freq0: 900,
      freq1: 1840,
      q: 1.5,
      vol: 0.022,
      attack: 0.025,
      pan: p,
    })

    // 2. 雙音主體（D5 + A5 純五度星鐘，微錯開 65ms 營造流水和鳴）
    const dyad: Array<[number, number, number, number]> = [
      // [freq, delay, panOffset, vol]
      [587.33, 0.0, -0.18, 0.068],
      [880.0, 0.065, 0.18, 0.062],
    ]
    for (const [freq, delay, panOffset, vol] of dyad) {
      const voicePan = clampPan(p * 0.4 + panOffset)
      tone(ac, scale, {
        type: 'sine',
        f0: freq,
        f1: freq * 0.998,
        dur: 0.94,
        vol,
        delay,
        attack: 0.012,
        pan: voicePan,
      })
      tone(ac, scale, {
        type: 'triangle',
        f0: freq,
        f1: freq * 0.996,
        dur: 0.56,
        vol: vol * 0.44,
        delay,
        attack: 0.008,
        lowpass: 2200,
        pan: voicePan,
      })
      // 柔和八度星芒泛音
      tone(ac, scale, {
        type: 'sine',
        f0: freq * 2,
        f1: freq * 1.994,
        dur: 0.4,
        vol: vol * 0.24,
        delay: delay + 0.008,
        attack: 0.01,
        pan: clampPan(voicePan * -0.5),
      })
    }

    // 3. 溫暖大三度微光綻放（F#5）與低八度暖墊（D4）
    tone(ac, scale, {
      type: 'sine',
      f0: 739.99,
      f1: 738.2,
      dur: 0.82,
      vol: 0.034,
      delay: 0.125,
      attack: 0.028,
      pan: p,
    })
    tone(ac, scale, {
      type: 'sine',
      f0: 293.66,
      f1: 292.9,
      dur: 0.86,
      vol: 0.028,
      delay: 0.035,
      attack: 0.04,
      pan: p * 0.3,
    })
  } catch {
    // 靜默略過
  }
}

/**
 * 查看仇敵或中止轉變：
 * 低沉繃斷聲（緊繃絲弦驟斷下墜＋深沉木腔悶響＋殘弦微震收尾）
 */
export function playBondSever(pan = 0): void {
  const env = ctx()
  if (!env) return
  const { ac, scale } = env
  try {
    const jitter = 0.96 + Math.random() * 0.08
    const p = clampPan(pan)

    // 1. 繃緊琴弦斷裂瞬間的乾脆張力抽擊
    noiseBurst(ac, scale, {
      dur: 0.048,
      filterType: 'bandpass',
      freq0: 1920 * jitter,
      freq1: 420 * jitter,
      q: 1.5,
      vol: 0.08,
      attack: 0.002,
      pan: p,
    })

    // 2. 低弦驟然失張的鋸齒下墜聲（經過低通保留厚實質感不刺耳）
    tone(ac, scale, {
      type: 'sawtooth',
      f0: 218 * jitter,
      f1: 72 * jitter,
      dur: 0.15,
      vol: 0.085,
      attack: 0.002,
      lowpass: 880,
      pan: p,
    })
    tone(ac, scale, {
      type: 'triangle',
      f0: 306 * jitter,
      f1: 116 * jitter,
      dur: 0.115,
      vol: 0.054,
      delay: 0.004,
      attack: 0.002,
      lowpass: 1080,
      pan: clampPan(p + 0.08),
    })

    // 3. 深沉空腔低頻餘震
    tone(ac, scale, {
      type: 'sine',
      f0: 116 * jitter,
      f1: 42 * jitter,
      dur: 0.36,
      vol: 0.145,
      delay: 0.01,
      attack: 0.005,
      pan: p * 0.4,
    })

    // 4. 斷弦鬆弛回彈的微弱悶震尾音
    tone(ac, scale, {
      type: 'triangle',
      f0: 156 * jitter,
      f1: 122 * jitter,
      dur: 0.14,
      vol: 0.032,
      delay: 0.068,
      attack: 0.006,
      lowpass: 520,
      pan: clampPan(p - 0.1),
    })
    noiseBurst(ac, scale, {
      dur: 0.095,
      filterType: 'lowpass',
      freq0: 540 * jitter,
      freq1: 170 * jitter,
      q: 0.9,
      vol: 0.034,
      delay: 0.058,
      attack: 0.006,
      pan: p,
    })
  } catch {
    // 靜默略過
  }
}

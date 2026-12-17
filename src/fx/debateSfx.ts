// 嘴炮系統（爐火舌戰）合成音效引擎（純 Web Audio API，零外部音檔依賴）。
// 對齊 combatSfx.ts 規範：遵守全局 fxOn()（useSettings().effectsLevel()）開關、
// 單例複用 AudioContext、經由輕量防削波壓縮總線輸出，在單元測試或無音訊環境安全靜默跳過。

import { fxOn } from './fx'

export type DebateSfxStyle = 'logic' | 'intimidate' | 'charm' | 'neutral'
export type DebateHitKind = 'enemy' | 'player' | 'shield'

let audioCtx: AudioContext | null = null
let masterBus: AudioNode | null = null
let cachedNoiseBuf: { ac: AudioContext; buf: AudioBuffer } | null = null
let lastHoverTs = 0

function ctx(): AudioContext | null {
  if (!fxOn()) return null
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
  return audioCtx
}

/** 輕量防削波總線，確保連續抽牌、高速洗牌與論點崩裂多層疊音時不破音 */
function bus(ac: AudioContext): AudioNode {
  if (masterBus && audioCtx === ac) return masterBus
  if (typeof ac.createDynamicsCompressor === 'function') {
    const comp = ac.createDynamicsCompressor()
    comp.threshold.value = -10
    comp.knee.value = 12
    comp.ratio.value = 6
    comp.attack.value = 0.003
    comp.release.value = 0.12
    comp.connect(ac.destination)
    masterBus = comp
    return comp
  }
  masterBus = ac.destination
  return ac.destination
}

/** 共用 0.65 秒白噪緩衝，隨機起始偏移避免每次紙張摩擦聽感雷同 */
function sharedNoise(ac: AudioContext): AudioBuffer {
  if (cachedNoiseBuf && cachedNoiseBuf.ac === ac) return cachedNoiseBuf.buf
  const dur = 0.65
  const len = Math.max(1, Math.floor(ac.sampleRate * dur))
  const buf = ac.createBuffer(1, len, ac.sampleRate)
  const data = buf.getChannelData(0)
  for (let i = 0; i < len; i++) {
    data[i] = Math.random() * 2 - 1
  }
  cachedNoiseBuf = { ac, buf }
  return buf
}

function connectPanned(ac: AudioContext, node: AudioNode, pan = 0): void {
  const dest = bus(ac)
  if (Math.abs(pan) > 0.02 && typeof ac.createStereoPanner === 'function') {
    const panner = ac.createStereoPanner()
    panner.pan.value = Math.max(-0.75, Math.min(0.75, pan))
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
}

function tone(ac: AudioContext, opts: ToneOpts): void {
  const delay = opts.delay ?? 0
  const dur = Math.max(0.012, opts.dur)
  const vol = opts.vol ?? 0.1
  const attack = Math.min(opts.attack ?? 0.01, dur * 0.45)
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
  gain.gain.linearRampToValueAtTime(Math.max(0.0002, vol), t + Math.max(0.002, attack))
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur)

  if (opts.lowpass && opts.lowpass > 40) {
    const lp = ac.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.setValueAtTime(opts.lowpass, t)
    osc.connect(lp)
    lp.connect(gain)
  } else {
    osc.connect(gain)
  }

  connectPanned(ac, gain, opts.pan ?? 0)
  osc.start(t)
  osc.stop(t + dur + 0.025)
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

function noiseBurst(ac: AudioContext, opts: NoiseOpts): void {
  const delay = opts.delay ?? 0
  const dur = Math.max(0.012, opts.dur)
  const vol = opts.vol ?? 0.08
  const attack = Math.min(opts.attack ?? 0.008, dur * 0.45)
  const freq0 = Math.max(40, opts.freq0)
  const freq1 = Math.max(40, opts.freq1 ?? opts.freq0)
  const t = ac.currentTime + delay

  const buf = sharedNoise(ac)
  const src = ac.createBufferSource()
  src.buffer = buf

  const flt = ac.createBiquadFilter()
  flt.type = opts.filterType
  flt.Q.setValueAtTime(opts.q ?? 1.2, t)
  flt.frequency.setValueAtTime(freq0, t)
  if (freq1 !== freq0) {
    flt.frequency.exponentialRampToValueAtTime(freq1, t + dur)
  }

  const gain = ac.createGain()
  gain.gain.setValueAtTime(0.0001, t)
  gain.gain.linearRampToValueAtTime(Math.max(0.0002, vol), t + Math.max(0.002, attack))
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur)

  src.connect(flt)
  flt.connect(gain)
  connectPanned(ac, gain, opts.pan ?? 0)

  const maxOffset = Math.max(0, buf.duration - dur - 0.03)
  const offset = maxOffset > 0 ? Math.random() * maxOffset : 0
  src.start(t, offset, dur + 0.02)
}

/** 滑鼠懸停手牌：輕脆羊皮紙彈指聲（極短、溫潤輕柔、低於 2kHz 防高頻刺耳） */
export function playDebateCardHover(): void {
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
  if (now - lastHoverTs < 30) return
  lastHoverTs = now

  const ac = ctx()
  if (!ac) return
  try {
    const jitter = 0.96 + Math.random() * 0.08
    // 1. 極短羊皮紙邊緣輕掠聲（柔和帶通，絕無高頻毛刺）
    noiseBurst(ac, {
      dur: 0.028,
      filterType: 'bandpass',
      freq0: 1260 * jitter,
      freq1: 720 * jitter,
      q: 1.35,
      vol: 0.042,
      attack: 0.003,
    })
    // 2. 紙牌本體輕輕抬起的溫潤木紙彈指
    tone(ac, {
      type: 'triangle',
      f0: 385 * jitter,
      f1: 235 * jitter,
      dur: 0.025,
      vol: 0.032,
      attack: 0.003,
      lowpass: 1400,
    })
    // 3. 一絲細膩空氣泛音增添高級手感
    tone(ac, {
      type: 'sine',
      f0: 920 * jitter,
      f1: 680 * jitter,
      dur: 0.022,
      vol: 0.014,
      attack: 0.003,
    })
  } catch {
    // 靜默忽略不支援的音訊節點例外
  }
}

/** 抽牌入手：模擬實體卡牌從牌堆抽出「刷—啪」摩擦與彈響，隨 index 微幅遞增音高 */
export function playDebateCardDraw(index = 0): void {
  const ac = ctx()
  if (!ac) return
  try {
    const idx = Math.max(0, Math.min(10, Math.floor(index)))
    const pitch = Math.pow(1.045, idx)
    const pan = -0.34 + Math.min(idx, 7) * 0.095

    // 階段 1：「刷」— 卡背滑離牌堆的雙層羊皮紙摩擦
    noiseBurst(ac, {
      dur: 0.078,
      filterType: 'bandpass',
      freq0: 900 * pitch,
      freq1: 2150 * pitch,
      q: 1.25,
      vol: 0.084,
      attack: 0.01,
      pan: pan - 0.08,
    })
    noiseBurst(ac, {
      dur: 0.068,
      filterType: 'bandpass',
      freq0: 460 * pitch,
      freq1: 840 * pitch,
      q: 1.0,
      vol: 0.044,
      attack: 0.008,
      pan: pan - 0.06,
    })

    // 階段 2：「啪」— 俐落彈開落入手牌扇面的清脆紙彈
    noiseBurst(ac, {
      dur: 0.03,
      filterType: 'bandpass',
      freq0: 1980 * pitch,
      freq1: 860 * pitch,
      q: 1.4,
      vol: 0.068,
      delay: 0.052,
      attack: 0.003,
      pan,
    })
    tone(ac, {
      type: 'triangle',
      f0: 315 * pitch,
      f1: 158 * pitch,
      dur: 0.046,
      vol: 0.076,
      delay: 0.052,
      attack: 0.003,
      pan,
      lowpass: 1800,
    })
    tone(ac, {
      type: 'sine',
      f0: 840 * pitch,
      f1: 620 * pitch,
      dur: 0.038,
      vol: 0.024,
      delay: 0.056,
      attack: 0.003,
      pan,
    })
  } catch {
    // 靜默略過
  }
}

/** 打出話術卡牌：四大流派各自擁有高辨識度且清脆擬真的專屬音響語言 */
export function playDebateCardPlay(style: DebateSfxStyle): void {
  const ac = ctx()
  if (!ac) return
  try {
    // 共通的俐落甩牌起手破風
    noiseBurst(ac, {
      dur: 0.055,
      filterType: 'bandpass',
      freq0: 1050,
      freq1: 2250,
      q: 1.25,
      vol: 0.055,
      attack: 0.005,
    })

    if (style === 'logic') {
      // 邏輯藍：清澈藍寶石水晶和弦叮鳴＋銳利破風
      noiseBurst(ac, {
        dur: 0.115,
        filterType: 'bandpass',
        freq0: 1450,
        freq1: 3300,
        q: 1.75,
        vol: 0.088,
        delay: 0.012,
        attack: 0.006,
      })
      noiseBurst(ac, {
        dur: 0.085,
        filterType: 'highpass',
        freq0: 2550,
        freq1: 1350,
        q: 1.0,
        vol: 0.038,
        delay: 0.042,
      })
      const chord = [739.99, 880.0, 1108.73, 1318.51, 1760.0]
      const pans = [-0.28, -0.14, 0, 0.16, 0.3]
      chord.forEach((f, i) => {
        const d = 0.018 + i * 0.025
        const pan = pans[i] ?? 0
        tone(ac, {
          type: 'sine',
          f0: f,
          f1: f * 0.998,
          dur: 0.42 + i * 0.035,
          vol: 0.072 - i * 0.006,
          delay: d,
          attack: 0.004,
          pan,
        })
        tone(ac, {
          type: 'triangle',
          f0: f * 1.5,
          f1: f * 1.495,
          dur: 0.22,
          vol: 0.018,
          delay: d + 0.006,
          attack: 0.004,
          pan: -pan * 0.5,
          lowpass: 4200,
        })
      })
      return
    }

    if (style === 'intimidate') {
      // 威懾紅：沉重木桌拍案低頻震擊＋火光爆燃
      tone(ac, {
        type: 'sine',
        f0: 142,
        f1: 36,
        dur: 0.26,
        vol: 0.25,
        attack: 0.004,
      })
      tone(ac, {
        type: 'triangle',
        f0: 255,
        f1: 68,
        dur: 0.135,
        vol: 0.165,
        attack: 0.003,
        lowpass: 1200,
      })
      noiseBurst(ac, {
        dur: 0.095,
        filterType: 'bandpass',
        freq0: 940,
        freq1: 230,
        q: 0.9,
        vol: 0.16,
        attack: 0.003,
      })
      // 火光轟然爆燃
      noiseBurst(ac, {
        dur: 0.29,
        filterType: 'lowpass',
        freq0: 1280,
        freq1: 240,
        q: 0.85,
        vol: 0.145,
        delay: 0.028,
        attack: 0.014,
      })
      noiseBurst(ac, {
        dur: 0.2,
        filterType: 'bandpass',
        freq0: 2450,
        freq1: 1020,
        q: 1.55,
        vol: 0.068,
        delay: 0.045,
        attack: 0.01,
      })
      // 壓迫感低銅管五度咆哮
      tone(ac, {
        type: 'sawtooth',
        f0: 110,
        f1: 82.41,
        dur: 0.24,
        vol: 0.072,
        delay: 0.022,
        attack: 0.012,
        lowpass: 680,
        pan: -0.15,
      })
      tone(ac, {
        type: 'sawtooth',
        f0: 164.81,
        f1: 123.47,
        dur: 0.24,
        vol: 0.064,
        delay: 0.026,
        attack: 0.012,
        lowpass: 780,
        pan: 0.15,
      })
      return
    }

    if (style === 'charm') {
      // 魅惑粉：溫暖夢幻豎琴上行琶音＋柔美泛音
      noiseBurst(ac, {
        dur: 0.095,
        filterType: 'bandpass',
        freq0: 840,
        freq1: 1680,
        q: 1.15,
        vol: 0.042,
        attack: 0.015,
      })
      const harp = [523.25, 659.25, 783.99, 987.77, 1174.66, 1567.98]
      harp.forEach((f, i) => {
        const d = 0.015 + i * 0.036
        const pan = -0.34 + i * 0.135
        tone(ac, {
          type: 'triangle',
          f0: f,
          f1: f * 0.997,
          dur: 0.46 + i * 0.045,
          vol: 0.068 - i * 0.004,
          delay: d,
          attack: 0.007,
          pan,
          lowpass: 3200,
        })
        tone(ac, {
          type: 'sine',
          f0: f * 2,
          f1: f * 1.995,
          dur: 0.34,
          vol: 0.02,
          delay: d + 0.01,
          attack: 0.012,
          pan: pan * 0.65,
        })
      })
      // 絲絨暖光底墊和弦
      tone(ac, { type: 'sine', f0: 261.63, dur: 0.54, vol: 0.042, delay: 0.04, attack: 0.045, pan: -0.18 })
      tone(ac, { type: 'sine', f0: 392.0, dur: 0.54, vol: 0.038, delay: 0.055, attack: 0.045, pan: 0.18 })
      return
    }

    // 通用灰：清脆銅盾結界展開叮噹聲
    const partials: Array<[OscillatorType, number, number, number]> = [
      ['sine', 587.33, 0.34, 0.085],
      ['triangle', 880.0, 0.3, 0.058],
      ['sine', 1342.0, 0.26, 0.038],
      ['sine', 1975.0, 0.22, 0.022],
    ]
    partials.forEach(([type, freq, dur, vol], i) => {
      tone(ac, {
        type,
        f0: freq,
        f1: freq * 0.992,
        dur,
        vol,
        delay: 0.012 + i * 0.008,
        attack: 0.004,
        pan: (i - 1.5) * 0.14,
      })
    })
    tone(ac, {
      type: 'triangle',
      f0: 196,
      f1: 112,
      dur: 0.125,
      vol: 0.105,
      delay: 0.025,
      attack: 0.005,
      lowpass: 950,
    })
    noiseBurst(ac, {
      dur: 0.14,
      filterType: 'bandpass',
      freq0: 1080,
      freq1: 2450,
      q: 1.4,
      vol: 0.06,
      delay: 0.03,
      attack: 0.012,
    })
    tone(ac, { type: 'triangle', f0: 440, dur: 0.3, vol: 0.054, delay: 0.068, attack: 0.008, lowpass: 2400 })
    tone(ac, { type: 'triangle', f0: 659.25, dur: 0.32, vol: 0.048, delay: 0.082, attack: 0.008, lowpass: 2600 })
  } catch {
    // 靜默略過
  }
}

/** 舌戰受擊／護盾格擋音效 */
export function playDebateHit(kind: DebateHitKind): void {
  const ac = ctx()
  if (!ac) return
  try {
    if (kind === 'shield') {
      // 冷靜護盾格擋：清脆青銅水晶擋格叮噹聲
      tone(ac, { type: 'sine', f0: 932, f1: 890, dur: 0.24, vol: 0.085, attack: 0.003, pan: -0.1 })
      tone(ac, { type: 'triangle', f0: 1425, f1: 1365, dur: 0.21, vol: 0.056, attack: 0.003, pan: 0.12, lowpass: 3400 })
      tone(ac, { type: 'sine', f0: 2340, f1: 2120, dur: 0.16, vol: 0.03, attack: 0.003 })
      noiseBurst(ac, {
        dur: 0.055,
        filterType: 'bandpass',
        freq0: 2950,
        freq1: 1480,
        q: 2.0,
        vol: 0.068,
        attack: 0.003,
      })
      tone(ac, { type: 'triangle', f0: 185, f1: 105, dur: 0.07, vol: 0.074, attack: 0.004, lowpass: 900 })
      return
    }

    if (kind === 'enemy') {
      // 擊中對手防線：紮實爽快的重擊悶響
      tone(ac, { type: 'sine', f0: 170, f1: 50, dur: 0.145, vol: 0.2, attack: 0.004 })
      tone(ac, { type: 'triangle', f0: 380, f1: 122, dur: 0.088, vol: 0.135, attack: 0.003, lowpass: 1600 })
      noiseBurst(ac, {
        dur: 0.075,
        filterType: 'bandpass',
        freq0: 1650,
        freq1: 420,
        q: 1.1,
        vol: 0.12,
        attack: 0.003,
      })
      return
    }

    // 玩家定力受損：沉悶壓迫低頻震擊
    tone(ac, { type: 'sine', f0: 118, f1: 34, dur: 0.22, vol: 0.22, attack: 0.005 })
    tone(ac, {
      type: 'sawtooth',
      f0: 155,
      f1: 88,
      dur: 0.15,
      vol: 0.082,
      delay: 0.012,
      attack: 0.008,
      lowpass: 520,
    })
    noiseBurst(ac, {
      dur: 0.14,
      filterType: 'lowpass',
      freq0: 680,
      freq1: 170,
      q: 0.9,
      vol: 0.13,
      attack: 0.005,
    })
  } catch {
    // 靜默略過
  }
}

/** 敵方外圍論點被擊破：清脆琉璃／石碑崩裂爆破音效 */
export function playDebateArgBreak(): void {
  const ac = ctx()
  if (!ac) return
  try {
    // 1. 石碑斷裂低頻爆破衝擊
    tone(ac, { type: 'sine', f0: 158, f1: 32, dur: 0.26, vol: 0.23, attack: 0.004 })
    noiseBurst(ac, {
      dur: 0.3,
      filterType: 'lowpass',
      freq0: 690,
      freq1: 115,
      q: 0.9,
      vol: 0.165,
      attack: 0.005,
    })

    // 2. 琉璃瞬間崩裂的高脆斷面
    tone(ac, { type: 'triangle', f0: 1020, f1: 410, dur: 0.085, vol: 0.105, delay: 0.008, attack: 0.003 })
    noiseBurst(ac, {
      dur: 0.16,
      filterType: 'highpass',
      freq0: 2150,
      freq1: 880,
      q: 1.0,
      vol: 0.115,
      delay: 0.01,
      attack: 0.004,
    })

    // 3. 七片清脆琉璃／玉石碎屑飛濺（立體聲左右錯落叮噹）
    const shards: Array<[number, number, number, number]> = [
      [1680, 0.024, -0.5, 0.056],
      [2180, 0.046, 0.44, 0.052],
      [2590, 0.07, -0.28, 0.048],
      [1940, 0.1, 0.54, 0.046],
      [2860, 0.13, -0.4, 0.042],
      [2360, 0.166, 0.26, 0.038],
      [3080, 0.205, 0.06, 0.032],
    ]
    shards.forEach(([freq, delay, pan, vol], i) => {
      tone(ac, {
        type: i % 2 === 0 ? 'sine' : 'triangle',
        f0: freq,
        f1: freq * 0.93,
        dur: 0.12 + (i % 3) * 0.035,
        vol,
        delay,
        attack: 0.003,
        pan,
        lowpass: 4200,
      })
    })

    // 4. 破陣成就清鳴五度和聲
    tone(ac, { type: 'sine', f0: 587.33, dur: 0.28, vol: 0.052, delay: 0.06, attack: 0.008, pan: -0.15 })
    tone(ac, { type: 'sine', f0: 880.0, dur: 0.32, vol: 0.048, delay: 0.085, attack: 0.008, pan: 0.15 })
  } catch {
    // 靜默略過
  }
}

/** 回合結束手牌齊掃進棄牌堆：連續紙牌滑落疊放聲 */
export function playDebateDiscardSweep(): void {
  const ac = ctx()
  if (!ac) return
  try {
    for (let i = 0; i < 5; i++) {
      const delay = i * 0.042
      const scale = 1 - i * 0.065
      const pan = -0.42 + i * 0.21
      noiseBurst(ac, {
        dur: 0.068,
        filterType: 'bandpass',
        freq0: 1620 * scale,
        freq1: 720 * scale,
        q: 1.2,
        vol: 0.064,
        delay,
        attack: 0.008,
        pan,
      })
      tone(ac, {
        type: 'triangle',
        f0: 290 * scale,
        f1: 160 * scale,
        dur: 0.034,
        vol: 0.04,
        delay: delay + 0.028,
        attack: 0.003,
        pan: pan + 0.05,
        lowpass: 1400,
      })
    }
    // 疊落棄牌托盤的輕柔悶拍
    tone(ac, { type: 'triangle', f0: 155, f1: 86, dur: 0.09, vol: 0.078, delay: 0.235, attack: 0.005, pan: 0.4, lowpass: 850 })
    noiseBurst(ac, {
      dur: 0.065,
      filterType: 'lowpass',
      freq0: 760,
      freq1: 300,
      q: 0.9,
      vol: 0.052,
      delay: 0.235,
      attack: 0.006,
      pan: 0.4,
    })
  } catch {
    // 靜默略過
  }
}

/** 棄牌堆洗回抽牌堆：嘩啦啦高速橋式洗牌＋齊疊落桌聲 */
export function playDebateReshuffle(): void {
  const ac = ctx()
  if (!ac) return
  try {
    const riffleDelays = [0, 0.034, 0.066, 0.096, 0.124, 0.15, 0.174, 0.197, 0.219, 0.24, 0.261]
    riffleDelays.forEach((delay, i) => {
      const pan = i % 2 === 0 ? -0.2 : 0.2
      noiseBurst(ac, {
        dur: 0.025,
        filterType: 'bandpass',
        freq0: 1450 + i * 75,
        freq1: 880 + i * 35,
        q: 1.55,
        vol: 0.058,
        delay,
        attack: 0.003,
        pan,
      })
      tone(ac, {
        type: 'triangle',
        f0: 420 + (i % 4) * 58,
        f1: 235,
        dur: 0.022,
        vol: 0.034,
        delay,
        attack: 0.002,
        pan,
        lowpass: 1800,
      })
    })
    // 橋式收牌瀑布滑合
    noiseBurst(ac, {
      dur: 0.11,
      filterType: 'bandpass',
      freq0: 1120,
      freq1: 2300,
      q: 1.15,
      vol: 0.076,
      delay: 0.292,
      attack: 0.01,
    })
    noiseBurst(ac, {
      dur: 0.1,
      filterType: 'bandpass',
      freq0: 2100,
      freq1: 920,
      q: 1.2,
      vol: 0.066,
      delay: 0.34,
      attack: 0.008,
    })
    // 整疊牌俐落敲齊歸位
    tone(ac, { type: 'triangle', f0: 225, f1: 92, dur: 0.075, vol: 0.098, delay: 0.405, attack: 0.004, pan: -0.3, lowpass: 1100 })
    noiseBurst(ac, {
      dur: 0.05,
      filterType: 'bandpass',
      freq0: 980,
      freq1: 380,
      q: 1.0,
      vol: 0.065,
      delay: 0.405,
      attack: 0.004,
      pan: -0.3,
    })
  } catch {
    // 靜默略過
  }
}

/** 先攻硬幣拋擲：金屬硬幣高拋清鳴、空中旋風與木桌連彈落定聲 */
export function playDebateCoinFlip(): void {
  const ac = ctx()
  if (!ac) return
  try {
    // 1. 拇指彈飛瞬鳴「叮！」
    noiseBurst(ac, {
      dur: 0.042,
      filterType: 'bandpass',
      freq0: 1850,
      freq1: 2750,
      q: 1.5,
      vol: 0.054,
      attack: 0.003,
    })
    tone(ac, { type: 'sine', f0: 2460, f1: 2438, dur: 0.38, vol: 0.082, attack: 0.002 })
    tone(ac, { type: 'sine', f0: 3690, f1: 3655, dur: 0.32, vol: 0.042, attack: 0.002 })
    tone(ac, { type: 'sine', f0: 5120, f1: 5050, dur: 0.22, vol: 0.016, attack: 0.002 })

    // 2. 空中翻旋的週期金屬微閃
    const spins = [0.075, 0.145, 0.215, 0.285]
    spins.forEach((delay, i) => {
      tone(ac, {
        type: 'sine',
        f0: 2450 + (i % 2) * 145,
        f1: 2380 + (i % 2) * 120,
        dur: 0.05,
        vol: 0.022,
        delay,
        attack: 0.006,
        pan: i % 2 === 0 ? -0.18 : 0.18,
      })
    })

    // 3. 落桌由慢轉急的金屬連彈定格
    const bounces = [0.42, 0.54, 0.625, 0.685, 0.725]
    bounces.forEach((delay, i) => {
      const decay = Math.pow(0.74, i)
      const f = 1920 + i * 95
      tone(ac, {
        type: 'sine',
        f0: f,
        f1: f * 0.992,
        dur: 0.115 - i * 0.012,
        vol: 0.068 * decay,
        delay,
        attack: 0.002,
      })
      tone(ac, {
        type: 'sine',
        f0: f * 1.5,
        f1: f * 1.485,
        dur: 0.085 - i * 0.008,
        vol: 0.032 * decay,
        delay,
        attack: 0.002,
      })
      tone(ac, {
        type: 'triangle',
        f0: 380 + i * 36,
        f1: 195,
        dur: 0.032,
        vol: 0.06 * decay,
        delay,
        attack: 0.002,
        lowpass: 1600,
      })
    })
  } catch {
    // 靜默略過
  }
}

/** 話術典籍翻頁：精裝羊皮紙古書「沙沙」翻書與輕合聲 */
export function playDebateBookFlip(): void {
  const ac = ctx()
  if (!ac) return
  try {
    // 1. 指尖掀開厚羊皮紙角
    noiseBurst(ac, {
      dur: 0.065,
      filterType: 'bandpass',
      freq0: 760,
      freq1: 1320,
      q: 1.1,
      vol: 0.054,
      attack: 0.01,
      pan: 0.34,
    })
    // 2. 兩段立體聲「沙—沙」寬幅翻頁弧線
    noiseBurst(ac, {
      dur: 0.115,
      filterType: 'bandpass',
      freq0: 940,
      freq1: 1920,
      q: 1.0,
      vol: 0.088,
      delay: 0.048,
      attack: 0.014,
      pan: 0.16,
    })
    noiseBurst(ac, {
      dur: 0.13,
      filterType: 'bandpass',
      freq0: 1780,
      freq1: 780,
      q: 1.1,
      vol: 0.082,
      delay: 0.112,
      attack: 0.012,
      pan: -0.22,
    })
    // 紙張纖維絲絨微沙
    noiseBurst(ac, {
      dur: 0.135,
      filterType: 'bandpass',
      freq0: 2480,
      freq1: 1420,
      q: 1.75,
      vol: 0.028,
      delay: 0.065,
      attack: 0.018,
    })
    // 3. 書頁平貼落定＋皮質書脊微響
    noiseBurst(ac, {
      dur: 0.082,
      filterType: 'lowpass',
      freq0: 580,
      freq1: 190,
      q: 0.85,
      vol: 0.062,
      delay: 0.215,
      attack: 0.01,
      pan: -0.3,
    })
    tone(ac, {
      type: 'triangle',
      f0: 172,
      f1: 115,
      dur: 0.062,
      vol: 0.044,
      delay: 0.218,
      attack: 0.008,
      pan: -0.25,
      lowpass: 720,
    })
  } catch {
    // 靜默略過
  }
}

/** 回合輪換提示：爐石風格溫暖酒館號角和弦（我方明朗上行／敵方低沉警戒） */
export function playDebateTurnBanner(isPlayer: boolean): void {
  const ac = ctx()
  if (!ac) return
  try {
    if (isPlayer) {
      noiseBurst(ac, {
        dur: 0.11,
        filterType: 'bandpass',
        freq0: 880,
        freq1: 1960,
        q: 1.25,
        vol: 0.052,
        attack: 0.014,
      })
      const notes = [293.66, 369.99, 440.0, 587.33]
      notes.forEach((f, i) => {
        tone(ac, {
          type: 'triangle',
          f0: f,
          f1: f * 1.002,
          dur: 0.36 + i * 0.055,
          vol: 0.085 + i * 0.004,
          delay: i * 0.045,
          attack: 0.01,
          pan: -0.2 + i * 0.13,
          lowpass: 2450,
        })
      })
      tone(ac, {
        type: 'sine',
        f0: 1174.66,
        dur: 0.46,
        vol: 0.042,
        delay: 0.145,
        attack: 0.008,
      })
      return
    }

    // 敵方回合：沉穩低鼓＋小調警示和弦
    tone(ac, { type: 'sine', f0: 125, f1: 54, dur: 0.165, vol: 0.14, attack: 0.005 })
    const cue = [329.63, 261.63, 220.0]
    cue.forEach((f, i) => {
      tone(ac, {
        type: 'triangle',
        f0: f,
        f1: f * 0.99,
        dur: 0.34 + i * 0.05,
        vol: 0.075,
        delay: 0.02 + i * 0.075,
        attack: 0.014,
        pan: 0.18 - i * 0.16,
        lowpass: 1380,
      })
    })
    tone(ac, { type: 'sine', f0: 146.83, dur: 0.46, vol: 0.065, delay: 0.04, attack: 0.02 })
  } catch {
    // 靜默略過
  }
}

/** 舌戰終局結算：勝利凱旋銅管號角和弦／落敗低沉大提琴弦樂嘆息 */
export function playDebateEnd(victory: boolean): void {
  const ac = ctx()
  if (!ac) return
  try {
    if (victory) {
      // 定音鼓輕擊助威
      tone(ac, { type: 'sine', f0: 132, f1: 66, dur: 0.22, vol: 0.155, delay: 0, attack: 0.006 })
      tone(ac, { type: 'sine', f0: 138, f1: 65, dur: 0.34, vol: 0.185, delay: 0.33, attack: 0.006 })

      const brassChord = (freqs: number[], delay: number, dur: number, vol: number) => {
        freqs.forEach((f, i) => {
          const pan = freqs.length > 1 ? -0.28 + (i / (freqs.length - 1)) * 0.56 : 0
          tone(ac, {
            type: 'sawtooth',
            f0: f,
            f1: f * 1.003,
            dur,
            vol: vol * 0.56,
            delay,
            attack: 0.028,
            pan,
            lowpass: 1820,
          })
          tone(ac, {
            type: 'triangle',
            f0: f,
            dur,
            vol: vol * 0.64,
            delay,
            attack: 0.022,
            pan: pan * 0.7,
            lowpass: 2400,
          })
        })
      }

      // 凱旋三拍號角：C5 起手 → 推進 → 宏亮 C 大調終止
      brassChord([261.63, 392.0], 0.0, 0.17, 0.078)
      brassChord([329.63, 392.0, 523.25], 0.145, 0.2, 0.084)
      brassChord([261.63, 392.0, 523.25, 659.25, 783.99], 0.33, 0.92, 0.088)

      // 金色輝光鐘鳴點綴
      const bells = [1046.5, 1318.51, 1567.98]
      bells.forEach((f, i) => {
        tone(ac, {
          type: 'sine',
          f0: f,
          dur: 0.62,
          vol: 0.046 - i * 0.005,
          delay: 0.36 + i * 0.085,
          attack: 0.008,
          pan: -0.22 + i * 0.22,
        })
      })
      return
    }

    // 落敗：低沉大提琴與中提琴下行嘆息（D 小調緩沉）
    const stringChord = (freqs: Array<[number, number]>, delay: number, dur: number, vol: number) => {
      freqs.forEach(([f0, f1], i) => {
        const pan = -0.25 + i * 0.25
        tone(ac, {
          type: 'sawtooth',
          f0,
          f1,
          dur,
          vol: vol * 0.5,
          delay,
          attack: 0.085,
          pan,
          lowpass: 880,
        })
        tone(ac, {
          type: 'sine',
          f0,
          f1,
          dur,
          vol: vol * 0.72,
          delay,
          attack: 0.075,
          pan: pan * 0.6,
        })
      })
    }

    stringChord(
      [
        [146.83, 146.0],
        [220.0, 218.5],
        [349.23, 345.0],
      ],
      0.0,
      0.48,
      0.08,
    )
    stringChord(
      [
        [130.81, 129.8],
        [196.0, 194.5],
        [329.63, 326.0],
      ],
      0.38,
      0.5,
      0.076,
    )
    stringChord(
      [
        [110.0, 108.5],
        [164.81, 162.5],
        [293.66, 261.63],
      ],
      0.78,
      0.78,
      0.082,
    )
  } catch {
    // 靜默略過
  }
}

/** 舌戰全屏雙翼對峙過場開場音：低沉大鼓重擊＋金屬捲軸／長劍交錯破風＋莊嚴懸疑銅管五度長音（約 0.9s） */
export function playDebateIntroStart(): void {
  const ac = ctx()
  if (!ac) return
  try {
    // 1. 低沉大鼓重擊（厚實胸腔震擊＋大廳回響）
    tone(ac, {
      type: 'sine',
      f0: 118,
      f1: 38,
      dur: 0.36,
      vol: 0.24,
      attack: 0.005,
    })
    tone(ac, {
      type: 'triangle',
      f0: 185,
      f1: 64,
      dur: 0.22,
      vol: 0.135,
      attack: 0.004,
      lowpass: 720,
    })
    noiseBurst(ac, {
      dur: 0.18,
      filterType: 'lowpass',
      freq0: 580,
      freq1: 140,
      q: 0.85,
      vol: 0.14,
      attack: 0.004,
    })
    tone(ac, {
      type: 'sine',
      f0: 88,
      f1: 44,
      dur: 0.28,
      vol: 0.072,
      delay: 0.065,
      attack: 0.014,
    })

    // 2. 雙翼對峙破風＋金屬捲軸／長劍交錯微鳴（立體聲左右合擊，柔化高頻不刺耳）
    noiseBurst(ac, {
      dur: 0.24,
      filterType: 'bandpass',
      freq0: 680,
      freq1: 2150,
      q: 1.3,
      vol: 0.085,
      delay: 0.02,
      attack: 0.026,
      pan: -0.45,
    })
    noiseBurst(ac, {
      dur: 0.24,
      filterType: 'bandpass',
      freq0: 740,
      freq1: 2300,
      q: 1.35,
      vol: 0.085,
      delay: 0.055,
      attack: 0.026,
      pan: 0.45,
    })
    tone(ac, {
      type: 'triangle',
      f0: 1280,
      f1: 980,
      dur: 0.26,
      vol: 0.042,
      delay: 0.13,
      attack: 0.008,
      pan: -0.18,
      lowpass: 2400,
    })
    tone(ac, {
      type: 'sine',
      f0: 1920,
      f1: 1760,
      dur: 0.22,
      vol: 0.026,
      delay: 0.145,
      attack: 0.008,
      pan: 0.18,
      lowpass: 2600,
    })
    noiseBurst(ac, {
      dur: 0.16,
      filterType: 'bandpass',
      freq0: 2100,
      freq1: 1080,
      q: 2.0,
      vol: 0.046,
      delay: 0.135,
      attack: 0.008,
    })

    // 3. 莊嚴懸疑銅管開放五度長音（D2–D3–A3–D4，沉穩厚實延展至 ~0.90s）
    tone(ac, {
      type: 'sawtooth',
      f0: 73.42,
      f1: 73.1,
      dur: 0.8,
      vol: 0.068,
      delay: 0.09,
      attack: 0.11,
      lowpass: 420,
    })
    tone(ac, {
      type: 'sine',
      f0: 73.42,
      dur: 0.8,
      vol: 0.09,
      delay: 0.09,
      attack: 0.1,
    })
    // D3 主聲部
    tone(ac, {
      type: 'sawtooth',
      f0: 146.83,
      f1: 147.3,
      dur: 0.78,
      vol: 0.06,
      delay: 0.11,
      attack: 0.12,
      pan: -0.22,
      lowpass: 920,
    })
    tone(ac, {
      type: 'triangle',
      f0: 146.83,
      f1: 147.2,
      dur: 0.78,
      vol: 0.066,
      delay: 0.11,
      attack: 0.11,
      pan: -0.16,
      lowpass: 1350,
    })
    // A3 純五度懸疑張力聲部
    tone(ac, {
      type: 'sawtooth',
      f0: 219.2,
      f1: 220.6,
      dur: 0.77,
      vol: 0.056,
      delay: 0.13,
      attack: 0.13,
      pan: 0.22,
      lowpass: 1080,
    })
    tone(ac, {
      type: 'triangle',
      f0: 219.4,
      f1: 220.4,
      dur: 0.77,
      vol: 0.06,
      delay: 0.13,
      attack: 0.12,
      pan: 0.16,
      lowpass: 1550,
    })
    // D4 溫潤高銅管光澤
    tone(ac, {
      type: 'triangle',
      f0: 293.66,
      f1: 294.4,
      dur: 0.68,
      vol: 0.036,
      delay: 0.2,
      attack: 0.14,
      lowpass: 1650,
    })
  } catch {
    // 靜默略過
  }
}

/** 舌戰過場蓄滿帷幕拉開收尾音：清亮古鐘叮鳴＋快速氣流綻放和弦（約 0.55s） */
export function playDebateIntroReady(): void {
  const ac = ctx()
  if (!ac) return
  try {
    // 1. 雙翼帷幕拉開的快速氣流綻放
    noiseBurst(ac, {
      dur: 0.2,
      filterType: 'bandpass',
      freq0: 720,
      freq1: 2450,
      q: 1.15,
      vol: 0.068,
      delay: 0.0,
      attack: 0.018,
      pan: -0.35,
    })
    noiseBurst(ac, {
      dur: 0.2,
      filterType: 'bandpass',
      freq0: 760,
      freq1: 2600,
      q: 1.15,
      vol: 0.068,
      delay: 0.015,
      attack: 0.018,
      pan: 0.35,
    })
    tone(ac, {
      type: 'sine',
      f0: 146.83,
      f1: 110.0,
      dur: 0.18,
      vol: 0.088,
      attack: 0.008,
    })

    // 2. 清亮古鐘叮鳴（D5 基音＋A5 純五度＋D6 清鳴＋柔亮鐘口泛音）
    tone(ac, {
      type: 'sine',
      f0: 587.33,
      f1: 586.0,
      dur: 0.52,
      vol: 0.082,
      delay: 0.015,
      attack: 0.004,
    })
    tone(ac, {
      type: 'triangle',
      f0: 880.0,
      f1: 877.5,
      dur: 0.46,
      vol: 0.052,
      delay: 0.02,
      attack: 0.004,
      pan: -0.14,
      lowpass: 3200,
    })
    tone(ac, {
      type: 'sine',
      f0: 1174.66,
      f1: 1171.0,
      dur: 0.44,
      vol: 0.044,
      delay: 0.025,
      attack: 0.003,
      pan: 0.14,
    })
    tone(ac, {
      type: 'sine',
      f0: 1760.0,
      f1: 1748.0,
      dur: 0.28,
      vol: 0.022,
      delay: 0.03,
      attack: 0.003,
      lowpass: 3400,
    })

    // 3. 舞台豁然開朗的快速綻放和弦（D 大調上行琶音收束於 ~0.55s）
    const bloom: Array<[number, number, number]> = [
      [293.66, 0.05, -0.26],
      [369.99, 0.088, -0.13],
      [440.0, 0.126, 0],
      [587.33, 0.164, 0.14],
      [659.25, 0.202, 0.26],
    ]
    bloom.forEach(([freq, delay, pan], i) => {
      const remain = Math.max(0.24, 0.55 - delay)
      tone(ac, {
        type: 'triangle',
        f0: freq,
        f1: freq * 1.002,
        dur: remain,
        vol: 0.052 - i * 0.004,
        delay,
        attack: 0.01,
        pan,
        lowpass: 2800,
      })
      tone(ac, {
        type: 'sine',
        f0: freq * 2,
        dur: remain * 0.75,
        vol: 0.016,
        delay: delay + 0.008,
        attack: 0.01,
        pan: pan * 0.65,
      })
    })
  } catch {
    // 靜默略過
  }
}

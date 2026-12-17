// 冒險者公會 3D 委託公告欄合成音效引擎（純 Web Audio API，零外部音檔依賴）。
// 依 useSettings().effectsLevel() 動態縮放音量（full = 1.0、lite = 0.55、off = 靜音），
// 複用安全 AudioContext 與防削波壓縮總線，在單元測試或無音訊環境靜默略過。

import { useSettings, type FxLevel } from '@/stores/settings'

let audioCtx: AudioContext | null = null
let masterBus: AudioNode | null = null
let cachedNoiseBuf: { ac: AudioContext; buf: AudioBuffer } | null = null
let cachedFiberBuf: { ac: AudioContext; buf: AudioBuffer } | null = null
let lastRustleTs = 0

const RUSTLE_COOLDOWN_MS = 140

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

/** 輕量防削波壓縮總線，確保連續翻紙、撕紙與蓋章和弦疊音時依然乾淨圓潤 */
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

/** 共用 1.0 秒白噪緩衝，隨機起始偏移避免每次紙張摩擦聽感雷同 */
function sharedNoise(ac: AudioContext): AudioBuffer {
  if (cachedNoiseBuf && cachedNoiseBuf.ac === ac) return cachedNoiseBuf.buf
  const dur = 1.0
  const len = Math.max(1, Math.floor(ac.sampleRate * dur))
  const buf = ac.createBuffer(1, len, ac.sampleRate)
  const data = buf.getChannelData(0)
  for (let i = 0; i < len; i++) {
    data[i] = Math.random() * 2 - 1
  }
  cachedNoiseBuf = { ac, buf }
  return buf
}

/** 顆粒纖維斷裂噪聲緩衝：用非線性尖峰調變模擬厚羊皮紙纖維逐根撕斷的脆感 */
function fiberTearNoise(ac: AudioContext): AudioBuffer {
  if (cachedFiberBuf && cachedFiberBuf.ac === ac) return cachedFiberBuf.buf
  const dur = 0.85
  const len = Math.max(1, Math.floor(ac.sampleRate * dur))
  const buf = ac.createBuffer(1, len, ac.sampleRate)
  const data = buf.getChannelData(0)
  let gate = 0.3
  for (let i = 0; i < len; i++) {
    // 每隔數十取樣點隨機產生一次纖維爆裂尖峰，再自然衰減
    if (Math.random() < 0.018) {
      gate = 0.75 + Math.random() * 0.65
    } else {
      gate = Math.max(0.14, gate * 0.965)
    }
    const raw = Math.random() * 2 - 1
    // 適度立方化保留脆粒瞬態同時壓低底噪
    const crisp = raw * (0.55 + 0.45 * raw * raw)
    data[i] = Math.max(-1, Math.min(1, crisp * gate))
  }
  cachedFiberBuf = { ac, buf }
  return buf
}

function connectPanned(ac: AudioContext, node: AudioNode, pan = 0): void {
  const dest = bus(ac)
  if (Math.abs(pan) > 0.02 && typeof ac.createStereoPanner === 'function') {
    const panner = ac.createStereoPanner()
    panner.pan.value = Math.max(-0.78, Math.min(0.78, pan))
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
  const dur = Math.max(0.012, opts.dur)
  const vol = Math.max(0.0002, (opts.vol ?? 0.1) * scale)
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
  fiber?: boolean
}

function noiseBurst(ac: AudioContext, scale: number, opts: NoiseOpts): void {
  const delay = opts.delay ?? 0
  const dur = Math.max(0.012, opts.dur)
  const vol = Math.max(0.0002, (opts.vol ?? 0.08) * scale)
  const attack = Math.min(opts.attack ?? 0.008, dur * 0.45)
  const freq0 = Math.max(40, opts.freq0)
  const freq1 = Math.max(40, opts.freq1 ?? opts.freq0)
  const t = ac.currentTime + delay

  const buf = opts.fiber ? fiberTearNoise(ac) : sharedNoise(ac)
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
  gain.gain.linearRampToValueAtTime(vol, t + Math.max(0.002, attack))
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur)

  src.connect(flt)
  flt.connect(gain)
  connectPanned(ac, gain, opts.pan ?? 0)

  const maxOffset = Math.max(0, buf.duration - dur - 0.03)
  const offset = maxOffset > 0 ? Math.random() * maxOffset : 0
  src.start(t, offset, dur + 0.025)
}

/**
 * 打開委託公告欄：
 * 沉實原木推近低鳴 + 提燈銅環叮噹輕響 + 陣風掠過紙張沙沙聲
 */
export function playBoardOpen(): void {
  const env = ctx()
  if (!env) return
  const { ac, scale } = env
  try {
    // 1. 沉實原木推近低鳴（厚重橡木底韻與緩緩拉近的空氣壓）
    tone(ac, scale, {
      type: 'sine',
      f0: 98,
      f1: 52,
      dur: 0.36,
      vol: 0.2,
      attack: 0.04,
    })
    tone(ac, scale, {
      type: 'triangle',
      f0: 158,
      f1: 106,
      dur: 0.28,
      vol: 0.11,
      delay: 0.015,
      attack: 0.035,
      lowpass: 340,
    })
    noiseBurst(ac, scale, {
      dur: 0.28,
      filterType: 'bandpass',
      freq0: 210,
      freq1: 520,
      q: 0.85,
      vol: 0.08,
      attack: 0.045,
    })

    // 2. 陣風掠過滿牆羊皮紙告示的立體沙沙聲
    const gusts: Array<[number, number, number, number, number]> = [
      // [delay, freq0, freq1, pan, vol]
      [0.075, 1380, 2180, -0.36, 0.056],
      [0.135, 1920, 1240, 0.04, 0.062],
      [0.205, 2240, 1180, 0.34, 0.048],
    ]
    for (const [delay, freq0, freq1, pan, vol] of gusts) {
      noiseBurst(ac, scale, {
        dur: 0.145,
        filterType: 'bandpass',
        freq0,
        freq1,
        q: 1.55,
        vol,
        delay,
        attack: 0.025,
        pan,
      })
    }

    // 3. 提燈銅環隨晃輕碰兩聲叮噹（古銅偏高泛音，溫潤不刺耳）
    const clinks: Array<[number, number, number]> = [
      [0.155, -0.24, 1.0],
      [0.275, 0.2, 0.68],
    ]
    for (const [delay, pan, gainMult] of clinks) {
      tone(ac, scale, {
        type: 'sine',
        f0: 1840,
        f1: 1815,
        dur: 0.26,
        vol: 0.042 * gainMult,
        delay,
        attack: 0.003,
        pan,
      })
      tone(ac, scale, {
        type: 'sine',
        f0: 2945,
        f1: 2890,
        dur: 0.19,
        vol: 0.024 * gainMult,
        delay: delay + 0.003,
        attack: 0.003,
        pan,
      })
      tone(ac, scale, {
        type: 'triangle',
        f0: 4280,
        f1: 4160,
        dur: 0.11,
        vol: 0.012 * gainMult,
        delay: delay + 0.004,
        attack: 0.002,
        pan,
        lowpass: 5200,
      })
    }
  } catch {
    // 靜默忽略不支援的音訊節點例外
  }
}

/**
 * 拂過紙面／微風吹動羊皮紙：
 * 高頻帶通濾波噪聲包絡模擬羊皮紙輕顫沙沙聲（內置 140ms 冷卻防刷屏）
 */
export function playPaperRustle(pan = 0): void {
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
  if (now - lastRustleTs < RUSTLE_COOLDOWN_MS) return
  lastRustleTs = now

  const env = ctx()
  if (!env) return
  const { ac, scale } = env
  try {
    const j = 0.91 + Math.random() * 0.18
    const p = Math.max(-0.65, Math.min(0.65, pan || (Math.random() - 0.5) * 0.28))

    // 主層：羊皮紙纖維受風微顫
    noiseBurst(ac, scale, {
      dur: 0.085,
      filterType: 'bandpass',
      freq0: 1720 * j,
      freq1: 2560 * j,
      q: 1.7,
      vol: 0.056,
      attack: 0.012,
      pan: p,
    })
    // 次層：紙角細碎回彈沙響
    noiseBurst(ac, scale, {
      dur: 0.062,
      filterType: 'bandpass',
      freq0: 2950 * j,
      freq1: 1640 * j,
      q: 2.15,
      vol: 0.034,
      delay: 0.026,
      attack: 0.008,
      pan: p * 0.75,
    })
    // 紙身輕微折彎的極柔木紙低共振
    tone(ac, scale, {
      type: 'triangle',
      f0: 310 * j,
      f1: 210 * j,
      dur: 0.036,
      vol: 0.02,
      delay: 0.006,
      attack: 0.004,
      lowpass: 920,
      pan: p,
    })
  } catch {
    // 靜默略過
  }
}

/**
 * 點擊委託告示拔釘檢視：
 * 短促清脆金屬釘從木頭裡拔出的「咔嗒」聲 + 紙面展開「刷」聲
 */
export function playPinPull(): void {
  const env = ctx()
  if (!env) return
  const { ac, scale } = env
  try {
    const j = 0.96 + Math.random() * 0.08

    // 階段 1：金屬釘離木瞬間的乾脆「咔嗒」
    noiseBurst(ac, scale, {
      dur: 0.026,
      filterType: 'bandpass',
      freq0: 2280 * j,
      freq1: 960 * j,
      q: 1.85,
      vol: 0.115,
      attack: 0.002,
    })
    // 木纖維釋放張力的上揚小「啵」
    tone(ac, scale, {
      type: 'triangle',
      f0: 325 * j,
      f1: 540 * j,
      dur: 0.028,
      vol: 0.088,
      attack: 0.002,
      lowpass: 1700,
    })
    // 小鐵釘被彈出的高脆金屬微鳴
    tone(ac, scale, {
      type: 'sine',
      f0: 2740 * j,
      f1: 2480 * j,
      dur: 0.072,
      vol: 0.056,
      delay: 0.007,
      attack: 0.002,
      pan: 0.12,
    })
    tone(ac, scale, {
      type: 'sine',
      f0: 4210 * j,
      f1: 3920 * j,
      dur: 0.048,
      vol: 0.028,
      delay: 0.008,
      attack: 0.002,
      pan: 0.14,
    })

    // 階段 2：羊皮紙飄離木板並在眼前俐落展開的「刷—」
    noiseBurst(ac, scale, {
      dur: 0.125,
      filterType: 'bandpass',
      freq0: 900 * j,
      freq1: 2480 * j,
      q: 1.15,
      vol: 0.088,
      delay: 0.046,
      attack: 0.015,
      pan: -0.14,
    })
    noiseBurst(ac, scale, {
      dur: 0.064,
      filterType: 'bandpass',
      freq0: 2150 * j,
      freq1: 1120 * j,
      q: 1.5,
      vol: 0.058,
      delay: 0.116,
      attack: 0.005,
      pan: 0.1,
    })
    tone(ac, scale, {
      type: 'triangle',
      f0: 255 * j,
      f1: 148 * j,
      dur: 0.045,
      vol: 0.052,
      delay: 0.12,
      attack: 0.003,
      lowpass: 1200,
    })
  } catch {
    // 靜默略過
  }
}

/**
 * 取消選中將告示釘回木板：
 * 沉悶木板受擊「咚」低頻瞬態 + 金屬小釘敲擊聲
 */
export function playPinHammer(): void {
  const env = ctx()
  if (!env) return
  const { ac, scale } = env
  try {
    const j = 0.96 + Math.random() * 0.08

    // 紙張貼回原木板的輕拍
    noiseBurst(ac, scale, {
      dur: 0.045,
      filterType: 'bandpass',
      freq0: 1280 * j,
      freq1: 580 * j,
      q: 1.1,
      vol: 0.056,
      attack: 0.004,
    })

    // 主敲擊：沉悶原木受擊「咚」低頻瞬態
    tone(ac, scale, {
      type: 'sine',
      f0: 146 * j,
      f1: 48 * j,
      dur: 0.175,
      vol: 0.24,
      delay: 0.032,
      attack: 0.003,
    })
    tone(ac, scale, {
      type: 'triangle',
      f0: 278 * j,
      f1: 116 * j,
      dur: 0.095,
      vol: 0.15,
      delay: 0.032,
      attack: 0.002,
      lowpass: 960,
    })
    noiseBurst(ac, scale, {
      dur: 0.072,
      filterType: 'lowpass',
      freq0: 840 * j,
      freq1: 210 * j,
      q: 0.95,
      vol: 0.125,
      delay: 0.032,
      attack: 0.002,
    })

    // 金屬圖釘敲入木頭的清脆「釘」
    tone(ac, scale, {
      type: 'sine',
      f0: 2180 * j,
      f1: 1960 * j,
      dur: 0.078,
      vol: 0.076,
      delay: 0.034,
      attack: 0.002,
      pan: 0.06,
    })
    tone(ac, scale, {
      type: 'triangle',
      f0: 3440 * j,
      f1: 3120 * j,
      dur: 0.052,
      vol: 0.044,
      delay: 0.034,
      attack: 0.002,
      lowpass: 5200,
      pan: -0.06,
    })
    noiseBurst(ac, scale, {
      dur: 0.022,
      filterType: 'highpass',
      freq0: 2850 * j,
      freq1: 1750 * j,
      q: 1.0,
      vol: 0.07,
      delay: 0.034,
      attack: 0.002,
    })

    // 第二下輕壓固定微響（更有按牢的實體手感）
    tone(ac, scale, {
      type: 'sine',
      f0: 122 * j,
      f1: 58 * j,
      dur: 0.085,
      vol: 0.09,
      delay: 0.118,
      attack: 0.003,
    })
    tone(ac, scale, {
      type: 'sine',
      f0: 2380 * j,
      f1: 2210 * j,
      dur: 0.04,
      vol: 0.032,
      delay: 0.12,
      attack: 0.002,
    })
  } catch {
    // 靜默略過
  }
}

/**
 * 撕下委託告示接取任務：
 * 真實撕紙物理聲——多段顆粒感高頻噪聲撕裂脈衝，爽快解壓！
 */
export function playPaperTear(): void {
  const env = ctx()
  if (!env) return
  const { ac, scale } = env
  try {
    // 1. 起始紙角破口「嚓！」（撕開釘孔邊緣的第一道脆響）
    noiseBurst(ac, scale, {
      dur: 0.038,
      filterType: 'highpass',
      freq0: 2450,
      freq1: 1600,
      q: 1.1,
      vol: 0.12,
      attack: 0.002,
      pan: -0.26,
      fiber: true,
    })
    tone(ac, scale, {
      type: 'triangle',
      f0: 480,
      f1: 220,
      dur: 0.032,
      vol: 0.055,
      attack: 0.002,
      lowpass: 1400,
      pan: -0.22,
    })

    // 2. 中段紙面連續撕裂基底（隨撕開弧線由左向右滑移、音色微微抬升）
    noiseBurst(ac, scale, {
      dur: 0.3,
      filterType: 'bandpass',
      freq0: 1480,
      freq1: 3150,
      q: 1.15,
      vol: 0.115,
      delay: 0.022,
      attack: 0.018,
      pan: 0.02,
      fiber: true,
    })

    // 3. 14 段密集顆粒感纖維撕裂脈衝（不等間距微加速，超逼真撕厚羊皮紙！）
    const pulses: Array<[number, number, number, number, number]> = [
      // [delay, dur, freq0, freq1, vol]
      [0.024, 0.034, 2150, 3400, 0.088],
      [0.048, 0.03, 2850, 1950, 0.095],
      [0.072, 0.036, 2450, 4100, 0.105],
      [0.094, 0.028, 3550, 2300, 0.098],
      [0.115, 0.034, 2750, 4450, 0.112],
      [0.135, 0.03, 3900, 2550, 0.118],
      [0.155, 0.035, 3100, 4850, 0.122],
      [0.176, 0.032, 4350, 2850, 0.12],
      [0.197, 0.034, 3400, 5150, 0.126],
      [0.219, 0.032, 4650, 3050, 0.118],
      [0.242, 0.035, 3600, 5200, 0.112],
      [0.266, 0.032, 4250, 2650, 0.102],
      [0.291, 0.036, 3300, 4700, 0.094],
      [0.318, 0.034, 2950, 1850, 0.082],
    ]
    pulses.forEach(([delay, dur, f0, f1, vol], idx) => {
      const jitter = 0.93 + Math.random() * 0.14
      const pan = -0.28 + (idx / (pulses.length - 1)) * 0.58
      noiseBurst(ac, scale, {
        dur,
        filterType: 'bandpass',
        freq0: f0 * jitter,
        freq1: f1 * jitter,
        q: 2.3 + (idx % 3) * 0.45,
        vol,
        delay,
        attack: 0.003,
        pan,
        fiber: true,
      })
    })

    // 4. 尾段徹底扯離的清脆回彈「啪刷！」
    noiseBurst(ac, scale, {
      dur: 0.068,
      filterType: 'bandpass',
      freq0: 3350,
      freq1: 1280,
      q: 1.45,
      vol: 0.105,
      delay: 0.338,
      attack: 0.003,
      pan: 0.28,
    })
    tone(ac, scale, {
      type: 'triangle',
      f0: 320,
      f1: 145,
      dur: 0.055,
      vol: 0.068,
      delay: 0.34,
      attack: 0.003,
      lowpass: 1350,
      pan: 0.22,
    })
  } catch {
    // 靜默略過
  }
}

/**
 * 蓋章交付委託領賞：
 * 厚重火漆蓋章「噗咚」聲 + 清亮榮譽銅鈴／金幣叮噹和弦！
 */
export function playQuestTurnIn(): void {
  const env = ctx()
  if (!env) return
  const { ac, scale } = env
  try {
    // 階段 1：厚重黃銅火漆印章壓落「噗咚！」
    tone(ac, scale, {
      type: 'sine',
      f0: 134,
      f1: 40,
      dur: 0.22,
      vol: 0.26,
      attack: 0.003,
    })
    tone(ac, scale, {
      type: 'triangle',
      f0: 235,
      f1: 86,
      dur: 0.115,
      vol: 0.165,
      attack: 0.003,
      lowpass: 780,
    })
    // 火漆受壓悶實聲
    noiseBurst(ac, scale, {
      dur: 0.095,
      filterType: 'lowpass',
      freq0: 960,
      freq1: 240,
      q: 0.9,
      vol: 0.15,
      attack: 0.004,
    })
    // 印章抬起時極短的蠟面輕離微響
    noiseBurst(ac, scale, {
      dur: 0.05,
      filterType: 'bandpass',
      freq0: 1350,
      freq1: 2150,
      q: 1.6,
      vol: 0.04,
      delay: 0.13,
      attack: 0.008,
    })

    // 階段 2：清亮榮譽銅鈴和弦（D 大調璀璨琶音：D5 - F#5 - A5 - D6 - E6）
    const bellNotes: Array<[number, number, number, number]> = [
      // [freq, delay, pan, vol]
      [587.33, 0.14, -0.28, 0.086],
      [739.99, 0.20, -0.14, 0.082],
      [880.0, 0.26, 0.02, 0.088],
      [1174.66, 0.33, 0.18, 0.08],
      [1318.51, 0.41, 0.3, 0.068],
    ]
    for (const [freq, delay, pan, vol] of bellNotes) {
      tone(ac, scale, {
        type: 'sine',
        f0: freq,
        f1: freq * 0.997,
        dur: 0.56,
        vol,
        delay,
        attack: 0.004,
        pan,
      })
      // 銅鈴溫暖高次泛音
      tone(ac, scale, {
        type: 'triangle',
        f0: freq * 2.0,
        f1: freq * 1.992,
        dur: 0.32,
        vol: vol * 0.34,
        delay: delay + 0.004,
        attack: 0.003,
        pan: -pan * 0.45,
        lowpass: 4600,
      })
    }

    // 階段 3：白鸛金幣叮噹清脆連響（4 枚硬幣錯落碰撞）
    const coins: Array<[number, number, number, number]> = [
      // [delay, baseFreq, pan, vol]
      [0.215, 2960, -0.32, 0.046],
      [0.278, 3340, 0.26, 0.052],
      [0.345, 2780, -0.16, 0.044],
      [0.43, 3620, 0.22, 0.048],
    ]
    for (const [delay, base, pan, vol] of coins) {
      tone(ac, scale, {
        type: 'sine',
        f0: base,
        f1: base * 0.99,
        dur: 0.22,
        vol,
        delay,
        attack: 0.002,
        pan,
      })
      tone(ac, scale, {
        type: 'sine',
        f0: base * 1.49,
        f1: base * 1.47,
        dur: 0.16,
        vol: vol * 0.48,
        delay: delay + 0.002,
        attack: 0.002,
        pan,
      })
    }
  } catch {
    // 靜默略過
  }
}

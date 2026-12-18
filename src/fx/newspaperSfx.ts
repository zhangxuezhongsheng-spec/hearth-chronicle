// 《白鸛月報》高仿真物理紙張與報館聲學引擎（純 Web Audio API，零外部音檔依賴）
// 透過多層粉紅／白噪聲濾波、纖維微爆裂瞬態與銅鈴／木桌諧振包絡物理合成：
// - playPaperUnfold()：大開面新聞紙抖開攤平桌面 + 遠處清脆黃銅報童搖鈴
// - playPageTurn(intensity?)：擬真翻頁沙沙聲（0.22~0.38s，拉扯摩擦 + 落桌輕拍）
// - playPaperRustleLight(pan?)：懸停掀動紙角時的極輕微紙張沙沙回饋（內建節流）
// - playStampThud()：木柄朱砂印章重重蓋在新聞紙上的渾厚「咚」聲
// - playClippingSnip()：復古鍛鐵剪刀「咔嚓」剪報金屬刃合聲
// - playWaxSealBreak()：拆開新刊火漆蠟封時的清脆碎裂聲

import { useSettings, type FxLevel } from '@/stores/settings'

let audioCtx: AudioContext | null = null
let masterBus: AudioNode | null = null
let cachedWhiteBuf: { ac: AudioContext; buf: AudioBuffer } | null = null
let cachedPinkBuf: { ac: AudioContext; buf: AudioBuffer } | null = null
let cachedCrackleBuf: { ac: AudioContext; buf: AudioBuffer } | null = null
let lastLightRustleTs = 0

const LIGHT_RUSTLE_COOLDOWN_MS = 165

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

function volumeScale(): number {
  let lv: FxLevel = 'full'
  try {
    lv = useSettings().effectsLevel()
  } catch {
    // 非 Pinia 掛載環境（例如獨立預覽或測試）保留預設音量，若無 AudioContext 仍靜默略過
    lv = 'full'
  }
  if (lv === 'off') return 0
  return lv === 'lite' ? 0.55 : 1.0
}

function getAudioEnv(): { ac: AudioContext; scale: number } | null {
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
    void audioCtx.resume().catch(() => undefined)
  }
  return { ac: audioCtx, scale }
}

/** 輕量防削波壓縮總線，讓連翻、蓋章、搖鈴疊音自然圓潤不爆音 */
function getBus(ac: AudioContext): AudioNode {
  if (masterBus && audioCtx === ac) return masterBus
  if (typeof ac.createDynamicsCompressor === 'function') {
    try {
      const comp = ac.createDynamicsCompressor()
      comp.threshold.value = -11
      comp.knee.value = 14
      comp.ratio.value = 5.5
      comp.attack.value = 0.003
      comp.release.value = 0.14
      comp.connect(ac.destination)
      masterBus = comp
      return comp
    } catch {
      // 降級直連輸出
    }
  }
  masterBus = ac.destination
  return ac.destination
}

function connectPanned(ac: AudioContext, node: AudioNode, pan = 0): void {
  const dest = getBus(ac)
  if (Math.abs(pan) > 0.015 && typeof ac.createStereoPanner === 'function') {
    try {
      const panner = ac.createStereoPanner()
      panner.pan.value = clamp(pan, -0.82, 0.82)
      node.connect(panner)
      panner.connect(dest)
      return
    } catch {
      // 忽略聲像節點例外
    }
  }
  node.connect(dest)
}

/** 1.2 秒寬頻白噪聲（紙張高頻空氣摩擦） */
function whiteNoiseBuffer(ac: AudioContext): AudioBuffer {
  if (cachedWhiteBuf && cachedWhiteBuf.ac === ac) return cachedWhiteBuf.buf
  const len = Math.max(1, Math.floor(ac.sampleRate * 1.2))
  const buf = ac.createBuffer(1, len, ac.sampleRate)
  const ch = buf.getChannelData(0)
  for (let i = 0; i < len; i++) {
    ch[i] = Math.random() * 2 - 1
  }
  cachedWhiteBuf = { ac, buf }
  return buf
}

/** 1.2 秒粉紅紙漿噪聲（Paul Kellet 逼近，比羊皮紙更溫潤鬆軟的新聞紙纖維聲底） */
function pinkPaperBuffer(ac: AudioContext): AudioBuffer {
  if (cachedPinkBuf && cachedPinkBuf.ac === ac) return cachedPinkBuf.buf
  const len = Math.max(1, Math.floor(ac.sampleRate * 1.2))
  const buf = ac.createBuffer(1, len, ac.sampleRate)
  const ch = buf.getChannelData(0)
  let b0 = 0
  let b1 = 0
  let b2 = 0
  let b3 = 0
  let b4 = 0
  let b5 = 0
  let b6 = 0
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1
    b0 = 0.99886 * b0 + w * 0.0555179
    b1 = 0.99332 * b1 + w * 0.0750759
    b2 = 0.96900 * b2 + w * 0.1538520
    b3 = 0.86650 * b3 + w * 0.3104856
    b4 = 0.55000 * b4 + w * 0.5329522
    b5 = -0.7616 * b5 - w * 0.0168980
    const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.14
    b6 = w * 0.115926
    ch[i] = clamp(pink, -1, 1)
  }
  cachedPinkBuf = { ac, buf }
  return buf
}

/** 0.9 秒微顆粒脆裂噪聲（用於火漆蠟碎裂與剪刀刃咬合紙纖維） */
function crackleNoiseBuffer(ac: AudioContext): AudioBuffer {
  if (cachedCrackleBuf && cachedCrackleBuf.ac === ac) return cachedCrackleBuf.buf
  const len = Math.max(1, Math.floor(ac.sampleRate * 0.9))
  const buf = ac.createBuffer(1, len, ac.sampleRate)
  const ch = buf.getChannelData(0)
  let env = 0.18
  for (let i = 0; i < len; i++) {
    if (Math.random() < 0.014) {
      env = 0.8 + Math.random() * 0.65
    } else {
      env = Math.max(0.08, env * 0.955)
    }
    const w = Math.random() * 2 - 1
    const snap = w * (0.4 + 0.6 * w * w)
    ch[i] = clamp(snap * env, -1, 1)
  }
  cachedCrackleBuf = { ac, buf }
  return buf
}

interface NoiseLayerOpts {
  kind?: 'white' | 'pink' | 'crackle'
  dur: number
  filterType: BiquadFilterType
  freq0: number
  freq1?: number
  q?: number
  vol: number
  delay?: number
  attack?: number
  pan0?: number
  pan1?: number
}

function scheduleNoise(ac: AudioContext, scale: number, opts: NoiseLayerOpts): void {
  const delay = Math.max(0, opts.delay ?? 0)
  const dur = Math.max(0.012, opts.dur)
  const vol = Math.max(0.0002, opts.vol * scale)
  const attack = Math.min(opts.attack ?? 0.01, dur * 0.48)
  const f0 = Math.max(40, opts.freq0)
  const f1 = Math.max(40, opts.freq1 ?? opts.freq0)
  const t = ac.currentTime + delay

  const buf =
    opts.kind === 'pink'
      ? pinkPaperBuffer(ac)
      : opts.kind === 'crackle'
        ? crackleNoiseBuffer(ac)
        : whiteNoiseBuffer(ac)

  const src = ac.createBufferSource()
  src.buffer = buf

  const flt = ac.createBiquadFilter()
  flt.type = opts.filterType
  flt.Q.setValueAtTime(opts.q ?? 1.2, t)
  flt.frequency.setValueAtTime(f0, t)
  if (f1 !== f0) {
    flt.frequency.exponentialRampToValueAtTime(f1, t + dur)
  }

  const gain = ac.createGain()
  gain.gain.setValueAtTime(0.0001, t)
  gain.gain.linearRampToValueAtTime(vol, t + Math.max(0.002, attack))
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur)

  src.connect(flt)
  flt.connect(gain)

  const p0 = clamp(opts.pan0 ?? 0, -0.82, 0.82)
  const p1 = clamp(opts.pan1 ?? p0, -0.82, 0.82)
  if ((Math.abs(p0) > 0.015 || Math.abs(p1 - p0) > 0.015) && typeof ac.createStereoPanner === 'function') {
    try {
      const panner = ac.createStereoPanner()
      panner.pan.setValueAtTime(p0, t)
      if (Math.abs(p1 - p0) > 0.015) {
        panner.pan.linearRampToValueAtTime(p1, t + dur)
      }
      gain.connect(panner)
      panner.connect(getBus(ac))
    } catch {
      gain.connect(getBus(ac))
    }
  } else {
    gain.connect(getBus(ac))
  }

  const maxOffset = Math.max(0, buf.duration - dur - 0.04)
  const offset = maxOffset > 0 ? Math.random() * maxOffset : 0
  src.start(t, offset, dur + 0.03)
  src.onended = () => {
    try {
      src.disconnect()
      flt.disconnect()
      gain.disconnect()
    } catch {
      // 靜默回收
    }
  }
}

interface ToneLayerOpts {
  type: OscillatorType
  f0: number
  f1?: number
  dur: number
  vol: number
  delay?: number
  attack?: number
  pan?: number
  lowpass?: number
  highpass?: number
}

function scheduleTone(ac: AudioContext, scale: number, opts: ToneLayerOpts): void {
  const delay = Math.max(0, opts.delay ?? 0)
  const dur = Math.max(0.012, opts.dur)
  const vol = Math.max(0.0002, opts.vol * scale)
  const attack = Math.min(opts.attack ?? 0.004, dur * 0.45)
  const f0 = Math.max(24, opts.f0)
  const f1 = Math.max(24, opts.f1 ?? opts.f0)
  const t = ac.currentTime + delay

  const osc = ac.createOscillator()
  osc.type = opts.type
  osc.frequency.setValueAtTime(f0, t)
  if (f1 !== f0) {
    osc.frequency.exponentialRampToValueAtTime(f1, t + dur)
  }

  let tail: AudioNode = osc
  const nodesToCleanup: AudioNode[] = [osc]

  if (opts.highpass && opts.highpass > 30) {
    const hp = ac.createBiquadFilter()
    hp.type = 'highpass'
    hp.frequency.setValueAtTime(opts.highpass, t)
    tail.connect(hp)
    tail = hp
    nodesToCleanup.push(hp)
  }
  if (opts.lowpass && opts.lowpass > 30) {
    const lp = ac.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.setValueAtTime(opts.lowpass, t)
    tail.connect(lp)
    tail = lp
    nodesToCleanup.push(lp)
  }

  const gain = ac.createGain()
  gain.gain.setValueAtTime(0.0001, t)
  gain.gain.linearRampToValueAtTime(vol, t + Math.max(0.002, attack))
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  tail.connect(gain)
  nodesToCleanup.push(gain)

  connectPanned(ac, gain, opts.pan ?? 0)
  osc.start(t)
  osc.stop(t + dur + 0.03)
  osc.onended = () => {
    for (const n of nodesToCleanup) {
      try {
        n.disconnect()
      } catch {
        // 靜默回收
      }
    }
  }
}

/**
 * 大開面新聞紙猛地抖開攤平桌面 + 悠遠清脆的黃銅報童搖鈴叮噹
 */
export function playPaperUnfold(): void {
  const env = getAudioEnv()
  if (!env) return
  const { ac, scale } = env
  try {
    // 1. 抖開新聞紙的低中頻鼓風瞬態（「啪嘩！」）
    scheduleTone(ac, scale, {
      type: 'triangle',
      f0: 132,
      f1: 58,
      dur: 0.14,
      vol: 0.16,
      attack: 0.006,
      lowpass: 420,
      pan: -0.1,
    })
    scheduleNoise(ac, scale, {
      kind: 'pink',
      dur: 0.24,
      filterType: 'bandpass',
      freq0: 420,
      freq1: 1680,
      q: 0.85,
      vol: 0.22,
      attack: 0.014,
      pan0: -0.35,
      pan1: 0.35,
    })
    // 2. 高頻脆爽摺痕拉直摩擦聲
    scheduleNoise(ac, scale, {
      kind: 'white',
      dur: 0.18,
      filterType: 'bandpass',
      freq0: 1950,
      freq1: 3150,
      q: 1.45,
      vol: 0.095,
      delay: 0.03,
      attack: 0.012,
      pan0: -0.25,
      pan1: 0.3,
    })
    // 3. 左右兩半頁先後落平在胡桃木桌上的輕拍與氣墊回響
    scheduleNoise(ac, scale, {
      kind: 'pink',
      dur: 0.16,
      filterType: 'lowpass',
      freq0: 820,
      freq1: 260,
      q: 0.7,
      vol: 0.145,
      delay: 0.15,
      attack: 0.006,
      pan0: -0.22,
      pan1: 0.18,
    })
    scheduleTone(ac, scale, {
      type: 'sine',
      f0: 96,
      f1: 48,
      dur: 0.11,
      vol: 0.11,
      delay: 0.16,
      attack: 0.004,
      pan: 0.08,
    })
    scheduleNoise(ac, scale, {
      kind: 'pink',
      dur: 0.13,
      filterType: 'bandpass',
      freq0: 1550,
      freq1: 780,
      q: 1.3,
      vol: 0.075,
      delay: 0.21,
      attack: 0.008,
      pan0: 0.24,
      pan1: -0.1,
    })

    // 4. 清脆悠遠的黃銅報童搖鈴叮噹（雙擊非諧波銅鐘泛音，溫潤空靈）
    const strikes: Array<{ delay: number; base: number; amp: number; pan: number }> = [
      { delay: 0.27, base: 1975.5, amp: 1.0, pan: 0.24 },
      { delay: 0.42, base: 2217.5, amp: 0.72, pan: 0.28 },
    ]
    const partials: Array<[number, number, number]> = [
      // [頻率倍率, 能量比例, 衰減時長]
      [1.0, 0.044, 0.56],
      [1.004, 0.022, 0.52], // 細微拍頻營造手工鑄造黃銅搖晃感
      [2.01, 0.024, 0.36],
      [2.756, 0.014, 0.24],
      [3.96, 0.007, 0.14],
    ]
    for (const s of strikes) {
      for (const [ratio, gain, dur] of partials) {
        scheduleTone(ac, scale, {
          type: 'sine',
          f0: s.base * ratio,
          f1: s.base * ratio * 0.996,
          dur,
          vol: gain * s.amp,
          delay: s.delay,
          attack: 0.002,
          pan: s.pan,
        })
      }
    }
  } catch {
    // 靜默容錯
  }
}

/**
 * 擬真翻頁沙沙聲
 * @param intensity 翻頁力度（0.2 輕柔緩翻 ~ 1.2 俐落快甩），自動調節頻譜掃頻與時長 0.22~0.38s
 */
export function playPageTurn(intensity = 0.7): void {
  const env = getAudioEnv()
  if (!env) return
  const { ac, scale } = env
  try {
    const k = clamp(intensity, 0.18, 1.35)
    const norm = clamp((k - 0.18) / (1.35 - 0.18), 0, 1)
    // 總時長嚴格落在 0.22 ~ 0.38s：慢翻柔和綿長，快甩俐落脆響
    const totalDur = 0.38 - norm * 0.16
    const liftDur = totalDur * 0.56
    const settleDelay = totalDur * 0.46
    const settleDur = totalDur * 0.54
    const jitter = 0.94 + Math.random() * 0.12
    const volScale = 0.72 + norm * 0.45

    // 前半段：新聞紙掀起拉扯與空氣滑動摩擦（聲像由右向左滑過）
    scheduleNoise(ac, scale, {
      kind: 'pink',
      dur: liftDur,
      filterType: 'bandpass',
      freq0: (660 + norm * 280) * jitter,
      freq1: (2150 + norm * 750) * jitter,
      q: 1.15,
      vol: 0.145 * volScale,
      attack: Math.max(0.012, liftDur * 0.2),
      pan0: 0.34,
      pan1: -0.06,
    })
    scheduleNoise(ac, scale, {
      kind: 'white',
      dur: liftDur * 0.85,
      filterType: 'bandpass',
      freq0: (1520 + norm * 420) * jitter,
      freq1: (3050 + norm * 650) * jitter,
      q: 1.85,
      vol: 0.068 * volScale,
      delay: 0.015,
      attack: 0.014,
      pan0: 0.28,
      pan1: -0.14,
    })

    // 後半段：紙頁越過中脊落向桌面並輕拍定型
    scheduleNoise(ac, scale, {
      kind: 'pink',
      dur: settleDur,
      filterType: 'bandpass',
      freq0: (1920 + norm * 320) * jitter,
      freq1: (680 + norm * 140) * jitter,
      q: 1.25,
      vol: 0.115 * volScale,
      delay: settleDelay,
      attack: 0.01,
      pan0: -0.04,
      pan1: -0.32,
    })
    // 落桌軟氣墊輕拍「噗」
    scheduleNoise(ac, scale, {
      kind: 'pink',
      dur: 0.075,
      filterType: 'lowpass',
      freq0: (560 + norm * 220) * jitter,
      freq1: 190,
      q: 0.75,
      vol: 0.095 * volScale,
      delay: totalDur * 0.74,
      attack: 0.004,
      pan0: -0.22,
      pan1: -0.22,
    })
    scheduleTone(ac, scale, {
      type: 'sine',
      f0: (138 + norm * 36) * jitter,
      f1: 54,
      dur: 0.068,
      vol: 0.072 * volScale,
      delay: totalDur * 0.76,
      attack: 0.003,
      pan: -0.18,
    })
  } catch {
    // 靜默容錯
  }
}

/**
 * 懸停掀動紙角時的極輕微紙張沙沙回饋（內建 165ms 節流避免高頻連播）
 */
export function playPaperRustleLight(pan = 0): void {
  const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now()
  if (nowMs - lastLightRustleTs < LIGHT_RUSTLE_COOLDOWN_MS) return
  lastLightRustleTs = nowMs

  const env = getAudioEnv()
  if (!env) return
  const { ac, scale } = env
  try {
    const j = 0.92 + Math.random() * 0.16
    const p = clamp(pan || (Math.random() - 0.5) * 0.3, -0.65, 0.65)

    scheduleNoise(ac, scale, {
      kind: 'pink',
      dur: 0.078,
      filterType: 'bandpass',
      freq0: 1480 * j,
      freq1: 2320 * j,
      q: 1.75,
      vol: 0.046,
      attack: 0.012,
      pan0: p,
      pan1: p * 0.85,
    })
    scheduleNoise(ac, scale, {
      kind: 'white',
      dur: 0.052,
      filterType: 'bandpass',
      freq0: 2560 * j,
      freq1: 1620 * j,
      q: 2.2,
      vol: 0.024,
      delay: 0.022,
      attack: 0.008,
      pan0: p * 0.9,
      pan1: p * 0.7,
    })
  } catch {
    // 靜默容錯
  }
}

/**
 * 木柄朱砂印章重重蓋在新聞紙上的渾厚「咚」聲
 */
export function playStampThud(): void {
  const env = getAudioEnv()
  if (!env) return
  const { ac, scale } = env
  try {
    const j = 0.96 + Math.random() * 0.08

    // 胡桃木桌面實心低頻悶響「咚！」
    scheduleTone(ac, scale, {
      type: 'sine',
      f0: 136 * j,
      f1: 42 * j,
      dur: 0.21,
      vol: 0.28,
      attack: 0.002,
    })
    scheduleTone(ac, scale, {
      type: 'triangle',
      f0: 245 * j,
      f1: 82 * j,
      dur: 0.11,
      vol: 0.17,
      attack: 0.002,
      lowpass: 720,
    })
    // 木柄受衝擊乾脆敲擊瞬態
    scheduleNoise(ac, scale, {
      kind: 'pink',
      dur: 0.068,
      filterType: 'lowpass',
      freq0: 840 * j,
      freq1: 195 * j,
      q: 0.9,
      vol: 0.18,
      attack: 0.002,
    })
    // 朱砂印泥壓貼新聞紙面的濕潤微黏聲
    scheduleNoise(ac, scale, {
      kind: 'white',
      dur: 0.048,
      filterType: 'bandpass',
      freq0: 1220 * j,
      freq1: 520 * j,
      q: 1.9,
      vol: 0.065,
      delay: 0.008,
      attack: 0.004,
    })
    // 印章抬起瞬間極輕微的紙面脫離音
    scheduleNoise(ac, scale, {
      kind: 'pink',
      dur: 0.042,
      filterType: 'bandpass',
      freq0: 1380 * j,
      freq1: 2150 * j,
      q: 1.65,
      vol: 0.036,
      delay: 0.115,
      attack: 0.006,
    })
  } catch {
    // 靜默容錯
  }
}

/**
 * 復古剪刀「咔嚓」一聲剪下剪報的金屬刃合聲
 */
export function playClippingSnip(): void {
  const env = getAudioEnv()
  if (!env) return
  const { ac, scale } = env
  try {
    const j = 0.96 + Math.random() * 0.08

    // 1. 雙刃滑動剪切紙漿纖維的銳利「唰—」
    scheduleNoise(ac, scale, {
      kind: 'crackle',
      dur: 0.062,
      filterType: 'bandpass',
      freq0: 2650 * j,
      freq1: 4950 * j,
      q: 2.2,
      vol: 0.13,
      attack: 0.003,
      pan0: -0.12,
      pan1: 0.14,
    })
    // 2. 鋼刃彼此摩擦的高頻金屬嘶鳴
    scheduleNoise(ac, scale, {
      kind: 'white',
      dur: 0.056,
      filterType: 'highpass',
      freq0: 4200 * j,
      freq1: 5800 * j,
      q: 1.6,
      vol: 0.075,
      attack: 0.004,
      pan0: -0.08,
      pan1: 0.12,
    })
    // 3. 剪刀合攏瞬間的乾脆「嚓！」金屬撞擊泛音
    const steelPartials: Array<[number, number, number]> = [
      [1540 * j, 0.062, 0.068],
      [3520 * j, 0.052, 0.072],
      [5180 * j, 0.036, 0.055],
      [6940 * j, 0.022, 0.036],
    ]
    for (const [freq, vol, dur] of steelPartials) {
      scheduleTone(ac, scale, {
        type: 'sine',
        f0: freq,
        f1: freq * 0.96,
        dur,
        vol,
        delay: 0.044,
        attack: 0.0015,
        pan: 0.08,
      })
    }
    scheduleNoise(ac, scale, {
      kind: 'white',
      dur: 0.024,
      filterType: 'bandpass',
      freq0: 4600 * j,
      freq1: 2100 * j,
      q: 1.5,
      vol: 0.11,
      delay: 0.043,
      attack: 0.0015,
      pan0: 0.08,
      pan1: 0.08,
    })
  } catch {
    // 靜默容錯
  }
}

/**
 * 拆開新刊蠟封時的清脆碎裂聲
 */
export function playWaxSealBreak(): void {
  const env = getAudioEnv()
  if (!env) return
  const { ac, scale } = env
  try {
    // 1. 乾燥火漆蠟封受折斷裂的 5 道微碎裂脈衝
    const cracks: Array<[number, number, number, number, number]> = [
      // [delay, dur, f0, f1, vol]
      [0.0, 0.026, 3600, 1850, 0.14],
      [0.022, 0.022, 4850, 2400, 0.12],
      [0.048, 0.032, 3150, 1450, 0.155],
      [0.084, 0.024, 5200, 2750, 0.105],
      [0.115, 0.028, 2850, 1280, 0.088],
    ]
    cracks.forEach(([delay, dur, f0, f1, vol], idx) => {
      const j = 0.92 + Math.random() * 0.16
      const pan = -0.18 + idx * 0.09
      scheduleNoise(ac, scale, {
        kind: 'crackle',
        dur,
        filterType: 'bandpass',
        freq0: f0 * j,
        freq1: f1 * j,
        q: 2.5,
        vol,
        delay,
        attack: 0.0015,
        pan0: pan,
        pan1: pan,
      })
    })

    // 2. 脆蠟碎塊輕落紙面的乾脆短音
    scheduleTone(ac, scale, {
      type: 'triangle',
      f0: 1240,
      f1: 680,
      dur: 0.042,
      vol: 0.068,
      delay: 0.018,
      attack: 0.002,
      pan: -0.08,
    })
    scheduleTone(ac, scale, {
      type: 'sine',
      f0: 2180,
      f1: 1460,
      dur: 0.036,
      vol: 0.045,
      delay: 0.052,
      attack: 0.002,
      pan: 0.12,
    })

    // 3. 蠟封鬆開後報紙封帶輕彈展開
    scheduleNoise(ac, scale, {
      kind: 'pink',
      dur: 0.125,
      filterType: 'bandpass',
      freq0: 1180,
      freq1: 2420,
      q: 1.35,
      vol: 0.082,
      delay: 0.11,
      attack: 0.012,
      pan0: -0.15,
      pan1: 0.22,
    })
  } catch {
    // 靜默容錯
  }
}

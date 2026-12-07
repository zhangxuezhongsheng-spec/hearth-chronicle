/**
 * 中世紀酒館原聲與環境氛圍音引擎（純瀏覽器 Web Audio API 即時合成，零外網依賴）
 * - BGM：D Dorian 調式中世紀吟遊詩人魯特琴撥弦 + 暖木笛主旋律 + 輕手鼓律動（A/B 雙樂段交替）
 * - Ambience：壁爐柴火噼啪聲 + 滿屋酒客嘈雜人聲共振層 + 隨機醉漢起哄叫罵聲韻 + 碰杯喝酒與倒酒聲
 */

const STORAGE_MUTE_KEY = 'elondia_tavern_audio_muted'

export interface TavernAudioState {
  muted: boolean
  started: boolean
  musicEnabled: boolean
  ambienceEnabled: boolean
}

type Listener = (state: TavernAudioState) => void

// D Dorian 音階頻率表（Hz）
const N: Record<string, number> = {
  D3: 146.83, E3: 164.81, F3: 174.61, G3: 196.0, A3: 220.0, B3: 246.94, C4: 261.63,
  D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.0, A4: 440.0, B4: 493.88, C5: 523.25,
  D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880.0,
}

// 16 小節（6/8 拍，每小節 6 步）中世紀酒館雙樂段和弦與木笛旋律
interface BarData {
  chord: [number, number, number]
  bass: number
  melody: (number | null)[] // length 6
}

const BARS: BarData[] = [
  // A 段：歡快輕盈的酒館舞曲（Dm -> C -> Dm -> A7）
  { bass: N.D3, chord: [N.D4, N.F4, N.A4], melody: [N.A4, null, N.F4, N.G4, N.A4, N.C5] },
  { bass: N.C4 / 2, chord: [N.C4, N.E4, N.G4], melody: [N.G4, null, N.E4, N.F4, N.G4, N.A4] },
  { bass: N.D3, chord: [N.D4, N.F4, N.A4], melody: [N.F4, N.E4, N.D4, N.E4, N.F4, N.G4] },
  { bass: N.A3 / 2, chord: [N.A3, N.E4, N.A4], melody: [N.E4, null, null, N.E4, N.F4, N.G4] },

  { bass: N.D3, chord: [N.D4, N.F4, N.A4], melody: [N.A4, null, N.C5, N.D5, N.C5, N.A4] },
  { bass: N.G3, chord: [N.G3, N.B3, N.D4], melody: [N.B4, null, N.A4, N.G4, N.A4, N.B4] },
  { bass: N.C4 / 2, chord: [N.C4, N.E4, N.G4], melody: [N.C5, N.B4, N.A4, N.G4, N.E4, N.C4] },
  { bass: N.D3, chord: [N.D4, N.F4, N.A4], melody: [N.D4, null, null, null, N.F4, N.G4] },

  // B 段：吟遊詩人舉杯高歌段（F -> C -> Gm -> A -> Dm）
  { bass: N.F3, chord: [N.F4, N.A4, N.C5], melody: [N.C5, null, N.A4, N.C5, N.D5, N.E5] },
  { bass: N.C4 / 2, chord: [N.C4, N.E4, N.G4], melody: [N.C5, null, N.G4, N.A4, N.G4, N.E4] },
  { bass: N.G3, chord: [N.G3, N.B3, N.D4], melody: [N.D5, N.C5, N.B4, N.A4, N.G4, N.F4] },
  { bass: N.A3 / 2, chord: [N.A3, N.E4, N.A4], melody: [N.A4, null, null, N.G4, N.F4, N.E4] },

  { bass: N.D3, chord: [N.D4, N.F4, N.A4], melody: [N.F4, null, N.A4, N.D5, N.C5, N.A4] },
  { bass: N.C4 / 2, chord: [N.C4, N.E4, N.G4], melody: [N.G4, null, N.E4, N.G4, N.A4, N.G4] },
  { bass: N.A3 / 2, chord: [N.A3, N.E4, N.G4], melody: [N.F4, N.E4, N.D4, N.E4, N.F4, N.E4] },
  { bass: N.D3, chord: [N.D4, N.F4, N.A4], melody: [N.D4, null, null, null, null, null] },
]

class TavernAudioEngine {
  private ctx: AudioContext | null = null
  private masterGain: GainNode | null = null
  private musicGain: GainNode | null = null
  private ambienceGain: GainNode | null = null
  private noiseBuf: AudioBuffer | null = null

  private crowdNodes: { src: AudioBufferSourceNode; gain: GainNode; lfo: OscillatorNode }[] = []
  private fireNode: AudioBufferSourceNode | null = null

  private seqTimer: number | null = null
  private ambTimer: number | null = null
  private stepIdx = 0
  private barIdx = 0
  private nextNoteTime = 0

  private state: TavernAudioState = {
    muted: this.loadInitialMuted(),
    started: false,
    musicEnabled: true,
    ambienceEnabled: true,
  }

  private listeners = new Set<Listener>()

  private loadInitialMuted(): boolean {
    try {
      return localStorage.getItem(STORAGE_MUTE_KEY) === '1'
    } catch {
      return false
    }
  }

  private saveMuted() {
    try {
      localStorage.setItem(STORAGE_MUTE_KEY, this.state.muted ? '1' : '0')
    } catch {
      // ignore
    }
  }

  private notify() {
    const snap = { ...this.state }
    for (const fn of this.listeners) fn(snap)
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn)
    fn({ ...this.state })
    return () => this.listeners.delete(fn)
  }

  getState(): TavernAudioState {
    return { ...this.state }
  }

  /** 在使用者首次互動（點擊／拖曳）或主動開啟音效時喚醒 AudioContext */
  ensureStarted() {
    if (typeof window === 'undefined') return
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return

    if (!this.ctx) {
      this.ctx = new AC()
      this.masterGain = this.ctx.createGain()
      this.masterGain.gain.value = this.state.muted ? 0 : 0.72

      // 柔和的酒館木屋空間高頻收斂
      const roomTone = this.ctx.createBiquadFilter()
      roomTone.type = 'lowpass'
      roomTone.frequency.value = 5400
      roomTone.Q.value = 0.5

      this.musicGain = this.ctx.createGain()
      this.musicGain.gain.value = this.state.musicEnabled ? 0.42 : 0

      this.ambienceGain = this.ctx.createGain()
      this.ambienceGain.gain.value = this.state.ambienceEnabled ? 0.55 : 0

      this.musicGain.connect(roomTone)
      this.ambienceGain.connect(roomTone)
      roomTone.connect(this.masterGain)
      this.masterGain.connect(this.ctx.destination)

      this.noiseBuf = this.createPinkNoiseBuffer(this.ctx, 4)
      this.startAmbienceBeds()
      this.startSequencer()
      this.startAmbienceEvents()
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume()
    }
    if (!this.state.started) {
      this.state.started = true
      this.notify()
    }
  }

  toggleMute() {
    this.state.muted = !this.state.muted
    this.saveMuted()
    if (!this.state.muted) {
      this.ensureStarted()
    }
    this.applyGains()
    this.notify()
  }

  setMuted(muted: boolean) {
    this.state.muted = muted
    this.saveMuted()
    if (!muted) this.ensureStarted()
    this.applyGains()
    this.notify()
  }

  toggleMusic() {
    this.state.musicEnabled = !this.state.musicEnabled
    if (this.state.musicEnabled && !this.state.muted) this.ensureStarted()
    this.applyGains()
    this.notify()
  }

  toggleAmbience() {
    this.state.ambienceEnabled = !this.state.ambienceEnabled
    if (this.state.ambienceEnabled && !this.state.muted) this.ensureStarted()
    this.applyGains()
    this.notify()
  }

  private applyGains() {
    if (!this.ctx || !this.masterGain || !this.musicGain || !this.ambienceGain) return
    const now = this.ctx.currentTime
    this.masterGain.gain.setTargetAtTime(this.state.muted ? 0 : 0.72, now, 0.08)
    this.musicGain.gain.setTargetAtTime(this.state.musicEnabled ? 0.42 : 0, now, 0.08)
    this.ambienceGain.gain.setTargetAtTime(this.state.ambienceEnabled ? 0.55 : 0, now, 0.08)
  }

  private createPinkNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * seconds)
    const buf = ctx.createBuffer(1, len, ctx.sampleRate)
    const out = buf.getChannelData(0)
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1
      b0 = 0.99886 * b0 + w * 0.0555179
      b1 = 0.99332 * b1 + w * 0.0750759
      b2 = 0.96900 * b2 + w * 0.1538520
      b3 = 0.86650 * b3 + w * 0.3104856
      b4 = 0.55000 * b4 + w * 0.5329522
      b5 = -0.7616 * b5 - w * 0.0168980
      out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.045
      b6 = w * 0.115926
    }
    return buf
  }

  /** 持續底層氛圍音：壁爐暖火低鳴 + 滿座酒客共振交談喧鬧層 */
  private startAmbienceBeds() {
    if (!this.ctx || !this.ambienceGain || !this.noiseBuf) return

    // 1. 壁爐暖火低沉氣流聲
    const fireSrc = this.ctx.createBufferSource()
    fireSrc.buffer = this.noiseBuf
    fireSrc.loop = true
    const fireFilter = this.ctx.createBiquadFilter()
    fireFilter.type = 'lowpass'
    fireFilter.frequency.value = 260
    const fireGain = this.ctx.createGain()
    fireGain.gain.value = 0.32
    fireSrc.connect(fireFilter)
    fireFilter.connect(fireGain)
    fireGain.connect(this.ambienceGain)
    fireSrc.start()
    this.fireNode = fireSrc

    // 2. 多聲部酒館人群交談嗡鳴（3 組不同共振峰頻段 + 獨立聲像 + 呼吸起伏 LFO）
    const crowdConfigs = [
      { freq: 340, q: 4.5, pan: -0.55, lfoHz: 0.27, base: 0.14 },
      { freq: 580, q: 5.0, pan: 0.45, lfoHz: 0.34, base: 0.12 },
      { freq: 920, q: 5.5, pan: -0.15, lfoHz: 0.19, base: 0.09 },
    ]
    for (const cfg of crowdConfigs) {
      const src = this.ctx.createBufferSource()
      src.buffer = this.noiseBuf
      src.loop = true
      src.playbackRate.value = 0.92 + Math.random() * 0.16

      const bp = this.ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = cfg.freq
      bp.Q.value = cfg.q

      const gain = this.ctx.createGain()
      gain.gain.value = cfg.base

      const lfo = this.ctx.createOscillator()
      lfo.frequency.value = cfg.lfoHz
      const lfoDepth = this.ctx.createGain()
      lfoDepth.gain.value = cfg.base * 0.45
      lfo.connect(lfoDepth)
      lfoDepth.connect(gain.gain)
      lfo.start()

      const panner = this.ctx.createStereoPanner()
      panner.pan.value = cfg.pan

      src.connect(bp)
      bp.connect(gain)
      gain.connect(panner)
      panner.connect(this.ambienceGain)
      src.start(0, Math.random() * 2.5)
      this.crowdNodes.push({ src, gain, lfo })
    }
  }

  /** 中世紀吟遊詩人音樂步進器（6/8 輕快酒館舞曲，使用硬體時鐘前瞻排程 450ms，主執行緒偶有波動也絕不卡頓走拍） */
  private startSequencer() {
    const STEP_SEC = 0.235
    const LOOKAHEAD_SEC = 0.45
    const TICK_MS = 75
    this.nextNoteTime = this.ctx ? this.ctx.currentTime + 0.05 : 0
    this.seqTimer = window.setInterval(() => {
      if (!this.ctx || this.ctx.state !== 'running' || this.state.muted || !this.state.musicEnabled) {
        if (this.ctx) this.nextNoteTime = this.ctx.currentTime + 0.05
        return
      }
      const nowCtx = this.ctx.currentTime
      // 剛從背景分頁或暫停恢復時重置排程游標，避免一口氣補發堆積音符
      if (this.nextNoteTime < nowCtx + 0.015 || this.nextNoteTime > nowCtx + 1.5) {
        this.nextNoteTime = nowCtx + 0.05
      }
      while (this.nextNoteTime < nowCtx + LOOKAHEAD_SEC) {
        const t = this.nextNoteTime
        const bar = BARS[this.barIdx]!
        const step = this.stepIdx

        // 魯特琴撥弦：重拍撥低音根音，其餘拍做和弦分解
        if (step === 0) {
          this.playLute(bar.bass, t, 0.34, 1.1)
          this.playLute(bar.chord[0], t + 0.015, 0.18, 0.85)
          this.playDrum(t, true)
        } else if (step === 1) {
          this.playLute(bar.chord[1], t, 0.14, 0.55)
        } else if (step === 2) {
          this.playLute(bar.chord[2], t, 0.15, 0.55)
        } else if (step === 3) {
          this.playLute(bar.chord[0], t, 0.22, 0.75)
          this.playLute(bar.chord[2], t + 0.012, 0.16, 0.65)
          this.playDrum(t, false)
        } else if (step === 4) {
          this.playLute(bar.chord[1], t, 0.13, 0.5)
        } else if (step === 5) {
          this.playLute(bar.chord[2], t, 0.14, 0.45)
          this.playTambourine(t)
        }

        // 木笛 / 豎笛主旋律
        const melFreq = bar.melody[step]
        if (melFreq) {
          let hold = 1
          while (step + hold < 6 && bar.melody[step + hold] === null) hold++
          this.playWoodenFlute(melFreq, t, hold * STEP_SEC * 0.92)
        }

        this.nextNoteTime += STEP_SEC
        this.stepIdx++
        if (this.stepIdx >= 6) {
          this.stepIdx = 0
          this.barIdx = (this.barIdx + 1) % BARS.length
        }
      }
    }, TICK_MS)
  }

  private playLute(freq: number, t: number, vol: number, dur: number) {
    if (!this.ctx || !this.musicGain) return
    const osc = this.ctx.createOscillator()
    const osc2 = this.ctx.createOscillator()
    osc.type = 'triangle'
    osc2.type = 'sawtooth'
    osc.frequency.setValueAtTime(freq, t)
    osc2.frequency.setValueAtTime(freq * 2, t)

    const filter = this.ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.setValueAtTime(2200, t)
    filter.frequency.exponentialRampToValueAtTime(480, t + dur)

    const g = this.ctx.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(vol, t + 0.009)
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur)

    const g2 = this.ctx.createGain()
    g2.gain.value = 0.18

    osc.connect(filter)
    osc2.connect(g2)
    g2.connect(filter)
    filter.connect(g)
    g.connect(this.musicGain)

    osc.start(t)
    osc2.start(t)
    osc.stop(t + dur + 0.05)
    osc2.stop(t + dur + 0.05)
  }

  private playWoodenFlute(freq: number, t: number, dur: number) {
    if (!this.ctx || !this.musicGain) return
    const osc = this.ctx.createOscillator()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(freq * 0.992, t)
    osc.frequency.exponentialRampToValueAtTime(freq, t + 0.035)

    // 輕柔吟遊詩人笛音顫音
    const vib = this.ctx.createOscillator()
    vib.frequency.value = 5.4
    const vibGain = this.ctx.createGain()
    vibGain.gain.value = freq * 0.007
    vib.connect(vibGain)
    vibGain.connect(osc.frequency)

    // 少量泛音增添暖木質感
    const over = this.ctx.createOscillator()
    over.type = 'triangle'
    over.frequency.setValueAtTime(freq * 2, t)
    const overG = this.ctx.createGain()
    overG.gain.value = 0.09

    const g = this.ctx.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(0.145, t + 0.045)
    g.gain.setValueAtTime(0.13, t + Math.max(0.06, dur - 0.07))
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur + 0.03)

    const pan = this.ctx.createStereoPanner()
    pan.pan.value = -0.22

    osc.connect(g)
    over.connect(overG)
    overG.connect(g)
    g.connect(pan)
    pan.connect(this.musicGain)

    osc.start(t)
    over.start(t)
    vib.start(t)
    osc.stop(t + dur + 0.06)
    over.stop(t + dur + 0.06)
    vib.stop(t + dur + 0.06)
  }

  private playDrum(t: number, accent: boolean) {
    if (!this.ctx || !this.musicGain) return
    const osc = this.ctx.createOscillator()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(accent ? 122 : 158, t)
    osc.frequency.exponentialRampToValueAtTime(accent ? 54 : 78, t + 0.12)

    const g = this.ctx.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(accent ? 0.24 : 0.13, t + 0.006)
    g.gain.exponentialRampToValueAtTime(0.0008, t + 0.15)

    osc.connect(g)
    g.connect(this.musicGain)
    osc.start(t)
    osc.stop(t + 0.18)
  }

  private playTambourine(t: number) {
    if (!this.ctx || !this.musicGain || !this.noiseBuf) return
    const src = this.ctx.createBufferSource()
    src.buffer = this.noiseBuf
    const hp = this.ctx.createBiquadFilter()
    hp.type = 'highpass'
    hp.frequency.value = 4200
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(0.085, t + 0.004)
    g.gain.exponentialRampToValueAtTime(0.0008, t + 0.065)
    src.connect(hp)
    hp.connect(g)
    g.connect(this.musicGain)
    src.start(t, Math.random() * 2, 0.09)
  }

  /** 酒館即時動態事件音效：壁爐噼啪、碰杯喝酒、倒啤酒、拍桌起哄／醉漢叫罵感 */
  private startAmbienceEvents() {
    const tick = () => {
      const nextDelay = 1100 + Math.random() * 2100
      this.ambTimer = window.setTimeout(() => {
        if (this.ctx && this.ctx.state === 'running' && !this.state.muted && this.state.ambienceEnabled) {
          const r = Math.random()
          if (r < 0.34) {
            this.playFireCrackle()
          } else if (r < 0.58) {
            this.playMugClinkAndDrink()
          } else if (r < 0.84) {
            this.playDrunkShoutOrLaugh()
          } else {
            this.playPourAleAndSlam()
          }
        }
        tick()
      }, nextDelay)
    }
    tick()
  }

  /** 壁爐木柴清脆噼啪聲 */
  private playFireCrackle() {
    if (!this.ctx || !this.ambienceGain || !this.noiseBuf) return
    const count = 1 + Math.floor(Math.random() * 3)
    for (let i = 0; i < count; i++) {
      const t = this.ctx.currentTime + i * (0.04 + Math.random() * 0.08)
      const src = this.ctx.createBufferSource()
      src.buffer = this.noiseBuf
      const bp = this.ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = 1800 + Math.random() * 2400
      bp.Q.value = 2.5
      const g = this.ctx.createGain()
      g.gain.setValueAtTime(0.0001, t)
      g.gain.linearRampToValueAtTime(0.28 + Math.random() * 0.22, t + 0.002)
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.025 + Math.random() * 0.02)
      const pan = this.ctx.createStereoPanner()
      pan.pan.value = -0.1 + (Math.random() - 0.5) * 0.25
      src.connect(bp)
      bp.connect(g)
      g.connect(pan)
      pan.connect(this.ambienceGain)
      src.start(t, Math.random() * 2.5, 0.06)
    }
  }

  /** 酒客碰杯「叮噹！」與喝大口麥酒聲 */
  private playMugClinkAndDrink() {
    if (!this.ctx || !this.ambienceGain) return
    const now = this.ctx.currentTime
    const pan = this.ctx.createStereoPanner()
    pan.pan.value = (Math.random() - 0.5) * 1.4
    pan.connect(this.ambienceGain)

    // 雙厚壁杯子碰撞諧波共振
    const base = 1650 + Math.random() * 550
    for (const mult of [1, 1.47, 2.31]) {
      const osc = this.ctx.createOscillator()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(base * mult, now)
      const g = this.ctx.createGain()
      g.gain.setValueAtTime(0.0001, now)
      g.gain.linearRampToValueAtTime(0.085 / mult, now + 0.003)
      g.gain.exponentialRampToValueAtTime(0.0005, now + 0.26 / mult)
      osc.connect(g)
      g.connect(pan)
      osc.start(now)
      osc.stop(now + 0.32)
    }
  }

  /** 倒麥酒泡沫聲 + 豪邁將木酒杯重重墩在桌上的「咚！」 */
  private playPourAleAndSlam() {
    if (!this.ctx || !this.ambienceGain || !this.noiseBuf) return
    const now = this.ctx.currentTime
    const pan = this.ctx.createStereoPanner()
    pan.pan.value = -0.65 + Math.random() * 0.5 // 偏向左側吧台方向
    pan.connect(this.ambienceGain)

    // 倒酒咕嘟氣泡濾波掃頻
    const src = this.ctx.createBufferSource()
    src.buffer = this.noiseBuf
    const bp = this.ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.setValueAtTime(480, now)
    bp.frequency.exponentialRampToValueAtTime(1150, now + 0.75)
    bp.Q.value = 3.2
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(0.0001, now)
    g.gain.linearRampToValueAtTime(0.18, now + 0.12)
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.8)
    src.connect(bp)
    bp.connect(g)
    g.connect(pan)
    src.start(now, Math.random() * 1.5, 0.85)

    // 重重放杯悶響
    const slamT = now + 0.92
    const thud = this.ctx.createOscillator()
    thud.type = 'sine'
    thud.frequency.setValueAtTime(145, slamT)
    thud.frequency.exponentialRampToValueAtTime(46, slamT + 0.11)
    const tg = this.ctx.createGain()
    tg.gain.setValueAtTime(0.0001, slamT)
    tg.gain.linearRampToValueAtTime(0.28, slamT + 0.005)
    tg.gain.exponentialRampToValueAtTime(0.001, slamT + 0.14)
    thud.connect(tg)
    tg.connect(pan)
    thud.start(slamT)
    thud.stop(slamT + 0.16)
  }

  /** 鄰桌醉漢起哄、大笑、粗獷叫罵的動態共振峰人聲韻律（不刺耳、極具酒館喧鬧煙火氣） */
  private playDrunkShoutOrLaugh() {
    if (!this.ctx || !this.ambienceGain) return
    const now = this.ctx.currentTime
    const pan = this.ctx.createStereoPanner()
    pan.pan.value = (Math.random() > 0.5 ? 1 : -1) * (0.35 + Math.random() * 0.55)
    pan.connect(this.ambienceGain)

    const isLaugh = Math.random() > 0.45
    const syllables = isLaugh ? (3 + Math.floor(Math.random() * 3)) : (2 + Math.floor(Math.random() * 3))
    const basePitch = 98 + Math.random() * 68 // 粗獷中低男聲基頻

    for (let i = 0; i < syllables; i++) {
      const t = now + i * (isLaugh ? 0.145 : 0.19)
      const dur = isLaugh ? 0.11 : 0.16 + Math.random() * 0.07

      const osc = this.ctx.createOscillator()
      osc.type = 'sawtooth'
      const p0 = isLaugh ? basePitch * (1.28 - i * 0.06) : basePitch * (1.05 + (i === 0 ? 0.22 : (Math.random() - 0.3) * 0.25))
      osc.frequency.setValueAtTime(p0, t)
      osc.frequency.exponentialRampToValueAtTime(p0 * (isLaugh ? 0.84 : 0.9), t + dur)

      // 雙元音共振峰濾波器（模擬「哈！」「喂！」「嘿！」等酒館粗啞喊聲）
      const f1 = this.ctx.createBiquadFilter()
      f1.type = 'bandpass'
      f1.frequency.setValueAtTime(isLaugh ? 680 : 520 + Math.random() * 260, t)
      f1.Q.value = 5.5

      const f2 = this.ctx.createBiquadFilter()
      f2.type = 'bandpass'
      f2.frequency.setValueAtTime(isLaugh ? 1240 : 1080 + Math.random() * 320, t)
      f2.Q.value = 6.5

      const g = this.ctx.createGain()
      g.gain.setValueAtTime(0.0001, t)
      g.gain.linearRampToValueAtTime(0.11, t + 0.018)
      g.gain.exponentialRampToValueAtTime(0.0008, t + dur)

      osc.connect(f1)
      osc.connect(f2)
      f1.connect(g)
      f2.connect(g)
      g.connect(pan)

      osc.start(t)
      osc.stop(t + dur + 0.03)
    }
  }

  /** 魔獸爭霸 3 風格重鐵鏈拉升／垂降音效（絞盤棘輪＋金屬鏈環碰撞＋落地沉重回彈） */
  playChainHoist(up: boolean) {
    if (this.state.muted || !this.ctx || this.ctx.state !== 'running' || !this.masterGain) return
    const now = this.ctx.currentTime
    const links = up ? 8 : 7
    for (let i = 0; i < links; i++) {
      const t = now + i * (up ? 0.068 : 0.072) + (i % 2) * 0.012
      const pitch = up ? 1450 + i * 85 : 2100 - i * 95
      // 鐵鏈環互撞金屬鏗鏘聲
      const osc = this.ctx.createOscillator()
      const osc2 = this.ctx.createOscillator()
      osc.type = 'triangle'
      osc2.type = 'square'
      osc.frequency.setValueAtTime(pitch, t)
      osc.frequency.exponentialRampToValueAtTime(pitch * 0.62, t + 0.075)
      osc2.frequency.setValueAtTime(pitch * 1.47, t)
      osc2.frequency.exponentialRampToValueAtTime(pitch * 0.9, t + 0.06)

      const bp = this.ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.setValueAtTime(pitch * 1.1, t)
      bp.Q.value = 3.2

      const g = this.ctx.createGain()
      const vol = 0.055 * (1 - i / (links * 1.6))
      g.gain.setValueAtTime(0.0001, t)
      g.gain.linearRampToValueAtTime(vol, t + 0.006)
      g.gain.exponentialRampToValueAtTime(0.0006, t + 0.085)

      osc.connect(bp)
      osc2.connect(bp)
      bp.connect(g)
      g.connect(this.masterGain)
      osc.start(t)
      osc2.start(t)
      osc.stop(t + 0.095)
      osc2.stop(t + 0.095)

      // 絞盤短促摩擦金屬噪聲
      if (this.noiseBuf) {
        const src = this.ctx.createBufferSource()
        src.buffer = this.noiseBuf
        const hp = this.ctx.createBiquadFilter()
        hp.type = 'bandpass'
        hp.frequency.setValueAtTime(up ? 2800 : 2200, t)
        hp.Q.value = 2.0
        const ng = this.ctx.createGain()
        ng.gain.setValueAtTime(0.0001, t)
        ng.gain.linearRampToValueAtTime(0.032, t + 0.008)
        ng.gain.exponentialRampToValueAtTime(0.0005, t + 0.06)
        src.connect(hp)
        hp.connect(ng)
        ng.connect(this.masterGain)
        src.start(t, Math.random() * 2.0, 0.07)
      }
    }
    // 垂降落地或拉升鎖定時的沉重木架／鐵環頓響
    const thudAt = now + (up ? 0.04 : 0.54)
    const sub = this.ctx.createOscillator()
    sub.type = 'sine'
    sub.frequency.setValueAtTime(up ? 115 : 96, thudAt)
    sub.frequency.exponentialRampToValueAtTime(38, thudAt + 0.14)
    const sg = this.ctx.createGain()
    sg.gain.setValueAtTime(0.0001, thudAt)
    sg.gain.linearRampToValueAtTime(up ? 0.12 : 0.18, thudAt + 0.01)
    sg.gain.exponentialRampToValueAtTime(0.0008, thudAt + 0.16)
    sub.connect(sg)
    sg.connect(this.masterGain)
    sub.start(thudAt)
    sub.stop(thudAt + 0.18)
  }

  /**
   * 3D 酒館大木桌左右雕花推拉隔斷門機關音效：
   * 低頻胡桃木滑軌摩擦聲＋黃銅卡扣清脆咬合／彈開頓響
   */
  playTableShutter(closing: boolean) {
    if (this.state.muted) return
    this.ensureStarted()
    if (!this.ctx || !this.masterGain) return
    if (this.ctx.state === 'suspended') void this.ctx.resume()

    const now = this.ctx.currentTime + 0.015
    const dur = 0.44

    // 1. 木質滑軌磨擦噪聲
    const len = Math.floor(this.ctx.sampleRate * dur)
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate)
    const ch = buf.getChannelData(0)
    for (let i = 0; i < len; i++) {
      const env = Math.sin((i / len) * Math.PI)
      ch[i] = (Math.random() * 2 - 1) * env * 0.55
    }
    const noise = this.ctx.createBufferSource()
    noise.buffer = buf
    const bp = this.ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.setValueAtTime(closing ? 340 : 480, now)
    bp.frequency.exponentialRampToValueAtTime(closing ? 210 : 620, now + dur)
    bp.Q.value = 1.8
    const ng = this.ctx.createGain()
    ng.gain.setValueAtTime(0.001, now)
    ng.gain.linearRampToValueAtTime(0.16, now + 0.06)
    ng.gain.exponentialRampToValueAtTime(0.001, now + dur)
    noise.connect(bp)
    bp.connect(ng)
    ng.connect(this.masterGain)
    noise.start(now)
    noise.stop(now + dur + 0.02)

    // 2. 合攏或開門瞬間的厚實木板／黃銅卡扣頓響
    const clackAt = now + (closing ? 0.4 : 0.04)
    const osc = this.ctx.createOscillator()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(closing ? 130 : 220, clackAt)
    osc.frequency.exponentialRampToValueAtTime(closing ? 46 : 82, clackAt + 0.14)
    const og = this.ctx.createGain()
    og.gain.setValueAtTime(0.0001, clackAt)
    og.gain.linearRampToValueAtTime(closing ? 0.22 : 0.14, clackAt + 0.01)
    og.gain.exponentialRampToValueAtTime(0.0008, clackAt + 0.16)
    osc.connect(og)
    og.connect(this.masterGain)
    osc.start(clackAt)
    osc.stop(clackAt + 0.18)
  }

  dispose() {
    if (this.seqTimer != null) clearInterval(this.seqTimer)
    if (this.ambTimer != null) clearTimeout(this.ambTimer)
    this.seqTimer = null
    this.ambTimer = null
    try {
      this.fireNode?.stop()
      for (const n of this.crowdNodes) {
        n.src.stop()
        n.lfo.stop()
      }
      void this.ctx?.close()
    } catch {
      // ignore
    }
    this.crowdNodes = []
    this.fireNode = null
    this.ctx = null
    this.state.started = false
  }
}

export const tavernAudio = new TavernAudioEngine()

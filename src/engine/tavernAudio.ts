/**
 * 中世紀酒館原聲、多地區／多情境配樂與環境氛圍音引擎（《爐石傳說》風格）
 * - BGM 曲庫（public/audio/bgm/*.mp3）：
 *   12 首真實原聲樂器演奏配樂（8 大地區日常變奏 + 旅行行軍 + 普通戰鬥 + 首領史詩戰 + 長休微醺夜曲），
 *   按需非同步載入與記憶體快取，播放於獨立音訊硬體執行緒，徹底杜絕主執行緒卡頓導致音樂停擺。
 * - 原聲曲目版權署名（CC BY 4.0）：
 *   "Folk Round", "Lord of the Land", "Clenched Teeth", "Volatile Reaction", "Midnight Tale",
 *   "Achaidh Cheide", "Willow and the Light", "Galway", "Mystery Bazaar",
 *   "Fireflies and Stardust", "Guzheng City", "Shenyang"
 *   by Kevin MacLeod (https://incompetech.com)
 *   Licensed under Creative Commons: By Attribution 4.0 License (http://creativecommons.org/licenses/by/4.0/)
 * - 平滑漸變切換（Crossfade）：
 *   不同地區、進入／退出戰鬥、開啟旅行大地圖、長休營地之間切換時，舊軌道平滑淡出並自動回收、新軌道同步淡入，
 *   並自動協調酒館環境音層（戰鬥與旅行時平滑隱去喧鬧酒客，長休時僅留柔和暖爐氛圍）。
 * - 零洩漏清理與自動自癒：
 *   所有短音效播放完畢即於 onended 自動 disconnect()；背景分頁切回前景或手機解鎖時自動 resume()。
 */

const STORAGE_MUTE_KEY = 'elondia_tavern_audio_muted'

export type BgmTrackId =
  | 'tavern_central'
  | 'travel'
  | 'combat'
  | 'combat_boss'
  | 'rest'
  | 'dice_tavern'
  | 'region_north'
  | 'region_forest'
  | 'region_east_sea'
  | 'region_south'
  | 'region_west'
  | 'region_yanhua_south'
  | 'region_yanhua_north'

export const BGM_TRACK_LABELS: Record<BgmTrackId, string> = {
  tavern_central: '日常 · 中央平原（爐火酒館）',
  travel: '旅行 · 啟程行軍',
  combat: '戰鬥 · 拔劍對決',
  combat_boss: '首領戰 · 災厄降臨',
  rest: '長休 · 爐火微醺夜曲',
  dice_tavern: '骰桌 · 爐火歡快撥弦',
  region_north: '日常 · 北境群山',
  region_forest: '日常 · 古樹森林',
  region_east_sea: '日常 · 東海群島',
  region_south: '日常 · 南境荒原',
  region_west: '日常 · 西部荒野',
  region_yanhua_south: '日常 · 炎華南域',
  region_yanhua_north: '日常 · 炎華北原',
}

const REGION_TO_TRACK: Record<string, BgmTrackId> = {
  central: 'tavern_central',
  north: 'region_north',
  forest: 'region_forest',
  east_sea: 'region_east_sea',
  south: 'region_south',
  west: 'region_west',
  yanhua_south: 'region_yanhua_south',
  yanhua_north: 'region_yanhua_north',
}

export interface BgmSceneContext {
  inCombat?: boolean
  isBoss?: boolean
  isResting?: boolean
  isTraveling?: boolean
  region?: string
}

/** 依當前遊戲情境與所在地區決定應該播放的原聲曲目（優先順序：首領戰 > 戰鬥 > 長休 > 旅行 > 地區日常） */
export function resolveBgmTrack(scene: BgmSceneContext): BgmTrackId {
  if (scene.inCombat) return scene.isBoss ? 'combat_boss' : 'combat'
  if (scene.isResting) return 'rest'
  if (scene.isTraveling) return 'travel'
  if (scene.region && REGION_TO_TRACK[scene.region]) return REGION_TO_TRACK[scene.region]!
  return 'tavern_central'
}

export interface TavernAudioState {
  muted: boolean
  started: boolean
  musicEnabled: boolean
  ambienceEnabled: boolean
  trackId: BgmTrackId
  trackName: string
}

type Listener = (state: TavernAudioState) => void

interface ActiveTrackSlot {
  id: BgmTrackId
  src: AudioBufferSourceNode
  gain: GainNode
  cleanupTimer: number | null
}

// 備援純合成 D Dorian 音階與小節（僅在 MP3 無法載入的極端離線／測試環境啟用）
const N = {
  D3: 146.83, E3: 164.81, F3: 174.61, G3: 196.0, A3: 220.0, B3: 246.94, C4: 261.63,
  D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.0, A4: 440.0, B4: 493.88, C5: 523.25,
  D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880.0,
} as const

interface BarData {
  chord: [number, number, number]
  bass: number
  melody: (number | null)[]
}

const STEP_SEC = 0.235
const BARS: BarData[] = [
  { bass: N.D3, chord: [N.D4, N.F4, N.A4], melody: [N.A4, null, N.F4, N.G4, N.A4, N.C5] },
  { bass: N.C4 / 2, chord: [N.C4, N.E4, N.G4], melody: [N.G4, null, N.E4, N.F4, N.G4, N.A4] },
  { bass: N.D3, chord: [N.D4, N.F4, N.A4], melody: [N.F4, N.E4, N.D4, N.E4, N.F4, N.G4] },
  { bass: N.A3 / 2, chord: [N.A3, N.E4, N.A4], melody: [N.E4, null, null, N.E4, N.F4, N.G4] },
  { bass: N.D3, chord: [N.D4, N.F4, N.A4], melody: [N.A4, null, N.C5, N.D5, N.C5, N.A4] },
  { bass: N.G3, chord: [N.G3, N.B3, N.D4], melody: [N.B4, null, N.A4, N.G4, N.A4, N.B4] },
  { bass: N.C4 / 2, chord: [N.C4, N.E4, N.G4], melody: [N.C5, N.B4, N.A4, N.G4, N.E4, N.C4] },
  { bass: N.D3, chord: [N.D4, N.F4, N.A4], melody: [N.D4, null, null, null, N.F4, N.G4] },
  { bass: N.F3, chord: [N.F4, N.A4, N.C5], melody: [N.C5, null, N.A4, N.C5, N.D5, N.E5] },
  { bass: N.C4 / 2, chord: [N.C4, N.E4, N.G4], melody: [N.C5, null, N.G4, N.A4, N.G4, N.E4] },
  { bass: N.G3, chord: [N.G3, N.B3, N.D4], melody: [N.D5, N.C5, N.B4, N.A4, N.G4, N.F4] },
  { bass: N.A3 / 2, chord: [N.A3, N.E4, N.A4], melody: [N.A4, null, null, N.G4, N.F4, N.E4] },
  { bass: N.D3, chord: [N.D4, N.F4, N.A4], melody: [N.F4, null, N.A4, N.D5, N.C5, N.A4] },
  { bass: N.C4 / 2, chord: [N.C4, N.E4, N.G4], melody: [N.G4, null, N.E4, N.G4, N.A4, N.G4] },
  { bass: N.A3 / 2, chord: [N.A3, N.E4, N.G4], melody: [N.F4, N.E4, N.D4, N.E4, N.F4, N.E4] },
  { bass: N.D3, chord: [N.D4, N.F4, N.A4], melody: [N.D4, null, null, null, null, null] },
]

function cleanupOnEnded(trigger: AudioScheduledSourceNode, nodes: AudioNode[]) {
  trigger.onended = () => {
    trigger.onended = null
    for (const n of nodes) {
      try {
        n.disconnect()
      } catch {
        // ignore
      }
    }
  }
}

function buildPinkNoiseBuffer(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const len = Math.max(1, Math.floor(ctx.sampleRate * seconds))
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

function scheduleFallbackStep(ctx: BaseAudioContext, dest: AudioNode, bar: BarData, step: number, t: number) {
  const note = step === 0 ? bar.bass : bar.chord[step % 3]!
  const osc = ctx.createOscillator()
  osc.type = 'triangle'
  osc.frequency.setValueAtTime(note, t)
  const g = ctx.createGain()
  g.gain.setValueAtTime(0.0001, t)
  g.gain.linearRampToValueAtTime(step === 0 ? 0.25 : 0.14, t + 0.01)
  g.gain.exponentialRampToValueAtTime(0.0008, t + 0.55)
  osc.connect(g)
  g.connect(dest)
  osc.start(t)
  osc.stop(t + 0.6)

  const mel = bar.melody[step]
  if (mel) {
    let hold = 1
    while (step + hold < 6 && bar.melody[step + hold] === null) hold++
    const dur = hold * STEP_SEC * 0.9
    const fl = ctx.createOscillator()
    fl.type = 'sine'
    fl.frequency.setValueAtTime(mel, t)
    const fg = ctx.createGain()
    fg.gain.setValueAtTime(0.0001, t)
    fg.gain.linearRampToValueAtTime(0.2, t + 0.04)
    fg.gain.exponentialRampToValueAtTime(0.0008, t + dur + 0.04)
    fl.connect(fg)
    fg.connect(dest)
    fl.start(t)
    fl.stop(t + dur + 0.06)
  }
}

// 骰桌專屬原創輕快中世紀樂器舞曲（G 大調 6/8 拍酒館吉格：撥弦魯特琴＋木笛＋大提琴撥奏＋鈴鼓木魚）
const J = {
  G2: 98.0, A2: 110.0, B2: 123.47, C3: 130.81, D3: 146.83, E3: 164.81, Fs3: 185.0,
  G3: 196.0, A3: 220.0, B3: 246.94, C4: 261.63, D4: 293.66, E4: 329.63, Fs4: 369.99,
  G4: 392.0, A4: 440.0, B4: 493.88, C5: 523.25, D5: 587.33, E5: 659.25, Fs5: 739.99, G5: 783.99,
} as const

interface DiceJigBar {
  bass: number
  bassAlt: number
  chord: [number, number, number]
  melody: (number | null)[]
  accentSteps?: number[]
}

const DICE_JIG_STEP = 0.205
const DICE_JIG_BARS: DiceJigBar[] = [
  // A 段：歡快起跳（G - D - Em - C - G - D - C - D）
  { bass: J.G2, bassAlt: J.D3, chord: [J.G3, J.B3, J.D4], melody: [J.D5, null, J.B4, J.G4, J.A4, J.B4] },
  { bass: J.D3, bassAlt: J.A2, chord: [J.A3, J.D4, J.Fs4], melody: [J.A4, null, J.Fs4, J.D4, J.Fs4, J.A4] },
  { bass: J.E3, bassAlt: J.B2, chord: [J.G3, J.B3, J.E4], melody: [J.B4, J.C5, J.B4, J.G4, null, J.E4] },
  { bass: J.C3, bassAlt: J.G2, chord: [J.G3, J.C4, J.E4], melody: [J.E4, J.G4, J.C5, J.B4, J.A4, J.G4] },
  { bass: J.G2, bassAlt: J.D3, chord: [J.G3, J.B3, J.D4], melody: [J.D5, J.E5, J.D5, J.B4, J.G4, J.B4] },
  { bass: J.D3, bassAlt: J.A2, chord: [J.A3, J.D4, J.Fs4], melody: [J.C5, J.B4, J.A4, J.Fs4, null, J.A4] },
  { bass: J.C3, bassAlt: J.G2, chord: [J.G3, J.C4, J.E4], melody: [J.G4, J.A4, J.B4, J.C5, J.B4, J.A4] },
  { bass: J.D3, bassAlt: J.A2, chord: [J.A3, J.D4, J.Fs4], melody: [J.A4, null, null, J.D4, J.G4, J.A4] },
  // B 段：上揚熱鬧酒館副歌（G - C - G - D - Em - C - D - G）
  { bass: J.G2, bassAlt: J.D3, chord: [J.B3, J.D4, J.G4], melody: [J.B4, J.D5, J.G5, J.Fs5, J.E5, J.D5] },
  { bass: J.C3, bassAlt: J.G2, chord: [J.G3, J.C4, J.E4], melody: [J.E5, null, J.C5, J.G4, J.C5, J.E5] },
  { bass: J.G2, bassAlt: J.D3, chord: [J.G3, J.B3, J.D4], melody: [J.D5, J.B4, J.G4, J.B4, J.D5, J.B4] },
  { bass: J.D3, bassAlt: J.A2, chord: [J.A3, J.D4, J.Fs4], melody: [J.A4, J.B4, J.A4, J.Fs4, null, J.D4] },
  { bass: J.E3, bassAlt: J.B2, chord: [J.G3, J.B3, J.E4], melody: [J.E4, J.G4, J.B4, J.E5, J.D5, J.B4] },
  { bass: J.C3, bassAlt: J.G2, chord: [J.G3, J.C4, J.E4], melody: [J.C5, J.B4, J.A4, J.G4, J.A4, J.B4] },
  { bass: J.D3, bassAlt: J.A2, chord: [J.A3, J.D4, J.Fs4], melody: [J.A4, J.G4, J.Fs4, J.E4, J.Fs4, J.A4] },
  { bass: J.G2, bassAlt: J.D3, chord: [J.G3, J.B3, J.D4], melody: [J.G4, null, null, J.B4, J.D5, null] },
]

function scheduleDiceJigStep(ctx: BaseAudioContext, dest: AudioNode, noise: AudioBuffer, bar: DiceJigBar, step: number, t: number) {
  // 1) 大提琴撥奏低音（第 0 拍主音、第 3 拍五度交替，6/8 拍輕快搖擺感）
  if (step === 0 || step === 3) {
    const freq = step === 0 ? bar.bass : bar.bassAlt
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    const lp = ctx.createBiquadFilter()
    o.type = 'triangle'
    o.frequency.setValueAtTime(freq, t)
    lp.type = 'lowpass'
    lp.frequency.setValueAtTime(step === 0 ? 480 : 380, t)
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(step === 0 ? 0.25 : 0.17, t + 0.015)
    g.gain.exponentialRampToValueAtTime(0.0008, t + DICE_JIG_STEP * 2.5)
    o.connect(lp)
    lp.connect(g)
    g.connect(dest)
    o.start(t)
    o.stop(t + DICE_JIG_STEP * 2.6)
  }

  // 2) 魯特琴／曼陀林撥弦分解和弦（每拍清脆撥弦＋木質共振）
  const luteNote = bar.chord[step % 3]! * (step >= 3 ? 2 : 1)
  {
    const o1 = ctx.createOscillator()
    const o2 = ctx.createOscillator()
    const g = ctx.createGain()
    const lp = ctx.createBiquadFilter()
    o1.type = 'triangle'
    o2.type = 'sawtooth'
    o1.frequency.setValueAtTime(luteNote, t)
    o2.frequency.setValueAtTime(luteNote * 2, t)
    lp.type = 'lowpass'
    lp.frequency.setValueAtTime(2600, t)
    lp.frequency.exponentialRampToValueAtTime(720, t + 0.28)
    const vol = (step === 0 || step === 3) ? 0.14 : 0.085
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(vol, t + 0.008)
    g.gain.exponentialRampToValueAtTime(0.0008, t + 0.34)
    const g2 = ctx.createGain()
    g2.gain.value = 0.22
    o1.connect(lp)
    o2.connect(g2)
    g2.connect(lp)
    lp.connect(g)
    g.connect(dest)
    o1.start(t)
    o2.start(t)
    o1.stop(t + 0.36)
    o2.stop(t + 0.36)
  }

  // 3) 愛爾蘭木笛／哨笛主旋律（清亮溫暖＋輕微抖音）
  const mel = bar.melody[step]
  if (mel) {
    const fl = ctx.createOscillator()
    const over = ctx.createOscillator()
    const vib = ctx.createOscillator()
    const vibG = ctx.createGain()
    const fg = ctx.createGain()
    const og = ctx.createGain()
    const dur = (step + 1 < 6 && bar.melody[step + 1] === null) ? DICE_JIG_STEP * 1.9 : DICE_JIG_STEP * 0.92
    fl.type = 'sine'
    fl.frequency.setValueAtTime(mel, t)
    over.type = 'triangle'
    over.frequency.setValueAtTime(mel * 2, t)
    og.gain.value = 0.09
    vib.type = 'sine'
    vib.frequency.setValueAtTime(5.6, t)
    vibG.gain.setValueAtTime(mel * 0.007, t)
    vib.connect(vibG)
    vibG.connect(fl.frequency)
    fg.gain.setValueAtTime(0.0001, t)
    fg.gain.linearRampToValueAtTime(0.16, t + 0.025)
    fg.gain.setValueAtTime(0.14, t + dur * 0.65)
    fg.gain.exponentialRampToValueAtTime(0.0008, t + dur + 0.03)
    fl.connect(fg)
    over.connect(og)
    og.connect(fg)
    fg.connect(dest)
    fl.start(t)
    over.start(t)
    vib.start(t)
    fl.stop(t + dur + 0.05)
    over.stop(t + dur + 0.05)
    vib.stop(t + dur + 0.05)
  }

  // 4) 輕快酒館打擊樂：手鼓低敲（0 拍）＋清脆鈴鼓沙響（2/3/5 拍）
  if (step === 0) {
    const bd = ctx.createOscillator()
    const bg = ctx.createGain()
    bd.type = 'sine'
    bd.frequency.setValueAtTime(145, t)
    bd.frequency.exponentialRampToValueAtTime(58, t + 0.09)
    bg.gain.setValueAtTime(0.15, t)
    bg.gain.exponentialRampToValueAtTime(0.001, t + 0.11)
    bd.connect(bg)
    bg.connect(dest)
    bd.start(t)
    bd.stop(t + 0.12)
  }
  if (step === 2 || step === 3 || step === 5) {
    const ns = ctx.createBufferSource()
    ns.buffer = noise
    const hp = ctx.createBiquadFilter()
    hp.type = 'bandpass'
    hp.frequency.setValueAtTime(step === 3 ? 6400 : 7800, t)
    hp.Q.value = 3.2
    const ng = ctx.createGain()
    const amp = step === 3 ? 0.055 : 0.032
    ng.gain.setValueAtTime(amp, t)
    ng.gain.exponentialRampToValueAtTime(0.0008, t + 0.075)
    ns.connect(hp)
    hp.connect(ng)
    ng.connect(dest)
    ns.start(t, (step * 0.23) % 1.2, 0.085)
  }
}

function trackUrlFor(id: BgmTrackId): string {
  const base = (typeof import.meta !== 'undefined' && (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL) || './'
  const norm = base.endsWith('/') ? base : `${base}/`
  return `${norm}audio/bgm/${id}.mp3`
}

class TavernAudioEngine {
  private ctx: AudioContext | null = null
  private masterGain: GainNode | null = null
  private musicGain: GainNode | null = null
  private ambienceGain: GainNode | null = null
  private noiseBuf: AudioBuffer | null = null

  private crowdNodes: { src: AudioBufferSourceNode; gain: GainNode; lfo: OscillatorNode }[] = []
  private fireNode: AudioBufferSourceNode | null = null

  // 多曲目無縫快取與平滑漸變軌道管理
  private bufferCache = new Map<BgmTrackId, AudioBuffer>()
  private loadingPromises = new Map<BgmTrackId, Promise<AudioBuffer | null>>()
  private activeTrack: ActiveTrackSlot | null = null
  private fadingTracks = new Set<ActiveTrackSlot>()
  private desiredTrack: BgmTrackId = 'tavern_central'
  private transitionToken = 0
  private fallbackSynthBuf: AudioBuffer | null = null
  private diceJigBuf: AudioBuffer | null = null
  private diceOverrideActive = false
  private savedTrackBeforeDice: BgmTrackId = 'rest'

  private ambTimer: number | null = null
  private lifecycleBound = false
  private unlockBound = false

  private state: TavernAudioState = {
    muted: this.loadInitialMuted(),
    started: false,
    musicEnabled: true,
    ambienceEnabled: true,
    trackId: 'tavern_central',
    trackName: BGM_TRACK_LABELS.tavern_central,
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

  private onVisibilityChange = () => {
    if (typeof document === 'undefined' || !this.ctx) return
    if (!document.hidden && !this.state.muted) {
      if (this.ctx.state !== 'running') {
        void this.ctx.resume().catch(() => {})
      }
      this.applyGains()
    }
  }

  private onUnlockGesture = () => {
    if (!this.ctx || this.state.muted) return
    if (this.ctx.state !== 'running') {
      void this.ctx.resume().then(() => {
        if (this.ctx?.state === 'running') this.unbindUnlockListeners()
      }).catch(() => {})
    } else {
      this.unbindUnlockListeners()
    }
  }

  private bindLifecycleListeners() {
    if (this.lifecycleBound || typeof document === 'undefined') return
    this.lifecycleBound = true
    document.addEventListener('visibilitychange', this.onVisibilityChange)
  }

  private bindUnlockListeners() {
    if (this.unlockBound || typeof window === 'undefined') return
    this.unlockBound = true
    window.addEventListener('pointerdown', this.onUnlockGesture, { passive: true })
    window.addEventListener('keydown', this.onUnlockGesture, { passive: true })
    window.addEventListener('touchend', this.onUnlockGesture, { passive: true })
  }

  private unbindUnlockListeners() {
    if (!this.unlockBound || typeof window === 'undefined') return
    this.unlockBound = false
    window.removeEventListener('pointerdown', this.onUnlockGesture)
    window.removeEventListener('keydown', this.onUnlockGesture)
    window.removeEventListener('touchend', this.onUnlockGesture)
  }

  /** 在使用者首次互動（點擊／拖曳）或主動開啟音效時喚醒 AudioContext */
  ensureStarted() {
    if (typeof window === 'undefined') return
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return

    this.bindLifecycleListeners()

    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = new AC()
      this.masterGain = this.ctx.createGain()
      this.masterGain.gain.value = this.state.muted ? 0 : 0.78

      // 音樂匯流排直接進主音量（保留 MP3 預混母帶完整高頻與立體聲空間感）
      this.musicGain = this.ctx.createGain()
      this.musicGain.gain.value = this.state.musicEnabled ? 0.52 : 0
      this.musicGain.connect(this.masterGain)

      // 環境氛圍匯流排套溫暖木質低通濾波
      const roomTone = this.ctx.createBiquadFilter()
      roomTone.type = 'lowpass'
      roomTone.frequency.value = 3400
      roomTone.Q.value = 0.6
      this.ambienceGain = this.ctx.createGain()
      this.ambienceGain.gain.value = this.targetAmbienceGain()
      this.ambienceGain.connect(roomTone)
      roomTone.connect(this.masterGain)

      this.masterGain.connect(this.ctx.destination)

      this.ctx.onstatechange = () => {
        if (!this.ctx) return
        if (this.ctx.state === 'running') {
          this.unbindUnlockListeners()
        } else if (this.ctx.state === 'suspended' && !this.state.muted) {
          this.bindUnlockListeners()
        }
      }

      this.noiseBuf = buildPinkNoiseBuffer(this.ctx, 4)
      this.startAmbienceBeds()
      this.startAmbienceEvents()
      void this.transitionToTrack(this.desiredTrack, 1.2)
    }

    if (this.ctx.state === 'suspended') {
      this.bindUnlockListeners()
      void this.ctx.resume().catch(() => {})
    }
    if (!this.state.started) {
      this.state.started = true
      this.notify()
    }
  }

  /** 依當前情境／地區自動平滑漸變切換配樂（不生硬中斷，同曲目不重複重播） */
  setScene(scene: BgmSceneContext, fadeSec?: number) {
    const nextId = resolveBgmTrack(scene)
    if (this.diceOverrideActive) {
      this.savedTrackBeforeDice = nextId
      return
    }
    this.setTrack(nextId, fadeSec)
  }

  /** 進入／離開長休木桌骰子局時平滑切入／淡出歡快樂器舞曲，離桌自動恢復原場景配樂 */
  setDiceGameActive(active: boolean) {
    if (active === this.diceOverrideActive) return
    this.diceOverrideActive = active
    if (active) {
      this.savedTrackBeforeDice = this.desiredTrack === 'dice_tavern' ? 'rest' : this.desiredTrack
      if (!this.state.muted) this.ensureStarted()
      this.setTrack('dice_tavern', 1.0)
    } else {
      this.setTrack(this.savedTrackBeforeDice || 'rest', 1.4)
    }
  }

  /** 指定切換到某一首 BGM，並以平滑漸變交叉淡入淡出 */
  setTrack(trackId: BgmTrackId, fadeSec?: number) {
    const changed = this.desiredTrack !== trackId
    this.desiredTrack = trackId
    if (this.state.trackId !== trackId) {
      this.state.trackId = trackId
      this.state.trackName = BGM_TRACK_LABELS[trackId]
      this.notify()
    }
    // 依據目標曲目類型自動平滑調節酒館環境音（戰鬥／旅行隱去酒館喧鬧、長休柔化、日常恢復）
    this.applyGains(0.6)

    if (!this.ctx || this.ctx.state === 'closed') return
    if (!changed && this.activeTrack?.id === trackId) return
    const dur = fadeSec ?? (trackId === 'combat' || trackId === 'combat_boss' ? 1.1 : 2.2)
    void this.transitionToTrack(trackId, dur)
  }

  private targetAmbienceGain(): number {
    if (!this.state.ambienceEnabled) return 0
    if (this.desiredTrack === 'combat' || this.desiredTrack === 'combat_boss' || this.desiredTrack === 'travel') return 0
    if (this.desiredTrack === 'rest') return 0.24
    return 0.48
  }

  toggleMute() {
    this.state.muted = !this.state.muted
    this.saveMuted()
    if (!this.state.muted) this.ensureStarted()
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

  private applyGains(timeConst = 0.08) {
    if (!this.ctx || !this.masterGain || !this.musicGain || !this.ambienceGain) return
    const now = this.ctx.currentTime
    this.masterGain.gain.setTargetAtTime(this.state.muted ? 0 : 0.78, now, 0.08)
    this.musicGain.gain.setTargetAtTime(this.state.musicEnabled ? 0.52 : 0, now, 0.08)
    this.ambienceGain.gain.setTargetAtTime(this.targetAmbienceGain(), now, timeConst)
  }

  /** 載入並解碼指定曲目 MP3（內建快取與併發去重，失敗時自動降級至離屏預渲染合成緩衝） */
  private async loadTrackBuffer(id: BgmTrackId): Promise<AudioBuffer | null> {
    if (!this.ctx) return null
    const cached = this.bufferCache.get(id)
    if (cached) return cached

    const existing = this.loadingPromises.get(id)
    if (existing) return existing

    const ctxRef = this.ctx
    const promise = (async () => {
      if (id === 'dice_tavern') {
        const rendered = await this.renderDiceJigBuffer(ctxRef)
        if (rendered) {
          this.bufferCache.set(id, rendered)
          return rendered
        }
        return this.renderFallbackSynthBuffer(ctxRef)
      }
      try {
        if (typeof fetch === 'function') {
          const res = await fetch(trackUrlFor(id))
          if (res.ok) {
            const arr = await res.arrayBuffer()
            if (!this.ctx || this.ctx !== ctxRef) return null
            const decoded = await ctxRef.decodeAudioData(arr.slice(0))
            this.bufferCache.set(id, decoded)
            return decoded
          }
        }
      } catch {
        // 離線測試或環境不支援 fetch 時，下方自動降級至離屏預渲染合成曲
      }
      return this.renderFallbackSynthBuffer(ctxRef)
    })()

    this.loadingPromises.set(id, promise)
    try {
      return await promise
    } finally {
      this.loadingPromises.delete(id)
    }
  }

  private async renderDiceJigBuffer(ctxRef: AudioContext): Promise<AudioBuffer | null> {
    if (this.diceJigBuf) return this.diceJigBuf
    const OfflineAC = typeof window !== 'undefined'
      ? (window.OfflineAudioContext || (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext)
      : undefined
    if (!OfflineAC) return null
    try {
      const sr = Math.min(44100, ctxRef.sampleRate || 44100)
      const loopSec = DICE_JIG_BARS.length * 6 * DICE_JIG_STEP
      const loopFrames = Math.round(loopSec * sr)
      const offline = new OfflineAC(2, loopFrames, sr)
      const noise = buildPinkNoiseBuffer(offline, 1.8)
      const master = offline.createGain()
      master.gain.value = 0.88
      master.connect(offline.destination)
      for (let b = 0; b < DICE_JIG_BARS.length; b++) {
        const bar = DICE_JIG_BARS[b]!
        for (let s = 0; s < 6; s++) {
          scheduleDiceJigStep(offline, master, noise, bar, s, (b * 6 + s) * DICE_JIG_STEP)
        }
      }
      const rendered = await offline.startRendering()
      this.diceJigBuf = rendered
      return rendered
    } catch {
      return null
    }
  }

  private async renderFallbackSynthBuffer(ctxRef: AudioContext): Promise<AudioBuffer | null> {
    if (this.fallbackSynthBuf) return this.fallbackSynthBuf
    const OfflineAC = typeof window !== 'undefined'
      ? (window.OfflineAudioContext || (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext)
      : undefined
    if (!OfflineAC) return null
    try {
      const sr = Math.min(44100, ctxRef.sampleRate || 44100)
      const loopSec = BARS.length * 6 * STEP_SEC
      const loopFrames = Math.round(loopSec * sr)
      const offline = new OfflineAC(2, loopFrames, sr)
      for (let b = 0; b < BARS.length; b++) {
        const bar = BARS[b]!
        for (let s = 0; s < 6; s++) {
          scheduleFallbackStep(offline, offline.destination, bar, s, (b * 6 + s) * STEP_SEC)
        }
      }
      const rendered = await offline.startRendering()
      this.fallbackSynthBuf = rendered
      return rendered
    } catch {
      return null
    }
  }

  private stopSlotImmediately(slot: ActiveTrackSlot) {
    if (slot.cleanupTimer != null) {
      clearTimeout(slot.cleanupTimer)
      slot.cleanupTimer = null
    }
    try {
      slot.src.stop()
    } catch {
      // ignore
    }
    try {
      slot.src.disconnect()
      slot.gain.disconnect()
    } catch {
      // ignore
    }
    this.fadingTracks.delete(slot)
  }

  /** 等功率平滑淡入／淡出排程（避免交叉切換中間音量塌陷與瞬時咔嗒聲） */
  private scheduleEqualPowerFade(gParam: AudioParam, from: number, to: number, startTime: number, dur: number, mode: 'in' | 'out') {
    const anyParam = gParam as AudioParam & { cancelAndHoldAtTime?: (t: number) => void }
    if (typeof anyParam.cancelAndHoldAtTime === 'function') {
      try { anyParam.cancelAndHoldAtTime(startTime) } catch { /* ignore */ }
    }
    if (typeof gParam.cancelScheduledValues === 'function') {
      gParam.cancelScheduledValues(startTime)
    }
    if (typeof gParam.setValueCurveAtTime === 'function') {
      const steps = 32
      const curve = new Float32Array(steps)
      for (let i = 0; i < steps; i++) {
        const p = i / (steps - 1)
        const w = mode === 'in' ? Math.sin(p * Math.PI * 0.5) : Math.cos(p * Math.PI * 0.5)
        curve[i] = Math.max(0.0001, mode === 'in' ? from + (to - from) * w : to + (from - to) * w)
      }
      gParam.setValueAtTime(Math.max(0.0001, from), startTime)
      gParam.setValueCurveAtTime(curve, startTime, dur)
    } else {
      gParam.setValueAtTime(Math.max(0.0001, from), startTime)
      gParam.linearRampToValueAtTime(Math.max(0.0001, to), startTime + dur)
    }
  }

  /** 核心等功率平滑交叉漸變（Equal-Power Crossfade）：舊軌平滑淡出並回收、新軌同步淡入，完全不生硬切換 */
  private async transitionToTrack(trackId: BgmTrackId, fadeSec: number) {
    if (!this.ctx || !this.musicGain) return
    const token = ++this.transitionToken
    const ctxRef = this.ctx
    const buf = await this.loadTrackBuffer(trackId)
    // 若載入期間已切換其他曲目或引擎已關閉，放棄過時任務
    if (!buf || token !== this.transitionToken || !this.ctx || this.ctx !== ctxRef || !this.musicGain) return
    if (this.activeTrack?.id === trackId) return

    const now = this.ctx.currentTime
    const dur = Math.max(0.15, fadeSec)

    // 1. 讓目前所有播放中／淡出中的舊軌道從當前音量依等功率曲線平滑淡出至 0，結束後自動 stop + disconnect
    const toFade: ActiveTrackSlot[] = []
    if (this.activeTrack) {
      toFade.push(this.activeTrack)
      this.activeTrack = null
    }
    for (const s of this.fadingTracks) toFade.push(s)

    for (const old of toFade) {
      if (old.cleanupTimer != null) {
        clearTimeout(old.cleanupTimer)
        old.cleanupTimer = null
      }
      const gParam = old.gain.gain
      const curVal = Math.max(0.0001, gParam.value)
      this.scheduleEqualPowerFade(gParam, curVal, 0.0001, now, dur, 'out')
      this.fadingTracks.add(old)
      old.cleanupTimer = window.setTimeout(() => {
        this.stopSlotImmediately(old)
      }, Math.ceil((dur + 0.15) * 1000))
    }

    // 2. 掛載新軌道，以等功率曲線從 0 -> 1 平滑淡入並開啟硬體無縫 loop
    const src = this.ctx.createBufferSource()
    src.buffer = buf
    src.loop = true
    const gain = this.ctx.createGain()
    this.scheduleEqualPowerFade(gain.gain, 0.0001, 1.0, now, dur, 'in')
    src.connect(gain)
    gain.connect(this.musicGain)
    src.start(now + 0.01)

    this.activeTrack = { id: trackId, src, gain, cleanupTimer: null }
  }

  /** 持續底層氛圍音：壁爐暖火低鳴 + 滿座酒客共振交談喧鬧層 */
  private startAmbienceBeds() {
    if (!this.ctx || !this.ambienceGain || !this.noiseBuf) return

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

  /** 酒館即時動態事件音效（僅在日常與長休時播壁爐聲，戰鬥與旅行不打擾） */
  private startAmbienceEvents() {
    const tick = () => {
      const nextDelay = 1200 + Math.random() * 2200
      this.ambTimer = window.setTimeout(() => {
        const visible = typeof document === 'undefined' || !document.hidden
        const inCombatOrTravel = this.desiredTrack === 'combat' || this.desiredTrack === 'combat_boss' || this.desiredTrack === 'travel'
        if (visible && !inCombatOrTravel && this.ctx && this.ctx.state === 'running' && !this.state.muted && this.state.ambienceEnabled) {
          if (this.desiredTrack === 'rest') {
            // 長休只保留溫馨的壁爐木柴噼啪聲
            if (Math.random() < 0.65) this.playFireCrackle()
          } else {
            const r = Math.random()
            if (r < 0.34) this.playFireCrackle()
            else if (r < 0.58) this.playMugClinkAndDrink()
            else if (r < 0.84) this.playDrunkShoutOrLaugh()
            else this.playPourAleAndSlam()
          }
        }
        tick()
      }, nextDelay)
    }
    tick()
  }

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
      cleanupOnEnded(src, [src, bp, g, pan])
    }
  }

  private playMugClinkAndDrink() {
    if (!this.ctx || !this.ambienceGain) return
    const now = this.ctx.currentTime
    const pan = this.ctx.createStereoPanner()
    pan.pan.value = (Math.random() - 0.5) * 1.4
    pan.connect(this.ambienceGain)

    const base = 1650 + Math.random() * 550
    const allNodes: AudioNode[] = [pan]
    let lastOsc: OscillatorNode | null = null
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
      allNodes.push(osc, g)
      lastOsc = osc
    }
    if (lastOsc) cleanupOnEnded(lastOsc, allNodes)
  }

  private playPourAleAndSlam() {
    if (!this.ctx || !this.ambienceGain || !this.noiseBuf) return
    const now = this.ctx.currentTime
    const pan = this.ctx.createStereoPanner()
    pan.pan.value = -0.65 + Math.random() * 0.5
    pan.connect(this.ambienceGain)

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
    cleanupOnEnded(thud, [src, bp, g, thud, tg, pan])
  }

  private playDrunkShoutOrLaugh() {
    if (!this.ctx || !this.ambienceGain) return
    const now = this.ctx.currentTime
    const pan = this.ctx.createStereoPanner()
    pan.pan.value = (Math.random() > 0.5 ? 1 : -1) * (0.35 + Math.random() * 0.55)
    pan.connect(this.ambienceGain)

    const isLaugh = Math.random() > 0.45
    const syllables = isLaugh ? (3 + Math.floor(Math.random() * 3)) : (2 + Math.floor(Math.random() * 3))
    const basePitch = 98 + Math.random() * 68
    const allNodes: AudioNode[] = [pan]
    let lastOsc: OscillatorNode | null = null

    for (let i = 0; i < syllables; i++) {
      const t = now + i * (isLaugh ? 0.145 : 0.19)
      const dur = isLaugh ? 0.11 : 0.16 + Math.random() * 0.07

      const osc = this.ctx.createOscillator()
      osc.type = 'sawtooth'
      const p0 = isLaugh ? basePitch * (1.28 - i * 0.06) : basePitch * (1.05 + (i === 0 ? 0.22 : (Math.random() - 0.3) * 0.25))
      osc.frequency.setValueAtTime(p0, t)
      osc.frequency.exponentialRampToValueAtTime(p0 * (isLaugh ? 0.84 : 0.9), t + dur)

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
      allNodes.push(osc, f1, f2, g)
      lastOsc = osc
    }
    if (lastOsc) cleanupOnEnded(lastOsc, allNodes)
  }

  playChainHoist(up: boolean) {
    if (this.state.muted || !this.ctx || this.ctx.state !== 'running' || !this.masterGain) return
    const now = this.ctx.currentTime
    const links = up ? 8 : 7
    for (let i = 0; i < links; i++) {
      const t = now + i * (up ? 0.068 : 0.072) + (i % 2) * 0.012
      const pitch = up ? 1450 + i * 85 : 2100 - i * 95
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
      cleanupOnEnded(osc, [osc, osc2, bp, g])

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
        cleanupOnEnded(src, [src, hp, ng])
      }
    }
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
    cleanupOnEnded(sub, [sub, sg])
  }

  playTableShutter(closing: boolean) {
    if (this.state.muted) return
    this.ensureStarted()
    if (!this.ctx || !this.masterGain) return
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {})

    const now = this.ctx.currentTime + 0.015
    const dur = 0.44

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
    cleanupOnEnded(noise, [noise, bp, ng])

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
    cleanupOnEnded(osc, [osc, og])
  }

  dispose() {
    if (this.ambTimer != null) clearTimeout(this.ambTimer)
    this.ambTimer = null
    this.transitionToken++
    if (this.lifecycleBound && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibilityChange)
      this.lifecycleBound = false
    }
    this.unbindUnlockListeners()

    if (this.activeTrack) {
      this.stopSlotImmediately(this.activeTrack)
      this.activeTrack = null
    }
    for (const s of [...this.fadingTracks]) this.stopSlotImmediately(s)
    this.fadingTracks.clear()

    try {
      this.fireNode?.stop()
      this.fireNode?.disconnect()
      for (const n of this.crowdNodes) {
        n.src.stop()
        n.src.disconnect()
        n.lfo.stop()
        n.lfo.disconnect()
      }
      if (this.ctx) {
        this.ctx.onstatechange = null
        void this.ctx.close()
      }
    } catch {
      // ignore
    }
    this.bufferCache.clear()
    this.loadingPromises.clear()
    this.fallbackSynthBuf = null
    this.crowdNodes = []
    this.fireNode = null
    this.ctx = null
    this.masterGain = null
    this.musicGain = null
    this.ambienceGain = null
    this.state.started = false
  }
}

export const tavernAudio = new TavernAudioEngine()

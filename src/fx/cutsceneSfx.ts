// 序章與 Galgame 過場合成音效引擎（純 Web Audio API，零外部音檔依賴）
// 遵守全局 fxOn() 開關；在單元測試或無音訊環境安全靜默跳過。

import { fxOn } from './fx'

export type CutsceneSfxKind =
  | 'door_kick'
  | 'splash'
  | 'door_slam'
  | 'sword_draw'
  | 'thud'
  | 'rope_bind'
  | 'roar'
  | 'rumble'
  | 'torch_ignite'
  | 'footstep'
  | 'chime'
  | 'tension'

let audioCtx: AudioContext | null = null

function getCtx(): AudioContext | null {
  if (!fxOn()) return null
  if (typeof window === 'undefined') return null
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  if (!audioCtx) {
    try {
      audioCtx = new Ctor()
    } catch {
      return null
    }
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {})
  }
  return audioCtx
}

function makeNoise(ac: AudioContext, dur: number): AudioBuffer {
  const len = Math.max(1, Math.floor(ac.sampleRate * dur))
  const buf = ac.createBuffer(1, len, ac.sampleRate)
  const data = buf.getChannelData(0)
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1
  return buf
}

function playTone(
  ac: AudioContext,
  type: OscillatorType,
  f0: number,
  f1: number,
  dur: number,
  vol = 0.16,
  delay = 0,
) {
  const t = ac.currentTime + delay
  const osc = ac.createOscillator()
  const gain = ac.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(Math.max(20, f0), t)
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur)
  gain.gain.setValueAtTime(0.0001, t)
  gain.gain.linearRampToValueAtTime(vol, t + Math.min(0.015, dur * 0.2))
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  osc.connect(gain)
  gain.connect(ac.destination)
  osc.start(t)
  osc.stop(t + dur + 0.02)
}

function playFilteredNoise(
  ac: AudioContext,
  dur: number,
  filterType: BiquadFilterType,
  freq0: number,
  freq1: number,
  vol = 0.16,
  delay = 0,
  q = 1.2,
) {
  const t = ac.currentTime + delay
  const src = ac.createBufferSource()
  src.buffer = makeNoise(ac, dur)
  const filter = ac.createBiquadFilter()
  filter.type = filterType
  filter.Q.setValueAtTime(q, t)
  filter.frequency.setValueAtTime(Math.max(40, freq0), t)
  filter.frequency.exponentialRampToValueAtTime(Math.max(40, freq1), t + dur)
  const gain = ac.createGain()
  gain.gain.setValueAtTime(0.0001, t)
  gain.gain.linearRampToValueAtTime(vol, t + Math.min(0.02, dur * 0.2))
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  src.connect(filter)
  filter.connect(gain)
  gain.connect(ac.destination)
  src.start(t)
  src.stop(t + dur + 0.02)
}

export function playCutsceneSfx(kind: CutsceneSfxKind): void {
  const ac = getCtx()
  if (!ac) return
  try {
    switch (kind) {
      case 'door_kick':
        // 厚重木門被踹開轟響：低頻重擊 + 木板震裂噪聲
        playTone(ac, 'triangle', 120, 34, 0.28, 0.34, 0)
        playTone(ac, 'sawtooth', 78, 28, 0.22, 0.16, 0.01)
        playFilteredNoise(ac, 0.32, 'bandpass', 620, 180, 0.26, 0.01, 0.9)
        playFilteredNoise(ac, 0.14, 'highpass', 1400, 700, 0.1, 0.05, 1)
        break
      case 'splash':
        // 水桶翻倒潑濺
        playTone(ac, 'sine', 160, 52, 0.14, 0.18, 0)
        playFilteredNoise(ac, 0.42, 'bandpass', 1800, 420, 0.2, 0.04, 1.5)
        playFilteredNoise(ac, 0.28, 'highpass', 2400, 900, 0.12, 0.1, 1.2)
        break
      case 'door_slam':
        // 摔門重響
        playTone(ac, 'triangle', 105, 30, 0.24, 0.3, 0)
        playFilteredNoise(ac, 0.22, 'lowpass', 720, 140, 0.22, 0, 1)
        break
      case 'sword_draw':
        // 劍刃出鞘金屬錚鳴
        playFilteredNoise(ac, 0.26, 'bandpass', 2600, 5200, 0.14, 0, 4.5)
        playTone(ac, 'sine', 1680, 2950, 0.22, 0.1, 0.03)
        playTone(ac, 'triangle', 2450, 3600, 0.18, 0.07, 0.05)
        break
      case 'thud':
        // 悶響撞擊／跪地／槍柄砸落
        playTone(ac, 'sine', 110, 36, 0.22, 0.32, 0)
        playFilteredNoise(ac, 0.16, 'lowpass', 420, 110, 0.2, 0, 0.8)
        break
      case 'rope_bind':
        // 麻繩勒緊摩擦
        playFilteredNoise(ac, 0.18, 'bandpass', 950, 520, 0.15, 0, 2.2)
        playFilteredNoise(ac, 0.2, 'bandpass', 1150, 600, 0.14, 0.14, 2.4)
        break
      case 'roar':
        // 黑龍／洞窟巨魔低沉咆哮
        playTone(ac, 'sawtooth', 145, 52, 0.72, 0.22, 0)
        playTone(ac, 'triangle', 98, 38, 0.76, 0.24, 0.03)
        playFilteredNoise(ac, 0.68, 'bandpass', 580, 180, 0.22, 0.04, 1.1)
        break
      case 'rumble':
        // 落石塌方地震隆隆聲
        playTone(ac, 'sine', 68, 28, 0.85, 0.28, 0)
        playFilteredNoise(ac, 0.9, 'lowpass', 320, 95, 0.28, 0, 0.7)
        playFilteredNoise(ac, 0.45, 'bandpass', 900, 260, 0.14, 0.18, 1.1)
        break
      case 'torch_ignite':
        // 火摺子擦亮＋火把轟然點燃噼啪聲
        playFilteredNoise(ac, 0.12, 'highpass', 3200, 1800, 0.1, 0, 2)
        playFilteredNoise(ac, 0.48, 'bandpass', 480, 1350, 0.24, 0.08, 1.1)
        playTone(ac, 'triangle', 160, 68, 0.26, 0.16, 0.09)
        playFilteredNoise(ac, 0.18, 'highpass', 2600, 4200, 0.08, 0.28, 2.2)
        break
      case 'footstep':
        // 潮濕石地沉重腳步
        playTone(ac, 'sine', 95, 42, 0.11, 0.16, 0)
        playFilteredNoise(ac, 0.09, 'lowpass', 520, 180, 0.12, 0, 1)
        break
      case 'chime':
        // 清脆提示／獲得物品／便簽展開
        playTone(ac, 'sine', 587.33, 587.33, 0.22, 0.11, 0)
        playTone(ac, 'sine', 880, 880, 0.34, 0.11, 0.09)
        break
      case 'tension':
        // 震驚／懸疑低音重錘
        playTone(ac, 'sawtooth', 92, 44, 0.48, 0.2, 0)
        playTone(ac, 'sine', 62, 32, 0.56, 0.26, 0)
        playFilteredNoise(ac, 0.22, 'lowpass', 380, 120, 0.14, 0, 1)
        break
    }
  } catch {
    // 靜默忽略瀏覽器音訊策略錯誤
  }
}

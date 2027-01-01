// 戰鬥合成音效引擎（純 Web Audio API，零外部音檔依賴，支援所有武器／元素／法術／骰子／位移音效）。
// 在無音訊環境（如單元測試 jsdom）或特效關閉時安全靜音跳過。

import { fxOn } from './fx'
import { resolveSubclassVfx } from './subclassVfxCatalog'

let audioCtx: AudioContext | null = null
let masterBus: AudioNode | null = null
let cachedNoiseBuf: { ac: AudioContext; buf: AudioBuffer } | null = null

function ctx(): AudioContext | null {
  if (!fxOn()) return null
  if (typeof window === 'undefined') return null
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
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

/** 輕量防削波總線，避免多顆 3D 骰子齊落互撞時破音 */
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

function sharedNoise(ac: AudioContext): AudioBuffer {
  if (cachedNoiseBuf && cachedNoiseBuf.ac === ac) return cachedNoiseBuf.buf
  const dur = 0.25
  const len = Math.max(1, Math.floor(ac.sampleRate * dur))
  const buf = ac.createBuffer(1, len, ac.sampleRate)
  const data = buf.getChannelData(0)
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1
  cachedNoiseBuf = { ac, buf }
  return buf
}

function connectPanned(ac: AudioContext, node: AudioNode, pan = 0) {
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

function noiseBuffer(ac: AudioContext, dur: number): AudioBuffer {
  const len = Math.max(1, Math.floor(ac.sampleRate * dur))
  const buf = ac.createBuffer(1, len, ac.sampleRate)
  const data = buf.getChannelData(0)
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1
  return buf
}

function tone(
  ac: AudioContext,
  type: OscillatorType,
  f0: number,
  f1: number,
  dur: number,
  vol = 0.14,
  delay = 0,
) {
  const t = ac.currentTime + delay
  const osc = ac.createOscillator()
  const gain = ac.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(Math.max(20, f0), t)
  if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur)
  gain.gain.setValueAtTime(0.0001, t)
  gain.gain.linearRampToValueAtTime(vol, t + 0.012)
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  osc.connect(gain)
  gain.connect(ac.destination)
  osc.start(t)
  osc.stop(t + dur + 0.02)
}

function noise(
  ac: AudioContext,
  dur: number,
  filterType: BiquadFilterType,
  freq0: number,
  freq1: number,
  vol = 0.14,
  delay = 0,
) {
  const t = ac.currentTime + delay
  const src = ac.createBufferSource()
  src.buffer = noiseBuffer(ac, dur)
  const flt = ac.createBiquadFilter()
  flt.type = filterType
  flt.frequency.setValueAtTime(freq0, t)
  if (freq1 !== freq0) flt.frequency.exponentialRampToValueAtTime(Math.max(40, freq1), t + dur)
  const gain = ac.createGain()
  gain.gain.setValueAtTime(0.0001, t)
  gain.gain.linearRampToValueAtTime(vol, t + 0.01)
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  src.connect(flt)
  flt.connect(gain)
  gain.connect(ac.destination)
  src.start(t)
  src.stop(t + dur + 0.02)
}

/** D20 骰子滾動音效（一連串清脆木桌彈跳聲；evade 音色略高更靈動，方便聽覺區分攻防兩顆骰） */
export function playDiceRoll(speed: 1 | 2 = 1, variant: 'hit' | 'evade' = 'hit') {
  const ac = ctx()
  if (!ac) return
  const taps = speed === 1 ? [0, 0.08, 0.165, 0.255, 0.355, 0.46, 0.56] : [0, 0.055, 0.115, 0.18, 0.25]
  const baseF = variant === 'evade' ? 680 : 510
  const noiseF = variant === 'evade' ? 2350 : 1750
  taps.forEach((d, i) => {
    const f = baseF + (i % 3) * 135 + Math.random() * 85
    tone(ac, 'triangle', f, f * 0.66, 0.042, 0.088, d)
    noise(ac, 0.028, 'bandpass', noiseF, noiseF * 0.5, 0.048, d)
  })
}

/** 雙骰對抗中，第一顆「命中骰」先定格時的俐落落桌輕扣音 */
export function playDiceStepLand(kind: 'hit' | 'critical' | 'fumble' = 'hit') {
  const ac = ctx()
  if (!ac) return
  if (kind === 'critical') {
    tone(ac, 'triangle', 660, 880, 0.14, 0.11, 0)
    noise(ac, 0.024, 'bandpass', 2400, 1200, 0.05, 0)
  } else if (kind === 'fumble') {
    tone(ac, 'sawtooth', 240, 150, 0.14, 0.08, 0)
  } else {
    tone(ac, 'triangle', 580, 390, 0.075, 0.095, 0)
    noise(ac, 0.024, 'bandpass', 1900, 950, 0.045, 0)
  }
}

/** D20 骰子定格結果音效 */
export function playDiceLand(result?: string) {
  const ac = ctx()
  if (!ac) return
  if (result === 'critical') {
    tone(ac, 'triangle', 523, 523, 0.22, 0.14, 0)
    tone(ac, 'triangle', 659, 659, 0.24, 0.14, 0.06)
    tone(ac, 'sine', 1046, 1046, 0.35, 0.16, 0.12)
  } else if (result === 'fumble') {
    tone(ac, 'sawtooth', 210, 115, 0.28, 0.11, 0)
    tone(ac, 'triangle', 150, 92, 0.3, 0.1, 0.08)
  } else if (result === 'fail') {
    // 閃避成功／失手：清脆短促的卸力滑音
    tone(ac, 'sine', 540, 360, 0.14, 0.095, 0)
    tone(ac, 'triangle', 420, 310, 0.12, 0.075, 0.05)
  } else {
    tone(ac, 'triangle', 660, 480, 0.09, 0.1, 0)
  }
}

export type DiceSoundMaterial =
  | 'wood'
  | 'crimson'
  | 'obsidian'
  | 'ivory'
  | 'amber_resin'
  | 'rosegold_metal'
  | 'prism_crystal'

const DICE_MAT_PROFILE: Record<DiceSoundMaterial, { woodMul: number; coreF1: number; coreF2: number; gleamF: number; gleamVol: number }> = {
  // 經典・緋紅鎏金：溫潤紮實，帶一絲金邊清亮
  wood: { woodMul: 1.44, coreF1: 480, coreF2: 1080, gleamF: 2300, gleamVol: 0.003 },
  crimson: { woodMul: 1.0, coreF1: 980, coreF2: 2050, gleamF: 3450, gleamVol: 0.032 },
  // 經典・黑曜鎏金：略厚重低沉，硬玉石感更強
  obsidian: { woodMul: 0.88, coreF1: 820, coreF2: 1760, gleamF: 2950, gleamVol: 0.026 },
  // 經典・月白聖玉：清透脆亮，骨玉象牙質感
  ivory: { woodMul: 1.12, coreF1: 1180, coreF2: 2520, gleamF: 4100, gleamVol: 0.036 },
  // 成就・烈焰琥珀流金樹脂：圓潤清亮的手工琥珀樹脂叩擊感
  amber_resin: { woodMul: 1.02, coreF1: 1020, coreF2: 2150, gleamF: 3500, gleamVol: 0.034 },
  // 成就・玫瑰金浮雕寶藍琺瑯：沉穩厚實金屬質感＋玫瑰金清脆叮噹泛音
  rosegold_metal: { woodMul: 0.84, coreF1: 790, coreF2: 1860, gleamF: 3920, gleamVol: 0.046 },
  // 成就・幻彩棱鏡水晶玻璃：剔透水晶玻璃清脆共鳴
  prism_crystal: { woodMul: 1.15, coreF1: 1280, coreF2: 2740, gleamF: 4650, gleamVol: 0.044 },
}

/** 3D 物理攻擊骰離手拋出音效（輕柔破風＋多骰掌中輕碰） */
export function playAttackDiceThrow(count = 1) {
  const ac = ctx()
  if (!ac) return
  const t = ac.currentTime
  // 短促掌風拋出聲
  const src = ac.createBufferSource()
  src.buffer = sharedNoise(ac)
  const flt = ac.createBiquadFilter()
  flt.type = 'bandpass'
  flt.Q.value = 1.4
  flt.frequency.setValueAtTime(520, t)
  flt.frequency.exponentialRampToValueAtTime(1450, t + 0.085)
  const gain = ac.createGain()
  const vol = Math.min(0.11, 0.065 + Math.min(count, 6) * 0.007)
  gain.gain.setValueAtTime(0.0001, t)
  gain.gain.linearRampToValueAtTime(vol, t + 0.022)
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.095)
  src.connect(flt)
  flt.connect(gain)
  connectPanned(ac, gain, 0)
  src.start(t, Math.random() * 0.08, 0.11)

  // 多顆齊投時先在空中輕輕擦碰 1～3 聲，像從手心或骰盅撒出
  const clinks = Math.min(3, Math.max(0, count - 1))
  for (let i = 0; i < clinks; i++) {
    const d = 0.015 + i * 0.024 + Math.random() * 0.012
    const f = 2200 + Math.random() * 900
    tone(ac, 'triangle', f, f * 0.72, 0.022, 0.032, d)
  }
}

/**
 * 3D 物理攻擊骰砸落／彈跳撞擊木桌的真實聲學建模：
 * 1) 低頻橡木桌面悶響（wood thump）
 * 2) 雙峰帶通硬質骰體咔哒（dice body knock）
 * 3) 輕微材質稜角高頻瞬態（rim click）
 */
export function playAttackDiceTableHit(intensity: number, material: DiceSoundMaterial = 'obsidian', pan = 0) {
  const ac = ctx()
  if (!ac) return
  const lvl = Math.max(0.08, Math.min(1, intensity))
  const prof = DICE_MAT_PROFILE[material]
  const jitter = 0.92 + Math.random() * 0.16
  const t = ac.currentTime

  // 1. 木桌低頻共鳴悶響（重摔更沉、輕彈更快收）
  const thumpOsc = ac.createOscillator()
  const thumpGain = ac.createGain()
  thumpOsc.type = 'triangle'
  const fStart = (145 + lvl * 55) * prof.woodMul * jitter
  thumpOsc.frequency.setValueAtTime(fStart, t)
  thumpOsc.frequency.exponentialRampToValueAtTime(Math.max(48, fStart * 0.42), t + 0.048)
  thumpGain.gain.setValueAtTime(0.0001, t)
  thumpGain.gain.linearRampToValueAtTime(0.18 * lvl, t + 0.003)
  thumpGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.042 + lvl * 0.028)
  thumpOsc.connect(thumpGain)
  connectPanned(ac, thumpGain, pan)
  thumpOsc.start(t)
  thumpOsc.stop(t + 0.085)

  // 2. 實心骰體撞擊中頻主共振（帶通白噪短瞬態）
  const noiseSrc = ac.createBufferSource()
  noiseSrc.buffer = sharedNoise(ac)
  const bp1 = ac.createBiquadFilter()
  bp1.type = 'bandpass'
  bp1.frequency.setValueAtTime(prof.coreF1 * jitter, t)
  bp1.Q.value = 4.6
  const g1 = ac.createGain()
  g1.gain.setValueAtTime(0.0001, t)
  g1.gain.linearRampToValueAtTime(0.24 * lvl, t + 0.002)
  g1.gain.exponentialRampToValueAtTime(0.0001, t + 0.018 + lvl * 0.018)
  noiseSrc.connect(bp1)
  bp1.connect(g1)
  connectPanned(ac, g1, pan)

  // 3. 第二共振峰（硬質多面體稜角清脆敲擊感）
  const bp2 = ac.createBiquadFilter()
  bp2.type = 'bandpass'
  bp2.frequency.setValueAtTime(prof.coreF2 * jitter, t)
  bp2.Q.value = 6.2
  const g2 = ac.createGain()
  g2.gain.setValueAtTime(0.0001, t)
  g2.gain.linearRampToValueAtTime(0.17 * lvl, t + 0.0018)
  g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.012 + lvl * 0.012)
  noiseSrc.connect(bp2)
  bp2.connect(g2)
  connectPanned(ac, g2, pan)
  noiseSrc.start(t, Math.random() * 0.14, 0.05)

  // 4. 材質細微高頻光澤（高強度砸落時才輕輕帶出）
  if (lvl > 0.25) {
    const rimOsc = ac.createOscillator()
    const rimGain = ac.createGain()
    rimOsc.type = 'sine'
    rimOsc.frequency.setValueAtTime(prof.gleamF * jitter, t)
    rimOsc.frequency.exponentialRampToValueAtTime(prof.gleamF * 0.72 * jitter, t + 0.018)
    rimGain.gain.setValueAtTime(0.0001, t)
    rimGain.gain.linearRampToValueAtTime(prof.gleamVol * lvl, t + 0.0015)
    rimGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.02)
    rimOsc.connect(rimGain)
    connectPanned(ac, rimGain, pan)
    rimOsc.start(t)
    rimOsc.stop(t + 0.025)
  }
}

/** 3D 骰子貼著桌面翻滾時的輕巧稜邊磕碰聲（速度越慢越輕柔） */
export function playAttackDiceRollTick(intensity: number, material: DiceSoundMaterial = 'obsidian', pan = 0) {
  const ac = ctx()
  if (!ac) return
  const lvl = Math.max(0.06, Math.min(0.85, intensity))
  const prof = DICE_MAT_PROFILE[material]
  const jitter = 0.88 + Math.random() * 0.24
  const t = ac.currentTime

  // 輕巧木桌微震
  const osc = ac.createOscillator()
  const og = ac.createGain()
  osc.type = 'triangle'
  const f = (195 + lvl * 75) * prof.woodMul * jitter
  osc.frequency.setValueAtTime(f, t)
  osc.frequency.exponentialRampToValueAtTime(Math.max(70, f * 0.52), t + 0.024)
  og.gain.setValueAtTime(0.0001, t)
  og.gain.linearRampToValueAtTime(0.075 * lvl, t + 0.002)
  og.gain.exponentialRampToValueAtTime(0.0001, t + 0.026)
  osc.connect(og)
  connectPanned(ac, og, pan)
  osc.start(t)
  osc.stop(t + 0.032)

  // 短促骰稜翻面「嗒」聲
  const src = ac.createBufferSource()
  src.buffer = sharedNoise(ac)
  const bp = ac.createBiquadFilter()
  bp.type = 'bandpass'
  bp.frequency.setValueAtTime((prof.coreF1 * 1.15) * jitter, t)
  bp.Q.value = 5.5
  const ng = ac.createGain()
  ng.gain.setValueAtTime(0.0001, t)
  ng.gain.linearRampToValueAtTime(0.115 * lvl, t + 0.0018)
  ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.015)
  src.connect(bp)
  bp.connect(ng)
  connectPanned(ac, ng, pan)
  src.start(t, Math.random() * 0.15, 0.024)
}

/** 多顆 3D 骰子彼此碰撞的清脆硬質「咔嚓」互碰聲 */
export function playAttackDiceClack(intensity: number, pan = 0) {
  const ac = ctx()
  if (!ac) return
  const lvl = Math.max(0.1, Math.min(1, intensity))
  const jitter = 0.9 + Math.random() * 0.22
  const t = ac.currentTime

  // 高頻硬質雙體互撞瞬態
  const src = ac.createBufferSource()
  src.buffer = sharedNoise(ac)
  const bp = ac.createBiquadFilter()
  bp.type = 'bandpass'
  bp.frequency.setValueAtTime(2850 * jitter, t)
  bp.Q.value = 7.2
  const ng = ac.createGain()
  ng.gain.setValueAtTime(0.0001, t)
  ng.gain.linearRampToValueAtTime(0.19 * lvl, t + 0.0012)
  ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.016)
  src.connect(bp)
  bp.connect(ng)
  connectPanned(ac, ng, pan)
  src.start(t, Math.random() * 0.14, 0.025)

  // 實心骰體互撞泛音
  const osc = ac.createOscillator()
  const og = ac.createGain()
  osc.type = 'sine'
  const f = 1950 * jitter
  osc.frequency.setValueAtTime(f, t)
  osc.frequency.exponentialRampToValueAtTime(f * 0.68, t + 0.022)
  og.gain.setValueAtTime(0.0001, t)
  og.gain.linearRampToValueAtTime(0.07 * lvl, t + 0.0012)
  og.gain.exponentialRampToValueAtTime(0.0001, t + 0.024)
  osc.connect(og)
  connectPanned(ac, og, pan)
  osc.start(t)
  osc.stop(t + 0.03)
}

/** 全部 3D 攻擊骰滾停、羊皮紙讀出真實傷害時的收尾落定音 */
export function playAttackDiceSettle(crit = false, count = 1) {
  const ac = ctx()
  if (!ac) return
  const t = ac.currentTime
  // 黃銅四角框咔哒鎖緊 + 羊皮紙顯字微音
  const lockOsc = ac.createOscillator()
  const lockGain = ac.createGain()
  lockOsc.type = 'triangle'
  lockOsc.frequency.setValueAtTime(crit ? 740 : 580, t)
  lockOsc.frequency.exponentialRampToValueAtTime(crit ? 520 : 410, t + 0.045)
  lockGain.gain.setValueAtTime(0.0001, t)
  lockGain.gain.linearRampToValueAtTime(crit ? 0.085 : 0.055, t + 0.004)
  lockGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.055)
  lockOsc.connect(lockGain)
  connectPanned(ac, lockGain, 0)
  lockOsc.start(t)
  lockOsc.stop(t + 0.065)

  if (crit) {
    // 幸運一擊：暖金泛音亮弦
    const notes = count >= 2 ? [587.3, 880, 1174.6] : [587.3, 880]
    notes.forEach((freq, idx) => {
      tone(ac, 'sine', freq, freq, 0.28, 0.075, 0.02 + idx * 0.045)
    })
  }
}

/** 骰桌點選／取消骰子的清脆木扣手感音 */
export function playFarklePick(selected: boolean) {
  const ac = ctx()
  if (!ac) return
  if (selected) {
    tone(ac, 'triangle', 680, 920, 0.055, 0.095, 0)
    tone(ac, 'sine', 1360, 1520, 0.045, 0.045, 0.012)
  } else {
    tone(ac, 'triangle', 540, 390, 0.05, 0.075, 0)
  }
}

/** 骰桌見好就收、分數落袋時的金幣叮噹＋木板記帳音 */
export function playFarkleBank(big = false) {
  const ac = ctx()
  if (!ac) return
  const notes = big ? [523.25, 659.25, 783.99, 1046.5] : [523.25, 659.25, 783.99]
  notes.forEach((f, i) => {
    tone(ac, 'triangle', f, f * 1.005, 0.18, 0.085, i * 0.055)
    tone(ac, 'sine', f * 2, f * 2, 0.12, 0.035, i * 0.055 + 0.01)
  })
}

/** 骰桌 6 顆全鎖「清台續命（Hot Dice）」歡快亮弦 */
export function playFarkleHotDice() {
  const ac = ctx()
  if (!ac) return
  const notes = [392, 493.88, 587.33, 783.99, 987.77]
  notes.forEach((f, i) => {
    tone(ac, 'triangle', f, f, 0.24, 0.095, i * 0.05)
    tone(ac, 'sine', f * 2, f * 2, 0.16, 0.04, i * 0.05 + 0.01)
  })
}

/** 骰桌啞火爆掉（Bust）的低沉木槌＋下行嘆息音 */
export function playFarkleBust() {
  const ac = ctx()
  if (!ac) return
  tone(ac, 'sawtooth', 220, 118, 0.26, 0.09, 0)
  tone(ac, 'triangle', 174.6, 98, 0.34, 0.11, 0.08)
  noise(ac, 0.12, 'lowpass', 620, 180, 0.14)
}

/** 骰桌終局勝負號角（贏＝歡快凱旋和弦，輸＝溫暖慰藉小調） */
export function playFarkleResult(win: boolean) {
  const ac = ctx()
  if (!ac) return
  const notes = win ? [392, 493.88, 587.33, 783.99] : [329.63, 293.66, 261.63, 220]
  notes.forEach((f, i) => {
    tone(ac, 'triangle', f, f, 0.36, 0.1, i * 0.085)
    if (win) tone(ac, 'sine', f * 1.5, f * 1.5, 0.26, 0.035, i * 0.085 + 0.02)
  })
}

export type SfxKind =
  | 'slashing' | 'piercing' | 'bludgeoning'
  | 'fire' | 'cold' | 'lightning' | 'thunder'
  | 'radiant' | 'necrotic' | 'poison' | 'acid'
  | 'force' | 'psychic' | 'heal' | 'buff' | 'debuff'
  | 'move' | 'teleport' | 'shove' | 'miss'
  | 'charge' | 'leap' | 'arrow'

/** 依傷害類型／技能性質播放對應戰鬥音效 */
export function playCombatSfx(kind: SfxKind, crit = false) {
  const ac = ctx()
  if (!ac) return
  const boost = crit ? 1.3 : 1

  switch (kind) {
    case 'slashing':
      noise(ac, 0.16, 'bandpass', 3200, 700, 0.18 * boost)
      tone(ac, 'sawtooth', 420, 140, 0.14, 0.11 * boost, 0.03)
      break
    case 'piercing':
      noise(ac, 0.12, 'highpass', 2400, 900, 0.14 * boost)
      tone(ac, 'sine', 960, 260, 0.11, 0.12 * boost, 0.02)
      break
    case 'bludgeoning':
    case 'shove':
      tone(ac, 'sine', 165, 42, 0.22, 0.22 * boost)
      noise(ac, 0.15, 'lowpass', 550, 140, 0.16 * boost)
      break
    case 'fire':
      noise(ac, 0.36, 'lowpass', 1400, 260, 0.2 * boost)
      tone(ac, 'sawtooth', 260, 85, 0.28, 0.1 * boost, 0.03)
      break
    case 'cold':
      tone(ac, 'sine', 1600, 2200, 0.16, 0.1 * boost)
      tone(ac, 'triangle', 1200, 840, 0.22, 0.1 * boost, 0.05)
      noise(ac, 0.18, 'highpass', 3400, 1800, 0.1 * boost, 0.02)
      break
    case 'lightning':
    case 'thunder':
      noise(ac, 0.28, 'bandpass', 2600, 220, 0.22 * boost)
      tone(ac, 'sawtooth', 880, 95, 0.24, 0.14 * boost)
      tone(ac, 'square', 440, 65, 0.2, 0.08 * boost, 0.05)
      break
    case 'radiant':
      tone(ac, 'sine', 587, 880, 0.28, 0.12 * boost)
      tone(ac, 'triangle', 880, 1174, 0.32, 0.12 * boost, 0.06)
      break
    case 'necrotic':
    case 'debuff':
      tone(ac, 'sawtooth', 190, 88, 0.32, 0.12 * boost)
      tone(ac, 'sine', 240, 120, 0.28, 0.09 * boost, 0.06)
      break
    case 'poison':
    case 'acid':
      noise(ac, 0.26, 'bandpass', 1900, 650, 0.15 * boost)
      tone(ac, 'triangle', 340, 180, 0.22, 0.09 * boost)
      break
    case 'force':
    case 'psychic':
      tone(ac, 'sine', 520, 1100, 0.18, 0.13 * boost)
      tone(ac, 'triangle', 320, 160, 0.22, 0.12 * boost, 0.06)
      break
    case 'heal':
      tone(ac, 'sine', 523, 523, 0.22, 0.11, 0)
      tone(ac, 'sine', 659, 659, 0.22, 0.11, 0.07)
      tone(ac, 'sine', 784, 784, 0.3, 0.12, 0.14)
      break
    case 'buff':
      tone(ac, 'triangle', 392, 587, 0.2, 0.12, 0)
      tone(ac, 'triangle', 587, 784, 0.24, 0.12, 0.08)
      break
    case 'teleport':
      tone(ac, 'sine', 300, 1400, 0.2, 0.12, 0)
      tone(ac, 'triangle', 1400, 500, 0.18, 0.09, 0.09)
      break
    case 'move':
      tone(ac, 'triangle', 150, 95, 0.06, 0.08, 0)
      tone(ac, 'triangle', 170, 105, 0.06, 0.07, 0.08)
      break
    case 'charge':
      // 疾速破風衝鋒：低頻蹄步轟鳴＋高壓風嘯
      noise(ac, 0.24, 'bandpass', 720, 2200, 0.17 * boost, 0)
      tone(ac, 'sawtooth', 140, 290, 0.18, 0.1 * boost, 0)
      tone(ac, 'sine', 180, 56, 0.16, 0.18 * boost, 0.14)
      break
    case 'leap':
      // 騰空起跳風聲 → 重墜砸地震擊
      noise(ac, 0.18, 'highpass', 900, 2400, 0.12, 0)
      tone(ac, 'sine', 220, 420, 0.14, 0.08, 0)
      tone(ac, 'sine', 150, 38, 0.24, 0.22 * boost, 0.18)
      noise(ac, 0.18, 'lowpass', 620, 130, 0.17 * boost, 0.18)
      break
    case 'arrow':
      // 緊繃弓弦回彈＋破空箭矢呼嘯
      tone(ac, 'triangle', 320, 130, 0.07, 0.11 * boost, 0)
      noise(ac, 0.14, 'bandpass', 3600, 1100, 0.15 * boost, 0.02)
      tone(ac, 'sine', 1100, 340, 0.09, 0.09 * boost, 0.06)
      break
    case 'miss':
      noise(ac, 0.14, 'bandpass', 1400, 500, 0.1)
      break
  }

  if (crit) {
    tone(ac, 'triangle', 1046, 1318, 0.22, 0.12, 0.08)
  }
}

/** 按下長休大圓鈕、開啟營地準備與夜話時的溫暖撥弦＋壁爐微響 */
export function playCampNightStart() {
  const ac = ctx()
  if (!ac) return
  const notes = [293.66, 369.99, 440, 587.33]
  notes.forEach((f, i) => {
    tone(ac, 'triangle', f, f * 0.996, 0.42, 0.065, i * 0.085)
  })
  noise(ac, 0.28, 'lowpass', 620, 240, 0.045, 0.02)
}

/** 結束長休、安然入睡到迎接隔天黎明時的柔和夜眠豎琴＋清晨晨鐘鳥鳴過場音效 */
export function playCampSleepTransition() {
  const ac = ctx()
  if (!ac) return
  // 1. 漸沉入眠的溫暖低音豎琴琶音
  const lullaby = [392.0, 329.63, 293.66, 220.0]
  lullaby.forEach((f, i) => {
    tone(ac, 'sine', f, f * 0.995, 0.58, 0.075, i * 0.14)
  })
  // 2. 黎明微風與晨光喚醒和弦（約 0.95 秒處漸亮）
  const dawn = [440.0, 554.37, 659.25, 880.0]
  dawn.forEach((f, i) => {
    tone(ac, 'triangle', f, f, 0.72, 0.068, 0.92 + i * 0.09)
  })
  // 3. 兩聲清脆遠處晨鳥輕鳴
  tone(ac, 'sine', 1760, 2349, 0.09, 0.045, 1.38)
  tone(ac, 'sine', 2093, 1865, 0.11, 0.042, 1.50)
  tone(ac, 'sine', 1975, 2637, 0.12, 0.045, 1.66)
}

/** 依傷害元素中文名稱或動作文字對應 SfxKind */
export function sfxKindForElement(element?: string, actionName = ''): SfxKind {
  if (actionName) {
    const scSpec = resolveSubclassVfx({ action: actionName })
    if (scSpec?.sfxHint) return scSpec.sfxHint
  }
  if (/盾牆|石甲護盾|聖盾祝福|督戰號角|呼嘯|呼喚蟲群|巢母孵育|喚骨復甦/.test(actionName)) return 'buff'
  if (/治療|回氣|禱言|保存生命|癒合|淨化|聖癒/.test(actionName)) return 'heal'
  if (element === '火焰' || /火|焰|燃燒|流星|熔核|日蝕|赤鬃|烈陽|千爐|霹靂|核心過載|熔釉|日冕|赤爐|焚/.test(actionName)) return 'fire'
  if (element === '寒冰' || /冰|霜|寒|海嘯|歸墟|滄瀾|雪|潮隕|蓮霧/.test(actionName)) return 'cold'
  if (element === '閃電' || element === '雷鳴' || /雷|電|風暴|天穹|應龍|符文砲|超聲波|絕響|震爆|崩谷|震擊/.test(actionName)) return 'lightning'
  if (element === '神聖' || /聖光|神聖|審判|墜星|方尖碑|聖裁|星輝|熾天使|熾羽|日晷/.test(actionName)) return 'radiant'
  if (element === '暗影' || /暗影|亡|死|衰敗|猩紅|血宴|血影|冥鐘|永夜|幽冥|屍毒|屍煞|血月|血詔|血冠|血敕|蝕脈|贖魂/.test(actionName)) return 'necrotic'
  if (element === '毒素' || element === '酸蝕' || /毒|酸|蟲|孢|藤|九頭|鼠疫|菌傘|蜜凍|蝕骨/.test(actionName)) return 'poison'
  if (element === '奧術' || element === '心靈' || /奧術|魔彈|飛彈|飛劍|心靈|迷舞|星穹|星軌|時序|狐火|紅蓮|墮月|迷夢|禁魔|編年|虛空|紅綢|殘影|鏡像|初瞳|斷代筆|極樂聖詠|潮音|花冠惑心/.test(actionName)) return 'force'
  if (element === '穿刺' || /弓|箭|弩|射|槍|刺|飛刀|羽刃|霜翎|狙擊|捕網|點穴|鉤拉|蛛絲/.test(actionName)) return 'piercing'
  if (element === '鈍擊' || /鎚|盾|拳|砸|躍|撞|推|踐踏|崩山|巨螯|鐵蹄|黑曜石翼|重踏|碎地|拖曳/.test(actionName)) return 'bludgeoning'
  if (/瞬移|迷蹤|縮地|躍遷|影步|幻步|星躍|潛行|血步|時空摺疊|閃現|影襲|絕殺|閃切|遁走|時隙|貼身閃|潛地突襲/.test(actionName)) return 'teleport'
  if (/飛撲|俯衝|輕功掠影/.test(actionName)) return 'leap'
  if (/奔襲/.test(actionName)) return 'charge'
  if (/復甦/.test(actionName)) return 'heal'
  return 'slashing'
}

// 爵位與世界名聲系統專屬 WebAudio 合成音效（零外部音檔依賴）：
// - 授勳敕封號角和弦（銅管 + 豎琴輝煌琶音）
// - 火漆印章蓋印聲（獲得貴族引薦信）
// - 領地俸祿金幣入庫清響

let _ctx: AudioContext | null = null

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AC) return null
  if (!_ctx) _ctx = new AC()
  if (_ctx.state === 'suspended') void _ctx.resume().catch(() => undefined)
  return _ctx
}

/** 授勳敕封皇室號角與鎏金豎琴和弦 */
export function playInvestitureFanfare(): void {
  const ctx = getCtx()
  if (!ctx) return
  const now = ctx.currentTime
  const master = ctx.createGain()
  master.gain.setValueAtTime(0.18, now)
  master.connect(ctx.destination)

  // 輝煌 C 大調皇室號角三連音 + 結尾大三和弦
  const brassNotes = [
    { freq: 261.63, t: 0.0, dur: 0.18 },
    { freq: 329.63, t: 0.16, dur: 0.18 },
    { freq: 392.0, t: 0.32, dur: 0.22 },
    { freq: 523.25, t: 0.52, dur: 0.72 },
  ]
  for (const n of brassNotes) {
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.type = 'sawtooth'
    osc.frequency.setValueAtTime(n.freq, now + n.t)

    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.setValueAtTime(1600, now + n.t)
    filter.frequency.exponentialRampToValueAtTime(750, now + n.t + n.dur)

    g.gain.setValueAtTime(0.001, now + n.t)
    g.gain.linearRampToValueAtTime(0.28, now + n.t + 0.04)
    g.gain.exponentialRampToValueAtTime(0.001, now + n.t + n.dur)

    osc.connect(filter)
    filter.connect(g)
    g.connect(master)
    osc.start(now + n.t)
    osc.stop(now + n.t + n.dur + 0.04)
  }

  // 高音豎琴輝光尾韻
  const harpFreqs = [523.25, 659.25, 783.99, 1046.5]
  harpFreqs.forEach((freq, i) => {
    const t = 0.52 + i * 0.065
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(freq, now + t)
    g.gain.setValueAtTime(0.001, now + t)
    g.gain.linearRampToValueAtTime(0.22, now + t + 0.02)
    g.gain.exponentialRampToValueAtTime(0.001, now + t + 0.65)
    osc.connect(g)
    g.connect(master)
    osc.start(now + t)
    osc.stop(now + t + 0.7)
  })
}

/** 貴族火漆印章落印聲（取得書面引薦信） */
export function playWaxSealStamp(): void {
  const ctx = getCtx()
  if (!ctx) return
  const now = ctx.currentTime

  // 低頻沉穩蓋印
  const thud = ctx.createOscillator()
  const g1 = ctx.createGain()
  thud.type = 'sine'
  thud.frequency.setValueAtTime(145, now)
  thud.frequency.exponentialRampToValueAtTime(48, now + 0.12)
  g1.gain.setValueAtTime(0.26, now)
  g1.gain.exponentialRampToValueAtTime(0.001, now + 0.14)
  thud.connect(g1)
  g1.connect(ctx.destination)
  thud.start(now)
  thud.stop(now + 0.16)

  // 金質印章清脆餘響
  const chime = ctx.createOscillator()
  const g2 = ctx.createGain()
  chime.type = 'triangle'
  chime.frequency.setValueAtTime(880, now + 0.05)
  chime.frequency.exponentialRampToValueAtTime(1318.5, now + 0.22)
  g2.gain.setValueAtTime(0.001, now + 0.05)
  g2.gain.linearRampToValueAtTime(0.14, now + 0.08)
  g2.gain.exponentialRampToValueAtTime(0.001, now + 0.35)
  chime.connect(g2)
  g2.connect(ctx.destination)
  chime.start(now + 0.05)
  chime.stop(now + 0.38)
}

/** 領取領地俸祿金幣入庫聲 */
export function playStipendChime(): void {
  const ctx = getCtx()
  if (!ctx) return
  const now = ctx.currentTime
  const notes = [987.77, 1318.51, 1567.98]
  notes.forEach((f, idx) => {
    const t = now + idx * 0.075
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(f, t)
    g.gain.setValueAtTime(0.001, t)
    g.gain.linearRampToValueAtTime(0.15, t + 0.015)
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.32)
    osc.connect(g)
    g.connect(ctx.destination)
    osc.start(t)
    osc.stop(t + 0.35)
  })
}

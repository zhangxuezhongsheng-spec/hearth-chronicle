import fs from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BGM_TRACK_LABELS, resolveBgmTrack, tavernAudio, type BgmTrackId } from '@/engine/tavernAudio'

class FakeParam {
  value = 0
  ramps: { kind: string; value: number; time: number }[] = []
  curves: { start: number; end: number; len: number }[] = []
  cancelAndHoldAtTime() { /* noop */ }
  cancelScheduledValues() { /* noop */ }
  setValueAtTime(v: number, t = 0) { this.value = v; this.ramps.push({ kind: 'set', value: v, time: t }) }
  linearRampToValueAtTime(v: number, t = 0) { this.value = v; this.ramps.push({ kind: 'linear', value: v, time: t }) }
  exponentialRampToValueAtTime(v: number, t = 0) { this.value = v; this.ramps.push({ kind: 'exp', value: v, time: t }) }
  setTargetAtTime(v: number, t = 0) { this.value = v; this.ramps.push({ kind: 'target', value: v, time: t }) }
  setValueCurveAtTime(values: Float32Array, t = 0) {
    const start = values[0] ?? 0
    const end = values[values.length - 1] ?? 0
    this.value = end
    this.curves.push({ start, end, len: values.length })
    this.ramps.push({ kind: 'linear', value: end, time: t })
  }
}

class FakeNode {
  connectedTo: unknown[] = []
  disconnected = false
  connect(dest: unknown) { this.connectedTo.push(dest); return dest }
  disconnect() { this.disconnected = true }
}

class FakeGainNode extends FakeNode {
  gain = new FakeParam()
}

class FakeBufferSource extends FakeNode {
  buffer: unknown = null
  loop = false
  playbackRate = new FakeParam()
  started = false
  stopped = false
  onended: (() => void) | null = null
  start() { this.started = true }
  stop() { this.stopped = true }
}

class FakeOscillator extends FakeNode {
  type = 'sine'
  frequency = new FakeParam()
  started = false
  stopped = false
  onended: (() => void) | null = null
  start() { this.started = true }
  stop() { this.stopped = true }
}

class FakeAudioBuffer {
  private channels: Float32Array[]
  readonly numberOfChannels: number
  readonly length: number
  readonly sampleRate: number
  readonly tag: string
  constructor(ch: number, len: number, sr: number, tag = 'buf') {
    this.numberOfChannels = ch
    this.length = len
    this.sampleRate = sr
    this.tag = tag
    this.channels = Array.from({ length: ch }, () => new Float32Array(len))
  }
  getChannelData(c: number) { return this.channels[c]! }
}

function makeFakeContextClass() {
  const instances: FakeAudioContext[] = []
  class FakeAudioContext {
    state: 'running' | 'suspended' | 'closed' = 'running'
    sampleRate = 44100
    currentTime = 1
    destination = new FakeNode()
    onstatechange: (() => void) | null = null
    createdSources: FakeBufferSource[] = []
    createdOscs: FakeOscillator[] = []
    createdGains: FakeGainNode[] = []
    createdNodes: FakeNode[] = []
    resumeCalls = 0
    decodeCalls = 0
    constructor() { instances.push(this) }
    createGain() { const n = new FakeGainNode(); this.createdGains.push(n); this.createdNodes.push(n); return n }
    createBiquadFilter() { const n = Object.assign(new FakeNode(), { type: 'lowpass', frequency: new FakeParam(), Q: new FakeParam() }); this.createdNodes.push(n); return n }
    createStereoPanner() { const n = Object.assign(new FakeNode(), { pan: new FakeParam() }); this.createdNodes.push(n); return n }
    createBuffer(ch: number, len: number, sr: number) { return new FakeAudioBuffer(ch, len, sr) }
    createBufferSource() { const s = new FakeBufferSource(); this.createdSources.push(s); this.createdNodes.push(s); return s }
    createOscillator() { const o = new FakeOscillator(); this.createdOscs.push(o); this.createdNodes.push(o); return o }
    async decodeAudioData(arr: ArrayBuffer) {
      this.decodeCalls++
      const tag = new TextDecoder().decode(new Uint8Array(arr)) || `decoded_${this.decodeCalls}`
      return new FakeAudioBuffer(2, 44100 * 20, 44100, tag) as unknown as AudioBuffer
    }
    async resume() { this.resumeCalls++; this.state = 'running' }
    async close() { this.state = 'closed' }
  }
  return { FakeAudioContext, instances }
}

function stubTrackFetch(delayByUrl?: Record<string, number>) {
  const requested: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    requested.push(String(url))
    const key = Object.keys(delayByUrl ?? {}).find((k) => String(url).includes(k))
    if (key && delayByUrl?.[key]) {
      await new Promise((r) => setTimeout(r, delayByUrl[key]))
    }
    const bytes = new TextEncoder().encode(String(url)).buffer
    return {
      ok: true,
      arrayBuffer: async () => bytes,
    }
  }))
  return requested
}

describe('tavernAudio multi-region Hearthstone BGM & smooth crossfade', () => {
  beforeEach(() => {
    tavernAudio.dispose()
    localStorage.clear()
  })

  afterEach(() => {
    tavernAudio.dispose()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('resolves BGM tracks with priority: boss > combat > rest > travel > all 8 regions > default', () => {
    expect(resolveBgmTrack({ inCombat: true, isBoss: true, isResting: true, isTraveling: true, region: 'north' })).toBe('combat_boss')
    expect(resolveBgmTrack({ inCombat: true, isBoss: false, isResting: true, isTraveling: true, region: 'north' })).toBe('combat')
    expect(resolveBgmTrack({ isResting: true, isTraveling: true, region: 'south' })).toBe('rest')
    expect(resolveBgmTrack({ isTraveling: true, region: 'east_sea' })).toBe('travel')

    const regionExpectations: [string, BgmTrackId][] = [
      ['central', 'tavern_central'],
      ['north', 'region_north'],
      ['forest', 'region_forest'],
      ['east_sea', 'region_east_sea'],
      ['south', 'region_south'],
      ['west', 'region_west'],
      ['yanhua_south', 'region_yanhua_south'],
      ['yanhua_north', 'region_yanhua_north'],
    ]
    for (const [region, expected] of regionExpectations) {
      expect(resolveBgmTrack({ region })).toBe(expected)
    }
    expect(resolveBgmTrack({ region: 'unknown_land' })).toBe('tavern_central')
    expect(resolveBgmTrack({})).toBe('tavern_central')
  })

  it('ships all 12 pre-rendered Hearthstone-style MP3 tracks on disk in public/audio/bgm/', () => {
    const bgmDir = path.resolve(process.cwd(), 'public', 'audio', 'bgm')
    const ids = (Object.keys(BGM_TRACK_LABELS) as BgmTrackId[]).filter((id) => id !== 'dice_tavern')
    expect(ids.length).toBe(12)
    for (const id of ids) {
      const fp = path.join(bgmDir, `${id}.mp3`)
      expect(fs.existsSync(fp), `missing ${fp}`).toBe(true)
      const stat = fs.statSync(fp)
      expect(stat.size, `${id}.mp3 too small`).toBeGreaterThan(50_000)
    }
  })

  it('crossfades smoothly between tracks, ramps old track down to zero & cleans it up, and adjusts ambience per scene', async () => {
    const { FakeAudioContext, instances } = makeFakeContextClass()
    const requested = stubTrackFetch()
    const setIntervalSpy = vi.spyOn(window, 'setInterval')
    vi.stubGlobal('AudioContext', FakeAudioContext)

    tavernAudio.setMuted(false)
    tavernAudio.ensureStarted()
    await new Promise((r) => setTimeout(r, 20))

    // 不啟用主執行緒 BGM setInterval 步進器，且嚴格按需載入（啟動只拉取當前 1 首，不預載全部 12 首）
    expect(setIntervalSpy).not.toHaveBeenCalled()
    expect(requested.length).toBe(1)
    expect(requested[0]!.endsWith('audio/bgm/tavern_central.mp3')).toBe(true)

    const liveCtx = instances[0]!
    // 0=master, 1=music, 2=ambience
    const ambienceGain = liveCtx.createdGains[2]!
    expect(ambienceGain.gain.value).toBeCloseTo(0.48, 2)

    const initialLooping = liveCtx.createdSources.filter((s) => s.loop && s.started)
    // 1 fire + 3 crowd + 1 BGM
    expect(initialLooping.length).toBe(5)
    const firstBgm = initialLooping[initialLooping.length - 1]!
    const firstBgmGain = firstBgm.connectedTo[0] as FakeGainNode
    expect(firstBgmGain.gain.curves.some((c) => c.len === 32 && c.start < 0.01 && c.end === 1)).toBe(true)

    // 切入戰鬥：使用短交叉淡出（0.2s），舊軌依等功率曲線平滑淡出至 0.0001，新軌淡入至 1.0，環境音平滑歸零
    tavernAudio.setScene({ inCombat: true, region: 'central' }, 0.2)
    expect(tavernAudio.getState().trackId).toBe('combat')
    expect(ambienceGain.gain.value).toBe(0)
    await new Promise((r) => setTimeout(r, 30))

    expect(requested.length).toBe(2)
    expect(requested[1]!.endsWith('audio/bgm/combat.mp3')).toBe(true)
    expect(firstBgmGain.gain.curves.some((c) => c.len === 32 && c.start > 0.5 && c.end <= 0.001)).toBe(true)

    const allLoopingAfterCombat = liveCtx.createdSources.filter((s) => s.loop && s.started)
    const combatBgm = allLoopingAfterCombat[allLoopingAfterCombat.length - 1]!
    expect(combatBgm).not.toBe(firstBgm)
    expect((combatBgm.buffer as FakeAudioBuffer).tag).toContain('combat.mp3')

    // 等待舊軌淡出清理計時器觸發，確認已 stop 且 disconnect，零記憶體洩漏
    await new Promise((r) => setTimeout(r, 400))
    expect(firstBgm.stopped).toBe(true)
    expect(firstBgm.disconnected).toBe(true)

    // 切回中央平原日常：應直接命中記憶體快取（不重複發網路請求）
    tavernAudio.setScene({ region: 'central' }, 0.2)
    await new Promise((r) => setTimeout(r, 30))
    expect(requested.length).toBe(2)

    // 切入長休：環境音柔和化至 0.24
    tavernAudio.setScene({ isResting: true, region: 'north' }, 0.2)
    expect(tavernAudio.getState().trackId).toBe('rest')
    expect(ambienceGain.gain.value).toBeCloseTo(0.24, 2)
    await new Promise((r) => setTimeout(r, 30))

    // 切回北境日常：環境音恢復至 0.48
    tavernAudio.setScene({ region: 'north' }, 0.2)
    expect(tavernAudio.getState().trackId).toBe('region_north')
    expect(ambienceGain.gain.value).toBeCloseTo(0.48, 2)
  })

  it('cancels stale async loads via transitionToken when player switches regions rapidly', async () => {
    const { FakeAudioContext, instances } = makeFakeContextClass()
    // 模擬 south 較慢載入，forest 快速載入
    stubTrackFetch({ 'region_south.mp3': 80, 'region_forest.mp3': 10 })
    vi.stubGlobal('AudioContext', FakeAudioContext)

    tavernAudio.setMuted(false)
    tavernAudio.ensureStarted()
    await new Promise((r) => setTimeout(r, 20))

    tavernAudio.setScene({ region: 'south' }, 0.2)
    tavernAudio.setScene({ region: 'forest' }, 0.2)
    await new Promise((r) => setTimeout(r, 140))

    const liveCtx = instances[0]!
    const activeLoops = liveCtx.createdSources.filter((s) => s.loop && s.started && !s.stopped)
    const lastActive = activeLoops[activeLoops.length - 1]!
    // 最終停留的必須是最後指定的古樹森林，不會被延遲回來的南境曲覆蓋
    expect((lastActive.buffer as FakeAudioBuffer).tag).toContain('region_forest.mp3')
    expect(tavernAudio.getState().trackId).toBe('region_forest')
  })

  it('falls back to OfflineAudioContext synth seamlessly when MP3 fetch fails', async () => {
    const { FakeAudioContext, instances } = makeFakeContextClass()
    let offlineCalls = 0
    class FakeOfflineAudioContext extends FakeAudioContext {
      readonly length: number
      readonly channels: number
      constructor(ch: number, len: number, sr: number) {
        super()
        this.channels = ch
        this.length = len
        this.sampleRate = sr
        offlineCalls++
      }
      async startRendering() {
        const buf = new FakeAudioBuffer(this.channels, this.length, this.sampleRate, 'fallback_synth')
        buf.getChannelData(0).fill(0.25)
        buf.getChannelData(1).fill(-0.25)
        return buf
      }
    }

    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })))
    vi.stubGlobal('AudioContext', FakeAudioContext)
    vi.stubGlobal('OfflineAudioContext', FakeOfflineAudioContext)

    tavernAudio.setMuted(false)
    tavernAudio.ensureStarted()
    await new Promise((r) => setTimeout(r, 25))

    expect(offlineCalls).toBe(1)
    const liveCtx = instances[0]!
    const looping = liveCtx.createdSources.filter((s) => s.loop && s.started)
    expect(looping.length).toBe(5)
    expect((looping[looping.length - 1]!.buffer as FakeAudioBuffer).tag).toBe('fallback_synth')
  })

  it('automatically resumes suspended AudioContext when page returns to foreground via visibilitychange', async () => {
    const { FakeAudioContext, instances } = makeFakeContextClass()
    stubTrackFetch()
    vi.stubGlobal('AudioContext', FakeAudioContext)

    tavernAudio.setMuted(false)
    tavernAudio.ensureStarted()
    const liveCtx = instances[0]!
    liveCtx.state = 'suspended'
    liveCtx.resumeCalls = 0

    Object.defineProperty(document, 'hidden', { configurable: true, value: false })
    document.dispatchEvent(new Event('visibilitychange'))
    await Promise.resolve()

    expect(liveCtx.resumeCalls).toBeGreaterThanOrEqual(1)
    expect(liveCtx.state).toBe('running')
  })

  it('disconnects one-shot SFX node chains on ended to prevent audio node leaks', () => {
    const { FakeAudioContext, instances } = makeFakeContextClass()
    stubTrackFetch()
    vi.stubGlobal('AudioContext', FakeAudioContext)

    tavernAudio.setMuted(false)
    tavernAudio.ensureStarted()
    const liveCtx = instances[0]!
    const beforeCount = liveCtx.createdNodes.length

    tavernAudio.playTableShutter(true)
    const newNodes = liveCtx.createdNodes.slice(beforeCount)
    expect(newNodes.length).toBeGreaterThan(0)

    const scheduled = [...liveCtx.createdSources, ...liveCtx.createdOscs].filter((n) => typeof n.onended === 'function')
    expect(scheduled.length).toBeGreaterThanOrEqual(2)
    for (const s of scheduled) s.onended?.()

    expect(newNodes.every((n) => n.disconnected)).toBe(true)
  })
})

import { computed, onBeforeUnmount, onMounted, ref, type ComputedRef } from 'vue'
import { polishCutsceneScript, type CutsceneScriptBeat } from '@/engine/cutsceneScript'
import { useGame } from '@/stores/game'
import { useSettings } from '@/stores/settings'

export interface UseCutsceneScriptOptions {
  sceneId: string
  /** 場景概要（時間、地點、在場人物），每次取即時值，因為隊伍成員可能變 */
  context: () => string
  beats: ComputedRef<readonly CutsceneScriptBeat[]>
  /** 第一段緩衝多久沒動靜就提示（毫秒），預設 30 秒 */
  slowMs?: number
}

/**
 * 過場動畫的通用 AI 演出層。
 *
 * 任何過場只要把自己的演出節拍（旁白／台詞）交給它，就自動獲得：
 *  - 用「過場動畫」這個功能來源潤色台詞（設定頁可單獨指定模型）
 *  - 進入過場就自動在背景請求，先播預設台詞，回來後無縫換成 AI 版本
 *  - 30 秒沒有任何動靜就亮出提示，可以重新生成或直接改用預設台詞
 *  - 失敗／取消／沒設定模型時一律回落預設台詞，過場永遠演得下去
 */
export function useCutsceneScript(opts: UseCutsceneScriptOptions) {
  const settings = useSettings()
  const game = useGame()
  const slowMs = opts.slowMs ?? 30_000

  const texts = ref<(string | null)[] | null>(null)
  const polishing = ref(false)
  const skipped = ref(false)
  const note = ref('')
  const elapsedMs = ref(0)
  const receivedChars = ref(0)
  const noticeVisible = ref(false)

  let ctrl: AbortController | null = null
  let timer: ReturnType<typeof setInterval> | null = null
  let startedAt = 0
  let firstTokenMs: number | null = null

  function stopTimer() {
    if (timer) {
      clearInterval(timer)
      timer = null
    }
  }

  function startTimer() {
    stopTimer()
    startedAt = Date.now()
    elapsedMs.value = 0
    firstTokenMs = null
    note.value = ''
    noticeVisible.value = false
    timer = setInterval(() => {
      elapsedMs.value = Date.now() - startedAt
      const noFirstWord = firstTokenMs === null && elapsedMs.value >= slowMs
      const tooLong = elapsedMs.value >= slowMs * 3
      noticeVisible.value = polishing.value && (noFirstWord || tooLong)
    }, 500)
  }

  /** 開始（或重新開始）潤色；auto 只是語意標記，兩者行為一致 */
  async function polish() {
    if (skipped.value || polishing.value) return
    if (!settings.ready('cutscene')) return
    const beats = opts.beats.value
    if (!beats.length) return

    const src = settings.sourceFor('cutscene')
    const participants = Array.from(new Set([
      'pc',
      ...(game.state?.party.filter((m) => !m.isPlayer).map((m) => m.id) ?? []),
    ]))
    const ctx = game.buildGalgameContextFor({
      participants,
      includeContinuity: false,
      includeRelationshipUpdates: false,
      includeIntimateFlag: false,
    })
    ctrl?.abort()
    ctrl = new AbortController()
    polishing.value = true
    startTimer()
    try {
      const res = await polishCutsceneScript({
        sceneId: opts.sceneId,
        sceneContext: opts.context(),
        beats: beats.map((b) => ({ speaker: b.speaker, name: b.name, text: b.text })),
        language: settings.language,
        contextBundle: ctx,
        ai: {
          ready: true,
          provider: src.provider,
          config: src.config,
          onUsage: (u) => game.trackGalgameUsage('cutscene', src, u),
        },
        signal: ctrl.signal,
        onProgress: (p) => {
          receivedChars.value = p.receivedChars
          firstTokenMs = p.firstTokenMs
          elapsedMs.value = p.elapsedMs
        },
      })
      texts.value = res.texts
      note.value = res.note ?? ''
    } catch {
      // 使用者在等待中選擇改回預設台詞，靜默結束
    } finally {
      polishing.value = false
      noticeVisible.value = false
      stopTimer()
      ctrl = null
    }
  }

  /** 放棄 AI 版本，直接演預設台詞 */
  function useFallback() {
    skipped.value = true
    noticeVisible.value = false
    polishing.value = false
    stopTimer()
    ctrl?.abort()
    ctrl = null
    texts.value = null
  }

  /** 重試一次（若先前已放棄 AI 版本，重新開跑） */
  async function retry() {
    skipped.value = false
    await polish()
  }

  /** 取第 index 條台詞：有 AI 版本就用 AI 的，沒有就回退預設 */
  function textAt(index: number): string {
    return texts.value?.[index] ?? opts.beats.value[index]?.text ?? ''
  }

  const hasAiText = computed(() => !!texts.value?.some((t) => !!t))

  onMounted(() => {
    if (settings.ready('cutscene')) void polish()
  })

  onBeforeUnmount(() => {
    stopTimer()
    ctrl?.abort()
    ctrl = null
  })

  return {
    /** 是否正在等 AI */
    polishing,
    /** 等太久該不該亮提示 */
    noticeVisible,
    elapsedMs,
    receivedChars,
    note,
    hasAiText,
    /** 重試一次 */
    retry,
    /** 直接改用預設台詞 */
    useFallback,
    /** 取第 index 條台詞 */
    textAt,
  }
}

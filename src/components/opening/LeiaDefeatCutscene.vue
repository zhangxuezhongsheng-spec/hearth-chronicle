<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import GameIcon from '@/components/ui/GameIcon.vue'
import { playCutsceneSfx } from '@/fx/cutsceneSfx'
import { askLeiaAtAssembly, ASSEMBLY_SPEECH_BEATS, evaluateAssemblyAddress, type AssemblyTurn } from '@/engine/leiaAssemblyChat'
import { finishDeprivedAssembly } from '@/engine/deprivedPrologue'
import { hasFlag } from '@/engine/storyFlags'
import { useGame } from '@/stores/game'
import { useSettings } from '@/stores/settings'
import {
  askLeiaAfterDefeat,
  buildLeiaFallbackReply,
  evaluateLeiaPersuasion,
  LEIA_CAPTIVE_CG_URL,
  LEIA_DEFEAT_OPENING,
  LEIA_MOOD_LABEL,
  LEIA_PRESET_OUTCOMES,
  leiaPortraitUrl,
  RECRUIT_LEIA_BASE_DC,
  type LeiaChatTurn,
  type LeiaDecision,
  type LeiaMood,
} from '@/engine/leiaDefeatChat'

const props = withDefaults(defineProps<{ mode?: 'defeat' | 'assembly' }>(), { mode: 'defeat' })
const emit = defineEmits<{ done: [] }>()

const game = useGame()
const settings = useSettings()

const currentMood = ref<LeiaMood>(props.mode === 'assembly' ? 'angry' : LEIA_DEFEAT_OPENING.mood)
const stageShake = ref<'light' | 'heavy' | ''>('')
let shakeTimer: ReturnType<typeof setTimeout> | undefined
function pulseShake(kind: 'light' | 'heavy') {
  clearTimeout(shakeTimer)
  stageShake.value = ''
  requestAnimationFrame(() => {
    stageShake.value = kind
    shakeTimer = setTimeout(() => { stageShake.value = '' }, 420)
  })
}
onMounted(() => {
  if (props.mode === 'defeat') {
    playCutsceneSfx('thud')
    pulseShake('heavy')
  } else {
    playCutsceneSfx('sword_draw')
    pulseShake('light')
  }
})
onBeforeUnmount(() => clearTimeout(shakeTimer))
const showCg = ref(false)
const decision = ref<LeiaDecision | null>(null)

// ── 集合訓話的三個階段：逐幀訓話 → 被點名回答（魅力檢定）→（可能）被衛兵圍上，或戰後回來收尾 ──
const assemblyAftermath = props.mode === 'assembly' && !!game.state && hasFlag(game.state, 'deprived_assembly_brawl_done')
const assemblyBrawlWon = !!game.state && hasFlag(game.state, 'deprived_assembly_brawl_won')
const addressed = ref(props.mode === 'assembly' && !!game.state && hasFlag(game.state, 'deprived_assembly_addressed'))
const pendingBrawl = ref(false)
const brawling = ref(false)

function assemblyOpeningMessages(): LeiaChatTurn[] {
  if (assemblyAftermath) {
    return assemblyBrawlWon
      ? [
          { role: 'narrator', text: '你撂倒最後一名衛兵，槍桿砸在石板上滾出去老遠。校場安靜得只剩火把噼啪作響。', source: 'preset' },
          {
            role: 'leia',
            mood: 'combat',
            text: '「……有意思。」蕾婭終於正眼看你，紫眸裡第一次有了點別的東西，「兩名守軍都按不住你，倒是比我想的耐用。」她隨即冷笑，抬手示意剩下的士兵退開，「可惜在這裡，能打不代表能活。放開他——我倒想看看這種人幹起活來是什麼樣。」',
            source: 'preset',
          },
          {
            role: 'narrator',
            text: '她轉回身面向整支隊列，聲音冷得像鐵：「都看清楚了。他不是第一個，也不會是最後一個。灰石堡不養廢物，也不怕刺頭。」',
            source: 'preset',
          },
        ]
      : [
          { role: 'narrator', text: '兩根槍桿壓在你背上，把你按進冰冷的泥水裡。校場上沒有人出聲，只有火把在風裡噼啪作響。', source: 'preset' },
          {
            role: 'leia',
            mood: 'angry',
            text: '「夠了。」蕾婭連眼神都懶得再給你一個，朝衛兵擺了擺手，「拖回隊列。」她轉向所有人，聲音不高，卻字字清楚，「看清楚了？這就是不守規矩的下場。今晚的教訓，記不住的話，明天還有一次。」',
            source: 'preset',
          },
          { role: 'narrator', text: '衛兵把你丟回隊伍裡。你抬起頭時，蕾婭已經走回石階上，斗篷下擺掃過一灘沒乾的血。', source: 'preset' },
        ]
  }
  return ASSEMBLY_SPEECH_BEATS.map((beat) => ({
    role: beat.role,
    text: beat.text,
    mood: beat.mood,
    source: 'preset' as const,
  }))
}

const messages = ref<LeiaChatTurn[]>(props.mode === 'assembly' ? assemblyOpeningMessages() : [
  { role: 'leia', text: LEIA_DEFEAT_OPENING.text, mood: LEIA_DEFEAT_OPENING.mood, source: 'preset' },
])
const inputText = ref('')
const sending = ref(false)
const statusNote = ref('')

// 說服加入隊伍（基礎 DC 18，可由主角寫下說服方式交由 AI 調整 DC）
const recruitOpen = ref(false)
const recruitApproach = ref('')
const recruitTried = ref(false)
const recruiting = ref(false)

const logEl = ref<HTMLDivElement | null>(null)
const inputEl = ref<HTMLInputElement | null>(null)
let abortCtrl: AbortController | null = null

const pc = computed(() => game.state?.party.find((m) => m.isPlayer) ?? game.state?.party[0])
const playerName = computed(() => pc.value?.name || '無名者')
const aiReady = computed(() => settings.ready('cutscene'))
const judgeReady = computed(() => settings.ready('judge') || settings.ready('cutscene'))
const portraitSrc = computed(() => leiaPortraitUrl(currentMood.value))
const busy = computed(() => sending.value || recruiting.value)

const QUICK_QUESTIONS = [
  '問她灰石堡與黑龍的事',
  '問她為何死守這扇地牢門',
] as const

const RECRUIT_HINTS = [
  '黑龍已毀了灰石堡、霍克隊長也陣亡了，死守空門毫無意義——跟我們一起活下去查明真相！',
  '我敬重妳的劍術與騎士骨氣，與其替逃跑的領主白白送命，不如並肩殺出這條生路。',
] as const

function scrollLogToBottom() {
  void nextTick(() => {
    const el = logEl.value
    if (el) el.scrollTop = el.scrollHeight
  })
}

function chooseDecision(kind: 'abduct' | 'release') {
  if (busy.value || decision.value) return
  statusNote.value = ''
  recruitOpen.value = false
  const preset = LEIA_PRESET_OUTCOMES[kind]

  // 實際執行遊戲引擎結算（綁架為隨隊俘虜並附帶 CG 至冒險日誌，或放走提升好感）
  const isStillCaptive = !!game.state?.captives?.npcs.includes('npc_leia')
  if (isStillCaptive) {
    if (kind === 'abduct') {
      game.resolveCaptive('npc_leia', 'abduct', '在地牢出口擊敗並五花大綁帶走女百夫長蕾婭')
    } else {
      game.resolveCaptive('npc_leia', 'release', '在地牢出口饒過戰敗的蕾婭，讓她讓開去路')
    }
    if (game.error) {
      statusNote.value = `無法執行：${game.error}`
      return
    }
  }

  decision.value = kind
  messages.value.push({ role: 'player', text: preset.playerLine, source: 'preset' })
  for (const beat of preset.beats) {
    messages.value.push({
      role: beat.role,
      text: beat.text,
      mood: beat.mood,
      source: 'preset',
    })
    currentMood.value = beat.mood
  }
  if (kind === 'abduct') {
    showCg.value = true
    playCutsceneSfx('rope_bind')
    pulseShake('light')
  } else {
    playCutsceneSfx('chime')
  }
  scrollLogToBottom()
}

async function submitRecruitPersuasion() {
  if (busy.value || decision.value || recruitTried.value) return
  statusNote.value = ''
  const approach = recruitApproach.value.trim()
  recruiting.value = true

  messages.value.push({
    role: 'player',
    text: approach ? `「${approach}」` : '「放下劍，跟我們一起走吧——這座城堡已經完了，我需要妳的劍。」',
    source: 'preset',
  })
  currentMood.value = 'surprised'
  scrollLogToBottom()

  abortCtrl?.abort()
  abortCtrl = new AbortController()
  const useJudge = settings.ready('judge')
  const src = settings.sourceFor(useJudge ? 'judge' : 'cutscene')

  try {
    statusNote.value = approach && judgeReady.value
      ? 'AI 正在依據你的說服方式調整 DC 難度…'
      : '正在依規則計算說服難度並擲出魅力檢定…'

    const recruitCtx = game.buildGalgameContextFor({
      participants: ['pc', 'npc_leia'],
      includeContinuity: true,
      continuityCount: 2,
      includeRelationshipUpdates: false,
      includeIntimateFlag: false,
    })
    const evalRes = await evaluateLeiaPersuasion({
      playerName: playerName.value,
      history: messages.value,
      approach,
      language: settings.language,
      contextBundle: recruitCtx,
      ai: {
        ready: judgeReady.value,
        provider: src.provider,
        config: src.config,
        onUsage: (u) => game.trackGalgameUsage(useJudge ? 'judge' : 'cutscene', src, u),
      },
      signal: abortCtrl.signal,
    })

    const res = game.recruitDefeatedCaptive('npc_leia', {
      text: approach,
      dcDelta: evalRes.dcDelta,
      rationale: evalRes.rationale,
    })

    if (!res || game.error) {
      statusNote.value = `無法執行說服檢定：${game.error ?? '隊伍空間不足或狀態異常'}`
      return
    }

    recruitTried.value = true
    recruitOpen.value = false
    statusNote.value = ''

    messages.value.push({
      role: 'check',
      text: res.success ? '說服加入隊伍・魅力檢定成功！' : '說服加入隊伍・魅力檢定失敗',
      source: evalRes.source,
      checkMeta: {
        baseDc: res.baseDc,
        dc: res.dc,
        dcDelta: res.dcDelta,
        rationale: evalRes.rationale,
        natural: res.natural,
        modifier: res.modifier,
        total: res.total,
        success: res.success,
      },
    })

    if (res.success) {
      currentMood.value = evalRes.successMood
      messages.value.push({
        role: 'leia',
        text: evalRes.successReply,
        mood: evalRes.successMood,
        source: evalRes.source,
      })
      messages.value.push({
        role: 'narrator',
        mood: 'smile',
        text: '女百夫長蕾婭被你的誠意與遠見打動，已以「自願參戰隊友」身分正式加入隊伍！',
      })
      decision.value = 'recruit'
    } else {
      currentMood.value = evalRes.failMood
      messages.value.push({
        role: 'leia',
        text: evalRes.failReply,
        mood: evalRes.failMood,
        source: evalRes.source,
      })
      messages.value.push({
        role: 'narrator',
        mood: evalRes.failMood,
        text: '蕾婭拒絕了你的招攬——現在你仍可在下方選擇「綁架她」或「放她走」。',
      })
    }
    scrollLogToBottom()
  } catch {
    // 取消時靜默結束
  } finally {
    recruiting.value = false
    abortCtrl = null
  }
}

// ── 卡住偵測：30 秒內沒有任何新內容（首字或增量）就跳診斷彈窗，可重新生成或直接跳過 ──
const SLOW_HINT_MS = 30_000
const SLOW_ALERT_COOLDOWN_MS = 15_000

let lastAsk: { raw: string; history: LeiaChatTurn[]; replyIndex: number } | null = null
const hasLastAsk = ref(false)
const lastAssemblyAsk = ref<{ raw: string; history: LeiaChatTurn[]; replyIndex: number } | null>(null)
const canRegenerateLast = computed(() => (props.mode === 'assembly' ? !!lastAssemblyAsk.value : hasLastAsk.value))

async function regenerateLastReply() {
  if (busy.value) return
  if (props.mode === 'assembly') {
    const ask = lastAssemblyAsk.value
    if (!ask) return
    await runAssemblyChat(ask.raw, ask.history, ask.replyIndex)
    return
  }
  if (!lastAsk) return
  const entry = messages.value[lastAsk.replyIndex]
  if (entry) {
    entry.text = '……'
    entry.source = aiReady.value ? 'ai' : 'fallback'
  }
  statusNote.value = ''
  await runAsk()
}
let askSeq = 0
let slowTimer: number | undefined
let askStartedAt = 0
let lastActivityAt = 0
let nextSlowAlertAt = 0
let progress = { receivedChars: 0, thinkingChars: 0, firstTokenMs: null as number | null }

function stopSlowWatch() {
  if (slowTimer) {
    window.clearInterval(slowTimer)
    slowTimer = undefined
  }
}

function startSlowWatch() {
  stopSlowWatch()
  const src = settings.sourceFor('cutscene')
  askStartedAt = Date.now()
  lastActivityAt = Date.now()
  nextSlowAlertAt = 0
  progress = { receivedChars: 0, thinkingChars: 0, firstTokenMs: null }
  slowTimer = window.setInterval(() => {
    const idleMs = Date.now() - lastActivityAt
    if (idleMs < SLOW_HINT_MS || Date.now() < nextSlowAlertAt) return
    nextSlowAlertAt = Date.now() + SLOW_ALERT_COOLDOWN_MS
    const elapsedSec = Math.floor((Date.now() - askStartedAt) / 1000)
    const idleSec = Math.floor(idleMs / 1000)
    const reason =
      progress.firstTokenMs === null
        ? `送出 ${elapsedSec} 秒仍沒等到任何回應（已卡 ${idleSec} 秒）——這通常是 API 那邊的問題：服務擁堵、中轉站卡住、被限流，或金鑰／網址／模型名不對。`
        : progress.receivedChars === 0
          ? `已等 ${elapsedSec} 秒，模型一直停在思考階段（已想 ${progress.thinkingChars} 字、還沒開始寫正文）——若用的是思考模型，可以調低思考預算或換成非思考模型。`
          : `已經收到 ${progress.receivedChars} 字，但停住 ${idleSec} 秒沒再往下寫——串流可能斷了或轉發站掉線。`
    // 借長休同一個診斷彈窗（App 最上層，z-index 高於本過場）
    game.raiseAiAlert({
      kind: 'slow',
      scope: 'galgame',
      title: '劇情對話的 AI 回應卡住了',
      message: reason,
      stageLabel: '蕾婭的台詞生成',
      provider: src.provider,
      model: src.config.model || '未指定模型',
      elapsedSec,
      inputChars: lastAsk?.raw.length ?? 0,
      receivedChars: progress.receivedChars,
      thinkingChars: progress.thinkingChars,
      firstTokenMs: progress.firstTokenMs,
      testFeature: 'cutscene',
    })
  }, 1000)
}

/** 彈窗「重新生成」：丟掉目前這段回應，重跑同一個問題 */
function retryAsk() {
  const ask = lastAsk
  if (!ask || !aiReady.value) return
  stopSlowWatch()
  const entry = messages.value[ask.replyIndex]
  if (entry) {
    entry.text = '……'
    entry.mood = currentMood.value
    entry.source = 'ai'
  }
  statusNote.value = '正在重新向 AI 請求這段回應…'
  scrollLogToBottom()
  void runAsk()
}

/** 彈窗「直接跳過」：立刻斷開卡住的請求，用本地備援台詞接話（劇情與數值進度完全不受影響） */
function skipAsk() {
  const ask = lastAsk
  if (!ask) return
  askSeq++
  abortCtrl?.abort()
  abortCtrl = null
  stopSlowWatch()
  sending.value = false
  const fb = buildLeiaFallbackReply(ask.raw, decision.value)
  currentMood.value = fb.mood
  const entry = messages.value[ask.replyIndex]
  if (entry) {
    entry.text = fb.text
    entry.mood = fb.mood
    entry.source = 'fallback'
  }
  statusNote.value = 'AI 回應卡住了，已直接改用備援台詞——你可以繼續對話，或直接處置蕾婭'
  scrollLogToBottom()
}

async function runAsk() {
  const ask = lastAsk
  if (!ask) return
  const mySeq = ++askSeq
  sending.value = true
  const src = settings.sourceFor('cutscene')
  const ctx = game.buildGalgameContextFor({
    participants: ['pc', 'npc_leia'],
    includeContinuity: true,
    continuityCount: 2,
    jsonMode: false,
  })
  abortCtrl?.abort()
  abortCtrl = new AbortController()
  const myCtrl = abortCtrl
  startSlowWatch()
  try {
    const res = await askLeiaAfterDefeat({
      playerName: playerName.value,
      history: ask.history,
      message: ask.raw,
      decision: decision.value,
      language: settings.language,
      contextBundle: ctx,
      ai: {
        ready: aiReady.value,
        provider: src.provider,
        config: src.config,
        onUsage: (u) => game.trackGalgameUsage('cutscene', src, u),
      },
      signal: myCtrl.signal,
      onProgress: (p) => {
        progress = {
          receivedChars: p.receivedChars,
          thinkingChars: p.thinkingChars,
          firstTokenMs: p.firstTokenMs,
        }
        lastActivityAt = Date.now()
      },
      onChunk: (mood, acc) => {
        if (askSeq !== mySeq) return
        lastActivityAt = Date.now()
        currentMood.value = mood
        const entry = messages.value[ask.replyIndex]
        if (entry) {
          entry.text = acc
          entry.mood = mood
        }
        scrollLogToBottom()
      },
    })
    if (askSeq !== mySeq) return
    currentMood.value = res.mood
    const entry = messages.value[ask.replyIndex]
    if (entry) {
      entry.text = res.text
      entry.mood = res.mood
      entry.source = res.source
    }
    if (res.note) statusNote.value = res.note
    game.commitGalgameNarrative({
      sceneKey: 'cutscene_leia_defeat',
      sceneTitle: '地牢出口・與蕾婭對峙',
      summary: `在灰石堡地牢出口與女百夫長蕾婭交涉互動`,
      text: `${playerName.value}：「${ask.raw}」\n\n蕾婭：${res.text}`,
      kind: 'social',
      tags: ['過場對話', '蕾婭'],
      participants: [{ id: 'npc_leia', name: '蕾婭' }],
      updates: res.updates,
      intimate: res.intimate,
    })
    scrollLogToBottom()
  } catch {
    // 取消或退出過場時靜默結束
  } finally {
    if (askSeq === mySeq) {
      stopSlowWatch()
      sending.value = false
      abortCtrl = null
    }
  }
}

async function sendCustomMessage(overrideText?: string) {
  const raw = (overrideText ?? inputText.value).trim()
  if (!raw || busy.value) return

  if (!overrideText) inputText.value = ''
  statusNote.value = ''
  const historySnapshot = [...messages.value]
  messages.value.push({ role: 'player', text: `「${raw}」` })
  // 玩家開口提問時若正在看 CG，切回立繪以便欣賞表情差分（仍可手動切回 CG）
  if (showCg.value) showCg.value = false
  scrollLogToBottom()

  if (props.mode === 'assembly') {
    if (!addressed.value) await runAssemblyAddress(raw, historySnapshot)
    else await runAssemblyChat(raw, historySnapshot)
    return
  }

  const replyIndex = messages.value.length
  messages.value.push({
    role: 'leia',
    text: '……',
    mood: currentMood.value,
    source: aiReady.value ? 'ai' : 'fallback',
  })
  lastAsk = { raw, history: historySnapshot, replyIndex }
  hasLastAsk.value = true
  await runAsk()
}

/** 被點名後的第一句回答：先由 AI／規則掂量語氣定出 DC，再擲魅力檢定，照結果演三檔反應 */
async function runAssemblyAddress(raw: string, historySnapshot: LeiaChatTurn[]) {
  const history: AssemblyTurn[] = historySnapshot
    .filter((turn) => turn.role === 'player' || turn.role === 'leia')
    .map((turn) => ({ role: turn.role as 'player' | 'leia', text: turn.text }))
  sending.value = true
  const controller = new AbortController()
  abortCtrl = controller
  const src = settings.sourceFor('cutscene')
  const ctx = game.buildGalgameContextFor({
    participants: ['pc', 'npc_leia'],
    includeContinuity: false,
    jsonMode: false,
  })
  try {
    statusNote.value = '蕾婭正在掂量你這句話……'
    const evalRes = await evaluateAssemblyAddress({
      playerName: playerName.value,
      history,
      answer: raw,
      language: settings.language,
      contextBundle: ctx,
      ai: {
        ready: aiReady.value,
        provider: src.provider,
        config: src.config,
        onUsage: (u) => game.trackGalgameUsage('cutscene', src, u),
      },
      signal: controller.signal,
    })
    if (controller.signal.aborted) return
    const res = game.addressLeiaAtAssembly(raw, evalRes.dcDelta)
    if (!res) {
      statusNote.value = `無法結算檢定：${game.error ?? '狀態異常'}`
      return
    }
    addressed.value = true
    const tone = res.tone
    const mood: LeiaMood = tone === 'cold' ? 'neutral' : tone === 'snub' ? 'angry' : 'combat'
    currentMood.value = mood
    messages.value.push({
      role: 'check',
      text: tone === 'cold' ? '報上名號・魅力檢定成功' : tone === 'snub' ? '報上名號・魅力檢定失敗' : '報上名號・魅力檢定大失敗',
      source: evalRes.source,
      checkMeta: {
        baseDc: res.baseDc,
        dc: res.dc,
        dcDelta: res.dcDelta,
        rationale: evalRes.rationale,
        natural: res.natural,
        modifier: res.modifier,
        total: res.total,
        success: tone === 'cold',
      },
    })
    messages.value.push({ role: 'leia', text: evalRes.replies[tone], mood, source: evalRes.source })
    messages.value.push({
      role: 'narrator',
      text: tone === 'cold'
        ? '蕾婭收回劍鞘，轉身走回石階。隊列裡有人悄悄鬆了口氣。'
        : tone === 'snub'
          ? '隊列裡沒有人敢出聲，只有火把在風裡噼啪作響。'
          : '兩名衛兵把槍桿橫過來，穩穩堵住你向後的退路。',
      source: 'preset',
    })
    game.commitGalgameNarrative({
      sceneKey: 'cutscene_leia_assembly',
      sceneTitle: '灰石堡校場・蕾婭訓話',
      summary: `在灰石堡校場接受百夫長蕾婭點名訓話`,
      text: `${playerName.value}：「${raw}」\n\n蕾婭：${evalRes.replies[tone]}`,
      kind: 'social',
      tags: ['過場對話', '蕾婭'],
      participants: [{ id: 'npc_leia', name: '蕾婭' }],
    })
    pendingBrawl.value = res.attacked
    statusNote.value = evalRes.note || (res.attacked ? '' : '接下來可以繼續與蕾婭對話，或結束訓話回營房。')
    scrollLogToBottom()
  } catch { /* 離開時取消請求 */ }
  finally { sending.value = false; if (abortCtrl === controller) abortCtrl = null }
}

/** 點名過之後的自由對話：交給 AI 以蕾婭的身分回話 */
async function runAssemblyChat(raw: string, historySnapshot: LeiaChatTurn[], existingReplyIndex?: number) {
  const history: AssemblyTurn[] = historySnapshot
    .filter((turn) => turn.role === 'player' || turn.role === 'leia')
    .map((turn) => ({ role: turn.role as 'player' | 'leia', text: turn.text }))
  sending.value = true
  const controller = new AbortController()
  abortCtrl = controller
  const src = settings.sourceFor('cutscene')
  const ctx = game.buildGalgameContextFor({
    participants: ['pc', 'npc_leia'],
    includeContinuity: false,
    jsonMode: false,
  })
  let replyIndex: number
  if (typeof existingReplyIndex === 'number' && messages.value[existingReplyIndex]) {
    replyIndex = existingReplyIndex
    messages.value[replyIndex]!.text = '……'
    messages.value[replyIndex]!.source = aiReady.value ? 'ai' : 'fallback'
  } else {
    replyIndex = messages.value.length
    messages.value.push({
      role: 'leia',
      text: '……',
      mood: currentMood.value,
      source: aiReady.value ? 'ai' : 'fallback',
    })
  }
  lastAssemblyAsk.value = { raw, history: historySnapshot, replyIndex }
  scrollLogToBottom()
  try {
    const result = await askLeiaAtAssembly({
      playerName: playerName.value,
      history,
      message: raw,
      language: settings.language,
      contextBundle: ctx,
      ai: {
        ready: aiReady.value,
        provider: src.provider,
        config: src.config,
        onUsage: (u) => game.trackGalgameUsage('cutscene', src, u),
      },
      signal: controller.signal,
      onChunk: (text) => {
        if (controller.signal.aborted) return
        const entry = messages.value[replyIndex]
        if (entry) entry.text = text
        scrollLogToBottom()
      },
    })
    if (controller.signal.aborted) return
    const entry = messages.value[replyIndex]
    if (entry) { entry.text = result.text; entry.source = result.source }
    statusNote.value = result.note ?? ''
    game.commitGalgameNarrative({
      sceneKey: 'cutscene_leia_assembly',
      sceneTitle: '灰石堡校場・蕾婭訓話',
      summary: `在灰石堡校場與百夫長蕾婭對話`,
      text: `${playerName.value}：「${raw}」\n\n蕾婭：${result.text}`,
      kind: 'social',
      tags: ['過場對話', '蕾婭'],
      participants: [{ id: 'npc_leia', name: '蕾婭' }],
      updates: result.updates,
      intimate: result.intimate,
    })
    scrollLogToBottom()
  } catch { /* 離開時取消請求 */ }
  finally { sending.value = false; if (abortCtrl === controller) abortCtrl = null }
}

/** 檢定大失敗（或挑釁過頭）：衛兵圍上來，切進戰鬥 */
function startAssemblyBrawl() {
  if (busy.value || brawling.value || !game.state) return
  brawling.value = true
  try {
    game.startAssemblyBrawl()
  } catch (err) {
    statusNote.value = err instanceof Error ? err.message : String(err)
  } finally {
    brawling.value = false
  }
}

function exitCutscene() {
  if (props.mode === 'assembly') {
    if (busy.value || !game.state) return
    try { finishDeprivedAssembly(game.state) }
    catch (err) { statusNote.value = err instanceof Error ? err.message : String(err); return }
  }
  abortCtrl?.abort()
  sending.value = false
  emit('done')
}

// 把「重新生成／直接跳過」交給最上層的診斷彈窗按鈕呼叫（離開過場時解除，避免殘留）
game.setGalgameAiHooks({
  retry: () => retryAsk(),
  skip: () => skipAsk(),
})

onBeforeUnmount(() => {
  game.setGalgameAiHooks(null)
  abortCtrl?.abort()
  stopSlowWatch()
})
</script>

<template>
  <div class="leia-cutscene" :class="stageShake ? `shake-${stageShake}` : ''" role="dialog" aria-modal="true" :aria-label="mode === 'assembly' ? '奴隸集合・蕾婭訓話' : '地牢出口・擊敗女百夫長蕾婭'">
    <!-- 頂部場景標籤與退出按鈕（比照馬車過場風格） -->
    <div class="cut-topbar">
      <div class="top-left">
        <span class="cut-badge">
          <GameIcon name="sparkles" :size="13" />
          {{ mode === 'assembly' ? '灰石堡校場・奴隸集合' : '灰石堡地下地牢出口・女百夫長蕾婭' }}
        </span>
        <span class="mood-badge">
          當前神情：{{ LEIA_MOOD_LABEL[currentMood] }}
        </span>
        <button
          v-if="decision === 'abduct'"
          type="button"
          class="cg-toggle-btn"
          :class="{ active: showCg }"
          @click="showCg = !showCg"
        >
          {{ showCg ? '切回半身立繪' : '查看被俘 CG' }}
        </button>
      </div>
      <button v-if="mode === 'assembly'" type="button" class="skip-btn ready finish" :disabled="busy || pendingBrawl || (!addressed && !assemblyAftermath)" @click="exitCutscene">
        {{ pendingBrawl ? '先迎戰衛兵' : addressed || assemblyAftermath ? '結束訓話・與魯恩回營房 →' : '先回答蕾婭的質問' }}
      </button>
      <button v-else-if="decision" type="button" class="skip-btn ready" @click="exitCutscene">
        結束對話・離開過場 →
      </button>
      <span v-else class="pending-hint">
        請在下方完成對蕾婭的處置
      </span>
    </div>

    <!-- 上半部：Galgame 視覺舞台（地牢火把與月光背景 + 蕾婭上半身高清立繪差分／被俘 CG） -->
    <div class="gal-stage">
      <!-- 地牢出口光影背景 -->
      <div class="dungeon-bg" :class="{ 'assembly-bg': mode === 'assembly' }" aria-hidden="true">
        <div v-if="mode !== 'assembly'" class="stone-arch" />
        <div class="torch-glow" />
        <div v-if="mode !== 'assembly'" class="moon-bars" />
        <div class="stage-vignette" />
      </div>

      <!-- 劇情 CG 模式（綁架後自動揭曉，並已同步寫入冒險日誌） -->
      <Transition name="stage-fade" mode="out-in">
        <div v-if="showCg" key="cg" class="cg-showcase" :style="{ '--cg-url': `url(${LEIA_CAPTIVE_CG_URL})` }">
          <img :src="LEIA_CAPTIVE_CG_URL" alt="女百夫長蕾婭被俘捆綁 CG" class="cg-img" />
          <div class="cg-caption">✨ 劇情 CG「地牢受縛的百夫長」已收錄至冒險日誌</div>
        </div>

        <!-- 全屏 Galgame 立繪舞台（底緣貼齊視口底部，隨情緒重疊交叉漸入漸出） -->
        <div v-else key="sprite" class="sprite-stage">
          <Transition name="leia-pose">
            <img
              :key="currentMood"
              :src="portraitSrc"
              :alt="`蕾婭（${LEIA_MOOD_LABEL[currentMood]}）`"
              class="leia-bust"
              draggable="false"
            />
          </Transition>
        </div>
      </Transition>
    </div>

    <!-- 下半部：Galgame 互動對話框（預設「綁架她／放她走」+ 玩家主動提問給 AI + 結束退出） -->
    <div class="gal-panel">
      <div ref="logEl" class="chat-log">
        <div
          v-for="(m, idx) in messages"
          :key="idx"
          class="chat-row"
          :class="m.role"
        >
          <template v-if="m.role === 'check' && m.checkMeta">
            <div class="check-card" :class="m.checkMeta.success ? 'ok' : 'fail'">
              <div class="check-head">
                <span class="check-title">🎲 {{ m.text }}</span>
                <span class="check-dc">
                  基礎 DC {{ m.checkMeta.baseDc }}
                  <template v-if="m.checkMeta.dcDelta !== 0">
                    → {{ m.source === 'ai' ? 'AI 調整' : '說服調整' }} {{ m.checkMeta.dcDelta > 0 ? `+${m.checkMeta.dcDelta}` : m.checkMeta.dcDelta }} →
                  </template>
                  <b>最終 DC {{ m.checkMeta.dc }}</b>
                </span>
              </div>
              <div class="check-roll">
                魅力檢定：d20(<b>{{ m.checkMeta.natural }}</b>) {{ m.checkMeta.modifier >= 0 ? '+' : '' }}{{ m.checkMeta.modifier }} ＝ <b>{{ m.checkMeta.total }}</b> vs DC {{ m.checkMeta.dc }}
                <strong class="check-verdict">{{ m.checkMeta.success ? '【成功】' : '【失敗】' }}</strong>
              </div>
              <div v-if="m.checkMeta.rationale" class="check-reason">
                判定理由：{{ m.checkMeta.rationale }}
              </div>
            </div>
          </template>
          <template v-else>
            <div v-if="m.role !== 'narrator'" class="chat-meta">
              <span class="chat-speaker">{{ m.role === 'leia' ? '蕾婭' : playerName }}</span>
              <span v-if="m.role === 'leia' && m.mood" class="mood-tag">{{ LEIA_MOOD_LABEL[m.mood] }}</span>
              <span v-if="m.role === 'leia' && m.source === 'ai'" class="src-tag ai">AI 回應</span>
              <span v-else-if="m.role === 'leia' && m.source === 'fallback'" class="src-tag fallback">備援劇本</span>
            </div>
            <p class="chat-bubble" :class="{ narrator: m.role === 'narrator' }">
              {{ m.text }}<span v-if="sending && idx === messages.length - 1" class="caret" />
            </p>
          </template>
        </div>
      </div>

      <p v-if="statusNote" class="status-note">{{ statusNote }}</p>

      <!-- 主動說服蕾婭加入隊伍的專屬表單（基礎 DC 18，AI 依說服方式動態調整 DC） -->
      <form v-if="recruitOpen && !decision && !recruitTried" class="recruit-drawer" @submit.prevent="submitRecruitPersuasion">
        <div class="recruit-head">
          <span>✨ 說服蕾婭加入隊伍（基礎魅力檢定 <b>DC {{ RECRUIT_LEIA_BASE_DC }}</b>・寫下說服方式，AI 將據此調整 DC 難度 -6 ～ +6）</span>
          <button type="button" class="recruit-close" :disabled="busy" @click="recruitOpen = false">收起</button>
        </div>
        <div class="recruit-hints">
          <button
            v-for="h in RECRUIT_HINTS"
            :key="h"
            type="button"
            class="hint-chip"
            :disabled="busy"
            @click="recruitApproach = h"
          >
            {{ h }}
          </button>
        </div>
        <div class="recruit-input-row">
          <input
            v-model="recruitApproach"
            type="text"
            class="chat-input"
            maxlength="240"
            :disabled="busy"
            placeholder="寫下你說服蕾婭的方式、承諾或切入點…（留空則按標準 DC 18 直接檢定）"
          />
          <button type="submit" class="recruit-go-btn" :disabled="busy">
            {{ recruiting ? 'AI 評估難度並擲骰中…' : (recruitApproach.trim() ? '提交說服（AI 調 DC 並擲骰）' : '按 DC 18 直接擲骰') }}
          </button>
        </div>
      </form>

      <div class="chat-controls">
        <!-- 選項列：未決斷時彈「說服加入隊伍 (DC 18)」「綁架她」「放她走」與快捷提問；決斷後顯示退出按鈕 -->
        <div v-if="mode !== 'assembly'" class="preset-row">
          <template v-if="!decision">
            <button
              type="button"
              class="preset-btn recruit"
              :class="{ active: recruitOpen }"
              :disabled="busy || recruitTried"
              @click="recruitOpen = !recruitOpen"
            >
              {{ recruitTried ? '「說服加入隊伍」（已失敗）' : `「說服她加入隊伍」（DC ${RECRUIT_LEIA_BASE_DC}・可寫方式調難度）` }}
            </button>
            <button
              type="button"
              class="preset-btn abduct"
              :disabled="busy"
              @click="chooseDecision('abduct')"
            >
              「綁架她」（五花大綁帶走・收錄 CG）
            </button>
            <button
              type="button"
              class="preset-btn release"
              :disabled="busy"
              @click="chooseDecision('release')"
            >
              「放她走」（饒她一命・讓開去路）
            </button>
            <button
              v-for="q in QUICK_QUESTIONS"
              :key="q"
              type="button"
              class="preset-btn ask"
              :disabled="busy"
              @click="sendCustomMessage(q)"
            >
              {{ q }}
            </button>
          </template>

          <template v-else>
            <span class="decision-done">
              {{
                decision === 'recruit'
                  ? '✓ 蕾婭已被說服並以自願參戰隊友身分加入隊伍！'
                  : decision === 'abduct'
                    ? '✓ 已將蕾婭綁走隨行（CG 已存入冒險日誌）'
                    : '✓ 已放蕾婭離開（地牢出口已暢通）'
              }}
            </span>
            <button
              type="button"
              class="proceed-btn"
              :disabled="busy"
              @click="exitCutscene"
            >
              結束對話・退出過場 →
            </button>
          </template>
        </div>

        <!-- 玩家主動行動／提問輸入列（交給 AI，即時切換立繪表情） -->
        <div v-if="pendingBrawl" class="brawl-row">
          <span class="brawl-hint">衛兵已經圍上來，退無可退。</span>
          <button type="button" class="brawl-btn" :disabled="busy || brawling" @click="startAssemblyBrawl">
            ▶ 迎戰衛兵
          </button>
        </div>
        <form class="input-row" @submit.prevent="sendCustomMessage()">
          <input
            ref="inputEl"
            v-model="inputText"
            type="text"
            class="chat-input"
            :maxlength="mode === 'assembly' ? 400 : 200"
            :disabled="busy || pendingBrawl"
            :placeholder="mode === 'assembly'
              ? (addressed ? '繼續回應蕾婭……' : '蕾婭正在等你回答：你叫什麼名字，從哪兒被撿來的？')
              : aiReady ? '輸入你的主動行動或想問蕾婭的問題…（交給 AI 回應並切換立繪差分）' : '輸入你的主動行動或想問蕾婭的問題…（未配 API Key 時將自動走備援回應）'"
          />
          <button type="submit" class="send-btn" :disabled="busy || !inputText.trim()">
            {{ sending ? '蕾婭回應中…' : mode === 'assembly' && !addressed ? '回答蕾婭（擲魅力檢定）' : '主動行動（發給 AI）' }}
          </button>
          <button
            v-if="canRegenerateLast"
            type="button"
            class="regen-btn"
            :disabled="busy"
            title="對上一句回應不滿意或未成功破甲？帶入最新破甲提示詞原地重新生成"
            @click="regenerateLastReply"
          >
            🔄 重新生成
          </button>
        </form>
      </div>
    </div>
  </div>
</template>

<style scoped>
.leia-cutscene.shake-light { animation: leia-shake-light 0.32s ease-out; }
.leia-cutscene.shake-heavy { animation: leia-shake-heavy 0.42s ease-out; }
@keyframes leia-shake-light {
  0%, 100% { transform: translate3d(0, 0, 0); }
  25% { transform: translate3d(-5px, 2px, 0); }
  55% { transform: translate3d(5px, -2px, 0); }
}
@keyframes leia-shake-heavy {
  0%, 100% { transform: translate3d(0, 0, 0); }
  15% { transform: translate3d(-11px, 5px, 0); }
  38% { transform: translate3d(10px, -5px, 0); }
  62% { transform: translate3d(-6px, 4px, 0); }
}
.leia-cutscene {
  position: fixed;
  inset: 0;
  z-index: 950;
  display: flex;
  flex-direction: column;
  background: #0c0d12;
  color: #efe6d5;
  font-family: var(--font-body, "Noto Serif TC", "Microsoft JhengHei", serif);
  overflow: hidden;
}

.cut-topbar {
  position: absolute;
  top: 12px;
  left: 16px;
  right: 16px;
  z-index: 10;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  pointer-events: none;
}
.cut-topbar > * { pointer-events: auto; }
.top-left { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }

.cut-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 12px;
  border-radius: 999px;
  background: rgba(16, 18, 24, 0.82);
  border: 1px solid rgba(226, 188, 118, 0.5);
  color: #f3d79e;
  font-size: 12px;
  letter-spacing: 0.04em;
  backdrop-filter: blur(6px);
}
.mood-badge {
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(34, 24, 22, 0.78);
  border: 1px solid rgba(214, 152, 118, 0.4);
  color: #f0ccb2;
  font-size: 11.5px;
}
.cg-toggle-btn {
  padding: 4px 12px;
  border-radius: 999px;
  border: 1px solid rgba(240, 198, 114, 0.65);
  background: rgba(92, 54, 28, 0.82);
  color: #ffe8ba;
  font-size: 12px;
  cursor: pointer;
  transition: all 0.16s ease;
}
.cg-toggle-btn.active,
.cg-toggle-btn:hover {
  background: rgba(146, 86, 36, 0.94);
  color: #fff8e8;
}

.skip-btn {
  padding: 5px 14px;
  border-radius: 999px;
  border: 1px solid rgba(235, 224, 200, 0.34);
  background: rgba(18, 18, 22, 0.78);
  color: #dcd1bc;
  font-size: 12px;
  cursor: pointer;
  transition: all 0.16s ease;
}
.skip-btn:hover {
  background: rgba(58, 46, 30, 0.9);
  color: #fff6e2;
  border-color: rgba(238, 198, 122, 0.72);
}

/* 全屏 Galgame 立繪舞台 */
.gal-stage {
  position: fixed;
  inset: 0;
  z-index: 1;
  width: 100%;
  height: 100%;
  overflow: hidden;
  display: flex;
  align-items: flex-end;
  justify-content: center;
}

.dungeon-bg {
  position: absolute;
  inset: 0;
  background:
    radial-gradient(ellipse 56% 72% at 50% 42%, rgba(72, 56, 46, 0.52) 0%, rgba(20, 20, 26, 0.92) 72%, #0c0d12 100%),
    linear-gradient(180deg, #161a24 0%, #1d1917 58%, #13100e 100%);
}
/* 校場為露天夜景；沿用同一舞台與火光，不顯示地牢拱門及鐵欄。 */
.dungeon-bg.assembly-bg {
  background:
    radial-gradient(ellipse at 72% 14%, rgba(175, 193, 219, .25), transparent 25%),
    linear-gradient(180deg, #101a30 0%, #28364a 55%, #343439 56%, #171b20 100%);
}
.stone-arch {
  position: absolute;
  inset: 0;
  opacity: 0.22;
  background-image:
    repeating-linear-gradient(0deg, transparent 0 46px, rgba(0, 0, 0, 0.55) 46px 48px),
    repeating-linear-gradient(90deg, transparent 0 92px, rgba(0, 0, 0, 0.45) 92px 94px);
}
.torch-glow {
  position: absolute;
  left: -6%;
  top: 8%;
  width: 50%;
  height: 85%;
  background: radial-gradient(circle at 26% 38%, rgba(255, 160, 74, 0.24) 0%, rgba(210, 96, 36, 0.1) 36%, transparent 72%);
  animation: torch-flicker 3.6s ease-in-out infinite;
}
.moon-bars {
  position: absolute;
  right: 4%;
  top: -10%;
  width: 44%;
  height: 115%;
  transform: skewX(-18deg);
  background:
    repeating-linear-gradient(90deg, rgba(190, 212, 244, 0.085) 0 36px, transparent 36px 56px),
    radial-gradient(ellipse at 65% 25%, rgba(164, 194, 238, 0.16) 0%, transparent 68%);
  mask-image: linear-gradient(180deg, rgba(0, 0, 0, 0.85) 0%, rgba(0, 0, 0, 0.1) 92%);
}
.stage-vignette {
  position: absolute;
  inset: 0;
  background:
    radial-gradient(ellipse 80% 80% at 50% 48%, transparent 45%, rgba(6, 6, 9, 0.72) 100%),
    linear-gradient(180deg, rgba(8, 9, 13, 0.45) 0%, transparent 18%, transparent 82%, rgba(14, 11, 9, 0.75) 100%);
}
@keyframes torch-flicker {
  0%, 100% { opacity: 0.86; transform: scale(1); }
  50% { opacity: 1; transform: scale(1.04); }
}

.sprite-stage {
  position: relative;
  z-index: 2;
  height: 100%;
  width: 100%;
  display: flex;
  align-items: flex-end;
  justify-content: center;
}

.leia-bust {
  position: absolute;
  bottom: 0;
  left: 50%;
  transform: translateX(-50%);
  height: min(94dvh, 920px);
  max-width: 96vw;
  width: auto;
  object-fit: contain;
  object-position: bottom center;
  filter: drop-shadow(0 14px 34px rgba(0, 0, 0, 0.72)) drop-shadow(0 0 22px rgba(255, 198, 134, 0.16));
  user-select: none;
  will-change: opacity, transform, filter;
}

.leia-pose-enter-active {
  transition: opacity 0.56s cubic-bezier(0.22, 1, 0.36, 1), transform 0.56s cubic-bezier(0.22, 1, 0.36, 1), filter 0.52s ease;
}
.leia-pose-leave-active {
  transition: opacity 0.44s cubic-bezier(0.4, 0, 0.2, 1), transform 0.44s cubic-bezier(0.4, 0, 0.2, 1), filter 0.44s ease;
}
.leia-pose-enter-from {
  opacity: 0;
  transform: translateX(-50%) translateY(14px) scale(0.985);
  filter: brightness(1.06) blur(1.2px);
}
.leia-pose-leave-to {
  opacity: 0;
  transform: translateX(-50%) translateY(-6px) scale(0.992);
  filter: brightness(0.95) blur(1px);
}

/* 劇情 CG：整張鋪滿舞台（全屏 fixed 的 .gal-stage），不再縮成中間一張小卡 */
.cg-showcase {
  position: absolute;
  inset: 0;
  z-index: 3;
  display: block;
  padding: 0;
  background: #0c0d12;
}
.cg-img {
  display: block;
  width: 100%;
  height: 100%;
  max-width: none;
  max-height: none;
  border: 0;
  border-radius: 0;
  box-shadow: none;
  /* cover：不留黑邊、不變形；object-position 讓人物（臉偏上）不被切到 */
  object-fit: cover;
  object-position: center 38%;
  user-select: none;
}
@media (max-width: 768px) {
  /* 竖屏放不下這張橫圖：同一張圖先糊一層鋪滿當背景（不留黑邊），前景完整不裁 */
  .cg-showcase { overflow: hidden; isolation: isolate; }
  .cg-showcase::before {
    content: '';
    position: absolute;
    inset: -6%;
    background-image: var(--cg-url);
    background-size: cover;
    background-position: 42% 30%;
    filter: blur(22px) brightness(0.42) saturate(0.9);
    z-index: 0;
  }
  .cg-img {
    position: relative;
    z-index: 1;
    object-fit: contain;
    object-position: center 42%;
    /* 上下缘淡出，让清晰圖和模糊背景自然衔接，不出硬边 */
    -webkit-mask-image: linear-gradient(180deg, transparent 0%, #000 5%, #000 95%, transparent 100%);
    mask-image: linear-gradient(180deg, transparent 0%, #000 5%, #000 95%, transparent 100%);
  }
}
.cg-caption {
  position: absolute;
  bottom: 18px;
  left: 50%;
  transform: translateX(-50%);
  padding: 5px 14px;
  border-radius: 999px;
  background: rgba(16, 12, 10, 0.84);
  border: 1px solid rgba(235, 194, 114, 0.55);
  color: #f6ddb0;
  font-size: 12px;
  white-space: nowrap;
  backdrop-filter: blur(6px);
}

.stage-fade-enter-active,
.stage-fade-leave-active { transition: opacity 0.28s ease; }
.stage-fade-enter-from,
.stage-fade-leave-to { opacity: 0; }

/* 下半部半透明 Galgame 對話與選項面板（貼底懸浮於全屏立繪前方） */
.gal-panel {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 6;
  height: clamp(232px, 38vh, 348px);
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px max(16px, calc((100vw - 980px) / 2)) 14px;
  background: linear-gradient(180deg, rgba(12, 11, 16, 0.42) 0%, rgba(9, 9, 14, 0.72) 100%);
  border-top: 1px solid rgba(232, 198, 132, 0.32);
  box-shadow: 0 -14px 36px rgba(0, 0, 0, 0.42);
  backdrop-filter: blur(5px);
}

.chat-log {
  flex: 1 1 auto;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-right: 4px;
}

.chat-row {
  display: flex;
  flex-direction: column;
  gap: 3px;
  max-width: 94%;
}
.chat-row.player { align-self: flex-end; align-items: flex-end; }
.chat-row.leia { align-self: flex-start; align-items: flex-start; }
.chat-row.narrator { align-self: center; max-width: 96%; }

.chat-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: #bda988;
}
.chat-speaker { font-weight: 700; color: #f2c882; }
.chat-row.player .chat-speaker { color: #a8d2f4; }

.mood-tag {
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 999px;
  background: rgba(152, 64, 72, 0.28);
  border: 1px solid rgba(224, 134, 142, 0.45);
  color: #f4c2c8;
}
.src-tag {
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.16);
}
.src-tag.ai {
  background: rgba(48, 128, 92, 0.26);
  border-color: rgba(102, 214, 162, 0.45);
  color: #9ce8c2;
}
.src-tag.fallback {
  background: rgba(146, 106, 46, 0.24);
  border-color: rgba(228, 186, 108, 0.4);
  color: #e4c488;
}

.chat-bubble {
  margin: 0;
  padding: 8px 13px;
  border-radius: 10px;
  font-size: 14px;
  line-height: 1.62;
  background: rgba(42, 33, 25, 0.88);
  border: 1px solid rgba(214, 178, 114, 0.28);
  color: #f4ebd8;
  white-space: pre-wrap;
}
.chat-row.player .chat-bubble {
  background: rgba(30, 48, 66, 0.8);
  border-color: rgba(128, 178, 224, 0.36);
  color: #e2f0fc;
}
.chat-bubble.narrator {
  background: rgba(88, 66, 36, 0.26);
  border-color: rgba(226, 186, 106, 0.42);
  color: #f3dba4;
  font-size: 12.5px;
  padding: 6px 12px;
}

.caret {
  display: inline-block;
  width: 7px;
  height: 14px;
  margin-left: 3px;
  vertical-align: -2px;
  background: #f0cc82;
  animation: blink 0.8s steps(1) infinite;
}
@keyframes blink { 50% { opacity: 0; } }

.status-note {
  margin: 0;
  font-size: 11px;
  color: #e2be82;
}

.chat-controls {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.preset-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.preset-btn {
  padding: 6px 14px;
  border-radius: 8px;
  border: 1px solid rgba(224, 188, 118, 0.5);
  background: rgba(54, 41, 26, 0.9);
  color: #f6e4bc;
  font-size: 13px;
  cursor: pointer;
  transition: all 0.15s ease;
}
.preset-btn.abduct {
  border-color: rgba(224, 118, 118, 0.65);
  background: linear-gradient(135deg, rgba(114, 34, 42, 0.92), rgba(76, 22, 30, 0.94));
  color: #ffe2e2;
  font-weight: 700;
}
.preset-btn.release {
  border-color: rgba(232, 194, 112, 0.68);
  background: linear-gradient(135deg, rgba(84, 62, 28, 0.92), rgba(58, 42, 18, 0.94));
  color: #fff0cb;
  font-weight: 700;
}
.preset-btn.ask {
  font-size: 12px;
  padding: 5px 11px;
  background: rgba(34, 32, 28, 0.86);
  border-color: rgba(194, 168, 122, 0.38);
  color: #ddd0b6;
}
.preset-btn:hover:not(:disabled) {
  filter: brightness(1.14);
  transform: translateY(-1px);
}
.preset-btn:disabled { opacity: 0.45; cursor: not-allowed; }

.decision-done {
  font-size: 12.5px;
  color: #f2d494;
  font-weight: 700;
}

.proceed-btn {
  margin-left: auto;
  padding: 7px 18px;
  border-radius: 8px;
  border: 1px solid #f0c975;
  background: linear-gradient(135deg, #b87e2d, #8d581a);
  color: #fff7e6;
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.03em;
  cursor: pointer;
  box-shadow: 0 3px 12px rgba(184, 126, 45, 0.35);
  transition: transform 0.14s ease, filter 0.14s ease;
}
.proceed-btn:hover:not(:disabled) {
  filter: brightness(1.12);
  transform: translateY(-1px);
}
.proceed-btn:disabled { opacity: 0.5; cursor: not-allowed; }

.input-row { display: flex; gap: 8px; }
.chat-input {
  flex: 1 1 auto;
  padding: 8px 12px;
  border-radius: 8px;
  border: 1px solid rgba(208, 180, 130, 0.38);
  background: rgba(24, 21, 18, 0.95);
  color: #f5ebd8;
  font-size: 13.5px;
  outline: none;
}
.chat-input:focus {
  border-color: #eab968;
  box-shadow: 0 0 0 2px rgba(234, 185, 104, 0.2);
}
.send-btn {
  flex: 0 0 auto;
  padding: 8px 16px;
  border-radius: 8px;
  border: 1px solid rgba(114, 198, 162, 0.55);
  background: rgba(30, 74, 58, 0.9);
  color: #d6f7e7;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.15s ease;
}
.send-btn:hover:not(:disabled) { background: rgba(42, 102, 80, 0.96); }
.send-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.regen-btn {
  padding: 9px 14px;
  border-radius: 9px;
  border: 1px solid rgba(236, 192, 108, 0.52);
  background: rgba(88, 60, 26, 0.72);
  color: #fae5b8;
  font-size: 0.84rem;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.16s ease, border-color 0.16s ease;
}
.regen-btn:hover:not(:disabled) {
  background: rgba(120, 82, 34, 0.88);
  border-color: rgba(248, 212, 134, 0.82);
}
.regen-btn:disabled { opacity: 0.45; cursor: not-allowed; }

.brawl-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 8px;
  padding: 8px 12px;
  border-radius: 8px;
  border: 1px solid rgba(214, 92, 74, 0.55);
  background: rgba(58, 20, 16, 0.9);
}
.brawl-hint { color: #f0b9a8; font-size: 12.5px; }
.brawl-btn {
  flex: 0 0 auto;
  padding: 8px 18px;
  border-radius: 8px;
  border: 1px solid rgba(240, 140, 110, 0.7);
  background: linear-gradient(135deg, rgba(150, 44, 30, 0.95), rgba(104, 26, 18, 0.98));
  color: #ffe9dd;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.15s ease;
}
.brawl-btn:hover:not(:disabled) { background: linear-gradient(135deg, rgba(176, 56, 38, 0.98), rgba(122, 32, 22, 1)); }
.brawl-btn:disabled { opacity: 0.5; cursor: not-allowed; }

.pending-hint {
  padding: 5px 12px;
  border-radius: 999px;
  border: 1px solid rgba(232, 194, 114, 0.35);
  background: rgba(18, 16, 14, 0.78);
  color: #e6cfa0;
  font-size: 11.5px;
}
.skip-btn.ready {
  border-color: rgba(242, 204, 122, 0.75);
  background: linear-gradient(135deg, rgba(164, 108, 36, 0.92), rgba(118, 72, 22, 0.95));
  color: #fff8e6;
  font-weight: 700;
}

.preset-btn.recruit {
  border-color: rgba(114, 214, 162, 0.72);
  background: linear-gradient(135deg, rgba(28, 92, 68, 0.94), rgba(18, 62, 46, 0.96));
  color: #dcffec;
  font-weight: 700;
}
.preset-btn.recruit.active {
  box-shadow: 0 0 0 2px rgba(114, 214, 162, 0.35);
}

.check-card {
  padding: 9px 13px;
  border-radius: 10px;
  border: 1px solid rgba(224, 188, 116, 0.45);
  background: rgba(26, 22, 18, 0.92);
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12.5px;
}
.check-card.ok {
  border-color: rgba(102, 218, 156, 0.65);
  background: rgba(20, 44, 34, 0.88);
}
.check-card.fail {
  border-color: rgba(226, 118, 112, 0.62);
  background: rgba(52, 22, 24, 0.88);
}
.check-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.check-title {
  font-weight: 700;
  color: #f6e4bc;
}
.check-dc {
  font-size: 12px;
  color: #e6cfa0;
}
.check-roll {
  color: #f4ebd8;
  font-size: 13px;
}
.check-card.ok .check-verdict { color: #7ef2b4; margin-left: 6px; }
.check-card.fail .check-verdict { color: #ff9a92; margin-left: 6px; }
.check-reason {
  font-size: 11.5px;
  color: #d6c8ae;
}

.recruit-drawer {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid rgba(114, 214, 162, 0.48);
  background: rgba(16, 30, 26, 0.92);
}
.recruit-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  color: #c9f2dc;
}
.recruit-close {
  padding: 2px 9px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.22);
  background: transparent;
  color: #c7d9ce;
  font-size: 11px;
  cursor: pointer;
}
.recruit-hints {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.hint-chip {
  padding: 4px 10px;
  border-radius: 6px;
  border: 1px solid rgba(124, 206, 166, 0.34);
  background: rgba(28, 52, 44, 0.8);
  color: #d6f0e3;
  font-size: 11.5px;
  text-align: left;
  cursor: pointer;
}
.hint-chip:hover:not(:disabled) {
  background: rgba(38, 72, 60, 0.92);
}
.recruit-input-row {
  display: flex;
  gap: 8px;
}
.recruit-go-btn {
  flex: 0 0 auto;
  padding: 8px 15px;
  border-radius: 8px;
  border: 1px solid rgba(122, 230, 174, 0.72);
  background: linear-gradient(135deg, #27885e, #1b6043);
  color: #ecfff5;
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
}
.recruit-go-btn:hover:not(:disabled) { filter: brightness(1.1); }
.recruit-go-btn:disabled { opacity: 0.48; cursor: not-allowed; }

@media (max-width: 768px), (max-height: 500px) and (pointer: coarse) {
  .cut-topbar {
    top: max(8px, env(safe-area-inset-top, 0px));
    left: max(10px, env(safe-area-inset-left, 0px));
    right: max(10px, env(safe-area-inset-right, 0px));
    gap: 6px;
  }
  .cut-badge, .mood-badge, .cg-toggle-btn, .skip-btn { font-size: 11px; padding: 4px 9px; }
  /* 豎屏手機下對話框貼底佔 ~38-44dvh，將立繪與 CG 主體上移至對話框上方安全區，避免 1:1 半身立繪整張被對話框蓋住看不見 */
  .leia-bust {
    bottom: clamp(210px, 36dvh, 330px);
    height: min(56dvh, 520px);
    max-width: 94vw;
  }
  .cg-showcase {
    padding-bottom: clamp(210px, 36dvh, 330px);
    box-sizing: border-box;
  }
  .cg-caption { bottom: clamp(222px, 38dvh, 342px); }
  .gal-panel {
    height: clamp(215px, 39dvh, 340px);
    padding: 10px 12px max(12px, env(safe-area-inset-bottom, 0px));
  }
  .recruit-drawer { max-height: 40dvh; overflow-y: auto; }
  .recruit-input-row { flex-wrap: wrap; }
  .recruit-go-btn { min-height: 40px; }
}
@media (max-height: 500px) and (pointer: coarse) {
  .leia-bust {
    bottom: clamp(120px, 30dvh, 180px);
    height: min(68dvh, 320px);
    max-width: 68vw;
  }
  .cg-showcase { padding-bottom: clamp(120px, 30dvh, 180px); }
  .cg-caption { bottom: clamp(130px, 32dvh, 190px); }
  .gal-panel { height: clamp(142px, 42dvh, 200px); }
}
</style>

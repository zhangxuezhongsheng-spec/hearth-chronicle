<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useGame } from '@/stores/game'
import {
  buildDiceLoadout,
  FARKLE_MAX_SPECIAL_DICE,
  FARKLE_TOTAL_DICE,
  getFarkleDieDef,
  ownedSpecialDice,
  pickNpcSpecialDice,
  rollDieFace,
  type FarkleDieId,
} from '@/engine/farkleDice'
import {
  analyzeActiveDice,
  decideNpcFarkleMove,
  evaluateFarkleSelection,
  FARKLE_STAKES,
  isDieWildActive,
  resolveNpcFarklePersonality,
  type FarklePersonality,
  type FarkleStakeTier,
  type TableDieInstance,
} from '@/engine/farkleEngine'
import { pickFarkleLine, type FarkleDialogueEvent } from '@/engine/farkleDialogue'
import type { CampFarkleSettlementResult, FarkleTurnLogEntry } from '@/engine/campActivities'
import { tavernAudio } from '@/engine/tavernAudio'
import {
  playFarkleBank,
  playFarkleBust,
  playFarkleHotDice,
  playFarklePick,
  playFarkleResult,
} from '@/fx/combatSfx'
import { createFarkleBoard3D, type FarkleBoard3DController, type FarkleBoardDieState } from './farkleBoard3D'
import Avatar from '@/components/ui/Avatar.vue'
import { hasFlag } from '@/engine/storyFlags'
import { campCompanions } from '@/engine/campRoster'

const props = defineProps<{
  open: boolean
  initialOpponentId?: string | null
}>()

const emit = defineEmits<{
  close: []
  settled: [summary: string, outcome: 'win' | 'lose']
}>()

const game = useGame()

type Phase = 'setup' | 'opening' | 'playing' | 'finished' | 'closing'

const phase = ref<Phase>('setup')
const stakeTier = ref<FarkleStakeTier>('tavern')
const freePlay = ref(false)
const opponentId = ref<string>('')
const selectedSpecials = ref<FarkleDieId[]>([])
const showRules = ref(false)

// 對局核心狀態
const turn = ref<'player' | 'npc'>('player')
const playerScore = ref(0)
const npcScore = ref(0)
const turnPoints = ref(0)
const rolling = ref(false)
const rolledThisStep = ref(false)
const bustBanner = ref(false)
const hotBanner = ref(false)
const winner = ref<'player' | 'npc' | null>(null)
const settlement = ref<CampFarkleSettlementResult | null>(null)
const dice = ref<TableDieInstance[]>([])
const playerLoadout = ref<FarkleDieId[]>(buildDiceLoadout([]))
const npcLoadout = ref<FarkleDieId[]>(buildDiceLoadout([]))
const npcSpecialIds = ref<FarkleDieId[]>([])
const matchTurns = ref<FarkleTurnLogEntry[]>([])
const matchRound = ref(1)
const lastRolledSnapshot = ref<{ values: number[]; specialNotes: string[] }>({ values: [], specialNotes: [] })

// NPC 隱藏性格與台詞氣泡
const npcPersonality = ref<FarklePersonality>('steady')
const npcSpeech = ref('')
const speechTick = ref(0)
const recentLines: string[] = []

// 3D 畫布控制與 WebGL 降級狀態
const stageHost = ref<HTMLElement | null>(null)
const webglFallback = ref(false)
let board3D: FarkleBoard3DController | null = null
let resizeObs: ResizeObserver | null = null
let runToken = 0
let idleTimer: number | null = null

const tutorialMatch = computed(() => !!game.state && game.state.origin === 'deprived'
  && game.state.campSession?.place === 'barracks'
  && hasFlag(game.state, 'deprived_tutorial_camp_started')
  && !hasFlag(game.state, 'deprived_tutorial_dice_done')
  && !hasFlag(game.state, 'deprived_tutorial_sleep_done') || (phase.value === 'finished' && !!settlement.value?.tutorialOutcome))
const companions = computed(() => campCompanions(game.state))
const pcName = computed(() => game.state?.party.find((m) => m.isPlayer)?.name ?? '你')
const playerMoney = computed(() => game.state?.money_cc ?? 0)
const ownedList = computed(() => ownedSpecialDice(game.state))
const currentStake = computed(() => FARKLE_STAKES.find((s) => s.tier === stakeTier.value) ?? FARKLE_STAKES[1]!)
const canAffordStake = computed(() => freePlay.value || playerMoney.value >= currentStake.value.stakeCc)
const effectiveStakeCc = computed(() => (tutorialMatch.value || freePlay.value || playerMoney.value < currentStake.value.stakeCc ? 0 : currentStake.value.stakeCc))

const currentOpponent = computed(() => {
  if (tutorialMatch.value) {
    const rune = companions.value.find((m) => m.id === 'npc_rune')
    return { id: rune?.id ?? null, name: '魯恩', char: rune ?? null, tags: ['cunning'] }
  }
  const chosen = companions.value.find((m) => m.id === opponentId.value) ?? companions.value[0]
  if (chosen) {
    return {
      id: chosen.id,
      name: chosen.name,
      char: chosen,
      tags: [...(chosen.tags ?? []), chosen.class, chosen.race].filter(Boolean),
    }
  }
  const indoor = game.state?.campSession?.place !== 'camp'
  return {
    id: null,
    name: indoor ? '旅店老夥計' : '過路旅人',
    char: null,
    tags: ['tavern'],
  }
})

// 預覽 NPC 本場攜帶的特殊骰數量（僅顯示異色外觀，絕不劇透機率）
const previewNpcSpecials = computed(() => {
  const opp = currentOpponent.value
  const pers = resolveNpcFarklePersonality(opp.id, opp.name, opp.tags)
  return pickNpcSpecialDice(opp.id ?? opp.name, pers, stakeTier.value)
})

const activeDiceList = computed(() => dice.value.filter((d) => !d.locked))
const lockedDiceList = computed(() => dice.value.filter((d) => d.locked))
const selectedDiceList = computed(() => dice.value.filter((d) => !d.locked && d.selected))

const tableAnalysis = computed(() => {
  if (!rolledThisStep.value || rolling.value) {
    return { isBust: false, scorableIndices: new Set<number>(), validSubsets: [], bestSubset: null }
  }
  return analyzeActiveDice(
    activeDiceList.value.map((d) => ({ value: d.value, wild: isDieWildActive(d.dieId, d.value) })),
  )
})

const scorableSlotSet = computed(() => {
  const set = new Set<number>()
  for (const idx of tableAnalysis.value.scorableIndices) {
    const d = activeDiceList.value[idx]
    if (d) set.add(d.slot)
  }
  return set
})

const selectionEval = computed(() =>
  evaluateFarkleSelection(
    selectedDiceList.value.map((d) => ({ value: d.value, wild: isDieWildActive(d.dieId, d.value) })),
  ),
)

const previewTurnTotal = computed(() => turnPoints.value + (selectionEval.value.valid ? selectionEval.value.score : 0))
const remainingAfterSelect = computed(() => activeDiceList.value.length - selectedDiceList.value.length)
const willTriggerHotDice = computed(() => selectionEval.value.valid && remainingAfterSelect.value === 0 && activeDiceList.value.length > 0)
const canPlayerAct = computed(() => phase.value === 'playing' && turn.value === 'player' && !rolling.value && !bustBanner.value)
const canLockOrBank = computed(() => canPlayerAct.value && rolledThisStep.value && selectionEval.value.valid && selectionEval.value.score > 0)

function clearIdleTimer() {
  if (idleTimer != null) {
    window.clearTimeout(idleTimer)
    idleTimer = null
  }
}

function scheduleIdleTaunt(firstDelayMs = 10500) {
  clearIdleTimer()
  if (!props.open || phase.value !== 'playing' || turn.value !== 'player' || rolling.value || bustBanner.value) return
  const tok = runToken
  idleTimer = window.setTimeout(() => {
    if (tok !== runToken || phase.value !== 'playing' || turn.value !== 'player' || rolling.value) return
    sayLine('idle')
    scheduleIdleTaunt(14000)
  }, firstDelayMs)
}

function sayLine(ev: FarkleDialogueEvent) {
  const line = pickFarkleLine(npcPersonality.value, ev, recentLines)
  if (!line) return
  npcSpeech.value = line
  speechTick.value++
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => window.setTimeout(r, ms))
}

function withTimeout(p: Promise<void>, ms: number): Promise<void> {
  return new Promise((resolve) => {
    let settled = false
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true
        resolve()
      }
    }, ms)
    p.then(
      () => {
        if (!settled) {
          settled = true
          window.clearTimeout(timer)
          resolve()
        }
      },
      () => {
        if (!settled) {
          settled = true
          window.clearTimeout(timer)
          resolve()
        }
      },
    )
  })
}

function makeBoardStates(list: TableDieInstance[]): FarkleBoardDieState[] {
  const scorable = scorableSlotSet.value
  return list.map((d) => ({
    slot: d.slot,
    dieId: d.dieId,
    value: d.value,
    locked: d.locked,
    selected: d.selected,
    scorable: turn.value === 'player' && rolledThisStep.value && !rolling.value && scorable.has(d.slot),
  }))
}

function syncBoardVisuals() {
  board3D?.syncState(makeBoardStates(dice.value))
}

// 準備階段：點選特殊骰（上限 3 顆，受行囊持有數量限制）
function countSelectedSpecial(id: FarkleDieId): number {
  return selectedSpecials.value.filter((x) => x === id).length
}

function addSpecialDie(id: FarkleDieId, maxQty: number) {
  if (selectedSpecials.value.length >= FARKLE_MAX_SPECIAL_DICE) return
  if (countSelectedSpecial(id) >= maxQty) return
  selectedSpecials.value = [...selectedSpecials.value, id]
  playFarklePick(true)
}

function removeSpecialDie(id: FarkleDieId) {
  const idx = selectedSpecials.value.lastIndexOf(id)
  if (idx < 0) return
  const next = [...selectedSpecials.value]
  next.splice(idx, 1)
  selectedSpecials.value = next
  playFarklePick(false)
}

function resetDiceForTurn(who: 'player' | 'npc') {
  const loadout = who === 'player' ? playerLoadout.value : npcLoadout.value
  dice.value = loadout.map((dieId, idx) => ({
    slot: idx,
    dieId,
    value: 1,
    locked: false,
    selected: false,
  }))
  turnPoints.value = 0
  rolledThisStep.value = false
  bustBanner.value = false
  hotBanner.value = false
  board3D?.clearDice()
}

function initBoard3D() {
  disposeBoard3D()
  const host = stageHost.value
  if (!host) return
  const ctrl = createFarkleBoard3D(host, {
    onDieClick: (slot) => handleDieClick(slot),
  })
  if (!ctrl) {
    webglFallback.value = true
    return
  }
  webglFallback.value = false
  board3D = ctrl
  if (typeof ResizeObserver !== 'undefined') {
    resizeObs = new ResizeObserver(() => board3D?.resize())
    resizeObs.observe(host)
  }
}

function disposeBoard3D() {
  resizeObs?.disconnect()
  resizeObs = null
  board3D?.dispose()
  board3D = null
}

async function startMatch() {
  const tok = ++runToken
  clearIdleTimer()
  recentLines.length = 0

  const opp = currentOpponent.value
  npcPersonality.value = resolveNpcFarklePersonality(opp.id, opp.name, opp.tags)
  playerLoadout.value = buildDiceLoadout(selectedSpecials.value)
  npcSpecialIds.value = pickNpcSpecialDice(opp.id ?? opp.name, npcPersonality.value, stakeTier.value)
  npcLoadout.value = buildDiceLoadout(npcSpecialIds.value)

  playerScore.value = 0
  npcScore.value = 0
  turn.value = 'player'
  winner.value = null
  settlement.value = null
  matchTurns.value = []
  matchRound.value = 1
  lastRolledSnapshot.value = { values: [], specialNotes: [] }
  showRules.value = false
  phase.value = 'opening'

  // 切換至愉快中世紀樂器酒館骰桌配樂
  tavernAudio.setDiceGameActive(true)

  await nextTick()
  if (tok !== runToken) return
  initBoard3D()

  // 拉開胡桃木櫃雙門揭示木製骰盤（圖二轉場）
  if (board3D) {
    await sleep(140)
    if (tok !== runToken) return
    await withTimeout(board3D.openShutters(), 1800)
  } else {
    await sleep(360)
  }
  if (tok !== runToken) return

  phase.value = 'playing'
  resetDiceForTurn('player')
  sayLine('opening')
  scheduleIdleTaunt(11000)
}

async function performRoll(who: 'player' | 'npc') {
  const tok = runToken
  clearIdleTimer()
  rolling.value = true
  bustBanner.value = false
  hotBanner.value = false

  // 只為未鎖定的骰子生成新點數（依各自隱藏權重）
  dice.value = dice.value.map((d) =>
    d.locked
      ? { ...d, selected: false }
      : { ...d, value: rollDieFace(d.dieId), selected: false },
  )
  const freshActive = dice.value.filter((d) => !d.locked)
  const specNotes = freshActive
    .filter((d) => isDieWildActive(d.dieId, d.value))
    .map((d) => `${getFarkleDieDef(d.dieId).name}觸發鬼面百搭`)
  lastRolledSnapshot.value = {
    values: freshActive.map((d) => d.value),
    specialNotes: specNotes,
  }
  rolledThisStep.value = true

  if (board3D) {
    await withTimeout(board3D.rollDice(makeBoardStates(dice.value)), 3000)
  } else {
    await sleep(520)
  }
  if (tok !== runToken) return

  rolling.value = false
  syncBoardVisuals()

  // 檢查是否啞火爆掉（Bust）
  if (tableAnalysis.value.isBust) {
    const lostPts = turnPoints.value
    matchTurns.value.push({
      round: matchRound.value,
      actor: who,
      actorName: who === 'player' ? pcName.value : currentOpponent.value.name,
      rolled: [...lastRolledSnapshot.value.values],
      ...(lastRolledSnapshot.value.specialNotes.length ? { specialNotes: [...lastRolledSnapshot.value.specialNotes] } : {}),
      kind: 'bust',
      turnPointsAfter: lostPts,
      totalAfter: who === 'player' ? playerScore.value : npcScore.value,
    })
    bustBanner.value = true
    turnPoints.value = 0
    playFarkleBust()
    sayLine(who === 'player' ? 'player_bust' : 'npc_bust')
    await sleep(1650)
    if (tok !== runToken) return
    bustBanner.value = false
    if (who === 'player') {
      await beginNpcTurn()
    } else {
      matchRound.value += 1
      turn.value = 'player'
      resetDiceForTurn('player')
      scheduleIdleTaunt(10500)
    }
    return
  }

  if (who === 'player') {
    if ((tableAnalysis.value.bestSubset?.score ?? 0) >= 500) {
      sayLine('player_score')
    }
    scheduleIdleTaunt(10500)
  }
}

function handleDieClick(slot: number) {
  if (!canPlayerAct.value || !rolledThisStep.value) return
  const target = dice.value.find((d) => d.slot === slot)
  if (!target || target.locked) return
  target.selected = !target.selected
  playFarklePick(target.selected)
  syncBoardVisuals()
  scheduleIdleTaunt(10500)
}

function autoPickBest() {
  if (!canPlayerAct.value || !rolledThisStep.value) return
  const best = tableAnalysis.value.bestSubset
  if (!best) return
  const pickSlots = new Set(best.indices.map((i) => activeDiceList.value[i]?.slot).filter((x): x is number => typeof x === 'number'))
  for (const d of dice.value) {
    if (!d.locked) d.selected = pickSlots.has(d.slot)
  }
  playFarklePick(true)
  syncBoardVisuals()
  scheduleIdleTaunt(10500)
}

async function onPlayerRollOrContinue() {
  if (!canPlayerAct.value) return
  if (!rolledThisStep.value) {
    await performRoll('player')
    return
  }
  if (!selectionEval.value.valid || selectionEval.value.score <= 0) return

  const gained = selectionEval.value.score
  const pickedVals = selectedDiceList.value.map((d) => d.value)
  const comboLabel = selectionEval.value.labels.join('＋')
  turnPoints.value += gained
  const isHot = willTriggerHotDice.value

  matchTurns.value.push({
    round: matchRound.value,
    actor: 'player',
    actorName: pcName.value,
    rolled: [...lastRolledSnapshot.value.values],
    ...(lastRolledSnapshot.value.specialNotes.length ? { specialNotes: [...lastRolledSnapshot.value.specialNotes] } : {}),
    kind: 'pick',
    picked: pickedVals,
    comboLabel,
    gainedPoints: gained,
    turnPointsAfter: turnPoints.value,
    hotDice: isHot,
    totalAfter: playerScore.value,
  })

  // 鎖定所選骰子
  for (const d of dice.value) {
    if (!d.locked && d.selected) {
      d.locked = true
      d.selected = false
    }
  }
  syncBoardVisuals()

  if (isHot) {
    // 清台續命（Hot Dice）：6 顆全部解鎖並重擲 6 顆！
    hotBanner.value = true
    playFarkleHotDice()
    sayLine('player_hot')
    const tok = runToken
    await sleep(900)
    if (tok !== runToken) return
    hotBanner.value = false
    for (const d of dice.value) {
      d.locked = false
      d.selected = false
    }
    await performRoll('player')
  } else {
    playFarklePick(true)
    if (Math.random() < 0.72) sayLine('player_greed')
    await performRoll('player')
  }
}

async function onPlayerBank() {
  if (!canLockOrBank.value) return
  clearIdleTimer()
  const banked = previewTurnTotal.value
  const gained = selectionEval.value.score
  const pickedVals = selectedDiceList.value.map((d) => d.value)
  const comboLabel = selectionEval.value.labels.join('＋')
  for (const d of dice.value) {
    if (!d.locked && d.selected) {
      d.locked = true
      d.selected = false
    }
  }
  syncBoardVisuals()
  playerScore.value += banked
  turnPoints.value = 0
  matchTurns.value.push({
    round: matchRound.value,
    actor: 'player',
    actorName: pcName.value,
    rolled: [...lastRolledSnapshot.value.values],
    ...(lastRolledSnapshot.value.specialNotes.length ? { specialNotes: [...lastRolledSnapshot.value.specialNotes] } : {}),
    kind: 'bank',
    picked: pickedVals,
    comboLabel,
    gainedPoints: gained,
    turnPointsAfter: banked,
    totalAfter: playerScore.value,
  })
  playFarkleBank(banked >= 500)

  if (playerScore.value >= currentStake.value.targetScore) {
    finishMatch('player')
    return
  }

  sayLine('player_bank')
  const tok = runToken
  await sleep(900)
  if (tok !== runToken) return
  await beginNpcTurn()
}

async function beginNpcTurn() {
  const tok = runToken
  clearIdleTimer()
  turn.value = 'npc'
  resetDiceForTurn('npc')
  await sleep(500)
  if (tok !== runToken) return

  while (tok === runToken && phase.value === 'playing' && turn.value === 'npc') {
    await performRoll('npc')
    if (tok !== runToken || phase.value !== 'playing' || turn.value !== 'npc') return

    // 停穩後短暫思考，再高亮挑出 NPC 選中的骰子組
    await sleep(750)
    if (tok !== runToken || phase.value !== 'playing') return

    const decision = decideNpcFarkleMove({
      personality: npcPersonality.value,
      activeDice: activeDiceList.value.map((d) => ({ value: d.value, wild: isDieWildActive(d.dieId, d.value) })),
      turnPoints: turnPoints.value,
      npcScore: npcScore.value,
      playerScore: playerScore.value,
      targetScore: currentStake.value.targetScore,
    })
    if (!decision) {
      turn.value = 'player'
      resetDiceForTurn('player')
      scheduleIdleTaunt(10500)
      return
    }

    const pickSlots = new Set(
      decision.pick.indices.map((i) => activeDiceList.value[i]?.slot).filter((x): x is number => typeof x === 'number'),
    )
    for (const d of dice.value) {
      if (!d.locked) d.selected = pickSlots.has(d.slot)
    }
    playFarklePick(true)
    syncBoardVisuals()

    if (decision.pick.score >= 300 || Math.random() < 0.45) {
      sayLine('npc_roll_good')
    }

    await sleep(720)
    if (tok !== runToken || phase.value !== 'playing') return

    const npcPickedVals = decision.pick.indices
      .map((i) => activeDiceList.value[i]?.value)
      .filter((v): v is number => typeof v === 'number')
    const npcComboLabel = decision.pick.labels.join('＋')

    turnPoints.value += decision.pick.score
    for (const d of dice.value) {
      if (!d.locked && d.selected) {
        d.locked = true
        d.selected = false
      }
    }
    syncBoardVisuals()

    if (decision.winsImmediately || npcScore.value + turnPoints.value >= currentStake.value.targetScore) {
      const bankedWin = turnPoints.value
      npcScore.value += bankedWin
      turnPoints.value = 0
      matchTurns.value.push({
        round: matchRound.value,
        actor: 'npc',
        actorName: currentOpponent.value.name,
        rolled: [...lastRolledSnapshot.value.values],
        ...(lastRolledSnapshot.value.specialNotes.length ? { specialNotes: [...lastRolledSnapshot.value.specialNotes] } : {}),
        kind: 'bank',
        picked: npcPickedVals,
        comboLabel: npcComboLabel,
        gainedPoints: decision.pick.score,
        turnPointsAfter: bankedWin,
        totalAfter: npcScore.value,
      })
      playFarkleBank(true)
      finishMatch('npc')
      return
    }

    if (decision.continueRolling) {
      matchTurns.value.push({
        round: matchRound.value,
        actor: 'npc',
        actorName: currentOpponent.value.name,
        rolled: [...lastRolledSnapshot.value.values],
        ...(lastRolledSnapshot.value.specialNotes.length ? { specialNotes: [...lastRolledSnapshot.value.specialNotes] } : {}),
        kind: 'pick',
        picked: npcPickedVals,
        comboLabel: npcComboLabel,
        gainedPoints: decision.pick.score,
        turnPointsAfter: turnPoints.value,
        hotDice: decision.isHotDice,
        totalAfter: npcScore.value,
      })
      if (decision.isHotDice) {
        hotBanner.value = true
        playFarkleHotDice()
        await sleep(850)
        if (tok !== runToken) return
        hotBanner.value = false
        for (const d of dice.value) {
          d.locked = false
          d.selected = false
        }
      } else {
        await sleep(520)
      }
      continue
    }

    // NPC 見好就收落袋
    const banked = turnPoints.value
    npcScore.value += banked
    turnPoints.value = 0
    matchTurns.value.push({
      round: matchRound.value,
      actor: 'npc',
      actorName: currentOpponent.value.name,
      rolled: [...lastRolledSnapshot.value.values],
      ...(lastRolledSnapshot.value.specialNotes.length ? { specialNotes: [...lastRolledSnapshot.value.specialNotes] } : {}),
      kind: 'bank',
      picked: npcPickedVals,
      comboLabel: npcComboLabel,
      gainedPoints: decision.pick.score,
      turnPointsAfter: banked,
      totalAfter: npcScore.value,
    })
    playFarkleBank(banked >= 500)
    sayLine('npc_bank')
    await sleep(980)
    if (tok !== runToken) return
    matchRound.value += 1
    turn.value = 'player'
    resetDiceForTurn('player')
    scheduleIdleTaunt(10500)
    return
  }
}

function finishMatch(who: 'player' | 'npc') {
  clearIdleTimer()
  winner.value = who
  phase.value = 'finished'
  const outcome: 'win' | 'lose' = who === 'player' ? 'win' : 'lose'
  playFarkleResult(outcome === 'win')
  sayLine(outcome === 'win' ? 'npc_lose' : 'npc_win')

  const opp = currentOpponent.value
  const settled = game.settleCampFarkle({
    opponentId: opp.id,
    opponentName: opp.name,
    outcome,
    playerScore: playerScore.value,
    opponentScore: npcScore.value,
    targetScore: currentStake.value.targetScore,
    stakeCc: effectiveStakeCc.value,
    freePlay: effectiveStakeCc.value <= 0,
    turns: [...matchTurns.value],
    playerSpecialDice: selectedSpecials.value.map((id) => getFarkleDieDef(id).name),
    npcSpecialDice: npcSpecialIds.value.map((id) => getFarkleDieDef(id).name),
  })
  settlement.value = settled
  if (settled) emit('settled', settled.summary, outcome)
}

async function closeModal() {
  if (phase.value === 'closing') return
  runToken++
  clearIdleTimer()
  tavernAudio.setDiceGameActive(false)
  if (board3D && (phase.value === 'playing' || phase.value === 'finished' || phase.value === 'opening')) {
    phase.value = 'closing'
    try {
      await withTimeout(board3D.closeShutters(), 1600)
    } catch {
      // ignore
    }
  }
  disposeBoard3D()
  phase.value = 'setup'
  emit('close')
}

function backToSetup() {
  runToken++
  clearIdleTimer()
  disposeBoard3D()
  tavernAudio.setDiceGameActive(false)
  phase.value = 'setup'
}

function onKeydown(e: KeyboardEvent) {
  if (!props.open) return
  if (e.key === 'Escape') {
    if (showRules.value) showRules.value = false
    else void closeModal()
  }
}

watch(() => props.open, (on) => {
  if (on) {
    phase.value = 'setup'
    showRules.value = false
    if (tutorialMatch.value) { freePlay.value = true; stakeTier.value = 'casual' }
    opponentId.value = props.initialOpponentId || companions.value[0]?.id || ''
    // 清理超過持有數的已選特殊骰
    const avail = new Map(ownedList.value.map((e) => [e.die.id, e.qty]))
    const kept: FarkleDieId[] = []
    for (const id of selectedSpecials.value) {
      const rem = avail.get(id) ?? 0
      if (rem > 0 && kept.length < FARKLE_MAX_SPECIAL_DICE) {
        kept.push(id)
        avail.set(id, rem - 1)
      }
    }
    selectedSpecials.value = kept
    window.addEventListener('keydown', onKeydown)
  } else {
    runToken++
    clearIdleTimer()
    tavernAudio.setDiceGameActive(false)
    disposeBoard3D()
    window.removeEventListener('keydown', onKeydown)
  }
}, { immediate: true })

onBeforeUnmount(() => {
  runToken++
  clearIdleTimer()
  tavernAudio.setDiceGameActive(false)
  disposeBoard3D()
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="farkle-backdrop" role="dialog" aria-modal="true" aria-label="爐火木桌骰局">
      <!-- ==================== 1. 開桌準備與特殊骰子選擇 ==================== -->
      <div v-if="phase === 'setup'" class="farkle-setup-card">
        <header class="setup-head">
          <div class="setup-title-row">
            <span class="setup-icon">🎲</span>
            <div>
              <h3>爐火木桌骰局 · 六面骰博弈</h3>
              <p class="setup-sub">六顆六面骰落盤計分，見好就收還是孤注一擲，全看今晚手氣</p>
            </div>
          </div>
          <button type="button" class="icon-close" aria-label="關閉" @click="closeModal">✕</button>
        </header>

        <div class="setup-body">
          <!-- 對手與檔位 -->
          <div class="setup-grid">
            <section class="setup-box">
              <label class="box-label">對弈對手</label>
              <div class="opp-row">
                <Avatar v-if="currentOpponent.id" :id="currentOpponent.id" :size="44" />
                <div v-else class="opp-fallback-av">🍺</div>
                <div class="opp-select-wrap">
                  <select v-if="companions.length && !tutorialMatch" v-model="opponentId" class="wood-select">
                    <option v-for="m in companions" :key="m.id" :value="m.id">{{ m.name }}{{ m.campOnly ? '（營地後勤）' : '' }}</option>
                  </select>
                  <div v-else class="opp-static-name">{{ currentOpponent.name }}</div>
                  <div class="opp-dice-peek">
                    <span>對方今晚帶上桌：</span>
                    <span
                      v-for="(id, idx) in buildDiceLoadout(previewNpcSpecials)"
                      :key="idx"
                      class="mini-die-dot"
                      :style="{ background: getFarkleDieDef(id).visual.bodyColor, borderColor: getFarkleDieDef(id).visual.edgeColor }"
                      :title="id === 'plain' ? '普通木骰' : '異色特殊骰'"
                    />
                    <span v-if="previewNpcSpecials.length > 0" class="peek-note">（含 {{ previewNpcSpecials.length }} 顆異色骰）</span>
                    <span v-else class="peek-note">（全普通木骰）</span>
                  </div>
                </div>
              </div>
            </section>

            <section class="setup-box">
              <div class="box-label-row">
                <label class="box-label">彩頭檔位</label>
                <span class="money-tag">持有 {{ playerMoney }} 白鸛</span>
              </div>
              <div class="stake-list">
                <button
                  v-for="s in FARKLE_STAKES"
                  :key="s.tier"
                  type="button"
                  class="stake-pill"
                  :class="{ active: stakeTier === s.tier }"
                  @click="stakeTier = s.tier"
                >
                  <strong>{{ s.label }}</strong>
                  <span>目標 {{ s.targetScore }} · {{ s.stakeCc }} 白鸛</span>
                </button>
              </div>
              <label class="free-check">
                <input v-model="freePlay" type="checkbox" :disabled="tutorialMatch" />
                <span>純娛樂切磋（不押白鸛{{ !canAffordStake && !freePlay ? ' · 目前白鸛不足，將自動免費切磋' : '' }}）</span>
              </label>
            </section>
          </div>

          <!-- 特殊骰子替換提醒區（最多 3 顆，只顯示簡介絕不顯示效果數值） -->
          <section class="setup-box special-box">
            <div class="box-label-row">
              <label class="box-label">
                ✨ 挑選特殊六面骰替換上桌（已選 {{ selectedSpecials.length }} / {{ FARKLE_MAX_SPECIAL_DICE }} 顆）
              </label>
              <span v-if="ownedList.length" class="special-alert">你有 {{ ownedList.reduce((a, b) => a + b.qty, 0) }} 顆特殊骰可選！</span>
            </div>

            <!-- 當前 6 顆上桌骰槽預覽 -->
            <div class="loadout-bar">
              <div
                v-for="(id, idx) in buildDiceLoadout(selectedSpecials)"
                :key="idx"
                class="loadout-slot"
                :class="{ special: id !== 'plain' }"
                @click="id !== 'plain' && removeSpecialDie(id)"
              >
                <span
                  class="slot-die-cube"
                  :style="{
                    background: getFarkleDieDef(id).visual.bodyColor,
                    borderColor: getFarkleDieDef(id).visual.edgeColor,
                    color: getFarkleDieDef(id).visual.aceColor,
                  }"
                >{{ getFarkleDieDef(id).visual.devilAce ? '👹' : '●' }}</span>
                <span class="slot-die-name">{{ getFarkleDieDef(id).name }}</span>
                <span v-if="id !== 'plain'" class="slot-rm" title="卸下">✕</span>
              </div>
            </div>

            <div v-if="ownedList.length" class="special-grid">
              <div
                v-for="entry in ownedList"
                :key="entry.die.id"
                class="special-item"
                :class="{ picked: countSelectedSpecial(entry.die.id) > 0 }"
              >
                <div class="sp-top">
                  <span
                    class="sp-swatch"
                    :style="{
                      background: entry.die.visual.bodyColor,
                      borderColor: entry.die.visual.edgeColor,
                      color: entry.die.visual.aceColor,
                    }"
                  >{{ entry.die.visual.devilAce ? '👹' : '⚅' }}</span>
                  <div class="sp-meta">
                    <div class="sp-name">{{ entry.die.name }}</div>
                    <div class="sp-qty">行囊持有 ×{{ entry.qty }} · 已上桌 {{ countSelectedSpecial(entry.die.id) }}</div>
                  </div>
                  <div class="sp-ops">
                    <button
                      type="button"
                      class="sp-btn"
                      :disabled="countSelectedSpecial(entry.die.id) <= 0"
                      @click="removeSpecialDie(entry.die.id)"
                    >−</button>
                    <button
                      type="button"
                      class="sp-btn gold"
                      :disabled="selectedSpecials.length >= FARKLE_MAX_SPECIAL_DICE || countSelectedSpecial(entry.die.id) >= entry.qty"
                      @click="addSpecialDie(entry.die.id, entry.qty)"
                    >+</button>
                  </div>
                </div>
                <p class="sp-blurb">{{ entry.die.blurb }}</p>
              </div>
            </div>
            <div v-else class="special-empty">
              行囊裡暫時還沒有特殊六面骰——下次進城逛「雜貨店」時可以淘幾顆私藏好骰回來（桌上最多可替換 3 顆普通骰）。本次將先用 6 顆標準普通木骰開局！
            </div>
          </section>
        </div>

        <footer class="setup-foot">
          <button type="button" class="wood-btn ghost" @click="showRules = !showRules">📖 玩法與計分表</button>
          <button type="button" class="wood-btn primary big" @click="startMatch">
            🎲 拉開木櫃・開桌！
          </button>
        </footer>
      </div>

      <!-- ==================== 2. 3D 木櫃子＋木製骰盤主舞台 ==================== -->
      <div v-else class="farkle-table-shell">
        <!-- 頂部計分板＋NPC 氣泡台詞 -->
        <header class="table-hud-top">
          <div class="score-side player" :class="{ active: turn === 'player' && phase === 'playing' }">
            <div class="score-label">{{ pcName }}（你）</div>
            <div class="score-num">
              {{ playerScore }}
              <span v-if="turn === 'player' && previewTurnTotal > 0" class="score-pending">+{{ previewTurnTotal }}</span>
              <span class="score-goal">/ {{ currentStake.targetScore }}</span>
            </div>
            <div class="score-bar"><i :style="{ width: `${Math.min(100, (playerScore / currentStake.targetScore) * 100)}%` }" /></div>
          </div>

          <div class="npc-speech-center">
            <div class="npc-badge">
              <Avatar v-if="currentOpponent.id" :id="currentOpponent.id" :size="36" />
              <span v-else class="npc-mini-av">🍺</span>
              <span class="npc-name">{{ currentOpponent.name }}</span>
              <span class="stake-mini">{{ effectiveStakeCc > 0 ? `${effectiveStakeCc} 白鸛` : '純切磋' }}</span>
            </div>
            <div v-if="npcSpeech" :key="speechTick" class="speech-bubble">「{{ npcSpeech }}」</div>
          </div>

          <div class="score-side npc" :class="{ active: turn === 'npc' && phase === 'playing' }">
            <div class="score-label">{{ currentOpponent.name }}</div>
            <div class="score-num">
              {{ npcScore }}
              <span v-if="turn === 'npc' && turnPoints > 0" class="score-pending">+{{ turnPoints }}</span>
              <span class="score-goal">/ {{ currentStake.targetScore }}</span>
            </div>
            <div class="score-bar"><i :style="{ width: `${Math.min(100, (npcScore / currentStake.targetScore) * 100)}%` }" /></div>
          </div>
        </header>

        <!-- 中央 3D 木櫃子與木製棋盤 -->
        <div class="board-viewport" :class="{ shake: bustBanner }">
          <div ref="stageHost" class="board-3d-host" />

          <!-- WebGL 不可用時的 2D 復古木紋絨布骰盤降級 -->
          <div v-if="webglFallback" class="board-2d-fallback">
            <div class="tray-2d-row">
              <span class="tray-2d-label">已鎖定（{{ lockedDiceList.length }}）</span>
              <div class="dice-2d-list">
                <div
                  v-for="d in lockedDiceList"
                  :key="d.slot"
                  class="die-2d locked"
                  :style="{
                    background: getFarkleDieDef(d.dieId).visual.bodyColor,
                    borderColor: getFarkleDieDef(d.dieId).visual.edgeColor,
                    color: d.value === 1 ? getFarkleDieDef(d.dieId).visual.aceColor : getFarkleDieDef(d.dieId).visual.pipColor,
                  }"
                >{{ isDieWildActive(d.dieId, d.value) ? '👹' : d.value }}</div>
              </div>
            </div>
            <div class="play-2d-area">
              <button
                v-for="d in activeDiceList"
                :key="d.slot"
                type="button"
                class="die-2d"
                :class="{ selected: d.selected, scorable: scorableSlotSet.has(d.slot), rolling }"
                :style="{
                  background: getFarkleDieDef(d.dieId).visual.bodyColor,
                  borderColor: d.selected ? '#ffe073' : getFarkleDieDef(d.dieId).visual.edgeColor,
                  color: d.value === 1 ? getFarkleDieDef(d.dieId).visual.aceColor : getFarkleDieDef(d.dieId).visual.pipColor,
                }"
                :disabled="!canPlayerAct || !rolledThisStep"
                @click="handleDieClick(d.slot)"
              >
                <span class="die-2d-val">{{ rolling ? '?' : (isDieWildActive(d.dieId, d.value) ? '👹' : d.value) }}</span>
              </button>
            </div>
          </div>

          <!-- 盤面狀態浮層橫幅（啞火爆掉 / 清台續命 / 過場） -->
          <div v-if="bustBanner" class="board-banner bust">
            💥 啞火爆掉！本輪暫存分歸零
          </div>
          <div v-else-if="hotBanner" class="board-banner hot">
            🔥 清台續命！六顆全鎖・重擲全部 6 顆！
          </div>
          <div v-else-if="phase === 'opening'" class="board-banner info">
            ✨ 拉開胡桃木櫃・備好六面骰盤…
          </div>

          <!-- 終局結算浮卡 -->
          <div v-if="phase === 'finished'" class="finish-overlay">
            <div class="finish-card" :class="winner === 'player' ? 'win' : 'lose'">
              <h3>{{ winner === 'player' ? '🏆 爐火骰局大獲全勝！' : '🎲 惜敗一局・下次再戰！' }}</h3>
              <div class="finish-score">
                {{ pcName }} <b>{{ playerScore }}</b> ： <b>{{ npcScore }}</b> {{ currentOpponent.name }}
              </div>
              <p v-if="settlement" class="finish-summary">{{ settlement.summary }}</p>
              <p v-if="npcSpeech" class="finish-quote">「{{ npcSpeech }}」</p>
              <div class="finish-actions">
                <button v-if="!settlement?.tutorialOutcome" type="button" class="wood-btn primary" @click="backToSetup">🎲 換骰再來一局</button>
                <button type="button" class="wood-btn ghost" @click="closeModal">🚪 合上木櫃・回營地</button>
              </div>
            </div>
          </div>
        </div>

        <!-- 底部：同步 6 骰快捷點選條（電腦點擊與手機豎屏單手點選皆超準！）＋操作列 -->
        <footer class="table-hud-bottom">
          <!-- 實時選骰得分預覽列 -->
          <div class="preview-strip">
            <span class="turn-pill" :class="turn">
              {{ turn === 'player' ? (rolling ? '🎲 骰子滾動中…' : (rolledThisStep ? '你的回合 · 點擊骰子鎖分' : '你的回合 · 準備擲骰')) : `${currentOpponent.name} 回合中…` }}
            </span>
            <span class="turn-bank-info">
              本輪已鎖 <b>{{ turnPoints }}</b>
              <template v-if="turn === 'player' && rolledThisStep && selectedDiceList.length > 0">
                <span v-if="selectionEval.valid" class="sel-good">
                  ＋ 所選 <b>{{ selectionEval.score }}</b>（{{ selectionEval.labels.join(' · ') }}）
                </span>
                <span v-else class="sel-bad">⚠ 含不計分點數，請取消多餘骰子</span>
              </template>
            </span>
          </div>

          <!-- 6 顆骰子同步點選槽 -->
          <div v-if="dice.length === FARKLE_TOTAL_DICE" class="quick-dice-bar">
            <button
              v-for="d in dice"
              :key="d.slot"
              type="button"
              class="qdie"
              :class="{
                locked: d.locked,
                selected: d.selected,
                scorable: turn === 'player' && rolledThisStep && !rolling && !d.locked && scorableSlotSet.has(d.slot),
              }"
              :disabled="!canPlayerAct || !rolledThisStep || d.locked"
              @click="handleDieClick(d.slot)"
            >
              <span
                class="qdie-pip"
                :style="{
                  background: getFarkleDieDef(d.dieId).visual.bodyColor,
                  borderColor: getFarkleDieDef(d.dieId).visual.edgeColor,
                  color: d.value === 1 ? getFarkleDieDef(d.dieId).visual.aceColor : getFarkleDieDef(d.dieId).visual.pipColor,
                }"
              >
                {{ rolling && !d.locked ? '…' : (!rolledThisStep && !d.locked ? '⚅' : (isDieWildActive(d.dieId, d.value) ? '👹' : d.value)) }}
              </span>
              <span class="qdie-tag">
                {{ d.locked ? '已鎖' : (d.selected ? '選中' : (d.dieId === 'plain' ? '木骰' : getFarkleDieDef(d.dieId).name.slice(0, 2))) }}
              </span>
            </button>
          </div>

          <!-- 主操作按鈕 -->
          <div class="action-row">
            <template v-if="phase === 'playing'">
              <button
                v-if="turn === 'player' && !rolledThisStep"
                type="button"
                class="wood-btn primary big"
                :disabled="!canPlayerAct"
                @click="onPlayerRollOrContinue"
              >🎲 擲出 6 顆骰子</button>

              <template v-else-if="turn === 'player'">
                <button
                  type="button"
                  class="wood-btn primary"
                  :class="{ hot: willTriggerHotDice }"
                  :disabled="!canLockOrBank"
                  @click="onPlayerRollOrContinue"
                >
                  {{ willTriggerHotDice ? '🔥 清台續命・重擲 6 顆！' : `⚡ 鎖定並續擲（餘 ${Math.max(0, remainingAfterSelect)} 顆）` }}
                </button>
                <button
                  type="button"
                  class="wood-btn green"
                  :disabled="!canLockOrBank"
                  @click="onPlayerBank"
                >💰 見好就收（+{{ previewTurnTotal }}）</button>
                <button
                  type="button"
                  class="wood-btn ghost sm"
                  :disabled="!canPlayerAct || !tableAnalysis.bestSubset"
                  @click="autoPickBest"
                >✨ 挑最優</button>
              </template>

              <div v-else class="npc-wait-note">正在看 {{ currentOpponent.name }} 擲骰與挑選…</div>
            </template>

            <div class="right-tools">
              <button type="button" class="wood-btn ghost sm" @click="showRules = !showRules">📖 規則</button>
              <button type="button" class="wood-btn ghost sm" @click="closeModal">🚪 離桌</button>
            </div>
          </div>
        </footer>
      </div>

      <!-- 規則速查浮層 -->
      <div v-if="showRules" class="rules-pop" @click.self="showRules = false">
        <div class="rules-card">
          <h4>📖 爐火木桌骰局 · 計分規則（六面骰）</h4>
          <ul>
            <li><b>單顆計分</b>：單顆 <code>1</code> = <b>100</b> 分；單顆 <code>5</code> = <b>50</b> 分。</li>
            <li><b>三同號</b>：三個 <code>1</code> = <b>1000</b> 分；三個 <code>2~6</code> = <b>點數 × 100</b>（如三個 4 = 400）。</li>
            <li><b>四／五／六同號</b>：在三條基礎上每多一顆<b>翻倍</b>（×2、×4、×8，如六個 1 = 8000）。</li>
            <li><b>順子</b>：<code>1-2-3-4-5-6</code> = <b>1500</b>；<code>1-2-3-4-5</code> = <b>500</b>；<code>2-3-4-5-6</code> = <b>750</b>。</li>
            <li><b>貪心與啞火</b>：每次擲完至少鎖一組計分骰，可「見好就收」落袋或重擲剩餘骰子；若重擲出 0 分則本輪未落袋分數全歸零。</li>
            <li><b>清台續命</b>：6 顆全成功鎖定時全部解鎖重擲 6 顆，帶著當前暫存分繼續滾雪球！</li>
            <li><b>私藏特殊骰</b>：可在城鎮「雜貨店」購買，開局最多替換 3 顆普通骰；對手也會暗帶 0～3 顆私藏骰。</li>
          </ul>
          <button type="button" class="wood-btn primary" @click="showRules = false">知道了</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.farkle-backdrop {
  position: fixed;
  top: 0; right: 0; bottom: 0; left: 0;
  z-index: 480;
  background: rgba(10, 7, 4, 0.86);
  -webkit-backdrop-filter: blur(4px);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px;
  box-sizing: border-box;
  color: #efe2c4;
}

/* ==================== 開桌準備卡 ==================== */
.farkle-setup-card {
  width: min(820px, 100%);
  max-height: 92vh;
  max-height: 92dvh;
  display: flex;
  flex-direction: column;
  border-radius: 12px;
  background: linear-gradient(180deg, #2b1e14, #1c130c);
  border: 2px solid #b68841;
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.82), inset 0 1px 0 rgba(255, 224, 150, 0.2);
  overflow: hidden;
}
.setup-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 16px;
  background: rgba(16, 10, 6, 0.65);
  border-bottom: 1px solid rgba(201, 154, 69, 0.35);
}
.setup-title-row { display: flex; align-items: center; gap: 10px; }
.setup-icon { font-size: 26px; }
.setup-head h3 { margin: 0; font-size: 17px; color: #f6d587; letter-spacing: 0.06em; }
.setup-sub { margin: 2px 0 0; font-size: 12px; color: #bfa882; }
.icon-close {
  width: 32px; height: 32px; border-radius: 6px;
  border: 1px solid rgba(201, 154, 69, 0.45);
  background: rgba(45, 32, 20, 0.8);
  color: #e6d1a5; font-size: 15px; cursor: pointer;
}
.setup-body {
  flex: 1; min-height: 0; overflow-y: auto;
  padding: 14px 16px; display: flex; flex-direction: column; gap: 12px;
}
.setup-grid {
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px;
}
.setup-box {
  padding: 11px 12px; border-radius: 9px;
  background: rgba(18, 12, 8, 0.62);
  border: 1px solid rgba(196, 150, 74, 0.32);
}
.box-label-row {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
  margin-bottom: 8px;
}
.box-label { font-size: 13px; font-weight: 700; color: #f1ce82; display: block; margin-bottom: 6px; }
.box-label-row .box-label { margin-bottom: 0; }
.money-tag { font-size: 12px; color: #d8be8a; background: rgba(217, 165, 74, 0.14); padding: 2px 8px; border-radius: 99px; }
.special-alert { font-size: 12px; color: #ffe08a; background: rgba(217, 165, 74, 0.22); border: 1px solid rgba(240, 208, 131, 0.48); padding: 2px 9px; border-radius: 99px; }

.opp-row { display: flex; align-items: center; gap: 10px; }
.opp-fallback-av {
  width: 44px; height: 44px; border-radius: 8px; display: grid; place-items: center;
  background: #3b2a1c; border: 1px solid #8a6a38; font-size: 22px; flex-shrink: 0;
}
.opp-select-wrap { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.wood-select {
  width: 100%; padding: 6px 8px; border-radius: 6px;
  background: #140e09; color: #f3e4c3; border: 1px solid #7c5c2e; font-size: 13px;
}
.opp-static-name { font-size: 14px; font-weight: 700; color: #f3e4c3; }
.opp-dice-peek { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; font-size: 11px; color: #bba57f; }
.mini-die-dot { width: 12px; height: 12px; border-radius: 3px; border: 1.5px solid; display: inline-block; }
.peek-note { color: #d8bc84; }

.stake-list { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
.stake-pill {
  display: flex; flex-direction: column; gap: 2px; padding: 7px 6px; border-radius: 7px;
  background: rgba(34, 24, 16, 0.85); border: 1px solid rgba(160, 122, 62, 0.35);
  color: #dbc8a4; cursor: pointer; text-align: center; font-size: 11px;
}
.stake-pill strong { font-size: 12px; color: #f4d896; }
.stake-pill.active {
  background: rgba(217, 165, 74, 0.22); border-color: #f0ca72;
  box-shadow: inset 0 0 0 1px rgba(240, 202, 114, 0.4);
}
.free-check {
  display: flex; align-items: center; gap: 6px; margin-top: 8px; font-size: 12px; color: #c7b18a; cursor: pointer;
}

.loadout-bar {
  display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 6px; margin-bottom: 10px;
}
.loadout-slot {
  position: relative; display: flex; flex-direction: column; align-items: center; gap: 3px;
  padding: 6px 4px; border-radius: 7px;
  background: rgba(36, 26, 17, 0.78); border: 1px dashed rgba(168, 128, 66, 0.42);
}
.loadout-slot.special {
  border-style: solid; border-color: #e6ba62; background: rgba(217, 165, 74, 0.14); cursor: pointer;
}
.slot-die-cube {
  width: 24px; height: 24px; border-radius: 5px; border: 2px solid;
  display: grid; place-items: center; font-size: 12px; font-weight: 800;
}
.slot-die-name { font-size: 10px; color: #e2cfa8; text-align: center; line-height: 1.2; }
.slot-rm { position: absolute; top: 2px; right: 4px; font-size: 10px; color: #e89f72; }

.special-grid {
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px;
}
.special-item {
  padding: 8px 10px; border-radius: 8px;
  background: rgba(30, 21, 14, 0.85); border: 1px solid rgba(154, 118, 62, 0.35);
}
.special-item.picked { border-color: #ebc266; background: rgba(64, 44, 22, 0.72); }
.sp-top { display: flex; align-items: center; gap: 8px; }
.sp-swatch {
  width: 30px; height: 30px; border-radius: 6px; border: 2px solid;
  display: grid; place-items: center; font-size: 16px; flex-shrink: 0;
}
.sp-meta { flex: 1; min-width: 0; }
.sp-name { font-size: 13px; font-weight: 700; color: #f6df9e; }
.sp-qty { font-size: 11px; color: #b79f78; }
.sp-ops { display: flex; gap: 4px; }
.sp-btn {
  width: 26px; height: 26px; border-radius: 5px;
  border: 1px solid rgba(190, 148, 78, 0.45); background: #22170e; color: #f2dfb3;
  font-size: 14px; font-weight: 700; cursor: pointer;
}
.sp-btn.gold { background: linear-gradient(180deg, #d8a346, #9d6d24); color: #1f1308; border-color: #f3d284; }
.sp-btn:disabled { opacity: 0.35; cursor: not-allowed; }
.sp-blurb { margin: 6px 0 0; font-size: 11.5px; line-height: 1.45; color: #c7b493; }
.special-empty {
  padding: 10px 12px; border-radius: 7px; font-size: 12px; line-height: 1.5;
  background: rgba(38, 28, 18, 0.65); color: #ccb68e; border: 1px dashed rgba(182, 138, 66, 0.38);
}

.setup-foot {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 12px 16px; background: rgba(16, 10, 6, 0.72);
  border-top: 1px solid rgba(201, 154, 69, 0.32);
}

/* ==================== 3D 木製骰盤主舞台 ==================== */
.farkle-table-shell {
  width: min(1040px, 100%);
  height: min(760px, 94vh);
  height: min(760px, 94dvh);
  display: flex;
  flex-direction: column;
  border-radius: 12px;
  background: #17100a;
  border: 2px solid #b68841;
  box-shadow: 0 26px 70px rgba(0, 0, 0, 0.88);
  overflow: hidden;
}

.table-hud-top {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.45fr) minmax(0, 1fr);
  gap: 10px;
  padding: 9px 14px;
  background: linear-gradient(180deg, #271b12, #1b120b);
  border-bottom: 1px solid rgba(201, 154, 69, 0.35);
  align-items: center;
}
.score-side {
  padding: 6px 10px; border-radius: 8px;
  background: rgba(12, 8, 5, 0.55); border: 1px solid rgba(168, 128, 66, 0.25);
  transition: border-color 0.2s, box-shadow 0.2s;
}
.score-side.active {
  border-color: #f1c86b;
  box-shadow: 0 0 0 1px rgba(241, 200, 107, 0.35), inset 0 0 14px rgba(217, 165, 74, 0.14);
}
.score-side.npc { text-align: right; }
.score-label { font-size: 11px; color: #c7b18a; }
.score-num { font-size: 20px; font-weight: 800; color: #fae09b; line-height: 1.25; }
.score-pending { font-size: 14px; color: #8be084; margin-left: 4px; }
.score-goal { font-size: 11px; color: #9c8664; font-weight: 400; margin-left: 3px; }
.score-bar {
  margin-top: 4px; height: 5px; border-radius: 99px; background: rgba(255, 255, 255, 0.08); overflow: hidden;
}
.score-bar i {
  display: block; height: 100%; background: linear-gradient(90deg, #c68d34, #f5d47a); transition: width 0.35s ease;
}

.npc-speech-center { display: flex; flex-direction: column; align-items: center; gap: 4px; min-width: 0; }
.npc-badge { display: flex; align-items: center; gap: 6px; font-size: 12px; color: #f2d99d; }
.npc-mini-av { width: 28px; height: 28px; border-radius: 6px; background: #382618; display: grid; place-items: center; }
.npc-name { font-weight: 700; }
.stake-mini { font-size: 11px; color: #e6c477; background: rgba(217, 165, 74, 0.16); padding: 1px 7px; border-radius: 99px; }
.speech-bubble {
  max-width: 100%; padding: 4px 10px; border-radius: 8px;
  background: rgba(45, 32, 20, 0.92); border: 1px solid rgba(214, 170, 92, 0.42);
  font-size: 12px; color: #f5e5c4; text-align: center; line-height: 1.38;
  animation: pop-line 0.22s ease-out;
}
@keyframes pop-line { from { opacity: 0; transform: translateY(-3px); } }

.board-viewport {
  position: relative; flex: 1; min-height: 220px; overflow: hidden; background: #130d08;
}
.board-viewport.shake { animation: bust-shake 0.38s ease-in-out; }
@keyframes bust-shake {
  0%, 100% { transform: translateX(0); }
  20% { transform: translateX(-7px); }
  40% { transform: translateX(7px); }
  60% { transform: translateX(-4px); }
  80% { transform: translateX(4px); }
}
.board-3d-host { width: 100%; height: 100%; cursor: pointer; }

.board-2d-fallback {
  position: absolute; top: 0; right: 0; bottom: 0; left: 0;
  background: repeating-linear-gradient(180deg, #6d4525 0, #6d4525 46px, #472a14 48px, #774d2a 50px, #633d20 96px);
  border: 12px solid #482b16;
  box-shadow: inset 0 0 0 2px rgba(226, 178, 88, 0.55), inset 0 0 28px rgba(10, 5, 2, 0.65);
  display: flex; flex-direction: column; justify-content: space-between; padding: 14px;
}
.tray-2d-row { display: flex; align-items: center; gap: 8px; background: rgba(18, 12, 8, 0.55); padding: 8px 10px; border-radius: 8px; }
.tray-2d-label { font-size: 12px; color: #d8bd88; }
.dice-2d-list, .play-2d-area { display: flex; align-items: center; justify-content: center; gap: 12px; flex-wrap: wrap; }
.play-2d-area { flex: 1; }
.die-2d {
  width: 58px; height: 58px; border-radius: 10px; border: 3px solid;
  display: grid; place-items: center; font-size: 26px; font-weight: 800; cursor: pointer;
  box-shadow: 0 8px 18px rgba(0, 0, 0, 0.5); transition: transform 0.15s;
}
.die-2d.locked { width: 38px; height: 38px; font-size: 18px; opacity: 0.85; cursor: default; }
.die-2d.scorable { box-shadow: 0 0 0 2px rgba(245, 206, 108, 0.7), 0 8px 18px rgba(0, 0, 0, 0.5); }
.die-2d.selected { transform: translateY(-8px) scale(1.06); box-shadow: 0 0 18px rgba(255, 219, 102, 0.9); }
.die-2d.rolling { animation: spin-2d 0.25s linear infinite; }
@keyframes spin-2d { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }

.board-banner {
  position: absolute; left: 50%; top: 14px; transform: translateX(-50%);
  padding: 7px 16px; border-radius: 99px; font-size: 13px; font-weight: 700;
  pointer-events: none; z-index: 4; white-space: nowrap;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.65);
}
.board-banner.bust { background: rgba(164, 42, 34, 0.94); border: 1px solid #ff9c8a; color: #fff0ec; }
.board-banner.hot { background: rgba(188, 122, 24, 0.95); border: 1px solid #ffe48f; color: #fff8de; }
.board-banner.info { background: rgba(32, 22, 14, 0.9); border: 1px solid #c99a45; color: #f6db96; }

.finish-overlay {
  position: absolute; top: 0; right: 0; bottom: 0; left: 0;
  background: rgba(12, 8, 5, 0.72);
  display: grid; place-items: center; padding: 14px; z-index: 6;
}
.finish-card {
  width: min(440px, 100%); padding: 20px 18px; border-radius: 12px; text-align: center;
  background: linear-gradient(180deg, #2d2015, #1b120b);
  border: 2px solid #d9a54a; box-shadow: 0 20px 50px rgba(0, 0, 0, 0.85);
}
.finish-card.win { border-color: #f4d06f; }
.finish-card.lose { border-color: #b86c52; }
.finish-card h3 { margin: 0 0 8px; font-size: 20px; color: #f7d98b; }
.finish-score { font-size: 16px; margin-bottom: 8px; color: #efe0bf; }
.finish-score b { font-size: 22px; color: #ffe28c; }
.finish-summary { margin: 0 0 8px; font-size: 13px; color: #d8c298; line-height: 1.5; }
.finish-quote { margin: 0 0 14px; font-size: 12.5px; color: #bfa67e; font-style: italic; }
.finish-actions { display: flex; justify-content: center; gap: 10px; flex-wrap: wrap; }

/* ==================== 底部快捷點選與按鈕列 ==================== */
.table-hud-bottom {
  padding: 9px 14px 11px;
  background: linear-gradient(180deg, #22170f, #170f09);
  border-top: 1px solid rgba(201, 154, 69, 0.35);
  display: flex; flex-direction: column; gap: 8px;
}
.preview-strip {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
  font-size: 12px;
}
.turn-pill {
  padding: 2px 10px; border-radius: 99px; font-weight: 700;
  background: rgba(217, 165, 74, 0.18); color: #f5d88f; border: 1px solid rgba(217, 165, 74, 0.45);
}
.turn-pill.npc { background: rgba(143, 179, 163, 0.16); color: #b7dfd0; border-color: rgba(143, 179, 163, 0.4); }
.turn-bank-info { color: #d5c09a; }
.turn-bank-info b { color: #ffe28e; }
.sel-good { color: #90e084; margin-left: 6px; }
.sel-bad { color: #f08a75; margin-left: 6px; }

.quick-dice-bar {
  display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 6px;
}
.qdie {
  display: flex; flex-direction: column; align-items: center; gap: 3px;
  padding: 5px 4px; border-radius: 8px;
  background: rgba(14, 10, 6, 0.72); border: 1px solid rgba(154, 118, 62, 0.28);
  color: #cbb68e; cursor: pointer; transition: transform 0.12s, border-color 0.12s;
}
.qdie.scorable { border-color: rgba(235, 192, 92, 0.72); background: rgba(56, 40, 20, 0.65); }
.qdie.selected {
  border-color: #ffe27c; background: rgba(217, 165, 74, 0.25); transform: translateY(-2px);
  box-shadow: 0 0 10px rgba(240, 202, 102, 0.35);
}
.qdie.locked { opacity: 0.55; border-style: dashed; cursor: default; }
.qdie:disabled { cursor: default; }
.qdie-pip {
  width: 28px; height: 28px; border-radius: 6px; border: 2px solid;
  display: grid; place-items: center; font-size: 15px; font-weight: 800;
}
.qdie-tag { font-size: 10px; white-space: nowrap; }

.action-row {
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
}
.right-tools { margin-left: auto; display: flex; gap: 6px; }
.npc-wait-note { font-size: 12.5px; color: #bba681; }

.wood-btn {
  padding: 8px 14px; border-radius: 7px; font-size: 13px; font-weight: 700; cursor: pointer;
  border: 1px solid #8a6a38; background: #2d2015; color: #f2e0bc;
  transition: transform 0.1s, filter 0.15s;
}
.wood-btn:hover:not(:disabled) { filter: brightness(1.1); }
.wood-btn:active:not(:disabled) { transform: scale(0.98); }
.wood-btn:disabled { opacity: 0.42; cursor: not-allowed; }
.wood-btn.primary {
  background: linear-gradient(180deg, #e5b75a, #ad7b29); color: #211408; border-color: #f6db90;
}
.wood-btn.primary.hot {
  background: linear-gradient(180deg, #ff9f43, #c9581a); color: #fff8e6; border-color: #ffd98a;
}
.wood-btn.green {
  background: linear-gradient(180deg, #62a854, #3d7334); color: #f3fce9; border-color: #9be08a;
}
.wood-btn.ghost {
  background: rgba(34, 24, 16, 0.72); border-color: rgba(176, 134, 68, 0.45); color: #dec9a0;
}
.wood-btn.big { padding: 9px 20px; font-size: 14px; }
.wood-btn.sm { padding: 6px 10px; font-size: 12px; }

/* 規則彈窗 */
.rules-pop {
  position: fixed; top: 0; right: 0; bottom: 0; left: 0;
  background: rgba(8, 5, 3, 0.76); z-index: 500;
  display: grid; place-items: center; padding: 14px;
}
.rules-card {
  width: min(480px, 100%); max-height: 85vh; overflow-y: auto;
  padding: 16px 18px; border-radius: 10px;
  background: #231810; border: 2px solid #c99a45; color: #efe2c4;
}
.rules-card h4 { margin: 0 0 10px; color: #f5d482; font-size: 16px; }
.rules-card ul { margin: 0 0 14px; padding-left: 18px; font-size: 13px; line-height: 1.65; color: #d8c6a4; }
.rules-card code { background: rgba(255, 255, 255, 0.08); padding: 1px 5px; border-radius: 4px; color: #ffe094; }

/* ==================== 手機豎屏自適應 ==================== */
@media (max-width: 720px) {
  .farkle-backdrop { padding: 4px; }
  .setup-grid, .special-grid { grid-template-columns: 1fr; }
  .loadout-bar { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .farkle-table-shell { height: 97vh; height: 97dvh; border-radius: 8px; }
  .table-hud-top {
    grid-template-columns: 1fr 1fr;
    gap: 6px; padding: 7px 9px;
  }
  .npc-speech-center { grid-column: 1 / -1; order: 3; }
  .score-num { font-size: 16px; }
  .table-hud-bottom { padding: 7px 9px 9px; gap: 6px; }
  .action-row { justify-content: space-between; }
  .right-tools { margin-left: 0; }
  .wood-btn { padding: 7px 10px; font-size: 12px; }
}
</style>

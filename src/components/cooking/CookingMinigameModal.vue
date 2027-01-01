<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import {
  checkCookingVenue,
  cookingDiceAbilities,
  evaluatePanRound,
  FLAVOR_FACES,
  rollPanThreeDice,
  summarizePanSession,
  type FlavorFaceNum,
  type PanRoundOutcome,
} from '@/engine/cookingDice'
import {
  listCookableIngredients,
  type CookingFinalResult,
  type CookingIngredientPick,
} from '@/engine/freeCooking'
import { hasLifePerk, lifeSkillProgress } from '@/engine/lifeSkills'
import { formatMoney } from '@/engine/money'
import { pcOf } from '@/engine/party'
import { withRng } from '@/engine/state'
import { useGame } from '@/stores/game'
import { useSettings } from '@/stores/settings'
import { createCookingPan3D, type CookingPan3DController } from './cookingPan3D'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: [] }>()
let isUnmounted = false
onBeforeUnmount(() => {
  isUnmounted = true
})

const game = useGame()
const settings = useSettings()
const state = computed(() => game.state)
const pc = computed(() => (state.value ? pcOf(state.value) : undefined))

type ModalPhase = 'opening' | 'pick' | 'rolling' | 'review' | 'steaming' | 'result' | 'closing'

const MAX_MAINS_PER_ROUND = 2

const phase = ref<ModalPhase>('opening')
const round = ref<1 | 2 | 3>(1)
const skippedRound2 = ref(false)
const method = ref('')
/** 第 1、2 輪勾選的主材名稱集合（每階段最多 2 種、每種全局限選 1 次且前兩輪不重複） */
const selectedMainNames = ref<string[]>([])
/** 第 3 輪調料選擇（調料可以隨便加，不限種類與數量） */
const seasoningPicks = ref<Record<string, number>>({})
/** 已經正式入鍋的主材與調料 */
const committedMains = ref<string[]>([])
const committedSeasonings = ref<Record<string, number>>({})
const completedRounds = ref<PanRoundOutcome[]>([])

const currentFaces = ref<[FlavorFaceNum, FlavorFaceNum, FlavorFaceNum]>([1, 2, 3])
const selectedSlot = ref<0 | 1 | 2 | null>(null)
const rerollUsed = ref(0)
const finalResult = ref<CookingFinalResult | null>(null)
const statusText = ref('')
const webglFallback = ref(false)

const stageHost = ref<HTMLElement | null>(null)
let pan3D: CookingPan3DController | null = null
let resizeObs: ResizeObserver | null = null

const venue = computed(() => (state.value ? checkCookingVenue(state.value) : { ok: false, feeCc: 0, venueBonus: 0 }))
const abilities = computed(() => (pc.value ? cookingDiceAbilities(pc.value) : { rerollMax: 0, flavourMaster: false }))
const cookProg = computed(() => (pc.value ? lifeSkillProgress(pc.value, 'cooking') : { level: 0, xp: 0, focus: 0, perks: {} }))
const rerollLeft = computed(() => Math.max(0, abilities.value.rerollMax - rerollUsed.value))
const aiReady = computed(() => settings.ready('judge'))
const canSavePrivate = computed(() => !!pc.value && hasLifePerk(pc.value, 'cook_200_book'))

const rawPool = computed(() => {
  void game.stepTick
  return state.value ? listCookableIngredients(state.value) : { mains: [], seasonings: [], exotics: [] }
})

/** 全部可作為生主材的生鮮食材與素材（已嚴格排除乾糧與成品菜） */
const allRawMains = computed(() => [...rawPool.value.mains, ...rawPool.value.exotics])

/** 尚未在前面輪次用過的剩餘主材（確保第 1、2 輪絕對不重複，且沒剩菜時不可炒第 2 輪） */
const unusedMains = computed(() => {
  const used = new Set(committedMains.value)
  return allRawMains.value.filter((x) => !used.has(x.name) && x.qty > 0)
})

/** 第 3 輪可隨意投放的調料 */
const availableSeasonings = computed(() =>
  rawPool.value.seasonings
    .map((x) => ({ ...x, avail: Math.max(0, x.qty - (committedSeasonings.value[x.name] ?? 0)) }))
    .filter((x) => x.avail > 0),
)

const hasUnusedMainsForRound2 = computed(() => unusedMains.value.length > 0)
const totalSeasoningsPicked = computed(() => Object.values(seasoningPicks.value).reduce((s, n) => s + n, 0))

const currentRoundIngredients = ref<string[]>([])
const currentRoundRerolls = ref<{ slot: number; from: FlavorFaceNum; to: FlavorFaceNum }[]>([])

const currentRoundEval = computed(() => {
  if (phase.value !== 'review') return null
  return evaluatePanRound(round.value, currentFaces.value, {
    ingredients: currentRoundIngredients.value,
    rerolls: currentRoundRerolls.value,
  })
})

const previewAllRounds = computed<PanRoundOutcome[]>(() => {
  if (phase.value === 'review' && currentRoundEval.value) {
    return [...completedRounds.value, currentRoundEval.value]
  }
  return completedRounds.value
})

const liveSummary = computed(() => {
  if (!pc.value || !previewAllRounds.value.length) return null
  const seasQty = Object.values(committedSeasonings.value).reduce((s, n) => s + n, 0)
  return summarizePanSession(previewAllRounds.value, pc.value, venue.value.venueBonus, {
    mainKindsCount: committedMains.value.length,
    seasoningCount: seasQty,
  })
})

const badgeText: Record<string, string> = {
  monster: '🐉 魔物',
  fantasy: '✨ 奇幻',
  lust_arouse: '💋 催情',
  lust_stamina: '❄️ 穩心',
}

const degreeLabel: Record<string, string> = {
  critical: '大成功・絕品！',
  success: '成功・美味佳餚',
  partial: '部分成功・略有小瑕',
  fail: '失敗・火候失手',
  fumble: '大失敗・暗黑料理',
}

function resetSession() {
  round.value = 1
  skippedRound2.value = false
  method.value = ''
  selectedMainNames.value = []
  seasoningPicks.value = {}
  committedMains.value = []
  committedSeasonings.value = {}
  completedRounds.value = []
  currentRoundIngredients.value = []
  currentRoundRerolls.value = []
  selectedSlot.value = null
  rerollUsed.value = 0
  finalResult.value = null
  statusText.value = ''
  pan3D?.resetLid()
  pan3D?.setIngredientsVisual(0, false)
}

/** 第 1、2 輪勾選主材：每階段最多 2 種，每種全局限選 1 次 */
function toggleMainPick(name: string) {
  if (committedMains.value.includes(name)) return
  const idx = selectedMainNames.value.indexOf(name)
  if (idx >= 0) {
    selectedMainNames.value = selectedMainNames.value.filter((n) => n !== name)
    statusText.value = ''
    return
  }
  if (selectedMainNames.value.length >= MAX_MAINS_PER_ROUND) {
    statusText.value = `每個階段最多只能選 ${MAX_MAINS_PER_ROUND} 種主材喔！`
    return
  }
  selectedMainNames.value = [...selectedMainNames.value, name]
  statusText.value = ''
}

/** 第 3 輪調料：可以隨便加 */
function adjustSeasoning(name: string, maxAvail: number, delta: number) {
  const cur = seasoningPicks.value[name] ?? 0
  const next = Math.max(0, Math.min(maxAvail, cur + delta))
  if (next <= 0) delete seasoningPicks.value[name]
  else seasoningPicks.value[name] = next
}

async function mountPan3D() {
  await nextTick()
  const host = stageHost.value
  if (!host) return
  pan3D?.dispose()
  pan3D = null
  webglFallback.value = false
  try {
    pan3D = createCookingPan3D(host, {
      onDieClick: (slot) => {
        if (phase.value !== 'review') return
        selectDieSlot(slot)
      },
    })
    resizeObs?.disconnect()
    resizeObs = new ResizeObserver(() => pan3D?.resize())
    resizeObs.observe(host)
    phase.value = 'opening'
    await pan3D.openShutters()
    phase.value = 'pick'
  } catch {
    webglFallback.value = true
    phase.value = 'pick'
  }
}

function unmountPan3D() {
  resizeObs?.disconnect()
  resizeObs = null
  pan3D?.dispose()
  pan3D = null
}

watch(
  () => props.open,
  async (val) => {
    if (val) {
      resetSession()
      await mountPan3D()
    } else {
      unmountPan3D()
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => unmountPan3D())

function selectDieSlot(slot: 0 | 1 | 2) {
  if (phase.value !== 'review') return
  selectedSlot.value = selectedSlot.value === slot ? null : slot
  pan3D?.syncSelection(selectedSlot.value)
}

/** 本輪食材下鍋，並把 3 顆風味骰扔進平底鍋！ */
async function tossIntoPanAndRoll() {
  if (!state.value || !pc.value) return
  if (round.value === 1 || round.value === 2) {
    if (selectedMainNames.value.length <= 0) {
      statusText.value = `第 ${round.value} 輪請選擇 1～${MAX_MAINS_PER_ROUND} 種尚未用過的主材下鍋！`
      return
    }
    currentRoundIngredients.value = [...selectedMainNames.value]
    committedMains.value = [...committedMains.value, ...selectedMainNames.value]
    selectedMainNames.value = []
  } else {
    if (totalSeasoningsPicked.value <= 0) {
      statusText.value = '第 3 輪請至少投放 1 份調料；若沒帶調料，可直接點下方「蓋鍋出菜」。'
      return
    }
    currentRoundIngredients.value = Object.entries(seasoningPicks.value)
      .filter(([, q]) => q > 0)
      .map(([name, q]) => (q > 1 ? `${name}×${q}` : name))
    for (const [name, q] of Object.entries(seasoningPicks.value)) {
      if (q > 0) committedSeasonings.value[name] = (committedSeasonings.value[name] ?? 0) + q
    }
    seasoningPicks.value = {}
  }
  currentRoundRerolls.value = []
  statusText.value = ''

  const totalKinds = committedMains.value.length + Object.keys(committedSeasonings.value).length
  pan3D?.setIngredientsVisual(totalKinds, round.value === 3)

  const rolled = withRng(state.value, (rng) => rollPanThreeDice(pc.value!, () => rng.next()))
  currentFaces.value = rolled
  selectedSlot.value = null
  pan3D?.syncSelection(null)
  phase.value = 'rolling'

  if (pan3D) {
    await pan3D.rollThreeDice(rolled)
  } else {
    await new Promise((r) => setTimeout(r, 420))
  }
  phase.value = 'review'
}

/** 唯一改骰技能：重投選中的單顆不滿意骰子 */
async function doRerollSelected() {
  if (!state.value || !pc.value || selectedSlot.value === null || rerollLeft.value <= 0 || phase.value !== 'review') return
  const slot = selectedSlot.value
  const prevFace = currentFaces.value[slot]
  const [fresh] = withRng(state.value, (rng) => rollPanThreeDice(pc.value!, () => rng.next()))
  currentRoundRerolls.value = [...currentRoundRerolls.value, { slot, from: prevFace, to: fresh }]
  rerollUsed.value += 1
  phase.value = 'rolling'
  const next: [FlavorFaceNum, FlavorFaceNum, FlavorFaceNum] = [...currentFaces.value] as [FlavorFaceNum, FlavorFaceNum, FlavorFaceNum]
  next[slot] = fresh
  currentFaces.value = next
  if (pan3D) {
    await pan3D.rerollOneDie(slot, fresh)
  } else {
    await new Promise((r) => setTimeout(r, 320))
  }
  phase.value = 'review'
  pan3D?.syncSelection(slot)
}

/** 進入下一輪：若第 1 輪後已經沒有更多未用過的主材，自動跳過第 2 輪直進第 3 輪調料！ */
function advanceNextRound() {
  if (phase.value !== 'review' || !currentRoundEval.value) return
  completedRounds.value = [...completedRounds.value, currentRoundEval.value]
  selectedSlot.value = null
  pan3D?.syncSelection(null)

  if (round.value === 1) {
    if (hasUnusedMainsForRound2.value) {
      round.value = 2
      skippedRound2.value = false
    } else {
      round.value = 3
      skippedRound2.value = true
    }
    selectedMainNames.value = []
    seasoningPicks.value = {}
    phase.value = 'pick'
  } else if (round.value === 2) {
    round.value = 3
    seasoningPicks.value = {}
    phase.value = 'pick'
  }
}

/** 蓋上鍋蓋・蒸騰動畫・累計全部骰子取前三多配對＋D20 落骰＋AI 自由出菜！ */
async function coverLidAndFinish() {
  if (!state.value || !pc.value) return
  const roundsList: PanRoundOutcome[] = [...completedRounds.value]
  if (phase.value === 'review' && currentRoundEval.value) {
    roundsList.push(currentRoundEval.value)
  }
  if (!roundsList.length) return

  const mainsArr: CookingIngredientPick[] = committedMains.value.map((name) => ({ name, qty: 1 }))
  const seasArr: CookingIngredientPick[] = Object.entries(committedSeasonings.value)
    .filter(([, q]) => q > 0)
    .map(([name, qty]) => ({ name, qty }))

  if (!mainsArr.length) {
    statusText.value = '鍋裡還沒有主材喔！'
    return
  }

  const seasTotal = seasArr.reduce((s, x) => s + x.qty, 0)
  const summary = summarizePanSession(roundsList, pc.value, venue.value.venueBonus, {
    mainKindsCount: mainsArr.length,
    seasoningCount: seasTotal,
  })
  selectedSlot.value = null
  pan3D?.syncSelection(null)
  phase.value = 'steaming'
  statusText.value = summary.isScorchedTop3
    ? '糟糕！糊鍋擠進了前三多，鍋蓋底下正冒出焦煙……'
    : '蓋上鐵鍋蓋，九骰風味正咕嘟咕嘟蒸騰融合……'

  const steamPromise = pan3D
    ? pan3D.playCoverAndSteam({ scorched: summary.isScorchedTop3, fierce: summary.isFierceDominant })
    : new Promise<void>((r) => setTimeout(r, 1500))

  const cookPromise = (async () => {
    const ev = await game.evalFreeCooking(mainsArr, seasArr, method.value)
    return game.executeFreeCooking(mainsArr, seasArr, method.value, ev, {
      panSummary: summary,
      venueFeeCc: venue.value.feeCc,
    })
  })()

  const [, res] = await Promise.all([steamPromise, cookPromise])
  finalResult.value = res ?? null
  completedRounds.value = roundsList
  statusText.value = ''
  phase.value = 'result'
}

function eatNow() {
  if (!finalResult.value) return
  game.eatMealItem(finalResult.value.dishName, 'pc')
}

function saveAsPrivate() {
  if (!finalResult.value) return
  const mainsArr = committedMains.value.map((name) => ({ name, qty: 1 }))
  const seasArr = Object.entries(committedSeasonings.value).filter(([, q]) => q > 0).map(([name, qty]) => ({ name, qty }))
  game.savePrivateCookingRecipe({
    name: finalResult.value.dishName,
    mains: mainsArr,
    seasonings: seasArr,
    method: method.value,
    desc: finalResult.value.desc,
    sampleConditionId: finalResult.value.conditionId,
  })
}

function cookAnother() {
  resetSession()
  phase.value = 'pick'
}

async function handleClose() {
  if (phase.value === 'closing' || phase.value === 'steaming') return
  phase.value = 'closing'
  try {
    if (pan3D) await pan3D.closeShutters()
  } catch {
    // ignore
  }
  if (isUnmounted) return
  emit('close')
}
</script>

<template>
  <Teleport to="body">
    <div v-if="open && state && pc" class="cm-backdrop" @click.self="handleClose">
      <div class="cm-shell" role="dialog" aria-label="平底鐵鍋・三輪九骰烹飪小遊戲">
        <!-- 頂部橫幅 -->
        <header class="cm-header">
          <div class="cm-title-wrap">
            <span class="cm-emblem">🍳</span>
            <div>
              <h2>平底鐵鍋・三輪九骰烹飪</h2>
              <div class="cm-meta-row">
                <span class="cm-venue-pill">🔥 {{ venue.label ?? '灶台' }}</span>
                <span v-if="venue.feeCc > 0" class="cm-fee-pill">柴火費 {{ formatMoney(venue.feeCc) }}</span>
                <span class="cm-lv-pill">烹飪 Lv.{{ cookProg.level }} / 300</span>
                <span class="cm-ai-pill">{{ aiReady ? 'AI 美食裁判連線中' : '本地智慧裁判' }}</span>
              </div>
            </div>
          </div>

          <!-- 三輪進度條 -->
          <div class="cm-rounds-bar">
            <span class="cm-step" :class="{ active: round === 1 && phase !== 'result', done: completedRounds.some((r) => r.round === 1) }">① 主材（最多2種）</span>
            <span class="cm-step" :class="{ active: round === 2 && phase !== 'result', done: completedRounds.some((r) => r.round === 2), skipped: skippedRound2 }">
              {{ skippedRound2 ? '② 無新菜跳過' : '② 新主材（最多2種）' }}
            </span>
            <span class="cm-step" :class="{ active: round === 3 && phase !== 'result', done: completedRounds.some((r) => r.round === 3) }">③ 調料隨意撒</span>
          </div>

          <button type="button" class="cm-close" :disabled="phase === 'steaming'" aria-label="收起爐灶抽屜" @click="handleClose">✕</button>
        </header>

        <!-- 主體：左側 3D 鑄鐵平底鍋舞台 ＋ 右側選料與九骰前三配對面板 -->
        <div class="cm-main">
          <section class="cm-stage-col">
            <div class="cm-canvas-wrap">
              <div ref="stageHost" class="cm-canvas-host" />

              <!-- 無 WebGL 降級精緻 2D 鑄鐵平底鍋視圖 -->
              <div v-if="webglFallback" class="cm-fallback-pan">
                <div class="fp-pan" :class="{ steaming: phase === 'steaming' }">
                  <div class="fp-lid" v-if="phase === 'steaming'">🫕 鐵鍋蓋蒸騰中…</div>
                  <div v-else class="fp-dice-row">
                    <button
                      v-for="(f, idx) in currentFaces"
                      :key="idx"
                      type="button"
                      class="fp-die"
                      :class="{ selected: selectedSlot === idx, bad: FLAVOR_FACES[f].isBad }"
                      @click="selectDieSlot(idx as 0 | 1 | 2)"
                    >
                      <span>{{ FLAVOR_FACES[f].emoji }}</span>
                      <small>{{ FLAVOR_FACES[f].name }}</small>
                    </button>
                  </div>
                </div>
              </div>

              <!-- 舞台浮動狀態條 -->
              <div v-if="phase === 'steaming'" class="cm-steam-banner">
                ✨ {{ statusText || '鍋蓋緊閉、香氣四溢蒸騰中…' }}
              </div>
              <div v-else-if="phase === 'review' && currentRoundEval" class="cm-combo-banner" :class="{ bad: currentRoundEval.scorchCount > 0 }">
                <b>第 {{ round }} 輪落骰</b>
                <span>{{ currentRoundEval.roundNote }}</span>
              </div>
            </div>

            <!-- 鍋內已投食材與累計九骰前三多實時排行帶 -->
            <div class="cm-pot-strip">
              <div class="ps-group">
                <span class="ps-lbl">🥘 鍋中主材（不重複）：</span>
                <span v-if="!committedMains.length" class="ps-empty">尚未下鍋</span>
                <span v-for="name in committedMains" :key="name" class="ps-chip">{{ name }}</span>
              </div>
              <div class="ps-group">
                <span class="ps-lbl">🧂 鍋中調料：</span>
                <span v-if="!Object.keys(committedSeasonings).length" class="ps-empty">第 3 輪隨意加</span>
                <span v-for="(q, name) in committedSeasonings" :key="name" class="ps-chip spice">{{ name }}×{{ q }}</span>
              </div>
              <div v-if="liveSummary" class="ps-top3">
                <span class="ps-lbl">🏆 前三多配對（累計 {{ liveSummary.totalDiceRolled }}/9 骰）：</span>
                <span
                  v-for="(t, i) in liveSummary.top3"
                  :key="t.face"
                  class="ps-rank-chip"
                  :class="{ first: i === 0, bad: t.face === 6 }"
                >
                  {{ i === 0 ? '🥇' : i === 1 ? '🥈' : '🥉' }} {{ t.meta.emoji }}{{ t.meta.name }}×{{ t.count }}{{ i === 0 ? `（${t.meta.styleTitle}）` : '' }}
                </span>
              </div>
            </div>
          </section>

          <!-- 右側控制區 -->
          <aside class="cm-ctrl-col">
            <!-- 狀態 1：選料下鍋階段 -->
            <template v-if="phase === 'pick' || phase === 'opening'">
              <div class="ctrl-card">
                <template v-if="round === 1 || round === 2">
                  <div class="cc-hd">
                    <h3>
                      {{ round === 1 ? '🥩 第 1 輪：挑選主材下鍋' : '🥬 第 2 輪：挑選新主材翻炒' }}
                    </h3>
                    <span class="cc-tip">
                      本輪已選 <b>{{ selectedMainNames.length }} / {{ MAX_MAINS_PER_ROUND }}</b> 種（每種主材限選 1 次、前兩輪不可重複，乾糧與成品菜不可下鍋）
                    </span>
                  </div>

                  <input
                    v-if="round === 1"
                    v-model="method"
                    type="text"
                    class="cm-input"
                    maxlength="28"
                    placeholder="可選填做法（如：大火爆炒、慢火收汁、炭香乾煎…）"
                  />

                  <div v-if="!unusedMains.length" class="cm-empty-box">
                    行囊裡沒有可用的生鮮主材喔（乾糧與成品菜無法下鍋炒）！請先去街邊露天菜市場找老麥、或去晨光城肉鋪／麵包房採買新鮮食材，也可以去河邊釣幾條鮮魚！
                  </div>

                  <div v-else class="cm-ing-grid">
                    <button
                      v-for="item in unusedMains"
                      :key="item.name"
                      type="button"
                      class="cm-main-card"
                      :class="{
                        picked: selectedMainNames.includes(item.name),
                        locked: !selectedMainNames.includes(item.name) && selectedMainNames.length >= MAX_MAINS_PER_ROUND,
                      }"
                      @click="toggleMainPick(item.name)"
                    >
                      <div class="ci-name">
                        <div class="ci-title-line">
                          <b>{{ item.name }}</b>
                          <span v-if="item.badge" class="ing-tag" :class="item.badge">{{ badgeText[item.badge] }}</span>
                        </div>
                        <small>持有 {{ item.qty }}・本局選 1 份</small>
                      </div>
                      <span class="pick-mark">{{ selectedMainNames.includes(item.name) ? '✓ 已選' : '＋ 選取' }}</span>
                    </button>
                  </div>
                </template>

                <!-- 第 3 輪：調料隨便加 -->
                <template v-else>
                  <div class="cc-hd">
                    <h3>🧂 第 3 輪：終段撒調料（調料可隨意加！）</h3>
                    <span class="cc-tip">
                      <template v-if="skippedRound2">身上無更多新主材，已自動跳過第 2 輪直接調味！</template>
                      <template v-else>調料種類與份數不限，撒完後投最後 3 顆風味骰！</template>
                    </span>
                  </div>

                  <div v-if="!availableSeasonings.length" class="cm-empty-box">
                    行囊裡暫時沒有海鹽、蔥薑蒜或香料喔！可直接點下方「蓋上鍋蓋出菜」，之後去街邊露天菜市場找青禾買齊調料再來～
                  </div>

                  <div v-else class="cm-ing-grid">
                    <div
                      v-for="item in availableSeasonings"
                      :key="item.name"
                      class="cm-ing-item"
                      :class="{ picked: (seasoningPicks[item.name] ?? 0) > 0 }"
                    >
                      <div class="ci-name">
                        <div class="ci-title-line">
                          <b>{{ item.name }}</b>
                          <span v-if="item.badge" class="ing-tag" :class="item.badge">{{ badgeText[item.badge] }}</span>
                        </div>
                        <small>餘 {{ item.avail }}</small>
                      </div>
                      <div class="ci-ctrl">
                        <button type="button" @click="adjustSeasoning(item.name, item.avail, -1)">−</button>
                        <span>{{ seasoningPicks[item.name] ?? 0 }}</span>
                        <button type="button" @click="adjustSeasoning(item.name, item.avail, 1)">+</button>
                      </div>
                    </div>
                  </div>
                </template>

                <p v-if="statusText" class="cm-warn">{{ statusText }}</p>

                <div class="cm-btn-stack">
                  <button
                    type="button"
                    class="cm-btn gold"
                    :disabled="phase === 'opening' || ((round === 1 || round === 2) && selectedMainNames.length <= 0) || (round === 3 && totalSeasoningsPicked <= 0)"
                    @click="tossIntoPanAndRoll"
                  >
                    🎲 {{ round === 3 ? '撒料入鍋・投最後 3 顆風味骰！' : `第 ${round} 輪下鍋・投 3 顆風味骰！` }}
                  </button>
                  <button
                    v-if="completedRounds.length >= 1"
                    type="button"
                    class="cm-btn warn-out"
                    @click="coverLidAndFinish"
                  >
                    🫕 不再續炒・直接蓋鍋出菜（目前累計 {{ completedRounds.length * 3 }} / 9 骰）
                  </button>
                </div>
              </div>
            </template>

            <!-- 狀態 2：投擲中 -->
            <template v-else-if="phase === 'rolling'">
              <div class="ctrl-card center-card">
                <div class="rolling-icon">🎲</div>
                <h3>風味骰正落入滾燙平底鍋……</h3>
                <p class="muted">滋滋油花四濺，看看累計前三多配對怎麼變！</p>
              </div>
            </template>

            <!-- 狀態 3：檢視本輪 3 顆骰子、唯一「重投骰子」按鈕、決定續炒或收鍋 -->
            <template v-else-if="phase === 'review' && currentRoundEval">
              <div class="ctrl-card">
                <div class="cc-hd">
                  <h3>🔥 第 {{ round }} 輪落骰結果</h3>
                  <span class="cc-tip">不滿意某顆骰子？點選它即可使用「重投骰子」</span>
                </div>

                <div class="dice-cards-3">
                  <button
                    v-for="(f, idx) in currentFaces"
                    :key="idx"
                    type="button"
                    class="die-card"
                    :class="{ selected: selectedSlot === idx, bad: FLAVOR_FACES[f].isBad }"
                    @click="selectDieSlot(idx as 0 | 1 | 2)"
                  >
                    <span class="dc-emoji">{{ FLAVOR_FACES[f].emoji }}</span>
                    <strong class="dc-name">{{ FLAVOR_FACES[f].name }}</strong>
                    <small class="dc-idx">骰子 #{{ idx + 1 }}</small>
                  </button>
                </div>

                <!-- 精簡純粹：只保留重投骰子！ -->
                <div class="skill-bar">
                  <div class="sb-top">
                    <b>🔄 烹飪重投骰子</b>
                    <span class="sb-counts">本局剩餘 {{ rerollLeft }} / {{ abilities.rerollMax }} 次</span>
                  </div>
                  <div v-if="abilities.rerollMax === 0" class="sb-hint">
                    烹飪熟練度達 Lv.50（手疾眼快）解鎖重投 1 次，Lv.100 / 200 / 300 逐步升至最多 4 次重投！
                  </div>
                  <button
                    v-else
                    type="button"
                    class="cm-btn gold tiny"
                    :disabled="selectedSlot === null || rerollLeft <= 0"
                    @click="doRerollSelected"
                  >
                    🔄 重投選中的骰子{{ selectedSlot !== null ? ` #${selectedSlot + 1}` : '' }}（餘 {{ rerollLeft }} 次）
                  </button>
                </div>

                <!-- 實時九骰前三多配對與糊鍋警告 -->
                <div v-if="liveSummary" class="live-summary" :class="{ scorched: liveSummary.isScorchedTop3 }">
                  <div class="ls-head">
                    <b>🏆 累計前三多配對（{{ liveSummary.totalDiceRolled }} / 9 骰）</b>
                    <span class="ls-score">檢定加值 {{ liveSummary.rollBonus >= 0 ? `+${liveSummary.rollBonus}` : liveSummary.rollBonus }}</span>
                  </div>
                  <div class="ls-rank-list">
                    <div v-for="(t, idx) in liveSummary.top3" :key="t.face" class="ls-rank-row" :class="{ bad: t.face === 6 }">
                      <span>{{ idx === 0 ? '🥇 第一多（最高權重）' : idx === 1 ? '🥈 第二多' : '🥉 第三多' }}</span>
                      <b>{{ t.meta.emoji }} {{ t.meta.name }} ×{{ t.count }}</b>
                      <small v-if="idx === 0">{{ t.meta.styleTitle }}</small>
                    </div>
                  </div>
                  <div v-if="liveSummary.isScorchedTop3" class="ls-scorch-alert">
                    ⚠️ 糊鍋已擠進前三！此時收鍋一定會糊鍋，吃後同時獲得正面增益與糊鍋 DEBUFF！
                  </div>
                </div>

                <div class="cm-btn-stack">
                  <button v-if="round === 1 && hasUnusedMainsForRound2" type="button" class="cm-btn gold" @click="advanceNextRound">
                    ➡️ 進入第 2 輪（再選 1～2 種新主材）
                  </button>
                  <button v-else-if="round === 1 && !hasUnusedMainsForRound2" type="button" class="cm-btn gold" @click="advanceNextRound">
                    🧂 已無更多新主材・跳過第 2 輪直進第 3 輪調料
                  </button>
                  <button v-else-if="round === 2" type="button" class="cm-btn gold" @click="advanceNextRound">
                    🧂 進入第 3 輪（調料隨意撒・投最後 3 骰！）
                  </button>
                  <button
                    type="button"
                    class="cm-btn"
                    :class="round === 3 ? 'gold' : 'warn-out'"
                    @click="coverLidAndFinish"
                  >
                    {{ round === 3 ? '🫕 蓋上鍋蓋・蒸騰出菜！' : `🫕 提前蓋鍋收菜（僅 ${liveSummary?.totalDiceRolled ?? 3}/9 骰，成品會較差）` }}
                  </button>
                </div>
              </div>
            </template>

            <!-- 狀態 4：蓋鍋蓋蒸騰等待 AI 揭菜 -->
            <template v-else-if="phase === 'steaming'">
              <div class="ctrl-card center-card">
                <div class="rolling-icon">🫕</div>
                <h3>鍋蓋緊扣・蒸騰出香中……</h3>
                <p class="muted">{{ statusText }}</p>
              </div>
            </template>

            <!-- 狀態 5：揭鍋出菜羊皮紙成果卡 -->
            <template v-else-if="phase === 'result' && finalResult">
              <div class="result-parchment">
                <div class="rp-top">
                  <span class="rp-deg" :class="finalResult.rollInfo.degree">{{ degreeLabel[finalResult.rollInfo.degree] ?? finalResult.rollInfo.degree }}</span>
                  <span class="rp-roll">
                    D20：{{ finalResult.rollInfo.natural }} + {{ finalResult.rollInfo.bonus }} = <b>{{ finalResult.rollInfo.total }}</b> / DC {{ finalResult.rollInfo.dc }}
                  </span>
                </div>

                <h3>🍽️ 【{{ finalResult.dishName }}】×{{ finalResult.qty }}</h3>
                <p class="rp-desc">{{ finalResult.desc }}</p>

                <div v-if="finalResult.conditionDef" class="rp-buff" :class="{ hasDebuff: (finalResult.conditionDef.check_penalty ?? 0) > 0 }">
                  <b>✨ 食用效果（持續至下次長休前）：</b>
                  {{ finalResult.conditionDef.desc }}
                </div>
                <div v-else class="rp-buff muted-buff">
                  這道菜沒有附加正面增益，但勉強能墊墊肚子。
                </div>

                <div class="rp-xp">
                  烹飪熟練度 +{{ finalResult.xpGained }} EXP（{{ finalResult.levelBefore }} → <b>{{ finalResult.levelAfter }}</b>）
                  <span v-if="finalResult.unlockedMilestones.length" class="rp-unlock">
                    ★ 解鎖 Lv.{{ finalResult.unlockedMilestones.join(' / ') }} 專精！
                  </span>
                </div>

                <div class="rp-actions">
                  <button type="button" class="cm-btn gold tiny" @click="eatNow">🍽️ 立刻享用</button>
                  <button v-if="canSavePrivate" type="button" class="cm-btn sub tiny" @click="saveAsPrivate">📖 收錄私房食譜</button>
                  <button type="button" class="cm-btn sub tiny" @click="cookAnother">🔥 再炒一鍋</button>
                  <button type="button" class="cm-btn sub tiny" @click="handleClose">收起灶台</button>
                </div>
              </div>
            </template>
          </aside>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.cm-backdrop {
  position: fixed; inset: 0; z-index: 1250;
  background: rgba(8, 5, 3, 0.82); backdrop-filter: blur(4px);
  display: grid; place-items: center; padding: 14px;
}
.cm-shell {
  width: min(1180px, 98vw); height: min(790px, 94vh);
  border-radius: 14px; overflow: hidden; display: flex; flex-direction: column;
  background: linear-gradient(180deg, #1d140d 0%, #120c08 100%);
  border: 1.5px solid rgba(226, 178, 96, 0.58);
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.85); color: #f6ead4;
}
.cm-header {
  display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
  padding: 10px 16px; background: linear-gradient(180deg, #2d1e12, #1f140c);
  border-bottom: 1px solid rgba(214, 168, 92, 0.38);
}
.cm-title-wrap { display: flex; align-items: center; gap: 10px; }
.cm-emblem {
  width: 38px; height: 38px; border-radius: 10px; display: grid; place-items: center; font-size: 20px;
  background: linear-gradient(135deg, #c97324, #7a3c0e); border: 1px solid #f4c668;
}
.cm-title-wrap h2 { margin: 0 0 3px; font-size: 16px; color: #fce5b4; }
.cm-meta-row { display: flex; flex-wrap: wrap; gap: 6px; font-size: 11px; }
.cm-venue-pill, .cm-fee-pill, .cm-lv-pill, .cm-ai-pill {
  padding: 2px 8px; border-radius: 999px;
  border: 1px solid rgba(214, 170, 96, 0.4); background: rgba(34, 24, 15, 0.85); color: #ebd6ad;
}
.cm-venue-pill { border-color: rgba(244, 152, 72, 0.65); color: #ffd49e; }
.cm-ai-pill { border-color: rgba(98, 212, 146, 0.45); color: #a7f2bf; }

.cm-rounds-bar { display: flex; gap: 6px; flex-wrap: wrap; }
.cm-step {
  padding: 4px 10px; border-radius: 999px; font-size: 11.5px; font-weight: 700;
  background: rgba(28, 20, 13, 0.85); border: 1px solid rgba(190, 150, 90, 0.28); color: #a49071;
}
.cm-step.active { background: linear-gradient(180deg, #b86a1e, #7b3e0d); border-color: #f4c668; color: #fff6e0; }
.cm-step.done { background: rgba(46, 114, 66, 0.38); border-color: rgba(114, 214, 142, 0.58); color: #b7f5c6; }
.cm-step.skipped { opacity: 0.65; text-decoration: line-through; }
.cm-close {
  width: 32px; height: 32px; border-radius: 8px; cursor: pointer;
  background: rgba(44, 28, 18, 0.9); border: 1px solid rgba(214, 170, 96, 0.45); color: #f5dfb2; font-size: 15px;
}

.cm-main { flex: 1; min-height: 0; display: grid; grid-template-columns: 1.15fr 0.85fr; }
.cm-stage-col {
  display: flex; flex-direction: column; min-height: 0;
  border-right: 1px solid rgba(214, 170, 96, 0.28); background: #120c08;
}
.cm-canvas-wrap { position: relative; flex: 1; min-height: 260px; overflow: hidden; }
.cm-canvas-host { width: 100%; height: 100%; }

.cm-fallback-pan {
  position: absolute; inset: 0; display: grid; place-items: center;
  background: radial-gradient(circle, #382214, #140c08);
}
.fp-pan {
  width: 260px; height: 260px; border-radius: 50%;
  background: radial-gradient(circle, #332e2b, #191716); border: 10px solid #121010;
  box-shadow: 0 0 32px rgba(255, 110, 32, 0.35), inset 0 0 24px rgba(0, 0, 0, 0.75);
  display: grid; place-items: center; padding: 18px;
}
.fp-lid { font-size: 16px; font-weight: 800; color: #ffe6ad; text-align: center; }
.fp-dice-row { display: flex; gap: 10px; }
.fp-die {
  width: 64px; height: 64px; border-radius: 10px; cursor: pointer;
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  background: #f5e7ca; border: 2px solid #b67d2c; color: #2b180b; font-weight: 800;
}
.fp-die.bad { background: #3c2026; border-color: #d95262; color: #ffacb5; }
.fp-die.selected { box-shadow: 0 0 0 3px #ffd65c; }

.cm-steam-banner, .cm-combo-banner {
  position: absolute; left: 14px; right: 14px; bottom: 12px; padding: 9px 14px; border-radius: 10px;
  background: rgba(20, 14, 9, 0.88); border: 1px solid rgba(240, 194, 98, 0.6);
  display: flex; flex-direction: column; gap: 2px; font-size: 12.5px; color: #ffe8b5; pointer-events: none;
}
.cm-combo-banner.bad { border-color: rgba(226, 92, 102, 0.75); color: #ffb9bf; }
.cm-combo-banner span { font-size: 11.5px; opacity: 0.92; }

.cm-pot-strip {
  padding: 9px 12px; border-top: 1px solid rgba(214, 170, 96, 0.26);
  background: rgba(24, 17, 11, 0.94); display: flex; flex-direction: column; gap: 5px; font-size: 12px;
}
.ps-group, .ps-top3 { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; }
.ps-lbl { color: #d8c29a; font-weight: 700; }
.ps-empty { color: #8c7b60; font-size: 11.5px; }
.ps-chip {
  padding: 2px 7px; border-radius: 999px; font-size: 11px;
  background: rgba(112, 66, 22, 0.55); border: 1px solid rgba(224, 176, 92, 0.5); color: #ffefca;
}
.ps-chip.spice { background: rgba(46, 104, 62, 0.45); border-color: rgba(114, 206, 134, 0.5); color: #ccf7d4; }
.ps-rank-chip {
  padding: 2px 8px; border-radius: 6px; font-size: 11px; font-weight: 700;
  background: rgba(46, 32, 18, 0.9); border: 1px solid rgba(206, 162, 92, 0.36); color: #f6e2b4;
}
.ps-rank-chip.first { background: rgba(134, 78, 18, 0.78); border-color: #f4c668; color: #fff8e2; }
.ps-rank-chip.bad { background: rgba(114, 30, 38, 0.72); border-color: #e26470; color: #ffd0d5; }

.cm-ctrl-col { padding: 12px 14px; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; }
.ctrl-card {
  display: flex; flex-direction: column; gap: 10px; padding: 12px 14px; border-radius: 11px;
  background: rgba(28, 20, 13, 0.92); border: 1px solid rgba(214, 170, 96, 0.34);
}
.center-card { align-items: center; text-align: center; padding: 36px 16px; }
.rolling-icon { font-size: 44px; animation: cm-bounce 0.8s infinite alternate; }
@keyframes cm-bounce { from { transform: translateY(0); } to { transform: translateY(-8px); } }

.cc-hd { display: flex; flex-direction: column; gap: 3px; }
.cc-hd h3 { margin: 0; font-size: 14.5px; color: #fae3b0; }
.cc-tip { font-size: 11.5px; color: #bfa982; line-height: 1.4; }
.cc-tip b { color: #ffe08a; }

.cm-input {
  width: 100%; box-sizing: border-box; padding: 7px 10px; border-radius: 8px;
  background: rgba(16, 11, 8, 0.92); border: 1px solid rgba(206, 162, 92, 0.4); color: #f8ebd2; font-size: 12.5px;
}
.cm-empty-box {
  padding: 12px; border-radius: 8px; background: rgba(18, 13, 9, 0.85);
  border: 1px dashed rgba(206, 162, 92, 0.35); font-size: 12.5px; color: #cbb58e; line-height: 1.5;
}
.cm-ing-grid {
  display: grid; grid-template-columns: repeat(auto-fill, minmax(168px, 1fr));
  gap: 7px; max-height: 295px; overflow-y: auto; padding-right: 3px;
}
.cm-main-card {
  padding: 8px 10px; border-radius: 8px; cursor: pointer; text-align: left;
  background: rgba(20, 14, 9, 0.88); border: 1px solid rgba(190, 150, 90, 0.28);
  display: flex; justify-content: space-between; align-items: center; gap: 6px; color: #f6e7c6;
}
.cm-main-card.picked { border-color: #f4c668; background: rgba(112, 64, 18, 0.58); }
.cm-main-card.locked { opacity: 0.42; }
.pick-mark {
  font-size: 11px; font-weight: 800; padding: 3px 7px; border-radius: 999px; flex: none;
  background: rgba(48, 34, 20, 0.9); border: 1px solid rgba(206, 162, 92, 0.4); color: #f3d79e;
}
.cm-main-card.picked .pick-mark { background: #2c7a42; border-color: #8be0a2; color: #fff; }

.cm-ing-item {
  padding: 7px 9px; border-radius: 8px; background: rgba(20, 14, 9, 0.86);
  border: 1px solid rgba(190, 150, 90, 0.25);
  display: flex; justify-content: space-between; align-items: center; gap: 6px;
}
.cm-ing-item.picked { border-color: #f4c668; background: rgba(102, 58, 18, 0.52); }
.ci-name { display: flex; flex-direction: column; min-width: 0; gap: 2px; }
.ci-title-line { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
.ci-name b { font-size: 12.5px; color: #f8e8c8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ing-tag { font-size: 10px; font-weight: 800; padding: 1px 5px; border-radius: 999px; line-height: 1.3; }
.ing-tag.monster { background: rgba(154, 72, 28, 0.5); border: 1px solid rgba(242, 162, 82, 0.55); color: #ffdca8; }
.ing-tag.fantasy { background: rgba(68, 72, 164, 0.5); border: 1px solid rgba(154, 168, 255, 0.6); color: #d8e0ff; }
.ing-tag.lust_arouse { background: rgba(176, 46, 108, 0.55); border: 1px solid rgba(255, 134, 192, 0.68); color: #ffd4ea; }
.ing-tag.lust_stamina { background: rgba(34, 118, 146, 0.55); border: 1px solid rgba(126, 224, 255, 0.65); color: #d2f6ff; }
.ci-name small { font-size: 10.5px; color: #b7a07a; }
.ci-ctrl { display: inline-flex; align-items: center; gap: 5px; }
.ci-ctrl button {
  width: 24px; height: 24px; padding: 0; border-radius: 5px; cursor: pointer;
  display: inline-flex; align-items: center; justify-content: center; line-height: 1;
  font-size: 14px; font-weight: 900; background: rgba(18, 12, 8, 0.95);
  border: 1px solid rgba(206, 162, 92, 0.45); color: #ffe092;
}
.ci-ctrl span { min-width: 14px; text-align: center; font-size: 12px; font-weight: 800; color: #ffe08a; }

.cm-warn { margin: 0; font-size: 12px; color: #ffab96; }

.dice-cards-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
.die-card {
  padding: 10px 6px; border-radius: 10px; cursor: pointer;
  display: flex; flex-direction: column; align-items: center; gap: 3px;
  background: linear-gradient(180deg, #f8ecd2, #e5d1a9); border: 2px solid #b58237; color: #2c190b;
  transition: transform 0.14s, box-shadow 0.14s;
}
.die-card:hover { transform: translateY(-2px); }
.die-card.bad { background: linear-gradient(180deg, #4b2830, #281419); border-color: #d95262; color: #ffadb6; }
.die-card.selected {
  box-shadow: 0 0 0 3px #ffd65c, 0 6px 16px rgba(255, 210, 88, 0.45);
  border-color: #9e5d14; color: #2c190b; transform: translateY(-3px);
}
.die-card.bad.selected { color: #ffadb6; border-color: #ff7c88; }
.dc-emoji { font-size: 26px; line-height: 1; }
.dc-name { font-size: 13.5px; font-weight: 900; color: inherit; }
.dc-idx { font-size: 10.5px; opacity: 0.78; color: inherit; }

.skill-bar {
  padding: 9px 11px; border-radius: 9px; background: rgba(18, 13, 9, 0.88);
  border: 1px solid rgba(206, 162, 92, 0.32); display: flex; flex-direction: column; gap: 7px;
}
.sb-top { display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: #fae0a5; }
.sb-counts { font-size: 11px; color: #a7ebb8; }
.sb-hint { font-size: 11.5px; color: #b7a27d; line-height: 1.45; }

.live-summary {
  padding: 9px 11px; border-radius: 9px; background: rgba(34, 24, 15, 0.9);
  border: 1px solid rgba(206, 162, 92, 0.32); font-size: 12px; display: flex; flex-direction: column; gap: 6px;
}
.live-summary.scorched { border-color: rgba(226, 86, 98, 0.72); background: rgba(58, 22, 26, 0.72); }
.ls-head { display: flex; justify-content: space-between; align-items: center; color: #fce3ae; }
.ls-score { font-size: 11.5px; font-weight: 800; color: #a8f0bc; }
.ls-rank-list { display: flex; flex-direction: column; gap: 4px; }
.ls-rank-row {
  display: flex; align-items: center; justify-content: space-between; gap: 6px;
  padding: 4px 8px; border-radius: 6px; background: rgba(18, 12, 8, 0.72); font-size: 11.5px;
}
.ls-rank-row.bad { background: rgba(114, 28, 36, 0.55); color: #ffc5cb; }
.ls-rank-row small { color: #ffd980; font-size: 11px; }
.ls-scorch-alert {
  padding: 6px 8px; border-radius: 6px; background: rgba(176, 38, 48, 0.35);
  border: 1px solid rgba(242, 112, 122, 0.65); color: #ffd2d6; font-size: 11.5px; line-height: 1.45; font-weight: 700;
}

.cm-btn-stack { display: flex; flex-direction: column; gap: 7px; margin-top: 2px; }
.cm-btn {
  padding: 9px 14px; border-radius: 9px; cursor: pointer; font-size: 13px; font-weight: 800;
  background: rgba(44, 31, 20, 0.92); border: 1px solid rgba(206, 162, 92, 0.45); color: #f4e1bb;
}
.cm-btn.gold { background: linear-gradient(180deg, #c27020, #7c3f0c); border: 1.5px solid #f4c668; color: #fff7e2; }
.cm-btn.warn-out { background: rgba(74, 36, 24, 0.72); border-color: rgba(226, 126, 94, 0.55); color: #ffd5c4; }
.cm-btn.tiny { padding: 6px 11px; font-size: 12px; }
.cm-btn:disabled { opacity: 0.42; cursor: not-allowed; }

.result-parchment {
  padding: 16px; border-radius: 12px; background: linear-gradient(180deg, #f6ebd1, #e5d2ad);
  border: 2px solid #b5843c; color: #2b1a0c; display: flex; flex-direction: column; gap: 10px;
}
.rp-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12px; }
.rp-deg { padding: 3px 10px; border-radius: 999px; font-weight: 900; color: #fff; background: #8a4b14; }
.rp-deg.critical { background: #c26a12; }
.rp-deg.success { background: #2c7a42; }
.rp-deg.fail, .rp-deg.fumble { background: #8c2c24; }
.result-parchment h3 { margin: 0; font-size: 18px; color: #201105; }
.rp-desc { margin: 0; font-size: 13px; line-height: 1.55; }
.rp-buff {
  padding: 8px 10px; border-radius: 8px; background: rgba(138, 75, 20, 0.13);
  border: 1px solid rgba(138, 75, 20, 0.25); font-size: 12.5px; color: #361d09; line-height: 1.5;
}
.rp-buff.hasDebuff {
  background: rgba(164, 42, 48, 0.14); border-color: rgba(178, 52, 58, 0.45); color: #4a1216;
}
.rp-buff.muted-buff { opacity: 0.8; }
.rp-xp { font-size: 12px; color: #5b3815; }
.rp-unlock { margin-left: 6px; font-weight: 900; color: #a83812; }
.rp-actions { display: flex; flex-wrap: wrap; gap: 7px; padding-top: 4px; }

@media (max-width: 880px) {
  .cm-backdrop { padding: 0; }
  .cm-shell { width: 100vw; height: 100dvh; border-radius: 0; border: none; }
  .cm-header { padding: 8px 10px; gap: 6px; }
  .cm-main { grid-template-columns: 1fr; grid-template-rows: 36vh 1fr; }
  .cm-stage-col { border-right: none; border-bottom: 1px solid rgba(214, 170, 96, 0.3); }
  .cm-canvas-wrap { min-height: 170px; }
  .cm-ing-grid { max-height: 200px; grid-template-columns: 1fr; }
}
</style>

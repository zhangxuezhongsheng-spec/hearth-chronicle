<script setup lang="ts">
// 長休營地非阻塞互動疊層（桌面端與手機端共用）：
// 1. 角落迷你後台 AI 醞釀徽章（轉圈不擋操作 → 就緒變金色呼吸按鈕 → 點擊隨時進入 Galgame 夜話動畫）
// 2. 後台 AI 就緒後的溫和浮動提醒卡（「立即進入夜話動畫」／「稍後再看」）
// 3. 營地活動快捷抽屜：煮夜宵、磨刀保養、燈下冥想、爐火擲骰局、野外排班守夜、整理行囊／升級
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import GameIcon from '@/components/ui/GameIcon.vue'
import CampFarkleModal from './CampFarkleModal.vue'
import {
  CAMP_MAX_PREP_ACTIONS,
  campActivityForCell,
  computeWatchAmbushReduction,
  findCampCookIngredient,
  type CampActivityKind,
} from '@/engine/campActivities'
import { ownedSpecialDice } from '@/engine/farkleDice'
import { hasFlag } from '@/engine/storyFlags'
import { CAMP_PREP_LINES } from '@/engine/campNightAi'
import { CAMP_EVENT_LABEL } from '@/engine/campEvents'
import { conditionName } from '@/engine/data'
import { campCompanions } from '@/engine/campRoster'
import { useGame } from '@/stores/game'

const props = defineProps<{
  mobile?: boolean
  /** 是否正處於 2.5D 沙盒營地實景模式（實景模式由地圖物件觸發烹飪／骰盤／編隊／入睡，不重複堆大按鈕） */
  sandboxMode?: boolean
  /** 桌面端羊皮紙地圖板內的流內掛載槽（例如 '#camp-board-dock'）；存在時將按鈕列停靠在流內，徹底杜絕與底部欄重疊 */
  dockTarget?: string | null
}>()
const emit = defineEmits<{
  openParty: []
  openBag: []
}>()

const game = useGame()
const s = computed(() => game.state)
const session = computed(() => s.value?.campSession ?? null)
const bg = computed(() => game.campDramaBg)
const showOverlay = computed(() => game.inCampMap && !game.campTheatre)

const dockTargetEl = ref<HTMLElement | null>(null)
function syncDockReady() {
  if (props.mobile || !props.dockTarget || typeof document === 'undefined') {
    dockTargetEl.value = null
    return
  }
  const el = document.querySelector<HTMLElement>(props.dockTarget)
  dockTargetEl.value = el?.isConnected ? el : null
}
onMounted(() => { void nextTick(syncDockReady) })
watch(() => [props.mobile, props.dockTarget, showOverlay.value] as const, () => {
  syncDockReady()
  void nextTick(syncDockReady)
}, { immediate: true })
const useBoardDock = computed(() => !props.mobile && !!props.dockTarget && !!dockTargetEl.value?.isConnected)

const panelOpen = ref(false)
const farkleOpen = ref(false)
const prepLineIdx = ref(0)
const selectedDiceOppId = ref<string>('')
const selectedWatchId = ref<string>('')
const lastFarkle = ref<{ summary: string; outcome: 'win' | 'lose' } | null>(null)
const tutorialDiceOpened = ref(false)
const tutorialIntro = computed(() => !!s.value && s.value.origin === 'deprived'
  && session.value?.place === 'barracks' && hasFlag(s.value, 'deprived_tutorial_camp_started')
  && !hasFlag(s.value, 'deprived_tutorial_dice_done') && !hasFlag(s.value, 'deprived_tutorial_sleep_done'))

let prepTimer = 0
function syncPrepTimer() {
  window.clearInterval(prepTimer)
  prepTimer = 0
  if (bg.value?.status === 'loading') {
    prepLineIdx.value = Math.floor(Math.random() * CAMP_PREP_LINES.length)
    prepTimer = window.setInterval(() => {
      prepLineIdx.value = (prepLineIdx.value + 1) % CAMP_PREP_LINES.length
    }, 2400)
  }
}
watch(() => bg.value?.status, syncPrepTimer, { immediate: true })
onBeforeUnmount(() => window.clearInterval(prepTimer))

// 進入新營地時初始化預設人選並自動展開一次（桌面端直接收斂成側邊不擋圖，手機端預設收起只露精緻按鈕避免遮擋地圖）
watch(
  () => game.inCampMap,
  (inCamp) => {
    lastFarkle.value = null
    tutorialDiceOpened.value = false
    farkleOpen.value = false
    if (!inCamp) {
      panelOpen.value = false
      return
    }
    const companionsList = campCompanions(s.value)
    selectedDiceOppId.value = session.value?.diceHostNpcId ?? companionsList[0]?.id ?? ''
    selectedWatchId.value = session.value?.watchMemberId ?? companionsList[0]?.id ?? s.value?.party[0]?.id ?? ''
    panelOpen.value = false
  },
  { immediate: true },
)

// 2.5D 沙盒營地點擊實景「骰子棋盤桌」時，立即開啟快艇骰局並自動預設棋盤桌旁的同伴為對手（仍可於彈窗切換）
watch(
  () => game.campDiceRequest,
  (req) => {
    if (!req || !game.inCampMap) return
    const companionsList = campCompanions(s.value)
    const desired = req.opponentId && companionsList.some((m) => m.id === req.opponentId)
      ? req.opponentId
      : (session.value?.diceHostNpcId ?? companionsList[0]?.id ?? '')
    selectedDiceOppId.value = desired
    openFarkleTable()
  },
)

// 讀檔後依持久旗標恢復：未看夜話先演出，已看則重新引導骰局；結算後演出勝負。
watch(
  () => [game.inCampMap, game.campTheatre, farkleOpen.value, s.value?.flags, tutorialIntro.value] as const,
  () => {
    const state = s.value
    if (!state || !game.inCampMap || session.value?.place !== 'barracks' || game.campTheatre || farkleOpen.value) return
    if (tutorialIntro.value) {
      if (!hasFlag(state, 'deprived_tutorial_intro_done')) game.openRuneTutorialDrama()
      else if (!tutorialDiceOpened.value) { tutorialDiceOpened.value = true; openFarkleTable() }
    } else if (hasFlag(state, 'deprived_tutorial_intro_done') && hasFlag(state, 'deprived_tutorial_dice_done')
      && !hasFlag(state, 'deprived_tutorial_result_done') && !hasFlag(state, 'deprived_tutorial_sleep_done')) {
      game.openRuneTutorialResult()
    }
  },
  { immediate: true, deep: true },
)

const companions = computed(() => campCompanions(s.value))
const allMembers = computed(() => [...(s.value?.party ?? []), ...(s.value?.campReserve ?? [])])
const actionsLeft = computed(() => session.value?.actionsLeft ?? CAMP_MAX_PREP_ACTIONS)
const doneActions = computed(() => new Set(session.value?.doneActions ?? []))
const pendingBuffNames = computed(() => (session.value?.pendingBuffs ?? []).map((id) => conditionName(id)))
const dicePlayed = computed(() => session.value?.diceGamesPlayed ?? 0)
const specialDiceCount = computed(() => ownedSpecialDice(s.value).reduce((sum, e) => sum + e.qty, 0))
const isOutdoorCamp = computed(() => session.value?.place === 'camp' || session.value?.place === 'safe')
const cookIngredient = computed(() => (s.value ? findCampCookIngredient(s.value) : null))
const nearbyActivity = computed(() => campActivityForCell(game.cell?.kind))
const activityLog = computed(() => (session.value?.activityLog ?? []).slice(0, 4))

const watchPreviewMember = computed(() =>
  allMembers.value.find((m) => m.id === selectedWatchId.value) ?? allMembers.value[0] ?? null,
)
const watchPreviewPct = computed(() => Math.round(computeWatchAmbushReduction(watchPreviewMember.value) * 100))

const readyHeadline = computed(() => {
  const primary = bg.value?.plan?.primary
  if (primary) {
    const label = CAMP_EVENT_LABEL[primary.kind] ?? '營地夜話'
    return `${label}・${primary.title}`
  }
  return bg.value?.drama?.title || '營火邊的靜謐夜話'
})

function openFarkleTable() {
  panelOpen.value = false
  farkleOpen.value = true
}

function onFarkleSettled(summary: string, outcome: 'win' | 'lose') {
  lastFarkle.value = { summary, outcome }
}

function doActivity(kind: CampActivityKind) {
  if (kind === 'dice') {
    openFarkleTable()
    return
  }
  if (kind === 'watch') {
    game.runCampActivity('watch', { targetMemberId: selectedWatchId.value || null })
    return
  }
  game.runCampActivity(kind)
}
</script>

<template>
  <div v-if="showOverlay" class="camp-overlay-layer" :class="{ mobile: props.mobile }">
    <!-- 1. 後台 AI 夜話迷你角落徽章＋營地快捷按鈕（2.5D 沙盒模式下精簡停靠於頂部，讓烹飪灶台／棋盤桌／編隊案／床帳成為實景互動主角） -->
    <Teleport :to="useBoardDock && dockTargetEl ? dockTargetEl : 'body'" :disabled="!useBoardDock">
      <div class="camp-corner-bar" :class="{ docked: useBoardDock, 'sandbox-top': props.sandboxMode && !props.mobile && !useBoardDock }">
      <button
        v-if="bg?.status === 'loading'"
        type="button"
        class="camp-ai-pill loading"
        :title="`今夜夜話正在後台醞釀中（${bg.progress?.stageLabel || '連線中'} · ${bg.elapsedSec ?? 0}s）：${CAMP_PREP_LINES[prepLineIdx]}`"
      >
        <span class="mini-spin" aria-hidden="true" />
        <span class="pill-text">夜話醞釀中{{ (bg.elapsedSec ?? 0) > 0 ? ` ${bg.elapsedSec}s` : '…' }}</span>
      </button>
      <button
        v-else-if="bg?.status === 'error'"
        type="button"
        class="camp-ai-pill error"
        :title="bg.errorMsg || '長休夜話 API 請求異常，點擊重試'"
        @click="game.retryCampDramaAi()"
      >
        <span aria-hidden="true">⚠️</span>
        <span class="pill-text">夜話生成異常・點此重試</span>
      </button>
      <button
        v-else-if="bg?.status === 'ready'"
        type="button"
        class="camp-ai-pill ready"
        title="今夜的營地夜話已準備就緒，點擊進入動畫"
        @click="game.openReadyCampDrama()"
      >
        <span class="spark" aria-hidden="true">✨</span>
        <span class="pill-text">夜話已就緒・點此進入</span>
      </button>
      <button
        v-else-if="bg?.status === 'played'"
        type="button"
        class="camp-ai-pill played"
        title="重新回顧今晚的營地夜話演出"
        @click="game.openReadyCampDrama()"
      >
        <span aria-hidden="true">📖</span>
        <span class="pill-text">重溫今夜夜話</span>
      </button>

      <template v-if="props.sandboxMode && !props.mobile">
        <div class="camp-sandbox-guide" title="走近或直接左鍵點擊營地內的實物設施即可互動">
          <span>🍳 灶台烹飪</span>
          <i aria-hidden="true">·</i>
          <span>🎲 棋盤擲骰</span>
          <i aria-hidden="true">·</i>
          <span>⚔️ 編隊換班</span>
          <i aria-hidden="true">·</i>
          <span>🌙 床帳入睡</span>
        </div>
        <button
          type="button"
          class="camp-toggle-btn compact"
          :class="{ open: panelOpen }"
          title="開啟營地額外整備（磨刀保養／燈下冥想／夜間排班守夜）"
          @click="panelOpen = !panelOpen"
        >
          <span aria-hidden="true">🔥</span>
          <span>整備</span>
          <span class="ap-badge">{{ actionsLeft }}/{{ CAMP_MAX_PREP_ACTIONS }}</span>
        </button>
      </template>
      <template v-else>
        <button
          type="button"
          class="camp-toggle-btn"
          :class="{ open: panelOpen, highlight: !!nearbyActivity }"
          @click="panelOpen = !panelOpen"
        >
          <span aria-hidden="true">🔥</span>
          <span>營地活動</span>
          <span class="ap-badge">{{ actionsLeft }}/{{ CAMP_MAX_PREP_ACTIONS }}</span>
        </button>
        <button
          type="button"
          class="camp-toggle-btn"
          title="拉開木櫃擺上六面骰盤，和隊友來局爐火博弈"
          @click="openFarkleTable()"
        >
          <span aria-hidden="true">🎲</span>
          <span>木桌骰局</span>
        </button>
      </template>
      </div>
    </Teleport>

    <!-- 2. 後台 AI 讀完後的溫和提醒浮卡（不鎖全屏，玩家可立即進入動畫或稍後再看） -->
    <Transition name="camp-toast">
      <div v-if="bg?.status === 'ready' && bg.notifyOpen" class="camp-ready-toast" role="dialog" aria-label="營地夜話就緒提醒">
        <div class="toast-head">
          <span class="toast-icon" aria-hidden="true">🕯️</span>
          <div class="toast-titles">
            <b>今夜的營地夜話已準備就緒</b>
            <small>{{ readyHeadline }}</small>
          </div>
        </div>
        <div class="toast-actions">
          <button type="button" class="btn-enter" @click="game.openReadyCampDrama()">
            ▶ 進入夜話動畫
          </button>
          <button type="button" class="btn-later" @click="game.dismissCampDramaNotify()">
            稍後再看
          </button>
        </div>
      </div>
    </Transition>

    <!-- 3. 營地活動整備面板（煮夜宵／磨刀／冥想／爐火擲骰／排班守夜） -->
    <Transition name="camp-panel">
      <section v-if="panelOpen" class="camp-panel" aria-label="長休營地整備活動">
        <header class="panel-head">
          <div class="panel-title-wrap">
            <b>🔥 營地整備與夜話小事</b>
            <span class="ap-pill">⚡ 整備精力 {{ actionsLeft }}/{{ CAMP_MAX_PREP_ACTIONS }}</span>
          </div>
          <button type="button" class="panel-close" aria-label="收起營地活動" @click="panelOpen = false">✕</button>
        </header>

        <div v-if="bg?.status === 'loading'" class="panel-bg-note">
          <span class="mini-spin sm" aria-hidden="true" />
          <span>{{ CAMP_PREP_LINES[prepLineIdx] }}</span>
        </div>

        <div v-if="pendingBuffNames.length" class="buff-strip">
          <span class="buff-strip-lbl">次日生效：</span>
          <span v-for="bn in pendingBuffNames" :key="bn" class="buff-chip">✦ {{ bn }}</span>
        </div>

        <div class="act-grid">
          <!-- 煮夜宵 -->
          <div class="act-card" :class="{ done: doneActions.has('cook'), near: nearbyActivity === 'cook' }">
            <div class="act-top">
              <span class="act-name">🍲 {{ cookIngredient ? '烹煮營火大餐' : '篝火熱夜宵' }}</span>
              <span v-if="nearbyActivity === 'cook'" class="near-tag">就在手邊</span>
              <span v-else-if="doneActions.has('cook')" class="done-tag">已完成</span>
            </div>
            <p class="act-desc">
              <template v-if="cookIngredient">
                消耗 1 份「{{ cookIngredient }}」：明日全隊 +10 暫時生命、檢定與豁免 +1，隊友好感 +2。
              </template>
              <template v-else>
                用營地口糧熱一鍋濃湯：明日全隊 +6 暫時生命、主動檢定 +1，隊友好感 +1。
              </template>
            </p>
            <button
              type="button"
              class="act-btn"
              :disabled="doneActions.has('cook') || actionsLeft <= 0"
              @click="doActivity('cook')"
            >
              {{ doneActions.has('cook') ? '今晚已煮過夜宵' : '動手煮夜宵（耗 1 精力）' }}
            </button>
            <button
              type="button"
              class="act-btn gold"
              style="margin-top: 6px;"
              @click="game.openCookingMinigame()"
            >
              🍳 架起平底鐵鍋・自由炒菜小遊戲（不耗精力）
            </button>
          </div>

          <!-- 磨刀保養 -->
          <div class="act-card" :class="{ done: doneActions.has('sharpen'), near: nearbyActivity === 'sharpen' }">
            <div class="act-top">
              <span class="act-name">⚔️ 磨刀與護甲保養</span>
              <span v-if="nearbyActivity === 'sharpen'" class="near-tag">就在手邊</span>
              <span v-else-if="doneActions.has('sharpen')" class="done-tag">已完成</span>
            </div>
            <p class="act-desc">打磨刃口並檢修扣帶：明日全隊每場戰鬥命中 +1、傷害 +1。</p>
            <button
              type="button"
              class="act-btn"
              :disabled="doneActions.has('sharpen') || actionsLeft <= 0"
              @click="doActivity('sharpen')"
            >
              {{ doneActions.has('sharpen') ? '今晚已保養完畢' : '保養裝備（耗 1 精力）' }}
            </button>
          </div>

          <!-- 燈下冥想 -->
          <div class="act-card" :class="{ done: doneActions.has('meditate'), near: nearbyActivity === 'meditate' }">
            <div class="act-top">
              <span class="act-name">📚 燈下研讀與冥想</span>
              <span v-if="nearbyActivity === 'meditate'" class="near-tag">就在手邊</span>
              <span v-else-if="doneActions.has('meditate')" class="done-tag">已完成</span>
            </div>
            <p class="act-desc">複盤旅途心得與法術節點：主角獲得歷練，明日全隊智信檢定 +1、豁免 +1。</p>
            <button
              type="button"
              class="act-btn"
              :disabled="doneActions.has('meditate') || actionsLeft <= 0"
              @click="doActivity('meditate')"
            >
              {{ doneActions.has('meditate') ? '今晚已冥想完畢' : '挑燈冥想（耗 1 精力）' }}
            </button>
          </div>

          <!-- 爐火木桌骰局（《天國：拯救》風格 6d6 博弈，不耗整備精力） -->
          <div class="act-card dice-card" :class="{ near: nearbyActivity === 'dice' }">
            <div class="act-top">
              <span class="act-name">🎲 爐火木桌骰局（6d6）</span>
              <span class="free-tag">不耗精力{{ dicePlayed > 0 ? ` · 今晚已戰 ${dicePlayed} 局` : '' }}</span>
            </div>
            <p class="act-desc">
              拉開胡桃木櫃擺上六面骰盤，和夥伴一較手氣與膽色！
              <template v-if="specialDiceCount > 0">（行囊持有 <b>{{ specialDiceCount }}</b> 顆特殊骰可換上桌）</template>
              <template v-else>（可至城鎮「雜貨店」淘購特殊六面骰）</template>
            </p>
            <div class="act-row">
              <select v-if="companions.length" v-model="selectedDiceOppId" class="act-select" aria-label="選擇擲骰對手">
                <option v-for="m in companions" :key="m.id" :value="m.id">{{ m.name }}</option>
              </select>
              <button type="button" class="act-btn gold" :class="{ 'tutorial-dice-highlight': tutorialIntro }" @click="doActivity('dice')">
                🎲 開啟木桌骰局
              </button>
            </div>
            <div v-if="lastFarkle" class="dice-result" :class="lastFarkle.outcome">
              <div class="dice-quip">{{ lastFarkle.summary }}</div>
            </div>
          </div>

          <!-- 野外／安全房專屬：排班守夜 -->
          <div v-if="isOutdoorCamp" class="act-card watch-card" :class="{ done: !!session?.watchMemberId }">
            <div class="act-top">
              <span class="act-name">🛡️ 排班守夜</span>
              <span class="free-tag">不耗精力 · 夜襲 -{{ watchPreviewPct }}%</span>
            </div>
            <p class="act-desc">指定主守夜人，顯著降低野外遭襲機率，且明日全隊獲得「警戒守夜」（迴避 +1、先攻 +2）。</p>
            <div class="act-row">
              <select v-model="selectedWatchId" class="act-select" aria-label="選擇主守夜人">
                <option v-for="m in allMembers" :key="m.id" :value="m.id">
                  {{ m.name }}{{ m.isPlayer ? '（你）' : '' }}
                </option>
              </select>
              <button type="button" class="act-btn" @click="doActivity('watch')">
                {{ session?.watchMemberId === selectedWatchId ? '✓ 已排班' : '確認排班' }}
              </button>
            </div>
          </div>
        </div>

        <!-- 今晚營地小事紀錄 -->
        <ul v-if="activityLog.length" class="camp-log-mini">
          <li v-for="(line, i) in activityLog" :key="i">{{ line }}</li>
        </ul>

        <!-- 底部快捷操作：行囊換裝、隊伍升級、安然入睡 -->
        <footer class="panel-foot">
          <button type="button" class="foot-btn" @click="emit('openParty')">
            <GameIcon name="users" :size="14" />隊伍／升級
          </button>
          <button v-if="!props.mobile" type="button" class="foot-btn" @click="emit('openBag')">
            <GameIcon name="backpack" :size="14" />行囊換裝
          </button>
          <button type="button" class="foot-btn sleep" @click="game.finishCampAndSleep()">
            <GameIcon name="moon" :size="14" />安然入睡
          </button>
        </footer>
      </section>
    </Transition>

    <CampFarkleModal
      :open="farkleOpen"
      :initial-opponent-id="selectedDiceOppId"
      @close="farkleOpen = false"
      @settled="onFarkleSettled"
    />
  </div>
</template>

<style scoped>
.tutorial-dice-highlight { outline: 3px solid #ffe092; outline-offset: 3px; box-shadow: 0 0 18px #f6cd7199; }
.camp-overlay-layer {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 38;
}

.camp-corner-bar {
  position: fixed;
  bottom: 84px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 8px;
  pointer-events: auto;
  z-index: 40;
}

.camp-corner-bar.docked {
  position: static;
  bottom: auto;
  left: auto;
  transform: none;
  z-index: auto;
  width: 100%;
  justify-content: center;
  flex-wrap: wrap;
  gap: 8px;
}

.camp-corner-bar.sandbox-top {
  top: 46px;
  bottom: auto;
  left: 50%;
  transform: translateX(-50%);
  gap: 8px;
}

.camp-sandbox-guide {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 5px 13px;
  border-radius: 999px;
  border: 1px solid rgba(212, 165, 86, 0.42);
  background: rgba(20, 15, 11, 0.78);
  color: #ebdbb8;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.02em;
  backdrop-filter: blur(6px);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.35);
}

.camp-sandbox-guide i {
  font-style: normal;
  opacity: 0.45;
}

.camp-toggle-btn.compact {
  padding: 5px 10px;
  font-size: 11.5px;
}

.camp-overlay-layer.mobile .camp-corner-bar {
  top: 52px;
  bottom: auto;
  left: auto;
  right: 10px;
  transform: none;
  gap: 6px;
}

.camp-ai-pill,
.camp-toggle-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 999px;
  border: 1px solid rgba(212, 165, 86, 0.55);
  background: rgba(24, 17, 11, 0.92);
  color: #f3dfb0;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.03em;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.45);
  backdrop-filter: blur(6px);
  cursor: pointer;
  transition: transform 0.16s ease, border-color 0.16s ease, box-shadow 0.16s ease;
}

.camp-ai-pill:hover,
.camp-toggle-btn:hover {
  transform: translateY(-1px);
  border-color: #f0d083;
}

.camp-ai-pill.loading {
  cursor: default;
  border-color: rgba(212, 165, 86, 0.42);
  color: #dbc28c;
}

.camp-ai-pill.ready {
  background: linear-gradient(135deg, #4b3112, #7a4f18);
  border-color: #ffd97d;
  color: #fff3cf;
  animation: campReadyPulse 1.8s ease-in-out infinite;
}

.camp-ai-pill.played {
  border-color: rgba(154, 196, 134, 0.5);
  color: #cfe4be;
}

.camp-ai-pill.error {
  border-color: rgba(226, 125, 102, 0.72);
  background: rgba(66, 23, 16, 0.94);
  color: #ffc5b5;
}

.camp-toggle-btn.open {
  background: #3a2612;
  border-color: #f0d083;
}

.camp-toggle-btn.highlight {
  box-shadow: 0 0 0 2px rgba(240, 208, 131, 0.35), 0 4px 16px rgba(0, 0, 0, 0.45);
}

.ap-badge {
  padding: 1px 6px;
  border-radius: 999px;
  background: rgba(240, 208, 131, 0.2);
  color: #ffe29a;
  font-size: 11px;
  font-weight: 700;
}

.mini-spin {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  border: 2px solid rgba(240, 208, 131, 0.25);
  border-top-color: #f0d083;
  animation: campSpin 0.9s linear infinite;
  flex: none;
}

.mini-spin.sm {
  width: 10px;
  height: 10px;
}

@keyframes campSpin {
  to { transform: rotate(360deg); }
}

@keyframes campReadyPulse {
  0%, 100% { box-shadow: 0 0 0 0 rgba(255, 217, 125, 0.45), 0 4px 16px rgba(0, 0, 0, 0.45); }
  50% { box-shadow: 0 0 0 6px rgba(255, 217, 125, 0), 0 4px 20px rgba(240, 190, 80, 0.4); }
}

.camp-ready-toast {
  position: fixed;
  top: 92px;
  left: 50%;
  transform: translateX(-50%);
  width: min(420px, calc(100vw - 24px));
  padding: 14px 16px;
  border-radius: 12px;
  background: linear-gradient(180deg, rgba(38, 26, 15, 0.97), rgba(22, 15, 9, 0.97));
  border: 1.5px solid #f0c975;
  box-shadow: 0 12px 36px rgba(0, 0, 0, 0.65), 0 0 24px rgba(240, 201, 117, 0.22);
  pointer-events: auto;
  z-index: 45;
  display: grid;
  gap: 10px;
}

.camp-overlay-layer.mobile .camp-ready-toast {
  top: 94px;
}

.toast-head {
  display: flex;
  align-items: center;
  gap: 10px;
}

.toast-icon {
  font-size: 22px;
  line-height: 1;
}

.toast-titles {
  display: grid;
  gap: 2px;
}

.toast-titles b {
  color: #ffe39d;
  font-size: 14px;
}

.toast-titles small {
  color: #cfb98f;
  font-size: 12px;
}

.toast-actions {
  display: flex;
  gap: 8px;
}

.btn-enter {
  flex: 1;
  padding: 8px 12px;
  border-radius: 8px;
  border: 1px solid #ffe094;
  background: linear-gradient(180deg, #e0ad4f, #b98128);
  color: #1f1307;
  font-weight: 800;
  font-size: 13px;
  cursor: pointer;
}

.btn-later {
  padding: 8px 12px;
  border-radius: 8px;
  border: 1px solid rgba(212, 165, 86, 0.4);
  background: rgba(255, 255, 255, 0.05);
  color: #d7c39b;
  font-size: 12px;
  cursor: pointer;
}

.camp-panel {
  position: fixed;
  bottom: 126px;
  left: 50%;
  transform: translateX(-50%);
  width: min(440px, calc(100vw - 24px));
  max-height: min(68vh, calc(100vh - 210px));
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border-radius: 12px;
  background: rgba(24, 17, 11, 0.96);
  border: 1px solid rgba(212, 165, 86, 0.55);
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.68);
  color: #efe2c6;
  pointer-events: auto;
  overflow-y: auto;
  overscroll-behavior: contain;
  z-index: 41;
}

.camp-overlay-layer.mobile .camp-panel {
  top: auto;
  bottom: 124px;
  left: 10px;
  right: 10px;
  transform: none;
  width: auto;
  max-height: 58vh;
}

.panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 6px;
  border-bottom: 1px solid rgba(212, 165, 86, 0.25);
}

.panel-title-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.panel-title-wrap b {
  font-size: 14px;
  color: #f4d68c;
}

.ap-pill {
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(240, 208, 131, 0.16);
  border: 1px solid rgba(240, 208, 131, 0.35);
  color: #ffe39a;
  font-size: 11px;
  font-weight: 700;
}

.panel-close {
  width: 26px;
  height: 26px;
  padding: 0;
  border-radius: 6px;
  border: 1px solid rgba(212, 165, 86, 0.3);
  background: rgba(255, 255, 255, 0.04);
  color: #d6c29a;
  cursor: pointer;
}

.panel-bg-note {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 9px;
  border-radius: 7px;
  background: rgba(212, 165, 86, 0.1);
  border: 1px dashed rgba(212, 165, 86, 0.35);
  color: #d9c396;
  font-size: 11px;
}

.buff-strip {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  font-size: 11px;
}

.buff-strip-lbl {
  color: #b7a27c;
}

.buff-chip {
  padding: 2px 7px;
  border-radius: 999px;
  background: rgba(114, 178, 102, 0.18);
  border: 1px solid rgba(145, 212, 128, 0.42);
  color: #d2f0c5;
}

.act-grid {
  display: grid;
  gap: 8px;
}

.act-card {
  padding: 9px 10px;
  border-radius: 8px;
  background: rgba(42, 30, 19, 0.78);
  border: 1px solid rgba(212, 165, 86, 0.24);
  display: grid;
  gap: 5px;
}

.act-card.near {
  border-color: #f0cf82;
  background: rgba(62, 43, 22, 0.88);
}

.act-card.done {
  opacity: 0.74;
}

.act-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.act-name {
  font-size: 13px;
  font-weight: 700;
  color: #f5dfb0;
}

.near-tag,
.done-tag,
.free-tag {
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 999px;
}

.near-tag {
  background: rgba(240, 207, 130, 0.22);
  color: #ffe29a;
}

.done-tag {
  background: rgba(126, 184, 114, 0.2);
  color: #c5e8ba;
}

.free-tag {
  background: rgba(120, 168, 220, 0.18);
  color: #bddcff;
}

.act-desc {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.45;
  color: #c7b38d;
}

.act-row {
  display: flex;
  gap: 6px;
  align-items: center;
}

.act-select {
  flex: 1;
  min-width: 0;
  padding: 5px 8px;
  border-radius: 6px;
  background: #17100a;
  border: 1px solid rgba(212, 165, 86, 0.4);
  color: #f1e0bd;
  font-size: 12px;
}

.act-btn {
  padding: 6px 10px;
  border-radius: 6px;
  border: 1px solid rgba(212, 165, 86, 0.5);
  background: linear-gradient(180deg, #4b341c, #312111);
  color: #f6e1b4;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
}

.act-btn.gold {
  background: linear-gradient(180deg, #d7a147, #a77220);
  border-color: #ffe094;
  color: #1f1307;
  font-weight: 700;
}

.act-btn:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}

.dice-result {
  margin-top: 2px;
  padding: 6px 8px;
  border-radius: 6px;
  background: rgba(16, 11, 7, 0.65);
  border: 1px solid rgba(212, 165, 86, 0.28);
  font-size: 11.5px;
  display: grid;
  gap: 3px;
}

.dice-result.win { border-color: rgba(145, 212, 128, 0.55); }
.dice-result.lose { border-color: rgba(224, 122, 102, 0.5); }

.dice-nums {
  display: flex;
  align-items: center;
  gap: 6px;
  color: #e8d4ab;
}

.dice-nums b {
  color: #ffd97d;
}

.dice-quip {
  color: #c5b089;
  font-style: italic;
}

.camp-log-mini {
  margin: 0;
  padding: 6px 8px 6px 18px;
  border-radius: 7px;
  background: rgba(14, 10, 6, 0.65);
  border: 1px solid rgba(212, 165, 86, 0.18);
  font-size: 11px;
  line-height: 1.45;
  color: #bfaa84;
  display: grid;
  gap: 3px;
}

.panel-foot {
  display: flex;
  gap: 6px;
  padding-top: 6px;
  border-top: 1px solid rgba(212, 165, 86, 0.25);
}

.foot-btn {
  flex: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 7px 8px;
  border-radius: 7px;
  border: 1px solid rgba(212, 165, 86, 0.4);
  background: rgba(46, 33, 20, 0.85);
  color: #f0dcaf;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
}

.foot-btn.sleep {
  background: linear-gradient(180deg, #433261, #2a1e42);
  border-color: #b79de8;
  color: #efe7ff;
}

.camp-toast-enter-active,
.camp-toast-leave-active,
.camp-panel-enter-active,
.camp-panel-leave-active {
  transition: opacity 0.2s ease, transform 0.2s ease;
}

.camp-toast-enter-from,
.camp-toast-leave-to,
.camp-panel-enter-from,
.camp-panel-leave-to {
  opacity: 0;
  transform: translateY(-8px);
}
</style>

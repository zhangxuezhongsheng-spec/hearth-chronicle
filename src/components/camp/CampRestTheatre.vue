<script setup lang="ts">
// 長休全流程劇場疊層（博德之門 3 營地儀式感）：
// 1. prep：居中星月轉圈進度條＋16 條生動長休預備動作輪播（同步後台雙段 AI 寫劇本與正文）
// 2. drama：Galgame 演繹模式（專屬地點高清背景圖＋角色立繪／肖像＋「旁白框」與「對話框」嚴格分離＋無選擇題純自由打字回應關係轉折）
// 3. sleep：安然入眠→黎明晨光的黑金漸變過場（搭配夜眠豎琴與清晨鳥鳴音效）
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import Avatar from '@/components/ui/Avatar.vue'
import GameIcon from '@/components/ui/GameIcon.vue'
import { CAMP_PREP_LINES, campBgFor, normalizeGalgameFrames } from '@/engine/campNightAi'
import { CAMP_EVENT_LABEL, isLover, isSpouse } from '@/engine/campEvents'
import {
  DEFAULT_GALGAME_SPRITE_PREFS,
  getGalgameSpriteSet,
  loadGalgameSpritePrefs,
  resetGalgameSpritePrefs,
  resolveGalgameSpriteVariant,
  saveGalgameSpritePrefs,
  type GalgameSpritePrefs,
} from '@/engine/galgameSprites'
import { useGame } from '@/stores/game'

const game = useGame()
const s = computed(() => game.state)
const theatre = computed(() => game.campTheatre)

const prepIdx = ref(0)
const prepProgress = ref(8)
const beatIndex = ref(0)
const replyInput = ref('')
const sendingReply = ref(false)
const replied = ref(false)
const replyEl = ref<HTMLInputElement | null>(null)
const sleepStage = ref<'night' | 'dawn'>('night')

let prepTextTimer = 0
let prepBarTimer = 0
let sleepTimer = 0

function clearTimers() {
  window.clearInterval(prepTextTimer)
  window.clearInterval(prepBarTimer)
  window.clearTimeout(sleepTimer)
  prepTextTimer = 0
  prepBarTimer = 0
  sleepTimer = 0
}

onBeforeUnmount(clearTimers)

watch(
  () => theatre.value?.phase,
  (phase) => {
    clearTimers()
    if (phase === 'prep') {
      prepIdx.value = Math.floor(Math.random() * CAMP_PREP_LINES.length)
      prepProgress.value = 10
      beatIndex.value = 0
      replyInput.value = ''
      replied.value = false
      sendingReply.value = false
      prepTextTimer = window.setInterval(() => {
        prepIdx.value = (prepIdx.value + 1) % CAMP_PREP_LINES.length
      }, 950)
      prepBarTimer = window.setInterval(() => {
        // 緩慢推進至 92%，等劇本正文就緒時自動補滿切入 Galgame
        if (prepProgress.value < 92) {
          prepProgress.value = Math.min(92, prepProgress.value + (prepProgress.value < 60 ? 7 : 3))
        }
      }, 220)
    } else if (phase === 'drama') {
      beatIndex.value = 0
      replyInput.value = ''
      replied.value = false
      sendingReply.value = false
    } else if (phase === 'sleep') {
      sleepStage.value = 'night'
      sleepTimer = window.setTimeout(() => {
        sleepStage.value = 'dawn'
      }, 920)
    }
  },
  { immediate: true },
)

const drama = computed(() => theatre.value?.drama ?? null)
const beats = computed(() => normalizeGalgameFrames(drama.value?.beats ?? []))
const currentBeat = computed(() => beats.value[beatIndex.value] ?? beats.value[beats.value.length - 1] ?? null)
const isLastBeat = computed(() => beatIndex.value >= Math.max(0, beats.value.length - 1))
const isNarrationFrame = computed(() => {
  const b = currentBeat.value
  if (!b) return true
  if (b.kind === 'narration') return true
  if (b.kind === 'dialogue') return false
  return !b.dialogue && !!b.narration
})
const frameText = computed(() => {
  const b = currentBeat.value
  if (!b) return ''
  return isNarrationFrame.value ? (b.narration || '') : (b.dialogue || b.narration || '')
})
const replyPromptTitle = computed(() => {
  if (!needsFreeReply.value) {
    return '自由聊天與行動——你可以繼續打字互動，或隨時點擊下方進入營地地圖：'
  }
  const k = drama.value?.decisionKind
  if (k === 'companion_conflict') return '兩人都在等你這個領隊評理——直接打字調停（勸和、力挺一方或喝止）：'
  if (k === 'friendly_fire') return '輪到你表態了——直接打字安撫對方、約定暗號或指出問題：'
  if (k === 'confession') return '她的目光正望著你——直接打字回應這份心意：'
  if (k === 'hired_to_partner') return '她遞上了成為正式夥伴的邀請——直接打字回覆她：'
  if (k === 'trust_crisis') return '氣氛緊繃到了臨界點——直接打字說出你的立場：'
  return '輪到你表態了——直接打字寫下你的回應，發送給正文演繹：'
})

/** 尚未完成關鍵決策表態前，必須先回覆（此時先藏起進入營地地圖鈕） */
const needsFreeReply = computed(() => {
  if (!drama.value || replied.value) return false
  return isLastBeat.value && drama.value.decisionKind !== 'none'
})
/** 演到最後一句時，無論是「關鍵決策表態」還是「表態完成後／日常夜話繼續自由聊天與行動」，始終保留自由輸入框！ */
const showFreeInputBar = computed(() => !!drama.value && !theatre.value?.tutorial && isLastBeat.value)
const freeInputPlaceholder = computed(() => {
  if (needsFreeReply.value) return drama.value?.inputPlaceholder || '輸入你想對她說的話…'
  const who = currentBeat.value?.speakerName || drama.value?.decisionNpcName || '她'
  return `繼續對${who}說點什麼，或輸入自由行動（例如輕輕抱住她、倒杯熱茶、聊聊明天）…`
})

const speakerId = computed(() => currentBeat.value?.speakerId || drama.value?.decisionNpcId || '')
const speakerMember = computed(() => (s.value && speakerId.value ? s.value.party.find((m) => m.id === speakerId.value) : undefined))
const speakerRoleBadge = computed(() => {
  if (!s.value || !speakerId.value) return ''
  if (isSpouse(s.value, speakerId.value)) return '💍 配偶'
  if (isLover(s.value, speakerId.value)) return '♥ 戀人'
  if (speakerMember.value?.bond === 'hired') return '雇傭中'
  if (speakerMember.value?.bond === 'voluntary') return '正式夥伴'
  return '同行隊友'
})

const bgInfo = computed(() => campBgFor(theatre.value?.place ?? 'inn'))
const prepLine = computed(() => CAMP_PREP_LINES[prepIdx.value] ?? CAMP_PREP_LINES[0])
const primaryLabel = computed(() => {
  const k = theatre.value?.plan?.primary?.kind
  return k ? CAMP_EVENT_LABEL[k] : '營地夜話'
})

// ---- Galgame 高清角色差分立繪與即時微調器 ----
const spriteTunerOpen = ref(false)
const spritePrefs = ref<GalgameSpritePrefs>({ ...DEFAULT_GALGAME_SPRITE_PREFS })

const speakerSpriteSet = computed(() => getGalgameSpriteSet(speakerId.value))

watch(
  speakerId,
  (id) => {
    if (id && getGalgameSpriteSet(id)) {
      spritePrefs.value = loadGalgameSpritePrefs(id)
    } else {
      spritePrefs.value = { ...DEFAULT_GALGAME_SPRITE_PREFS }
      spriteTunerOpen.value = false
    }
  },
  { immediate: true },
)

const activeSpriteVariant = computed(() => {
  if (!speakerSpriteSet.value) return null
  const beat = currentBeat.value
  const combinedText = `${beat?.narration ?? ''} ${beat?.dialogue ?? ''}`
  return resolveGalgameSpriteVariant(speakerId.value, {
    mood: beat?.mood,
    text: combinedText,
    decisionKind: drama.value?.decisionKind,
    beatIndex: beatIndex.value,
    manualVariantId: spritePrefs.value.lockedVariantId,
  })
})

const spriteGroups = computed(() => {
  const set = speakerSpriteSet.value
  if (!set) return []
  return [
    { key: 'pose', title: '立繪姿態', items: set.variants.filter((v) => v.group === 'pose') },
    { key: 'action', title: '動作差分', items: set.variants.filter((v) => v.group === 'action') },
    { key: 'closeup', title: '表情特寫', items: set.variants.filter((v) => v.group === 'closeup') },
  ].filter((g) => g.items.length)
})

const spriteTransformStyle = computed(() => {
  const v = activeSpriteVariant.value
  const p = spritePrefs.value
  const baseScale = v?.defaultScale ?? 1
  const baseY = v?.defaultOffsetY ?? 0
  const totalScale = +(baseScale * p.scale).toFixed(3)
  const tx = Math.round(p.offsetX)
  const ty = Math.round(baseY + p.offsetY)
  const sx = p.flipX ? -totalScale : totalScale
  return {
    transform: `translate(${tx}px, ${ty}px) scale(${sx}, ${totalScale})`,
  }
})

function updateSpritePrefs(patch: Partial<GalgameSpritePrefs>) {
  spritePrefs.value = { ...spritePrefs.value, ...patch }
  if (speakerId.value) saveGalgameSpritePrefs(speakerId.value, spritePrefs.value)
}

function resetSpritePrefsNow() {
  if (!speakerId.value) return
  spritePrefs.value = resetGalgameSpritePrefs(speakerId.value)
}

function nextBeat() {
  if (!isLastBeat.value) {
    beatIndex.value += 1
    if (needsFreeReply.value) {
      void nextTick(() => replyEl.value?.focus())
    }
  }
}

function prevBeat() {
  if (beatIndex.value > 0) beatIndex.value -= 1
}

function onBottomBoxClick() {
  if (!isLastBeat.value) nextBeat()
}

function onWindowKeydown(e: KeyboardEvent) {
  if (theatre.value?.phase !== 'drama') return
  const tag = (e.target as HTMLElement | null)?.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA') return
  if (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowRight') {
    if (!isLastBeat.value) {
      e.preventDefault()
      nextBeat()
    }
  } else if (e.key === 'ArrowLeft') {
    if (beatIndex.value > 0) {
      e.preventDefault()
      prevBeat()
    }
  }
}

onMounted(() => window.addEventListener('keydown', onWindowKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onWindowKeydown))

async function submitFreeReply() {
  const text = replyInput.value.trim()
  if (!text || sendingReply.value) return
  const prevLen = beats.value.length
  sendingReply.value = true
  try {
    if (needsFreeReply.value) {
      await game.submitCampReply(text)
      replied.value = true
    } else {
      await game.continueCampChat(text)
    }
    replyInput.value = ''
    // 停在追加續寫的第一幀，讓玩家逐句點閱完角色最新旁白與對白
    beatIndex.value = Math.min(prevLen, Math.max(0, beats.value.length - 1))
  } catch (e) {
    game.error = `長休夜話回應發生異常：${e instanceof Error ? e.message : String(e)}（可點擊下方「跳過此對話」直接返回營地）`
  } finally {
    sendingReply.value = false
  }
}

async function regenerateCurrent() {
  if (sendingReply.value || theatre.value?.tutorial) return
  const hasLastTurn = !!theatre.value?.lastTurn
  if (!hasLastTurn) {
    game.regenerateCampDrama()
    return
  }
  const targetStart = theatre.value?.lastTurn?.prevBeatCount ?? 0
  sendingReply.value = true
  try {
    await game.regenerateCampLastTurn()
    beatIndex.value = Math.min(targetStart, Math.max(0, beats.value.length - 1))
  } finally {
    sendingReply.value = false
  }
}

function enterCampSpace() {
  if (theatre.value?.tutorial) game.finishRuneTutorialDrama()
  else game.enterCampAfterDrama()
}
</script>

<template>
  <Teleport to="body">
    <Transition name="camp-fade">
      <div v-if="theatre && theatre.phase" class="camp-overlay" :class="`mode-${theatre.phase}`">
        <!-- 1. 長休準備轉圈進度條（居中星月環＋十幾條預備動作輪播） -->
        <div
          v-if="theatre.phase === 'prep'"
          class="camp-prep-screen"
          :style="{ backgroundImage: `linear-gradient(180deg, rgba(10,7,6,0.72), rgba(14,10,8,0.86)), url(${bgInfo.url})` }"
        >
          <div class="prep-card">
            <div class="prep-kicker">{{ bgInfo.placeName }}・{{ primaryLabel }}</div>
            <div class="prep-ring-wrap" aria-hidden="true">
              <svg class="prep-ring" viewBox="0 0 120 120">
                <circle class="ring-track" cx="60" cy="60" r="50" />
                <circle
                  class="ring-fill"
                  cx="60"
                  cy="60"
                  r="50"
                  :stroke-dasharray="314"
                  :stroke-dashoffset="Math.round(314 * (1 - prepProgress / 100))"
                />
              </svg>
              <span class="prep-moon"><GameIcon name="moon" :size="30" /></span>
              <span class="prep-pct">{{ prepProgress }}%</span>
            </div>
            <Transition name="line-swap" mode="out-in">
              <p :key="prepLine" class="prep-action-text">{{ prepLine }}</p>
            </Transition>
            <p class="prep-sub">正在為你鋪開今晚的營地夜話與專屬休整空間…</p>
            <button
              v-if="game.inCampMap"
              type="button"
              class="prep-min-btn"
              @click="game.minimizeCampPrepToCamp()"
            >
              先回營地逛逛（後台繼續生成）
            </button>
          </div>
        </div>

        <!-- 2. Galgame 雙框演繹模式（旁白框與角色對話框嚴格分離＋自由打字回應） -->
        <div
          v-else-if="theatre.phase === 'drama' && drama && currentBeat"
          class="camp-galgame"
          :style="{ backgroundImage: `url(${drama.backgroundUrl})` }"
        >
          <div class="gal-scrim" aria-hidden="true" />

          <!-- 頂部場次標題與關聯事件標籤 -->
          <header class="gal-topbar">
            <div class="gal-title-pill">
              <GameIcon name="moon" :size="15" />
              <span class="gal-place">{{ bgInfo.placeName }}</span>
              <span class="gal-dot">·</span>
              <strong class="gal-title">{{ drama.title }}</strong>
              <span class="gal-source" :title="drama.source === 'dual_ai' ? '雙段 AI（劇本＋正文）編排演繹' : drama.source === 'single_ai' ? 'AI 潤飾演繹' : '本地規則劇本演繹'">
                {{ drama.source === 'dual_ai' ? '劇本×正文 AI' : drama.source === 'single_ai' ? 'AI 潤飾' : '規則劇本' }}
              </span>
            </div>
            <div class="gal-top-right">
              <span v-if="drama.linkedSummaries.length" class="gal-link-tag">
                串聯：{{ drama.linkedSummaries.join('・') }}
              </span>
              <button
                v-if="speakerSpriteSet"
                type="button"
                class="gal-tuner-btn"
                :class="{ on: spriteTunerOpen }"
                title="切換角色差分表情、微調立繪大小與位置"
                @click="spriteTunerOpen = !spriteTunerOpen"
              >
                🎨 立繪調整
              </button>
              <button
                v-if="!theatre.tutorial"
                type="button"
                class="gal-skip-btn"
                :title="needsFreeReply ? '略過本次長休夜話表態，直接返回營地地圖' : '結束本次長休夜話，前往營地地圖'"
                @click="enterCampSpace"
              >
                {{ needsFreeReply ? '跳過此夜話 →' : game.inCampMap ? '返回營地繼續休整 →' : '直接進入營地地圖 →' }}
              </button>
            </div>
          </header>

          <!-- 中景大舞台：完整留給高清角色立繪與營地氛圍，不再放上方遮擋框 -->
          <div class="gal-stage">

            <!-- 角色立繪／差分展示：全屏 Galgame 大立繪 + 重疊交叉漸入漸出（無專屬差分時回退肖像框） -->
            <div v-if="speakerId && activeSpriteVariant" class="gal-sprite-stage" :class="`framing-${activeSpriteVariant.framing}`">
              <Transition name="sprite-fade">
                <div
                  :key="`${speakerId}:${activeSpriteVariant.id}`"
                  class="gal-sprite-slot"
                  :class="`framing-${activeSpriteVariant.framing}`"
                >
                  <div
                    class="gal-sprite-anchor"
                    :class="`framing-${activeSpriteVariant.framing}`"
                    :style="spriteTransformStyle"
                  >
                    <img
                      :src="activeSpriteVariant.url"
                      :alt="`${currentBeat.speakerName || speakerSpriteSet?.name || ''}・${activeSpriteVariant.label}`"
                      class="gal-sprite-img"
                      draggable="false"
                    />
                  </div>
                </div>
              </Transition>
            </div>
            <div v-else-if="speakerId" class="gal-portrait-wrap">
              <div class="portrait-frame">
                <Avatar :id="speakerId" :name="currentBeat.speakerName || drama.decisionNpcName || ''" :size="172" />
              </div>
            </div>

            <!-- 立繪差分與位置微調浮窗（點擊頂部「🎨 立繪調整」展開） -->
            <Transition name="box-pop">
              <aside v-if="speakerSpriteSet && spriteTunerOpen" class="sprite-tuner" aria-label="立繪差分調整">
                <header class="tuner-head">
                  <strong>🎨 {{ speakerSpriteSet.name }}・立繪調整</strong>
                  <div class="tuner-head-acts">
                    <button type="button" class="tuner-mini-btn" @click="resetSpritePrefsNow">恢復預設</button>
                    <button type="button" class="tuner-close-btn" aria-label="關閉調整面板" @click="spriteTunerOpen = false">✕</button>
                  </div>
                </header>

                <div class="tuner-auto-row">
                  <button
                    type="button"
                    class="tuner-chip full"
                    :class="{ on: !spritePrefs.lockedVariantId }"
                    @click="updateSpritePrefs({ lockedVariantId: null })"
                  >
                    ✨ 跟隨劇情自動切換差分{{ !spritePrefs.lockedVariantId && activeSpriteVariant ? `（目前：${activeSpriteVariant.label}）` : '' }}
                  </button>
                </div>

                <div class="tuner-groups">
                  <div v-for="grp in spriteGroups" :key="grp.key" class="tuner-group">
                    <div class="tuner-group-title">{{ grp.title }}</div>
                    <div class="tuner-chips">
                      <button
                        v-for="v in grp.items"
                        :key="v.id"
                        type="button"
                        class="tuner-chip"
                        :class="{
                          on: spritePrefs.lockedVariantId === v.id,
                          auto: !spritePrefs.lockedVariantId && activeSpriteVariant?.id === v.id,
                        }"
                        @click="updateSpritePrefs({ lockedVariantId: v.id })"
                      >
                        {{ v.label }}
                      </button>
                    </div>
                  </div>
                </div>

                <div class="tuner-sliders">
                  <label class="tuner-slider-row">
                    <span>縮放 <b>{{ Math.round(spritePrefs.scale * 100) }}%</b></span>
                    <input
                      type="range"
                      min="0.55"
                      max="1.65"
                      step="0.05"
                      :value="spritePrefs.scale"
                      @input="updateSpritePrefs({ scale: Number(($event.target as HTMLInputElement).value) })"
                    />
                  </label>
                  <label class="tuner-slider-row">
                    <span>左右偏移 <b>{{ spritePrefs.offsetX }}px</b></span>
                    <input
                      type="range"
                      min="-240"
                      max="240"
                      step="4"
                      :value="spritePrefs.offsetX"
                      @input="updateSpritePrefs({ offsetX: Number(($event.target as HTMLInputElement).value) })"
                    />
                  </label>
                  <label class="tuner-slider-row">
                    <span>上下偏移 <b>{{ spritePrefs.offsetY }}px</b></span>
                    <input
                      type="range"
                      min="-160"
                      max="160"
                      step="4"
                      :value="spritePrefs.offsetY"
                      @input="updateSpritePrefs({ offsetY: Number(($event.target as HTMLInputElement).value) })"
                    />
                  </label>
                  <label class="tuner-check-row">
                    <input
                      type="checkbox"
                      :checked="spritePrefs.flipX"
                      @change="updateSpritePrefs({ flipX: ($event.target as HTMLInputElement).checked })"
                    />
                    <span>左右鏡像翻轉立繪</span>
                  </label>
                </div>
              </aside>
            </Transition>

            <!-- 關係升級／結算結果大橫幅（玩家回應完立刻閃亮浮現） -->
            <Transition name="box-pop">
              <div v-if="theatre.outcomeBanner" class="outcome-banner">
                <strong>{{ theatre.outcomeBanner }}</strong>
                <span v-if="theatre.outcomeDetail">{{ theatre.outcomeDetail }}</span>
              </div>
            </Transition>
          </div>

          <!-- 底部統一 Galgame 演播框：點擊逐句交替顯示「角色對話」與「旁白」，底下承接自由打字回應 -->
          <footer class="gal-bottom">
            <Transition name="box-pop" mode="out-in">
              <section
                v-if="frameText"
                :key="`frame-${beatIndex}-${isNarrationFrame ? 'n' : 'd'}`"
                class="dialogue-box"
                :class="{ 'is-narration': isNarrationFrame, 'can-click': !isLastBeat }"
                :aria-label="isNarrationFrame ? '旁白' : '角色對話'"
                @click="onBottomBoxClick"
              >
                <div class="speaker-bar">
                  <template v-if="isNarrationFrame">
                    <span class="narration-badge">✦ 旁白</span>
                  </template>
                  <template v-else>
                    <span class="speaker-name">{{ currentBeat.speakerName || drama.decisionNpcName || '隊友' }}</span>
                    <span v-if="speakerRoleBadge" class="speaker-role">{{ speakerRoleBadge }}</span>
                  </template>
                  <span class="beat-counter">{{ beatIndex + 1 }} / {{ beats.length }}</span>
                </div>
                <p class="dialogue-text" :class="{ 'narration-style': isNarrationFrame }">{{ frameText }}</p>
                <span v-if="!isLastBeat" class="click-next-hint" aria-hidden="true">點擊繼續 ▼</span>
              </section>
            </Transition>

            <!-- 自由聊天與行動輸入列（表態前用於決策回覆，表態完成後與日常夜話末尾依然常駐，讓玩家可隨時繼續互動！） -->
            <form v-if="showFreeInputBar" class="free-reply-bar" :class="{ 'post-chat': !needsFreeReply }" @submit.prevent="submitFreeReply">
              <div class="reply-hint">
                <GameIcon name="feather" :size="13" />
                <span>{{ replyPromptTitle }}</span>
              </div>
              <div class="reply-input-row">
                <input
                  ref="replyEl"
                  v-model="replyInput"
                  type="text"
                  class="reply-input"
                  :disabled="sendingReply"
                  :placeholder="freeInputPlaceholder"
                  maxlength="240"
                />
                <button type="submit" class="reply-send-btn" :disabled="sendingReply || !replyInput.trim()">
                  {{ sendingReply ? '正文演繹中…' : needsFreeReply ? '發送回應' : '繼續互動' }}
                </button>
              </div>
            </form>

            <!-- 翻句、重新生成與進入長休專屬特殊地圖操作列（任意時刻皆可點擊「重新生成」，重新注入最新破甲與提示詞） -->
            <div class="gal-controls">
              <div class="ctrl-left-group">
                <button v-if="!needsFreeReply && beatIndex > 0" type="button" class="ctrl-btn ghost" @click="prevBeat">
                  ← 上一句
                </button>
                <button
                  v-if="!theatre.tutorial"
                  type="button"
                  class="ctrl-btn regen"
                  :disabled="sendingReply"
                  :title="theatre.lastTurn ? '對剛才的 AI 回覆不滿意或未成功破甲？帶入完整破甲提示詞原地重新生成本輪回覆' : '對目前夜話內容不滿意或未成功破甲？帶入完整破甲提示詞重新生成今夜夜話'"
                  @click="regenerateCurrent"
                >
                  <span>{{ sendingReply ? '🔄 重新生成中…' : theatre.lastTurn ? '🔄 重新生成本輪' : '🔄 重新生成' }}</span>
                </button>
                <button
                  v-if="!theatre.tutorial && theatre.lastTurn"
                  type="button"
                  class="ctrl-btn ghost"
                  :disabled="sendingReply"
                  title="從頭重新生成全新的今夜夜話劇本"
                  @click="game.regenerateCampDrama()"
                >
                  <span>重搖整場夜話</span>
                </button>
              </div>
              <div class="ctrl-right-group">
                <template v-if="needsFreeReply && !theatre.tutorial">
                  <button
                    type="button"
                    class="ctrl-btn ghost"
                    title="不想表態或遇到 API 異常時，可隨時跳過這段對話直接返回營地（不會消耗 token）"
                    @click="enterCampSpace"
                  >
                    <span>⏭️ 跳過並回營地 →</span>
                  </button>
                </template>
                <template v-else-if="!needsFreeReply">
                  <button v-if="!isLastBeat" type="button" class="ctrl-btn primary" @click="nextBeat">
                    下一句 →
                  </button>
                  <button v-else type="button" class="ctrl-btn camp-enter" @click="enterCampSpace">
                    <GameIcon name="users" :size="15" />
                    <span>{{ theatre.tutorial === 'rune_dice' ? '🎲 和魯恩玩一局 →' : theatre.tutorial === 'rune_result' ? '返回營地休息 →' : game.inCampMap ? `返回${bgInfo.placeName}繼續休整 →` : `進入${bgInfo.placeName}地圖（與隊友自由聊天）→` }}</span>
                  </button>
                </template>
              </div>
            </div>
          </footer>
        </div>

        <!-- 3. 安然入睡 → 迎接新一天的黑金漸變過場 -->
        <div v-else-if="theatre.phase === 'sleep'" class="camp-sleep-screen" :class="`stage-${sleepStage}`">
          <div class="sleep-content">
            <span class="sleep-icon">
              <GameIcon :name="sleepStage === 'night' ? 'moon' : 'sun'" :size="44" />
            </span>
            <h2 class="sleep-title">
              {{ sleepStage === 'night' ? '卸下一日疲憊，安然入眠…' : `第 ${theatre.sleepDay ?? (s?.time.day ?? 1)} 天・晨光初綻` }}
            </h2>
            <p class="sleep-sub">
              {{ sleepStage === 'night' ? '生命值、體力與法術環正在靜謐的夜色中悄然恢復' : '全隊已神采奕奕醒來，嶄新的冒險正等待展開' }}
            </p>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.camp-overlay {
  position: fixed;
  inset: 0;
  z-index: 420;
  display: flex;
  align-items: stretch;
  justify-content: stretch;
  background: #0c0907;
  color: #f4e6ca;
}

/* ---- 1. 準備轉圈進度條 ---- */
.camp-prep-screen {
  flex: 1;
  display: grid;
  place-items: center;
  background-size: cover;
  background-position: center;
}
.prep-card {
  width: min(440px, 90vw);
  padding: 28px 30px;
  border-radius: 16px;
  background: radial-gradient(circle at 50% 25%, rgba(36, 26, 18, 0.94), rgba(14, 10, 8, 0.96));
  border: 1.5px solid rgba(226, 182, 98, 0.56);
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.8), inset 0 0 24px rgba(235, 184, 86, 0.14);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
  text-align: center;
}
.prep-kicker {
  font-size: 0.78rem;
  letter-spacing: 0.14em;
  color: #e4bc6c;
  font-weight: 700;
}
.prep-ring-wrap {
  position: relative;
  width: 112px;
  height: 112px;
  display: grid;
  place-items: center;
}
.prep-ring {
  width: 112px;
  height: 112px;
  transform: rotate(-90deg);
}
.ring-track {
  fill: none;
  stroke: rgba(212, 168, 86, 0.18);
  stroke-width: 7;
}
.ring-fill {
  fill: none;
  stroke: #f0c363;
  stroke-width: 7;
  stroke-linecap: round;
  transition: stroke-dashoffset 0.25s ease;
  filter: drop-shadow(0 0 8px rgba(240, 195, 99, 0.6));
}
.prep-moon {
  position: absolute;
  top: 26px;
  color: #ffe39b;
  animation: moon-float 2.2s ease-in-out infinite;
}
.prep-pct {
  position: absolute;
  bottom: 22px;
  font-size: 0.78rem;
  font-weight: 800;
  color: #e7cfa0;
  font-variant-numeric: tabular-nums;
}
.prep-action-text {
  margin: 0;
  min-height: 26px;
  font-size: 1.05rem;
  font-weight: 700;
  color: #fff2d6;
  letter-spacing: 0.04em;
}
.prep-sub {
  margin: 0;
  font-size: 0.78rem;
  color: #b8a586;
}
.prep-min-btn {
  margin-top: 4px;
  padding: 6px 14px;
  border-radius: 999px;
  border: 1px solid rgba(212, 168, 86, 0.45);
  background: rgba(24, 18, 12, 0.72);
  color: #e6cfa0;
  font-size: 0.78rem;
  font-weight: 700;
  cursor: pointer;
}
.prep-min-btn:hover {
  border-color: rgba(240, 198, 102, 0.85);
  color: #fff3d2;
}
@keyframes moon-float {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-4px); }
}

/* ---- 2. Galgame 雙框演繹 ---- */
.camp-galgame {
  position: relative;
  flex: 1;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  background-size: cover;
  background-position: center;
  padding: 18px clamp(18px, 4vw, 48px) 22px;
  overflow: hidden;
}
.gal-scrim {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background:
    linear-gradient(180deg, rgba(10, 7, 5, 0.74) 0%, rgba(12, 8, 6, 0.25) 36%, rgba(10, 7, 5, 0.86) 100%);
}
.gal-topbar {
  position: relative;
  z-index: 6;
}
.gal-stage {
  position: relative;
  z-index: 2;
}
.gal-bottom {
  position: relative;
  z-index: 6;
}
.gal-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.gal-title-pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 6px 14px;
  border-radius: 999px;
  background: rgba(18, 13, 9, 0.82);
  border: 1px solid rgba(224, 180, 96, 0.48);
  color: #f6e1b2;
  font-size: 0.84rem;
}
.gal-place {
  color: #e2b866;
  font-weight: 700;
}
.gal-dot { opacity: 0.5; }
.gal-title { color: #fff4d8; }
.gal-source {
  font-size: 0.68rem;
  padding: 1px 7px;
  border-radius: 999px;
  background: rgba(226, 182, 98, 0.16);
  border: 1px solid rgba(226, 182, 98, 0.35);
  color: #e9c983;
}
.gal-top-right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.gal-link-tag {
  font-size: 0.74rem;
  padding: 4px 10px;
  border-radius: 6px;
  background: rgba(24, 17, 12, 0.78);
  border: 1px solid rgba(196, 152, 78, 0.36);
  color: #d9c298;
}
.gal-skip-btn {
  padding: 6px 12px;
  border-radius: 7px;
  border: 1px solid rgba(214, 172, 94, 0.45);
  background: rgba(20, 14, 10, 0.82);
  color: #ebd3a3;
  font-size: 0.78rem;
  cursor: pointer;
}
.gal-skip-btn:hover {
  border-color: #f2c86b;
  color: #fff6de;
}

.gal-tuner-btn {
  padding: 6px 12px;
  min-height: 0;
  border-radius: 999px;
  border: 1px solid rgba(226, 184, 104, 0.56);
  background: rgba(24, 18, 13, 0.78);
  color: #f3dfb3;
  font-size: 0.76rem;
  font-weight: 700;
  cursor: pointer;
}
.gal-tuner-btn:hover,
.gal-tuner-btn.on {
  border-color: #f4cc72;
  background: rgba(96, 66, 28, 0.88);
  color: #fff6dc;
}

.gal-stage {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  gap: 10px;
  width: min(980px, 100%);
  margin: 0 auto;
  padding: 8px 0 0;
}

.gal-sprite-stage {
  position: fixed;
  inset: 0;
  z-index: 2;
  pointer-events: none;
  overflow: hidden;
}
.gal-sprite-slot {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  will-change: opacity, transform, filter;
}
.gal-sprite-slot.framing-closeup {
  align-items: center;
  padding-bottom: 14dvh;
}
.gal-sprite-anchor {
  display: flex;
  align-items: flex-end;
  justify-content: center;
  transform-origin: center bottom;
  transition: transform 0.16s ease-out;
}
.gal-sprite-anchor.framing-closeup {
  transform-origin: center center;
  padding: 6px;
  border-radius: 18px;
  background: radial-gradient(circle at 50% 45%, rgba(28, 22, 18, 0.24), rgba(10, 8, 12, 0.04));
  box-shadow: 0 20px 54px rgba(0, 0, 0, 0.52);
}
.gal-sprite-img {
  display: block;
  width: auto;
  max-width: 96vw;
  object-fit: contain;
  user-select: none;
  filter: drop-shadow(0 16px 34px rgba(0, 0, 0, 0.68)) drop-shadow(0 0 22px rgba(255, 224, 174, 0.14));
}
.gal-sprite-anchor.framing-full .gal-sprite-img {
  height: min(96dvh, 960px);
}
.gal-sprite-anchor.framing-half .gal-sprite-img {
  height: min(92dvh, 880px);
}
.gal-sprite-anchor.framing-bust .gal-sprite-img {
  height: min(84dvh, 780px);
}
.gal-sprite-anchor.framing-closeup .gal-sprite-img {
  height: min(56dvh, 480px);
}

.sprite-fade-enter-active {
  transition: opacity 0.56s cubic-bezier(0.22, 1, 0.36, 1), transform 0.56s cubic-bezier(0.22, 1, 0.36, 1), filter 0.52s ease;
}
.sprite-fade-leave-active {
  transition: opacity 0.44s cubic-bezier(0.4, 0, 0.2, 1), transform 0.44s cubic-bezier(0.4, 0, 0.2, 1), filter 0.44s ease;
}
.sprite-fade-enter-from {
  opacity: 0;
  transform: translateY(14px) scale(0.985);
  filter: brightness(1.06) blur(1.2px);
}
.sprite-fade-leave-to {
  opacity: 0;
  transform: translateY(-6px) scale(0.992);
  filter: brightness(0.95) blur(1px);
}

.sprite-tuner {
  position: absolute;
  top: 6px;
  right: 0;
  z-index: 10;
  width: min(312px, 88vw);
  max-height: calc(100% - 12px);
  overflow-y: auto;
  padding: 10px 12px;
  border-radius: 12px;
  background: linear-gradient(180deg, rgba(24, 18, 14, 0.94), rgba(14, 10, 8, 0.96));
  border: 1.5px solid rgba(226, 182, 98, 0.68);
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.8);
  backdrop-filter: blur(8px);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.tuner-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: 0.78rem;
  color: #ffe29d;
}
.tuner-head-acts {
  display: flex;
  align-items: center;
  gap: 5px;
}
.tuner-mini-btn {
  padding: 2px 7px;
  min-height: 0;
  border-radius: 5px;
  border: 1px solid rgba(212, 168, 86, 0.5);
  background: rgba(42, 30, 18, 0.8);
  color: #ebd39f;
  font-size: 0.66rem;
  cursor: pointer;
}
.tuner-mini-btn:hover {
  border-color: #f4cc72;
  color: #fff;
}
.tuner-close-btn {
  width: 22px;
  height: 22px;
  padding: 0;
  min-height: 0;
  border-radius: 5px;
  border: 1px solid rgba(196, 152, 78, 0.45);
  background: rgba(34, 24, 16, 0.8);
  color: #e6cca0;
  font-size: 0.72rem;
  cursor: pointer;
}
.tuner-auto-row {
  display: flex;
}
.tuner-groups {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.tuner-group-title {
  font-size: 0.66rem;
  color: #b49d76;
  margin-bottom: 3px;
  font-weight: 700;
}
.tuner-chips {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 4px;
}
.tuner-chip {
  padding: 3px 5px;
  min-height: 0;
  border-radius: 5px;
  border: 1px solid rgba(164, 126, 62, 0.42);
  background: rgba(28, 20, 14, 0.82);
  color: #dcc69b;
  font-size: 0.66rem;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tuner-chip.full {
  width: 100%;
  padding: 4px 8px;
}
.tuner-chip:hover {
  border-color: #eab95c;
  color: #fff4d8;
}
.tuner-chip.auto {
  border-color: rgba(114, 214, 140, 0.72);
  color: #bff5ce;
  background: rgba(48, 120, 68, 0.25);
}
.tuner-chip.on {
  background: linear-gradient(180deg, #e7c67e, #be9042);
  border-color: #f6dc9b;
  color: #261608;
}
.tuner-sliders {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 6px;
  border-top: 1px solid rgba(182, 138, 68, 0.26);
}
.tuner-slider-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 0.68rem;
  color: #cbb58d;
}
.tuner-slider-row span {
  display: flex;
  justify-content: space-between;
}
.tuner-slider-row b {
  color: #ffe29d;
}
.tuner-slider-row input[type='range'] {
  width: 100%;
  accent-color: #e6bd64;
  cursor: pointer;
}
.tuner-check-row {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 0.7rem;
  color: #dfd0b2;
  cursor: pointer;
}

/* 嚴格獨立的「旁白框」 */
.narration-box {
  position: relative;
  z-index: 4;
  width: 100%;
  padding: 14px 20px;
  border-radius: 10px;
  background: linear-gradient(180deg, rgba(24, 18, 13, 0.86), rgba(16, 12, 9, 0.9));
  border: 1px solid rgba(214, 174, 102, 0.48);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.55);
  backdrop-filter: blur(5px);
  display: flex;
  align-items: flex-start;
  gap: 12px;
}
.box-label {
  flex: none;
  margin-top: 2px;
  font-size: 0.7rem;
  font-weight: 800;
  letter-spacing: 0.14em;
  padding: 2px 8px;
  border-radius: 4px;
  background: rgba(214, 172, 92, 0.18);
  border: 1px solid rgba(214, 172, 92, 0.42);
  color: #e9c77f;
}
.narration-text {
  margin: 0;
  font-family: "Noto Serif TC", "Georgia", serif;
  font-size: 0.98rem;
  line-height: 1.72;
  color: #e9dcc2;
  letter-spacing: 0.02em;
}

.gal-portrait-wrap {
  display: flex;
  justify-content: center;
  align-items: center;
}
.portrait-frame {
  padding: 6px;
  border-radius: 14px;
  background: linear-gradient(160deg, rgba(242, 198, 108, 0.45), rgba(30, 20, 14, 0.85));
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.72), 0 0 28px rgba(240, 186, 86, 0.24);
}
.portrait-frame :deep(img) {
  border-radius: 10px;
  display: block;
}

.outcome-banner {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  padding: 10px 22px;
  border-radius: 10px;
  background: linear-gradient(90deg, rgba(84, 34, 24, 0.92), rgba(118, 62, 26, 0.94), rgba(84, 34, 24, 0.92));
  border: 1.5px solid #f7cf72;
  box-shadow: 0 0 26px rgba(247, 207, 114, 0.42);
  text-align: center;
}
.outcome-banner strong {
  font-size: 1.04rem;
  color: #fff2c2;
  letter-spacing: 0.06em;
}
.outcome-banner span {
  font-size: 0.8rem;
  color: #f0d7a2;
}

/* 底部獨立「角色對話框」＋自由打字輸入區（半透明視覺小說玻璃漸變質感，透出全屏立繪） */
.gal-bottom {
  position: relative;
  z-index: 6;
  width: min(960px, 100%);
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.dialogue-box {
  position: relative;
  min-height: 118px;
  padding: 16px 26px 22px;
  border-radius: 12px;
  background: linear-gradient(180deg, rgba(12, 11, 16, 0.38) 0%, rgba(9, 9, 14, 0.64) 100%);
  border: 1px solid rgba(236, 206, 146, 0.28);
  box-shadow: 0 12px 34px rgba(0, 0, 0, 0.42), inset 0 1px 0 rgba(255, 242, 210, 0.14);
  backdrop-filter: blur(4px);
  transition: border-color 0.22s ease, background 0.22s ease;
}
.dialogue-box.can-click {
  cursor: pointer;
}
.dialogue-box.can-click:hover {
  border-color: rgba(248, 214, 140, 0.54);
  background: linear-gradient(180deg, rgba(14, 13, 18, 0.46) 0%, rgba(10, 10, 15, 0.72) 100%);
}
.dialogue-box.is-narration {
  background: linear-gradient(180deg, rgba(10, 10, 14, 0.36) 0%, rgba(8, 8, 12, 0.6) 100%);
  border-color: rgba(208, 182, 132, 0.26);
}
.narration-badge {
  font-size: 0.74rem;
  font-weight: 800;
  letter-spacing: 0.14em;
  padding: 2px 9px;
  border-radius: 999px;
  background: rgba(214, 174, 98, 0.18);
  border: 1px solid rgba(214, 174, 98, 0.44);
  color: #e7c886;
}
.dialogue-text.narration-style {
  font-family: "Noto Serif TC", "Georgia", serif;
  color: #e9ddc4;
  letter-spacing: 0.025em;
}
.click-next-hint {
  position: absolute;
  right: 16px;
  bottom: 7px;
  font-size: 0.7rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: rgba(244, 204, 114, 0.85);
  animation: gal-caret-bob 1.2s ease-in-out infinite;
  pointer-events: none;
}
@keyframes gal-caret-bob {
  0%, 100% { transform: translateY(0); opacity: 0.65; }
  50% { transform: translateY(2px); opacity: 1; }
}
.speaker-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 9px;
  padding-bottom: 7px;
  border-bottom: 1px solid rgba(255, 240, 210, 0.22);
}
.speaker-name {
  font-size: 1.06rem;
  font-weight: 800;
  color: #fff2cc;
  letter-spacing: 0.08em;
  text-shadow: 0 1px 6px rgba(0, 0, 0, 0.9);
}
.speaker-role {
  font-size: 0.72rem;
  font-weight: 700;
  padding: 1px 8px;
  border-radius: 999px;
  background: rgba(186, 62, 78, 0.28);
  border: 1px solid rgba(255, 162, 184, 0.48);
  color: #ffd9e2;
}
.beat-counter {
  margin-left: auto;
  font-size: 0.74rem;
  color: rgba(236, 220, 190, 0.78);
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.85);
}
.dialogue-text {
  margin: 0;
  font-size: 1.06rem;
  line-height: 1.72;
  color: #fff9ee;
  text-shadow: 0 1px 5px rgba(0, 0, 0, 0.92), 0 0 14px rgba(0, 0, 0, 0.65);
}

.free-reply-bar {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 11px 14px;
  border-radius: 10px;
  background: rgba(16, 12, 9, 0.92);
  border: 1px solid rgba(232, 186, 98, 0.55);
}
.reply-hint {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 0.78rem;
  color: #e5c482;
  font-weight: 700;
}
.reply-input-row {
  display: flex;
  gap: 8px;
}
.reply-input {
  flex: 1;
  padding: 10px 13px;
  border-radius: 8px;
  border: 1px solid rgba(212, 170, 92, 0.5);
  background: rgba(28, 20, 14, 0.95);
  color: #fff4dd;
  font-size: 0.92rem;
  outline: none;
}
.reply-input:focus {
  border-color: #f6ce74;
  box-shadow: 0 0 0 2px rgba(246, 206, 116, 0.22);
}
.reply-send-btn {
  padding: 0 20px;
  border-radius: 8px;
  border: 1.5px solid #f7d688;
  background: linear-gradient(180deg, #d7a343, #9e6b1d);
  color: #1c1106;
  font-size: 0.9rem;
  font-weight: 800;
  cursor: pointer;
  white-space: nowrap;
}
.reply-send-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.gal-controls {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 10px;
}
.ctrl-left-group {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.ctrl-right-group {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
  margin-left: auto;
}
.ctrl-btn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 9px 18px;
  border-radius: 8px;
  font-size: 0.88rem;
  font-weight: 800;
  cursor: pointer;
}
.ctrl-btn.ghost {
  background: rgba(20, 14, 10, 0.8);
  border: 1px solid rgba(196, 158, 92, 0.42);
  color: #e2cfa9;
}
.ctrl-btn.regen {
  background: linear-gradient(180deg, rgba(44, 34, 22, 0.92), rgba(26, 19, 12, 0.95));
  border: 1px solid rgba(232, 186, 98, 0.65);
  color: #f9df9d;
}
.ctrl-btn.regen:hover {
  border-color: #ffe28f;
  background: linear-gradient(180deg, rgba(64, 48, 28, 0.96), rgba(38, 28, 16, 0.98));
  color: #fff5d6;
}
.ctrl-btn.primary,
.ctrl-btn.camp-enter {
  border: 1.5px solid #f6d586;
  background: linear-gradient(180deg, #d9a646, #9d6a1d);
  color: #1b1006;
  box-shadow: 0 6px 20px rgba(215, 164, 68, 0.32);
}
.ctrl-btn.primary:hover,
.ctrl-btn.camp-enter:hover {
  filter: brightness(1.08);
}

/* ---- 3. 入睡→黎明黑金漸變過場 ---- */
.camp-sleep-screen {
  flex: 1;
  display: grid;
  place-items: center;
  transition: background 1.1s ease;
  background: radial-gradient(circle at 50% 45%, #161226 0%, #07060c 72%, #020205 100%);
}
.camp-sleep-screen.stage-dawn {
  background: radial-gradient(circle at 50% 42%, #5a3c22 0%, #241914 55%, #0d0a09 100%);
}
.sleep-content {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  text-align: center;
  padding: 24px;
}
.sleep-icon {
  color: #ffd980;
  filter: drop-shadow(0 0 18px rgba(255, 214, 118, 0.6));
  transition: transform 0.9s ease;
}
.camp-sleep-screen.stage-dawn .sleep-icon {
  color: #ffea9c;
  transform: scale(1.18);
}
.sleep-title {
  margin: 0;
  font-size: clamp(1.35rem, 2.6vw, 1.85rem);
  font-weight: 800;
  color: #fff2cf;
  letter-spacing: 0.12em;
}
.sleep-sub {
  margin: 0;
  font-size: 0.9rem;
  color: #d6c29d;
  letter-spacing: 0.04em;
}

.camp-fade-enter-active,
.camp-fade-leave-active {
  transition: opacity 0.36s ease;
}
.camp-fade-enter-from,
.camp-fade-leave-to {
  opacity: 0;
}
.line-swap-enter-active,
.line-swap-leave-active,
.box-pop-enter-active,
.box-pop-leave-active {
  transition: opacity 0.22s ease, transform 0.22s ease;
}
.line-swap-enter-from,
.box-pop-enter-from {
  opacity: 0;
  transform: translateY(6px);
}
.line-swap-leave-to,
.box-pop-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}

/* ---- 手機端與觸控橫屏適配 ---- */
@media (max-width: 768px), (max-height: 500px) and (pointer: coarse) {
  .camp-galgame {
    padding:
      max(10px, env(safe-area-inset-top, 0px))
      max(10px, env(safe-area-inset-right, 0px))
      max(12px, env(safe-area-inset-bottom, 0px))
      max(10px, env(safe-area-inset-left, 0px));
  }
  .gal-topbar {
    gap: 6px;
  }
  .gal-title-pill {
    padding: 4px 10px;
    font-size: 0.76rem;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .gal-top-right {
    gap: 6px;
  }
  .gal-link-tag {
    display: none;
  }
  .gal-skip-btn,
  .gal-tuner-btn {
    padding: 5px 10px;
    font-size: 0.74rem;
    min-height: 32px;
  }
  /* 手機直式：立繪改成等比完整顯示，底部讓出對話框高度，避免被對話框遮住或底部出屏 */
  .gal-sprite-slot,
  .gal-sprite-slot.framing-closeup {
    align-items: flex-end;
    padding-bottom: 26dvh;
  }
  .gal-sprite-anchor {
    max-height: 100%;
  }
  .gal-sprite-anchor.framing-full .gal-sprite-img,
  .gal-sprite-anchor.framing-half .gal-sprite-img,
  .gal-sprite-anchor.framing-bust .gal-sprite-img,
  .gal-sprite-anchor.framing-closeup .gal-sprite-img {
    height: auto;
    width: 134vw;
    max-width: none;
    max-height: 58dvh;
  }
  .gal-bottom {
    gap: 7px;
  }
  .dialogue-box {
    min-height: 92px;
    max-height: 30dvh;
    overflow-y: auto;
    padding: 11px 14px 22px;
  }
  .speaker-name {
    font-size: 0.92rem;
  }
  .dialogue-text {
    font-size: 0.94rem;
    line-height: 1.62;
  }
  .free-reply-bar {
    padding: 8px 10px;
    gap: 6px;
  }
  .reply-input {
    padding: 8px 10px;
    font-size: 16px;
  }
  .reply-send-btn {
    padding: 0 14px;
    min-height: 40px;
    font-size: 0.85rem;
  }
  .gal-controls {
    flex-wrap: wrap;
    gap: 6px;
  }
  .ctrl-btn {
    flex: 1 1 auto;
    justify-content: center;
    padding: 9px 12px;
    min-height: 42px;
    font-size: 0.84rem;
  }
}

@media (max-height: 500px) and (pointer: coarse) {
  .gal-sprite-anchor.framing-full .gal-sprite-img,
  .gal-sprite-anchor.framing-half .gal-sprite-img {
    height: min(42dvh, 185px);
  }
  .dialogue-box {
    min-height: 68px;
    max-height: 34dvh;
    padding: 8px 12px 18px;
  }
  .ctrl-btn {
    min-height: 36px;
    padding: 6px 10px;
  }
}
</style>

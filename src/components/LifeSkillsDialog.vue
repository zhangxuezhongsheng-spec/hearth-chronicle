<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useGame } from '@/stores/game'
import { useSettings } from '@/stores/settings'
import { companionRules, itemDef } from '@/engine/data'
import { gearRules } from '@/engine/gear'
import {
  availableFocusStars,
  craftToLifeSkill,
  focusLearnMult,
  hasLifePerk,
  LIFE_GROUP_NAME,
  LIFE_MILESTONES,
  LIFE_SKILL_DEFS,
  LIFE_SKILL_IDS,
  lifeCheckBonus,
  lifeMaterialTier,
  lifeSkillProgress,
  pendingMilestonesFor,
  RESPEC_COST_CC,
  totalLifeRank,
  totalPendingLifePerks,
  xpForNextLifeLevel,
  type LifeMilestone,
  type LifePerkDef,
  type LifeSkillGroup,
  type LifeSkillId,
} from '@/engine/lifeSkills'
import { craftForKind } from '@/engine/crafting'
import {
  adjustedCookingDc,
  listCookableIngredients,
  type CookingEvalResult,
  type CookingFinalResult,
  type CookingIngredientPick,
} from '@/engine/freeCooking'
import { availableBaits, fishingSpotOf, type FishingResult } from '@/engine/fishing'
import { checkCookingVenue } from '@/engine/cookingDice'
import { describeCampSkillBenefit, primaryCampSkillOf } from '@/engine/campRoster'

const game = useGame()
const settings = useSettings()

const open = computed(() => game.lifeSkillsDialogOpen)
const activeTab = computed({
  get: () => game.lifeSkillsDialogTab,
  set: (v) => { game.lifeSkillsDialogTab = v },
})

const pc = computed(() => {
  void game.stepTick
  return game.pc
})

const state = computed(() => {
  void game.stepTick
  return game.state
})

// ---- Tab 1: 騎砍2 風格生活熟練度軌道 ----
const selectedSkillId = ref<LifeSkillId>('forging')
const selectedPerkId = ref<string | null>(null)

const groupedSkills: { group: LifeSkillGroup; label: string; icon: string; ids: LifeSkillId[] }[] = [
  { group: 'craft', label: LIFE_GROUP_NAME.craft.name, icon: LIFE_GROUP_NAME.craft.icon, ids: ['forging', 'tailoring_jewel', 'cooking', 'alchemy_brewing'] },
  { group: 'trade_home', label: LIFE_GROUP_NAME.trade_home.name, icon: LIFE_GROUP_NAME.trade_home.icon, ids: ['trading', 'stewardship'] },
  { group: 'wild_social', label: LIFE_GROUP_NAME.wild_social.name, icon: LIFE_GROUP_NAME.wild_social.icon, ids: ['camp_minstrel', 'gathering_gardening', 'fishing_hunting', 'survival', 'social_street', 'etiquette_allure'] },
]

const campSpecialistsForSelected = computed(() => {
  void game.stepTick
  const list = state.value?.campReserve ?? []
  return list
    .map((m) => ({ m, info: primaryCampSkillOf(m) }))
    .filter((entry) => entry.info.skillId === selectedSkillId.value)
    .map((entry) => ({
      id: entry.m.id,
      name: entry.m.name,
      campOnly: !!entry.m.campOnly,
      level: entry.info.level,
      benefit: describeCampSkillBenefit(entry.info.skillId, entry.info.level).desc,
    }))
})

const currentDef = computed(() => LIFE_SKILL_DEFS[selectedSkillId.value])
const currentProg = computed(() => {
  void game.stepTick
  return pc.value ? lifeSkillProgress(pc.value, selectedSkillId.value) : { level: 0, xp: 0, focus: 0, perks: {} }
})
const currentXpNeed = computed(() => xpForNextLifeLevel(currentProg.value.level))
const currentXpPct = computed(() => currentXpNeed.value > 0 ? Math.min(100, Math.round((currentProg.value.xp / currentXpNeed.value) * 100)) : 100)
const trackPct = computed(() => Math.min(100, Math.round((currentProg.value.level / 300) * 1000) / 10))
const freeStars = computed(() => pc.value ? availableFocusStars(pc.value) : 0)
const totalRank = computed(() => pc.value ? totalLifeRank(pc.value) : 1)
const pendingTotal = computed(() => totalPendingLifePerks(pc.value))

const selectedPerk = computed<LifePerkDef>(() => {
  const list = currentDef.value.perks
  if (selectedPerkId.value) {
    const found = list.find((p) => p.id === selectedPerkId.value)
    if (found) return found
  }
  const pendingMs = pc.value ? pendingMilestonesFor(pc.value, selectedSkillId.value)[0] : undefined
  if (pendingMs) {
    const firstPending = list.find((p) => p.milestone === pendingMs)
    if (firstPending) return firstPending
  }
  return list[0]!
})

watch(selectedSkillId, () => {
  selectedPerkId.value = null
})

function perksAt(ms: LifeMilestone): LifePerkDef[] {
  return currentDef.value.perks.filter((p) => p.milestone === ms)
}

function perkState(p: LifePerkDef): 'chosen' | 'dimmed' | 'selectable' | 'locked' {
  const chosen = currentProg.value.perks[p.milestone]
  if (chosen === p.id) return 'chosen'
  if (chosen) return 'dimmed'
  if (currentProg.value.level >= p.milestone) return 'selectable'
  return 'locked'
}

function selectSkill(id: LifeSkillId) {
  selectedSkillId.value = id
}

function doAddFocus() {
  game.addLifeFocus(selectedSkillId.value)
}

function doChoosePerk(p: LifePerkDef) {
  const res = game.chooseLifePerk(selectedSkillId.value, p.id)
  if (res.ok) selectedPerkId.value = p.id
}

function doRespec() {
  if (!Object.keys(currentProg.value.perks).length) return
  if (!window.confirm(`確定花費 ${RESPEC_COST_CC} 白鸛重置「${currentDef.value.name}」所有已選專精？（熟練度保留）`)) return
  game.respecLifeSkill(selectedSkillId.value)
}

/** 鍛造／織造 Lv.50 舊鐵回爐／拆衣取料：可拆解裝備清單 */
const salvageableItems = computed(() => {
  void game.stepTick
  const s = state.value
  const c = pc.value
  if (!s || !c) return []
  const sid = selectedSkillId.value
  if (sid !== 'forging' && sid !== 'tailoring_jewel') return []
  if (sid === 'forging' && !hasLifePerk(c, 'forge_50_salvage')) return []
  if (sid === 'tailoring_jewel' && !hasLifePerk(c, 'tailor_50_salvage')) return []
  return s.inventory
    .filter((i) => i.qty > 0)
    .filter((i) => {
      const spec = s.customItems?.[i.name]?.gear ?? itemDef(i.name)?.gear
      if (!spec) return false
      const mat = gearRules.materials[spec.material]
      if (!mat) return false
      return craftToLifeSkill(craftForKind(mat.kind)) === sid
    })
})

function doSalvage(name: string) {
  game.salvageGear(name)
}

// ---- Tab 2: AI 自由烹飪小遊戲 ----
const pickedMains = ref<Record<string, number>>({})
const pickedSeasonings = ref<Record<string, number>>({})
const cookMethod = ref('')
const cookEval = ref<CookingEvalResult | null>(null)
const cookEvalBusy = ref(false)
const cookRunBusy = ref(false)
const cookResult = ref<CookingFinalResult | null>(null)
const cookFromPrivate = ref(false)
const eatTargetId = ref('pc')

const cookPool = computed(() => {
  void game.stepTick
  return state.value ? listCookableIngredients(state.value) : { mains: [], seasonings: [], exotics: [] }
})
const cookVenue = computed(() => {
  void game.stepTick
  return state.value ? checkCookingVenue(state.value) : { ok: false, feeCc: 0, venueBonus: 0, reason: '尚未開始遊戲' }
})

const mainsList = computed<CookingIngredientPick[]>(() =>
  Object.entries(pickedMains.value).filter(([, q]) => q > 0).map(([name, qty]) => ({ name, qty })),
)
const seasoningsList = computed<CookingIngredientPick[]>(() =>
  Object.entries(pickedSeasonings.value).filter(([, q]) => q > 0).map(([name, qty]) => ({ name, qty })),
)

const adjustedDcPreview = computed(() => {
  if (!cookEval.value || !pc.value) return null
  return adjustedCookingDc(pc.value, cookEval.value, mainsList.value, seasoningsList.value, cookFromPrivate.value)
})

const canSavePrivate = computed(() => !!pc.value && hasLifePerk(pc.value, 'cook_200_book'))
const privateRecipes = computed(() => {
  void game.stepTick
  return state.value?.privateCookingRecipes ?? []
})

const backpackMeals = computed(() => {
  void game.stepTick
  const s = state.value
  if (!s) return []
  return s.inventory
    .filter((i) => {
      if (i.qty <= 0) return false
      const def = itemDef(i.name)
      if (!def || def.category !== 'food') return false
      // 僅列出真正可食用的熟食／乾糧／自由烹飪成品（排除生魚等純食材）
      return !!(def.use?.condition || def.use?.hp || def.use?.clear || def.use?.lust)
    })
    .map((i) => {
      const def = itemDef(i.name)!
      const condId = def.use?.condition
      const cond = condId ? companionRules.conditions[condId] : undefined
      return { name: i.name, qty: i.qty, desc: def.desc ?? '', condName: cond?.name, condDesc: cond?.desc }
    })
})

function adjustPick(kind: 'main' | 'seasoning', name: string, delta: number, maxQty: number) {
  const map = kind === 'main' ? pickedMains.value : pickedSeasonings.value
  const other = kind === 'main' ? pickedSeasonings.value : pickedMains.value
  const usedOther = other[name] ?? 0
  const next = Math.max(0, Math.min(maxQty - usedOther, (map[name] ?? 0) + delta))
  if (next <= 0) delete map[name]
  else map[name] = next
  cookEval.value = null
  cookResult.value = null
  cookFromPrivate.value = false
}

function clearPot() {
  pickedMains.value = {}
  pickedSeasonings.value = {}
  cookMethod.value = ''
  cookEval.value = null
  cookResult.value = null
  cookFromPrivate.value = false
}

function loadPrivateRecipe(r: NonNullable<NonNullable<typeof state.value>['privateCookingRecipes']>[number]) {
  pickedMains.value = {}
  pickedSeasonings.value = {}
  for (const x of r.mains) pickedMains.value[x.name] = x.qty
  for (const x of r.seasonings) pickedSeasonings.value[x.name] = x.qty
  cookMethod.value = r.method ?? ''
  cookEval.value = null
  cookResult.value = null
  cookFromPrivate.value = true
}

async function runCookEval() {
  if (!mainsList.value.length || cookEvalBusy.value) return
  cookEvalBusy.value = true
  cookResult.value = null
  try {
    cookEval.value = await game.evalFreeCooking(mainsList.value, seasoningsList.value, cookMethod.value)
  } finally {
    cookEvalBusy.value = false
  }
}

async function runCookRoll() {
  if (!mainsList.value.length || cookRunBusy.value) return
  cookRunBusy.value = true
  try {
    let ev = cookEval.value
    if (!ev) {
      ev = await game.evalFreeCooking(mainsList.value, seasoningsList.value, cookMethod.value)
      cookEval.value = ev
    }
    const res = await game.executeFreeCooking(mainsList.value, seasoningsList.value, cookMethod.value, ev, {
      fromPrivateRecipe: cookFromPrivate.value,
    })
    if (res) {
      cookResult.value = res
      // 保留選材清單供收錄食譜，但若背包不足則自動清理超額份數
      for (const [k, q] of Object.entries(pickedMains.value)) {
        const left = state.value?.inventory.find((i) => i.name === k)?.qty ?? 0
        if (left <= 0) delete pickedMains.value[k]
        else if (q > left) pickedMains.value[k] = left
      }
      for (const [k, q] of Object.entries(pickedSeasonings.value)) {
        const left = state.value?.inventory.find((i) => i.name === k)?.qty ?? 0
        if (left <= 0) delete pickedSeasonings.value[k]
        else if (q > left) pickedSeasonings.value[k] = left
      }
      cookEval.value = null
    }
  } finally {
    cookRunBusy.value = false
  }
}

function saveLastDishAsRecipe() {
  if (!cookResult.value) return
  game.savePrivateCookingRecipe({
    name: cookResult.value.dishName,
    mains: mainsList.value.length ? mainsList.value : [{ name: '生肉', qty: 1 }],
    seasonings: seasoningsList.value,
    method: cookMethod.value,
    desc: cookResult.value.desc,
    sampleConditionId: cookResult.value.conditionId,
  })
}

function eatDish(name: string) {
  game.eatMealItem(name, eatTargetId.value)
}

// ---- Tab 3: 垂釣小遊戲 ----
const selectedBait = ref<string>('')
const fishingCasting = ref(false)
const cursorPos = ref(50) // 0 ~ 100
let cursorDir = 1
let fishRaf = 0
let lastFishTs = 0
const lastFishing = ref<FishingResult | null>(null)

const fishSpot = computed(() => {
  void game.stepTick
  return state.value ? fishingSpotOf(state.value) : null
})
const baits = computed(() => {
  void game.stepTick
  return state.value ? availableBaits(state.value) : []
})

function stopFishingAnim() {
  if (fishRaf) cancelAnimationFrame(fishRaf)
  fishRaf = 0
  fishingCasting.value = false
}

function startFishingCast() {
  if (!fishSpot.value || fishingCasting.value) return
  fishingCasting.value = true
  lastFishing.value = null
  cursorPos.value = 10
  cursorDir = 1
  lastFishTs = performance.now()
  const loop = (now: number) => {
    const dt = Math.min(0.05, (now - lastFishTs) / 1000)
    lastFishTs = now
    cursorPos.value += cursorDir * dt * 115
    if (cursorPos.value >= 98) { cursorPos.value = 98; cursorDir = -1 }
    if (cursorPos.value <= 2) { cursorPos.value = 2; cursorDir = 1 }
    if (fishingCasting.value) fishRaf = requestAnimationFrame(loop)
  }
  fishRaf = requestAnimationFrame(loop)
}

function pullFishingRod() {
  if (!fishingCasting.value) return
  const pos = cursorPos.value
  stopFishingAnim()
  const dist = Math.abs(pos - 50)
  const timingBonus: 0 | 1 | 2 = dist <= 8 ? 2 : dist <= 18 ? 1 : 0
  const baitUse = selectedBait.value && baits.value.some((b) => b.name === selectedBait.value) ? selectedBait.value : undefined
  const res = game.castFishingLine({ bait: baitUse, timingBonus })
  if (res) lastFishing.value = res
}

function cookCaughtFish(name: string) {
  activeTab.value = 'cooking'
  pickedMains.value = { [name]: 1 }
  cookEval.value = null
  cookResult.value = null
}

onBeforeUnmount(() => stopFishingAnim())
watch(open, (v) => { if (!v) stopFishingAnim() })

const degreeLabel: Record<string, string> = {
  critical: '大成功！',
  success: '成功',
  partial: '部分成功',
  fail: '失敗',
  fumble: '大失敗',
}
</script>

<template>
  <Teleport to="body">
    <div v-if="open && pc" class="ls-backdrop" @click.self="game.closeLifeSkillsDialog()">
      <section class="ls-modal" role="dialog" aria-label="生活技藝與小遊戲">
        <!-- 頂部欄 -->
        <header class="ls-header">
          <div class="ls-brand">
            <span class="ls-emblem">⚒</span>
            <div>
              <h2>生活技藝熟練度與小遊戲</h2>
              <div class="ls-sub">滿值 300 ｜ 每 50 點多選一專精 ｜ 完全獨立於戰鬥屬性</div>
            </div>
          </div>

          <nav class="ls-tabs" role="tablist">
            <button type="button" :class="{ active: activeTab === 'skills' }" @click="activeTab = 'skills'">
              ⚒️ 熟練度軌道
              <span v-if="pendingTotal > 0" class="tab-badge">{{ pendingTotal }}</span>
            </button>
            <button type="button" :class="{ active: activeTab === 'cooking' }" @click="activeTab = 'cooking'">
              🍳 AI 自由烹飪
            </button>
            <button type="button" :class="{ active: activeTab === 'fishing' }" @click="activeTab = 'fishing'">
              🎣 垂釣小遊戲
            </button>
          </nav>

          <div class="ls-head-right">
            <span class="ls-pill">總階 <b>Lv.{{ totalRank }}</b></span>
            <span class="ls-pill gold">專注星 <b>{{ freeStars }} ★</b></span>
            <button type="button" class="ls-close" aria-label="關閉" @click="game.closeLifeSkillsDialog()">✕</button>
          </div>
        </header>

        <!-- ==================== TAB 1：騎砍 2 風格生活熟練度軌道 ==================== -->
        <div v-if="activeTab === 'skills'" class="ls-body skills-layout">
          <!-- 左側 11 項生活技能清單 -->
          <aside class="ls-sidebar">
            <template v-for="grp in groupedSkills" :key="grp.group">
              <div class="grp-hd">{{ grp.icon }} {{ grp.label }}</div>
              <button
                v-for="sid in grp.ids"
                :key="sid"
                type="button"
                class="sk-row"
                :class="{ active: selectedSkillId === sid }"
                @click="selectSkill(sid)"
              >
                <span v-if="pendingMilestonesFor(pc, sid).length" class="pick-dot">
                  {{ pendingMilestonesFor(pc, sid)[0] }} 可選
                </span>
                <span class="sk-ico">{{ LIFE_SKILL_DEFS[sid].icon }}</span>
                <span class="sk-mid">
                  <span class="sk-top">
                    <span class="sk-name">{{ LIFE_SKILL_DEFS[sid].name }}</span>
                    <span class="sk-stars">{{ '★'.repeat(lifeSkillProgress(pc, sid).focus) }}{{ '☆'.repeat(5 - lifeSkillProgress(pc, sid).focus) }}</span>
                  </span>
                  <span class="sk-bar">
                    <span class="sk-fill" :style="{ width: `${Math.min(100, Math.round((lifeSkillProgress(pc, sid).level / 300) * 100))}%` }" />
                  </span>
                </span>
                <span class="sk-val">
                  <b>{{ lifeSkillProgress(pc, sid).level }}</b>
                  <small>+{{ lifeCheckBonus(lifeSkillProgress(pc, sid).level) }}</small>
                </span>
              </button>
            </template>
          </aside>

          <!-- 右側主軌道區 -->
          <main class="ls-main">
            <!-- 抬頭摘要 -->
            <div class="sk-hero">
              <div class="hero-l">
                <div class="hero-ico">{{ currentDef.icon }}</div>
                <div>
                  <div class="hero-title-row">
                    <h3>{{ currentDef.name }}</h3>
                    <span v-if="selectedSkillId === 'forging' || selectedSkillId === 'tailoring_jewel'" class="tier-chip">
                      當前材料准入：{{ lifeMaterialTier(currentProg.level) }} 階
                    </span>
                    <span v-if="currentProg.level >= 250" class="adv-chip">✓ DC ≤ 14 全檢定優勢</span>
                    <span v-else-if="currentProg.level >= 150" class="adv-chip">✓ DC ≤ 10 簡單檢定優勢</span>
                  </div>
                  <p class="hero-desc">{{ currentDef.summary }}</p>
                  <p class="hero-passive">{{ currentDef.passiveDesc }}</p>
                  <div v-if="currentDef.campSynergy" class="camp-synergy-box">
                    <div class="cs-title">⛺ 長休營地協作效應（招募普通人後勤或備戰同伴駐營觸發）</div>
                    <p class="cs-desc">{{ currentDef.campSynergy }}</p>
                    <div v-if="campSpecialistsForSelected.length" class="cs-roster">
                      <span v-for="sp in campSpecialistsForSelected" :key="sp.id" class="cs-pill" :title="sp.benefit">
                        {{ sp.campOnly ? '⛺' : '⚔️' }} {{ sp.name }}（Lv.{{ sp.level }}）
                      </span>
                    </div>
                  </div>
                </div>
              </div>
              <div class="hero-r">
                <div class="focus-card">
                  <div class="fc-lbl">專注倍率 ×{{ focusLearnMult(currentProg.focus).toFixed(1) }}</div>
                  <div class="fc-stars">{{ '★'.repeat(currentProg.focus) }}{{ '☆'.repeat(5 - currentProg.focus) }}</div>
                  <button
                    type="button"
                    class="fc-btn"
                    :disabled="freeStars <= 0 || currentProg.focus >= 5"
                    @click="doAddFocus"
                  >
                    {{ currentProg.focus >= 5 ? '專注已滿' : `＋ 投入 1 ★（餘 ${freeStars}）` }}
                  </button>
                </div>
                <div class="score-card">
                  <div class="sc-big">{{ currentProg.level }}<span> / 300</span></div>
                  <div class="sc-xp">
                    <span v-if="currentXpNeed > 0">升級 {{ currentProg.xp }}/{{ currentXpNeed }} EXP ({{ currentXpPct }}%)</span>
                    <span v-else>已達宗師滿階</span>
                  </div>
                </div>
              </div>
            </div>

            <!-- 鍛造專屬：天國拯救 2 風格 3D 爐火打鐵小遊戲入口（保留原鍛造系統並存） -->
            <div v-if="selectedSkillId === 'forging'" class="venue-banner ok">
              <div class="vb-text">
                <b>🔥 爐火打鐵工坊（兩階段實操＋表現擲骰）</b>
                <span>先在熔爐拉風箱均勻燒紅鐵胚 → 夾上鐵砧踩拍翻面揮錘（火花越大越佳）→ 依表現解鎖雙骰優勢／精工錘紋！</span>
              </div>
              <button type="button" class="btn-gold small" @click="game.openSmithingMinigame()">
                🔨 拉開 3D 鍛造爐打鐵！
              </button>
            </div>

            <!-- 0 → 300 水平進度尺 + 6 檔 Perk 柱 -->
            <div class="track-box">
              <div class="track-hd">
                <span>專精特長軌道（每滿 50 點擇一領悟）</span>
                <button
                  type="button"
                  class="respec-btn"
                  :disabled="!Object.keys(currentProg.perks).length"
                  @click="doRespec"
                >
                  ↺ 洗點重選（{{ RESPEC_COST_CC }} 白鸛）
                </button>
              </div>
              <div class="ruler">
                <div class="ruler-fill" :style="{ width: `${trackPct}%` }" />
                <span class="ruler-pin" :style="{ left: `${Math.max(4, Math.min(96, trackPct))}%` }">{{ currentProg.level }}</span>
              </div>
              <div class="ms-grid">
                <div v-for="ms in LIFE_MILESTONES" :key="ms" class="ms-col">
                  <div
                    class="ms-hd"
                    :class="{
                      pending: currentProg.level >= ms && !currentProg.perks[ms],
                      reached: currentProg.level >= ms && !!currentProg.perks[ms],
                    }"
                  >
                    <b>Lv.{{ ms }}</b>
                    <small v-if="currentProg.level >= ms && !currentProg.perks[ms]">可領悟!</small>
                    <small v-else-if="currentProg.perks[ms]">已領悟</small>
                    <small v-else>未達標</small>
                  </div>
                  <div class="perk-list">
                    <button
                      v-for="p in perksAt(ms)"
                      :key="p.id"
                      type="button"
                      class="perk-card"
                      :class="[perkState(p), { selected: selectedPerk.id === p.id, master: ms === 300 }]"
                      @click="selectedPerkId = p.id"
                    >
                      <span v-if="perkState(p) === 'chosen'" class="p-tick">✓</span>
                      <span class="p-name">{{ p.name }}</span>
                      <span class="p-short">{{ p.short }}</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <!-- 底部雙欄：選中專精羊皮紙卡 + 快捷操作（如拆解舊裝／跳轉小遊戲） -->
            <div class="detail-row">
              <div class="paper-card">
                <div class="pc-head">
                  <span class="pc-tag">Lv.{{ selectedPerk.milestone }} 專精特長</span>
                  <span v-if="selectedPerk.tag === 'manor'" class="pc-subtag manor">🏡 二期莊園聯動</span>
                  <span v-else-if="selectedPerk.tag === 'cooking'" class="pc-subtag cook">🍳 自由烹飪</span>
                  <span v-else-if="selectedPerk.tag === 'fishing'" class="pc-subtag fish">🎣 垂釣小遊戲</span>
                </div>
                <h4>{{ selectedPerk.name }}</h4>
                <p>{{ selectedPerk.desc }}</p>
                <div class="pc-foot">
                  <button
                    v-if="perkState(selectedPerk) === 'selectable'"
                    type="button"
                    class="btn-gold"
                    @click="doChoosePerk(selectedPerk)"
                  >
                    ✦ 確認領悟「{{ selectedPerk.name }}」
                  </button>
                  <span v-else-if="perkState(selectedPerk) === 'chosen'" class="state-tip ok">✓ 已生效中</span>
                  <span v-else-if="perkState(selectedPerk) === 'dimmed'" class="state-tip">同檔已選其他專精（可洗點重選）</span>
                  <span v-else class="state-tip">需要「{{ currentDef.name }}」熟練度達到 {{ selectedPerk.milestone }}</span>
                </div>
              </div>

              <div class="utility-card">
                <div class="u-title">📊 當前熟練度實時收益（{{ currentProg.level }} / 300）</div>
                <ul class="u-list">
                  <li>對應生活檢定加值：<b>+{{ lifeCheckBonus(currentProg.level) }}</b>（每 60 點 +1，上限 +5）</li>
                  <li>檢定優勢（2d20 取高）：<b>{{ currentProg.level >= 250 ? 'DC ≤ 14 常規檢定享優勢' : currentProg.level >= 150 ? 'DC ≤ 10 簡單檢定享優勢' : '150 級起解鎖簡單檢定優勢' }}</b></li>
                  <li>當前專注學習倍率：<b>×{{ focusLearnMult(currentProg.focus).toFixed(1) }}</b>（做對應行動自動成長）</li>
                </ul>
                <div v-if="selectedSkillId === 'cooking'" class="u-actions">
                  <button type="button" class="btn-gold small" @click="activeTab = 'cooking'">🍳 打開 AI 自由烹飪鍋</button>
                </div>
                <div v-else-if="selectedSkillId === 'fishing_hunting'" class="u-actions">
                  <button type="button" class="btn-gold small" @click="activeTab = 'fishing'">🎣 前往垂釣小遊戲</button>
                </div>
                <div v-else-if="salvageableItems.length" class="salvage-box">
                  <div class="s-hd">♻️ 可拆解舊裝備（返 ~30% 材料並漲經驗）：</div>
                  <div class="s-chips">
                    <button v-for="it in salvageableItems.slice(0, 6)" :key="it.name" type="button" class="s-chip" @click="doSalvage(it.name)">
                      拆解 {{ it.name }} (×{{ it.qty }})
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </main>
        </div>

        <!-- ==================== TAB 2：AI 自由烹飪小遊戲 ==================== -->
        <div v-else-if="activeTab === 'cooking'" class="ls-body cook-layout">
          <!-- 左側：選材區 -->
          <section class="cook-left">
            <div class="cook-sec-hd">
              <span>🧺 自由挑選食材下鍋</span>
              <button type="button" class="mini-btn" @click="clearPot">清空鍋具</button>
            </div>

            <div v-if="privateRecipes.length" class="private-bar">
              <span class="pb-lbl">📖 私房食譜：</span>
              <button v-for="r in privateRecipes" :key="r.id" type="button" class="pb-chip" @click="loadPrivateRecipe(r)">
                {{ r.name }}
              </button>
            </div>

            <div class="ing-group">
              <div class="ig-title">🥩 主料（必選 ≥1 份）</div>
              <div v-if="!cookPool.mains.length" class="empty-hint">行囊裡暫無生肉、鮮魚或蔬果，可去商店購買或去河邊釣魚！</div>
              <div class="ing-grid">
                <div v-for="it in cookPool.mains" :key="it.name" class="ing-card" :class="{ picked: (pickedMains[it.name] ?? 0) > 0 }">
                  <div class="ic-name">{{ it.name }} <small>×{{ it.qty }}</small></div>
                  <div class="ic-ctrl">
                    <button type="button" @click="adjustPick('main', it.name, -1, it.qty)">−</button>
                    <span>{{ pickedMains[it.name] ?? 0 }}</span>
                    <button type="button" @click="adjustPick('main', it.name, 1, it.qty)">＋</button>
                  </div>
                </div>
              </div>
            </div>

            <div class="ing-group">
              <div class="ig-title">🧂 輔料與調料（沒放鹽／香料會提高 DC！）</div>
              <div v-if="!cookPool.seasonings.length" class="empty-hint">暫無鹽晶塊、香料或藥草（也可以直接不放調料硬炒看看）</div>
              <div class="ing-grid">
                <div v-for="it in cookPool.seasonings" :key="it.name" class="ing-card" :class="{ picked: (pickedSeasonings[it.name] ?? 0) > 0 }">
                  <div class="ic-name">{{ it.name }} <small>×{{ it.qty }}</small></div>
                  <div class="ic-ctrl">
                    <button type="button" @click="adjustPick('seasoning', it.name, -1, it.qty)">−</button>
                    <span>{{ pickedSeasonings[it.name] ?? 0 }}</span>
                    <button type="button" @click="adjustPick('seasoning', it.name, 1, it.qty)">＋</button>
                  </div>
                </div>
              </div>
            </div>

            <div v-if="cookPool.exotics.length" class="ing-group">
              <div class="ig-title">🧪 奇異素材（可當特殊輔料整活／黑暗料理）</div>
              <div class="ing-grid">
                <div v-for="it in cookPool.exotics.slice(0, 12)" :key="it.name" class="ing-card" :class="{ picked: (pickedSeasonings[it.name] ?? 0) > 0 }">
                  <div class="ic-name">{{ it.name }} <small>×{{ it.qty }}</small></div>
                  <div class="ic-ctrl">
                    <button type="button" @click="adjustPick('seasoning', it.name, -1, it.qty)">−</button>
                    <span>{{ pickedSeasonings[it.name] ?? 0 }}</span>
                    <button type="button" @click="adjustPick('seasoning', it.name, 1, it.qty)">＋</button>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <!-- 右側：炒鍋評審台 & 便當匣 -->
          <section class="cook-right">
            <div class="pot-card">
              <div class="pot-hd">
                <h3>🔥 自由烹飪鍋（烹飪熟練度 {{ lifeSkillProgress(pc, 'cooking').level }} / 300）</h3>
                <span class="ai-tag">{{ settings.ready('judge') ? 'AI 美食評審已就緒' : '本地啟發式評審（未配 AI）' }}</span>
              </div>

              <!-- 三大開火場景檢核 ＋ 3D 平底鍋三輪風味骰小遊戲主入口 -->
              <div class="venue-banner" :class="{ ok: cookVenue.ok, blocked: !cookVenue.ok }">
                <template v-if="cookVenue.ok">
                  <div class="vb-text">
                    <b>✅ 灶台就緒：{{ cookVenue.label }}</b>
                    <span>{{ cookVenue.feeCc > 0 ? `借灶柴火費 ${cookVenue.feeCc} 白鸛` : '免費開火' }}・可拉開 3D 平底鐵鍋進行三輪風味骰小遊戲！</span>
                  </div>
                  <button type="button" class="btn-gold small" @click="game.openCookingMinigame()">
                    🍳 拉開 3D 平底鍋開炒！
                  </button>
                </template>
                <template v-else>
                  <div class="vb-text">
                    <b>🚫 目前所在位置無法生火開鍋</b>
                    <span>{{ cookVenue.reason }}（下方背包料理便當匣仍可隨時享用！）</span>
                  </div>
                </template>
              </div>

              <div class="pot-summary">
                <div><b>鍋中主料：</b>{{ mainsList.length ? mainsList.map((x) => `${x.name}×${x.qty}`).join('、') : '（請從左側點選）' }}</div>
                <div><b>輔料調料：</b>{{ seasoningsList.length ? seasoningsList.map((x) => `${x.name}×${x.qty}`).join('、') : '未放調料' }}</div>
              </div>

              <input
                v-model="cookMethod"
                type="text"
                class="method-input"
                maxlength="30"
                placeholder="可選填做法（如：大火爆炒、慢火燉湯、炭火烤串…）"
              />

              <div class="pot-btns">
                <button type="button" class="btn-sub" :disabled="!cookVenue.ok || !mainsList.length || cookEvalBusy || cookRunBusy" @click="runCookEval">
                  {{ cookEvalBusy ? '評審點評中…' : '🔍 先請 AI 評審定 DC' }}
                </button>
                <button type="button" class="btn-gold" :disabled="!cookVenue.ok || !mainsList.length || cookRunBusy || cookEvalBusy" @click="runCookRoll">
                  {{ cookRunBusy ? '正在擲骰出菜…' : '🎲 快速擲骰出菜' }}
                </button>
              </div>

              <!-- 評審 DC 預覽 -->
              <div v-if="cookEval" class="eval-box">
                <div class="ev-top">
                  <b>評審難度：DC {{ adjustedDcPreview?.dc ?? cookEval.dc }}</b>
                  <span v-if="cookEval.missingSeasoning" class="warn-chip">缺調料</span>
                  <span v-if="cookEval.chaosStew" class="warn-chip">一鍋亂燉警告</span>
                  <span v-for="n in adjustedDcPreview?.notes ?? []" :key="n" class="ok-chip">{{ n }}</span>
                </div>
                <p>{{ cookEval.verdict }}（方向：{{ cookEval.dishHint }}）</p>
              </div>

              <!-- 出菜成品羊皮紙卡 -->
              <div v-if="cookResult" class="dish-result">
                <div class="dr-top">
                  <span class="dr-deg" :class="cookResult.rollInfo.degree">{{ degreeLabel[cookResult.rollInfo.degree] }}</span>
                  <span class="dr-roll">
                    擲骰 {{ cookResult.rollInfo.natural }}{{ cookResult.rollInfo.naturals ? `（優勢 ${cookResult.rollInfo.naturals.join('/')}）` : '' }}
                    + {{ cookResult.rollInfo.bonus }} = <b>{{ cookResult.rollInfo.total }}</b> / DC {{ cookResult.rollInfo.dc }}
                  </span>
                </div>
                <h4>🍽️ 【{{ cookResult.dishName }}】×{{ cookResult.qty }}</h4>
                <p class="dr-desc">{{ cookResult.desc }}</p>
                <div v-if="cookResult.conditionDef" class="dr-buff">
                  <b>✨ 食用效果（持續至下次長休前）：</b>{{ cookResult.conditionDef.desc }}
                </div>
                <div class="dr-xp">
                  烹飪熟練度 +{{ cookResult.xpGained }} EXP（{{ cookResult.levelBefore }} → <b>{{ cookResult.levelAfter }}</b>）
                  <span v-if="cookResult.unlockedMilestones.length" class="unlock-tag">
                    ★ 解鎖 Lv.{{ cookResult.unlockedMilestones.join(' / ') }} 專精！
                  </span>
                </div>
                <div class="dr-actions">
                  <button type="button" class="btn-gold small" @click="eatDish(cookResult.dishName)">🍽️ 立刻享用</button>
                  <button v-if="canSavePrivate" type="button" class="btn-sub small" @click="saveLastDishAsRecipe">📖 收錄為私房食譜</button>
                </div>
              </div>
            </div>

            <!-- 背包料理便當匣 -->
            <div class="meal-box">
              <div class="mb-hd">
                <span>🍱 背包料理便當匣（戰前或長休前隨時開吃）</span>
                <select v-model="eatTargetId" class="target-sel">
                  <option v-for="m in state?.party ?? []" :key="m.id" :value="m.id">給：{{ m.name }}</option>
                </select>
              </div>
              <div v-if="!backpackMeals.length" class="empty-hint">背包裡還沒有料理，快親手炒一盤試試吧！</div>
              <div class="meal-list">
                <div v-for="m in backpackMeals" :key="m.name" class="meal-row">
                  <div class="mr-info">
                    <b>{{ m.name }} <small>×{{ m.qty }}</small></b>
                    <div class="mr-desc">{{ m.condDesc || m.desc }}</div>
                  </div>
                  <button type="button" class="btn-gold tiny" @click="eatDish(m.name)">食用</button>
                </div>
              </div>
            </div>
          </section>
        </div>

        <!-- ==================== TAB 3：垂釣小遊戲 ==================== -->
        <div v-else class="ls-body fish-layout">
          <div class="fish-stage">
            <div class="fish-hd">
              <div>
                <h3>🎣 垂釣小遊戲（垂釣與狩獵 {{ lifeSkillProgress(pc, 'fishing_hunting').level }} / 300）</h3>
                <p v-if="fishSpot">當前水域：<b>{{ fishSpot.label }}</b>（基礎難度 DC {{ fishSpot.dc }}）</p>
                <p v-else class="fish-blocked">目前所在位置沒有臨水區域，請前往河谷鎮河岸、新手村三橋河畔、晨光城護城河或任意港口／水邊試試！</p>
              </div>
              <div class="bait-sel">
                <label>選擇魚餌：</label>
                <select v-model="selectedBait" class="target-sel">
                  <option value="">空鉤垂釣（免費）</option>
                  <option v-for="b in baits" :key="b.name" :value="b.name">{{ b.name }}（餘 {{ b.qty }}）</option>
                </select>
              </div>
            </div>

            <!-- 互動提竿時機條 -->
            <div class="timing-panel">
              <div class="timing-hint">
                {{ fishingCasting ? '⚡ 浮標正在晃動！趁游標滑進中央金色區點擊「提竿！」拿 +2 加值！' : '點擊「甩竿入水」開始垂釣；釣起的鮮魚可直接送進自由烹飪鍋！' }}
              </div>
              <div class="timing-track">
                <div class="zone-good" />
                <div class="zone-perfect" />
                <div class="cursor-bobber" :style="{ left: `${cursorPos}%` }">🔴</div>
              </div>
              <div class="timing-legend">
                <span>外圍：正常擲骰</span>
                <span style="color:#a7f0b8">綠區：精準提竿 +1</span>
                <span style="color:#ffe082">金區：完美提竿 +2</span>
              </div>
              <div class="fish-btns">
                <button v-if="!fishingCasting" type="button" class="btn-gold big" :disabled="!fishSpot" @click="startFishingCast">
                  🎣 甩竿入水
                </button>
                <button v-else type="button" class="btn-gold big pulse" @click="pullFishingRod">
                  ⚡ 立刻提竿！
                </button>
              </div>
            </div>

            <!-- 釣魚結果展示 -->
            <div v-if="lastFishing" class="fish-result">
              <div class="dr-top">
                <span class="dr-deg" :class="lastFishing.degree">{{ degreeLabel[lastFishing.degree] }}</span>
                <span class="dr-roll">
                  擲骰 {{ lastFishing.natural }}{{ lastFishing.naturals ? `（優勢 ${lastFishing.naturals.join('/')}）` : '' }}
                  + {{ lastFishing.bonus }} = <b>{{ lastFishing.total }}</b> / DC {{ lastFishing.dc }}
                </span>
              </div>
              <p class="fr-text">{{ lastFishing.summary }}</p>
              <div v-if="lastFishing.caughtName && !lastFishing.coinsGained" class="fr-actions">
                <button type="button" class="btn-gold small" @click="cookCaughtFish(lastFishing.caughtName)">
                  🍳 把「{{ lastFishing.caughtName }}」拿去自由烹飪！
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.ls-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1200;
  background: rgba(8, 6, 4, 0.78);
  backdrop-filter: blur(4px);
  display: grid;
  place-items: center;
  padding: 14px;
}
.ls-modal {
  width: min(1240px, 96vw);
  height: min(840px, 92vh);
  background: linear-gradient(180deg, #1e150e, #140e0a);
  border: 1.5px solid #a87b3c;
  border-radius: 14px;
  color: #f3e4c6;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  box-shadow: 0 18px 50px rgba(0, 0, 0, 0.72);
}
.ls-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 16px;
  background: linear-gradient(180deg, #2b1e13, #1c130c);
  border-bottom: 1px solid rgba(214, 168, 92, 0.4);
  flex-wrap: wrap;
}
.ls-brand { display: flex; align-items: center; gap: 10px; }
.ls-emblem {
  width: 34px; height: 34px; border-radius: 8px;
  background: linear-gradient(145deg, #f6d58b, #a8681b);
  color: #261405; font-size: 18px; font-weight: 900;
  display: grid; place-items: center;
}
.ls-brand h2 { margin: 0; font-size: 16px; color: #fae4b8; }
.ls-sub { font-size: 11px; color: #bfa67e; }
.ls-tabs { display: flex; gap: 6px; flex-wrap: wrap; }
.ls-tabs button {
  padding: 6px 12px; border-radius: 999px; cursor: pointer;
  border: 1px solid rgba(206, 162, 92, 0.35);
  background: rgba(34, 24, 15, 0.85); color: #d8c29a;
  font-size: 12.5px; font-weight: 700; display: inline-flex; align-items: center; gap: 6px;
}
.ls-tabs button.active {
  background: linear-gradient(180deg, #a6621b, #6f3c0c);
  border-color: #f5d07e; color: #fff6df;
}
.tab-badge {
  background: #d94626; color: #fff; font-size: 10px; font-weight: 800;
  padding: 0 5px; border-radius: 999px;
}
.ls-head-right { display: flex; align-items: center; gap: 8px; }
.ls-pill {
  padding: 4px 10px; border-radius: 8px; font-size: 12px;
  background: rgba(20, 14, 9, 0.9); border: 1px solid rgba(206, 162, 92, 0.38);
}
.ls-pill.gold { border-color: #f2c362; background: rgba(92, 56, 16, 0.65); }
.ls-pill b { color: #ffd978; }
.ls-close {
  width: 30px; height: 30px; border-radius: 8px; cursor: pointer;
  border: 1px solid rgba(206, 162, 92, 0.45); background: rgba(38, 26, 16, 0.9); color: #f6dfaf;
}

.ls-body { flex: 1; min-height: 0; overflow: hidden; }

/* Tab 1: 騎砍2 佈局 */
.skills-layout { display: grid; grid-template-columns: 270px 1fr; height: 100%; }
.ls-sidebar {
  border-right: 1px solid rgba(206, 162, 92, 0.3);
  padding: 10px; overflow-y: auto; display: flex; flex-direction: column; gap: 6px;
  background: rgba(18, 12, 8, 0.85);
}
.grp-hd { font-size: 11px; font-weight: 800; color: #c4a678; padding: 4px 4px 2px; border-bottom: 1px solid rgba(200, 158, 92, 0.18); }
.sk-row {
  position: relative; text-align: left; cursor: pointer;
  display: grid; grid-template-columns: 28px 1fr 40px; gap: 7px; align-items: center;
  padding: 7px 8px; border-radius: 8px;
  background: rgba(34, 24, 16, 0.78); border: 1px solid rgba(180, 142, 86, 0.24); color: #f3e4c6;
}
.sk-row.active {
  background: linear-gradient(90deg, rgba(132, 78, 22, 0.68), rgba(62, 38, 14, 0.9));
  border-color: #f3c464;
}
.pick-dot {
  position: absolute; top: -5px; right: 4px;
  background: #d94626; color: #fff; font-size: 9px; font-weight: 800;
  padding: 1px 5px; border-radius: 999px;
}
.sk-ico { font-size: 18px; text-align: center; }
.sk-mid { min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.sk-top { display: flex; justify-content: space-between; align-items: center; gap: 4px; }
.sk-name { font-size: 12.5px; font-weight: 800; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sk-stars { font-size: 9px; color: #f4c454; }
.sk-bar { height: 5px; border-radius: 999px; background: rgba(12, 8, 5, 0.9); overflow: hidden; display: block; }
.sk-fill { height: 100%; display: block; background: linear-gradient(90deg, #b6661a, #ffd266); }
.sk-val { text-align: right; display: flex; flex-direction: column; line-height: 1.1; }
.sk-val b { font-size: 15px; color: #ffe08a; }
.sk-val small { font-size: 10px; color: #8be0a6; }

.ls-main { padding: 12px 14px; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; }
.sk-hero {
  display: flex; justify-content: space-between; gap: 12px; align-items: center; flex-wrap: wrap;
  padding: 10px 14px; border-radius: 10px;
  background: linear-gradient(90deg, rgba(64, 38, 15, 0.9), rgba(32, 22, 13, 0.94));
  border: 1px solid rgba(230, 178, 86, 0.48);
}
.hero-l { display: flex; gap: 12px; align-items: center; flex: 1; min-width: 260px; }
.hero-ico {
  width: 46px; height: 46px; border-radius: 10px; font-size: 24px;
  background: radial-gradient(circle at 35% 30%, #ffe09a, #a66018); display: grid; place-items: center; flex-shrink: 0;
}
.hero-title-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.hero-title-row h3 { margin: 0; font-size: 18px; color: #fff0cc; }
.tier-chip, .adv-chip {
  font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 999px;
  background: rgba(88, 198, 128, 0.18); border: 1px solid rgba(112, 218, 146, 0.5); color: #a7f4be;
}
.hero-desc { margin: 3px 0 1px; font-size: 12px; color: #dfd0b4; }
.hero-passive { margin: 0; font-size: 11px; color: #f0ca7c; }
.camp-synergy-box {
  margin-top: 7px;
  padding: 6px 10px;
  border-radius: 8px;
  border: 1px solid rgba(90, 198, 146, 0.42);
  background: rgba(24, 72, 52, 0.36);
}
.cs-title { font-size: 11px; font-weight: 700; color: #8ff0be; margin-bottom: 2px; }
.cs-desc { margin: 0; font-size: 11px; line-height: 1.45; color: #d8f5e6; }
.cs-roster { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 5px; }
.cs-pill {
  font-size: 10.5px;
  font-weight: 700;
  color: #eafff3;
  background: rgba(34, 118, 79, 0.55);
  border: 1px solid rgba(114, 214, 164, 0.5);
  padding: 1px 7px;
  border-radius: 999px;
}
.hero-r { display: flex; gap: 8px; align-items: stretch; }
.focus-card, .score-card {
  padding: 7px 10px; border-radius: 8px; text-align: center;
  background: rgba(18, 12, 8, 0.85); border: 1px solid rgba(210, 165, 92, 0.38);
}
.fc-lbl { font-size: 10.5px; color: #8fe6a8; font-weight: 700; }
.fc-stars { font-size: 13px; color: #ffc94a; letter-spacing: 1px; margin: 2px 0; }
.fc-btn {
  padding: 3px 8px; font-size: 10.5px; font-weight: 700; border-radius: 6px; cursor: pointer;
  background: rgba(126, 76, 20, 0.8); border: 1px solid #e8b85a; color: #fff2cf;
}
.fc-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.score-card { min-width: 112px; display: flex; flex-direction: column; justify-content: center; border-color: #f0be5e; }
.sc-big { font-size: 24px; font-weight: 900; color: #ffe394; line-height: 1; }
.sc-big span { font-size: 12px; color: #cbb38a; }
.sc-xp { font-size: 10px; color: #d8c29a; margin-top: 4px; }

.track-box {
  padding: 10px 12px; border-radius: 10px;
  background: rgba(24, 17, 11, 0.92); border: 1px solid rgba(206, 162, 92, 0.32);
  display: flex; flex-direction: column; gap: 8px;
}
.track-hd { display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: #e2cfa8; }
.respec-btn {
  padding: 3px 9px; border-radius: 6px; font-size: 11px; cursor: pointer;
  background: rgba(44, 30, 18, 0.9); border: 1px solid rgba(206, 162, 92, 0.4); color: #e8cfa0;
}
.respec-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.ruler {
  position: relative; height: 14px; border-radius: 999px;
  background: #100b07; border: 1px solid #6b4e2b; margin: 6px 0 4px;
}
.ruler-fill {
  height: 100%; border-radius: 999px;
  background: linear-gradient(90deg, #9a5216, #d88728 55%, #ffd266);
}
.ruler-pin {
  position: absolute; top: -18px; transform: translateX(-50%);
  padding: 0 7px; border-radius: 999px; background: #ffe08a; color: #241305;
  font-size: 10px; font-weight: 900;
}
.ms-grid { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 7px; }
.ms-col { display: flex; flex-direction: column; gap: 5px; }
.ms-hd {
  text-align: center; padding: 4px; border-radius: 7px;
  background: rgba(18, 12, 8, 0.9); border: 1px solid rgba(164, 130, 82, 0.25);
  display: flex; flex-direction: column; line-height: 1.15;
}
.ms-hd b { font-size: 12px; color: #c8b490; }
.ms-hd small { font-size: 9.5px; color: #9a876b; }
.ms-hd.reached { border-color: #d9a74c; background: rgba(74, 46, 16, 0.72); }
.ms-hd.reached b { color: #ffe194; }
.ms-hd.pending { border-color: #ffe082; background: rgba(136, 72, 16, 0.9); }
.ms-hd.pending b, .ms-hd.pending small { color: #fff4cc; }

.perk-list { display: flex; flex-direction: column; gap: 5px; flex: 1; }
.perk-card {
  position: relative; text-align: left; cursor: pointer; flex: 1;
  padding: 6px 7px; border-radius: 7px; display: flex; flex-direction: column; gap: 2px;
  background: rgba(20, 14, 9, 0.85); border: 1px solid rgba(140, 114, 78, 0.28); color: #efe0c0;
}
.perk-card.chosen { border-color: #f3c464; background: rgba(108, 64, 18, 0.72); }
.perk-card.selectable { border: 1.5px dashed #ffd976; background: rgba(88, 54, 16, 0.65); }
.perk-card.dimmed { opacity: 0.45; }
.perk-card.locked { opacity: 0.68; }
.perk-card.master { border-color: rgba(220, 146, 236, 0.55); background: rgba(58, 28, 62, 0.55); }
.perk-card.selected { box-shadow: 0 0 0 2px #ffe38e; opacity: 1; }
.p-tick { position: absolute; top: 3px; right: 5px; font-size: 10px; color: #8ef2ad; font-weight: 900; }
.p-name { font-size: 11.5px; font-weight: 800; color: #fae6be; }
.p-short { font-size: 10px; line-height: 1.3; color: #c7b28e; }

.detail-row { display: grid; grid-template-columns: 1.1fr 0.9fr; gap: 10px; }
.paper-card {
  padding: 12px 14px; border-radius: 10px;
  background: linear-gradient(180deg, #f3e6cc, #e5d2ae); color: #2b1b0e;
  border: 1.5px solid #b5843c; display: flex; flex-direction: column; gap: 6px;
}
.pc-head { display: flex; align-items: center; gap: 8px; }
.pc-tag { font-size: 10.5px; font-weight: 800; padding: 2px 8px; border-radius: 999px; background: #8a4b14; color: #fff4da; }
.pc-subtag { font-size: 10.5px; font-weight: 800; padding: 2px 8px; border-radius: 999px; background: rgba(46, 98, 56, 0.16); color: #26542e; }
.paper-card h4 { margin: 0; font-size: 16px; color: #221206; }
.paper-card p { margin: 0; font-size: 12.5px; line-height: 1.5; }
.pc-foot { margin-top: auto; padding-top: 4px; }
.state-tip { font-size: 12px; font-weight: 700; color: #6d4720; }
.state-tip.ok { color: #226b34; }

.utility-card {
  padding: 12px 14px; border-radius: 10px;
  background: rgba(28, 20, 13, 0.92); border: 1px solid rgba(206, 162, 92, 0.34);
  display: flex; flex-direction: column; gap: 8px;
}
.u-title { font-size: 13px; font-weight: 800; color: #f6d58f; }
.u-list { margin: 0; padding-left: 16px; font-size: 12px; line-height: 1.55; color: #ded0b4; }
.u-list b { color: #9cf0b6; }
.salvage-box { border-top: 1px solid rgba(206, 162, 92, 0.25); padding-top: 6px; }
.s-hd { font-size: 11.5px; color: #f2ca78; margin-bottom: 5px; font-weight: 700; }
.s-chips { display: flex; flex-wrap: wrap; gap: 5px; }
.s-chip {
  padding: 3px 8px; border-radius: 6px; font-size: 11px; cursor: pointer;
  background: rgba(96, 56, 18, 0.72); border: 1px solid #d9a34a; color: #fff1cf;
}

.btn-gold {
  padding: 8px 14px; border-radius: 8px; cursor: pointer; font-size: 13px; font-weight: 800;
  background: linear-gradient(180deg, #b86a1e, #7a3e0c); border: 1.5px solid #f0be5e; color: #fff6df;
}
.btn-gold:disabled { opacity: 0.45; cursor: not-allowed; }
.btn-gold.small { padding: 6px 12px; font-size: 12px; }
.btn-gold.tiny { padding: 4px 10px; font-size: 11.5px; }
.btn-gold.big { padding: 10px 26px; font-size: 15px; }
.btn-sub {
  padding: 8px 14px; border-radius: 8px; cursor: pointer; font-size: 12.5px; font-weight: 700;
  background: rgba(46, 32, 20, 0.92); border: 1px solid rgba(206, 162, 92, 0.45); color: #ebd7b2;
}
.btn-sub:disabled { opacity: 0.45; cursor: not-allowed; }
.btn-sub.small { padding: 6px 12px; font-size: 12px; }

/* Tab 2: 自由烹飪 */
.cook-layout { display: grid; grid-template-columns: 1.05fr 0.95fr; height: 100%; }
.cook-left {
  padding: 12px 14px; overflow-y: auto; border-right: 1px solid rgba(206, 162, 92, 0.3);
  display: flex; flex-direction: column; gap: 10px;
}
.cook-sec-hd { display: flex; justify-content: space-between; align-items: center; font-size: 13.5px; font-weight: 800; color: #fae2b0; }
.mini-btn {
  padding: 3px 9px; border-radius: 6px; font-size: 11px; cursor: pointer;
  background: rgba(46, 32, 20, 0.9); border: 1px solid rgba(206, 162, 92, 0.38); color: #e2cba2;
}
.private-bar { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.pb-lbl { font-size: 11.5px; color: #f0ca7c; font-weight: 700; }
.pb-chip {
  padding: 3px 9px; border-radius: 999px; font-size: 11px; cursor: pointer;
  background: rgba(98, 58, 18, 0.72); border: 1px solid #e4b252; color: #fff2cf;
}
.ig-title { font-size: 12px; font-weight: 800; color: #e8cd98; margin-bottom: 6px; }
.empty-hint { font-size: 12px; color: #9c8a6e; padding: 6px 0; }
.ing-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(168px, 1fr)); gap: 7px; }
.ing-card {
  padding: 7px 9px; border-radius: 8px;
  background: rgba(32, 23, 15, 0.85); border: 1px solid rgba(180, 142, 86, 0.25);
  display: flex; justify-content: space-between; align-items: center; gap: 6px;
}
.ing-card.picked { border-color: #f3c464; background: rgba(98, 58, 18, 0.55); }
.ic-name { font-size: 12px; font-weight: 700; color: #f6e6c6; }
.ic-name small { color: #b79f78; font-weight: 600; }
.ic-ctrl { display: inline-flex; align-items: center; gap: 6px; }
.ic-ctrl button {
  width: 24px; height: 24px; padding: 0; border-radius: 5px; cursor: pointer; font-weight: 900;
  display: inline-flex; align-items: center; justify-content: center; line-height: 1; font-size: 14px;
  background: rgba(20, 14, 9, 0.9); border: 1px solid rgba(206, 162, 92, 0.45); color: #ffe092;
}
.ic-ctrl span { min-width: 14px; text-align: center; font-size: 12px; font-weight: 800; color: #ffe18a; }

.cook-right { padding: 12px 14px; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; }
.pot-card, .meal-box {
  padding: 12px 14px; border-radius: 10px;
  background: rgba(28, 20, 13, 0.92); border: 1px solid rgba(206, 162, 92, 0.36);
  display: flex; flex-direction: column; gap: 9px;
}
.pot-hd { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
.pot-hd h3 { margin: 0; font-size: 14.5px; color: #fae2b0; }
.venue-banner {
  padding: 9px 11px; border-radius: 9px; display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap;
}
.venue-banner.ok { background: rgba(46, 118, 68, 0.24); border: 1px solid rgba(116, 214, 146, 0.52); }
.venue-banner.blocked { background: rgba(118, 46, 38, 0.24); border: 1px solid rgba(226, 116, 98, 0.5); }
.vb-text { display: flex; flex-direction: column; gap: 2px; font-size: 12px; color: #f6e7c6; flex: 1; min-width: 180px; }
.vb-text span { font-size: 11.5px; color: #d6c3a0; line-height: 1.4; }
.ai-tag { font-size: 10.5px; padding: 2px 8px; border-radius: 999px; background: rgba(78, 190, 128, 0.16); color: #9ff0ba; border: 1px solid rgba(98, 212, 146, 0.4); }
.pot-summary { font-size: 12px; line-height: 1.55; color: #e2d2b4; background: rgba(16, 11, 8, 0.72); padding: 8px 10px; border-radius: 8px; }
.method-input {
  width: 100%; padding: 8px 10px; border-radius: 8px; font-size: 13px;
  background: rgba(16, 11, 8, 0.9); border: 1px solid rgba(206, 162, 92, 0.42); color: #fff2d6;
}
.pot-btns { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.eval-box {
  padding: 9px 11px; border-radius: 8px;
  background: rgba(74, 46, 16, 0.42); border: 1px solid rgba(235, 180, 78, 0.48); font-size: 12px;
}
.ev-top { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-bottom: 4px; color: #ffe092; }
.eval-box p { margin: 0; color: #efe0c4; }
.warn-chip { font-size: 10.5px; padding: 1px 7px; border-radius: 999px; background: rgba(214, 72, 42, 0.35); border: 1px solid #f28264; color: #ffd4c8; }
.ok-chip { font-size: 10.5px; padding: 1px 7px; border-radius: 999px; background: rgba(66, 178, 112, 0.3); border: 1px solid #88e6ad; color: #d6ffe4; }

.dish-result {
  padding: 11px 13px; border-radius: 10px;
  background: linear-gradient(180deg, #f3e6cc, #e5d2ae); color: #2b1b0e; border: 1.5px solid #b5843c;
  display: flex; flex-direction: column; gap: 6px;
}
.dr-top { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 6px; font-size: 11.5px; }
.dr-deg { padding: 2px 8px; border-radius: 999px; font-weight: 800; color: #fff; background: #8a4b14; }
.dr-deg.critical { background: #c26a12; }
.dr-deg.success { background: #2c7a42; }
.dr-deg.fail, .dr-deg.fumble { background: #8c2c24; }
.dish-result h4 { margin: 0; font-size: 16px; color: #221206; }
.dr-desc { margin: 0; font-size: 12px; line-height: 1.45; }
.dr-buff { font-size: 12px; background: rgba(138, 75, 20, 0.12); padding: 6px 8px; border-radius: 6px; color: #3a200a; }
.dr-xp { font-size: 11.5px; color: #5c3916; }
.unlock-tag { margin-left: 6px; font-weight: 800; color: #a63a14; }
.dr-actions { display: flex; gap: 8px; flex-wrap: wrap; }

.mb-hd { display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 12.5px; font-weight: 800; color: #fae2b0; flex-wrap: wrap; }
.target-sel {
  padding: 4px 8px; border-radius: 6px; font-size: 12px;
  background: rgba(16, 11, 8, 0.92); border: 1px solid rgba(206, 162, 92, 0.42); color: #f6e5c4;
}
.meal-list { display: flex; flex-direction: column; gap: 6px; max-height: 190px; overflow-y: auto; }
.meal-row {
  display: flex; justify-content: space-between; align-items: center; gap: 8px;
  padding: 7px 9px; border-radius: 8px; background: rgba(18, 12, 8, 0.8); border: 1px solid rgba(180, 142, 86, 0.24);
}
.mr-info b { font-size: 12.5px; color: #fae6be; }
.mr-desc { font-size: 11px; color: #bfa882; margin-top: 2px; }

/* Tab 3: 垂釣小遊戲 */
.fish-layout { padding: 16px; overflow-y: auto; height: 100%; display: grid; place-items: start center; }
.fish-stage { width: min(760px, 100%); display: flex; flex-direction: column; gap: 14px; }
.fish-hd {
  display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap;
  padding: 12px 15px; border-radius: 10px;
  background: rgba(24, 38, 46, 0.72); border: 1px solid rgba(114, 190, 214, 0.45);
}
.fish-hd h3 { margin: 0 0 4px; font-size: 16px; color: #d8f3ff; }
.fish-hd p { margin: 0; font-size: 12.5px; color: #b9dce8; }
.fish-blocked { color: #ffbe9c !important; }
.bait-sel { display: flex; align-items: center; gap: 8px; font-size: 12.5px; }

.timing-panel {
  padding: 18px 20px; border-radius: 12px;
  background: linear-gradient(180deg, rgba(16, 30, 38, 0.92), rgba(14, 22, 28, 0.96));
  border: 1px solid rgba(118, 188, 214, 0.4);
  display: flex; flex-direction: column; gap: 12px; align-items: center;
}
.timing-hint { font-size: 13px; color: #e2f5ff; text-align: center; }
.timing-track {
  position: relative; width: 100%; height: 34px; border-radius: 999px;
  background: linear-gradient(90deg, #102430, #1a4459 50%, #102430);
  border: 1.5px solid #6ba8c2; overflow: hidden;
}
.zone-good {
  position: absolute; top: 0; bottom: 0; left: 32%; width: 36%;
  background: rgba(86, 206, 134, 0.32);
}
.zone-perfect {
  position: absolute; top: 0; bottom: 0; left: 42%; width: 16%;
  background: rgba(255, 214, 96, 0.52); border-left: 1px solid #ffe799; border-right: 1px solid #ffe799;
}
.cursor-bobber {
  position: absolute; top: 50%; transform: translate(-50%, -50%);
  font-size: 18px; filter: drop-shadow(0 0 6px #fff);
}
.timing-legend { width: 100%; display: flex; justify-content: space-between; font-size: 11px; color: #9ec0cf; }
.fish-btns { margin-top: 4px; }
.btn-gold.pulse { box-shadow: 0 0 18px rgba(255, 208, 86, 0.72); }

.fish-result {
  padding: 14px 16px; border-radius: 10px;
  background: linear-gradient(180deg, #f3e6cc, #e5d2ae); color: #2b1b0e; border: 1.5px solid #b5843c;
  display: flex; flex-direction: column; gap: 8px;
}
.fr-text { margin: 0; font-size: 13px; line-height: 1.5; }

/* 手機端自適應（絕不影響電腦端） */
@media (max-width: 860px) {
  .ls-backdrop { padding: 0; }
  .ls-modal { width: 100vw; height: 100dvh; border-radius: 0; border: none; }
  .ls-sub { display: none; }
  .skills-layout { grid-template-columns: 1fr; grid-template-rows: auto 1fr; }
  .ls-sidebar {
    flex-direction: row; overflow-x: auto; overflow-y: hidden;
    border-right: none; border-bottom: 1px solid rgba(206, 162, 92, 0.3);
    padding: 8px; gap: 6px;
  }
  .grp-hd { display: none; }
  .sk-row { min-width: 142px; flex-shrink: 0; }
  .ms-grid { grid-template-columns: repeat(2, 1fr); }
  .detail-row, .cook-layout { grid-template-columns: 1fr; }
  .cook-left { border-right: none; border-bottom: 1px solid rgba(206, 162, 92, 0.3); }
}
</style>

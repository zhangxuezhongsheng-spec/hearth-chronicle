<script setup lang="ts">
import { computed } from 'vue'
import { geography, locationById } from '@/engine/data'
import { effectiveKind } from '@/engine/grid'
import { charmLevel, charmName } from '@/engine/charm'
import { promotionStatus } from '@/engine/guild'
import { formatMoney } from '@/engine/money'
import { gameRule } from '@/engine/gameRules'
import {
  ambushChance,
  autoHitDice,
  canCampHere,
  hitDiceLeft,
  hitDie,
  innCost,
  isDungeonCampfire,
  isBarracksBed,
  longRestBlocked,
  longRestWait,
  shortRestPreview,
  waitText,
  type RestPlace,
} from '@/engine/rest'
import { alertLevel, factionName, isWanted, reputationBand, reputationOf, securityRules } from '@/engine/security'
import { activeTrackableTasks, resolveTrackedTask } from '@/engine/taskTracker'
import { planQuestNavigation } from '@/engine/buildingLocator'
import { fieldAbilities } from '@/engine/fieldCast'
import { useGame } from '@/stores/game'
import GameIcon from '@/components/ui/GameIcon.vue'

defineProps<{
  collapsed?: boolean
}>()

const emit = defineEmits<{
  toggle: []
  openWorldMap: []
  openNotebook: []
  openRestMore: []
  openPlace: []
  focusWorldNode: [locationId: string]
}>()

const game = useGame()
const s = computed(() => game.state!)
const loc = computed(() => locationById(s.value.location))
const regionName = computed(() => geography.regions.find((r) => r.id === loc.value.region)?.name ?? '')
const cell = computed(() => game.cell)
const area = computed(() => game.area)

// ---- 左卡：當前委託與任務追蹤 ----
const trackList = computed(() => {
  void s.value.time.minute
  void s.value.flags
  return activeTrackableTasks(s.value)
})
const tracked = computed(() => {
  void s.value.time.minute
  void s.value.flags
  return resolveTrackedTask(s.value)
})
const trackedIndex = computed(() => {
  if (!tracked.value) return 0
  const idx = trackList.value.findIndex((t) => t.ref.kind === tracked.value!.ref.kind && t.ref.id === tracked.value!.ref.id)
  return idx >= 0 ? idx + 1 : 1
})
const trackedQuest = computed(() => {
  const t = tracked.value
  if (!t || t.ref.kind !== 'quest') return undefined
  return s.value.quests.find((q) => q.id === t.ref.id)
})
const trackedQuestNav = computed(() => {
  if (!trackedQuest.value) return null
  void s.value.location
  void s.value.position?.area
  void s.value.position?.x
  void s.value.position?.y
  return planQuestNavigation(s.value, trackedQuest.value)
})
const trackedNavLabel = computed(() => {
  const plan = trackedQuestNav.value
  if (!plan) return ''
  if (plan.kind === 'here') return plan.runnable ? '⚡ 執行委託' : '📜 去交付'
  if (plan.kind === 'walk') return '🧭 尋路'
  if (plan.kind === 'world_map') return '🗺 前往'
  return '🧭 位置'
})
function goTrackedQuest() {
  const q = trackedQuest.value
  const plan = trackedQuestNav.value
  if (!q || !plan) return
  if (plan.kind === 'here') {
    if (plan.runnable) {
      game.doTownQuest(q.id)
    } else {
      emit('openPlace')
    }
    return
  }
  if (plan.kind === 'walk') {
    game.walkSmoothToBuilding(plan.label, plan.route)
    if (plan.hint) game.flash(plan.hint, 3200)
    return
  }
  if (plan.kind === 'world_map') {
    emit('focusWorldNode', plan.locationId)
    return
  }
  game.blockedOnMap(plan.reason)
}
const promo = computed(() => promotionStatus(s.value))

// ---- 中卡：勢力聲望、買賣折扣、治安與世界地圖 ----
const factionLabel = computed(() => (loc.value.faction ? factionName(loc.value.faction) : '無所屬勢力'))
const rep = computed(() => reputationOf(s.value, loc.value.faction))
const band = computed(() => reputationBand(s.value))
const alert = computed(() => alertLevel(s.value))
const wanted = computed(() => isWanted(s.value, loc.value.faction))
const fmtPct = (n: number) => (n === 0 ? '平價' : `${n > 0 ? '+' : ''}${Math.round(n * 100)}%`)

// ---- 右卡：短休、長休與行動意向 ----
const pc = computed(() => s.value.party[0])
const rations = computed(() => s.value.inventory.find((i) => i.name === '乾糧')?.qty ?? 0)
const ambush = computed(() => ambushChance(s.value))
const shortHours = computed(() => gameRule(game.state, 'shortRestHours'))
const shortPreview = computed(() => shortRestPreview(s.value))
const shortTitle = computed(() => {
  const parts = [`短休 ${shortHours.value} 小時：${shortPreview.value.note}`]
  if (ambush.value) parts.push(`襲擊機率 ${Math.round(ambush.value * 100)}%`)
  if (pc.value) {
    const use = autoHitDice(pc.value)
    parts.push(`主角生命骰 d${hitDie(pc.value)} 剩 ${hitDiceLeft(pc.value)}/${pc.value.level}${use ? `（預計消耗 ${use} 顆）` : ''}`)
  }
  return parts.join('・')
})

const atDungeonFire = computed(() => isDungeonCampfire(s.value))
const restPlace = computed<RestPlace | null>(() => (
  isBarracksBed(s.value) ? 'barracks' : effectiveKind(cell.value) === 'inn' || cell.value.kind === 'bed'
    ? 'inn'
    : cell.value.kind === 'safe' && !atDungeonFire.value
      ? 'safe'
      : area.value.kind === 'home'
        ? 'home'
        : canCampHere(s.value)
          ? 'camp'
          : null
))
const restBlocked = computed(() => (restPlace.value ? longRestBlocked(s.value, restPlace.value) : null))
const wait = computed(() => longRestWait(s.value))
const longDisabled = computed(() => {
  if (!restPlace.value || restBlocked.value) return true
  if (restPlace.value === 'inn') return s.value.money_cc < innCost(s.value)
  if (restPlace.value === 'safe' || restPlace.value === 'camp') return rations.value < s.value.party.length
  return false
})
const longLabel = computed(() => {
  if (restPlace.value === 'home') return '在家長休'
  if (restPlace.value === 'camp') return '紮營長休'
  return '長休'
})
const longSub = computed(() => {
  if (atDungeonFire.value) return '僅限短休'
  if (!restPlace.value) return '不在旅店'
  if (restPlace.value === 'inn') return formatMoney(innCost(s.value))
  if (restPlace.value === 'home' || restPlace.value === 'barracks') return '免費'
  return `乾糧×${s.value.party.length}`
})
const longTitle = computed(() => {
  if (atDungeonFire.value) return '地下城的篝火只能短休（安全不會被襲擊），長休請返回城鎮旅店、自家或在城外紮營'
  if (!restPlace.value) return '長休要在旅店或自家（有【星夜露宿】也可在城外紮營）'
  if (restBlocked.value) return restBlocked.value
  if (restPlace.value === 'inn' && s.value.money_cc < innCost(s.value)) return `旅店房費需 ${formatMoney(innCost(s.value))}，錢不夠`
  if ((restPlace.value === 'safe' || restPlace.value === 'camp') && rations.value < s.value.party.length) return `需要乾糧 ${s.value.party.length} 份（目前 ${rations.value} 份）`
  return `${longLabel.value}（回復全部生命與法術環）`
})
const hasFieldCast = computed(() => (s.value.party ?? []).some((m) => fieldAbilities(m).length > 0))

function doLongRest() {
  if (!restPlace.value || longDisabled.value) return
  void game.startCampLongRest(restPlace.value)
}
</script>

<template>
  <div class="dm-wrap" :class="{ collapsed }">
    <button
      v-if="collapsed"
      type="button"
      class="dm-restore"
      title="展開頂部桌屏（委託追蹤・聲望折扣・休整意向）"
      @click="emit('toggle')"
    >
      <GameIcon name="book" :size="13" />
      <span>展開 DM 桌屏</span>
    </button>

    <div v-else class="dm-screen">
      <!-- 左翼：當前委託與任務追蹤 -->
      <div class="wing left-wing">
        <div class="wing-head">
          <span>當前委託</span>
          <div v-if="trackList.length > 1" class="pager" role="group" aria-label="切換追蹤委託">
            <button type="button" class="pg-btn" title="上一條委託／任務" @click="game.cycleTrackedTask(-1)">‹</button>
            <span class="pg-num">{{ trackedIndex }}/{{ trackList.length }}</span>
            <button type="button" class="pg-btn" title="下一條委託／任務" @click="game.cycleTrackedTask(1)">›</button>
          </div>
        </div>
        <div class="wing-paper left-paper">
          <template v-if="tracked">
            <div class="q-tags">
              <span class="pill kind">{{ tracked.kind === 'quest' ? '委託' : '任務' }}</span>
              <span v-if="tracked.rank" class="pill rank">{{ tracked.rank }}</span>
              <span v-if="tracked.ready" class="pill ready">可交付</span>
              <span v-else-if="tracked.manual" class="pill pinned">追蹤中</span>
              <span v-else class="pill auto">自動</span>
            </div>
            <button
              type="button"
              class="q-title-btn"
              :title="`${tracked.title}（點擊打開冒險筆記）`"
              @click="emit('openNotebook')"
            >
              {{ tracked.title }}
            </button>
            <div class="q-meta">
              <span class="q-prog" :class="{ ready: tracked.ready }" :title="tracked.progress">{{ tracked.progress }}</span>
              <span class="q-where" :title="tracked.where">
                <GameIcon name="pin" :size="11" />{{ tracked.where }}
              </span>
              <span v-if="tracked.deadline" class="q-dl" :class="{ urgent: tracked.deadline.urgent }">
                <GameIcon name="hourglass" :size="10" />{{ tracked.deadline.text }}
              </span>
            </div>
            <div class="q-foot">
              <button
                v-if="trackedQuestNav"
                type="button"
                class="mini-link on"
                :title="trackedQuestNav.kind === 'here' ? '目前就在委託地點，立即執行或打開場所面板' : '自動尋路或指引前往委託地點'"
                @click="goTrackedQuest"
              >
                {{ trackedNavLabel }}
              </button>
              <button
                type="button"
                class="mini-link"
                :class="{ on: tracked.manual }"
                :title="tracked.manual ? '取消釘選（恢復自動優先）' : '釘選追蹤這條委託／任務'"
                @click="game.toggleTrackedTask(tracked.ref)"
              >
                <GameIcon name="target" :size="11" />{{ tracked.manual ? '已釘選' : '釘選' }}
              </button>
              <button type="button" class="mini-link notes-link" title="打開冒險筆記：所有委託、事件與線索" @click="emit('openNotebook')">
                <GameIcon name="notebook" :size="12" />全部筆記
              </button>
            </div>
          </template>
          <template v-else>
            <div class="q-empty">
              <b>尚無進行中委託</b>
              <span>{{ promo.rank }} 級冒險者・功績 {{ promo.merit }}</span>
              <small>可到公會委託板接取任務</small>
            </div>
            <button type="button" class="mini-gold full" @click="emit('openNotebook')">
              <GameIcon name="notebook" :size="12" />打開冒險筆記
            </button>
          </template>
        </div>
      </div>

      <!-- 中頁：勢力聲望、買賣折扣與世界地圖 -->
      <div class="wing center-wing">
        <div class="wing-head center-title">
          <span class="loc-head">{{ loc.name }}</span>
          <small v-if="regionName" class="loc-region">{{ regionName.slice(0, 4) }}</small>
        </div>
        <div class="wing-paper center-paper">
          <div class="faction-row" :title="loc.faction ? `${factionLabel} 聲望 ${rep}` : '此地不屬於任何勢力'">
            <span class="f-name"><GameIcon name="flag" :size="12" />{{ factionLabel }}</span>
            <strong v-if="loc.faction" class="f-rep" :class="{ pos: rep > 0, neg: rep < 0 }">
              聲望 {{ rep > 0 ? `+${rep}` : rep }}
            </strong>
          </div>

          <div class="trade-grid">
            <div class="trade-box" :title="`在此地向商店購買物品的價格修正：${fmtPct(band.buy)}`">
              <small>買入折扣</small>
              <b :class="{ good: band.buy < 0, bad: band.buy > 0 }">{{ fmtPct(band.buy) }}</b>
            </div>
            <div class="trade-box" :title="`在此地向商店出售物品的價格修正：${fmtPct(band.sell)}`">
              <small>賣出加成</small>
              <b :class="{ good: band.sell > 0, bad: band.sell < 0 }">{{ fmtPct(band.sell) }}</b>
            </div>
          </div>

          <div v-if="wanted" class="status-chip bad">
            <GameIcon name="siren" :size="11" />被通緝・城門需繳罰金
          </div>
          <div v-else-if="alert > 0" class="status-chip warn">
            <GameIcon name="siren" :size="11" />衛兵警戒 {{ alert }} / {{ securityRules.alert.max }}
          </div>
          <div v-else class="status-chip calm">
            <span v-if="loc.type !== 'dungeon'">魅氣・{{ charmName(charmLevel(loc.id)) }}</span>
            <span v-else>{{ area.name }}</span>
          </div>

          <button type="button" class="mini-gold full map-btn" @click="emit('openWorldMap')">
            <GameIcon name="map" :size="13" />開啟世界地圖
          </button>
        </div>
      </div>

      <!-- 右翼：短休、長休與行動意向 -->
      <div class="wing right-wing">
        <div class="wing-head">
          <span>休整與意向</span>
          <button type="button" class="fold-x" title="收起桌屏" @click="emit('toggle')">✕</button>
        </div>
        <div class="wing-paper right-paper">
          <div class="rest-btns">
            <button type="button" class="rest-btn" :title="shortTitle" @click="game.shortRest()">
              <span class="rb-top"><GameIcon name="mug" :size="12" /><b>短休</b></span>
              <small>{{ shortHours }}h<template v-if="ambush">・{{ Math.round(ambush * 100) }}%襲</template></small>
            </button>
            <button
              type="button"
              class="rest-btn primary"
              :class="{ 'tutorial-rest': restPlace === 'barracks' && !longDisabled }"
              :disabled="longDisabled"
              :aria-label="restPlace === 'barracks' && !longDisabled ? '教學：開始營房長休，進入營地' : undefined"
              :title="restPlace === 'barracks' && !longDisabled ? '教學：點此進入營地，與魯恩完成骰局後入睡' : longTitle"
              @click="doLongRest"
            >
              <span class="rb-top"><GameIcon name="moon" :size="12" /><b>{{ longLabel }}</b></span>
              <small>{{ restPlace === 'barracks' && !longDisabled ? '教學：點此休息' : longSub }}</small>
            </button>
          </div>

          <div class="rest-status">
            <span v-if="restBlocked && restPlace" class="rs-note warn" :title="restBlocked">{{ restBlocked }}</span>
            <span v-else-if="wait > 0" class="rs-note" :title="`還要 ${waitText(wait)} 才能再長休`">
              <GameIcon name="hourglass" :size="10" />{{ waitText(wait) }}後可長休
            </span>
            <span v-else-if="pc" class="rs-note" :title="`生命骰 d${hitDie(pc)} 剩餘 ${hitDiceLeft(pc)}/${pc.level}`">
              <GameIcon name="heart" :size="10" />生命骰 {{ hitDiceLeft(pc) }}/{{ pc.level }}
            </span>
            <button
              type="button"
              class="mini-link more-rest"
              :title="hasFieldCast ? '打開完整休整與戰外治療／護盾施法' : '打開完整休整設定（生命骰／長休互動）'"
              @click="emit('openRestMore')"
            >
              <GameIcon :name="hasFieldCast ? 'sparkles' : 'bed'" :size="11" />{{ hasFieldCast ? '施法/更多' : '詳情' }}
            </button>
          </div>

          <div class="intent-box">
            <label class="intent-lbl" for="dm-intent-input">
              <GameIcon name="edit" :size="11" />行動意向
            </label>
            <div class="intent-row">
              <input
                id="dm-intent-input"
                v-model="game.intent"
                type="text"
                class="intent-input"
                placeholder="帶入下次委託／旅途（選填）"
                aria-label="行動意向"
              />
              <button
                v-if="game.intent"
                type="button"
                class="intent-clear"
                title="清空行動意向"
                aria-label="清空行動意向"
                @click="game.intent = ''"
              >✕</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.rest-btn.tutorial-rest { outline: 3px solid #f4c65e; outline-offset: 2px; box-shadow: 0 0 14px #e6aa4b99; }
.rest-btn.tutorial-rest small { color: #f4c65e; font-weight: 700; }
.dm-wrap {
  display: flex;
  justify-content: center;
  perspective: 1100px;
  pointer-events: auto;
  z-index: 4;
}

.dm-restore {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 12px;
  border-radius: 999px;
  background: linear-gradient(180deg, #4b1d17, #2b0f0c);
  border: 1px solid #c99a45;
  color: #f4d898;
  font-size: 0.74rem;
  cursor: pointer;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.55);
}

.dm-screen {
  display: flex;
  align-items: flex-end;
  justify-content: center;
  gap: 3px;
  transform-style: preserve-3d;
  filter: drop-shadow(0 18px 22px rgba(0, 0, 0, 0.72));
}

.wing {
  display: flex;
  flex-direction: column;
  padding: 5px;
  background:
    repeating-linear-gradient(45deg, rgba(255, 206, 118, 0.04) 0 4px, transparent 4px 10px),
    linear-gradient(180deg, #561d17 0%, #38110d 55%, #260b08 100%);
  border: 2px solid #b88b42;
  border-radius: 4px;
  box-shadow:
    inset 0 0 0 1px rgba(255, 224, 152, 0.35),
    inset 0 0 12px rgba(0, 0, 0, 0.55);
}

.left-wing {
  width: 196px;
  height: 170px;
  transform: rotateY(15deg) translateZ(-4px);
  transform-origin: right center;
}
.center-wing {
  width: 210px;
  height: 182px;
  z-index: 2;
}
.right-wing {
  width: 204px;
  height: 170px;
  transform: rotateY(-15deg) translateZ(-4px);
  transform-origin: left center;
}

.wing-head {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  position: relative;
  padding: 1px 4px 4px;
  font-size: 0.84rem;
  font-weight: 800;
  letter-spacing: 0.1em;
  color: #f3d085;
  text-shadow: 0 1px 2px #000;
  white-space: nowrap;
}
.center-title {
  font-size: 0.9rem;
  letter-spacing: 0.08em;
}
.loc-head {
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 132px;
}
.loc-region {
  font-size: 0.64rem;
  font-weight: 700;
  letter-spacing: 0.02em;
  padding: 1px 5px;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.35);
  border: 1px solid rgba(243, 208, 133, 0.35);
  color: #e8cb8e;
}

.pager {
  position: absolute;
  right: 0;
  top: 0;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-size: 0.64rem;
  font-weight: 700;
  letter-spacing: 0;
}
.pg-btn {
  width: 16px;
  height: 16px;
  padding: 0;
  min-height: 0;
  border-radius: 3px;
  border: 1px solid rgba(243, 208, 133, 0.4);
  background: rgba(0, 0, 0, 0.28);
  color: #f3d085;
  font-size: 0.78rem;
  line-height: 1;
  cursor: pointer;
}
.pg-btn:hover { background: rgba(201, 154, 69, 0.32); }
.pg-num { color: #e8cf9d; font-variant-numeric: tabular-nums; }

.fold-x {
  position: absolute;
  right: 0;
  top: 0;
  width: 18px;
  height: 18px;
  padding: 0;
  min-height: 0;
  border: none;
  background: transparent;
  color: #c7a060;
  font-size: 0.72rem;
  cursor: pointer;
}
.fold-x:hover { color: #ffe39e; }

.wing-paper {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 7px 8px;
  border-radius: 2px;
  background: linear-gradient(175deg, #f3e6c8, #e0c999);
  border: 1px solid #96723c;
  color: #322114;
  font-size: 0.72rem;
}

/* ---- 左翼：委託追蹤 ---- */
.left-paper { gap: 4px; }
.q-tags {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: nowrap;
  overflow: hidden;
}
.pill {
  padding: 0 5px;
  border-radius: 3px;
  font-size: 0.62rem;
  font-weight: 700;
  line-height: 1.45;
  white-space: nowrap;
}
.pill.kind { background: rgba(86, 44, 18, 0.14); color: #5b3714; }
.pill.rank { background: #3b2413; color: #f6d791; }
.pill.ready { background: #2c6e3b; color: #eefbe9; margin-left: auto; }
.pill.pinned { background: #9b351f; color: #ffeed2; margin-left: auto; }
.pill.auto { background: rgba(112, 82, 42, 0.18); color: #664827; margin-left: auto; }

.q-title-btn {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  padding: 0;
  min-height: 0;
  border: none;
  background: transparent;
  color: #24140a;
  font-size: 0.76rem;
  font-weight: 800;
  line-height: 1.3;
  text-align: left;
  cursor: pointer;
}
.q-title-btn:hover { color: #8c2c16; }

.q-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.q-prog {
  font-size: 0.68rem;
  font-weight: 700;
  color: #5c3a17;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.q-prog.ready { color: #226430; }
.q-where {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 0.64rem;
  color: #6b4e2f;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.q-dl {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 0.62rem;
  color: #7c5627;
}
.q-dl.urgent { color: #a3261c; font-weight: 700; }

.q-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  padding-top: 3px;
  border-top: 1px dashed rgba(120, 86, 40, 0.35);
}
.mini-link {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 5px;
  min-height: 0;
  border-radius: 3px;
  border: 1px solid rgba(132, 92, 40, 0.35);
  background: rgba(255, 250, 236, 0.55);
  color: #53361a;
  font-size: 0.63rem;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
}
.mini-link:hover { border-color: #8c2c16; color: #8c2c16; }
.mini-link.on {
  border-color: #9b351f;
  background: rgba(155, 53, 31, 0.14);
  color: #8b2714;
}
/* 「全部筆記」：這一格是整張委託卡唯一的出口，做成亮眼的金紅緞面按鈕 */
.notes-link {
  border-color: #b8862f;
  background: linear-gradient(180deg, #f6d98a 0%, #e0ab4a 52%, #c4842c 100%);
  color: #3a230c;
  font-weight: 800;
  letter-spacing: 0.03em;
  box-shadow: 0 1px 0 rgba(255, 246, 214, 0.65) inset, 0 0 0 1px rgba(90, 56, 12, 0.22), 0 1px 4px rgba(0, 0, 0, 0.28);
}
.notes-link:hover {
  border-color: #8c2c16;
  background: linear-gradient(180deg, #ffe9a6 0%, #eebd5c 52%, #cf8d2f 100%);
  color: #4a1f0c;
  box-shadow: 0 1px 0 rgba(255, 250, 226, 0.8) inset, 0 0 0 1px rgba(140, 44, 22, 0.3), 0 0 10px rgba(224, 171, 74, 0.5);
}
.notes-link:active { transform: translateY(0.5px); }

.q-empty {
  flex: 1;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  gap: 3px;
  text-align: center;
  color: #5d4125;
}
.q-empty b { font-size: 0.76rem; color: #362210; }
.q-empty span { font-size: 0.68rem; font-weight: 700; color: #7a4c18; }
.q-empty small { font-size: 0.62rem; color: #785b3b; }

/* ---- 中頁：勢力聲望、折扣與世界地圖 ---- */
.center-paper {
  gap: 5px;
}
.faction-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  padding: 3px 6px;
  border-radius: 3px;
  background: rgba(88, 56, 22, 0.1);
  border: 1px solid rgba(140, 98, 42, 0.3);
}
.f-name {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-weight: 700;
  font-size: 0.7rem;
  color: #3a2310;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.f-rep {
  font-size: 0.7rem;
  white-space: nowrap;
  color: #4f371d;
  font-variant-numeric: tabular-nums;
}
.f-rep.pos { color: #20622f; }
.f-rep.neg { color: #a1251b; }

.trade-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 5px;
}
.trade-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
  padding: 4px 4px;
  border-radius: 4px;
  background: linear-gradient(180deg, #fcf4de, #e7d4ab);
  border: 1px solid #ae8a4d;
  text-align: center;
}
.trade-box small {
  font-size: 0.61rem;
  color: #6d4f2e;
}
.trade-box b {
  font-size: 0.76rem;
  color: #3c2612;
  font-variant-numeric: tabular-nums;
}
.trade-box b.good { color: #1f652e; }
.trade-box b.bad { color: #a5271c; }

.status-chip {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 2px 6px;
  border-radius: 3px;
  font-size: 0.65rem;
  font-weight: 700;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.status-chip.calm {
  background: rgba(114, 78, 34, 0.12);
  color: #5b3f22;
}
.status-chip.warn {
  background: rgba(196, 114, 22, 0.2);
  border: 1px solid rgba(180, 96, 16, 0.45);
  color: #8a4408;
}
.status-chip.bad {
  background: rgba(176, 36, 26, 0.18);
  border: 1px solid rgba(176, 36, 26, 0.48);
  color: #8f1d14;
}

.mini-gold {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 4px 8px;
  min-height: 0;
  border-radius: 3px;
  border: 1px solid #9c7436;
  background: linear-gradient(180deg, #fdf3d8, #e4cb96);
  color: #3f2710;
  font-size: 0.72rem;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
}
.mini-gold.full { width: 100%; }
.mini-gold:hover {
  border-color: #7c2c16;
  color: #7c2c16;
}
.map-btn {
  padding: 5px 8px;
  box-shadow: 0 1px 4px rgba(84, 52, 16, 0.22);
}

/* ---- 右翼：短休、長休與行動意向 ---- */
.right-paper { gap: 5px; }
.rest-btns {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 5px;
}
.rest-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
  padding: 5px 4px;
  min-height: 0;
  border-radius: 4px;
  border: 1px solid #9c7436;
  background: linear-gradient(180deg, #fdf4dc, #e5cc98);
  color: #392310;
  cursor: pointer;
}
.rest-btn:hover:not(:disabled) {
  border-color: #7c2c16;
  color: #7c2c16;
}
.rest-btn.primary:not(:disabled) {
  border-color: #8a3222;
  background: linear-gradient(180deg, #b83d29, #7d2215);
  color: #fcebd0;
  box-shadow: 0 2px 5px rgba(96, 20, 12, 0.35);
}
.rest-btn.primary:not(:disabled) small { color: #f6d5a3; }
.rest-btn:disabled {
  opacity: 0.52;
  cursor: not-allowed;
}
.rb-top {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 0.72rem;
  white-space: nowrap;
}
.rest-btn small {
  font-size: 0.6rem;
  color: #6d4f2e;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}

.rest-status {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  min-width: 0;
}
.rs-note {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 0.62rem;
  color: #654728;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
.rs-note.warn { color: #9c2b1e; font-weight: 700; }
.more-rest { flex: none; }

.intent-box {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-top: 3px;
  border-top: 1px dashed rgba(120, 86, 40, 0.35);
}
.intent-lbl {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 0.62rem;
  font-weight: 700;
  color: #6b4d2b;
}
.intent-row {
  position: relative;
  display: flex;
  align-items: center;
}
.intent-input {
  width: 100%;
  min-height: 0;
  padding: 3px 20px 3px 6px;
  border-radius: 3px;
  border: 1px solid #a88246;
  background: rgba(255, 252, 242, 0.85);
  color: #2b1a0c;
  font-size: 0.68rem;
  line-height: 1.35;
}
.intent-input::placeholder { color: #8c704c; }
.intent-input:focus {
  outline: none;
  border-color: #8a3222;
  background: #fffdf5;
}
.intent-clear {
  position: absolute;
  right: 3px;
  width: 15px;
  height: 15px;
  padding: 0;
  min-height: 0;
  border: none;
  background: transparent;
  color: #8c6a3e;
  font-size: 0.62rem;
  cursor: pointer;
}
.intent-clear:hover { color: #8a2618; }

@media (max-width: 1260px) {
  .left-wing { width: 174px; }
  .center-wing { width: 186px; }
  .right-wing { width: 180px; }
}
</style>

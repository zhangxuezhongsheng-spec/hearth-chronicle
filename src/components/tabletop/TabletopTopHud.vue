<script setup lang="ts">
import { computed } from 'vue'
import { className, companionRules, locationById, raceName } from '@/engine/data'
import { TALK_RANGE } from '@/engine/population'
import { currentStamina, maxStamina } from '@/engine/stamina'
import { formatTime } from '@/engine/state'
import { resolveAtmosphere } from '@/engine/atmosphere'
import { stateCalendar } from '@/engine/calendar'
import { resolveTrackedTask } from '@/engine/taskTracker'
import { carriedChildrenOf } from '@/engine/children'
import { isSpouse } from '@/engine/marriage'
import type { Character } from '@/engine/types'
import { useGame } from '@/stores/game'
import { usePartyControl } from '@/stores/partyControl'
import Avatar from '@/components/ui/Avatar.vue'
import GameIcon from '@/components/ui/GameIcon.vue'

defineProps<{
  crime: { text: string; title: string } | null
  eventCount: number
  blockingEvent: boolean
}>()

const emit = defineEmits<{
  openPeople: []
  openNotebook: []
  openRelations: []
  openEvents: []
  openMember: [memberId: string]
}>()

const game = useGame()
const partyCtrl = usePartyControl()
const s = computed(() => game.state!)
const loc = computed(() => locationById(s.value.location))
const party = computed(() => s.value.party ?? [])
const presentParty = computed(() => party.value.filter((m) => !m.status.includes('away')))
const hasTeammates = computed(() => presentParty.value.length > 1)
const activeLeader = computed(() => game.inCampMap ? (party.value.find((m) => m.isPlayer) ?? party.value[0] ?? null) : partyCtrl.leaderOf(party.value))
const isLeader = (m: Character) => activeLeader.value?.id === m.id

function selectLeader(m: Character) {
  if (isAway(m) || game.inCampMap) return
  partyCtrl.setLeader(m.isPlayer ? null : m.id)
}

const clock = computed(() => formatTime(s.value.time).split(' ').at(-1) ?? '08:00')
const calendar = computed(() => stateCalendar(s.value))
const atmosphere = computed(() => resolveAtmosphere(s.value, game.area))
const dayPhase = computed(() => atmosphere.value.phase)
const periodLabel = computed(() => atmosphere.value.phaseLabel)

const weatherLabel = computed(() => {
  if (atmosphere.value.underground) return '幽暗'
  if (atmosphere.value.indoor) return '室內'
  return atmosphere.value.weatherLabel
})
const weatherIcon = computed(() => {
  if (atmosphere.value.underground || atmosphere.value.indoor) return ''
  return atmosphere.value.weatherIcon
})

/** 目前正在追蹤的委託或特殊任務（與頂部桌屏左卡、冒險筆記共用同一套追蹤狀態） */
const districtName = computed(() => {
  const area = game.area
  const pos = game.state?.position
  if (area.key !== 'dawnlight/gate' || pos?.area !== area.key) return area.name
  const { x, y } = pos
  const district = y <= 2 && x >= 13 && x <= 18 ? '王城門前'
    : y <= 6 ? (x >= 21 ? '學院區' : x >= 17 ? '北道貴族街' : '北道街區')
    : y <= 12 && x >= 13 && x <= 18 ? '晨曦聖殿'
    : y <= 17 ? (x < 12 ? '西鐘樓街' : x > 19 ? '東公會街' : '日輪廣場')
    : y >= 29 ? '南門區' : x < 12 ? '西工坊街' : x > 19 ? '東坊' : '南門商街'
  return area.name + '・' + district
})
const trackedQuest = computed(() => {
  void s.value.time.minute
  void s.value.flags
  return resolveTrackedTask(s.value)
})
const trackedReady = computed(() => !!trackedQuest.value?.ready)

const nearCount = computed(() => game.here.filter((p) => p.dist <= TALK_RANGE).length)
const knownCount = computed(() => Object.keys(s.value.relationships ?? {}).length)

const pct = (cur: number, max: number) => `${max > 0 ? Math.max(0, Math.min(100, (cur / max) * 100)) : 0}%`

function hpOf(m: Character): { hp: number; maxHp: number; tempHp: number } {
  const fighter = s.value.combat?.combatants.find((c) => c.side === 'party' && c.id === m.id)
  if (fighter) return { hp: fighter.hp, maxHp: fighter.maxHp, tempHp: fighter.tempHp ?? 0 }
  return { hp: m.hp, maxHp: m.maxHp, tempHp: m.tempHp ?? 0 }
}

const hpPct = (m: Character) => {
  const { hp, maxHp } = hpOf(m)
  return pct(hp, maxHp)
}

const staminaPct = (m: Character) => pct(currentStamina(m), maxStamina(m))

const isAway = (m: Character) => m.status.includes('away')
const isLowHp = (m: Character) => {
  const { hp, maxHp } = hpOf(m)
  return maxHp > 0 && hp / maxHp <= 0.35
}
const canLevelUp = (m: Character) => !!(m.pendingAbilityChoices?.length || m.attrPoints > 0)

const carriedOf = (m: Character) => carriedChildrenOf(s.value, m.id)
const spouseOf = (m: Character) => !m.isPlayer && isSpouse(s.value, m.id)

function memberRole(m: Character): string {
  if (isAway(m)) return '暫離'
  if (carriedOf(m).length) return '🤱 抱娃・休戰'
  if (spouseOf(m)) return '💍 配偶'
  if (m.isPlayer) return '你'
  return className(m.class)
}

function roleClass(m: Character): string {
  if (isAway(m)) return 'away-tag'
  if (carriedOf(m).length) return 'baby-tag'
  if (spouseOf(m)) return 'spouse-tag'
  if (m.isPlayer) return 'self-tag'
  return ''
}

function memberTitle(m: Character): string {
  const { hp, maxHp, tempHp } = hpOf(m)
  const bond = !m.isPlayer && m.bond ? `・${companionRules.bonds[m.bond] ?? m.bond}` : ''
  const parts = [
    `${m.name}（${raceName(m.race)}・${className(m.class)}・Lv.${m.level}${bond}）`,
    `生命 ${hp}/${maxHp}${tempHp ? ` +${tempHp}` : ''}`,
    `體力 ${currentStamina(m)}/${maxStamina(m)}`,
  ]
  if (spouseOf(m)) parts.push('💍 配偶')
  const babies = carriedOf(m)
  if (babies.length) parts.push(`🤱 懷抱「${babies.map((b) => b.name).join('、')}」（無法參與戰鬥）`)
  if (isAway(m)) parts.push('暫時離隊')
  if (canLevelUp(m)) parts.push('可升級')
  return `${parts.join('｜')} — 點擊查看角色詳情`
}
</script>

<template>
  <aside class="top-hud">
    <!-- 左上角星象時鐘膠囊（含即時時鐘暫停／繼續按鈕，支援空白鍵切換） -->
    <div class="clock-card" :class="{ paused: game.worldPaused }">
      <div class="dial" :class="dayPhase" :title="`${periodLabel}・${weatherLabel}`">
        <svg viewBox="0 0 64 64" class="dial-svg" aria-hidden="true">
          <defs>
            <radialGradient id="skyDay" cx="50%" cy="35%" r="65%">
              <stop offset="0%" stop-color="#6cb4e8" />
              <stop offset="60%" stop-color="#2c5f96" />
              <stop offset="100%" stop-color="#172c4d" />
            </radialGradient>
            <radialGradient id="skyDusk" cx="50%" cy="62%" r="68%">
              <stop offset="0%" stop-color="#ffbb6c" />
              <stop offset="48%" stop-color="#c9563c" />
              <stop offset="100%" stop-color="#3a1d3e" />
            </radialGradient>
            <radialGradient id="skyNight" cx="50%" cy="35%" r="65%">
              <stop offset="0%" stop-color="#2a3560" />
              <stop offset="65%" stop-color="#131933" />
              <stop offset="100%" stop-color="#070a18" />
            </radialGradient>
          </defs>
          <circle
            cx="32"
            cy="32"
            r="29"
            :fill="dayPhase === 'morning' ? 'url(#skyDay)' : dayPhase === 'dusk' ? 'url(#skyDusk)' : 'url(#skyNight)'"
            stroke="#d4a652"
            stroke-width="2.5"
          />
          <circle cx="32" cy="32" r="25" fill="none" stroke="#f2d58b" stroke-opacity="0.45" stroke-width="1" stroke-dasharray="2 3" />
          <!-- 早上／傍晚／晚上三段天象圖騰 -->
          <template v-if="dayPhase === 'morning'">
            <g stroke="#ffe082" stroke-width="1.6" stroke-linecap="round" opacity="0.85">
              <line x1="32" y1="8" x2="32" y2="14" />
              <line x1="32" y1="50" x2="32" y2="56" />
              <line x1="8" y1="32" x2="14" y2="32" />
              <line x1="50" y1="32" x2="56" y2="32" />
              <line x1="15" y1="15" x2="19" y2="19" />
              <line x1="45" y1="45" x2="49" y2="49" />
              <line x1="49" y1="15" x2="45" y2="19" />
              <line x1="19" y1="45" x2="15" y2="49" />
            </g>
            <circle cx="32" cy="32" r="10" fill="#ffd66b" stroke="#fff3c4" stroke-width="1.5" />
          </template>
          <template v-else-if="dayPhase === 'dusk'">
            <g stroke="#ffd18a" stroke-width="1.5" stroke-linecap="round" opacity="0.8">
              <line x1="32" y1="13" x2="32" y2="18" />
              <line x1="18" y1="21" x2="22" y2="24" />
              <line x1="46" y1="21" x2="42" y2="24" />
            </g>
            <path d="M21 38a11 11 0 0 1 22 0z" fill="#ff9e4a" stroke="#ffe0a6" stroke-width="1.3" />
            <line x1="12" y1="38.5" x2="52" y2="38.5" stroke="#ffcf8c" stroke-width="1.6" stroke-linecap="round" opacity="0.85" />
            <line x1="18" y1="43" x2="46" y2="43" stroke="#ffae6d" stroke-width="1.2" stroke-linecap="round" opacity="0.65" />
          </template>
          <template v-else>
            <circle cx="20" cy="18" r="1.4" fill="#ffe7a3" />
            <circle cx="46" cy="20" r="1.2" fill="#d8e8ff" />
            <circle cx="43" cy="44" r="1.4" fill="#ffe7a3" />
            <circle cx="19" cy="42" r="1" fill="#d8e8ff" />
            <path d="M36 20a12 12 0 1 0 9 19 10 10 0 1 1-9-19z" fill="#f3d98c" />
          </template>
          <!-- 底部暗金指針底座 -->
          <path d="M18 52 Q32 45 46 52" fill="none" stroke="#c89a45" stroke-width="2" />
        </svg>
      </div>
      <div class="clock-meta">
        <div class="clock-time-row">
          <div class="clock-time">{{ clock }}</div>
          <div class="clock-controls">
            <button
              type="button"
              class="clock-speed-btn"
              :class="{ boosted: game.timeSpeed > 1 }"
              :title="`點擊切換時間加速倍率（目前 ${game.timeSpeed}×，基礎每秒跳動 1 次：1× / 2× / 4× / 8×）`"
              @click="game.cycleTimeSpeed()"
            >
              ⚡{{ game.timeSpeed }}×
            </button>
            <button
              type="button"
              class="clock-pause-btn"
              :class="{ paused: game.worldPaused }"
              :title="game.worldPaused ? '繼續時間流動（空白鍵 Space）' : '暫停世界與所有角色行動（空白鍵 Space）'"
              :aria-pressed="game.worldPaused"
              @click="game.toggleWorldPause()"
            >
              {{ game.worldPaused ? '▶' : '⏸' }}
            </button>
          </div>
        </div>
        <div class="clock-sub">
          <span>{{ periodLabel }}</span>
          <span class="dot">・</span>
          <span><template v-if="weatherIcon">{{ weatherIcon }} </template>{{ weatherLabel }}</span>
          <span v-if="game.worldPaused" class="paused-pill">已暫停</span>
          <span v-else-if="crime" class="crime-pill" :title="crime.title">{{ crime.text }}</span>
        </div>
        <div
          class="clock-date"
          role="button"
          tabindex="0"
          :title="`點擊翻閱本月《白鸛月報》｜${calendar.fullLabel}（總第 ${s.time.day} 天・${calendar.daysPerYear}天/年・${calendar.monthsPerYear}個月）｜${calendar.seasonDesc}`"
          @click="game.openNewspaper()"
          @keydown.enter.prevent="game.openNewspaper()"
          @keydown.space.prevent="game.openNewspaper()"
        >
          <span class="season-chip" :class="calendar.season">{{ calendar.seasonIcon }}{{ calendar.seasonShort }}</span>
          第{{ calendar.year }}年{{ calendar.month }}月{{ calendar.dayOfMonth }}日・{{ loc.name }}
        </div>
      </div>
    </div>

    <!-- 追蹤委託／待處理事件條 -->
    <div class="track-stack">
      <button v-if="eventCount" type="button" class="track-pill hot" :class="{ block: blockingEvent }" @click="emit('openEvents')">
        <GameIcon name="bell" :size="13" />
        <span>待處理事件</span>
        <b>{{ eventCount }} 件</b>
      </button>
      <button type="button" class="track-pill" :class="{ ready: trackedReady }" @click="emit('openNotebook')">
        <span class="track-k">{{ trackedQuest ? '在追' : '所在地' }}</span>
        <span class="track-v">{{ trackedQuest ? trackedQuest.title : districtName }}</span>
        <span v-if="trackedReady" class="track-badge">可交付</span>
      </button>
    </div>

    <!-- 左側隊伍成員名牌列（只顯示目前在隊伍中的成員） -->
    <div class="presence-list">
      <div class="party-stack" role="list" aria-label="隊伍成員">
        <div
          v-for="m in party"
          :key="m.id"
          role="listitem"
          class="nameplate-row"
          :class="{ leading: hasTeammates && isLeader(m) }"
        >
          <button
            type="button"
            class="nameplate"
            :class="{
              self: m.isPlayer,
              leading: hasTeammates && isLeader(m),
              away: isAway(m),
              low: !isAway(m) && isLowHp(m),
              down: hpOf(m).hp <= 0,
            }"
            :title="memberTitle(m)"
            @click="emit('openMember', m.id)"
          >
            <Avatar :id="m.id" :size="34" class="plate-av" />
            <span class="plate-body">
              <span class="plate-top">
                <span class="plate-name">{{ m.name }}</span>
                <span class="plate-lv">Lv.{{ m.level }}</span>
                <span v-if="canLevelUp(m)" class="plate-up" title="可升級">↑</span>
                <span class="plate-role" :class="roleClass(m)">{{ memberRole(m) }}</span>
              </span>
              <span class="plate-vitals">
                <span class="plate-meters" aria-hidden="true">
                  <span class="mini-bar hp"><i :style="{ width: hpPct(m) }" /></span>
                  <span class="mini-bar stamina"><i :style="{ width: staminaPct(m) }" /></span>
                </span>
                <span class="plate-hp">
                  {{ hpOf(m).hp }}/{{ hpOf(m).maxHp }}<em v-if="hpOf(m).tempHp" class="temp-hp">+{{ hpOf(m).tempHp }}</em>
                </span>
              </span>
            </span>
          </button>
          <button
            v-if="hasTeammates && !isAway(m) && !game.inCampMap"
            type="button"
            class="lead-pick-btn"
            :class="{ active: isLeader(m) }"
            :aria-pressed="isLeader(m)"
            :title="isLeader(m) ? `${m.name} 目前為地圖主控角色` : `將 ${m.name} 設為地圖主控角色`"
            @click.stop="selectLeader(m)"
          >
            {{ isLeader(m) ? '★' : '☆' }}
          </button>
        </div>
      </div>

      <!-- 8 人隊伍：營地備戰／普通人後勤快捷入口 -->
      <button
        type="button"
        class="camp-reserve-chip"
        :class="{ active: (s.campReserve?.length ?? 0) > 0 || game.inCampMap }"
        title="查看 8 人隊伍編組（4 出戰 + 4 長休營地備戰／普通人後勤）與每晚長休產出預覽"
        @click="game.openCampRosterDialog()"
      >
        <span>⛺ 營地後勤・備戰</span>
        <b>{{ (s.campReserve?.length ?? 0) }}/4</b>
      </button>

      <!-- 小隊地圖跟隨開關與主控快速輪換 -->
      <div v-if="hasTeammates && !game.inCampMap" class="party-march-bar" role="group" aria-label="小隊行進設定">
        <button
          type="button"
          class="march-btn"
          :class="{ on: partyCtrl.followEnabled }"
          :aria-pressed="partyCtrl.followEnabled"
          title="開啟或關閉小地圖與大世界中的隊友列隊跟隨（最多 3 人跟隨主控）"
          @click="partyCtrl.toggleFollow()"
        >
          <i class="march-dot" aria-hidden="true" />
          <span>跟隨 {{ partyCtrl.followEnabled ? '開' : '關' }}</span>
        </button>
        <button
          type="button"
          class="march-btn leader-cycle"
          :title="`目前主控：${activeLeader?.name ?? ''}（點擊輪換下一位隊員，或點隊員右側星標直接指定）`"
          @click="partyCtrl.cycleLeader(party)"
        >
          <span class="march-k">主控</span>
          <b class="march-v">{{ activeLeader?.name ?? '主角' }}</b>
        </button>
      </div>

      <!-- 相識錄／此區人數入口 -->
      <div class="presence-foot">
        <button type="button" class="roster-btn" @click="emit('openPeople')">
          <GameIcon name="users" :size="13" />
          <span>此區人物</span>
          <small>{{ nearCount ? `身邊 ${nearCount} / ` : '' }}共 {{ game.here.length }} 人</small>
        </button>
        <button type="button" class="roster-btn ghost-sub" title="開啟人際關係與相識錄" @click="emit('openRelations')">
          <GameIcon name="heart" :size="12" />
          <span>相識錄</span>
          <small>{{ knownCount }}</small>
        </button>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.top-hud {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 248px;
  pointer-events: auto;
}

.clock-card {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px 8px 8px;
  border-radius: 12px;
  background: linear-gradient(180deg, rgba(28, 22, 18, 0.92), rgba(16, 13, 12, 0.94));
  border: 1.5px solid #9c7a42;
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.65), inset 0 1px 0 rgba(255, 228, 168, 0.22);
  transition: border-color 0.18s ease, box-shadow 0.18s ease;
}
.clock-card.paused {
  border-color: #f0b84c;
  box-shadow: 0 0 14px rgba(240, 184, 76, 0.35), 0 8px 22px rgba(0, 0, 0, 0.65);
}
.clock-time-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.clock-controls {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.clock-speed-btn {
  flex: none;
  padding: 2px 6px;
  min-height: 0;
  border-radius: 6px;
  border: 1px solid rgba(212, 174, 102, 0.5);
  background: rgba(44, 34, 24, 0.86);
  color: #e8d5a6;
  font-size: 0.68rem;
  font-weight: 800;
  line-height: 1.35;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.14s ease, border-color 0.14s ease, box-shadow 0.14s ease;
}
.clock-speed-btn:hover {
  background: rgba(74, 54, 34, 0.95);
  border-color: #f0c975;
}
.clock-speed-btn.boosted {
  background: linear-gradient(180deg, #b87a1c 0%, #7d4c0e 100%);
  border-color: #ffe28c;
  color: #fff8de;
  box-shadow: 0 0 8px rgba(245, 190, 74, 0.55);
}
.season-chip {
  display: inline-flex;
  align-items: center;
  padding: 0 4px;
  margin-right: 4px;
  border-radius: 4px;
  font-size: 0.66rem;
  font-weight: 800;
  border: 1px solid rgba(212, 174, 102, 0.45);
  background: rgba(58, 44, 28, 0.85);
  color: #f6e6be;
}
.season-chip.spring { background: rgba(112, 58, 76, 0.78); border-color: rgba(246, 174, 198, 0.62); color: #ffe4ee; }
.season-chip.summer { background: rgba(42, 92, 62, 0.8); border-color: rgba(154, 224, 166, 0.58); color: #e2ffe8; }
.season-chip.autumn { background: rgba(126, 66, 26, 0.84); border-color: rgba(244, 184, 104, 0.66); color: #ffebd0; }
.season-chip.winter { background: rgba(42, 74, 114, 0.86); border-color: rgba(168, 214, 255, 0.72); color: #e8f5ff; }
.clock-pause-btn {
  flex: none;
  padding: 2px 7px;
  min-height: 0;
  border-radius: 6px;
  border: 1px solid rgba(212, 174, 102, 0.58);
  background: rgba(48, 36, 24, 0.88);
  color: #f4e2b8;
  font-size: 0.7rem;
  font-weight: 700;
  line-height: 1.35;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.14s ease, border-color 0.14s ease, transform 0.1s ease;
}
.clock-pause-btn:hover {
  background: rgba(74, 54, 34, 0.95);
  border-color: #f0c975;
}
.clock-pause-btn.paused {
  background: linear-gradient(180deg, #b87420 0%, #834b12 100%);
  border-color: #ffe08a;
  color: #fff8df;
  box-shadow: 0 0 8px rgba(240, 184, 76, 0.55);
}
.paused-pill {
  margin-left: auto;
  padding: 0 5px;
  border-radius: 3px;
  font-size: 0.66rem;
  font-weight: 700;
  background: rgba(188, 124, 28, 0.9);
  color: #fff6d6;
  border: 1px solid #ffd978;
}

.dial {
  width: 54px;
  height: 54px;
  flex: none;
  filter: drop-shadow(0 2px 6px rgba(0, 0, 0, 0.6));
}
.dial-svg { width: 100%; height: 100%; display: block; }

.clock-meta {
  min-width: 0;
  flex: 1;
}
.clock-time {
  font-size: 1.5rem;
  font-weight: 700;
  line-height: 1.05;
  letter-spacing: 0.06em;
  color: #f6e7c4;
  font-variant-numeric: tabular-nums;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.8);
}
.clock-sub {
  display: flex;
  align-items: center;
  gap: 3px;
  margin-top: 2px;
  font-size: 0.76rem;
  color: #d6c39c;
}
.clock-sub .dot { color: #c4984a; }
.clock-date {
  margin-top: 2px;
  font-size: 0.73rem;
  color: #a48e6a;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  cursor: pointer;
  transition: color 0.14s ease;
}
.clock-date:hover {
  color: #f3d79b;
}
.crime-pill {
  margin-left: auto;
  padding: 0 5px;
  border-radius: 3px;
  font-size: 0.68rem;
  background: rgba(180, 42, 34, 0.85);
  color: #ffe3d8;
  border: 1px solid #f07b6a;
}

.track-stack {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.track-pill {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 5px 10px;
  border-radius: 7px;
  background: linear-gradient(180deg, rgba(25, 20, 17, 0.9), rgba(14, 11, 10, 0.92));
  border: 1px solid #755b33;
  color: #e6d6b5;
  font-size: 0.78rem;
  text-align: left;
  cursor: pointer;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.5);
  transition: border-color 0.15s, transform 0.12s;
}
.track-pill:hover {
  border-color: #e4b862;
  transform: translateX(2px);
}
.track-pill.ready {
  border-color: #e6b852;
  box-shadow: 0 0 12px rgba(230, 184, 82, 0.28);
}
.track-pill.hot {
  border-color: #d85a48;
  background: linear-gradient(180deg, rgba(64, 22, 18, 0.94), rgba(38, 12, 10, 0.95));
  color: #ffd9ce;
}
.track-pill.hot.block {
  animation: pulse-hot 1.6s ease-in-out infinite;
}
@keyframes pulse-hot { 50% { box-shadow: 0 0 14px rgba(224, 86, 66, 0.6); } }
.track-k {
  flex: none;
  font-size: 0.7rem;
  color: #b79b6b;
}
.track-v {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  color: #f3e4c3;
}
.track-badge {
  flex: none;
  padding: 0 5px;
  border-radius: 3px;
  background: #d9a54a;
  color: #211408;
  font-size: 0.68rem;
  font-weight: 700;
}

.presence-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin-top: 2px;
}

.party-stack {
  display: flex;
  flex-direction: column;
  gap: 5px;
  max-height: clamp(140px, calc(100vh - 510px), 320px);
  overflow-y: auto;
  padding: 2px 4px 2px 1px;
  scrollbar-width: thin;
  scrollbar-color: rgba(201, 156, 78, 0.55) transparent;
}
.party-stack::-webkit-scrollbar {
  width: 4px;
}
.party-stack::-webkit-scrollbar-thumb {
  background: rgba(201, 156, 78, 0.55);
  border-radius: 999px;
}

.nameplate-row {
  display: flex;
  align-items: stretch;
  gap: 3px;
  min-width: 0;
}
.nameplate {
  display: flex;
  flex: 1;
  min-width: 0;
  align-items: center;
  gap: 0;
  padding: 0;
  border: none;
  background: none;
  cursor: pointer;
  text-align: left;
  transition: transform 0.14s ease, opacity 0.14s ease;
}
.nameplate:hover { transform: translateX(2px); }
.nameplate.away { opacity: 0.62; }
.nameplate.down .plate-av { filter: grayscale(0.8); }
.nameplate.leading:not(.self) .plate-av {
  border-color: #f4d27d !important;
  box-shadow: 0 0 10px rgba(244, 210, 125, 0.5) !important;
}
.nameplate.leading:not(.self) .plate-body {
  border-color: #deb45f;
  box-shadow: 0 4px 10px rgba(0, 0, 0, 0.52), inset 0 0 0 1px rgba(244, 210, 125, 0.25);
}

.lead-pick-btn {
  flex: none;
  width: 22px;
  margin: 2px 0;
  padding: 0;
  border-radius: 6px;
  border: 1px solid rgba(117, 91, 51, 0.72);
  background: linear-gradient(180deg, rgba(28, 22, 18, 0.88), rgba(16, 12, 10, 0.92));
  color: #8f7b58;
  font-size: 0.78rem;
  line-height: 1;
  display: grid;
  place-items: center;
  cursor: pointer;
  transition: border-color 0.14s ease, color 0.14s ease, background 0.14s ease, box-shadow 0.14s ease;
}
.lead-pick-btn:hover {
  border-color: #deb45f;
  color: #ffe399;
}
.lead-pick-btn.active {
  border-color: #f3cb6c;
  background: linear-gradient(180deg, rgba(168, 120, 38, 0.92), rgba(112, 74, 18, 0.96));
  color: #fff3c4;
  box-shadow: 0 0 8px rgba(243, 203, 108, 0.45);
}

.camp-reserve-chip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  padding: 5px 10px;
  border-radius: 8px;
  border: 1px solid rgba(132, 186, 152, 0.35);
  background: rgba(20, 34, 27, 0.78);
  color: #cdebd9;
  font-size: 11.5px;
  font-weight: 700;
  cursor: pointer;
  backdrop-filter: blur(5px);
  transition: border-color 0.16s, background 0.16s;
}
.camp-reserve-chip.active {
  border-color: rgba(110, 212, 158, 0.62);
  background: rgba(24, 52, 39, 0.86);
  color: #e2fff0;
}
.camp-reserve-chip:hover {
  border-color: #9df0c3;
  background: rgba(30, 68, 50, 0.92);
}
.camp-reserve-chip b {
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 999px;
  background: rgba(96, 206, 148, 0.22);
  color: #9ff5c7;
}
.party-march-bar {
  display: flex;
  gap: 5px;
  margin-top: 1px;
}
.march-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 8px;
  border-radius: 6px;
  background: linear-gradient(180deg, rgba(26, 20, 16, 0.92), rgba(15, 11, 9, 0.94));
  border: 1px solid #6b532e;
  color: #d6c5a3;
  font-size: 0.72rem;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 0.14s ease, color 0.14s ease, box-shadow 0.14s ease;
}
.march-btn:hover {
  border-color: #deb45f;
  color: #fff2cf;
}
.march-btn.on {
  border-color: rgba(126, 204, 134, 0.65);
  color: #e6f4e4;
}
.march-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #6c6258;
  flex: none;
}
.march-btn.on .march-dot {
  background: #6ee282;
  box-shadow: 0 0 6px rgba(110, 226, 130, 0.8);
}
.march-btn.leader-cycle {
  flex: 1;
  min-width: 0;
}
.march-k {
  color: #a89068;
  font-size: 0.68rem;
  flex: none;
}
.march-v {
  color: #f4d68c;
  font-weight: 700;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}

.plate-av {
  border-radius: 50% !important;
  border: 2px solid #c99c4e !important;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.7) !important;
  z-index: 2;
}
.nameplate.self .plate-av {
  border-color: #f4d27d !important;
  box-shadow: 0 0 10px rgba(244, 210, 125, 0.42) !important;
}
.nameplate.low .plate-av {
  border-color: #d95a4a !important;
}

.plate-body {
  display: flex;
  flex-direction: column;
  gap: 3px;
  flex: 1;
  min-width: 0;
  margin-left: -10px;
  padding: 5px 9px 5px 16px;
  border-radius: 0 7px 7px 0;
  background: linear-gradient(90deg, rgba(24, 19, 16, 0.94), rgba(34, 27, 21, 0.88));
  border: 1px solid #755b33;
  border-left: none;
  box-shadow: 0 4px 10px rgba(0, 0, 0, 0.5);
  color: #ede0c4;
  font-size: 0.78rem;
}
.nameplate.self .plate-body {
  background: linear-gradient(90deg, #ecdcb8, #dcc594);
  border-color: #9e7738;
  color: #2c1e12;
}
.nameplate.low:not(.self) .plate-body {
  border-color: rgba(214, 92, 74, 0.72);
}

.plate-top {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}
.plate-name {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-weight: 700;
  line-height: 1.15;
}
.plate-lv {
  flex: none;
  font-size: 0.68rem;
  font-weight: 700;
  color: #e4bf74;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.01em;
}
.nameplate.self .plate-lv {
  color: #744a16;
}
.plate-up {
  flex: none;
  font-size: 0.68rem;
  font-weight: 800;
  line-height: 1;
  color: #ffe07a;
  text-shadow: 0 0 6px rgba(255, 214, 92, 0.75);
}
.nameplate.self .plate-up {
  color: #a65c00;
  text-shadow: none;
}
.plate-role {
  flex: none;
  padding: 0 5px;
  border-radius: 3px;
  font-size: 0.64rem;
  line-height: 1.35;
  background: rgba(164, 122, 54, 0.25);
  border: 1px solid rgba(206, 162, 82, 0.55);
  color: #e6c278;
}
.plate-role.away-tag {
  background: rgba(118, 108, 96, 0.28);
  border-color: rgba(176, 162, 146, 0.45);
  color: #c8bcb0;
}
.plate-role.self-tag {
  background: #8a5a1e;
  border-color: #5b370d;
  color: #fdf0cf;
}
.plate-role.baby-tag {
  background: rgba(182, 92, 46, 0.36);
  border-color: rgba(242, 174, 108, 0.65);
  color: #ffe8c8;
}
.plate-role.spouse-tag {
  background: rgba(208, 150, 40, 0.34);
  border-color: rgba(246, 208, 114, 0.72);
  color: #ffefc2;
}

.plate-vitals {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.plate-meters {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1;
  min-width: 0;
}
.mini-bar {
  display: block;
  width: 100%;
  border-radius: 999px;
  overflow: hidden;
  background: rgba(0, 0, 0, 0.52);
  border: 1px solid rgba(255, 226, 168, 0.14);
}
.nameplate.self .mini-bar {
  background: rgba(74, 48, 22, 0.22);
  border-color: rgba(92, 60, 26, 0.28);
}
.mini-bar.hp {
  height: 5px;
}
.mini-bar.hp > i {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #a82c22, #e2574a);
  transition: width 0.25s ease;
}
.nameplate.low .mini-bar.hp > i {
  background: linear-gradient(90deg, #b8291e, #ff7052);
}
.nameplate.self .mini-bar.hp > i {
  background: linear-gradient(90deg, #98241b, #ce4237);
}
.mini-bar.stamina {
  height: 3px;
  border: none;
}
.mini-bar.stamina > i {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #2d7d47, #6bd088);
  transition: width 0.25s ease;
}
.nameplate.self .mini-bar.stamina > i {
  background: linear-gradient(90deg, #256e3d, #48a764);
}
.plate-hp {
  flex: none;
  font-size: 0.68rem;
  font-weight: 700;
  line-height: 1;
  color: #e4d4b4;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.nameplate.self .plate-hp {
  color: #4f3318;
}
.nameplate.low:not(.self) .plate-hp {
  color: #ffa392;
}
.nameplate.low.self .plate-hp {
  color: #a62117;
}
.temp-hp {
  margin-left: 1px;
  font-style: normal;
  color: #82d4f5;
}
.nameplate.self .temp-hp {
  color: #1f6686;
}

.presence-foot {
  display: flex;
  gap: 5px;
  margin-top: 2px;
}
.roster-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex: 1;
  padding: 5px 8px;
  border-radius: 6px;
  background: linear-gradient(180deg, rgba(28, 22, 18, 0.9), rgba(16, 12, 10, 0.92));
  border: 1px solid #6b532e;
  color: #dfd0b0;
  font-size: 0.74rem;
  cursor: pointer;
  white-space: nowrap;
}
.roster-btn:hover {
  border-color: #deb45f;
  color: #fff2cf;
}
.roster-btn small {
  margin-left: auto;
  color: #a89068;
  font-size: 0.68rem;
}
.roster-btn.ghost-sub {
  flex: 0 0 auto;
}
</style>


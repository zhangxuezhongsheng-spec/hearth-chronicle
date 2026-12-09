<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { apMaxFor, attrOf, combatBonuses, xpToNext } from '@/engine/character'
import { className, companionRules, conditionName, conditionTone, progression, raceName, statusDef } from '@/engine/data'
import { formatMoney } from '@/engine/money'
import { isNoncombatant } from '@/engine/party'
import { currentStamina, maxStamina, staminaCheckBonus, staminaXpMultiplier } from '@/engine/stamina'
import { useGame } from '@/stores/game'
import Avatar from '@/components/ui/Avatar.vue'
import GameIcon from '@/components/ui/GameIcon.vue'
import type { CharTab } from '@/components/party/memberInfo'

const props = defineProps<{
  moneyShown: number
}>()

const emit = defineEmits<{
  openCharacter: [memberId: string, tab: CharTab]
  openParty: []
}>()

const game = useGame()
const s = computed(() => game.state!)
const party = computed(() => s.value?.party ?? [])
const selectedId = ref<string>('pc')

watch(party, (list) => {
  if (!list.some((m) => m.id === selectedId.value)) {
    selectedId.value = list[0]?.id ?? 'pc'
  }
}, { immediate: true })

const member = computed(() => party.value.find((m) => m.id === selectedId.value) ?? party.value[0]!)
const fighter = computed(() => s.value?.combat?.combatants.find((c) => c.side === 'party' && c.id === member.value.id))

const hpNow = computed(() => fighter.value ? fighter.value.hp : member.value.hp)
const hpMax = computed(() => fighter.value ? fighter.value.maxHp : member.value.maxHp)
const tempHp = computed(() => fighter.value ? fighter.value.tempHp : (member.value.tempHp ?? 0))

const apNow = computed(() => fighter.value ? fighter.value.ap : apMaxFor(member.value.level, member.value.attrs))
const apMax = computed(() => fighter.value ? fighter.value.apMax : apMaxFor(member.value.level, member.value.attrs))

const drValue = computed(() => {
  if (fighter.value) return fighter.value.dr
  const raw = combatBonuses(member.value).dr as number | { total: number } | undefined
  return typeof raw === 'number' ? raw : (raw?.total ?? 0)
})

const canLevelUp = computed(() => !!(member.value.pendingAbilityChoices?.length || member.value.attrPoints > 0))

const guildRank = computed(() => (member.value.isPlayer ? (s.value?.guild?.rank ?? 'F') : ''))

const rankLabel = computed(() => {
  if (guildRank.value) return `${guildRank.value}級`
  return `Lv${member.value.level}`
})

const rankClass = computed(() => (guildRank.value ? `rank-${guildRank.value.toLowerCase()}` : 'rank-lv'))

const SEGMENTS = 14
const hpFilled = computed(() => Math.round((Math.max(0, hpNow.value) / Math.max(1, hpMax.value)) * SEGMENTS))
const staminaNow = computed(() => currentStamina(member.value))
const staminaMax = computed(() => maxStamina(member.value))
const staminaFilled = computed(() => Math.round((Math.max(0, staminaNow.value) / Math.max(1, staminaMax.value)) * SEGMENTS))
const staminaTitle = computed(() => {
  const check = staminaCheckBonus(member.value)
  const xp = Math.round((staminaXpMultiplier(member.value) - 1) * 100)
  return `體力 ${staminaNow.value} / ${staminaMax.value}（所有檢定 ${check >= 0 ? '+' : ''}${check}・經驗 ${xp >= 0 ? '+' : ''}${xp}%）`
})
const secondaryBar = computed(() => {
  if (fighter.value) {
    return {
      label: '行動',
      cur: apNow.value,
      max: apMax.value,
      filled: Math.round((Math.max(0, apNow.value) / Math.max(1, apMax.value)) * SEGMENTS),
    }
  }
  if (!isNoncombatant(member.value)) {
    const need = xpToNext(member.value.level)
    const cur = member.value.level >= progression.level.max ? need : member.value.xp
    return {
      label: '歷練',
      cur: member.value.xp,
      max: need,
      filled: member.value.level >= progression.level.max ? SEGMENTS : Math.round((Math.max(0, cur) / Math.max(1, need)) * SEGMENTS),
    }
  }
  return {
    label: '精力',
    cur: apNow.value,
    max: apMax.value,
    filled: SEGMENTS,
  }
})

const attrs = computed(() => [
  { key: 'str', label: '力', val: attrOf(member.value, 'str'), tone: 'str' },
  { key: 'dex', label: '敏', val: attrOf(member.value, 'dex'), tone: 'dex' },
  { key: 'int', label: '智', val: attrOf(member.value, 'int'), tone: 'int' },
  { key: 'fai', label: '信', val: attrOf(member.value, 'fai'), tone: 'fai' },
  { key: 'cha', label: '魅', val: attrOf(member.value, 'cha'), tone: 'cha' },
  { key: 'dr', label: '甲', val: drValue.value, tone: 'dr' },
])

/** 狀態說明：後台狀態表沒有統一的 desc 欄位，就從機制欄位拼出一句人話 */
function statusDesc(d: ReturnType<typeof statusDef>): string {
  const bits: string[] = [d.kind === 'buff' ? '增益' : '負面狀態']
  if (d.dot) bits.push(`每回合 ${d.dot.dice} 點${d.dot.type}傷害`)
  if (d.hot) bits.push(`每回合回復 ${d.hot}`)
  if (d.charges != null) bits.push(`剩 ${d.charges} 次`)
  if (d.luck_on?.length || d.advantage?.length) bits.push('影響幸運判定')
  if (d.disadvantage?.length) bits.push('劣勢')
  if (d.control) bits.push('行動受限')
  if (d.no_climax) bits.push('慾望停在上限')
  if (d.no_cleanse) bits.push('無法淨化')
  if (d.struggle != null) bits.push(`掙脫 DC 調整 ${d.struggle}`)
  return bits.filter(Boolean).join('・')
}

const allStatuses = computed(() => {
  const list: { text: string; tone: string; title?: string }[] = []
  for (const c of member.value.status ?? []) {
    list.push({ text: conditionName(c), tone: conditionTone(c), title: companionRules.conditions[c]?.desc })
  }
  for (const st of fighter.value?.statuses ?? []) {
    const d = statusDef(st.id)
    list.push({ text: d.name, tone: d.kind === 'buff' ? 'good' : 'bad', title: statusDesc(d) })
  }
  return list
})

/** 卡片上只露前兩顆，剩下的收進懸浮窗（電腦滑鼠移上去、手機點一下都會展開完整清單與說明） */
const activeStatuses = computed(() => allStatuses.value.slice(0, 2))

const statusPop = ref(false)
let statusPopTimer: number | undefined
function openStatusPop() {
  window.clearTimeout(statusPopTimer)
  statusPop.value = true
}
function scheduleStatusPopClose() {
  window.clearTimeout(statusPopTimer)
  statusPopTimer = window.setTimeout(() => { statusPop.value = false }, 240)
}
function toggleStatusPop() {
  if (statusPop.value) statusPop.value = false
  else openStatusPop()
}
onBeforeUnmount(() => window.clearTimeout(statusPopTimer))
</script>

<template>
  <section class="hero-card parchment">
    <!-- 左上角豎排埃隆迪亞公會階級印章（F/E/D/C/B/A/S） -->
    <div class="rank-seal" :class="rankClass" :title="guildRank ? `冒險者公會階級：${guildRank} 級` : `等級 Lv.${member.level}`">
      {{ rankLabel }}
    </div>

    <!-- 卡片頂部：姓名、種族職業、隊友快切 -->
    <div class="hero-head">
      <button type="button" class="hero-title-btn" title="開啟完整角色檔案" @click="emit('openCharacter', member.id, 'stats')">
        <strong class="hero-name">{{ member.name }}</strong>
        <span class="hero-sub">{{ raceName(member.race) }}・{{ className(member.class) }}・Lv.{{ member.level }}</span>
      </button>

      <div class="hero-right">
        <button v-if="canLevelUp" type="button" class="lv-pill" @click="emit('openCharacter', member.id, 'abilities')">可升級</button>
        <div v-if="party.length > 1" class="party-dots" title="切換檢視隊員">
          <button
            v-for="m in party"
            :key="m.id"
            type="button"
            class="dot-btn"
            :class="{ on: m.id === member.id }"
            :title="`${m.name}（Lv.${m.level}）`"
            @click="selectedId = m.id"
          >
            <Avatar :id="m.id" :size="22" />
          </button>
        </div>
        <button v-else type="button" class="gear-shortcut" title="裝備與屬性" @click="emit('openCharacter', member.id, 'gear')">
          <GameIcon name="shield" :size="14" />
        </button>
      </div>
    </div>

    <!-- 分格生命條、體力條與歷練/行動條 -->
    <div class="bars">
      <div class="seg-row" :title="`生命 ${hpNow} / ${hpMax}${tempHp ? ` (+${tempHp} 護盾)` : ''}`">
        <span class="bar-label">生命</span>
        <div class="seg-track hp">
          <span v-for="n in SEGMENTS" :key="n" class="seg" :class="{ on: n <= hpFilled }" />
        </div>
        <span class="bar-val"><b>{{ hpNow }}</b>/{{ hpMax }}</span>
      </div>

      <div class="seg-row" :title="staminaTitle">
        <span class="bar-label">體力</span>
        <div class="seg-track stamina">
          <span v-for="n in SEGMENTS" :key="n" class="seg" :class="{ on: n <= staminaFilled }" />
        </div>
        <span class="bar-val"><b>{{ staminaNow }}</b>/{{ staminaMax }}</span>
      </div>

      <div class="seg-row" :title="`${secondaryBar.label} ${secondaryBar.cur} / ${secondaryBar.max}`">
        <span class="bar-label">{{ secondaryBar.label }}</span>
        <div class="seg-track xp">
          <span v-for="n in SEGMENTS" :key="n" class="seg" :class="{ on: n <= secondaryBar.filled }" />
        </div>
        <span class="bar-val"><b>{{ secondaryBar.cur }}</b>/{{ secondaryBar.max }}</span>
      </div>
    </div>

    <!-- 六大屬性古銅微章 -->
    <div class="attr-strip" @click="emit('openCharacter', member.id, 'stats')">
      <div v-for="a in attrs" :key="a.key" class="attr-pip" :class="a.tone">
        <span class="pip-k">{{ a.label }}</span>
        <b class="pip-v">{{ a.val }}</b>
      </div>
    </div>

    <!-- 最底行：持有金錢與狀態 -->
    <div class="hero-foot">
      <span class="coin-read" title="隊伍持有金錢">
        <GameIcon name="coins" :size="14" />
        <b>{{ formatMoney(props.moneyShown) }}</b>
      </span>
      <div
        class="status-pills"
        :class="{ open: statusPop, many: allStatuses.length > 2 }"
        @mouseenter="openStatusPop"
        @mouseleave="scheduleStatusPopClose"
        @click.stop="toggleStatusPop"
      >
        <span v-for="(st, i) in activeStatuses" :key="i" class="st-pill" :class="st.tone" :title="st.title">{{ st.text }}</span>
        <span v-if="!activeStatuses.length" class="st-pill ok">狀態良好</span>
        <span v-if="allStatuses.length > 2" class="st-pill more">+{{ allStatuses.length - 2 }}</span>

        <div v-if="statusPop" class="status-pop" @click.stop>
          <div class="pop-title">當前狀態 <b v-if="allStatuses.length">{{ allStatuses.length }}</b></div>
          <div v-if="!allStatuses.length" class="pop-row ok">
            <b>狀態良好</b>
            <i>沒有異常狀態，也沒有額外增益。</i>
          </div>
          <div v-for="(st, i) in allStatuses" :key="`p${i}`" class="pop-row" :class="st.tone">
            <b>{{ st.text }}</b>
            <i>{{ st.title || '（這個狀態沒有附加說明）' }}</i>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.hero-card {
  position: relative;
  width: 288px;
  padding: 9px 11px 8px 36px;
  border-radius: 6px;
  background:
    radial-gradient(circle at 20% 15%, rgba(255, 250, 232, 0.72), transparent 60%),
    linear-gradient(170deg, #f1e3c4 0%, #e4cfa2 58%, #d7bc87 100%);
  border: 2px solid #8c6632;
  box-shadow:
    0 10px 26px rgba(0, 0, 0, 0.72),
    inset 0 0 0 2px rgba(255, 246, 220, 0.55),
    inset 0 0 18px rgba(112, 74, 28, 0.28);
  color: #312114;
  pointer-events: auto;
}

.rank-seal {
  position: absolute;
  top: 8px;
  left: 6px;
  width: 24px;
  padding: 5px 0;
  border-radius: 4px;
  background: linear-gradient(180deg, #f4ece0, #d8ccb8);
  border: 1px solid #8a7860;
  box-shadow: 0 2px 5px rgba(0, 0, 0, 0.25);
  color: #4a3f32;
  font-size: 0.72rem;
  font-weight: 800;
  line-height: 1.15;
  text-align: center;
  writing-mode: vertical-rl;
  text-orientation: upright;
  display: flex;
  align-items: center;
  justify-content: center;
  letter-spacing: 0.08em;
}
.rank-seal.rank-f { background: linear-gradient(180deg, #ede6db, #d2c6b3); border-color: #8c7b65; color: #4f4438; }
.rank-seal.rank-e { background: linear-gradient(180deg, #dde4ea, #b6c2cc); border-color: #5e7285; color: #2a3b4c; }
.rank-seal.rank-d { background: linear-gradient(180deg, #f0d8be, #cfa478); border-color: #8a5a2d; color: #4d2d10; }
.rank-seal.rank-c { background: linear-gradient(180deg, #edf3f8, #c2d1de); border-color: #5e7894; color: #1f3954; }
.rank-seal.rank-b { background: linear-gradient(180deg, #fae8b2, #d4a644); border-color: #8f6315; color: #452a05; }
.rank-seal.rank-a { background: linear-gradient(180deg, #eadcf7, #bfa0df); border-color: #6b4394; color: #361857; }
.rank-seal.rank-s { background: linear-gradient(180deg, #f9d89c, #c9482e); border-color: #7a1c10; color: #fff4d6; text-shadow: 0 1px 2px #4a0e06; }

.hero-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 6px;
  border-bottom: 1px solid rgba(132, 96, 44, 0.35);
  padding-bottom: 5px;
}

.hero-title-btn {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  padding: 0;
  border: none;
  background: none;
  box-shadow: none;
  color: inherit;
  cursor: pointer;
  min-width: 0;
  text-align: left;
}
.hero-title-btn:hover .hero-name { color: #8c341a; }

.hero-name {
  font-size: 1.24rem;
  font-weight: 800;
  line-height: 1.1;
  color: #27180c;
  letter-spacing: 0.06em;
}
.hero-sub {
  margin-top: 2px;
  font-size: 0.74rem;
  color: #6b4e31;
}

.hero-right {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: none;
}
.lv-pill {
  padding: 1px 6px;
  border-radius: 3px;
  border: 1px solid #8c5a14;
  background: linear-gradient(180deg, #f3c962, #cf952e);
  color: #261405;
  font-size: 0.68rem;
  font-weight: 800;
  cursor: pointer;
  min-height: 0;
}
.party-dots {
  display: flex;
  gap: 3px;
}
.dot-btn {
  padding: 0;
  min-height: 0;
  border-radius: 50%;
  border: 1.5px solid #96723c;
  background: transparent;
  overflow: hidden;
  opacity: 0.62;
  cursor: pointer;
  transition: opacity 0.14s, transform 0.14s;
}
.dot-btn.on, .dot-btn:hover {
  opacity: 1;
  border-color: #9e381c;
  transform: scale(1.08);
}
.gear-shortcut {
  width: 24px;
  height: 24px;
  padding: 0;
  min-height: 0;
  display: grid;
  place-items: center;
  border-radius: 4px;
  border: 1px solid #9c7742;
  background: rgba(255, 248, 228, 0.7);
  color: #5b3b18;
  cursor: pointer;
}

.bars {
  display: grid;
  gap: 4px;
  margin-top: 6px;
}
.seg-row {
  display: grid;
  grid-template-columns: 32px minmax(0, 1fr) 56px;
  align-items: center;
  gap: 6px;
}
.bar-label {
  font-size: 0.74rem;
  font-weight: 700;
  color: #5d3f22;
}
.seg-track {
  display: grid;
  grid-template-columns: repeat(14, 1fr);
  gap: 2px;
  padding: 2px;
  border-radius: 3px;
  background: #3d2a1b;
  border: 1px solid #75532a;
}
.seg {
  height: 8px;
  border-radius: 1px;
  background: rgba(20, 14, 10, 0.55);
}
.seg-track.hp .seg.on {
  background: linear-gradient(180deg, #dc624c, #a42c1d);
  box-shadow: inset 0 1px 0 rgba(255, 200, 180, 0.4);
}
.seg-track.stamina .seg.on {
  background: linear-gradient(180deg, #83d498, #3f9b5c 55%, #216a3b);
  box-shadow: inset 0 1px 0 rgba(215, 255, 224, 0.45);
}
.seg-track.xp .seg.on {
  background: linear-gradient(180deg, #e7b85c, #b57e24);
  box-shadow: inset 0 1px 0 rgba(255, 245, 200, 0.45);
}
.bar-val {
  font-size: 0.75rem;
  color: #6b4f32;
  text-align: right;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.bar-val b {
  color: #2b1a0c;
}

.attr-strip {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 4px;
  margin-top: 8px;
  padding: 5px 4px;
  border-radius: 4px;
  background: rgba(122, 88, 42, 0.12);
  border: 1px solid rgba(140, 102, 48, 0.28);
  cursor: pointer;
}
.attr-strip:hover {
  background: rgba(122, 88, 42, 0.2);
}
.attr-pip {
  display: flex;
  flex-direction: column;
  align-items: center;
  line-height: 1.1;
}
.pip-k {
  font-size: 0.64rem;
  font-weight: 700;
  color: #6b4e2f;
}
.pip-v {
  margin-top: 2px;
  font-size: 0.88rem;
  font-weight: 800;
  color: #2a190c;
  font-variant-numeric: tabular-nums;
}
.attr-pip.str .pip-k { color: #8c2d1d; }
.attr-pip.dex .pip-k { color: #2b6440; }
.attr-pip.int .pip-k { color: #294c7a; }
.attr-pip.fai .pip-k { color: #7a5818; }
.attr-pip.cha .pip-k { color: #74346a; }
.attr-pip.dr .pip-k { color: #434954; }

.hero-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 7px;
  padding-top: 5px;
  border-top: 1px solid rgba(132, 96, 44, 0.3);
}
.coin-read {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 0.78rem;
  color: #825216;
  font-variant-numeric: tabular-nums;
}
.coin-read b { color: #472a0b; }

.status-pills {
  position: relative;
  display: flex;
  gap: 4px;
  flex-wrap: nowrap;
  overflow: visible;
  cursor: pointer;
}
.st-pill {
  padding: 1px 6px;
  border-radius: 3px;
  font-size: 0.68rem;
  background: rgba(255, 248, 226, 0.72);
  border: 1px solid rgba(154, 114, 52, 0.45);
  color: #5b4022;
  white-space: nowrap;
}
.st-pill.ok { color: #2f6632; border-color: rgba(68, 128, 72, 0.45); }
.st-pill.bad { color: #9c2b1d; border-color: rgba(178, 56, 42, 0.55); background: rgba(255, 228, 220, 0.85); }
.st-pill.good { color: #25642e; border-color: rgba(58, 138, 70, 0.55); background: rgba(228, 248, 228, 0.85); }
.st-pill.more { color: #6b4a1f; border-style: dashed; }

/* 狀態懸浮窗：桌機滑鼠移上去、手機點一下都展開完整 buff／debuff 清單與說明 */
.status-pop {
  position: absolute;
  right: 0;
  bottom: calc(100% + 8px);
  z-index: 40;
  width: 252px;
  max-height: 46vh;
  overflow-y: auto;
  padding: 8px 10px;
  border-radius: 6px;
  background: linear-gradient(170deg, #f6ead0 0%, #ecdcbb 60%, #dfcba3 100%);
  border: 2px solid #8c6632;
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.6), inset 0 0 0 1px rgba(255, 248, 226, 0.6);
  color: #312114;
  text-align: left;
  cursor: default;
}
.status-pop::after {
  content: '';
  position: absolute;
  right: 14px;
  bottom: -7px;
  width: 10px;
  height: 10px;
  background: #dfcba3;
  border-right: 2px solid #8c6632;
  border-bottom: 2px solid #8c6632;
  transform: rotate(45deg);
}
.pop-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 0.72rem;
  letter-spacing: 0.08em;
  color: #7a5626;
  border-bottom: 1px dashed rgba(140, 102, 50, 0.45);
  padding-bottom: 4px;
  margin-bottom: 5px;
}
.pop-title b {
  font-size: 0.66rem;
  padding: 0 5px;
  border-radius: 999px;
  background: #8c6632;
  color: #fff6e2;
}
.pop-row {
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 3px 0;
}
.pop-row + .pop-row { border-top: 1px dotted rgba(140, 102, 50, 0.28); }
.pop-row b { font-size: 0.78rem; color: #4a2f10; }
.pop-row i { font-size: 0.7rem; line-height: 1.35; font-style: normal; color: #6d5227; }
.pop-row.bad b { color: #9c2b1d; }
.pop-row.good b { color: #25642e; }
.pop-row.ok b { color: #2f6632; }
</style>

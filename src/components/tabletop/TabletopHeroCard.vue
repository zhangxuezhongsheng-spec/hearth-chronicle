<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { apMaxFor, attrOf, combatBonuses, xpToNext } from '@/engine/character'
import { evaluateNpcAge, evaluatePlayerAge, npcAgeTooltip } from '@/engine/age'
import { companionRules, conditionName, conditionTone, progression, raceName, statusDef } from '@/engine/data'
import { formatClassWithSubclass, needsSubclassChoice } from '@/engine/subclasses'
import { formatMoney } from '@/engine/money'
import { isNoncombatant } from '@/engine/party'
import { currentStamina, maxStamina, staminaCheckBonus, staminaXpMultiplier } from '@/engine/stamina'
import {
  checkNobilityPromotion,
  currentLocationFaction,
  factionLabelOf,
  highestPlayerNobility,
  NOBLE_TIER_MAP,
  playerNobleRank,
  supportsNobilityFaction,
  worldFameRankOf,
  worldFameScore,
} from '@/engine/nobility'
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
const canAwaken = computed(() => needsSubclassChoice(member.value))
const guildRank = computed(() => (member.value.isPlayer ? (s.value?.guild?.rank ?? 'F') : ''))
const rankBadgeText = computed(() => (guildRank.value ? `${guildRank.value}` : `L${member.value.level}`))
const rankClass = computed(() => (guildRank.value ? `rank-${guildRank.value.toLowerCase()}` : 'rank-lv'))

const memberAgeEval = computed(() => {
  const cur = s.value
  const m = member.value
  if (!cur || !m) return null
  return m.isPlayer ? evaluatePlayerAge(cur, m) : evaluateNpcAge(cur, m.id)
})
const memberAgeTitle = computed(() => (memberAgeEval.value ? npcAgeTooltip(memberAgeEval.value) : ''))

const heroNobilityBadge = computed(() => {
  const cur = s.value
  if (!cur || !member.value?.isPlayer) return null
  void cur.location
  void cur.reputation
  void cur.nobility
  void cur.money_cc
  void cur.worldFame
  const localFid = currentLocationFaction(cur)
  const localRank = localFid && supportsNobilityFaction(localFid) ? playerNobleRank(cur, localFid) : null
  const highest = highestPlayerNobility(cur)
  const fame = worldFameRankOf(cur)
  const famePts = worldFameScore(cur)
  const canPromo = localFid && supportsNobilityFaction(localFid) ? !!checkNobilityPromotion(cur, localFid)?.canPromote : false
  if (localRank && localFid) {
    const meta = NOBLE_TIER_MAP[localRank]
    return {
      icon: meta.icon,
      label: meta.label,
      color: meta.color,
      canPromo,
      title: `本國爵位：${factionLabelOf(localFid)}・${meta.label}｜世界名聲：${fame.title}（${famePts} 點）\n點擊開啟爵位與世界名聲面板`,
    }
  }
  if (highest) {
    return {
      icon: highest.meta.icon,
      label: highest.meta.label,
      color: highest.meta.color,
      canPromo,
      title: `最高爵位：${highest.factionName}・${highest.meta.label}｜世界名聲：${fame.title}（${famePts} 點）\n點擊開啟爵位與世界名聲面板`,
    }
  }
  return {
    icon: fame.icon,
    label: fame.title,
    color: fame.color,
    canPromo,
    title: `尚未受封爵位｜世界名聲：${fame.title}（${famePts} 點）\n點擊檢視授勳條件與世界名聲`,
  }
})

const clampPct = (cur: number, max: number) => `${Math.max(0, Math.min(100, (cur / Math.max(1, max)) * 100)).toFixed(1)}%`

const hpPct = computed(() => clampPct(hpNow.value, hpMax.value))
const isLowHp = computed(() => hpMax.value > 0 && hpNow.value / hpMax.value <= 0.32)
const tempHpPct = computed(() => (tempHp.value > 0 ? clampPct(tempHp.value, hpMax.value) : '0%'))

const staminaNow = computed(() => currentStamina(member.value))
const staminaMax = computed(() => maxStamina(member.value))
const staminaPct = computed(() => clampPct(staminaNow.value, staminaMax.value))
const staminaTitle = computed(() => {
  const check = staminaCheckBonus(member.value)
  const xp = Math.round((staminaXpMultiplier(member.value) - 1) * 100)
  return `體力 ${staminaNow.value} / ${staminaMax.value}（所有檢定 ${check >= 0 ? '+' : ''}${check}・經驗 ${xp >= 0 ? '+' : ''}${xp}%）`
})

const secondaryBar = computed(() => {
  if (fighter.value) {
    return {
      label: '行動',
      tone: 'ap',
      cur: apNow.value,
      max: apMax.value,
      pct: clampPct(apNow.value, apMax.value),
    }
  }
  if (!isNoncombatant(member.value)) {
    const need = xpToNext(member.value.level)
    const cur = member.value.level >= progression.level.max ? need : member.value.xp
    return {
      label: '歷練',
      tone: 'xp',
      cur: member.value.xp,
      max: need,
      pct: member.value.level >= progression.level.max ? '100%' : clampPct(cur, need),
    }
  }
  return {
    label: '精力',
    tone: 'xp',
    cur: apNow.value,
    max: apMax.value,
    pct: '100%',
  }
})

const attrs = computed(() => [
  { key: 'str', label: '力', full: '力量', val: attrOf(member.value, 'str'), tone: 'str' },
  { key: 'dex', label: '敏', full: '敏捷', val: attrOf(member.value, 'dex'), tone: 'dex' },
  { key: 'int', label: '智', full: '智力', val: attrOf(member.value, 'int'), tone: 'int' },
  { key: 'fai', label: '信', full: '信仰', val: attrOf(member.value, 'fai'), tone: 'fai' },
  { key: 'cha', label: '魅', full: '魅力', val: attrOf(member.value, 'cha'), tone: 'cha' },
  { key: 'dr', label: '甲', full: '護甲減傷', val: drValue.value, tone: 'dr' },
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
let statusPopOpenedAt = 0
function openStatusPop() {
  window.clearTimeout(statusPopTimer)
  if (!statusPop.value) statusPopOpenedAt = Date.now()
  statusPop.value = true
}
function scheduleStatusPopClose() {
  window.clearTimeout(statusPopTimer)
  statusPopTimer = window.setTimeout(() => { statusPop.value = false }, 240)
}
function toggleStatusPop() {
  if (statusPop.value && Date.now() - statusPopOpenedAt > 280) statusPop.value = false
  else openStatusPop()
}
onBeforeUnmount(() => window.clearTimeout(statusPopTimer))
</script>

<template>
  <section class="hero-card" :class="{ 'low-hp': isLowHp }" aria-label="角色狀態卡">
    <!-- 細緻四角鎏金飾點 -->
    <span class="corner tl" aria-hidden="true" />
    <span class="corner tr" aria-hidden="true" />
    <span class="corner bl" aria-hidden="true" />
    <span class="corner br" aria-hidden="true" />

    <!-- 1. 頂部身份區：鎏金圓頭像 + 公會階級小徽章 + 姓名職業 + 隊友快切 -->
    <div class="hero-head">
      <button
        type="button"
        class="hero-identity"
        title="點擊開啟完整角色檔案與裝備"
        @click="emit('openCharacter', member.id, 'stats')"
      >
        <div class="avatar-medallion">
          <Avatar :id="member.id" :size="36" class="medallion-img" />
          <span
            class="rank-crest"
            :class="rankClass"
            :title="guildRank ? `冒險者公會階級：${guildRank} 級` : `等級 Lv.${member.level}`"
          >
            {{ rankBadgeText }}
          </span>
        </div>
        <div class="identity-text">
          <div class="name-line">
            <strong class="hero-name">{{ member.name }}</strong>
            <span class="lv-tag">Lv.{{ member.level }}</span>
            <span
              v-if="heroNobilityBadge"
              role="button"
              tabindex="0"
              class="nob-pill"
              :class="{ promo: heroNobilityBadge.canPromo }"
              :style="{ '--nob-c': heroNobilityBadge.color }"
              :title="heroNobilityBadge.title"
              @click.stop="game.openNobilityPanel()"
              @keydown.enter.stop="game.openNobilityPanel()"
            >
              {{ heroNobilityBadge.icon }} {{ heroNobilityBadge.label }}
            </span>
          </div>
          <span class="hero-sub" :title="`${raceName(member.race)}・${formatClassWithSubclass(member)}${memberAgeTitle ? `\n${memberAgeTitle}` : ''}`">
            {{ raceName(member.race) }}・{{ formatClassWithSubclass(member) }}<template v-if="memberAgeEval">・{{ memberAgeEval.age }}歲</template>
          </span>
        </div>
      </button>

      <div class="hero-right">
        <button
          v-if="canAwaken"
          type="button"
          class="awaken-pill fx-loop"
          title="達 Lv.3 可免費覺醒 5E 子職業分支"
          @click="game.openSubclassDialog(member.id)"
        >
          ✨ 覺醒
        </button>
        <button
          v-if="canLevelUp"
          type="button"
          class="lv-up-pill"
          title="有待分配屬性或技能升級"
          @click="emit('openCharacter', member.id, 'abilities')"
        >
          ✦ 升級
        </button>
        <div v-if="party.length > 1" class="party-dots" title="切換檢視出戰隊員">
          <button
            v-for="m in party"
            :key="m.id"
            type="button"
            class="dot-btn"
            :class="{ on: m.id === member.id }"
            :title="`${m.name}（Lv.${m.level}）`"
            @click="selectedId = m.id"
          >
            <Avatar :id="m.id" :size="20" />
          </button>
        </div>
        <button
          v-else
          type="button"
          class="gear-shortcut"
          title="檢視裝備與屬性"
          @click="emit('openCharacter', member.id, 'gear')"
        >
          <GameIcon name="shield" :size="13" />
        </button>
      </div>
    </div>

    <!-- 2. 三條琉璃光感能量條（生命 / 體力 / 歷練或行動） -->
    <div class="vitals">
      <div class="vital-row" :title="`生命 ${hpNow} / ${hpMax}${tempHp ? ` (+${tempHp} 臨時護盾)` : ''}`">
        <span class="v-label hp">生命</span>
        <div class="v-track">
          <div class="v-fill hp" :class="{ low: isLowHp }" :style="{ width: hpPct }" />
          <div v-if="tempHp > 0" class="v-shield" :style="{ width: tempHpPct }" />
          <div class="v-ticks" aria-hidden="true" />
        </div>
        <span class="v-num">
          <b>{{ hpNow }}</b><small>/{{ hpMax }}</small><em v-if="tempHp > 0" class="shield-plus">+{{ tempHp }}</em>
        </span>
      </div>

      <div class="vital-row" :title="staminaTitle">
        <span class="v-label stm">體力</span>
        <div class="v-track">
          <div class="v-fill stm" :style="{ width: staminaPct }" />
          <div class="v-ticks" aria-hidden="true" />
        </div>
        <span class="v-num"><b>{{ staminaNow }}</b><small>/{{ staminaMax }}</small></span>
      </div>

      <div class="vital-row" :title="`${secondaryBar.label} ${secondaryBar.cur} / ${secondaryBar.max}`">
        <span class="v-label" :class="secondaryBar.tone">{{ secondaryBar.label }}</span>
        <div class="v-track">
          <div class="v-fill" :class="secondaryBar.tone" :style="{ width: secondaryBar.pct }" />
          <div class="v-ticks" aria-hidden="true" />
        </div>
        <span class="v-num"><b>{{ secondaryBar.cur }}</b><small>/{{ secondaryBar.max }}</small></span>
      </div>
    </div>

    <!-- 3. 六維核心屬性條（直觀等距，點擊開檔案） -->
    <button
      type="button"
      class="attr-strip"
      title="點擊檢視完整屬性、技能與裝備"
      @click="emit('openCharacter', member.id, 'stats')"
    >
      <div v-for="a in attrs" :key="a.key" class="attr-cell" :class="a.tone" :title="`${a.full}：${a.val}`">
        <span class="attr-k">{{ a.label }}</span>
        <b class="attr-v">{{ a.val }}</b>
      </div>
    </button>

    <!-- 4. 底欄：持有金錢與狀態膠囊 -->
    <div class="hero-foot">
      <span class="coin-read" title="隊伍持有金錢">
        <GameIcon name="coins" :size="13" />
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
/* 與全屏 HUD（星象時鐘／底欄托盤／日誌古籍）100% 統一的深胡桃木黑金磨砂玻璃紋章卡 */
.hero-card {
  position: relative;
  width: 286px;
  padding: 10px 12px 9px;
  border-radius: 12px;
  background:
    radial-gradient(ellipse at 14% 0%, rgba(212, 162, 82, 0.14), transparent 58%),
    linear-gradient(172deg, rgba(28, 21, 16, 0.95) 0%, rgba(19, 14, 11, 0.97) 58%, rgba(13, 10, 8, 0.98) 100%);
  border: 1px solid rgba(204, 158, 82, 0.52);
  box-shadow:
    0 12px 28px rgba(0, 0, 0, 0.68),
    inset 0 1px 0 rgba(255, 232, 178, 0.18),
    inset 0 0 0 1px rgba(255, 224, 160, 0.06);
  color: #efe1c4;
  pointer-events: auto;
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
}

.hero-card.low-hp {
  border-color: rgba(220, 92, 76, 0.72);
  box-shadow:
    0 12px 28px rgba(0, 0, 0, 0.68),
    0 0 18px rgba(214, 62, 48, 0.22),
    inset 0 1px 0 rgba(255, 198, 184, 0.2);
}

/* 極簡四角鎏金細角線 */
.corner {
  position: absolute;
  width: 7px;
  height: 7px;
  pointer-events: none;
  opacity: 0.72;
}
.corner.tl { top: 3px; left: 3px; border-top: 1.5px solid #e6be74; border-left: 1.5px solid #e6be74; border-top-left-radius: 3px; }
.corner.tr { top: 3px; right: 3px; border-top: 1.5px solid #e6be74; border-right: 1.5px solid #e6be74; border-top-right-radius: 3px; }
.corner.bl { bottom: 3px; left: 3px; border-bottom: 1.5px solid #e6be74; border-left: 1.5px solid #e6be74; border-bottom-left-radius: 3px; }
.corner.br { bottom: 3px; right: 3px; border-bottom: 1.5px solid #e6be74; border-right: 1.5px solid #e6be74; border-bottom-right-radius: 3px; }

/* 1. 頂部身份區 */
.hero-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 8px;
  padding-bottom: 8px;
  border-bottom: 1px solid rgba(204, 158, 82, 0.22);
}

.hero-identity {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 0;
  border: none;
  background: none;
  color: inherit;
  cursor: pointer;
  flex: 1 1 156px;
  min-width: 0;
  text-align: left;
}
.hero-identity:hover .hero-name {
  color: #ffd98a;
}

.avatar-medallion {
  position: relative;
  width: 38px;
  height: 38px;
  border-radius: 50%;
  padding: 1px;
  background: linear-gradient(145deg, #f3cf80, #9a6c2a 65%, #e2b862);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.55);
  flex: none;
  display: grid;
  place-items: center;
}
.medallion-img {
  border-radius: 50%;
  overflow: hidden;
  display: block;
}

/* 精巧盾徽式公會階級角標 */
.rank-crest {
  position: absolute;
  right: -4px;
  bottom: -3px;
  min-width: 17px;
  height: 17px;
  padding: 0 3px;
  border-radius: 5px;
  font-size: 0.62rem;
  font-weight: 900;
  line-height: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid rgba(255, 232, 180, 0.72);
  box-shadow: 0 2px 5px rgba(0, 0, 0, 0.75);
  letter-spacing: 0.02em;
}
.rank-crest.rank-f { background: linear-gradient(160deg, #5e554a, #373028); color: #efe3cf; }
.rank-crest.rank-e { background: linear-gradient(160deg, #4b6175, #293847); color: #e2effa; }
.rank-crest.rank-d { background: linear-gradient(160deg, #9a6738, #5c3718); color: #ffebd2; }
.rank-crest.rank-c { background: linear-gradient(160deg, #7590a8, #445a6e); color: #f4f9ff; }
.rank-crest.rank-b { background: linear-gradient(160deg, #e7bc55, #9c6f18); color: #2b1804; }
.rank-crest.rank-a { background: linear-gradient(160deg, #9666c7, #563182); color: #f6ebff; }
.rank-crest.rank-s { background: linear-gradient(160deg, #f3a652, #b82c22); color: #fff6de; }
.rank-crest.rank-lv { background: linear-gradient(160deg, #433425, #261d14); color: #edd49b; }

.identity-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 2px;
}
.name-line {
  display: flex;
  align-items: baseline;
  gap: 5px;
  min-width: 0;
}
.hero-name {
  font-size: 1.02rem;
  font-weight: 800;
  line-height: 1.1;
  color: #fbf0d8;
  letter-spacing: 0.04em;
  flex: 0 1 auto;
  min-width: min(3.2em, 100%);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  transition: color 0.16s ease;
}
.lv-tag {
  font-size: 0.66rem;
  font-weight: 700;
  color: #e6bf6e;
  font-variant-numeric: tabular-nums;
  flex: none;
}
.hero-sub {
  font-size: 0.71rem;
  color: #b8a07a;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.hero-right {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
  flex: 0 0 auto;
  max-width: 100%;
}
.awaken-pill {
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid #ffe394;
  background: linear-gradient(180deg, #f5cb62, #c48720);
  color: #241304;
  font-size: 0.64rem;
  font-weight: 900;
  cursor: pointer;
  box-shadow: 0 0 10px rgba(245, 203, 98, 0.55);
  animation: awakenGlow 1.8s ease-in-out infinite;
}
@keyframes awakenGlow {
  0%, 100% { filter: brightness(1); }
  50% { filter: brightness(1.18); }
}
.lv-up-pill {
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid #f6d57a;
  background: linear-gradient(180deg, #f5cb62, #c48720);
  color: #261404;
  font-size: 0.64rem;
  font-weight: 900;
  cursor: pointer;
  box-shadow: 0 0 10px rgba(245, 203, 98, 0.45);
}
.party-dots {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 3px;
}
.dot-btn {
  padding: 0;
  min-height: 0;
  border-radius: 50%;
  border: 1.5px solid rgba(196, 152, 76, 0.48);
  background: rgba(14, 10, 8, 0.8);
  overflow: hidden;
  opacity: 0.58;
  cursor: pointer;
  transition: opacity 0.14s, transform 0.14s, border-color 0.14s;
}
.dot-btn.on,
.dot-btn:hover {
  opacity: 1;
  border-color: #f3cd76;
  box-shadow: 0 0 7px rgba(243, 205, 118, 0.45);
  transform: scale(1.08);
}
.gear-shortcut {
  width: 26px;
  height: 26px;
  padding: 0;
  min-height: 0;
  display: grid;
  place-items: center;
  border-radius: 7px;
  border: 1px solid rgba(196, 152, 76, 0.45);
  background: rgba(255, 232, 178, 0.07);
  color: #e4c17a;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s;
}
.gear-shortcut:hover {
  background: rgba(255, 232, 178, 0.16);
  border-color: #f2cf7e;
}

/* 2. 三條琉璃光感能量條 */
.vitals {
  display: grid;
  gap: 6px;
  margin-top: 8px;
}
.vital-row {
  display: grid;
  grid-template-columns: 28px minmax(0, 1fr) 56px;
  align-items: center;
  gap: 7px;
}
.v-label {
  font-size: 0.7rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: #cab38a;
}
.v-label.hp { color: #f09d8d; }
.v-label.stm { color: #8adba3; }
.v-label.xp { color: #ebc675; }
.v-label.ap { color: #8ec9f5; }

.v-track {
  position: relative;
  height: 9px;
  border-radius: 999px;
  background: rgba(7, 5, 4, 0.78);
  border: 1px solid rgba(196, 152, 76, 0.28);
  box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.85);
  overflow: hidden;
}
.v-fill {
  position: absolute;
  inset: 0 auto 0 0;
  border-radius: 999px;
  transition: width 0.28s cubic-bezier(0.22, 1, 0.36, 1);
}
.v-fill::after {
  content: '';
  position: absolute;
  inset: 0 0 50% 0;
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.34), rgba(255, 255, 255, 0));
  border-radius: 999px 999px 0 0;
}
.v-fill.hp {
  background: linear-gradient(90deg, #9d231b 0%, #d64636 62%, #ef6b55 100%);
  box-shadow: 0 0 8px rgba(230, 82, 64, 0.45);
}
.v-fill.hp.low {
  background: linear-gradient(90deg, #8c1712 0%, #e03c2b 100%);
  animation: lowHpPulse 1.5s ease-in-out infinite;
}
.v-fill.stm {
  background: linear-gradient(90deg, #1d6d40 0%, #3ba665 62%, #68d48e 100%);
  box-shadow: 0 0 7px rgba(82, 200, 128, 0.32);
}
.v-fill.xp {
  background: linear-gradient(90deg, #966618 0%, #d49c35 65%, #f5cb66 100%);
  box-shadow: 0 0 7px rgba(235, 186, 78, 0.32);
}
.v-fill.ap {
  background: linear-gradient(90deg, #275b8c 0%, #4895d6 65%, #7ec3f7 100%);
}
.v-shield {
  position: absolute;
  inset: 0 auto 0 0;
  background: linear-gradient(90deg, rgba(255, 232, 150, 0.35), rgba(255, 244, 198, 0.65));
  border-right: 1px solid #fff3c4;
  pointer-events: none;
}
/* 細膩等分微刻度，兼顧平滑與分段直覺 */
.v-ticks {
  position: absolute;
  inset: 0;
  background-image: repeating-linear-gradient(
    90deg,
    transparent 0,
    transparent calc(20% - 1px),
    rgba(0, 0, 0, 0.28) calc(20% - 1px),
    rgba(0, 0, 0, 0.28) 20%
  );
  pointer-events: none;
}

.v-num {
  font-size: 0.72rem;
  text-align: right;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  color: #a48e6c;
}
.v-num b {
  color: #faf0d8;
  font-weight: 800;
}
.v-num small {
  font-size: 0.67rem;
  color: #9e8867;
}
.shield-plus {
  font-style: normal;
  color: #f7d978;
  font-size: 0.64rem;
  font-weight: 700;
  margin-left: 2px;
}

@keyframes lowHpPulse {
  0%, 100% { filter: brightness(1); }
  50% { filter: brightness(1.25); }
}

/* 3. 六維核心屬性條 */
.attr-strip {
  width: 100%;
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  margin-top: 8px;
  padding: 5px 2px;
  border-radius: 8px;
  background: rgba(8, 6, 5, 0.52);
  border: 1px solid rgba(196, 152, 76, 0.24);
  cursor: pointer;
  transition: border-color 0.16s ease, background 0.16s ease;
}
.attr-strip:hover {
  background: rgba(34, 24, 15, 0.72);
  border-color: rgba(232, 186, 102, 0.56);
}
.attr-cell {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  line-height: 1.08;
}
.attr-cell + .attr-cell::before {
  content: '';
  position: absolute;
  left: 0;
  top: 20%;
  bottom: 20%;
  width: 1px;
  background: rgba(204, 158, 82, 0.18);
}
.attr-k {
  font-size: 0.63rem;
  font-weight: 700;
  letter-spacing: 0.04em;
}
.attr-v {
  margin-top: 2px;
  font-size: 0.86rem;
  font-weight: 800;
  color: #faf0d8;
  font-variant-numeric: tabular-nums;
}
.attr-cell.str .attr-k { color: #eb8473; }
.attr-cell.dex .attr-k { color: #7ad498; }
.attr-cell.int .attr-k { color: #7eb8f0; }
.attr-cell.fai .attr-k { color: #e8c468; }
.attr-cell.cha .attr-k { color: #da8fd0; }
.attr-cell.dr .attr-k { color: #b5becb; }

/* 4. 底欄：持有金錢 + 狀態膠囊 */
.hero-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 8px;
  padding-top: 6px;
  border-top: 1px solid rgba(204, 158, 82, 0.2);
}
.coin-read {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 0.76rem;
  color: #e6ba5c;
  font-variant-numeric: tabular-nums;
}
.coin-read b {
  color: #fae19e;
  font-weight: 800;
}

.status-pills {
  position: relative;
  display: flex;
  gap: 4px;
  flex-wrap: nowrap;
  overflow: visible;
  cursor: pointer;
}
.st-pill {
  padding: 2px 7px;
  border-radius: 999px;
  font-size: 0.66rem;
  font-weight: 700;
  background: rgba(255, 232, 184, 0.09);
  border: 1px solid rgba(204, 158, 82, 0.36);
  color: #e5d2ab;
  white-space: nowrap;
}
.st-pill.ok {
  color: #8ee3a8;
  border-color: rgba(88, 198, 126, 0.42);
  background: rgba(24, 72, 46, 0.42);
}
.st-pill.good {
  color: #a2f2ba;
  border-color: rgba(102, 214, 142, 0.52);
  background: rgba(26, 86, 52, 0.5);
}
.st-pill.bad {
  color: #ffb3a6;
  border-color: rgba(226, 92, 76, 0.56);
  background: rgba(102, 28, 22, 0.54);
}
.st-pill.more {
  color: #ebd094;
  border-style: dashed;
}

/* 黑金統一風格狀態詳情懸浮窗 */
.status-pop {
  position: absolute;
  right: 0;
  bottom: calc(100% + 9px);
  z-index: 40;
  width: 256px;
  max-height: 46vh;
  overflow-y: auto;
  padding: 9px 11px;
  border-radius: 10px;
  background: linear-gradient(172deg, rgba(30, 22, 16, 0.97) 0%, rgba(18, 13, 10, 0.99) 100%);
  border: 1px solid rgba(212, 166, 86, 0.62);
  box-shadow: 0 14px 32px rgba(0, 0, 0, 0.72), inset 0 1px 0 rgba(255, 232, 180, 0.16);
  color: #f0e2c6;
  text-align: left;
  cursor: default;
}
.status-pop::after {
  content: '';
  position: absolute;
  right: 16px;
  bottom: -6px;
  width: 10px;
  height: 10px;
  background: #140f0b;
  border-right: 1px solid rgba(212, 166, 86, 0.62);
  border-bottom: 1px solid rgba(212, 166, 86, 0.62);
  transform: rotate(45deg);
}
.pop-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  color: #e4c27c;
  border-bottom: 1px dashed rgba(204, 158, 82, 0.34);
  padding-bottom: 5px;
  margin-bottom: 6px;
}
.pop-title b {
  font-size: 0.64rem;
  padding: 0 6px;
  border-radius: 999px;
  background: rgba(212, 166, 86, 0.26);
  color: #fce2a6;
}
.pop-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 4px 0;
}
.pop-row + .pop-row {
  border-top: 1px dotted rgba(204, 158, 82, 0.2);
}
.pop-row b {
  font-size: 0.76rem;
  color: #f6e7c8;
}
.pop-row i {
  font-size: 0.69rem;
  line-height: 1.38;
  font-style: normal;
  color: #b8a382;
}
.pop-row.bad b { color: #ff9c8e; }
.pop-row.good b { color: #8ee6aa; }
.pop-row.ok b { color: #8ee3a8; }

.nob-pill {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 0.64rem;
  font-weight: 800;
  color: var(--nob-c, #f3d284);
  background: rgba(212, 166, 86, 0.14);
  border: 1px solid rgba(212, 166, 86, 0.42);
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
  transition: transform 0.12s ease, background 0.12s ease, box-shadow 0.12s ease;
}
.nob-pill:hover {
  background: rgba(212, 166, 86, 0.28);
  box-shadow: 0 0 8px rgba(240, 198, 96, 0.35);
  transform: translateY(-1px);
}
.nob-pill.promo {
  border-color: #ffe078;
  box-shadow: 0 0 10px rgba(255, 214, 92, 0.45);
}
</style>

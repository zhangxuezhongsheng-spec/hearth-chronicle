<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useGame } from '@/stores/game'
import Avatar from '@/components/ui/Avatar.vue'
import { className, raceName } from '@/engine/data'
import { LIFE_SKILL_DEFS } from '@/engine/lifeSkills'
import {
  describeCampSkillBenefit,
  MAX_CAMP_RESERVE,
  MAX_COMBAT_PARTY,
  MAX_TOTAL_ROSTER,
  primaryCampSkillOf,
} from '@/engine/campRoster'
import type { Character } from '@/engine/types'

const game = useGame()
const open = computed(() => game.campRosterDialogOpen)
const state = computed(() => {
  void game.stepTick
  return game.state
})
const inCamp = computed(() => game.inCampMap)

const combatParty = computed(() => state.value?.party ?? [])
const campReserve = computed(() => state.value?.campReserve ?? [])
const totalCount = computed(() => combatParty.value.length + campReserve.value.length)
const combatCompanions = computed(() => combatParty.value.filter((m) => !m.isPlayer))

const swappingReserveId = ref<string | null>(null)
const notice = ref<string>('')
const noticeTone = ref<'ok' | 'err'>('ok')

watch(open, (v) => {
  if (!v) {
    swappingReserveId.value = null
    notice.value = ''
  }
})

function flash(msg: string, tone: 'ok' | 'err' = 'ok') {
  notice.value = msg
  noticeTone.value = tone
}

function skillMeta(member: Character) {
  const { skillId, level } = primaryCampSkillOf(member)
  const def = LIFE_SKILL_DEFS[skillId]
  const benefit = describeCampSkillBenefit(skillId, level)
  return {
    skillId,
    level,
    icon: def.icon,
    name: def.name,
    benefitTitle: benefit.title,
    benefit: benefit.desc,
  }
}

const nightlyPreviews = computed(() =>
  campReserve.value.map((m) => {
    const info = skillMeta(m)
    return {
      id: m.id,
      name: m.name,
      campOnly: !!m.campOnly,
      icon: info.icon,
      skillName: info.name,
      level: info.level,
      benefit: info.benefit,
    }
  }),
)

function moveToReserve(combatId: string) {
  const res = game.moveCombatToReserve(combatId)
  flash(res.ok ? '已將隊友調入長休營地備戰席' : (res.error || '調動失敗'), res.ok ? 'ok' : 'err')
  swappingReserveId.value = null
}

function moveToCombat(reserveId: string) {
  const res = game.moveReserveToCombat(reserveId)
  flash(res.ok ? '已將備戰冒險者調入出戰戰鬥隊' : (res.error || '調動失敗'), res.ok ? 'ok' : 'err')
  swappingReserveId.value = null
}

function startSwap(reserveId: string) {
  if (swappingReserveId.value === reserveId) {
    swappingReserveId.value = null
  } else {
    swappingReserveId.value = reserveId
  }
}

function confirmSwap(combatId: string) {
  if (!swappingReserveId.value) return
  const res = game.swapCombatAndReserve(combatId, swappingReserveId.value)
  flash(res.ok ? '已完成出戰與營地備戰人員換班對調' : (res.error || '對調失敗'), res.ok ? 'ok' : 'err')
  swappingReserveId.value = null
}

function dismissMember(member: Character) {
  if (!window.confirm(`確定讓「${member.name}」離開營地後勤隊伍嗎？`)) return
  const res = game.dismissReserveMember(member.id)
  flash(res.ok ? `${member.name} 已離開營地後勤隊伍` : (res.error || '遣散失敗'), res.ok ? 'ok' : 'err')
  swappingReserveId.value = null
}

function close() {
  game.closeCampRosterDialog()
}
</script>

<template>
  <Teleport to="body">
    <div v-if="open && state" class="roster-backdrop" @click.self="close">
      <section class="roster-dialog" role="dialog" aria-modal="true" aria-label="營地編隊與後勤整備">
        <header class="roster-head">
          <div class="head-left">
            <span class="head-emblem" aria-hidden="true">⚔️</span>
            <div>
              <h2>營地編隊與後勤管理</h2>
              <p class="head-sub">
                總編制 <b>{{ totalCount }}/{{ MAX_TOTAL_ROSTER }}</b>
                （出戰戰鬥隊 {{ combatParty.length }}/{{ MAX_COMBAT_PARTY }} ・ 營地備戰／後勤 {{ campReserve.length }}/{{ MAX_CAMP_RESERVE }}）
              </p>
            </div>
          </div>
          <button type="button" class="close-btn" aria-label="關閉編隊面板" @click="close">✕</button>
        </header>

        <div class="roster-tip" :class="{ locked: !inCamp }">
          <template v-if="inCamp">
            <span>⛺ <b>長休輪換已開啟</b>：可自由將備戰冒險者調上出戰，或將戰鬥隊友調入營地休息。招募來的<b>普通人後勤夥伴</b>專職留守營地，絕不參與危險戰鬥，但每晚都能用生活技藝為全隊獻上料理、演奏與增益！</span>
          </template>
          <template v-else>
            <span>🧭 目前位於營地外：可隨時檢視 8 人隊伍與每晚後勤預覽；<b>開啟長休進入營地</b>即可自由輪換戰鬥成員。</span>
          </template>
        </div>

        <div v-if="notice" class="roster-notice" :class="noticeTone">
          {{ notice }}
        </div>

        <div class="roster-columns">
          <!-- 左欄：4 人出戰戰鬥隊 -->
          <div class="roster-col combat-col">
            <div class="col-head">
              <h3>⚔️ 出戰戰鬥隊</h3>
              <span class="slot-pill">{{ combatParty.length }} / {{ MAX_COMBAT_PARTY }}</span>
            </div>

            <div class="member-list">
              <article
                v-for="m in combatParty"
                :key="m.id"
                class="member-card"
                :class="{ player: m.isPlayer, 'swap-target': !!swappingReserveId && !m.isPlayer }"
              >
                <div class="card-top">
                  <Avatar :id="m.id" :size="44" />
                  <div class="card-info">
                    <div class="name-row">
                      <b>{{ m.name }}</b>
                      <span v-if="m.isPlayer" class="tag lead">👑 領隊</span>
                      <span v-else class="tag combat">出戰中</span>
                    </div>
                    <small>{{ raceName(m.race) }}・{{ className(m.class) }} Lv.{{ m.level }}</small>
                    <div class="hp-bar">
                      <span>HP {{ m.hp }}/{{ m.maxHp }}</span>
                    </div>
                  </div>
                </div>

                <div class="card-actions">
                  <template v-if="m.isPlayer">
                    <span class="muted-note">主角固定帶隊出戰</span>
                  </template>
                  <template v-else-if="swappingReserveId && inCamp">
                    <button type="button" class="act-btn swap-confirm" @click="confirmSwap(m.id)">
                      🔄 與選中備戰成員對調
                    </button>
                  </template>
                  <template v-else-if="inCamp">
                    <button
                      type="button"
                      class="act-btn"
                      :disabled="campReserve.length >= MAX_CAMP_RESERVE"
                      :title="campReserve.length >= MAX_CAMP_RESERVE ? '營地備戰席已滿 4 人，請點右側備戰冒險者的「換班對調」' : '將此隊友調回營地備戰休整'"
                      @click="moveToReserve(m.id)"
                    >
                      ⛺ 調入營地備戰
                    </button>
                  </template>
                </div>
              </article>

              <div
                v-for="emptyIdx in Math.max(0, MAX_COMBAT_PARTY - combatParty.length)"
                :key="`ce-${emptyIdx}`"
                class="empty-slot"
              >
                <span>＋ 空餘出戰席位（可從右側備戰冒險者調入）</span>
              </div>
            </div>
          </div>

          <!-- 右欄：4 人營地備戰／普通人後勤隊 -->
          <div class="roster-col reserve-col">
            <div class="col-head">
              <h3>⛺ 長休營地備戰與後勤</h3>
              <span class="slot-pill emerald">{{ campReserve.length }} / {{ MAX_CAMP_RESERVE }}</span>
            </div>

            <div class="member-list">
              <article
                v-for="m in campReserve"
                :key="m.id"
                class="member-card"
                :class="{ 'camp-only': m.campOnly, 'swapping-src': swappingReserveId === m.id }"
              >
                <div class="card-top">
                  <Avatar :id="m.id" :size="44" />
                  <div class="card-info">
                    <div class="name-row">
                      <b>{{ m.name }}</b>
                      <span v-if="m.campOnly" class="tag camp-only">⛺ 營地專職・不參戰</span>
                      <span v-else class="tag reserve">備戰冒險者</span>
                    </div>
                    <small>
                      <template v-if="m.campOnly">
                        {{ raceName(m.race) }}・{{ m.campOccupation || '營地後勤夥伴' }}
                      </template>
                      <template v-else>
                        {{ raceName(m.race) }}・{{ className(m.class) }} Lv.{{ m.level }}
                      </template>
                    </small>
                    <div class="skill-chip">
                      <span>{{ skillMeta(m).icon }} {{ skillMeta(m).name }} Lv.{{ skillMeta(m).level }}</span>
                    </div>
                  </div>
                </div>

                <p class="benefit-line">
                  ✨ 每晚長休：{{ skillMeta(m).benefit }}
                </p>

                <div class="card-actions">
                  <template v-if="m.campOnly">
                    <span class="muted-note">普通人僅駐守長休營地，不進戰鬥隊</span>
                    <button type="button" class="act-btn danger" @click="dismissMember(m)">遣散</button>
                  </template>
                  <template v-else>
                    <button
                      v-if="inCamp && combatParty.length < MAX_COMBAT_PARTY"
                      type="button"
                      class="act-btn primary"
                      @click="moveToCombat(m.id)"
                    >
                      ⚔️ 調上出戰
                    </button>
                    <button
                      v-else-if="inCamp && combatCompanions.length > 0"
                      type="button"
                      class="act-btn primary"
                      :class="{ active: swappingReserveId === m.id }"
                      @click="startSwap(m.id)"
                    >
                      {{ swappingReserveId === m.id ? '取消換班' : '🔄 換班出戰' }}
                    </button>
                    <button type="button" class="act-btn danger" @click="dismissMember(m)">遣散</button>
                  </template>
                </div>
              </article>

              <div
                v-for="emptyIdx in Math.max(0, MAX_CAMP_RESERVE - campReserve.length)"
                :key="`re-${emptyIdx}`"
                class="empty-slot reserve-empty"
              >
                <span>⛺ 空餘營地席位（可招募城中普通人廚師／歌者／工匠，或存放備戰冒險者）</span>
              </div>
            </div>
          </div>
        </div>

        <!-- 底部：今晚長休預計後勤產出預覽 -->
        <footer class="nightly-summary">
          <div class="sum-head">
            <b>🌙 今晚長休蘇醒預計後勤產出</b>
            <small v-if="nightlyPreviews.length">營地共 {{ nightlyPreviews.length }} 位夥伴將在入睡後自動為全隊準備補給與加成</small>
            <small v-else>目前營地備戰席為空——快去城裡招募廚師、歌詠藝人、鐵匠、漁夫等「普通人」加入營地吧！</small>
          </div>
          <ul v-if="nightlyPreviews.length" class="sum-list">
            <li v-for="item in nightlyPreviews" :key="item.id">
              <span class="sum-who">{{ item.icon }} <b>{{ item.name }}</b>（{{ item.skillName }} Lv.{{ item.level }}）</span>
              <span class="sum-desc">{{ item.benefit }}</span>
            </li>
          </ul>
        </footer>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.roster-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1200;
  background: rgba(14, 10, 8, 0.72);
  backdrop-filter: blur(5px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 18px;
}

.roster-dialog {
  width: min(980px, 96vw);
  max-height: 90vh;
  display: flex;
  flex-direction: column;
  border-radius: 16px;
  border: 2px solid #c9a15a;
  background: linear-gradient(180deg, #faf0d7 0%, #f1e1bc 100%);
  color: #2b1d12;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.62);
  overflow: hidden;
}

.roster-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 20px;
  background: linear-gradient(90deg, #322014, #492f1c 60%, #322014);
  color: #f9e6ba;
  border-bottom: 1px solid #c9a15a;
}

.head-left {
  display: flex;
  align-items: center;
  gap: 12px;
}

.head-emblem {
  font-size: 26px;
  line-height: 1;
}

.roster-head h2 {
  margin: 0;
  font-size: 18px;
  letter-spacing: 0.04em;
}

.head-sub {
  margin: 2px 0 0;
  font-size: 12.5px;
  color: #e4cfa0;
}

.close-btn {
  width: 32px;
  height: 32px;
  border-radius: 8px;
  border: 1px solid rgba(240, 206, 134, 0.45);
  background: rgba(255, 255, 255, 0.08);
  color: #f9e6ba;
  font-size: 15px;
  cursor: pointer;
}

.close-btn:hover {
  background: rgba(255, 255, 255, 0.2);
}

.roster-tip {
  padding: 9px 20px;
  font-size: 12.5px;
  line-height: 1.5;
  background: rgba(41, 114, 79, 0.12);
  border-bottom: 1px solid rgba(140, 108, 56, 0.28);
  color: #1f4f38;
}

.roster-tip.locked {
  background: rgba(168, 122, 42, 0.13);
  color: #5e3e12;
}

.roster-notice {
  margin: 10px 20px 0;
  padding: 8px 12px;
  border-radius: 8px;
  font-size: 13px;
  font-weight: 600;
}

.roster-notice.ok {
  background: #dff3e6;
  border: 1px solid #58a679;
  color: #185134;
}

.roster-notice.err {
  background: #fae2df;
  border: 1px solid #c96055;
  color: #7d231b;
}

.roster-columns {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
  padding: 14px 20px;
  overflow-y: auto;
  flex: 1;
}

.roster-col {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.col-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 6px;
  border-bottom: 1px dashed rgba(120, 86, 44, 0.4);
}

.col-head h3 {
  margin: 0;
  font-size: 15px;
  color: #3d2412;
}

.slot-pill {
  padding: 2px 9px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 700;
  background: #3e2818;
  color: #f9dfa0;
}

.slot-pill.emerald {
  background: #1f5c41;
  color: #d6fbe9;
}

.member-list {
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.member-card {
  border-radius: 11px;
  border: 1px solid rgba(138, 102, 54, 0.45);
  background: rgba(255, 251, 240, 0.9);
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 7px;
  transition: border-color 0.16s, box-shadow 0.16s;
}

.member-card.camp-only {
  border-color: rgba(45, 133, 93, 0.55);
  background: linear-gradient(180deg, rgba(244, 253, 248, 0.96), rgba(235, 248, 240, 0.92));
}

.member-card.swap-target {
  border-color: #d9822b;
  box-shadow: 0 0 0 2px rgba(217, 130, 43, 0.35);
}

.member-card.swapping-src {
  border-color: #297a55;
  box-shadow: 0 0 0 2px rgba(41, 122, 85, 0.35);
}

.card-top {
  display: flex;
  align-items: center;
  gap: 10px;
}

.card-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.name-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.name-row b {
  font-size: 14.5px;
  color: #24160d;
}

.card-info small {
  font-size: 12px;
  color: #6b5239;
}

.hp-bar {
  font-size: 11.5px;
  color: #7c3529;
  font-weight: 600;
}

.skill-chip {
  margin-top: 2px;
  display: inline-flex;
  align-items: center;
  font-size: 11.5px;
  font-weight: 700;
  color: #20573d;
  background: rgba(40, 132, 90, 0.14);
  border: 1px solid rgba(40, 132, 90, 0.32);
  padding: 1px 7px;
  border-radius: 999px;
  width: fit-content;
}

.benefit-line {
  margin: 0;
  font-size: 12px;
  line-height: 1.45;
  color: #46321f;
  background: rgba(214, 179, 108, 0.16);
  padding: 5px 8px;
  border-radius: 7px;
}

.tag {
  font-size: 11px;
  font-weight: 700;
  padding: 1px 7px;
  border-radius: 999px;
}

.tag.lead {
  background: #f5d37d;
  color: #4a2a07;
}

.tag.combat {
  background: #e9d9c0;
  color: #54371d;
}

.tag.reserve {
  background: #dbe8f8;
  color: #1f4875;
}

.tag.camp-only {
  background: #22734e;
  color: #ecfff5;
}

.card-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.muted-note {
  font-size: 11.5px;
  color: #7a6249;
}

.act-btn {
  padding: 4px 10px;
  border-radius: 7px;
  border: 1px solid #9f7a44;
  background: #f6e7c4;
  color: #362212;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
}

.act-btn:hover:not(:disabled) {
  background: #edd49d;
}

.act-btn:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}

.act-btn.primary {
  background: #276e4d;
  border-color: #1b5239;
  color: #f3fff8;
}

.act-btn.primary:hover {
  background: #1f5c40;
}

.act-btn.swap-confirm {
  background: #c96e1f;
  border-color: #9b5012;
  color: #fff9ee;
  width: 100%;
}

.act-btn.danger {
  background: transparent;
  border-color: rgba(164, 58, 48, 0.45);
  color: #8c2c23;
  margin-left: auto;
}

.act-btn.danger:hover {
  background: rgba(164, 58, 48, 0.12);
}

.empty-slot {
  border-radius: 10px;
  border: 1.5px dashed rgba(138, 102, 54, 0.36);
  padding: 13px 12px;
  text-align: center;
  font-size: 12px;
  color: #866b4c;
  background: rgba(255, 250, 236, 0.38);
}

.nightly-summary {
  padding: 12px 20px 14px;
  background: rgba(56, 36, 20, 0.08);
  border-top: 1px solid rgba(145, 108, 56, 0.36);
}

.sum-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.sum-head b {
  font-size: 13.5px;
  color: #38210f;
}

.sum-head small {
  font-size: 12px;
  color: #6b5035;
}

.sum-list {
  margin: 7px 0 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.sum-list li {
  display: flex;
  align-items: baseline;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 12.5px;
  color: #2f1f12;
}

.sum-who {
  color: #1f553b;
}

.sum-desc {
  color: #4f3a25;
}

@media (max-width: 760px) {
  .roster-columns {
    grid-template-columns: 1fr;
  }
}
</style>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { carriedAbilities, loadoutCapsOf } from '@/engine/character'
import {
  abilities, attrName, classDef, className, classPassiveDef, subclassRules,
  type AbilityDef, type SubclassDef, type SubclassMilestoneDef,
} from '@/engine/data'
import { formatMoney } from '@/engine/money'
import { isNoncombatant } from '@/engine/party'
import {
  formatClassWithSubclass, listSubclassesForClass, needsSubclassChoice,
  retrainSubclassBlocked, retrainSubclassCost, subclassAptitudeStatus,
  subclassChoiceBlocked, subclassDef, unlockedSubclassMilestones,
} from '@/engine/subclasses'
import { useGame } from '@/stores/game'
import Avatar from './ui/Avatar.vue'

const props = defineProps<{ initialMemberId?: string }>()
defineEmits<{ close: [] }>()

const game = useGame()
const s = computed(() => game.state)
const inCombat = computed(() => !!s.value?.combat)
const members = computed(() => (s.value?.party ?? []).filter((m) => !isNoncombatant(m) && !m.nonCombatant))

const selectedId = ref<string>('')
const confirmChooseId = ref<string | null>(null)
const confirmRetrainId = ref<string | null>(null)
const flourishMode = ref<'awaken' | 'retrain' | null>(null)
const flourishLabel = ref('')
let flourishTimer: ReturnType<typeof setTimeout> | undefined

function pickDefaultMember(): string {
  const list = members.value
  if (props.initialMemberId && list.some((m) => m.id === props.initialMemberId)) return props.initialMemberId
  const awakenable = list.find((m) => needsSubclassChoice(m))
  return awakenable?.id ?? list.find((m) => m.isPlayer)?.id ?? list[0]?.id ?? ''
}

watch(
  () => [props.initialMemberId, members.value.map((m) => m.id).join(',')] as const,
  ([initId]) => {
    confirmChooseId.value = null
    confirmRetrainId.value = null
    if (initId && members.value.some((m) => m.id === initId)) {
      selectedId.value = initId
    } else if (!selectedId.value || !members.value.some((m) => m.id === selectedId.value)) {
      selectedId.value = pickDefaultMember()
    }
  },
  { immediate: true },
)

watch(selectedId, () => {
  confirmChooseId.value = null
  confirmRetrainId.value = null
  flourishMode.value = null
})

onBeforeUnmount(() => {
  if (flourishTimer) clearTimeout(flourishTimer)
})

const member = computed(() => members.value.find((m) => m.id === selectedId.value) ?? members.value[0])
const mainClassPassive = computed(() => (member.value ? classPassiveDef(member.value.class) : undefined))
const branches = computed(() => (member.value ? listSubclassesForClass(member.value.class) : []))
const activeSub = computed(() => {
  const m = member.value
  if (!m?.subclass) return undefined
  const def = subclassDef(m.subclass)
  return def && def.parentClass === m.class ? def : undefined
})
const siblingBranches = computed(() => branches.value.filter((b) => b.id !== activeSub.value?.id))
const isAwakenState = computed(() => (member.value ? needsSubclassChoice(member.value) : false))
const isPreviewState = computed(() => !!member.value && !activeSub.value && !isAwakenState.value)

const unlockLevel = subclassRules.unlock_level ?? 3
const levelsToUnlock = computed(() => Math.max(0, unlockLevel - (member.value?.level ?? 1)))

const activeMilestones = computed(() => (member.value ? unlockedSubclassMilestones(member.value) : []))
const nextMilestoneLevel = computed(() => {
  if (!member.value || !activeSub.value) return null
  const next = activeSub.value.milestones
    .filter((ms) => ms.level > member.value!.level)
    .sort((a, b) => a.level - b.level)[0]
  return next?.level ?? null
})

const carriedSet = computed(() => {
  const m = member.value
  if (!m || !s.value) return new Set<string>()
  return new Set(carriedAbilities(m, loadoutCapsOf(m, s.value)))
})

interface SignatureEntry {
  ability: AbilityDef
  unlockLevel: number
}

function signatureAbilitiesOf(sub: SubclassDef): SignatureEntry[] {
  const out: SignatureEntry[] = []
  const seen = new Set<string>()
  const sortedMs = [...sub.milestones].sort((a, b) => a.level - b.level)
  for (const ms of sortedMs) {
    for (const abId of ms.grantAbilities ?? []) {
      if (seen.has(abId)) continue
      const ab = abilities[abId]
      if (!ab) continue
      seen.add(abId)
      out.push({ ability: ab, unlockLevel: ms.level })
    }
  }
  for (const ab of Object.values(abilities)) {
    if (seen.has(ab.id)) continue
    if (ab.subclasses?.includes(sub.id)) {
      seen.add(ab.id)
      out.push({ ability: ab, unlockLevel: ab.unlock ?? unlockLevel })
    }
  }
  return out.sort((a, b) => a.unlockLevel - b.unlockLevel)
}

function abilityCostLabel(ab: AbilityDef): string {
  const parts: string[] = []
  if (ab.type === 'spell' && ab.circle) parts.push(`${ab.circle} 環法術`)
  else if (ab.type === 'cantrip') parts.push('戲法')
  else parts.push('專屬戰技')
  if (ab.ap) parts.push(`${ab.ap} AP`)
  if (ab.attr) parts.push(attrName(ab.attr))
  return parts.join('・')
}

function aptitudeOf(sub: SubclassDef) {
  return member.value ? subclassAptitudeStatus(member.value, sub.id) : null
}

function chooseBlockedReason(sub: SubclassDef): string | null {
  if (!s.value || !member.value) return '狀態異常'
  return subclassChoiceBlocked(s.value, member.value.id, sub.id)
}

function retrainBlockedReason(sub: SubclassDef): string | null {
  if (!s.value || !member.value) return '狀態異常'
  return retrainSubclassBlocked(s.value, member.value.id, sub.id)
}

const retrainCost = computed(() => (member.value ? retrainSubclassCost(member.value) : 0))

function triggerFlourish(mode: 'awaken' | 'retrain', label: string) {
  flourishMode.value = mode
  flourishLabel.value = label
  if (flourishTimer) clearTimeout(flourishTimer)
  flourishTimer = setTimeout(() => {
    flourishMode.value = null
  }, 4200)
}

function doChoose(sub: SubclassDef) {
  const m = member.value
  if (!m) return
  game.chooseSubclass(m.id, sub.id, { source: '職業分支覺醒' })
  if (m.subclass === sub.id) {
    confirmChooseId.value = null
    triggerFlourish('awaken', `✨ ${m.name} 已成功覺醒【${className(m.class)} · ${sub.name}】！`)
  }
}

function doRetrain(sub: SubclassDef) {
  const m = member.value
  if (!m) return
  game.retrainSubclass(m.id, sub.id)
  if (m.subclass === sub.id) {
    confirmRetrainId.value = null
    triggerFlourish('retrain', `🔄 ${m.name} 已完成轉修，進入【${className(m.class)} · ${sub.name}】！`)
  }
}

function milestoneState(ms: SubclassMilestoneDef): 'active' | 'next' | 'locked' {
  const lv = member.value?.level ?? 1
  if (ms.level <= lv) return 'active'
  if (nextMilestoneLevel.value === ms.level) return 'next'
  return 'locked'
}

function sortedMilestones(sub: SubclassDef): SubclassMilestoneDef[] {
  return [...sub.milestones].sort((a, b) => a.level - b.level)
}
</script>

<template>
  <div v-if="member && s" class="sc-panel">
    <!-- 1. 頂部戰鬥隊員切換欄 -->
    <div v-if="members.length > 1" class="member-tabs" role="tablist" aria-label="切換隊伍成員">
      <button
        v-for="m in members"
        :key="m.id"
        type="button"
        role="tab"
        class="member-tab"
        :aria-selected="m.id === member.id"
        :class="{ active: m.id === member.id, awakenable: needsSubclassChoice(m) }"
        @click="selectedId = m.id"
      >
        <Avatar :id="m.id" :size="22" class="tab-avatar" />
        <span class="tab-name">{{ m.name }}</span>
        <span class="tab-meta">{{ formatClassWithSubclass(m) }} Lv.{{ m.level }}</span>
        <span v-if="needsSubclassChoice(m)" class="tab-awaken-pill fx-loop">✨ 可覺醒</span>
      </button>
    </div>

    <!-- 2. 主職業與本命核心被動橫幅 -->
    <section class="main-banner">
      <div class="main-head">
        <div class="main-title">
          <span class="class-emoji">{{ classDef(member.class).emoji }}</span>
          <h3>{{ member.name }} · {{ className(member.class) }}</h3>
          <span class="lv-pill">Lv.{{ member.level }}</span>
        </div>
        <div class="main-status">
          <span v-if="activeSub" class="crest-pill active">
            {{ activeSub.emoji }} {{ formatClassWithSubclass(member) }}
          </span>
          <span v-else-if="isAwakenState" class="crest-pill ready fx-loop">
            ✨ 子職業覺醒就緒
          </span>
          <span v-else class="crest-pill locked">
            🔒 Lv.{{ unlockLevel }} 解鎖分支
          </span>
        </div>
      </div>
      <div v-if="mainClassPassive" class="core-passive small">
        <span class="passive-label">主職本命被動</span>
        <b>【{{ mainClassPassive.name }}】</b>
        <span class="passive-desc">{{ mainClassPassive.desc }}</span>
      </div>
    </section>

    <!-- 覺醒／轉修成功慶典浮條（位於原生 Top Layer 內，絕不被遮擋） -->
    <div v-if="flourishMode" class="flourish-toast" role="status">
      {{ flourishLabel }}
    </div>

    <!-- ================================================================ -->
    <!-- 狀態 A：Lv.1–2 預告路線圖模式                                      -->
    <!-- ================================================================ -->
    <template v-if="isPreviewState">
      <div class="roadmap-banner">
        <div class="rm-text">
          <b>🔒 距離子職業覺醒還差 {{ levelsToUnlock }} 級（需達 Lv.{{ unlockLevel }}）</b>
          <span class="small muted">先預覽【{{ className(member.class) }}】的兩條 5E 衍生分支與 4 階里程碑，規劃你的屬性與構築路線。</span>
        </div>
        <div class="rm-steps small" aria-label="覺醒等級進度">
          <span class="rm-node" :class="{ done: member.level >= 1 }">Lv.1 啟程</span>
          <span class="rm-line" :class="{ done: member.level >= 2 }" />
          <span class="rm-node" :class="{ done: member.level >= 2 }">Lv.2 歷練</span>
          <span class="rm-line" />
          <span class="rm-node target">☆ Lv.{{ unlockLevel }} 分支覺醒</span>
        </div>
      </div>

      <div class="branch-grid">
        <article v-for="sub in branches" :key="sub.id" class="branch-card preview">
          <header class="b-head">
            <div class="b-id">
              <span class="b-emoji">{{ sub.emoji }}</span>
              <div class="b-names">
                <h4>{{ sub.name }}</h4>
                <span class="b-subtitle small">{{ sub.title }}</span>
              </div>
            </div>
            <span class="role-pill">{{ sub.role }}</span>
          </header>

          <p v-if="sub.tagline" class="b-tagline small">「{{ sub.tagline }}」</p>
          <p class="b-desc small">{{ sub.desc }}</p>

          <div class="b-tags small">
            <span v-if="sub.spellcasting" class="meta-chip caster">
              ✨ 1/3 施法（{{ attrName(sub.spellcasting.casting) }}）
            </span>
            <span v-for="a in sub.recommendedAttrs ?? []" :key="a" class="meta-chip attr">
              推薦：{{ attrName(a) }}
            </span>
            <span v-if="aptitudeOf(sub)?.recommended" class="meta-chip fit">✨ 高度契合</span>
          </div>
          <p v-if="aptitudeOf(sub) && !aptitudeOf(sub)!.recommended" class="aptitude-hint small">
            {{ aptitudeOf(sub)!.hint }}
          </p>

          <div class="b-section">
            <div class="sec-title">四階里程碑路線圖（Lv.3 / 7 / 11 / 15）</div>
            <ul class="ms-list">
              <li v-for="ms in sortedMilestones(sub)" :key="ms.id" class="ms-item locked">
                <div class="ms-top">
                  <span class="ms-lv locked">🔒 Lv.{{ ms.level }}</span>
                  <b>【{{ ms.name }}】</b>
                </div>
                <p class="ms-desc small">{{ ms.desc }}</p>
              </li>
            </ul>
          </div>

          <div v-if="signatureAbilitiesOf(sub).length" class="b-section">
            <div class="sec-title">專屬招牌能力預覽</div>
            <ul class="sig-list">
              <li v-for="entry in signatureAbilitiesOf(sub)" :key="entry.ability.id" class="sig-item">
                <div class="sig-head">
                  <b>{{ entry.ability.name }}</b>
                  <span class="sig-lv locked">Lv.{{ entry.unlockLevel }} 解鎖</span>
                  <span class="small muted">{{ abilityCostLabel(entry.ability) }}</span>
                </div>
                <p class="sig-desc small">{{ entry.ability.desc }}</p>
              </li>
            </ul>
          </div>

          <footer class="b-foot">
            <button type="button" class="foot-btn locked-btn" disabled>
              🔒 需達 Lv.{{ unlockLevel }} 覺醒
            </button>
          </footer>
        </article>
      </div>
    </template>

    <!-- ================================================================ -->
    <!-- 狀態 B：Lv.3+ 金色雙卡覺醒選擇模式                                -->
    <!-- ================================================================ -->
    <template v-else-if="isAwakenState">
      <div class="awaken-banner">
        <div class="aw-title">✨ 命運分岔 · 覺醒你的 5E 子職業分支！</div>
        <p class="small aw-copy">
          <b>{{ member.name }}</b> 已達 Lv.{{ member.level }}！從以下兩條【{{ className(member.class) }}】專精中<b>免費擇一覺醒</b>，立即解鎖所有已達等級的里程碑被動與專屬招牌能力（日後於城鎮安全區亦可付費轉修）。
        </p>
        <p v-if="inCombat" class="combat-warn small">
          ⚔️ 戰鬥中無法進行子職業覺醒，請於戰後開啟此面板。
        </p>
      </div>

      <div class="branch-grid">
        <article
          v-for="sub in branches"
          :key="sub.id"
          class="branch-card awaken"
          :class="{ confirming: confirmChooseId === sub.id }"
        >
          <header class="b-head">
            <div class="b-id">
              <span class="b-emoji">{{ sub.emoji }}</span>
              <div class="b-names">
                <h4>{{ sub.name }}</h4>
                <span class="b-subtitle small">{{ sub.title }}</span>
              </div>
            </div>
            <span class="role-pill">{{ sub.role }}</span>
          </header>

          <p v-if="sub.tagline" class="b-tagline small">「{{ sub.tagline }}」</p>
          <p class="b-desc small">{{ sub.desc }}</p>

          <div class="b-tags small">
            <span v-if="aptitudeOf(sub)?.recommended" class="meta-chip fit">✨ 高度契合</span>
            <span v-if="sub.spellcasting" class="meta-chip caster">
              ✨ 1/3 施法（{{ attrName(sub.spellcasting.casting) }}）
            </span>
            <span v-for="a in sub.recommendedAttrs ?? []" :key="a" class="meta-chip attr">
              推薦：{{ attrName(a) }}
            </span>
          </div>
          <p v-if="aptitudeOf(sub) && !aptitudeOf(sub)!.recommended" class="aptitude-hint small">
            {{ aptitudeOf(sub)!.hint }}
          </p>

          <div class="b-section">
            <div class="sec-title">四階里程碑被動</div>
            <ul class="ms-list">
              <li
                v-for="ms in sortedMilestones(sub)"
                :key="ms.id"
                class="ms-item"
                :class="ms.level <= member.level ? 'instant' : 'locked'"
              >
                <div class="ms-top">
                  <span v-if="ms.level <= member.level" class="ms-lv instant">✨ Lv.{{ ms.level }} 立即解鎖</span>
                  <span v-else class="ms-lv locked">🔒 Lv.{{ ms.level }}</span>
                  <b>【{{ ms.name }}】</b>
                </div>
                <p class="ms-desc small">{{ ms.desc }}</p>
              </li>
            </ul>
          </div>

          <div v-if="signatureAbilitiesOf(sub).length" class="b-section">
            <div class="sec-title">專屬招牌能力</div>
            <ul class="sig-list">
              <li v-for="entry in signatureAbilitiesOf(sub)" :key="entry.ability.id" class="sig-item">
                <div class="sig-head">
                  <b>{{ entry.ability.name }}</b>
                  <span v-if="entry.unlockLevel <= member.level" class="sig-lv instant">✨ 立即習得</span>
                  <span v-else class="sig-lv locked">Lv.{{ entry.unlockLevel }} 解鎖</span>
                  <span class="small muted">{{ abilityCostLabel(entry.ability) }}</span>
                </div>
                <p class="sig-desc small">{{ entry.ability.desc }}</p>
              </li>
            </ul>
          </div>

          <footer class="b-foot">
            <div v-if="chooseBlockedReason(sub)" class="blocked-inline small">
              ⚠️ {{ chooseBlockedReason(sub) }}
            </div>
            <div v-if="confirmChooseId === sub.id" class="confirm-bar">
              <div class="confirm-msg small">
                確認覺醒【{{ sub.name }}】？將免費解鎖 {{ sortedMilestones(sub).filter((ms) => ms.level <= member!.level).length }} 項已達標里程碑與專屬能力。
              </div>
              <div class="confirm-btns">
                <button type="button" class="small confirm-go" :disabled="!!chooseBlockedReason(sub)" @click="doChoose(sub)">
                  ★ 確認覺醒
                </button>
                <button type="button" class="small confirm-cancel" @click="confirmChooseId = null">
                  再想想
                </button>
              </div>
            </div>
            <button
              v-else
              type="button"
              class="foot-btn awaken-btn"
              :disabled="!!chooseBlockedReason(sub)"
              @click="confirmChooseId = sub.id"
            >
              ✨ 覺醒為【{{ sub.name }}】
            </button>
          </footer>
        </article>
      </div>
    </template>

    <!-- ================================================================ -->
    <!-- 狀態 C：已覺醒專精成長與轉修模式                                  -->
    <!-- ================================================================ -->
    <template v-else-if="activeSub">
      <section class="active-crest-card" :class="{ 'awaken-burst': !!flourishMode }">
        <div class="crest-top">
          <div class="crest-identity">
            <span class="crest-emoji">{{ activeSub.emoji }}</span>
            <div>
              <div class="crest-title-row">
                <h4 class="crest-name">{{ formatClassWithSubclass(member) }}</h4>
                <span class="role-pill">{{ activeSub.role }}</span>
                <span v-if="activeSub.spellcasting" class="meta-chip caster">
                  ✨ 1/3 施法（{{ attrName(activeSub.spellcasting.casting) }}）
                </span>
              </div>
              <div class="small muted crest-sub">
                {{ activeSub.title }}
                <template v-if="member.subclassChosenAt">
                  ・於 Lv.{{ member.subclassChosenAt.level }}（第 {{ member.subclassChosenAt.day }} 天）覺醒
                </template>
              </div>
            </div>
          </div>
          <div class="progress-badge">
            已啟用 <b>{{ activeMilestones.length }} / {{ activeSub.milestones.length }}</b> 里程碑
          </div>
        </div>
        <p v-if="activeSub.tagline" class="b-tagline small">「{{ activeSub.tagline }}」</p>
        <p class="b-desc small">{{ activeSub.desc }}</p>
      </section>

      <!-- 4 階里程碑成長進度卡 -->
      <section class="progress-section">
        <div class="sec-head">
          <h4>四階里程碑專精</h4>
          <span class="small muted">隨主職業等級自動解鎖（Lv.3 / 7 / 11 / 15）</span>
        </div>
        <div class="ms-grid">
          <article
            v-for="ms in sortedMilestones(activeSub)"
            :key="ms.id"
            class="ms-card"
            :class="milestoneState(ms)"
          >
            <div class="ms-card-head">
              <span v-if="milestoneState(ms) === 'active'" class="ms-lv active">✓ Lv.{{ ms.level }} 已啟用</span>
              <span v-else-if="milestoneState(ms) === 'next'" class="ms-lv next">⏳ Lv.{{ ms.level }} 下一里程碑 · 還差 {{ ms.level - member.level }} 級</span>
              <span v-else class="ms-lv locked">🔒 Lv.{{ ms.level }} 解鎖</span>
              <b>【{{ ms.name }}】</b>
            </div>
            <p class="ms-desc small">{{ ms.desc }}</p>
          </article>
        </div>
      </section>

      <!-- 專屬招牌技能進度 -->
      <section v-if="signatureAbilitiesOf(activeSub).length" class="progress-section">
        <div class="sec-head">
          <h4>專屬招牌能力</h4>
          <span class="small muted">達對應里程碑自動習得，可於角色詳情調整攜帶槽</span>
        </div>
        <div class="sig-grid">
          <div v-for="entry in signatureAbilitiesOf(activeSub)" :key="entry.ability.id" class="sig-card">
            <div class="sig-head">
              <b>{{ entry.ability.name }}</b>
              <span v-if="member.abilities.includes(entry.ability.id)" class="sig-lv active">
                {{ carriedSet.has(entry.ability.id) ? '✓ 已習得・攜帶中' : '✓ 已習得・技能庫' }}
              </span>
              <span v-else class="sig-lv locked">🔒 Lv.{{ entry.unlockLevel }} 解鎖</span>
              <span class="small muted">{{ abilityCostLabel(entry.ability) }}</span>
            </div>
            <p class="sig-desc small">{{ entry.ability.desc }}</p>
          </div>
        </div>
      </section>

      <!-- 可折疊同職業另一條分支預覽 -->
      <details v-for="sib in siblingBranches" :key="`cmp-${sib.id}`" class="sibling-details">
        <summary class="sibling-summary">
          <span>▸ 檢視另一條衍生分支對比：<b>{{ sib.emoji }} {{ sib.name }}</b>（{{ sib.role }}）</span>
          <span v-if="aptitudeOf(sib)?.recommended" class="meta-chip fit">✨ 高度契合</span>
        </summary>
        <div class="sibling-body">
          <p v-if="sib.tagline" class="b-tagline small">「{{ sib.tagline }}」</p>
          <p class="b-desc small">{{ sib.desc }}</p>
          <ul class="ms-list">
            <li
              v-for="ms in sortedMilestones(sib)"
              :key="ms.id"
              class="ms-item"
              :class="ms.level <= member.level ? 'instant' : 'locked'"
            >
              <div class="ms-top">
                <span class="ms-lv" :class="ms.level <= member.level ? 'instant' : 'locked'">
                  {{ ms.level <= member.level ? `✨ Lv.${ms.level} 轉修即解鎖` : `🔒 Lv.${ms.level}` }}
                </span>
                <b>【{{ ms.name }}】</b>
              </div>
              <p class="ms-desc small">{{ ms.desc }}</p>
            </li>
          </ul>
          <div v-if="signatureAbilitiesOf(sib).length" class="b-section">
            <div class="sec-title">該分支專屬招牌能力</div>
            <ul class="sig-list">
              <li v-for="entry in signatureAbilitiesOf(sib)" :key="entry.ability.id" class="sig-item">
                <div class="sig-head">
                  <b>{{ entry.ability.name }}</b>
                  <span class="sig-lv" :class="entry.unlockLevel <= member.level ? 'instant' : 'locked'">
                    {{ entry.unlockLevel <= member.level ? '轉修即習得' : `Lv.${entry.unlockLevel} 解鎖` }}
                  </span>
                  <span class="small muted">{{ abilityCostLabel(entry.ability) }}</span>
                </div>
                <p class="sig-desc small">{{ entry.ability.desc }}</p>
              </li>
            </ul>
          </div>
        </div>
      </details>

      <!-- 底部重修職業分支面板 -->
      <section v-if="siblingBranches.length" class="retrain-box">
        <div class="retrain-head">
          <h4>🔄 重修職業分支</h4>
          <span class="cost-pill">
            費用：<b>{{ formatMoney(retrainCost) }}</b>・耗時 {{ subclassRules.retrain_hours ?? 2 }} 小時
          </span>
        </div>
        <p class="small muted retrain-desc">
          於城鎮安全聚落內可付費轉修同主職業的其他分支；轉修時將精準回收舊分支專屬技能（完整保留主職、秘籍與事件能力），並按當前 Lv.{{ member.level }} 同步解鎖新分支的里程碑與技能。
        </p>

        <div v-for="sib in siblingBranches" :key="`rt-${sib.id}`" class="retrain-target">
          <div class="retrain-row">
            <div class="retrain-info">
              <b>{{ sib.emoji }} 轉修為【{{ sib.name }}】</b>
              <span class="small muted">{{ sib.role }}</span>
            </div>
            <div v-if="confirmRetrainId !== sib.id" class="retrain-cta-wrap">
              <button
                type="button"
                class="small retrain-btn"
                :disabled="!!retrainBlockedReason(sib)"
                @click="confirmRetrainId = sib.id"
              >
                🔄 重修為【{{ sib.name }}】（{{ formatMoney(retrainCost) }}）
              </button>
            </div>
          </div>

          <div v-if="retrainBlockedReason(sib)" class="blocked-inline small">
            ⚠️ {{ retrainBlockedReason(sib) }}
          </div>

          <div v-if="confirmRetrainId === sib.id" class="confirm-bar">
            <div class="confirm-msg small">
              確認支付 <b>{{ formatMoney(retrainCost) }}</b> 並歷時 {{ subclassRules.retrain_hours ?? 2 }} 小時，將 {{ member.name }} 重修為【{{ sib.name }}】？
            </div>
            <div class="confirm-btns">
              <button type="button" class="small confirm-go" :disabled="!!retrainBlockedReason(sib)" @click="doRetrain(sib)">
                確認重修
              </button>
              <button type="button" class="small confirm-cancel" @click="confirmRetrainId = null">
                再想想
              </button>
            </div>
          </div>
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.sc-panel {
  display: grid;
  gap: 14px;
  min-width: 0;
  color: var(--text);
}

/* 1. 頂部戰鬥隊員切換條 */
.member-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.member-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  min-height: 36px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: rgba(255, 248, 228, 0.55);
  color: var(--text);
  font-size: 0.85rem;
  cursor: pointer;
  transition: border-color 0.16s, background 0.16s;
}
.member-tab:hover {
  border-color: #b8893b;
  background: rgba(255, 243, 207, 0.75);
}
.member-tab.active {
  border-color: #9e6518;
  background: linear-gradient(135deg, #fff3cf, #edd399);
  color: #4f2a08;
  font-weight: 700;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.65);
}
.member-tab.awakenable {
  border-color: #c66a22;
}
.tab-avatar {
  border-radius: 50%;
  flex: none;
}
.tab-name {
  font-weight: 700;
}
.tab-meta {
  font-size: 0.78rem;
  color: var(--muted);
}
.member-tab.active .tab-meta {
  color: #6e3c0e;
}
.tab-awaken-pill {
  font-size: 0.72rem;
  font-weight: 800;
  padding: 1px 6px;
  border-radius: 999px;
  background: linear-gradient(180deg, #c66a22, #8e3816);
  color: #fff6df;
  border: 1px solid #f0c46b;
  animation: scPulse 1.9s ease-in-out infinite;
}

/* 2. 主職業本命橫幅 */
.main-banner {
  display: grid;
  gap: 8px;
  padding: 12px 14px;
  border-radius: var(--radius);
  background: rgba(255, 248, 228, 0.68);
  border: 1px solid #c4a060;
  box-shadow: inset 0 1px 0 rgba(255, 252, 240, 0.75);
}
.main-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.main-title {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.main-title h3 {
  margin: 0;
  font-size: 1.08rem;
  color: #3f240b;
}
.class-emoji {
  font-size: 1.3rem;
  line-height: 1;
}
.lv-pill {
  font-size: 0.78rem;
  font-weight: 800;
  padding: 2px 7px;
  border-radius: 999px;
  background: #4a321e;
  color: #f9e4b4;
}
.crest-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 10px;
  border-radius: 999px;
  font-size: 0.82rem;
  font-weight: 800;
}
.crest-pill.active {
  background: linear-gradient(135deg, #fff3cf, #edd399);
  border: 1px solid #b8893b;
  color: #6e3c0e;
}
.crest-pill.ready {
  background: linear-gradient(180deg, #c66a22, #8e3816);
  border: 1px solid #f0c46b;
  color: #fff6df;
  box-shadow: 0 0 8px rgba(198, 106, 34, 0.35);
  animation: scPulse 1.9s ease-in-out infinite;
}
.crest-pill.locked {
  background: rgba(122, 90, 42, 0.12);
  border: 1px solid var(--border);
  color: var(--muted);
}
.core-passive {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px;
  padding-top: 6px;
  border-top: 1px dashed rgba(184, 149, 90, 0.6);
  line-height: 1.5;
}
.passive-label {
  font-size: 0.74rem;
  font-weight: 800;
  padding: 1px 6px;
  border-radius: 4px;
  background: rgba(168, 106, 16, 0.14);
  border: 1px solid #b8893b;
  color: #6e3c0e;
}
.passive-desc {
  color: #4f3a24;
}

/* 覺醒／轉修慶典提示 */
.flourish-toast {
  padding: 10px 14px;
  border-radius: var(--radius);
  font-weight: 800;
  text-align: center;
  background: linear-gradient(135deg, #fff5d6, #f0cf7b);
  border: 1.5px solid #b87a1c;
  color: #542c06;
  box-shadow: 0 4px 16px rgba(198, 134, 34, 0.3);
  animation: flourishIn 0.45s cubic-bezier(0.22, 1, 0.36, 1);
}

/* 狀態 A 路線圖提示 */
.roadmap-banner {
  display: grid;
  gap: 8px;
  padding: 10px 14px;
  border-radius: var(--radius);
  background: rgba(122, 90, 42, 0.08);
  border: 1px dashed #b8955a;
}
.rm-text {
  display: grid;
  gap: 2px;
}
.rm-steps {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.rm-node {
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: rgba(255, 252, 242, 0.7);
  color: var(--muted);
  font-weight: 700;
}
.rm-node.done {
  border-color: #2f7a1e;
  background: rgba(47, 122, 30, 0.12);
  color: #225c15;
}
.rm-node.target {
  border-color: #b8893b;
  background: #fff3cf;
  color: #6e3c0e;
}
.rm-line {
  width: 22px;
  height: 2px;
  background: var(--border);
}
.rm-line.done {
  background: #2f7a1e;
}

/* 狀態 B 金色覺醒頭 */
.awaken-banner {
  display: grid;
  gap: 6px;
  padding: 12px 14px;
  border-radius: var(--radius);
  background: linear-gradient(135deg, rgba(255, 243, 207, 0.95), rgba(237, 211, 153, 0.75));
  border: 1.5px solid #b8893b;
  color: #3f240b;
}
.aw-title {
  font-size: 1rem;
  font-weight: 800;
  color: #6e3c0e;
}
.aw-copy {
  margin: 0;
  line-height: 1.5;
}
.combat-warn {
  margin: 2px 0 0;
  padding: 6px 10px;
  border-radius: 4px;
  background: rgba(168, 42, 30, 0.12);
  border: 1px solid var(--danger);
  color: var(--danger);
  font-weight: 700;
}

/* 雙分支等高比較網格 */
.branch-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
  align-items: stretch;
}
.branch-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  padding: 14px;
  border-radius: var(--radius);
  background: rgba(255, 250, 236, 0.78);
  border: 1.5px solid #c4a060;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.7), 0 2px 8px rgba(92, 62, 24, 0.1);
  overflow-wrap: anywhere;
}
.branch-card.awaken {
  border-color: #b8893b;
  background: linear-gradient(180deg, rgba(255, 249, 230, 0.94), rgba(250, 238, 206, 0.72));
  box-shadow: inset 0 0 0 1px rgba(255, 238, 184, 0.75), 0 4px 14px rgba(138, 86, 20, 0.14);
}
.branch-card.confirming {
  border-color: #c66a22;
  box-shadow: 0 0 0 2px rgba(198, 106, 34, 0.35), 0 6px 16px rgba(138, 86, 20, 0.2);
}
.b-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.b-id {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.b-emoji {
  font-size: 1.55rem;
  line-height: 1;
  flex: none;
}
.b-names {
  display: grid;
  gap: 1px;
  min-width: 0;
}
.b-names h4 {
  margin: 0;
  font-size: 1.08rem;
  color: #462609;
}
.b-subtitle {
  color: #7a5228;
  font-weight: 600;
}
.role-pill {
  font-size: 0.74rem;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(46, 90, 74, 0.12);
  border: 1px solid #2e5a4a;
  color: #1f4738;
}
.b-tagline {
  margin: 0;
  font-style: italic;
  color: #6b461f;
  line-height: 1.45;
}
.b-desc {
  margin: 0;
  line-height: 1.5;
  color: #3d2c1b;
}
.b-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.meta-chip {
  display: inline-flex;
  align-items: center;
  padding: 2px 7px;
  border-radius: 4px;
  font-size: 0.76rem;
  font-weight: 700;
}
.meta-chip.attr {
  background: rgba(184, 149, 90, 0.16);
  border: 1px solid #b8955a;
  color: #4a321e;
}
.meta-chip.fit {
  background: rgba(47, 122, 30, 0.14);
  border: 1px solid #2f7a1e;
  color: #1e5712;
}
.meta-chip.caster {
  background: rgba(31, 90, 154, 0.12);
  border: 1px solid #1f5a9a;
  color: #164478;
}
.aptitude-hint {
  margin: 0;
  padding: 5px 8px;
  border-radius: 4px;
  background: rgba(122, 90, 42, 0.08);
  color: #5d452a;
  line-height: 1.4;
}

.b-section {
  display: grid;
  gap: 6px;
}
.sec-title {
  font-size: 0.8rem;
  font-weight: 800;
  color: #6e3c0e;
  border-bottom: 1px dashed rgba(184, 149, 90, 0.55);
  padding-bottom: 3px;
}
.ms-list,
.sig-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 6px;
}
.ms-item {
  padding: 7px 9px;
  border-radius: 5px;
  border: 1px solid var(--border);
  background: rgba(122, 90, 42, 0.05);
}
.ms-item.instant {
  border-color: #2f7a1e;
  border-left: 3px solid #2f7a1e;
  background: rgba(47, 122, 30, 0.08);
}
.ms-top,
.ms-card-head,
.sig-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.ms-lv,
.sig-lv {
  font-size: 0.74rem;
  font-weight: 800;
  padding: 1px 6px;
  border-radius: 999px;
  white-space: nowrap;
}
.ms-lv.active,
.ms-lv.instant,
.sig-lv.active,
.sig-lv.instant {
  background: rgba(47, 122, 30, 0.14);
  border: 1px solid #2f7a1e;
  color: #1f5c13;
}
.ms-lv.next {
  background: rgba(255, 243, 207, 0.85);
  border: 1px dashed #b8893b;
  color: #7a4a10;
}
.ms-lv.locked,
.sig-lv.locked {
  background: rgba(122, 90, 42, 0.1);
  border: 1px solid var(--border);
  color: #6b563c;
}
.ms-desc,
.sig-desc {
  margin: 4px 0 0;
  line-height: 1.45;
  color: #3f2f1e;
}
.sig-item,
.sig-card {
  padding: 7px 9px;
  border-radius: 5px;
  border: 1px solid rgba(184, 149, 90, 0.55);
  background: rgba(255, 252, 242, 0.65);
}

.b-foot {
  margin-top: auto;
  padding-top: 8px;
  display: grid;
  gap: 8px;
}
.foot-btn {
  width: 100%;
  min-height: 42px;
  font-weight: 800;
  font-size: 0.92rem;
  border-radius: 6px;
  cursor: pointer;
}
.locked-btn {
  background: rgba(122, 90, 42, 0.12);
  border: 1px solid var(--border);
  color: var(--muted);
  cursor: not-allowed;
}
.awaken-btn {
  background: linear-gradient(180deg, #c66a22, #8e3816);
  border: 1.5px solid #f0c46b;
  color: #fff7e2;
  box-shadow: 0 3px 10px rgba(142, 56, 22, 0.28);
}
.awaken-btn:hover:not(:disabled) {
  filter: brightness(1.08);
}
.awaken-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

/* 原位二次確認條 */
.confirm-bar {
  display: grid;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 6px;
  background: linear-gradient(135deg, #fff4d1, #f3d796);
  border: 1.5px solid #c66a22;
  color: #462609;
}
.confirm-msg {
  line-height: 1.45;
}
.confirm-btns {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: flex-end;
}
.confirm-go {
  min-height: 36px;
  padding: 4px 14px;
  font-weight: 800;
  background: linear-gradient(180deg, #c66a22, #8e3816);
  border: 1px solid #f0c46b;
  color: #fff7e2;
}
.confirm-cancel {
  min-height: 36px;
  padding: 4px 12px;
}
.blocked-inline {
  padding: 6px 10px;
  border-radius: 5px;
  background: rgba(168, 42, 30, 0.1);
  border: 1px solid rgba(168, 42, 30, 0.45);
  color: var(--danger);
  font-weight: 600;
}

/* 狀態 C：已覺醒主紋章卡與里程碑 */
.active-crest-card {
  display: grid;
  gap: 8px;
  padding: 14px 16px;
  border-radius: var(--radius);
  background: linear-gradient(135deg, rgba(255, 243, 207, 0.92), rgba(237, 211, 153, 0.72));
  border: 1.5px solid #b8893b;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.75), 0 3px 12px rgba(122, 74, 16, 0.15);
}
.active-crest-card.awaken-burst {
  animation: awakenBurst 0.9s cubic-bezier(0.22, 1, 0.36, 1);
}
.crest-top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.crest-identity {
  display: flex;
  align-items: center;
  gap: 10px;
}
.crest-emoji {
  font-size: 2rem;
  line-height: 1;
}
.crest-title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.crest-name {
  margin: 0;
  font-size: 1.15rem;
  color: #4f2908;
}
.crest-sub {
  margin-top: 2px;
}
.progress-badge {
  font-size: 0.84rem;
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(255, 252, 240, 0.85);
  border: 1px solid #b8893b;
  color: #5c330d;
}

.progress-section {
  display: grid;
  gap: 8px;
}
.sec-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px;
}
.sec-head h4 {
  margin: 0;
  font-size: 0.98rem;
  color: #4a2a0b;
}
.ms-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.ms-card {
  padding: 10px 12px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: rgba(122, 90, 42, 0.05);
}
.ms-card.active {
  border-color: #2f7a1e;
  border-left: 3.5px solid #2f7a1e;
  background: rgba(47, 122, 30, 0.09);
}
.ms-card.next {
  border: 1.5px dashed #b8893b;
  background: rgba(255, 243, 207, 0.55);
}
.sig-grid {
  display: grid;
  gap: 8px;
}

/* 折疊同職業對比 */
.sibling-details {
  border: 1px solid #c4a060;
  border-radius: var(--radius);
  background: rgba(255, 248, 228, 0.5);
  padding: 10px 12px;
}
.sibling-summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  cursor: pointer;
  font-size: 0.9rem;
  color: #4f2d0d;
  list-style: none;
}
.sibling-summary::-webkit-details-marker {
  display: none;
}
.sibling-body {
  display: grid;
  gap: 10px;
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px dashed rgba(184, 149, 90, 0.6);
}

/* 轉修職業分支面板 */
.retrain-box {
  display: grid;
  gap: 10px;
  padding: 12px 14px;
  border-radius: var(--radius);
  border: 1px dashed #b8893b;
  background: rgba(255, 246, 222, 0.55);
}
.retrain-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.retrain-head h4 {
  margin: 0;
  font-size: 0.96rem;
  color: #4f2a08;
}
.cost-pill {
  font-size: 0.8rem;
  padding: 2px 9px;
  border-radius: 999px;
  background: rgba(184, 137, 59, 0.16);
  border: 1px solid #b8893b;
  color: #5c330d;
}
.retrain-desc {
  margin: 0;
  line-height: 1.5;
}
.retrain-target {
  display: grid;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px dashed rgba(184, 149, 90, 0.5);
}
.retrain-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.retrain-info {
  display: grid;
  gap: 2px;
}
.retrain-btn {
  min-height: 38px;
  padding: 5px 12px;
  font-weight: 700;
}

@keyframes scPulse {
  0%, 100% { box-shadow: 0 0 0 0 rgba(198, 106, 34, 0.35); }
  50% { box-shadow: 0 0 10px 2px rgba(240, 196, 107, 0.65); }
}
@keyframes awakenBurst {
  0% { transform: scale(0.97); box-shadow: 0 0 0 0 rgba(240, 196, 107, 0.85); }
  45% { transform: scale(1.015); box-shadow: 0 0 24px 6px rgba(240, 196, 107, 0.6); }
  100% { transform: scale(1); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.75), 0 3px 12px rgba(122, 74, 16, 0.15); }
}
@keyframes flourishIn {
  from { opacity: 0; transform: translateY(-6px); }
  to { opacity: 1; transform: translateY(0); }
}

:global(html[data-fx='off']) .active-crest-card.awaken-burst,
:global(html[data-fx='off']) .flourish-toast {
  animation: none;
}

/* 響應式：手機端單欄堆疊 + 橫向捲動隊員欄 + 42px 觸控熱區 */
@media (max-width: 760px) {
  .member-tabs {
    flex-wrap: nowrap;
    overflow-x: auto;
    -webkit-overflow-scrolling: touch;
    scrollbar-width: none;
    padding-bottom: 2px;
  }
  .member-tabs::-webkit-scrollbar {
    display: none;
  }
  .member-tab {
    flex: 0 0 auto;
    min-height: 42px;
  }
  .branch-grid,
  .ms-grid {
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
  }
  .foot-btn,
  .retrain-btn,
  .confirm-go,
  .confirm-cancel {
    min-height: 42px;
  }
  .retrain-cta-wrap,
  .retrain-btn {
    width: 100%;
  }
}
</style>

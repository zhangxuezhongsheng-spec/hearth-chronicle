<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { abilities, evolutionAffixById, skillTrackRules, type EvolutionAffixDef } from '@/engine/data'
import {
  affixFitsAbility, evolutionStatusOf, resolveEvolvedAbility, validateEvolutionSelection,
} from '@/engine/skillEvolution'
import { useGame } from '@/stores/game'
import AppDialog from './AppDialog.vue'

const props = defineProps<{
  open: boolean
  memberId: string
  abilityId: string
}>()
const emit = defineEmits<{ close: []; done: [] }>()

const game = useGame()
const member = computed(() => game.state?.party.find((m) => m.id === props.memberId))
const base = computed(() => (props.abilityId ? abilities[props.abilityId] : undefined))
const status = computed(() => (member.value && props.abilityId ? evolutionStatusOf(member.value, props.abilityId) : null))
const existingAffixes = computed(() => status.value?.record?.affixes ?? [])
const targetTier = computed<1 | 2>(() => (status.value?.nextTier ?? 1) as 1 | 2)
const budget = computed(() => skillTrackRules.evolution.budget_per_tier)

const picked = ref<string[]>([])
const customName = ref('')

watch(
  () => [props.open, props.memberId, props.abilityId] as const,
  ([isOpen]) => {
    if (!isOpen) return
    picked.value = []
    customName.value = status.value?.record?.customName ?? ''
  },
  { immediate: true },
)

const spent = computed(() => picked.value.reduce((s, id) => s + (evolutionAffixById[id]?.cost ?? 0), 0))
const remaining = computed(() => Math.max(0, budget.value - spent.value))

const CAT_LABELS: Record<EvolutionAffixDef['category'], string> = {
  element: '附加元素／心靈傷害',
  burst: '連段與爆發',
  debuff: '對敵附加負面狀態',
  buff: '自身增益與續航',
  tempo: '節奏與射程改造',
}
const CAT_ORDER: EvolutionAffixDef['category'][] = ['element', 'burst', 'debuff', 'buff', 'tempo']

const groupedAffixes = computed(() => {
  if (!base.value) return []
  const all = skillTrackRules.evolution.affixes.filter((a) => affixFitsAbility(base.value!, a))
  return CAT_ORDER
    .map((cat) => ({ cat, label: CAT_LABELS[cat], items: all.filter((a) => a.category === cat) }))
    .filter((g) => g.items.length > 0)
})

function countIn(list: string[], id: string): number {
  return list.filter((x) => x === id).length
}

function isSelected(id: string): boolean {
  return picked.value.includes(id)
}

function disableReason(affix: EvolutionAffixDef): string | null {
  if (isSelected(affix.id)) return null
  const totalCount = countIn(existingAffixes.value, affix.id) + countIn(picked.value, affix.id)
  if (totalCount >= affix.max_stacks) return `最多可選 ${affix.max_stacks} 次`
  if (affix.group) {
    const usedGroup = [...existingAffixes.value, ...picked.value].some(
      (id) => evolutionAffixById[id]?.group === affix.group,
    )
    if (usedGroup) return '與已選同類詞條互斥'
  }
  if (affix.cost > remaining.value) return `剩餘預算不足（需 ${affix.cost} 點）`
  return null
}

function toggleAffix(affix: EvolutionAffixDef) {
  const idx = picked.value.lastIndexOf(affix.id)
  if (idx >= 0) {
    picked.value = picked.value.filter((_, i) => i !== idx)
    return
  }
  if (disableReason(affix)) return
  picked.value = [...picked.value, affix.id]
}

const validation = computed(() => {
  if (!base.value) return { ok: false, reason: '無效能力', spentNew: 0, spentTotal: 0 }
  return validateEvolutionSelection(base.value, existingAffixes.value, picked.value, targetTier.value)
})

const previewAbility = computed(() => {
  if (!base.value) return null
  return resolveEvolvedAbility(base.value, {
    tier: targetTier.value,
    ...(customName.value.trim() ? { customName: customName.value.trim() } : {}),
    affixes: [...existingAffixes.value, ...picked.value],
  })
})

function confirm() {
  if (!member.value || !base.value || !validation.value.ok) return
  void game.evolveSkill(member.value.id, base.value.id, [...picked.value], customName.value.trim() || undefined)
  emit('done')
  emit('close')
}
</script>

<template>
  <AppDialog
    :open="open"
    :title="base ? `自定義技能進化・${base.name}（第 ${targetTier} 階）` : '技能進化'"
    icon="sparkles"
    width="760px"
    @close="emit('close')"
  >
    <div v-if="base && status && previewAbility" class="evo-wrap">
      <div class="evo-header">
        <div class="budget-box">
          <span>本階改造預算：</span>
          <b :class="{ full: remaining === 0 }">{{ spent }} / {{ budget }} 點</b>
          <span class="muted small">（剩餘 {{ remaining }} 點・已累計熟練度 {{ status.mastery }}）</span>
        </div>
        <label class="name-field small">
          自定義招式名稱（選填）
          <input
            v-model="customName"
            type="text"
            maxlength="16"
            :placeholder="`${base.name}${targetTier >= 2 ? '・極' : '・改'}`"
          />
        </label>
      </div>

      <div v-if="existingAffixes.length" class="existing small">
        <span class="muted">已擁有詞條：</span>
        <span v-for="(id, i) in existingAffixes" :key="`${id}-${i}`" class="tag">{{ evolutionAffixById[id]?.name ?? id }}</span>
      </div>

      <div class="preview">
        <div class="preview-head">
          <span class="tag gold">即時預覽</span>
          <b>{{ previewAbility.name }}</b>
          <span class="small muted">
            <template v-if="previewAbility.ap !== undefined">{{ previewAbility.ap }} AP・</template>
            <template v-if="(previewAbility.hits ?? 1) > 1">{{ previewAbility.hits }} 段・</template>
            <template v-if="previewAbility.range !== undefined">射程 {{ previewAbility.range }} 格</template>
          </span>
        </div>
        <p class="small preview-desc">{{ previewAbility.desc }}</p>
      </div>

      <div class="groups">
        <section v-for="g in groupedAffixes" :key="g.cat" class="group">
          <h4 class="small">{{ g.label }}</h4>
          <div class="grid">
            <button
              v-for="a in g.items"
              :key="a.id"
              type="button"
              class="affix-btn"
              :class="{ picked: isSelected(a.id), disabled: !!disableReason(a) }"
              :disabled="!!disableReason(a)"
              :title="disableReason(a) ?? a.desc"
              @click="toggleAffix(a)"
            >
              <div class="row">
                <b>{{ a.name }}</b>
                <span class="cost">{{ a.cost }} 點</span>
              </div>
              <div class="small muted adesc">{{ a.desc }}</div>
              <div v-if="disableReason(a)" class="small warn">{{ disableReason(a) }}</div>
            </button>
          </div>
        </section>
      </div>

      <footer class="evo-foot">
        <span v-if="!validation.ok" class="small muted">{{ validation.reason }}</span>
        <span v-else class="small ok">詞條預算合規，可立即完成進化！</span>
        <div class="btns">
          <button class="small ghost" type="button" @click="emit('close')">稍後再說</button>
          <button class="small primary" type="button" :disabled="!validation.ok" @click="confirm">
            確認自定義進化
          </button>
        </div>
      </footer>
    </div>
  </AppDialog>
</template>

<style scoped>
.evo-wrap { display: grid; gap: 10px; }
.evo-header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; }
.budget-box b.full { color: var(--accent); }
.name-field { display: flex; align-items: center; gap: 6px; }
.name-field input { width: 160px; padding: 4px 8px; }
.existing { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.preview {
  padding: 8px 10px; border: 1px dashed var(--accent); border-radius: var(--radius);
  background: rgba(240, 208, 131, 0.06); display: grid; gap: 4px;
}
.preview-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.preview-desc { margin: 0; line-height: 1.45; }
.groups { display: grid; gap: 10px; max-height: 46vh; overflow-y: auto; padding-right: 2px; }
.group h4 { margin: 0 0 6px; color: var(--accent); }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 6px; }
.affix-btn {
  text-align: left; display: grid; gap: 3px; padding: 7px 9px;
  border: 1px solid var(--border); border-radius: var(--radius);
  background: var(--surface-2, rgba(255,255,255,0.03)); white-space: normal;
}
.affix-btn.picked { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent) inset; background: rgba(240, 208, 131, 0.12); }
.affix-btn.disabled { opacity: 0.45; }
.affix-btn .row { display: flex; justify-content: space-between; align-items: center; gap: 6px; }
.cost { font-size: 0.8em; padding: 1px 6px; border-radius: 999px; border: 1px solid var(--border); color: var(--accent); }
.adesc { line-height: 1.4; }
.warn { color: var(--danger); }
.ok { color: var(--accent); }
.evo-foot { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; padding-top: 4px; border-top: 1px solid var(--border); }
.btns { display: flex; gap: 6px; }
</style>

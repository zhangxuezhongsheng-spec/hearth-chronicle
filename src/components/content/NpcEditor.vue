<script setup lang="ts">
import { useSettings } from '@/stores/settings'
import { abilities, choosablePerks, KEEPER_SHOPS, perkDef, shopRules } from '@/engine/data'
import { npcTraits } from '@/engine/traits'
import { npcPerksOf } from '@/engine/perks'
import { LEWD_STATS, lewdName, npcLewd } from '@/engine/lewd'
import { npcSexSeed } from '@/engine/sexRecord'
import type { SexRecord } from '@/engine/types'
import type { LewdStat } from '@/engine/types'
import { computed, ref, watch } from 'vue'
import { createNpc } from '@/engine/character'
import {
  abilities as abilityTable, ATTR_IDS, attrName, attributeRules, classAbilities, className, combatClasses, GENDER_IDS, genderName, geography,
  locationById, npcs as namedNpcs, npcTags, raceName, regionById,
} from '@/engine/data'
import { baseFits, baseSlotsFor, classWeaponBlock, gearName, gearRules, rarityName, RARITY_ORDER, slotName } from '@/engine/gear'
import { blockKeys, CELL_ICON, cellName, settlementArea, ZONES, type Zone } from '@/engine/grid'
import { builtinNpc, type NpcMod } from '@/engine/mods'
import { Rng } from '@/engine/rng'
import type { GearSlot } from '@/engine/types'
import { useContent } from '@/stores/content'
import { useGame } from '@/stores/game'
import ComboInput from './ComboInput.vue'
import NpcPlacementEditor from './NpcPlacementEditor.vue'
import UsageNote from './UsageNote.vue'
import Hint from '../ui/Hint.vue'
import EditorHeader from './EditorHeader.vue'
import RequiresEditor from './RequiresEditor.vue'
import FoldSet from './FoldSet.vue'
import HelpText from './HelpText.vue'

// 固定 NPC 的編輯表單：不會因為名單變動消失；可以固定在聚落的某一格、只在劇情旗標符合時出現
const props = defineProps<{ id: string }>()
const emit = defineEmits<{ deleted: [] }>()
const content = useContent()
// 可以擔任店主的店：內建的固定商店與自建的商店
const keeperShops = computed(() => {
  void content.version
  return Object.entries(shopRules.types).filter(([t, d]) => (KEEPER_SHOPS as string[]).includes(t) || d.custom).map(([t, d]) => [t, d.name] as const)
})
const game = useGame()
const settings = useSettings()

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T
function current(): NpcMod {
  return clone(content.mods.npcs[props.id] ?? (namedNpcs.find((n) => n.id === props.id) as NpcMod))
}
const draft = ref<NpcMod>(current())
// 慾望指標：空著時依標籤與 id 擲（灰字顯示擲出來的值）
const rolledLewd = computed(() => npcLewd({ id: props.id, tags: draft.value.tags, ...(draft.value.sex ? { sex: draft.value.sex } : {}) }))
// 初始的性經歷：空著時依標籤與 id 擲（灰字顯示擲出來的值；docs/LEWD_STATS.md 第 29 節）
const rolledSex = computed(() => npcSexSeed({ id: props.id, tags: draft.value.tags, ...(draft.value.sex ? { sex: draft.value.sex } : {}) }))
type SexKey = 'partners' | 'times' | 'service_partners' | 'service_times' | 'solo'
const SEX_FIELDS: { k: SexKey; label: string; rolled: (r: SexRecord) => number }[] = [
  { k: 'partners', label: '關係人數', rolled: (r) => r.partners },
  { k: 'times', label: '次數', rolled: (r) => r.times },
  { k: 'service_partners', label: '侍奉人數', rolled: (r) => r.servicePartners },
  { k: 'service_times', label: '侍奉次數', rolled: (r) => r.serviceTimes },
  { k: 'solo', label: '自慰次數', rolled: (r) => r.solo ?? 0 },
]
function setSex(k: SexKey | 'virgin' | 'first' | 'notes', v: string) {
  const sx = { ...(draft.value.sex ?? {}) }
  if (k === 'virgin') {
    if (v === '') delete sx.virgin
    else sx.virgin = v === 'yes'
  } else if (k === 'first' || k === 'notes') {
    if (v.trim()) sx[k] = v.trim()
    else delete sx[k]
  } else {
    const n = Number(v)
    if (v === '' || !Number.isFinite(n)) delete sx[k]
    else sx[k] = Math.max(0, Math.round(n))
  }
  if (Object.keys(sx).length) draft.value.sex = sx
  else delete draft.value.sex
}
function setLewd(k: LewdStat, v: string) {
  const n = Number(v)
  const lewd = { ...(draft.value.lewd ?? {}) }
  if (v === '' || !Number.isFinite(n)) delete lewd[k]
  else lewd[k] = Math.max(0, Math.min(100, Math.round(n)))
  if (Object.keys(lewd).length) draft.value.lewd = lewd
  else delete draft.value.lewd
}
// 娼婦會教的技能
const lewdAbilities = computed(() => Object.values(abilities).filter((a) => a.classes.includes('lewd')))
function toggleTeach(id: string, on: boolean) {
  const set = new Set(draft.value.teaches ?? [])
  if (on) set.add(id)
  else set.delete(id)
  if (set.size) draft.value.teaches = [...set]
  else delete draft.value.teaches
}
// 老師會教的特質（docs/LEWD_STATS.md 第 6.1 節）：勾了才有 mentor
const mentorPerks = computed(() => choosablePerks().filter((p) => !p.flaw))
function toggleMentor(id: string, on: boolean) {
  const set = new Set(draft.value.mentor?.perks ?? [])
  if (on) set.add(id)
  else set.delete(id)
  if (set.size) draft.value.mentor = { ...draft.value.mentor, perks: [...set] }
  else delete draft.value.mentor
}
function setMentorNum(key: 'affinity' | 'price_mult', v: string) {
  if (!draft.value.mentor) return
  if (v === '') delete draft.value.mentor[key]
  else draft.value.mentor[key] = Number(v)
}
// 比較時略過空的條件（表單會先建立空的 requires 物件）
const emptyCond = (x: { flags?: string[]; flags_none?: string[]; affinity?: Record<string, number> } | undefined) => !!x && !x.flags?.length && !x.flags_none?.length && !Object.keys(x.affinity ?? {}).length
const snap = (v: unknown) => JSON.stringify(v, (k, x) => (k === 'requires' && emptyCond(x) ? undefined : x))
const saved = ref(snap(draft.value))
watch(() => props.id, () => {
  draft.value = current()
  saved.value = snap(draft.value)
})
const dirty = computed(() => snap(draft.value) !== saved.value)
const builtin = computed(() => !!builtinNpc(props.id))
const edited = computed(() => builtin.value && !!content.mods.npcs[props.id])

// ---- 選項 ----
const ZONE_NAME: Record<Zone, string> = { town: '城區', noble: '貴族區', palace: '王城', temple: '神殿', brothel: '娼館', outskirts: '近郊', dungeon: '地下城' }
const settlements = geography.locations.filter((l) => l.type !== 'dungeon')
const places = geography.locations
const tags = computed(() => Object.entries(npcTags.tags).filter(([, t]) => t.kinds.includes(draft.value.kind ?? 'adventurer')))

// ---- 依劇情旗標改變出沒：由上往下第一組條件成立的設定 ----
function addStage() {
  ;(draft.value.stages ??= []).push({ requires: { flags: [] }, location: draft.value.location, haunts: [{ location: draft.value.location, zone: 'town', weight: 1 }] })
}
function moveStage(i: number, d: number) {
  const list = draft.value.stages!
  const j = i + d
  if (j < 0 || j >= list.length) return
  ;[list[i], list[j]] = [list[j]!, list[i]!]
}

// ---- 劇情條件 ----
const requires = computed(() => (draft.value.requires ??= {}))

// ---- 小隊（寫在隊長身上）：隊員跟著隊長出沒，只能整隊邀請或請他們帶主角同行 ----
/** 別人的小隊把這個角色列為隊員 */
const memberOf = computed(() => {
  void content.version
  return namedNpcs.find((n) => n.id !== props.id && n.squad?.members.includes(props.id))
})
const hasSquad = computed({
  get: () => !!draft.value.squad,
  set: (on: boolean) => {
    if (on) draft.value.squad = { name: `${draft.value.name}的小隊`, members: [] }
    else delete draft.value.squad
  },
})
/** 可以當隊員的人：其他固定 NPC，不是別隊的隊長或隊員 */
const squadCandidates = computed(() => {
  void content.version
  const taken = new Set(namedNpcs.filter((n) => n.id !== props.id).flatMap((n) => (n.squad ? [n.id, ...n.squad.members] : [])))
  return namedNpcs.filter((n) => n.id !== props.id && !taken.has(n.id))
})
const pickMember = ref('')
function addMember() {
  const sq = draft.value.squad
  if (!sq || !pickMember.value || sq.members.includes(pickMember.value) || sq.members.length >= 3) return
  sq.members.push(pickMember.value)
  pickMember.value = ''
}
const squadReq = computed(() => (draft.value.squad!.requires ??= {}))
const togetherPct = computed({
  get: () => Math.round((draft.value.squad?.together ?? 1) * 100),
  set: (v: number) => {
    if (draft.value.squad) draft.value.squad.together = Math.max(0, Math.min(100, v || 0)) / 100
  },
})
const npcName = (id: string) => namedNpcs.find((n) => n.id === id)?.name ?? id

// ---- 屬性、能力、裝備 ----
const customAttrs = computed({
  get: () => !!draft.value.attrs,
  set: (on: boolean) => {
    if (on) draft.value.attrs = { ...preview.value.attrs }
    else delete draft.value.attrs
  },
})
const classList = computed(() => (draft.value.kind === 'commoner' ? [] : classAbilities(draft.value.class)))
const pickAbility = ref('')
function addAbility() {
  if (!pickAbility.value) return
  const list = (draft.value.abilities ??= [])
  if (!list.includes(pickAbility.value)) list.push(pickAbility.value)
  pickAbility.value = ''
}
function removeAbility(id: string) {
  draft.value.abilities = (draft.value.abilities ?? []).filter((a) => a !== id)
  if (!draft.value.abilities.length) delete draft.value.abilities
}
// 特質：指定時取代依 id 抽的（空的清單＝沒有特質）
const pickPerk = ref('')
function addPerk() {
  if (!pickPerk.value) return
  const list = (draft.value.perks ??= [])
  if (!list.includes(pickPerk.value)) list.push(pickPerk.value)
  pickPerk.value = ''
}
function removePerk(id: string) {
  draft.value.perks = (draft.value.perks ?? []).filter((p) => p !== id)
}
const SLOTS = Object.keys(gearRules.slots) as GearSlot[]
const customGear = computed({
  get: () => !!draft.value.gear,
  set: (on: boolean) => {
    if (on) draft.value.gear = Object.fromEntries(Object.entries(preview.value.gear ?? {}).map(([k, g]) => [k, clone(g!.spec)]))
    else delete draft.value.gear
  },
})
function basesFor(slot: GearSlot) {
  return Object.entries(gearRules.bases).filter(([id, b]) => (draft.value.race ? baseSlotsFor(id, draft.value.race).includes(slot) : baseFits(b.slot, slot, b)))
}
function materialsFor(base: string) {
  const kind = gearRules.bases[base]?.kind
  return Object.entries(gearRules.materials).filter(([, m]) => m.kind === kind)
}
function setBase(slot: GearSlot, base: string) {
  const g = (draft.value.gear ??= {})
  if (!base) {
    delete g[slot]
    return
  }
  g[slot] = { base, material: materialsFor(base)[0]?.[0] ?? '' }
}

// ---- 預覽：照這份設定建立的角色 ----
const preview = computed(() => {
  void content.version
  return createNpc({ ...draft.value, class: draft.value.class || 'noncombatant' }, new Rng(1))
})

const previewAbilities = computed(() => preview.value.abilities.map((id) => abilityTable[id]?.name ?? id).join('、'))

// ---- 動作 ----
function save() {
  try {
    if (emptyCond(draft.value.requires)) delete draft.value.requires
    if (draft.value.squad && emptyCond(draft.value.squad.requires)) delete draft.value.squad.requires
    content.saveNpc(props.id, draft.value)
    draft.value = current()
    saved.value = snap(draft.value)
    game.flash(`已儲存「${draft.value.name}」`)
  } catch (e) {
    game.error = e instanceof Error ? e.message : String(e)
  }
}
function discard() {
  draft.value = current()
}
function restore() {
  if (!confirm(`把「${draft.value.name}」恢復成內建的樣子？`)) return
  content.restoreNpc(props.id)
  draft.value = current()
  saved.value = snap(draft.value)
}
// 還有地方用到時不能刪（見 docs/CONTENT_DEPENDENCIES.md）
const usage = computed(() => {
  void content.version
  void game.state?.time.minute
  return content.usageOf('npc', props.id)
})
function remove() {
  if (!confirm(`刪除「${draft.value.name}」？其他存檔裡已經登場過的這個角色會留著，但不會再更新。`)) return
  try {
    content.deleteNpc(props.id)
  } catch (e) {
    game.error = e instanceof Error ? e.message : String(e)
    return
  }
  emit('deleted')
}
function setKeeper(v: string) {
  if (v) draft.value.keeper = v
  else delete draft.value.keeper
}

// 和系統資料有關的欄位：勢力用下拉選單；出身與職業描述可以從清單選，也可以自己輸入
function setFaction(v: string) {
  if (v) draft.value.faction = v
  else delete draft.value.faction
}
/** 這個種族的血統、部族、氏族（npc_traits.json），其他種族的排在後面 */
const lineages = computed(() => {
  const own = (npcTraits.races[draft.value.race]?.lineages ?? []).map((l) => l.name)
  const others = Object.entries(npcTraits.races).filter(([r]) => r !== draft.value.race).flatMap(([, x]) => (x.lineages ?? []).map((l) => l.name))
  return [...new Set([...own, ...others])]
})
/** 普通人的職業描述：先列這個人的標籤的，再列其他標籤的（npc_tags.json 的 occupations） */
const occupations = computed(() => {
  const tags = draft.value.tags ?? []
  const all = Object.entries(npcTags.tags) as [string, { occupations?: string[] }][]
  const mine = all.filter(([t]) => tags.includes(t)).flatMap(([, x]) => x.occupations ?? [])
  return [...new Set([...mine, ...all.flatMap(([, x]) => x.occupations ?? [])])]
})
</script>

<template>
  <div class="editor">
    <EditorHeader
      :title="draft.name || '（未命名）'" :kind="builtin ? 'builtin' : 'custom'" :edited="edited" :dirty="dirty" :usage="usage"
      @save="save" @discard="discard" @restore="restore" @remove="remove"
    />
    <UsageNote :usage="usage" :deletable="!builtin" />
    <p class="small muted">id：{{ id }}（特殊任務用這個 id 指定角色）・已經登場過的角色，出現條件與固定格子會跟著這裡改，其他資料以存檔裡的為準。</p>

    <FoldSet>
      <template #legend>基本</template>
      <div class="grid">
        <label>名字 <input v-model="draft.name" maxlength="16" /></label>
        <label>性別
          <select v-model="draft.gender">
            <option v-for="g in GENDER_IDS" :key="g" :value="g">{{ genderName(g) }}</option>
          </select>
        </label>
        <label>種族
          <select v-model="draft.race">
            <option v-for="(r, k) in attributeRules.races" :key="k" :value="k">{{ raceName(String(k)) }}</option>
          </select>
        </label>
        <label>身分
          <select v-model="draft.kind">
            <option value="adventurer">冒險者</option>
            <option value="commoner">普通人</option>
          </select>
        </label>
        <label v-if="draft.kind !== 'commoner'">職業
          <select v-model="draft.class">
            <option v-for="(c, k) in combatClasses" :key="k" :value="k">{{ className(String(k)) }}</option>
          </select>
        </label>
        <label v-else>職業描述 <ComboInput v-model="draft.occupation" :options="occupations" :maxlength="12" placeholder="鐵匠、修女……（可以自己輸入）" /></label>
        <label>等級 <input v-model.number="draft.level" type="number" min="1" max="30" /></label>
        <label v-if="draft.kind !== 'commoner'">雇傭要價（白鸛幣） <input v-model.number="draft.hire_cc" type="number" min="0" :disabled="draft.unhireable" /></label>
        <label v-if="draft.kind !== 'commoner'" class="check" title="統治者、機構首長這類不會跟著冒險者走的人；特殊任務的「任務同行」不受影響"><input v-model="draft.unhireable" type="checkbox" /> 不受雇用</label>
        <label v-if="draft.kind !== 'commoner'" class="check" title="一國之主這類身邊戒備森嚴的人：不能偷襲（普通人本來就不能攻擊）。特殊任務的戰鬥不受影響"><input v-model="draft.no_attack" type="checkbox" /> 不可偷襲</label>
        <label class="check" title="身邊戒備森嚴，不能偷竊"><input v-model="draft.no_steal" type="checkbox" /> 不可偷竊</label>
        <label class="check" title="不佔名單名額；內容編輯器的篩選用"><input v-model="draft.adult" type="checkbox" /> 成人向角色</label>
        <label>勢力
          <select :value="draft.faction ?? ''" @change="setFaction(($event.target as HTMLSelectElement).value)">
            <option value="">（無）</option>
            <option v-for="f in geography.factions" :key="f.id" :value="f.id">{{ f.name }}</option>
            <option v-if="draft.faction && !geography.factions.some((f) => f.id === draft.faction)" :value="draft.faction">{{ draft.faction }}（不在勢力清單）</option>
          </select>
        </label>
        <label>出身 <ComboInput v-model="draft.lineage" :options="lineages" :maxlength="30" placeholder="部族、氏族……（可以自己輸入）" /></label>
      </div>
      <label class="block">性格 <textarea v-model="draft.personality" rows="2" maxlength="160" /></label>
      <label class="block">外貌 <textarea v-model="draft.appearance" rows="2" maxlength="240" /></label>
      <label class="block">成人向外貌 <Hint text="私密部位、性徵等細節：接在外貌後面交給 AI 與形象圖。" /> <textarea v-model="draft.adult_appearance" rows="2" maxlength="240" /></label>
      <label class="block">背景 <textarea v-model="draft.background" rows="3" maxlength="400" /></label>
      <div class="row checks">
        <span class="small">標籤：</span>
        <label v-for="[k, t] in tags" :key="k" class="check small" :title="t.ai_hint">
          <input type="checkbox" :checked="draft.tags?.includes(k)" @change="draft.tags = ($event.target as HTMLInputElement).checked ? [...(draft.tags ?? []), k] : (draft.tags ?? []).filter((x) => x !== k)" /> {{ t.name }}
        </label>
      </div>
    </FoldSet>

    <FoldSet>
      <template #legend>出現的地方</template>
      <NpcPlacementEditor v-model="draft" allow-landmark />
      <div class="row">
        <label class="small">擔任店主
          <select :value="draft.keeper ?? ''" @change="setKeeper(($event.target as HTMLSelectElement).value)">
            <option value="">（不擔任）</option>
            <option v-for="[t, name] in keeperShops" :key="t" :value="t">{{ name }}</option>
          </select>
        </label>
        <span class="small muted">取代所屬地點那間店自動生成的店主（交易、交涉、委託打造都找他，平常待在店裡）。他在隊伍裡、死亡或劇情旗標不符時，換回生成的店主。</span>
      </div>
      <RequiresEditor :model-value="requires" label="出現的條件" placeholder="全部成立才出現" @update:model-value="(v) => (draft.requires = v)" />
    </FoldSet>

    <FoldSet>
      <template #legend>依劇情旗標改變出沒</template>
      <HelpText text="例如因為某個事件搬家：加一組「🚩a_moved 成立時：所屬萊茵堡、活躍地點萊茵堡城區」。由上往下找第一組條件成立的設定，都不成立時用上面的設定（沒有填任何旗標的一組，儲存時會被移除）。是同一個角色，親密度、關係與記憶都會延續。" />
      <div v-for="(st, i) in draft.stages ?? []" :key="i" class="stage">
        <div class="row">
          <b class="small">第 {{ i + 1 }} 組</b>
          <span class="spacer" />
          <button class="small" title="往上" @click="moveStage(i, -1)">▲</button>
          <button class="small" title="往下" @click="moveStage(i, 1)">▼</button>
          <button class="small" @click="draft.stages!.splice(i, 1)" title="移除">✕</button>
        </div>
        <RequiresEditor :model-value="st.requires" label="這一組的條件" @update:model-value="(v) => (st.requires = v)" />
        <label class="small">時段 <Hint text="只在白天（6～18 時）或只在夜裡成立，例如只在夜裡營業的地方；其他時候照下一組或上面的設定。" />
          <select v-model="st.hours">
            <option :value="undefined">任何時候</option>
            <option value="day">只在白天</option>
            <option value="night">只在夜裡</option>
          </select>
        </label>
        <NpcPlacementEditor v-model="draft.stages![i]!" />
        <details class="small" :open="!!(st.name || st.background || st.personality || st.tags)">
          <summary>身分改變 <Hint text="例如皇子登基成為國王：有寫的取代上面的名字、性格、背景與標籤（AI 也會看到新的身分）；條件不再成立時換回來。沒寫的照舊。" /></summary>
          <div class="row">
            <label>名字 <input :value="st.name ?? ''" maxlength="16" placeholder="不變" @change="st.name = ($event.target as HTMLInputElement).value.trim() || undefined" /></label>
          </div>
          <label class="block">性格 <textarea :value="st.personality ?? ''" rows="2" maxlength="160" placeholder="不變" @change="st.personality = ($event.target as HTMLTextAreaElement).value.trim() || undefined" /></label>
          <label class="block">背景 <textarea :value="st.background ?? ''" rows="3" maxlength="400" placeholder="不變" @change="st.background = ($event.target as HTMLTextAreaElement).value.trim() || undefined" /></label>
          <div class="row checks">
            <label class="check"><input type="checkbox" :checked="!!st.tags" @change="st.tags = ($event.target as HTMLInputElement).checked ? [...(draft.tags ?? [])] : undefined" /> 改變標籤</label>
            <template v-if="st.tags">
              <label v-for="[k, t] in tags" :key="k" class="check" :title="t.ai_hint">
                <input type="checkbox" :checked="st.tags.includes(k)" @change="st.tags = ($event.target as HTMLInputElement).checked ? [...st.tags!, k] : st.tags!.filter((x) => x !== k)" /> {{ t.name }}
              </label>
            </template>
          </div>
        </details>
      </div>
      <button class="small" @click="addStage">＋ 依旗標改變出沒</button>
    </FoldSet>

    <FoldSet>
      <template #legend>小隊</template>
      <p v-if="memberOf" class="small muted">是「{{ memberOf.name }}」的小隊「{{ memberOf.squad!.name }}」的隊員：跟著隊長出沒，不能單獨雇用或邀請（要改到隊長那邊編輯）。</p>
      <template v-else>
        <p class="small muted">
          寫在隊長身上，2–4 人。隊員依同行機率每天跟著隊長、站在隊長旁邊；小隊不能拆開，只能整隊邀請入隊（DC 每多一人 +1，看隊長的親密度），或請他們帶主角同行（主角跟著隊長，上限放寬為 6 人）。
          <Hint text="整隊入隊的人親密度太低離隊、被遣散時整隊一起走。事件效果「加入隊伍」指定小隊的人（自願、雇傭）時整隊一起來；「跟著別人的隊伍」指定隊長又沒寫隊員時，帶上整支小隊。條件不成立時小隊不存在，各自行動。" />
        </p>
        <label class="check small"><input v-model="hasSquad" type="checkbox" /> 帶著一支小隊</label>
        <template v-if="draft.squad">
          <div class="row">
            <label class="small">隊名 <input v-model="draft.squad.name" maxlength="16" /></label>
            <label class="small">每天同行的機率 <input v-model.number="togetherPct" type="number" min="0" max="100" class="pct" />%</label>
          </div>
          <div class="row small">
            隊員：
            <span v-for="(m, i) in draft.squad.members" :key="m" class="tag">{{ npcName(m) }} <button class="small" title="移除" @click="draft.squad.members.splice(i, 1)">✕</button></span>
            <template v-if="draft.squad.members.length < 3">
              <select v-model="pickMember">
                <option value="">（選一位固定 NPC）</option>
                <option v-for="n in squadCandidates.filter((x) => !draft.squad!.members.includes(x.id))" :key="n.id" :value="n.id">{{ n.name }}（{{ locationById(n.location).name }}）</option>
              </select>
              <button class="small" :disabled="!pickMember" @click="addMember">＋ 隊員</button>
            </template>
          </div>
          <p v-if="!draft.squad.members.length" class="small warn">還沒有隊員：儲存時不會建立小隊。</p>
          <RequiresEditor :model-value="squadReq" label="小隊成立的條件" :extras="false" affinity @update:model-value="draft.squad!.requires = $event" />
        </template>
      </template>
    </FoldSet>

    <FoldSet filled>
      <template #legend>能力值、技能與裝備</template>
      <p class="small muted">
        預覽：{{ className(preview.class) }} Lv.{{ preview.level }}・生命 {{ preview.maxHp }}・{{ ATTR_IDS.map((a) => `${attrName(a)} ${preview.attrs[a]}`).join('、') }}
      </p>
      <label class="check small"><input v-model="customAttrs" type="checkbox" /> 自訂屬性 <Hint text="不勾時依職業、種族與等級決定。" /></label>
      <div v-if="draft.attrs" class="grid">
        <label v-for="a in ATTR_IDS" :key="a">{{ attrName(a) }} <input v-model.number="draft.attrs[a]" type="number" min="1" max="30" /></label>
      </div>
      <div class="chips">
        <span v-for="a in draft.abilities ?? []" :key="a" class="tag chip" :title="abilityTable[a]?.desc">{{ abilityTable[a]?.name ?? a }} <button class="x" @click="removeAbility(a)" title="移除">✕</button></span>
        <span v-if="!draft.abilities?.length" class="small muted">技能：依職業與等級隨機學（{{ previewAbilities || '無' }}）</span>
      </div>
      <div class="row">
        <select v-model="pickAbility">
          <option value="">指定技能…</option>
          <optgroup :label="`${className(draft.class)}的能力`">
            <option v-for="a in classList" :key="a.id" :value="a.id">{{ a.name }}：{{ a.desc.slice(0, 40) }}</option>
          </optgroup>
          <optgroup label="其他">
            <option v-for="a in Object.values(abilityTable).filter((x) => !classList.includes(x))" :key="a.id" :value="a.id">{{ a.name }}</option>
          </optgroup>
        </select>
        <button class="small" :disabled="!pickAbility" @click="addAbility">＋ 加入</button>
      </div>
      <div class="chips">
        <span v-for="id in draft.perks ?? []" :key="id" class="tag chip" :title="perkDef(id)?.desc">🌟 {{ perkDef(id)?.name ?? id }} <button class="x" @click="removePerk(id)" title="移除">✕</button></span>
        <span v-if="!draft.perks" class="small muted">特質：依 id 固定地抽（{{ npcPerksOf(draft).map((id) => perkDef(id)?.name).join('、') || '無' }}）</span>
        <span v-else-if="!draft.perks.length" class="small muted">特質：沒有</span>
      </div>
      <div class="row">
        <select v-model="pickPerk">
          <option value="">指定特質…</option>
          <option v-for="p in choosablePerks()" :key="p.id" :value="p.id">{{ p.name }}{{ p.flaw ? '（缺陷）' : '' }}：{{ p.desc.slice(0, 40) }}</option>
        </select>
        <button class="small" :disabled="!pickPerk" @click="addPerk">＋ 加入</button>
        <button v-if="draft.perks" class="small" @click="delete draft.perks">恢復隨機</button>
      </div>
      <div class="row lewd">
        <span class="small">慾望指標 <Hint text="0～100（成人向，見 docs/LEWD_STATS.md）。空著時依標籤與 id 固定地擲，灰字是擲出來的值。" /></span>
        <label v-for="k in LEWD_STATS" :key="k" class="small">{{ lewdName(k) }}
          <input type="number" min="0" max="100" :value="draft.lewd?.[k] ?? ''" :placeholder="String(rolledLewd[k])" @change="setLewd(k, ($event.target as HTMLInputElement).value)" />
        </label>
      </div>
      <template v-if="settings.sexRecords">
      <div class="row lewd">
        <span class="small">初始性經歷 <Hint text="成人向（docs/LEWD_STATS.md 第 29 節）。空著時依標籤與 id 固定地擲，灰字是擲出來的值；沒寫淫亂時，淫亂也照這裡調整（沒有經驗的打折、經驗多的加一點）。遊戲中親密場景之後由 AI 記下新的經歷。" /></span>
        <label class="small">經驗
          <select :value="draft.sex?.virgin === undefined ? '' : draft.sex.virgin ? 'yes' : 'no'" @change="setSex('virgin', ($event.target as HTMLSelectElement).value)">
            <option value="">照擲（{{ rolledSex.virgin ? '沒有' : '有' }}）</option>
            <option value="yes">沒有（處子）</option>
            <option value="no">有</option>
          </select>
        </label>
        <label v-for="f in SEX_FIELDS" :key="f.k" class="small">{{ f.label }}
          <input type="number" min="0" :value="draft.sex?.[f.k] ?? ''" :placeholder="String(f.rolled(rolledSex))" @change="setSex(f.k, ($event.target as HTMLInputElement).value)" />
        </label>
      </div>
      <div class="row">
        <label class="small grow">初體驗 <input :value="draft.sex?.first ?? ''" maxlength="120" placeholder="一句話（有經驗時）" @change="setSex('first', ($event.target as HTMLInputElement).value)" /></label>
        <label class="small grow">性癖與偏好 <input :value="draft.sex?.notes ?? ''" maxlength="120" placeholder="一句話" @change="setSex('notes', ($event.target as HTMLInputElement).value)" /></label>
      </div>
      </template>
      <details v-if="draft.tags?.includes('prostitute')" class="small">
        <summary>光顧時會教的技能（{{ draft.teaches?.length ?? 0 }}） <Hint text="成人向（docs/LEWD_STATS.md 第 10 節）。親密度 40 以上、光顧成功時有機會教主角一個；她的淫亂決定能教到幾級。沒勾時用預設的清單。" /></summary>
        <label v-for="a in lewdAbilities" :key="a.id" class="check"><input type="checkbox" :checked="draft.teaches?.includes(a.id)" @change="toggleTeach(a.id, ($event.target as HTMLInputElement).checked)" /> {{ a.name }}</label>
      </details>
      <details class="small">
        <summary>老師：會教的特質（{{ draft.mentor?.perks.length ?? 0 }}） <Hint text="在身邊時（隊友，或同一格、相鄰）可以向他受訓這些特質（受訓面板多一項）。好感要夠；學費和難度依特質本身的受訓設定，再打折。空著時用 perks.json 的 mentor 預設。" /></summary>
        <div v-if="draft.mentor" class="row">
          <label class="small">好感至少 <input class="num" type="number" min="0" max="100" :value="draft.mentor.affinity ?? ''" placeholder="預設" @change="setMentorNum('affinity', ($event.target as HTMLInputElement).value)" /></label>
          <label class="small">學費倍率 <input class="num" type="number" min="0" max="3" step="0.1" :value="draft.mentor.price_mult ?? ''" placeholder="預設" @change="setMentorNum('price_mult', ($event.target as HTMLInputElement).value)" /></label>
        </div>
        <label v-for="p in mentorPerks" :key="p.id" class="check"><input type="checkbox" :checked="draft.mentor?.perks.includes(p.id)" @change="toggleMentor(p.id, ($event.target as HTMLInputElement).checked)" /> {{ p.name }}</label>
      </details>
      <label class="check small"><input v-model="customGear" type="checkbox" /> 指定初始裝備 <Hint text="不勾時依等級隨機生成。" /></label>
      <template v-if="draft.gear">
        <div v-for="slot in SLOTS" :key="slot" class="row">
          <span class="small slot">{{ slotName(slot) }}</span>
          <select :value="draft.gear[slot]?.base ?? ''" @change="setBase(slot, ($event.target as HTMLSelectElement).value)">
            <option value="">（空著）</option>
            <option v-for="[id, b] in basesFor(slot)" :key="id" :value="id">{{ b.name }}</option>
          </select>
          <template v-if="draft.gear[slot]">
            <select v-model="draft.gear[slot]!.material">
              <option v-for="[id, m] in materialsFor(draft.gear[slot]!.base)" :key="id" :value="id">{{ m.name }}</option>
            </select>
            <select v-model="draft.gear[slot]!.rarity">
              <option :value="undefined">材料原本的稀有度</option>
              <option v-for="r in RARITY_ORDER" :key="r" :value="r">{{ rarityName(r) }}</option>
            </select>
            <span class="small muted">{{ gearName(draft.gear[slot]!) }}</span>
          </template>
          <span v-if="slot === 'main_hand' && draft.gear[slot] && classWeaponBlock(draft.class || 'noncombatant', draft.gear[slot]!)" class="small warn">
            {{ classWeaponBlock(draft.class || 'noncombatant', draft.gear[slot]!) }}：存檔規則「職業武器限制」打開時，入隊會把它收進行囊、戰鬥中用不了武器技能。</span>
        </div>
      </template>
      <p v-else class="small muted">裝備（隨機）：{{ Object.values(preview.gear ?? {}).map((g) => g!.name).join('、') || '無' }}</p>
    </FoldSet>
    <p class="small muted">所屬地點：{{ locationById(draft.location).name }}。具名角色在所屬地點的名單上，不會因為名單變動消失或被取代。</p>
  </div>
</template>

<style scoped src="./editor.css"></style>
<style scoped>
.lewd label { display: inline-flex; align-items: center; gap: 4px; }
.lewd input { width: 4.5em; }
.grow { flex: 1; display: inline-flex; align-items: center; gap: 4px; min-width: 12em; }
.grow input { flex: 1; }
.stage { border: 1px dashed var(--border); border-radius: var(--radius); padding: 6px; display: grid; gap: 4px; }
.slot { width: 3em; }
.pct { width: 5em; }
</style>

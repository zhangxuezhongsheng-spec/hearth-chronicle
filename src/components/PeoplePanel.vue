<script lang="ts">
import { ref as moduleRef } from 'vue'
/** 篩選：可互動（身邊、沒被制伏的人）或全部；桌面版與手機版共用，切換後一直記著（重新整理回到可互動） */
const filter = moduleRef<'can' | 'all'>('can')
</script>

<script setup lang="ts">
import { npcPerksOf, perksOf } from '@/engine/perks'
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import {
  BOND_TIER_META,
  BOND_TYPE_META,
  ensureBondState,
  solidityTier,
  type BondTypeMeta,
  type RelationshipBondState,
} from '@/engine/bondWeb'
import { askingFor, directInvitePreview, proposeDc, squadOptions } from '@/engine/companions'
import { ensureRelationship } from '@/engine/social'
import { actionRules, genderName, homeRules, raceName, tagDef } from '@/engine/data'
import { isBound, partyMax, partyRoom } from '@/engine/party'
import { cellAt, CELL_NAME, cellName, position } from '@/engine/grid'
import { affinityTable, itemValue, type InteractionKind } from '@/engine/interactions'
import { CURRENCY, formatMoney } from '@/engine/money'
import { npcRecord, npcTitle } from '@/engine/npcs'
import { isGuarded, isHostile, isUnhireable, TALK_RANGE, type PresentNpc } from '@/engine/population'
import { npcActivity } from '@/engine/activities'
import { inActiveSquad } from '@/engine/squads'
import { jobName, staffInviteDc, staffInviteRefusal } from '@/engine/staff'
import { cohabitDc, cohabitRefusal } from '@/engine/cohabit'
import { STAFF_JOBS, type ShopType, type StaffJob } from '@/engine/data'
import { isGuildClerk, isInnKeeper, shopPlace, shopTypeOfNpc } from '@/engine/trade'
import { innCost, longRestBlocked } from '@/engine/rest'
import { debateCooldownBlocked } from '@/engine/debate'
import { shopTitle } from '@/engine/shopNames'
import type { NpcRecord } from '@/engine/types'
import { parseUse, useGame } from '@/stores/game'
import { useSettings } from '@/stores/settings'
import { floatText } from '@/fx/fx'
import { stateKey } from '@/fx/seen'
import AbilityPicker from './AbilityPicker.vue'
import AppDialog from './AppDialog.vue'
import ShopDialog from './items/ShopDialog.vue'
import FoldMenu from './ui/FoldMenu.vue'
import NameTag from './NameTag.vue'
import Avatar from './ui/Avatar.vue'
import GameIcon from './ui/GameIcon.vue'
import { classifyNpcSprite, npcCharSpriteUrl } from './ui/npcSprites'
import { isMobile, OPEN_ACTION_EVENT } from './mobile/mobile'

// 這裡的人：和主角同一個地點、同一個地區的 NPC（見 docs/NPC_SYSTEM.md 第 7 節）
const game = useGame()
const s = computed(() => game.state!)
const settings = useSettings()
const everyone = computed(() => game.here)
/** 可互動：在對話範圍內（2 格內，含隔著一格吧台／櫃檯）、沒有被制伏 */
const canTalk = (p: PresentNpc) => p.dist <= TALK_RANGE && !s.value.captives?.npcs.includes(p.rec.id)
const canCount = computed(() => everyone.value.filter(canTalk).length)
const people = computed(() => (filter.value === 'can' ? everyone.value.filter(canTalk) : everyone.value))
const groups = computed(() => ([
  { key: 'staff', title: '店主與職員', icon: 'store', items: people.value.filter((p) => p.staff) },
  { key: 'adventurer', title: '冒險者', icon: 'sword', items: people.value.filter((p) => !p.staff && p.kind === 'adventurer') },
  { key: 'commoner', title: '普通人', icon: 'users', items: people.value.filter((p) => !p.staff && p.kind === 'commoner') },
] as const).filter((g) => g.items.length).map((g) => {
  const near = g.items.filter((p) => p.dist <= TALK_RANGE).length
  return { ...g, near, detail: near ? `身邊 ${near} 人` : '都不在身邊（要先走近）' }
}))
const where = computed(() => game.area.name)
// 身邊（2 格內，可隔著吧台／櫃檯）的人才能互動：沒有時自動收起，有人走近時自動打開；也可以點標題手動切換。
// 店主與職員、冒險者、普通人三組也一樣：那一組身邊有人才展開。
// 設定「這裡的人預設摺起來」時不自動展開，要自己點開；換了地點又摺起來
const nearCount = computed(() => everyone.value.filter((p) => p.dist <= TALK_RANGE).length)
const expanded = ref(!settings.peopleCollapsed && canCount.value > 0)
watch(() => canCount.value > 0, (has) => { if (!settings.peopleCollapsed) expanded.value = has })
watch(() => `${s.value.location}|${game.area.key}`, () => { if (settings.peopleCollapsed) expanded.value = false })
watch(() => settings.peopleCollapsed, (on) => { expanded.value = !on && canCount.value > 0 })
// 等待判定、或有擋住行動的事件（刻印、主人的要求、戰敗事件）時，互動按鈕停用
const busy = computed(() => !!s.value.pendingAction || game.judging || !!s.value.pendingMark || !!s.value.pendingMasterEvent || !!s.value.pendingDefeat)

// 踏入新地點的首波居民 AI 潤飾已由 stores/game.ts 統一接管，面板僅在展開特定 NPC 時觸發聚焦潤飾
const open = ref<string | null>(null)
function toggleOpen(p: PresentNpc) {
  const next = open.value === p.rec.id ? null : p.rec.id
  open.value = next
  if (next) void game.flavorRoster({ reason: 'focus', targetId: next })
}
// 與店主類 NPC（如酒館老闆娘、雜貨店主、鐵匠）面對面時，直接開商店交易
const shopDialog = ref<{ type: ShopType; title: string } | null>(null)
const shopLoading = ref(false)
function npcShopType(rec: NpcRecord): ShopType | null {
  return shopTypeOfNpc(rec)
}
async function openNpcShop(p: PresentNpc) {
  const type = npcShopType(p.rec)
  if (!type) return
  game.shopState(type)
  const title = isInnKeeper(p.rec) ? shopTitle(shopPlace(s.value).id, 'inn').name : shopTitle(shopPlace(s.value).id, type).name
  shopDialog.value = { type, title: `${title}・${p.rec.name}` }
  shopLoading.value = settings.designs('shop')
  await game.flavorShop(type)
  shopLoading.value = false
}
function innStayBlocked(): string | null {
  const blocked = longRestBlocked(s.value, 'inn', { fromInnNpc: true })
  if (blocked) return blocked
  if (s.value.money_cc < innCost(s.value)) return `旅費不足（需 ${formatMoney(innCost(s.value))}）`
  return null
}
async function stayAtInnFromNpc() {
  const started = await game.startCampLongRest('inn', { fromInnNpc: true })
  if (started) open.value = null
}
watch(people, (list) => {
  if (open.value && !list.some((p) => p.rec.id === open.value)) open.value = null
})

// 隱性好感變了：那個人的名字旁飄出有溫度的提示（不在前台暴露數字；讀檔、剛走到這裡不算）
const lineEls = new Map<string, Element>()
function lineRef(id: string, el: unknown) {
  if (el instanceof Element) lineEls.set(id, el)
  else lineEls.delete(id)
}
watch(() => [stateKey(game.state), people.value.map((p) => `${p.rec.id}=${rel(p.rec.id)?.affinity ?? ''}`)] as const, ([key, now], old) => {
  if (!old || old[0] !== key) return
  const before = new Map(old[1].map((x) => x.split('=') as [string, string]))
  for (const x of now) {
    const [id, v] = x.split('=') as [string, string]
    const b = before.get(id)
    if (!b || !v || b === v) continue
    const d = Number(v) - Number(b)
    const label = d > 0 ? (d >= 8 ? '♥ 心意升溫' : '♥ 羈絆加深') : (d <= -8 ? '💔 心生芥蒂' : '💔 印象轉冷')
    floatText(lineEls.get(id), label, { color: d > 0 ? '#ff8cc8' : '#a89a84' })
  }
})
function rel(id: string) {
  return s.value.relationships?.[id]
}

function needsBondSync(id: string): boolean {
  const r = rel(id)
  if (!r) return false
  const b = r.bond
  if (!b || !b.causeTag || !b.innerView) return true
  const hostileFlag = !!s.value.npcs?.[id]?.hostile
  if (hostileFlag && b.type !== 'enemy') return true
  const isHostileType = b.type === 'enemy' || b.type === 'rival'
  if (isHostileType && !hostileFlag && r.affinity >= 10) return true
  if ((r.romance === 'spouse' || !!s.value.flags?.[`camp:spouse:${id}`]) && b.type !== 'spouse' && !isHostileType) return true
  if ((r.romance === 'lover' || !!s.value.flags?.[`camp:lover:${id}`]) && b.type !== 'lover' && b.type !== 'spouse' && !isHostileType) return true
  return false
}

// 確保在場已認識 NPC 的羈絆狀態皆已初始化／同步（放於 watch，避免在渲染期變更狀態）
watch(
  () => [
    stateKey(game.state),
    people.value.map((p) => {
      const id = p.rec.id
      const r = rel(id)
      if (!r) return ''
      return `${id}:${r.bond ? 1 : 0}:${r.bond?.causeTag ? 1 : 0}:${r.bond?.innerView ? 1 : 0}:${r.romance ?? ''}:${s.value.npcs?.[id]?.hostile ? 1 : 0}:${s.value.flags?.[`camp:lover:${id}`] ? 1 : 0}:${s.value.flags?.[`camp:spouse:${id}`] ? 1 : 0}`
    }).join(','),
  ] as const,
  () => {
    if (!game.state) return
    for (const p of people.value) {
      if (needsBondSync(p.rec.id)) {
        ensureBondState(s.value, p.rec.id)
      }
    }
  },
  { immediate: true },
)

interface PeopleBondDisplay {
  meta: BondTypeMeta
  tierLabel: string
  causeTag: string
  tooltip: string
  transition: {
    awaitingCeremony: boolean
    fromLabel: string
    toLabel: string
    pct: number
    toColor: string
  } | null
}

const bondById = computed(() => {
  const map = new Map<string, PeopleBondDisplay>()
  if (!game.state) return map
  for (const p of people.value) {
    const r = rel(p.rec.id)
    if (!r) continue
    const bond: RelationshipBondState = r.bond ?? {
      type: 'acquaintance',
      solidity: 10,
      pastBonds: [],
      transition: null,
      causeTag: '',
      innerView: BOND_TYPE_META.acquaintance.desc,
      lastDeepenedDay: s.value.time.day,
    }
    const meta = BOND_TYPE_META[bond.type]
    const tier = solidityTier(bond.solidity)
    let transition: PeopleBondDisplay['transition'] = null
    if (bond.transition) {
      const tr = bond.transition
      const fromMeta = BOND_TYPE_META[tr.from]
      const toMeta = BOND_TYPE_META[tr.to]
      const pct = Math.max(0, Math.min(100, Math.round((tr.progress / Math.max(1, tr.required)) * 100)))
      transition = {
        awaitingCeremony: !!tr.awaitingCeremony,
        fromLabel: fromMeta.label,
        toLabel: toMeta.label,
        pct,
        toColor: toMeta.color,
      }
    }
    const tipLines: string[] = [`${meta.icon} ${meta.label}${meta.tier >= 0 ? `（${BOND_TIER_META[meta.tier].label}）` : ''}｜堅硬度：${tier.label}`]
    if (bond.causeTag) tipLines.push(`成因：${bond.causeTag}`)
    if (bond.innerView) tipLines.push(`對方眼中：${bond.innerView}`)
    if (transition) {
      tipLines.push(
        transition.awaitingCeremony
          ? '🌙 心意已滿・長休夜話可定情'
          : `🔄 轉變中：${transition.fromLabel} → ${transition.toLabel}（${transition.pct}% 🔒）`,
      )
    }
    map.set(p.rec.id, {
      meta,
      tierLabel: tier.label,
      causeTag: bond.causeTag,
      tooltip: tipLines.join('\n'),
      transition,
    })
  }
  return map
})

const bondOf = (id: string) => bondById.value.get(id)

/** 每個人正在做什麼（固定亂數，依時段記住；不用 AI） */
const doing = computed(() => Object.fromEntries(people.value.map((p) => [p.rec.id, npcActivity(s.value, p, game.area)])))

function hostile(p: PresentNpc): boolean {
  return isHostile(s.value, p.rec)
}

/** 被制伏、等你處置的人：只能在戰後處置裡處理 */
function captive(p: PresentNpc): boolean {
  return !!s.value.captives?.npcs.includes(p.rec.id)
}

/** 是否為目前出戰隊伍成員（隊友互動請走「主動行動」或「舌戰交涉」） */
const isPartyMember = (id: string) => s.value.party.some((m) => m.id === id)

async function launchDebate(p: PresentNpc) {
  const res = await game.startDebate(p.rec.id, {
    playerGoal: text[p.rec.id]?.trim() || `說服${p.rec.name}答應你的請求`,
    contextKind: 'npc_talk',
  })
  if (res && !res.ok && res.error && res.error !== '已取消舌戰準備') {
    game.flash(res.error, 2600)
  }
}

/** 遠處的人在哪裡：方向與格子 */
function whereIs(p: PresentNpc): string {
  const me = position(s.value)
  const dx = p.x - me.x
  const dy = p.y - me.y
  const dir = `${dx < 0 ? '西' : dx > 0 ? '東' : ''}${dy < 0 ? '北' : dy > 0 ? '南' : ''}`
  const cell = cellAt(game.area, p.x, p.y)
  return `在${dir ? `${dir}方` : '這裡'}的${cell ? cellName(cell.kind) : '某處'}（${p.dist} 格）`
}

function attack(p: PresentNpc) {
  if (confirm(`偷襲${p.rec.name}？被人看到的話，這裡與${p.rec.name}常去的地方都會提高警戒、降低聲望。`)) interact('attack', p)
}

/** 帶到「主動行動」：加進對象（還沒選人時就是主要對象），捲到日誌底部的主動行動列 */
function toAction(p: PresentNpc) {
  const max = actionRules.kinds.free.max_targets ?? 1
  if (!game.actionTargets.includes(p.rec.id)) {
    if (game.actionTargets.length >= max) game.flash(`主動行動最多 ${max} 個對象，先移掉一位`)
    else game.actionTargets = [...game.actionTargets, p.rec.id]
  }
  // 手機版：關掉「這裡」面板、展開日誌底部的主動行動列（MobileGame、ActionPanel 都聽這個事件）
  if (isMobile.value) return void window.dispatchEvent(new Event(OPEN_ACTION_EVENT))
  document.querySelector('.action-bar')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  document.querySelector<HTMLTextAreaElement>('.action-bar textarea.free')?.focus({ preventScroll: true })
}

// 一國之主這類人：不能偷襲、偷竊（內容頁籤的設定）
const GUARDED = '身邊戒備森嚴，找不到下手的機會'
const guarded = (p: PresentNpc, kind: 'attack' | 'steal') => isGuarded(p.rec.id, kind)

// 固定 NPC 的小隊：不拆開雇用，找隊長整隊邀請或請他們帶你同行
const squadOf = (id: string) => inActiveSquad(s.value, id)
const squadOpt = (id: string) => squadOptions(s.value, id)
const inviteInfo = (id: string) => {
  void game.stepTick
  const info = directInvitePreview(s.value, id)
  return info.eligible ? info : null
}
function doDirectInvite(p: PresentNpc) {
  if (busy.value) return
  if (!s.value.relationships?.[p.rec.id]) {
    ensureRelationship(s.value, p.rec)
  }
  game.requireRoom(1, `邀請${p.rec.name}`, () => interact('invite', p))
}

function tagsOf(rec: NpcRecord) {
  return (rec.tags ?? []).map((t) => tagDef(t)).filter((t) => !!t)
}

// ---- 互動 ----
const text = reactive<Record<string, string>>({})
const gift = reactive<Record<string, string>>({})
const use = ref('')
const gifts = computed(() => s.value.inventory.filter((i) => i.qty > 0))

let openedDialogueId: string | null = null
onBeforeUnmount(() => {
  if (openedDialogueId && game.dialogueNpcId === openedDialogueId) {
    game.closeNpcDialogue(false)
  }
  openedDialogueId = null
})

function interact(kind: InteractionKind | 'invite' | 'squad_join', p: PresentNpc) {
  const id = p.rec.id
  if (game.dialogueNpcId !== id) openedDialogueId = id
  game.openNpcDialogue(id)
  const u = parseUse(use.value)
  void game.perform({
    kind, target: id, text: text[id] ?? '',
    ...(kind === 'gift' ? { item: gift[id] } : {}),
    ...(u ? { use: u } : {}),
  })
  text[id] = ''
  use.value = ''
}

function giftHint(rec: NpcRecord): string {
  const item = gift[rec.id]
  if (!item) return ''
  const t = affinityTable(s.value, 'gift', rec, item)
  const base = actionRules.kinds.gift.affinity?.success ?? 2
  const mood = t.success >= base + 3
    ? '這份厚禮極合對方心意，贈送定能深刻銘記於心'
    : t.success >= base + 1
      ? '對方頗為心儀這類禮物，贈送可深化彼此記憶與好感'
      : '心意雖輕，贈送仍能留下親切的往來記憶'
  return `價值 ${formatMoney(itemValue(s.value, item))}・${mood}`
}

// ---- 雇用（只限冒險者） ----
const candidates = computed(() => {
  // 依存檔取得：雇用、還價、拒絕後即時更新
  const today = s.value.taverns?.[s.value.location]
  return today?.day === s.value.time.day ? today.candidates : []
})
const offers = reactive<Record<string, number>>({})
const hiring = ref<string | null>(null)
const partyFull = computed(() => partyRoom(s.value) < 1)
// 被主人帶著：雇用改成向主人提議（主人出錢，入隊後是主人的隊員）
const bound = computed(() => isBound(s.value))
// 請認識的普通人來自己的房子當家僕（staff.ts）：這座城有自己的房子才列
const hasHomeHere = computed(() => Object.values(s.value.homes ?? {}).some((h) => h.location === s.value.location && !h.master))
const staffJob = reactive<Record<string, StaffJob>>({})
function inviteStaff(p: PresentNpc) {
  void game.perform({ kind: 'staff_invite', target: `${p.rec.id}:${staffJob[p.rec.id] ?? 'maid'}`, text: text[p.rec.id] ?? '' })
  text[p.rec.id] = ''
}
// 請親密度很高且非敵對／嫌隙的人搬進來同居（cohabit.ts）：親密度到門檻、這座城有自己的房子才列
const canAskCohabit = (rec: NpcRecord) => {
  const r = s.value.relationships?.[rec.id]
  const bt = r?.bond?.type
  if (rec.hostile || bt === 'enemy' || bt === 'rival') return false
  return hasHomeHere.value && !bound.value && !rec.cohabit && !rec.staff && (r?.affinity ?? 0) >= homeRules.cohabit.min_affinity
}
function inviteCohabit(p: PresentNpc) {
  void game.perform({ kind: 'cohabit_invite', target: p.rec.id, text: text[p.rec.id] ?? '' })
  text[p.rec.id] = ''
}
const proposedToday = (id: string) => s.value.flags[`propose_no:${id}`] === s.value.time.day
function proposeDcOf(id: string): number | null {
  try {
    return proposeDc(s.value, { kind: 'hire', npc: id })
  } catch {
    return null
  }
}
async function propose(id: string) {
  await game.perform({ kind: 'propose', target: `hire:${id}`, text: text[id] ?? '' })
  text[id] = ''
  hiring.value = null
}

function candidateOf(id: string) {
  return candidates.value.find((c) => c.npc === id)
}

function startHire(id: string) {
  // 第一次查看時建立今天的候選名單
  if (!candidateOf(id)) game.tavernCandidates()
  const c = candidateOf(id)
  if (!c) return
  offers[id] ??= askingFor(c)
  hiring.value = hiring.value === id ? null : id
}

function hire(id: string) {
  const c = candidateOf(id)
  if (!c) return
  const offer = Math.max(0, Math.floor(offers[id] ?? askingFor(c)))
  const say = text[id] ?? ''
  // 隊伍滿了：先騰出位子（送回房子、寄放、請離）再談
  game.requireRoom(1, `雇用${npcRecord(s.value, id)?.name ?? ''}`, async () => {
    await game.hire(id, offer, say)
    hiring.value = null
  })
}
/** 小隊：整隊邀請、請他們帶你同行（位子不夠時先騰出位子） */
function squadAct(kind: 'invite' | 'squad_join', p: PresentNpc) {
  const o = squadOpt(p.rec.id)
  const name = squadOf(p.rec.id)?.name ?? ''
  if (kind === 'invite') game.requireRoom(o.invite.need, `整隊邀請${name}`, () => interact('invite', p))
  else game.requireRoom(o.join.need, `跟著${name}同行`, () => interact('squad_join', p), true)
}
</script>

<template>
  <section class="panel people">
    <div class="row head">
      <h3>
        <button class="ghost fold" :class="{ open: expanded }" :aria-expanded="expanded" :title="expanded ? '收起' : '展開'" @click="expanded = !expanded">
          <GameIcon name="users" :size="18" />這裡的人 <span class="sub muted">{{ where }}・{{ everyone.length }} 人，身邊 {{ nearCount }} 人</span>
          <GameIcon name="right" :size="13" class="chev" />
        </button>
      </h3>
    </div>
    <template v-if="expanded">
    <div v-if="everyone.length" class="filter" role="group" aria-label="篩選">
      <button class="small" :class="{ on: filter === 'can' }" :aria-pressed="filter === 'can'" title="只列身邊、可以直接互動的人" @click="filter = 'can'">可互動 {{ canCount }}</button>
      <button class="small" :class="{ on: filter === 'all' }" :aria-pressed="filter === 'all'" title="列出這一區所有的人（遠處的要先走近）" @click="filter = 'all'">全部 {{ everyone.length }}</button>
    </div>
    <p v-if="!everyone.length" class="small muted">這裡現在沒有別人。</p>
    <p v-else-if="!people.length" class="small muted">身邊沒有可以互動的人。這一區還有 {{ everyone.length }} 人，切到「全部」看他們在哪裡。</p>

    <div>
    <FoldMenu v-for="g in groups" :id="`people.${g.key}`" :key="g.key" class="group" :icon="g.icon" :label="g.title" :detail="g.detail" :badge="g.items.length" :auto="g.near > 0">
      <ul class="plain">
        <li v-for="p in g.items" :key="p.rec.id" :class="{ open: open === p.rec.id, far: p.dist > TALK_RANGE }">
          <div :ref="(el) => lineRef(p.rec.id, el)" class="row line" @click="toggleOpen(p)">
            <Avatar :id="p.rec.id" :size="28" />
            <img class="mini-sprite" :src="npcCharSpriteUrl(p.rec, { staff: p.staff, outfitContext: { state: game.state, area: game.area } }, 'idle_down')" :alt="classifyNpcSprite(p.rec, { staff: p.staff }).label" :title="classifyNpcSprite(p.rec, { staff: p.staff }).label" />
            <NameTag :id="p.rec.id" />
            <span class="tag small sprite-tag">{{ classifyNpcSprite(p.rec, { staff: p.staff }).label }}</span>
            <span class="small muted">{{ npcTitle(p.rec) }}</span>
            <span v-if="captive(p)" class="tag small bad">被制伏</span>
            <span v-else-if="hostile(p)" class="tag small bad">敵對</span>
            <span v-if="p.dist > TALK_RANGE" class="tag">{{ p.dist }} 格</span>
            <span v-if="squadOf(p.rec.id)" class="tag small squad" :title="squadOf(p.rec.id)!.leader === p.rec.id ? '小隊的隊長' : '小隊的隊員'"><GameIcon name="flag" :size="11" />{{ squadOf(p.rec.id)!.name }}<template v-if="squadOf(p.rec.id)!.leader === p.rec.id">・隊長</template></span>
            <span v-for="t in tagsOf(p.rec)" :key="t.name" class="tag small" :title="t.ai_hint">{{ t.emoji }}{{ t.name }}</span>
            <span
              v-if="bondOf(p.rec.id)"
              class="tag known bond-tag"
              :style="{ '--bond-color': bondOf(p.rec.id)!.meta.color, '--bond-glow': bondOf(p.rec.id)!.meta.glowColor }"
              :title="bondOf(p.rec.id)!.tooltip"
            >
              {{ bondOf(p.rec.id)!.meta.icon }}{{ bondOf(p.rec.id)!.meta.label }}
              <span
                v-if="bondOf(p.rec.id)!.transition"
                class="bond-tr-mark"
                :class="{ ceremony: bondOf(p.rec.id)!.transition!.awaitingCeremony }"
              >{{ bondOf(p.rec.id)!.transition!.awaitingCeremony ? '🌙' : '🔄' }}</span>
            </span>
          </div>
          <div v-if="doing[p.rec.id] && !captive(p)" class="doing small muted" :title="doing[p.rec.id]" @click="toggleOpen(p)">{{ doing[p.rec.id] }}</div>

          <div v-if="open === p.rec.id" class="detail small">
            <div class="muted">{{ genderName(p.rec.gender) }}・{{ raceName(p.rec.race) }}<template v-if="p.rec.lineage">（{{ p.rec.lineage }}）</template>・{{ npcTitle(p.rec) }} Lv.{{ p.rec.level }}</div>
            <div v-if="p.rec.appearance" class="muted">{{ p.rec.appearance }}</div>
            <div v-if="rel(p.rec.id)" class="muted">{{ p.rec.personality }}</div>
            <div v-if="rel(p.rec.id)" class="muted">特質：{{ perksOf({ perks: npcPerksOf(p.rec), race: p.rec.race }).map((x) => (x.flaw ? `${x.name}（缺陷）` : x.name)).join('、') }}</div>
            <div v-if="bondOf(p.rec.id)" class="muted">
              羈絆：{{ bondOf(p.rec.id)!.meta.icon }}{{ bondOf(p.rec.id)!.meta.label }}（{{ bondOf(p.rec.id)!.tierLabel }}）<template v-if="bondOf(p.rec.id)!.causeTag">・{{ bondOf(p.rec.id)!.causeTag }}</template>
            </div>
            <div
              v-if="bondOf(p.rec.id)?.transition"
              class="bond-tr-note"
              :class="{ ceremony: bondOf(p.rec.id)!.transition!.awaitingCeremony }"
              :style="{ '--to-color': bondOf(p.rec.id)!.transition!.toColor }"
            >
              <template v-if="bondOf(p.rec.id)!.transition!.awaitingCeremony">
                🌙 心意已滿・長休夜話可定情
              </template>
              <template v-else>
                🔄 {{ bondOf(p.rec.id)!.transition!.fromLabel }} → {{ bondOf(p.rec.id)!.transition!.toLabel }}（{{ bondOf(p.rec.id)!.transition!.pct }}% 🔒）
              </template>
            </div>
            <div v-if="rel(p.rec.id)?.toPlayer" class="muted">與你：{{ rel(p.rec.id)!.toPlayer }}</div>

            <p v-if="captive(p)" class="muted">{{ p.rec.name }}被你制伏在地上，先在「戰後處置」決定怎麼處置（可以審問、劫財、放過、收為奴隸或處決）。</p>
            <template v-else-if="isPartyMember(p.rec.id)">
              <p class="muted">隊友不需要這樣互動，可以用「主動行動」自由對話，或發起「舌戰交涉」。</p>
              <div class="row acts">
                <button class="small primary" :disabled="busy" title="與隊友互動請使用主動行動自由描述" @click="toAction(p)"><GameIcon name="d20" :size="13" />主動行動</button>
                <button
                  class="small"
                  :disabled="busy || game.debateLoading || !!debateCooldownBlocked(s, p.rec.id)"
                  :title="debateCooldownBlocked(s, p.rec.id) ?? '就地發起 2.5D 實景卡牌舌戰（邏輯／威懾／魅惑三路線破防）'"
                  @click="launchDebate(p)"
                >
                  🗣️ {{ debateCooldownBlocked(s, p.rec.id) ? '舌戰（明日）' : '舌戰交涉' }}
                </button>
                <button class="small" :disabled="busy" title="打開話術典籍管理收藏的話術卡與牌組" @click="game.openDebateDeckDialog()">📖 話術典籍</button>
              </div>
            </template>
            <template v-else-if="!hostile(p)">
              <p v-if="squadOf(p.rec.id) && squadOf(p.rec.id)!.leader !== p.rec.id" class="muted">是{{ squadOf(p.rec.id)!.name }}的隊員，不單獨受雇；要找隊長整隊邀請，或請他們帶你同行。</p>
              <input v-model="text[p.rec.id]" placeholder="想說什麼、怎麼做（選填，會交給 AI 判定）" />
              <AbilityPicker v-model="use" />
              <div class="row acts">
                <button v-if="isGuildClerk(p.rec)" class="small primary" :disabled="busy" title="辦理冒險者階級查詢、晉升考核與公會業務" @click="game.guildDialog = 'desk'"><GameIcon name="trophy" :size="13" />公會櫃檯（晉升／職能）</button>
                <button v-if="isGuildClerk(p.rec)" class="small" :disabled="busy" title="查看與接取冒險者公會委託板上的任務" @click="game.guildDialog = 'board'"><GameIcon name="scroll" :size="13" />委託板</button>
                <button v-if="isInnKeeper(p.rec)" class="small primary" :disabled="busy || !!innStayBlocked()" :title="innStayBlocked() ?? `向${p.rec.name}辦理住店（${formatMoney(innCost(s))}），點擊直接進入長休`" @click="stayAtInnFromNpc"><GameIcon name="bed" :size="13" />住店（{{ formatMoney(innCost(s)) }}）</button>
                <button v-if="npcShopType(p.rec)" class="small primary" :disabled="busy" :title="`直接向${p.rec.name}購買物品或賣出貨物`" @click="openNpcShop(p)"><GameIcon name="store" :size="13" />{{ npcShopType(p.rec) === 'tavern' ? '買酒食／交易' : '購買／交易' }}</button>
                <button class="small" :disabled="busy" title="魅力檢定：聊得好會拉近關係，也可能聽到消息" @click="interact('chat', p)"><GameIcon name="message" :size="13" />聊天</button>
                <button
                  class="small"
                  :disabled="busy || game.debateLoading || !!debateCooldownBlocked(s, p.rec.id)"
                  :title="debateCooldownBlocked(s, p.rec.id) ?? '對其發起 2.5D 實景卡牌舌戰（可用上方輸入框填寫交涉目的）'"
                  @click="game.startDebate(p.rec.id, { playerGoal: text[p.rec.id]?.trim() || `說服${p.rec.name}答應你的請求`, contextKind: 'npc_talk' })"
                >
                  🗣️ {{ debateCooldownBlocked(s, p.rec.id) ? '舌戰（明日）' : '舌戰交涉' }}
                </button>
                <button class="small" :disabled="busy" title="打開話術典籍管理收藏的話術卡與牌組" @click="game.openDebateDeckDialog()">📖 話術典籍</button>
                <button class="small" :disabled="busy" title="把這個人加進主動行動的對象（第一位是主要對象），自由描述要做的事" @click="toAction(p)"><GameIcon name="d20" :size="13" />主動行動</button>
                <template v-if="squadOf(p.rec.id)?.leader === p.rec.id && !bound">
                  <button class="small" :disabled="busy || !!squadOpt(p.rec.id).invite.why" :title="squadOpt(p.rec.id).invite.why ?? `整隊 ${squadOpt(p.rec.id).size} 人入隊・魅力檢定，參考 DC ${squadOpt(p.rec.id).invite.dc}`" @click="squadAct('invite', p)"><GameIcon name="feather" :size="13" />整隊邀請</button>
                  <button class="small" :disabled="busy || !!squadOpt(p.rec.id).join.why" :title="squadOpt(p.rec.id).join.why ?? `跟著他們的隊伍・魅力檢定，參考 DC ${squadOpt(p.rec.id).join.dc}`" @click="squadAct('squad_join', p)"><GameIcon name="flag" :size="13" />請他們帶你同行</button>
                </template>
                <button v-else-if="p.kind === 'adventurer' && !p.staff && !squadOf(p.rec.id) && !isUnhireable(p.rec.id)" class="small" :disabled="busy || (bound && partyFull)" @click="startHire(p.rec.id)">
                  <GameIcon name="hand" :size="13" />{{ hiring === p.rec.id ? '收起' : bound ? '向主人提議雇用' : '雇用' }}
                </button>
                <button
                  v-if="inviteInfo(p.rec.id)"
                  class="small"
                  :disabled="busy || !inviteInfo(p.rec.id)!.canInvite"
                  :title="inviteInfo(p.rec.id)!.canInvite
                    ? `邀請${p.rec.name}直接入隊・魅力檢定，參考 DC ${inviteInfo(p.rec.id)!.dc}${inviteInfo(p.rec.id)!.isCommoner ? '（平民非戰鬥職業）' : ''}`
                    : (inviteInfo(p.rec.id)!.reason ?? '暫時無法邀請入隊')"
                  @click="doDirectInvite(p)"
                >
                  <GameIcon name="feather" :size="13" />邀請入隊
                </button>
                <template v-if="hasHomeHere && p.kind === 'commoner' && !p.staff && !p.rec.staff && !bound">
                  <select v-model="staffJob[p.rec.id]" class="small" aria-label="請他做什麼">
                    <option v-for="j in STAFF_JOBS" :key="j" :value="j">{{ jobName(j) }}</option>
                  </select>
                  <button class="small" :disabled="busy || !!staffInviteRefusal(s, p.rec.id)" :title="staffInviteRefusal(s, p.rec.id) ?? `請他來你家當${jobName(staffJob[p.rec.id] ?? 'maid')}・魅力檢定，參考 DC ${staffInviteDc(s, p.rec.id)}`" @click="inviteStaff(p)"><GameIcon name="home" :size="13" />請他來家裡做事</button>
                </template>
                <button v-if="canAskCohabit(p.rec)" class="small" :disabled="busy || !!cohabitRefusal(s, p.rec.id)" :title="cohabitRefusal(s, p.rec.id) ?? `請他搬進你的房子一起住・魅力檢定，參考 DC ${cohabitDc(s, p.rec.id)}`" @click="inviteCohabit(p)"><GameIcon name="heart" :size="13" />邀請他搬進來</button>
                <details class="more">
                  <summary class="small" title="獻媚、誘惑、偷竊、偷襲" aria-label="更多互動"><GameIcon name="more" :size="16" /></summary>
                  <div class="more-list">
                    <button class="small" :disabled="busy" title="魅力檢定：奉承、討好；失敗會降低親密度，對貴族更難" @click="interact('flatter', p)">獻媚</button>
                    <button class="small" :disabled="busy" title="魅力檢定：勾引、挑逗；對方信仰虔誠、戴著清心的護符比較難，越淫亂越容易。成功時親密度上升、對方淫亂 +1，失敗會降低親密度" @click="interact('seduce', p)">誘惑</button>
                    <button class="small" :disabled="busy || guarded(p, 'steal')" :title="guarded(p, 'steal') ? GUARDED : '靈巧檢定：偷錢或東西；被發現會降低親密度，在城裡還會提高衛兵警戒、降低聲望'" @click="interact('steal', p)">偷竊</button>
                    <button v-if="p.kind === 'adventurer' && !p.staff" class="small danger" :disabled="busy || guarded(p, 'attack')" :title="guarded(p, 'attack') ? GUARDED : '靈巧檢定：成功就先手開戰；被看到會有衛兵與聲望的後果'" @click="attack(p)">偷襲</button>
                  </div>
                </details>
              </div>
              <!-- 小隊的按鈕停用時，原因直接寫出來（滑鼠提示在手機上看不到） -->
              <p v-if="squadOf(p.rec.id)?.leader === p.rec.id && !bound && (squadOpt(p.rec.id).invite.why || squadOpt(p.rec.id).join.why)" class="muted why">
                <template v-if="squadOpt(p.rec.id).invite.why">整隊邀請：{{ squadOpt(p.rec.id).invite.why }}。</template>
                <template v-if="squadOpt(p.rec.id).join.why">請他們帶你同行：{{ squadOpt(p.rec.id).join.why }}。</template>
              </p>
              <div class="row">
                <select v-model="gift[p.rec.id]" class="small">
                  <option :value="undefined">選擇禮物…</option>
                  <option v-for="i in gifts" :key="i.name" :value="i.name">{{ i.name }} ×{{ i.qty }}</option>
                </select>
                <button class="small" :disabled="busy || !gift[p.rec.id]" @click="interact('gift', p)"><GameIcon name="gift" :size="13" />送禮</button>
                <span class="muted">{{ giftHint(p.rec) }}</span>
              </div>

              <div v-if="hiring === p.rec.id && candidateOf(p.rec.id) && bound" class="hire">
                <span>要價 {{ formatMoney(askingFor(candidateOf(p.rec.id)!)) }}・主人出錢</span>
                <span v-if="proposedToday(p.rec.id)" class="muted">主人今天不想再聽你提這個人</span>
                <template v-else>
                  <span class="muted">魅力檢定，參考 DC {{ proposeDcOf(p.rec.id) ?? '—' }}（上面的文字是你怎麼說服主人）</span>
                  <button class="small primary" :disabled="busy" @click="propose(p.rec.id)">向主人提議（魅力檢定）</button>
                </template>
              </div>
              <div v-else-if="hiring === p.rec.id && candidateOf(p.rec.id)" class="hire">
                <span>要價 {{ formatMoney(askingFor(candidateOf(p.rec.id)!)) }}<template v-if="candidateOf(p.rec.id)!.counter_cc">（還價）</template></span>
                <span v-if="candidateOf(p.rec.id)!.declined" class="muted">今天不想再談了</span>
                <template v-else>
                  <label>出價（{{ CURRENCY.short }}）<input v-model.number="offers[p.rec.id]" type="number" min="0" step="5" /></label>
                  <button class="small primary" :disabled="(offers[p.rec.id] ?? 0) > s.money_cc || busy" @click="hire(p.rec.id)">
                    {{ (offers[p.rec.id] ?? 0) >= askingFor(candidateOf(p.rec.id)!) ? `雇用（${formatMoney(offers[p.rec.id] ?? 0)}）` : '提出條件（魅力檢定）' }}
                  </button>
                </template>
              </div>
            </template>
            <template v-else>
              <p class="muted">{{ p.rec.name }}對你充滿敵意。</p>
              <div class="row">
                <button class="small" :disabled="busy" @click="toAction(p)"><GameIcon name="d20" :size="13" />主動行動</button>
                <button class="small" :disabled="busy || guarded(p, 'steal')" :title="guarded(p, 'steal') ? GUARDED : ''" @click="interact('steal', p)">偷竊</button>
                <button v-if="p.kind === 'adventurer' && !p.staff" class="small danger" :disabled="busy || guarded(p, 'attack')" :title="guarded(p, 'attack') ? GUARDED : ''" @click="attack(p)">偷襲</button>
              </div>
            </template>
          </div>
        </li>
      </ul>
    </FoldMenu>
    </div>
    <p v-if="partyFull" class="small muted">隊伍已滿（{{ partyMax(s) }} 人）<template v-if="!bound">：雇人或邀請時會先請你騰出位子</template>。</p>
    </template>
    <AppDialog :open="!!shopDialog" :title="shopDialog?.title ?? '商店交易'" icon="store" width="1400px" inline-error @close="shopDialog = null">
      <ShopDialog v-if="shopDialog" :key="`npc-shop-${shopDialog.type}-${s.location}-${s.time.day}`" :type="shopDialog.type" :loading="shopLoading" />
    </AppDialog>
  </section>
</template>

<style scoped>
.people .head { justify-content: space-between; }
.people h3 { margin: 0; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.people h3 :deep(.game-icon) { color: var(--accent); }
.fold { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding: 0; border: 0; background: none; font: inherit; color: inherit; text-align: left; cursor: pointer; min-height: 0; }
.fold .chev { transition: transform 0.15s; color: var(--muted) !important; }
.fold.open .chev { transform: rotate(90deg); }
.sub { font-size: var(--fs-xs); font-weight: normal; letter-spacing: 0; }
.acts button, .detail .row button { display: inline-flex; align-items: center; gap: 4px; }
/* 「⋯」：展開時把獻媚、偷竊、偷襲排在旁邊（同一列，放不下就換行），不浮在上面，才不會被摺疊區裁掉 */
.more { display: inline-flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.more > summary { list-style: none; cursor: pointer; padding: 2px 6px; color: var(--muted); border: 1px solid transparent; border-radius: 3px; }
.more > summary::-webkit-details-marker { display: none; }
.more > summary:hover, .more[open] > summary { color: var(--accent); border-color: var(--gold-lo); }
.more-list { display: inline-flex; flex-wrap: wrap; gap: 4px; }
.more-list button { white-space: nowrap; }
.line { gap: 3px 6px; cursor: pointer; flex-wrap: wrap; min-width: 0; }
.mini-sprite { width: 26px; height: 26px; object-fit: contain; image-rendering: pixelated; flex: none; background: rgba(120, 96, 68, 0.22); border-radius: 4px; border: 1px solid var(--border); }
.sprite-tag { opacity: 0.9; }
/* 標籤多時換到下一行，名字不會被擠掉；名字本身太長才省略 */
.line > * { flex-shrink: 0; }
.line > .name-tag, .line > .small.muted { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.line > .name-tag { flex-shrink: 1; min-width: 3em; }
.line > .small.muted { flex-shrink: 100; }
.line > .name-tag :deep(.name) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.known { color: var(--accent); border-color: var(--gold-lo); }
.known.bond-tag {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  color: color-mix(in srgb, var(--bond-color, var(--accent)) 62%, var(--text));
  border-color: color-mix(in srgb, var(--bond-color, var(--gold-lo)) 74%, var(--border));
  background: color-mix(in srgb, var(--bond-color, var(--accent)) 16%, var(--chip-bg));
  box-shadow: 0 0 6px var(--bond-glow, transparent);
}
.bond-tr-mark {
  display: inline-flex;
  align-items: center;
  font-size: 0.92em;
  line-height: 1;
}
.bond-tr-mark.ceremony {
  animation: bond-ceremony-pulse 2s ease-in-out infinite;
}
.bond-tr-note {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  width: fit-content;
  font-size: 0.72rem;
  font-weight: 700;
  color: color-mix(in srgb, var(--to-color, var(--accent)) 52%, var(--text));
  background: color-mix(in srgb, var(--to-color, var(--accent)) 14%, var(--chip-bg));
  border: 1px solid color-mix(in srgb, var(--to-color, var(--gold-lo)) 60%, var(--border));
}
.bond-tr-note.ceremony {
  color: color-mix(in srgb, #f43f5e 42%, var(--text));
  background: color-mix(in srgb, #f43f5e 18%, var(--chip-bg));
  border-color: color-mix(in srgb, #f43f5e 68%, var(--border));
}
@keyframes bond-ceremony-pulse {
  0%, 100% { opacity: 0.8; }
  50% { opacity: 1; }
}
.why { margin: 0; }
.filter { display: flex; gap: 4px; margin: 2px 0 4px; }
.filter button { min-height: 0; padding: 1px 10px; }
.filter button.on { border-color: var(--accent); color: var(--accent); background: #c99a4522; }
.bad { color: var(--danger); border-color: var(--danger); }
li.far .line, li.far .doing { opacity: 0.7; }
/* 正在做什麼：名字下面一行，對齊頭像右邊 */
.doing { padding-left: 34px; margin-top: -2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: pointer; }
li.open { background: #c99a4510; outline: 1px solid var(--gold-lo); border-radius: 3px; padding: 6px; }
.detail { display: grid; gap: 4px; margin-top: 4px; grid-template-columns: minmax(0, 1fr); }
.detail input, .detail select { min-width: 0; }
.detail > input { width: 100%; }
.hire { display: grid; gap: 4px; padding: 6px; border: 1px dashed var(--border); border-radius: 6px; }
.hire label { display: grid; gap: 2px; }
</style>

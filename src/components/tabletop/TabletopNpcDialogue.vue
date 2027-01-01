<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import {
  BOND_TIER_META,
  BOND_TYPE_META,
  ensureBondState,
  solidityTier,
  type BondTypeMeta,
  type RelationshipBondState,
} from '@/engine/bondWeb'
import { evaluateNpcAge, MAX_EDITABLE_AGE, MIN_EDITABLE_AGE, npcAgeTooltip } from '@/engine/age'
import { askingFor, directInvitePreview, proposeDc, squadOptions } from '@/engine/companions'
import { actionRules, attrName, genderName, homeRules, raceName, STAFF_JOBS, tagDef, type ShopType, type StaffJob } from '@/engine/data'
import {
  COMMISSION_CATEGORY_NAME,
  COMMISSION_RISK_NAME,
  commissionCurrentObjective,
  commissionsInvolvingNpc,
  npcGiverCommission,
} from '@/engine/commissions'
import { cellAt, cellName, position, questRunnableHere, type CellKind } from '@/engine/grid'
import { questSpot } from '@/engine/town'
import { affinityTable, itemValue, type InteractionKind } from '@/engine/interactions'
import { CURRENCY, formatMoney } from '@/engine/money'
import { npcRecord, npcTitle } from '@/engine/npcs'
import { isGuarded, isHostile, isUnhireable, TALK_RANGE, type PresentNpc } from '@/engine/population'
import { npcActivity } from '@/engine/activities'
import { inActiveSquad } from '@/engine/squads'
import { jobName, staffInviteDc, staffInviteRefusal } from '@/engine/staff'
import { cohabitDc, cohabitRefusal } from '@/engine/cohabit'
import { facilityKindOfNpc, isGuildClerk, isInnKeeper, shopPlace, shopTypeOfNpc } from '@/engine/trade'
import { innCost, longRestBlocked } from '@/engine/rest'
import { shopTitle } from '@/engine/shopNames'
import { isBound, partyRoom } from '@/engine/party'
import { canPlayerConfess, isLover } from '@/engine/campEvents'
import { canMarry, isSpouse } from '@/engine/marriage'
import { isInCampMap } from '@/engine/campMaps'
import { allRosterMembers, previewCampCommonerRecruit } from '@/engine/campRoster'
import { LIFE_SKILL_DEFS } from '@/engine/lifeSkills'
import { ensureRelationship } from '@/engine/social'
import { npcPerksOf, perksOf } from '@/engine/perks'
import {
  buyFromCommonerTrader,
  canLearnLifeSkillFrom,
  learnLifeSkillFromNpc,
  listCommonerTradeGoods,
  npcProfessionBadge,
  resolveNpcProfession,
  STREET_STALL_META,
  type StreetStallKind,
} from '@/engine/npcProfessions'
import { debateCooldownBlocked } from '@/engine/debate'
import { listDebateGoalsForNpc, type DebateGoalOption } from '@/engine/debateGoals'
import { evaluateSponsorRequest } from '@/engine/nobility'
import { playWaxSealStamp } from '@/fx/nobilitySfx'
import {
  buyFromSpecialtyFoodNpc,
  buyFromStallVendor,
  listSellableToFarmer,
  listSpecialtyFoodGoods,
  listStallGoods,
  sellToSpecialtyFoodNpc,
  sellToStallVendor,
} from '@/engine/vegetableMarket'
import type { NpcRecord } from '@/engine/types'
import { parseUse, useGame } from '@/stores/game'
import { useSettings } from '@/stores/settings'
import { floatText } from '@/fx/fx'
import { stateKey } from '@/fx/seen'
import AbilityPicker from '@/components/AbilityPicker.vue'
import AppDialog from '@/components/AppDialog.vue'
import ShopDialog from '@/components/items/ShopDialog.vue'
import NameTag from '@/components/NameTag.vue'
import Avatar from '@/components/ui/Avatar.vue'
import GameIcon from '@/components/ui/GameIcon.vue'
import { classifyNpcSprite, npcCharSpriteUrl } from '@/components/ui/npcSprites'

const emit = defineEmits<{
  openFacility: [kind: CellKind]
  openRest: []
  openTravel: []
}>()

const game = useGame()
const settings = useSettings()
const s = computed(() => game.state!)

/** 依駐守建築類型提供一鍵建築互動按鈕設定（涵蓋非純商店類與複合服務建築） */
const FACILITY_BUTTONS: Partial<Record<CellKind, { label: string; title: string; icon: 'bed' | 'inn' | 'sparkle' | 'heart' | 'coins' | 'map' | 'compass' | 'store'; action: 'inn_rest' | 'rest' | 'travel' | 'facility' }>> = {
  inn: { label: '住店', title: '辦理入住旅店，直接進入長休', icon: 'bed', action: 'inn_rest' },
  tavern: { label: '酒館服務／招人', title: '打聽情報、查看酒館招募與場所互動', icon: 'inn', action: 'facility' },
  temple: { label: '神殿祈福／治療', title: '向神官請求治療、祈福、淨化或儀式服務', icon: 'sparkle', action: 'facility' },
  brothel: { label: '進入娼館', title: '查看娼館服務、受訓與相關互動', icon: 'heart', action: 'facility' },
  bathhouse: { label: '浴場泡澡', title: '進入浴場泡澡放鬆與恢復狀態', icon: 'sparkle', action: 'facility' },
  bank: { label: '錢莊服務', title: '開啟錢莊存取款與金融服務', icon: 'coins', action: 'facility' },
  stable: { label: '驛站／啟程旅行', title: '查看大陸路線與出發旅行', icon: 'map', action: 'travel' },
  gate: { label: '出城／啟程旅行', title: '從城門出發前往其他地區', icon: 'compass', action: 'travel' },
  tattoo: { label: '紋身／魔紋工坊', title: '進行紋身與魔紋繪製服務', icon: 'sparkle', action: 'facility' },
  carver: { label: '符紋雕琢', title: '開啟符紋與雕琢服務', icon: 'sparkle', action: 'facility' },
  adult_shop: { label: '情趣工坊服務', title: '查看店內特殊設施與服務', icon: 'store', action: 'facility' },
}

const innRestBlocked = computed(() => {
  if (!game.state || !targetNpc.value || !isInnKeeper(targetNpc.value.rec)) return null
  const blocked = longRestBlocked(s.value, 'inn', { fromInnNpc: true })
  if (blocked) return blocked
  if (s.value.money_cc < innCost(s.value)) return `旅費不足（需 ${formatMoney(innCost(s.value))}）`
  return null
})

const facilityService = computed(() => {
  const npc = targetNpc.value
  if (!npc) return null
  const kind = facilityKindOfNpc(npc.rec)
  if (!kind || kind === 'guild') return null
  const meta = FACILITY_BUTTONS[kind]
  if (!meta) return null
  if (kind === 'inn') {
    const costText = formatMoney(innCost(s.value))
    return {
      kind,
      ...meta,
      label: `住店（${costText}）`,
      title: innRestBlocked.value ?? `向${npc.rec.name}辦理入住（${costText}），點擊直接進入長休`,
    }
  }
  return { kind, ...meta }
})

async function triggerFacilityService() {
  const svc = facilityService.value
  if (!svc) return
  if (svc.action === 'inn_rest') {
    const started = await game.startCampLongRest('inn', { fromInnNpc: true })
    if (started) game.closeNpcDialogue(false)
  } else if (svc.action === 'rest') {
    game.closeNpcDialogue(false)
    emit('openRest')
  } else if (svc.action === 'travel') {
    game.closeNpcDialogue(false)
    emit('openTravel')
  } else {
    game.closeNpcDialogue(false)
    emit('openFacility', svc.kind)
  }
}

const targetNpc = computed<PresentNpc | null>(() => {
  const id = game.dialogueNpcId
  if (!id || !game.state) return null
  return game.here.find((p) => p.rec.id === id) ?? null
})

// 若目標離開區域，自動收起對話面板（延後到 post flush，避免元件 setup 同步改寫父層 v-if 條件）
watch(
  () => [game.dialogueNpcId, targetNpc.value] as const,
  ([id, npc]) => {
    if (id && !npc) game.closeNpcDialogue()
  },
  { immediate: true, flush: 'post' },
)

const busy = computed(() =>
  !game.state
  || !!s.value.pendingAction
  || game.judging
  || !!s.value.pendingMark
  || !!s.value.pendingMasterEvent
  || !!s.value.pendingDefeat,
)

const headEl = ref<HTMLElement | null>(null)
const rel = (id: string) => s.value.relationships?.[id]

// 隱性好感變動時在頭像姓名列旁飄出有溫度的提示（不在前台暴露數字）
watch(
  () => {
    const id = targetNpc.value?.rec.id
    return [stateKey(game.state), id ?? '', id ? (rel(id)?.affinity ?? '') : ''] as const
  },
  ([key, id, now], old) => {
    if (!old || old[0] !== key || !id || old[1] !== id || old[2] === '' || now === '' || old[2] === now) return
    const d = Number(now) - Number(old[2])
    const label = d > 0 ? (d >= 8 ? '♥ 心意升溫' : '♥ 羈絆加深') : (d <= -8 ? '💔 心生芥蒂' : '💔 印象轉冷')
    floatText(headEl.value, label, { color: d > 0 ? '#ff8cc8' : '#a89a84' })
  },
)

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

// 確保當前對話對象在已認識時已完成羈絆狀態初始化／同步（放於 watch，避免在 computed 渲染期寫入狀態）
watch(
  () => {
    const id = targetNpc.value?.rec.id
    if (!id || !game.state) return ''
    const r = rel(id)
    if (!r) return ''
    return `${stateKey(game.state)}|${id}|${r.bond ? 1 : 0}|${r.bond?.causeTag ? 1 : 0}|${r.bond?.innerView ? 1 : 0}|${r.romance ?? ''}|${s.value.npcs?.[id]?.hostile ? 1 : 0}|${s.value.flags?.[`camp:lover:${id}`] ? 1 : 0}|${s.value.flags?.[`camp:spouse:${id}`] ? 1 : 0}`
  },
  () => {
    const id = targetNpc.value?.rec.id
    if (id && game.state && needsBondSync(id)) {
      ensureBondState(s.value, id)
    }
  },
  { immediate: true },
)

interface TargetBondDisplay {
  bond: RelationshipBondState
  meta: BondTypeMeta
  tierLabel: string
  tierTooltip: string
  tooltip: string
  transition: {
    awaitingCeremony: boolean
    fromLabel: string
    toLabel: string
    pct: number
    toColor: string
    tooltip: string
  } | null
}

const targetBondInfo = computed<TargetBondDisplay | null>(() => {
  const npc = targetNpc.value
  if (!npc || !game.state) return null
  const r = rel(npc.rec.id)
  if (!r) return null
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
  const tipLines: string[] = [`${meta.icon} ${meta.label}${meta.tier >= 0 ? `（${BOND_TIER_META[meta.tier].label}）` : ''}｜${tier.label}`]
  if (bond.causeTag) tipLines.push(`連線成因：${bond.causeTag}`)
  if (bond.innerView) tipLines.push(`對方眼中：${bond.innerView}`)

  let transition: TargetBondDisplay['transition'] = null
  if (bond.transition) {
    const tr = bond.transition
    const fromMeta = BOND_TYPE_META[tr.from]
    const toMeta = BOND_TYPE_META[tr.to]
    const pct = Math.max(0, Math.min(100, Math.round((tr.progress / Math.max(1, tr.required)) * 100)))
    const awaitingCeremony = !!tr.awaitingCeremony
    const trTip = [
      awaitingCeremony
        ? `羈絆轉變已達滿格（${fromMeta.label} → ${toMeta.label}）：於長休夜話或當面傾訴心跡即可定情`
        : `轉變軌道已鎖定：${fromMeta.label} → ${toMeta.label}（持續累積相關共同記憶即可完成蛻變）`,
      bond.innerView ? `對方眼中：${bond.innerView}` : '',
    ].filter(Boolean).join('\n')
    transition = {
      awaitingCeremony,
      fromLabel: fromMeta.label,
      toLabel: toMeta.label,
      pct,
      toColor: toMeta.color,
      tooltip: trTip,
    }
  }

  return {
    bond,
    meta,
    tierLabel: tier.label,
    tierTooltip: `羈絆堅硬度・${tier.label}：${tier.desc}`,
    tooltip: tipLines.join('\n'),
    transition,
  }
})

const doing = computed(() => (targetNpc.value ? npcActivity(s.value, targetNpc.value, game.area) : ''))
const runnableTownQuests = computed(() => {
  if (!targetNpc.value) return []
  return (s.value.quests ?? []).filter(
    (q) => q.status === 'accepted' && q.area === 'town' && questRunnableHere(s.value, { ...q, spot: questSpot(q) }),
  )
})
function runQuestFromNpc(questId: string) {
  game.focusNpcId = null
  game.doTownQuest(questId)
}
const spriteInfo = computed(() => (targetNpc.value ? classifyNpcSprite(targetNpc.value.rec, { staff: targetNpc.value.staff, outfitContext: { state: s.value, area: game.area } }) : null))
const spriteUrl = computed(() => (targetNpc.value ? npcCharSpriteUrl(targetNpc.value.rec, { staff: targetNpc.value.staff, outfitContext: { state: s.value, area: game.area } }, 'idle_down') : ''))
const hostile = computed(() => (targetNpc.value ? isHostile(s.value, targetNpc.value.rec) : false))
const captive = computed(() => (targetNpc.value ? !!s.value.captives?.npcs.includes(targetNpc.value.rec.id) : false))
const tags = computed(() => (targetNpc.value?.rec.tags ?? []).map((t) => tagDef(t)).filter((t) => !!t))
const profBadge = computed(() => (targetNpc.value ? npcProfessionBadge(targetNpc.value.rec) : null))
const profId = computed(() => (targetNpc.value ? resolveNpcProfession(targetNpc.value.rec) : null))
const npcAgeEval = computed(() => {
  void game.stepTick
  return targetNpc.value ? evaluateNpcAge(s.value, targetNpc.value.rec.id, targetNpc.value.rec) : null
})
const npcAgeTip = computed(() => (npcAgeEval.value ? npcAgeTooltip(npcAgeEval.value) : ''))

// ---- 對話框頂部快捷修改 NPC 年齡 ----
const editingNpcAge = ref(false)
const npcAgeDraft = ref<number | string>(20)
watch(() => targetNpc.value?.rec.id, () => {
  editingNpcAge.value = false
})
function startEditNpcAge() {
  if (!npcAgeEval.value) return
  npcAgeDraft.value = npcAgeEval.value.age
  editingNpcAge.value = true
}
function saveEditNpcAge() {
  if (!targetNpc.value) return
  const parsed = Number(npcAgeDraft.value)
  if (!Number.isFinite(parsed) || parsed < MIN_EDITABLE_AGE || parsed > MAX_EDITABLE_AGE) return
  game.editNpcAge(targetNpc.value.rec.id, Math.round(parsed))
  editingNpcAge.value = false
}

// ---- 全 NPC 通用請教生活技藝（低於對方熟練度有效，熟練度越高經驗越低） ----
const learnCheck = computed(() => {
  void game.stepTick
  return targetNpc.value ? canLearnLifeSkillFrom(s.value, targetNpc.value.rec) : null
})
const profFeedback = ref('')

function learnFromTargetNpc() {
  if (!targetNpc.value) return
  const res = learnLifeSkillFromNpc(s.value, targetNpc.value.rec)
  if (!res.ok) {
    profFeedback.value = res.error ?? '目前無法請教。'
    return
  }
  game.stepTick += 1
  profFeedback.value = `📖 ${res.summary ?? '請教完成！'}`
  floatText(headEl.value, `${res.profile.skillIcon} +${res.gain?.gainedXp ?? 0} EXP`, { color: '#7ef0a6' })
}

// ---- 平民例外交易（僅漁夫／獵人）＆ 街邊駐守攤主／肉鋪／麵包房直接交易 ----
const isCommonerTrader = computed(() => profId.value === 'fisher' || profId.value === 'hunter')
const isStallVendor = computed(() => profId.value === 'stall_vendor' || !!targetNpc.value?.rec.stallKind)
const vendorStallKind = computed<StreetStallKind>(() => targetNpc.value?.rec.stallKind ?? 'produce')
const vendorStallMeta = computed(() => STREET_STALL_META[vendorStallKind.value])

const specialtyFoodKind = computed<'butcher' | 'bakery' | null>(() => {
  const rec = targetNpc.value?.rec
  if (!rec) return null
  const fac = facilityKindOfNpc(rec)
  if (fac === 'butcher' || rec.spot === 'butcher' || rec.keeper === 'butcher') return 'butcher'
  if (fac === 'bakery' || rec.spot === 'bakery' || rec.keeper === 'bakery') return 'bakery'
  return null
})
const foodTradeOpen = ref(false)
const foodSubTab = ref<'prepared' | 'ingredients' | 'sell'>('prepared')
const foodPreparedGoods = computed(() => {
  void game.stepTick
  return specialtyFoodKind.value ? listSpecialtyFoodGoods(s.value, specialtyFoodKind.value, 'prepared') : []
})
const foodIngGoods = computed(() => {
  void game.stepTick
  return specialtyFoodKind.value ? listSpecialtyFoodGoods(s.value, specialtyFoodKind.value, 'ingredients') : []
})
function doBuySpecialtyFood(itemName: string, qty: number) {
  if (!targetNpc.value || !specialtyFoodKind.value) return
  const res = buyFromSpecialtyFoodNpc(s.value, specialtyFoodKind.value, targetNpc.value.rec, itemName, qty)
  if (!res.ok) {
    profFeedback.value = res.error ?? '購買失敗。'
    return
  }
  game.stepTick += 1
  profFeedback.value = `「包好囉！【${itemName}】×${qty}，一共 ${formatMoney(res.totalCost ?? 0)}，慢用！」`
}
function doSellSpecialtyFood(itemName: string, qty: number) {
  if (!targetNpc.value || !specialtyFoodKind.value) return
  const res = sellToSpecialtyFoodNpc(s.value, specialtyFoodKind.value, targetNpc.value.rec, itemName, qty)
  if (!res.ok) {
    profFeedback.value = res.error ?? '賣出失敗。'
    return
  }
  game.stepTick += 1
  profFeedback.value = `「好鮮貨！【${itemName}】×${qty} 我收下了，這是 ${formatMoney(res.totalEarned ?? 0)}！」`
}
function eatFoodItemNow(name: string) {
  game.eatMealItem(name, 'pc')
}

const commonerTradeOpen = ref(false)
const commonerGoods = computed(() => {
  void game.stepTick
  return targetNpc.value && isCommonerTrader.value ? listCommonerTradeGoods(s.value, targetNpc.value.rec) : []
})
function doBuyCommoner(itemName: string, qty: number) {
  if (!targetNpc.value) return
  const res = buyFromCommonerTrader(s.value, targetNpc.value.rec, itemName, qty)
  if (!res.ok) {
    profFeedback.value = res.error ?? '購買失敗。'
    return
  }
  game.stepTick += 1
  profFeedback.value = `🪙 已向${targetNpc.value.rec.name}買下【${itemName}】×${qty}（${formatMoney(res.totalCost ?? 0)}）。`
}

const stallTradeOpen = ref(false)
const stallSubTab = ref<'buy' | 'sell'>('buy')
const stallGoods = computed(() => {
  void game.stepTick
  return isStallVendor.value ? listStallGoods(s.value, vendorStallKind.value) : []
})
const stallSellables = computed(() => {
  if (!targetNpc.value || (!stallTradeOpen.value && !foodTradeOpen.value)) return []
  void game.stepTick
  return listSellableToFarmer(s.value)
})
function doBuyStall(itemName: string, qty: number) {
  if (!targetNpc.value) return
  const res = buyFromStallVendor(s.value, vendorStallKind.value, itemName, qty, targetNpc.value.rec)
  if (!res.ok) {
    profFeedback.value = res.error ?? '購買失敗。'
    return
  }
  game.stepTick += 1
  profFeedback.value = `🧺 已在${vendorStallMeta.value.stallName}買下【${itemName}】×${qty}（${formatMoney(res.totalCost ?? 0)}）。`
}
function doSellStall(itemName: string, qty: number) {
  if (!targetNpc.value) return
  const res = sellToStallVendor(s.value, vendorStallKind.value, itemName, qty, targetNpc.value.rec)
  if (!res.ok) {
    profFeedback.value = res.error ?? '賣出失敗。'
    return
  }
  game.stepTick += 1
  profFeedback.value = `🪙 已賣給${targetNpc.value.rec.name}【${itemName}】×${qty}，進帳 ${formatMoney(res.totalEarned ?? 0)}。`
}

const GUARDED = '身邊戒備森嚴，找不到下手的機會'
const guarded = (p: PresentNpc, kind: 'attack' | 'steal') => isGuarded(p.rec.id, kind)
const squadOf = (id: string) => inActiveSquad(s.value, id)
const squadOpt = (id: string) => squadOptions(s.value, id)

function whereIs(p: PresentNpc): string {
  const me = position(s.value)
  const dx = p.x - me.x
  const dy = p.y - me.y
  const dir = `${dx < 0 ? '西' : dx > 0 ? '東' : ''}${dy < 0 ? '北' : dy > 0 ? '南' : ''}`
  const cell = cellAt(game.area, p.x, p.y)
  return `在${dir ? `${dir}方` : '這裡'}的${cell ? cellName(cell.kind) : '某處'}（${p.dist} 格）`
}

// ---- 互動表單 ----
const text = reactive<Record<string, string>>({})
const gift = reactive<Record<string, string>>({})
const use = ref('')
const gifts = computed(() => s.value.inventory.filter((i) => i.qty > 0))

function interact(kind: InteractionKind | 'invite' | 'squad_join', p: PresentNpc) {
  const id = p.rec.id
  const u = parseUse(use.value)
  void game.perform({
    kind,
    target: id,
    text: text[id] ?? '',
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

function attack(p: PresentNpc) {
  if (confirm(`偷襲${p.rec.name}？被人看到的話，這裡與${p.rec.name}常去的地方都會提高警戒、降低聲望。`)) {
    interact('attack', p)
  }
}

function toAction(p: PresentNpc) {
  const max = actionRules.kinds.free.max_targets ?? 1
  if (!game.actionTargets.includes(p.rec.id)) {
    if (game.actionTargets.length >= max) game.flash(`主動行動最多 ${max} 個對象，先移掉一位`)
    else game.actionTargets = [...game.actionTargets, p.rec.id]
  }
  game.closeNpcDialogue(true)
  document.querySelector('.action-bar')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  document.querySelector<HTMLTextAreaElement>('.action-bar textarea.free')?.focus({ preventScroll: true })
}

// ---- 商店交易 ----
const shopDialog = ref<{ type: ShopType; title: string } | null>(null)
const shopLoading = ref(false)
function npcShopType(rec: NpcRecord): ShopType | null {
  return shopTypeOfNpc(rec)
}
async function openNpcShop(p: PresentNpc) {
  const type = npcShopType(p.rec)
  if (!type) return
  game.shopState(type)
  const title = p.rec.spot === 'apothecary'
    ? '草藥藥劑鋪'
    : p.rec.spot === 'cobbler'
      ? '鞋匠鋪'
      : isInnKeeper(p.rec)
        ? shopTitle(shopPlace(s.value).id, 'inn').name
        : shopTitle(shopPlace(s.value).id, type).name
  shopDialog.value = { type, title: `${title}・${p.rec.name}` }
  shopLoading.value = settings.designs('shop')
  await game.flavorShop(type)
  shopLoading.value = false
}

// ---- 雇用、家僕與同居 ----
const candidates = computed(() => {
  const today = s.value.taverns?.[s.value.location]
  return today?.day === s.value.time.day ? today.candidates : []
})
const offers = reactive<Record<string, number>>({})
const hiring = ref<string | null>(null)
const debateOpen = ref(false)
const debateGoal = ref('')
const selectedDebateGoalKey = ref<string>('')
const debateGoalOptions = computed<DebateGoalOption[]>(() => {
  if (!targetNpc.value) return []
  return listDebateGoalsForNpc(s.value, targetNpc.value.rec)
})
const activeDebateGoalOption = computed<DebateGoalOption | null>(() => {
  const opts = debateGoalOptions.value
  if (!opts.length) return null
  return opts.find((o) => `${o.kind}:${o.payload?.commissionId ?? ''}` === selectedDebateGoalKey.value) ?? opts[0] ?? null
})
watch(() => targetNpc.value?.rec.id, () => {
  debateOpen.value = false
  selectedDebateGoalKey.value = ''
  debateGoal.value = ''
})
function selectDebateGoalOption(opt: DebateGoalOption) {
  selectedDebateGoalKey.value = `${opt.kind}:${opt.payload?.commissionId ?? ''}`
  debateGoal.value = opt.kind === 'free_custom' ? '' : opt.goalText
}
function blockedStylesShortLabel(opt: DebateGoalOption): string {
  if (!opt.blockedStyles.length) return ''
  const map = { logic: '邏輯', intimidate: '威懾', charm: '魅惑' } as const
  return `🔒${opt.blockedStyles.map((st) => map[st]).join('/')}無效`
}

async function launchDebate(npc: PresentNpc) {
  const picked = activeDebateGoalOption.value
  const goal = (debateGoal.value.trim() || picked?.goalText || text[npc.rec.id]?.trim() || `說服${npc.rec.name}答應你的請求`)
  debateOpen.value = false
  debateGoal.value = ''
  const res = await game.startDebate(npc.rec.id, {
    playerGoal: goal,
    goalKind: picked?.kind,
    commissionId: picked?.payload?.commissionId,
    contextKind: 'npc_talk',
  })
  if (res && !res.ok && res.error && res.error !== '已取消舌戰準備') {
    game.flash(res.error, 2600)
  }
}

const nobleSponsorCheck = computed(() => {
  void game.stepTick
  if (!targetNpc.value) return null
  return evaluateSponsorRequest(s.value, targetNpc.value.rec)
})
function requestNobleSponsorFromTarget() {
  if (!targetNpc.value || busy.value) return
  const res = game.requestNobleEndorsement(targetNpc.value.rec.id)
  if (res.ok) playWaxSealStamp()
}
const partyFull = computed(() => partyRoom(s.value) < 1)

// ---- 隊友關係徽章與好感 ≥ 80 玩家主動告白成為情侶 ----
const isActivePartyMember = computed(() =>
  !!targetNpc.value && s.value.party.some((m) => m.id === targetNpc.value!.rec.id),
)
const partyMemberOfTarget = computed(() =>
  targetNpc.value ? allRosterMembers(s.value).find((m) => m.id === targetNpc.value!.rec.id && !m.isPlayer) ?? null : null,
)
const reserveMemberOfTarget = computed(() =>
  targetNpc.value ? (s.value.campReserve ?? []).find((m) => m.id === targetNpc.value!.rec.id) ?? null : null,
)
const isCampCompanion = computed(() => !!partyMemberOfTarget.value)
const campRecruitPreview = computed(() => {
  if (!targetNpc.value || bound.value || inCamp.value) return null
  if (targetNpc.value.kind !== 'commoner' || targetNpc.value.staff || partyMemberOfTarget.value) return null
  return previewCampCommonerRecruit(s.value, targetNpc.value.rec)
})
const directInviteInfo = computed(() => {
  void game.stepTick
  if (!targetNpc.value || bound.value || inCamp.value) return null
  const info = directInvitePreview(s.value, targetNpc.value.rec.id)
  return info.eligible ? info : null
})
function doDirectInvite(npc: PresentNpc) {
  if (busy.value) return
  if (!s.value.relationships?.[npc.rec.id]) {
    ensureRelationship(s.value, npc.rec)
  }
  game.requireRoom(1, `邀請${npc.rec.name}`, () => {
    void game.perform({
      kind: 'invite',
      target: npc.rec.id,
      text: text[npc.rec.id] ?? '',
    })
    text[npc.rec.id] = ''
  })
}
async function doRecruitCampCommoner(npcId: string) {
  if (busy.value) return
  const res = game.recruitCommonerToCamp(npcId)
  if (!res.ok) {
    game.flash(res.error || '邀請失敗')
    return
  }
  game.closeNpcDialogue()
}
const targetIsSpouse = computed(() => (targetNpc.value ? isSpouse(s.value, targetNpc.value.rec.id) : false))
const targetIsLover = computed(() => (targetNpc.value ? isLover(s.value, targetNpc.value.rec.id) : false))
const canConfessTarget = computed(() => (targetNpc.value ? canPlayerConfess(s.value, targetNpc.value.rec.id) : false))
const marryCheck = computed(() => (targetNpc.value ? canMarry(s.value, targetNpc.value.rec.id) : { ok: false }))
const canMarryTarget = computed(() => marryCheck.value.ok)
const confessOpen = ref(false)
const confessWords = ref('')
const confessResult = ref('')
const proposeOpen = ref(false)
const proposeVow = ref('')
const inCamp = computed(() => isInCampMap(s.value))

watch(() => targetNpc.value?.rec.id, () => {
  confessOpen.value = false
  confessWords.value = ''
  confessResult.value = ''
  proposeOpen.value = false
  proposeVow.value = ''
  profFeedback.value = ''
  commonerTradeOpen.value = false
  stallTradeOpen.value = false
  foodTradeOpen.value = false
})

function submitPlayerConfess() {
  if (!targetNpc.value || !canConfessTarget.value) return
  const words = confessWords.value.trim()
  if (!words) return
  const res = game.confessToCompanion(targetNpc.value.rec.id, words)
  if (res?.changed) {
    confessOpen.value = false
    confessWords.value = ''
    confessResult.value = res.banner
  }
}

function submitPlayerProposal() {
  if (!targetNpc.value || !canMarryTarget.value) return
  const vow = proposeVow.value.trim()
  const name = targetNpc.value.rec.name
  game.marryCompanion(targetNpc.value.rec.id, 'companion', vow || undefined)
  proposeOpen.value = false
  proposeVow.value = ''
  confessResult.value = `💍 你與 ${name} 許下誓言，正式結為配偶！（獲得「新婚祝福」）`
}
const bound = computed(() => isBound(s.value))
const hasHomeHere = computed(() => Object.values(s.value.homes ?? {}).some((h) => h.location === s.value.location && !h.master))
const staffJob = reactive<Record<string, StaffJob>>({})

watch(() => game.dialogueNpcId, () => {
  hiring.value = null
  use.value = ''
})

function inviteStaff(p: PresentNpc) {
  void game.perform({ kind: 'staff_invite', target: `${p.rec.id}:${staffJob[p.rec.id] ?? 'maid'}`, text: text[p.rec.id] ?? '' })
  text[p.rec.id] = ''
}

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
  game.requireRoom(1, `雇用${npcRecord(s.value, id)?.name ?? ''}`, async () => {
    await game.hire(id, offer, say)
    hiring.value = null
  })
}

function squadAct(kind: 'invite' | 'squad_join', p: PresentNpc) {
  const o = squadOpt(p.rec.id)
  const name = squadOf(p.rec.id)?.name ?? ''
  if (kind === 'invite') game.requireRoom(o.invite.need, `整隊邀請${name}`, () => interact('invite', p))
  else game.requireRoom(o.join.need, `跟著${name}同行`, () => interact('squad_join', p), true)
}

function closeDialogue() {
  game.closeNpcDialogue(false)
}

// ---- 臨時委託（公開／兩段式隱秘試探套話／交付／目標關聯） ----
const giverCommission = computed(() => {
  void game.stepTick
  const npc = targetNpc.value
  return npc ? npcGiverCommission(s.value, npc.rec.id) : undefined
})

const involvedCommissions = computed(() => {
  void game.stepTick
  const npc = targetNpc.value
  if (!npc) return []
  return commissionsInvolvingNpc(s.value, npc.rec.id).filter((c) => c.giverId !== npc.rec.id && (c.status === 'accepted' || c.status === 'ready'))
})

async function probeHiddenCommission() {
  const npc = targetNpc.value
  const c = giverCommission.value
  if (!npc || !c || busy.value) return
  const custom = (text[npc.rec.id] ?? '').trim()
  if (custom) text[npc.rec.id] = ''
  await game.inquireCommission(npc.rec.id, custom || undefined)
}

function locateNpc(npcId?: string) {
  if (!npcId) return
  game.closeNpcDialogue(false)
  game.panCameraToNpc(npcId)
}

function abandonGiverCommission(id: string, title: string) {
  if (confirm(`確定要放棄臨時委託「${title}」嗎？`)) game.abandonCommission(id)
}

function submitCommissionTurnIn(id: string) {
  const npc = targetNpc.value
  if (!npc || busy.value) return
  const custom = (text[npc.rec.id] ?? '').trim()
  if (custom) text[npc.rec.id] = ''
  game.turnInCommission(id, custom || undefined)
}

function onEsc(e: KeyboardEvent) {
  if (e.key !== 'Escape') return
  if (shopDialog.value) return
  if (game.dialogueNpcId) {
    e.preventDefault()
    closeDialogue()
  }
}

onMounted(() => window.addEventListener('keydown', onEsc))
onBeforeUnmount(() => window.removeEventListener('keydown', onEsc))
</script>

<template>
  <section
    v-if="targetNpc"
    :key="targetNpc.rec.id"
    class="wc3-npc-dialogue"
    role="dialog"
    :aria-label="`與 ${targetNpc.rec.name} 對話`"
  >
      <!-- 魔獸爭霸 3 同款左右雙重鍛鐵鏈，自螢幕頂部垂降並鎖扣在木框頂部 -->
      <div class="dlg-chain left" aria-hidden="true">
        <span class="dlg-chain-links" />
        <span class="dlg-chain-shackle" />
      </div>
      <div class="dlg-chain right" aria-hidden="true">
        <span class="dlg-chain-links" />
        <span class="dlg-chain-shackle" />
      </div>

      <div class="dlg-plaque">
        <!-- 深紅棕斜紋木質鎏金頂欄（與頂部 DM 三翼掛牌風格完全統一） -->
        <header ref="headEl" class="dlg-head">
          <div class="head-left">
            <Avatar :id="targetNpc.rec.id" :size="28" />
            <img
              v-if="spriteUrl"
              class="mini-sprite"
              :src="spriteUrl"
              :alt="spriteInfo?.label ?? targetNpc.rec.name"
              :title="spriteInfo?.label"
            />
            <NameTag :id="targetNpc.rec.id" class="dlg-name" />
            <span v-if="profBadge?.isStationed" class="head-chip emerald" title="固定駐守類 NPC">◆ 駐守</span>
            <span v-if="profBadge" class="head-chip role">{{ profBadge.icon }} {{ profBadge.label }}</span>
            <span v-else-if="spriteInfo" class="head-chip role">{{ spriteInfo.label }}</span>
            <span v-if="!profBadge || npcTitle(targetNpc.rec) !== profBadge.label" class="head-title">{{ npcTitle(targetNpc.rec) }}</span>
            <span v-if="captive" class="head-chip bad">被制伏</span>
            <span v-else-if="hostile" class="head-chip bad">敵對</span>
            <span
              v-if="squadOf(targetNpc.rec.id)"
              class="head-chip squad"
              :title="squadOf(targetNpc.rec.id)!.leader === targetNpc.rec.id ? '小隊隊長' : '小隊隊員'"
            >
              <GameIcon name="flag" :size="10" />{{ squadOf(targetNpc.rec.id)!.name }}<template v-if="squadOf(targetNpc.rec.id)!.leader === targetNpc.rec.id">・隊長</template>
            </span>
            <span v-for="t in tags" :key="t.name" class="head-chip tag" :title="t.ai_hint">{{ t.emoji }}{{ t.name }}</span>
            <template v-if="targetBondInfo">
              <span
                class="head-chip bond-badge"
                :style="{ '--bond-color': targetBondInfo.meta.color, '--bond-glow': targetBondInfo.meta.glowColor }"
                :title="targetBondInfo.tooltip"
              >
                {{ targetBondInfo.meta.icon }} {{ targetBondInfo.meta.label }}
              </span>
              <span
                class="head-chip bond-tier"
                :style="{ '--bond-color': targetBondInfo.meta.color }"
                :title="targetBondInfo.tierTooltip"
              >
                {{ targetBondInfo.tierLabel }}
              </span>
            </template>
          </div>

          <div class="head-right">
            <span v-if="doing && !captive" class="head-doing" :title="doing">{{ doing }}</span>
            <button
              type="button"
              class="dlg-close"
              title="結束對話並收起（Esc）"
              aria-label="結束對話"
              @click="closeDialogue"
            >✕</button>
          </div>
        </header>

        <!-- 進行中的羈絆轉變微型動態提示條 -->
        <div v-if="targetBondInfo?.transition" class="dlg-transition-row">
          <span
            class="transition-chip"
            :class="{ ceremony: targetBondInfo.transition.awaitingCeremony }"
            :style="{ '--to-color': targetBondInfo.transition.toColor }"
            :title="targetBondInfo.transition.tooltip"
          >
            <template v-if="targetBondInfo.transition.awaitingCeremony">
              🌙 心意已滿・長休夜話可定情
            </template>
            <template v-else>
              🔄 {{ targetBondInfo.transition.fromLabel }} → {{ targetBondInfo.transition.toLabel }}（{{ targetBondInfo.transition.pct }}% 🔒）
            </template>
          </span>
        </div>

        <!-- 暖羊皮紙互動內頁（完整承載原人物卡資訊與所有互動功能） -->
        <div class="dlg-paper">
          <div class="npc-bio">
            <div class="bio-meta">
              <strong>
                {{ genderName(targetNpc.rec.gender) }}<template v-if="npcAgeEval">・<template v-if="!editingNpcAge"><span :title="npcAgeTip">{{ npcAgeEval.age }}歲</span><button type="button" class="age-edit-btn" title="修改此角色年齡" @click.stop="startEditNpcAge">✎</button></template><span v-else class="age-edit-inline" @click.stop><input v-model.number="npcAgeDraft" type="number" :min="MIN_EDITABLE_AGE" :max="MAX_EDITABLE_AGE" step="1" class="age-edit-input" @keyup.enter="saveEditNpcAge" @keyup.esc="editingNpcAge = false" />歲<button type="button" class="age-edit-ok" title="儲存年齡" @click="saveEditNpcAge">✓</button><button type="button" class="age-edit-cancel" title="取消" @click="editingNpcAge = false">✕</button></span></template>・{{ raceName(targetNpc.rec.race) }}<template v-if="targetNpc.rec.lineage">（{{ targetNpc.rec.lineage }}）</template>・{{ npcTitle(targetNpc.rec) }} Lv.{{ targetNpc.rec.level }}
              </strong>
              <span v-if="rel(targetNpc.rec.id)?.toPlayer" class="bio-rel">｜與你：{{ rel(targetNpc.rec.id)!.toPlayer }}</span>
            </div>
            <p v-if="targetNpc.rec.appearance" class="bio-desc">{{ targetNpc.rec.appearance }}</p>
            <p v-if="rel(targetNpc.rec.id)" class="bio-extra">
              <span>{{ targetNpc.rec.personality }}</span>
              <span v-if="perksOf({ perks: npcPerksOf(targetNpc.rec), race: targetNpc.rec.race }).length">
                ・特質：{{ perksOf({ perks: npcPerksOf(targetNpc.rec), race: targetNpc.rec.race }).map((x) => (x.flaw ? `${x.name}（缺陷）` : x.name)).join('、') }}
              </span>
            </p>
          </div>

          <p v-if="captive" class="bio-note">
            {{ targetNpc.rec.name }}被你制伏在地上，先在「戰後處置」決定怎麼處置（審問、劫財、放過、收為奴隸或處決）。
          </p>

          <template v-else-if="!hostile">
            <p v-if="profFeedback" class="prof-feedback-bar">{{ profFeedback }}</p>

            <!-- 臨時委託互動區：隱秘型先試探套話，公開／已揭露型可直接接取，達成條件可一鍵或自由對話交付 -->
            <div
              v-if="giverCommission"
              class="comm-card"
              :class="[
                giverCommission.status === 'ready' ? 'ready' : giverCommission.visibility === 'hidden' && giverCommission.status === 'offered' ? 'hidden' : giverCommission.risk,
              ]"
            >
              <!-- 狀態 1：隱秘委託未揭露 —— 只見欲言又止的神態與敷衍，需主動試探過檢定 -->
              <template v-if="giverCommission.visibility === 'hidden' && giverCommission.status === 'offered'">
                <div class="comm-head">
                  <span class="comm-badge mystery">! 隱秘請託（未明言）</span>
                  <span class="comm-mood">{{ giverCommission.mood }}</span>
                  <span class="comm-expire">第 {{ giverCommission.expireDay }} 天前</span>
                </div>
                <p v-if="giverCommission.revealCheck?.tell" class="comm-tell">{{ giverCommission.revealCheck.tell }}</p>
                <p class="comm-quote">「{{ giverCommission.revealCheck?.surfaceLine || '沒、沒什麼事，只是隨口念叨罷了……' }}」</p>
                <div class="comm-foot">
                  <button
                    type="button"
                    class="act-btn primary comm-probe-btn"
                    :disabled="busy"
                    :title="`向${targetNpc.rec.name}主動試探套話（參考：${attrName(giverCommission.revealCheck?.attr ?? 'cha')} DC ${giverCommission.revealCheck?.dc ?? 12}）；也可先在下方輸入框寫出你的套話方式`"
                    @click="probeHiddenCommission"
                  >
                    🔍 試探套話（{{ attrName(giverCommission.revealCheck?.attr ?? 'cha') }} DC {{ giverCommission.revealCheck?.dc ?? 12 }}）
                  </button>
                  <span class="comm-hint">可先在下方輸入套話內容，再點此擲骰探問</span>
                </div>
              </template>

              <!-- 狀態 2：公開型待接取，或隱秘型已套話揭露 -->
              <template v-else-if="giverCommission.status === 'offered' || giverCommission.status === 'revealed'">
                <div class="comm-head">
                  <span class="comm-badge" :class="giverCommission.risk">! 臨時委託・{{ COMMISSION_CATEGORY_NAME[giverCommission.category] }}</span>
                  <span class="comm-risk" :class="giverCommission.risk">{{ COMMISSION_RISK_NAME[giverCommission.risk] }}</span>
                  <strong class="comm-title">{{ giverCommission.title }}</strong>
                  <span class="comm-expire">第 {{ giverCommission.expireDay }} 天前</span>
                </div>
                <p class="comm-quote">「{{ giverCommission.pitch }}」</p>
                <p class="comm-obj-line"><strong>🎯 目標指引：</strong>{{ commissionCurrentObjective(giverCommission) }}</p>
                <p class="comm-brief">
                  大致要求：{{ giverCommission.brief }}
                  <template v-if="giverCommission.targetItem">（需：{{ giverCommission.targetItem }} ×{{ giverCommission.targetQty ?? 1 }}）</template>
                  <template v-if="giverCommission.targetNpcName">（關聯人物：{{ giverCommission.targetNpcName }}）</template>
                </p>
                <div class="comm-foot">
                  <button
                    type="button"
                    class="act-btn primary"
                    :disabled="busy"
                    @click="game.acceptCommission(giverCommission.id)"
                  >
                    📌 接下臨時委託
                  </button>
                  <span class="comm-hint">也可在下方自由對話討價還價、探聽細節，或反手舉報</span>
                </div>
              </template>

              <!-- 狀態 3：已接取進行中 -->
              <template v-else-if="giverCommission.status === 'accepted'">
                <div class="comm-head">
                  <span class="comm-badge active">進行中・{{ COMMISSION_CATEGORY_NAME[giverCommission.category] }}</span>
                  <strong class="comm-title">{{ giverCommission.title }}</strong>
                  <span class="comm-expire">第 {{ giverCommission.expireDay }} 天前</span>
                </div>
                <p class="comm-obj-line"><strong>🎯 當前目標：</strong>{{ commissionCurrentObjective(giverCommission) }}</p>
                <p class="comm-brief">
                  最初要求：{{ giverCommission.brief }}
                  <template v-if="giverCommission.targetItem">（需：{{ giverCommission.targetItem }} ×{{ giverCommission.targetQty ?? 1 }}）</template>
                  <template v-if="giverCommission.targetNpcName">（當前關聯人物：{{ giverCommission.targetNpcName }}）</template>
                </p>
                <ul v-if="giverCommission.progressNotes.length" class="comm-notes">
                  <li v-for="(n, idx) in giverCommission.progressNotes.slice(-3)" :key="idx">{{ n }}</li>
                </ul>
                <div class="comm-foot">
                  <button
                    v-if="giverCommission.targetNpcId"
                    type="button"
                    class="act-btn"
                    @click="locateNpc(giverCommission.targetNpcId)"
                  >
                    🔎 尋找{{ giverCommission.targetNpcName || '目標' }}
                  </button>
                  <button
                    type="button"
                    class="act-btn"
                    :disabled="busy"
                    @click="abandonGiverCommission(giverCommission.id, giverCommission.title)"
                  >
                    放棄委託
                  </button>
                  <span class="comm-hint">達成或有變故時，可在下方直接向對方回報交涉</span>
                </div>
              </template>

              <!-- 狀態 4：已滿足條件可交付 -->
              <template v-else-if="giverCommission.status === 'ready'">
                <div class="comm-head">
                  <span class="comm-badge ready">? 臨時委託・可交付</span>
                  <strong class="comm-title">{{ giverCommission.title }}</strong>
                </div>
                <p class="comm-obj-line ready"><strong>✓ 交付指引：</strong>{{ commissionCurrentObjective(giverCommission) }}</p>
                <ul v-if="giverCommission.progressNotes.length" class="comm-notes">
                  <li v-for="(n, idx) in giverCommission.progressNotes.slice(-2)" :key="idx">{{ n }}</li>
                </ul>
                <div class="comm-foot">
                  <button
                    type="button"
                    class="act-btn primary comm-turnin-btn"
                    :disabled="busy"
                    title="正式向對方交付領賞，並在冒險日誌生成完整的交付對話正文（可先在下方輸入你想說的話）"
                    @click="submitCommissionTurnIn(giverCommission.id)"
                  >
                    💬 交付並回報（領賞＋對話正文）
                  </button>
                  <span class="comm-hint">可先在下方輸入交付台詞再點此按鈕，或直接走主動行動談判加價／矇混</span>
                </div>
              </template>
            </div>

            <!-- 若此 NPC 正好是某項進行中臨時委託的目標人物，給玩家明確提示（不限制解法！） -->
            <div v-for="ic in involvedCommissions" :key="ic.id" class="comm-target-banner">
              <span class="comm-target-tag">🎯 臨時委託關聯</span>
              <span>
                <strong>「{{ ic.title }}」</strong>（委託人：{{ ic.giverName }}）｜<strong>當前目標：</strong>{{ commissionCurrentObjective(ic) }}
              </span>
            </div>

            <p v-if="squadOf(targetNpc.rec.id) && squadOf(targetNpc.rec.id)!.leader !== targetNpc.rec.id" class="bio-note">
              是{{ squadOf(targetNpc.rec.id)!.name }}的隊員，不單獨受雇；要找隊長整隊邀請，或請他們帶你同行。
            </p>

            <!-- 輸入框與能力搭配雙欄緊湊排布 -->
            <div class="input-row">
              <input
                v-model="text[targetNpc.rec.id]"
                type="text"
                class="say-input"
                placeholder="想說什麼、怎麼做（選填，會交給 AI 判定；按 Enter 直接聊天）"
                @keydown.enter.prevent="!busy && interact('chat', targetNpc)"
              />
              <div class="ability-wrap">
                <AbilityPicker v-model="use" />
              </div>
            </div>

            <!-- 互動按鈕排 + 禮物排 -->
            <div class="actions-bar">
              <div class="acts-group">
                <button
                  v-for="q in runnableTownQuests"
                  :key="q.id"
                  type="button"
                  class="act-btn primary"
                  :disabled="busy"
                  :title="`在此執行已接下的城內委託「${q.title}」`"
                  @click="runQuestFromNpc(q.id)"
                >
                  <GameIcon name="sparkle" :size="12" />⚡ 執行委託：{{ q.title }}
                </button>
                <button
                  v-if="isGuildClerk(targetNpc.rec)"
                  type="button"
                  class="act-btn primary"
                  :disabled="busy"
                  title="辦理冒險者階級查詢、晉升考核與公會業務"
                  @click="game.guildDialog = 'desk'"
                >
                  <GameIcon name="trophy" :size="12" />公會櫃檯
                </button>
                <button
                  v-if="isGuildClerk(targetNpc.rec)"
                  type="button"
                  class="act-btn"
                  :disabled="busy"
                  title="查看與接取冒險者公會委託板上的任務"
                  @click="game.guildDialog = 'board'"
                >
                  <GameIcon name="scroll" :size="12" />委託板
                </button>
                <button
                  v-if="npcShopType(targetNpc.rec)"
                  type="button"
                  class="act-btn primary"
                  :disabled="busy"
                  :title="`直接向${targetNpc.rec.name}購買物品或賣出貨物`"
                  @click="openNpcShop(targetNpc)"
                >
                  <GameIcon name="store" :size="12" />{{ npcShopType(targetNpc.rec) === 'tavern' ? '買酒食／交易' : '購買／交易' }}
                </button>
                <button
                  v-if="specialtyFoodKind"
                  type="button"
                  class="act-btn primary"
                  :disabled="busy"
                  :title="specialtyFoodKind === 'butcher'
                    ? `直接向${targetNpc.rec.name}購買生鮮肉品、現烤熟肉或賣出食材`
                    : `直接向${targetNpc.rec.name}購買現烤麵包派點、烘焙原料或賣出食材`"
                  @click="foodSubTab = 'prepared'; foodTradeOpen = true"
                >
                  {{ specialtyFoodKind === 'butcher' ? '🥩 肉鋪採買／交易' : '🥖 麵包房採買／交易' }}
                </button>
                <button
                  v-else-if="isStallVendor"
                  type="button"
                  class="act-btn primary"
                  :disabled="busy"
                  :title="`在${vendorStallMeta.stallName}向${targetNpc.rec.name}購買食材或賣出農產鮮魚`"
                  @click="stallSubTab = 'buy'; stallTradeOpen = true"
                >
                  {{ vendorStallMeta.icon }} {{ vendorStallMeta.stallName }}交易
                </button>
                <button
                  v-else-if="isCommonerTrader"
                  type="button"
                  class="act-btn primary"
                  :disabled="busy"
                  :title="`向${profId === 'fisher' ? '漁夫' : '獵人'}${targetNpc.rec.name}直接購買新鮮收穫`"
                  @click="commonerTradeOpen = true"
                >
                  {{ profId === 'fisher' ? '🐟 購買鮮魚漁獲' : '🏹 購買野味獸皮' }}
                </button>
                <button
                  v-if="learnCheck"
                  type="button"
                  class="act-btn teach"
                  :disabled="busy || !learnCheck.ok"
                  :title="learnCheck.ok
                    ? `${learnCheck.profile.lessonVerb}（對方 Lv.${learnCheck.profile.level}｜你 Lv.${learnCheck.pcLevel}｜耗時 1 小時，預估 +${learnCheck.estimatedXp} EXP）`
                    : (learnCheck.reason ?? '目前無法請教')"
                  @click="learnFromTargetNpc"
                >
                  📖 請教{{ learnCheck.profile.skillName }}<template v-if="learnCheck.ok">（+{{ learnCheck.estimatedXp }} EXP）</template><template v-else-if="learnCheck.pcLevel >= learnCheck.profile.level">（已超越）</template><template v-else>（今日已學）</template>
                </button>
                <button
                  v-if="facilityService && !isStallVendor && !specialtyFoodKind"
                  type="button"
                  class="act-btn primary"
                  :disabled="busy || (facilityService.action === 'inn_rest' && !!innRestBlocked)"
                  :title="facilityService.title"
                  @click="triggerFacilityService"
                >
                  <GameIcon :name="facilityService.icon" :size="12" />{{ facilityService.label }}
                </button>
                <button
                  v-if="!isActivePartyMember"
                  type="button"
                  class="act-btn primary"
                  :disabled="busy"
                  title="魅力檢定：聊得好會拉近關係，也可能聽到消息"
                  @click="interact('chat', targetNpc)"
                >
                  <GameIcon name="message" :size="12" />聊天
                </button>
                <button
                  type="button"
                  class="act-btn"
                  :disabled="busy || game.debateLoading || !!debateCooldownBlocked(s, targetNpc.rec.id)"
                  :title="debateCooldownBlocked(s, targetNpc.rec.id) ?? '就地發起 2.5D 實景卡牌舌戰（邏輯／威懾／魅惑三路線破防）'"
                  @click="debateOpen = !debateOpen"
                >
                  🗣️ {{ debateCooldownBlocked(s, targetNpc.rec.id) ? '舌戰（明日）' : (debateOpen ? '收起舌戰' : '舌戰交涉') }}
                </button>
                <button
                  v-if="!isActivePartyMember && nobleSponsorCheck?.eligibleNpc"
                  type="button"
                  class="act-btn noble-sponsor-btn"
                  :class="{ endorsed: nobleSponsorCheck.alreadyEndorsed, ready: nobleSponsorCheck.canRequest }"
                  :disabled="busy || !nobleSponsorCheck.canRequest"
                  :title="
                    nobleSponsorCheck.alreadyEndorsed
                      ? `${nobleSponsorCheck.sponsorTitle} 已為你簽發引薦信，可至爵位面板查看`
                      : nobleSponsorCheck.canRequest
                        ? `向 ${nobleSponsorCheck.sponsorTitle} 懇請親筆貴族引薦信（保舉效力 T${nobleSponsorCheck.sponsorTier}）`
                        : (nobleSponsorCheck.reason ?? '對方暫時不願簽發引薦信')
                  "
                  @click="requestNobleSponsorFromTarget"
                >
                  <template v-if="nobleSponsorCheck.alreadyEndorsed">✓ 已獲引薦信</template>
                  <template v-else>📜 懇請貴族引薦</template>
                </button>
                <button
                  type="button"
                  class="act-btn"
                  :disabled="busy"
                  title="打開話術典籍，查看收藏的話術卡並編輯出戰牌組"
                  @click="game.openDebateDeckDialog()"
                >
                  📖 話術典籍
                </button>
                <button
                  type="button"
                  class="act-btn"
                  :class="{ primary: isActivePartyMember }"
                  :disabled="busy"
                  :title="isActivePartyMember ? '與隊友互動請使用主動行動自由描述' : '把這個人加進主動行動的對象（第一位是主要對象），自由描述要做的事'"
                  @click="toAction(targetNpc)"
                >
                  <GameIcon name="d20" :size="12" />主動行動
                </button>
                <template v-if="!isActivePartyMember">
                <template v-if="squadOf(targetNpc.rec.id)?.leader === targetNpc.rec.id && !bound">
                  <button
                    type="button"
                    class="act-btn"
                    :disabled="busy || !!squadOpt(targetNpc.rec.id).invite.why"
                    :title="squadOpt(targetNpc.rec.id).invite.why ?? `整隊 ${squadOpt(targetNpc.rec.id).size} 人入隊・魅力檢定，參考 DC ${squadOpt(targetNpc.rec.id).invite.dc}`"
                    @click="squadAct('invite', targetNpc)"
                  >
                    <GameIcon name="feather" :size="12" />整隊邀請
                  </button>
                  <button
                    type="button"
                    class="act-btn"
                    :disabled="busy || !!squadOpt(targetNpc.rec.id).join.why"
                    :title="squadOpt(targetNpc.rec.id).join.why ?? `跟著他們的隊伍・魅力檢定，參考 DC ${squadOpt(targetNpc.rec.id).join.dc}`"
                    @click="squadAct('squad_join', targetNpc)"
                  >
                    <GameIcon name="flag" :size="12" />同行
                  </button>
                </template>
                <button
                  v-else-if="targetNpc.kind === 'adventurer' && !targetNpc.staff && !squadOf(targetNpc.rec.id) && !isUnhireable(targetNpc.rec.id)"
                  type="button"
                  class="act-btn"
                  :disabled="busy || (bound && partyFull)"
                  @click="startHire(targetNpc.rec.id)"
                >
                  <GameIcon name="hand" :size="12" />{{ hiring === targetNpc.rec.id ? '收起雇用' : bound ? '向主人提議雇用' : '雇用' }}
                </button>
                <button
                  v-if="directInviteInfo"
                  type="button"
                  class="act-btn"
                  :disabled="busy || !directInviteInfo.canInvite"
                  :title="directInviteInfo.canInvite
                    ? `邀請${targetNpc.rec.name}直接入隊・魅力檢定，參考 DC ${directInviteInfo.dc}${directInviteInfo.isCommoner ? '（平民非戰鬥職業）' : ''}`
                    : (directInviteInfo.reason ?? '暫時無法邀請入隊')"
                  @click="doDirectInvite(targetNpc)"
                >
                  <GameIcon name="feather" :size="12" />邀請入隊
                </button>
                <button
                  v-if="campRecruitPreview"
                  type="button"
                  class="act-btn camp-recruit-btn"
                  :disabled="busy || !campRecruitPreview.allowed"
                  :title="campRecruitPreview.allowed
                    ? `邀請「${targetNpc.rec.name}」加入長休營地後勤（僅駐守營地、不參戰）｜${LIFE_SKILL_DEFS[campRecruitPreview.skillId].icon} ${LIFE_SKILL_DEFS[campRecruitPreview.skillId].name} Lv.${campRecruitPreview.skillLevel}：${campRecruitPreview.campBenefitDesc}`
                    : (campRecruitPreview.reason || '暫時無法邀請')"
                  @click="doRecruitCampCommoner(targetNpc.rec.id)"
                >
                  ⛺ 邀入營地{{ campRecruitPreview.allowed ? (campRecruitPreview.feeCc > 0 ? `（${formatMoney(campRecruitPreview.feeCc)}）` : '（免費）') : '' }}
                </button>
                <template v-if="hasHomeHere && targetNpc.kind === 'commoner' && !targetNpc.staff && !targetNpc.rec.staff && !bound">
                  <select v-model="staffJob[targetNpc.rec.id]" class="mini-select" aria-label="請他做什麼">
                    <option v-for="j in STAFF_JOBS" :key="j" :value="j">{{ jobName(j) }}</option>
                  </select>
                  <button
                    type="button"
                    class="act-btn"
                    :disabled="busy || !!staffInviteRefusal(s, targetNpc.rec.id)"
                    :title="staffInviteRefusal(s, targetNpc.rec.id) ?? `請他來你家當${jobName(staffJob[targetNpc.rec.id] ?? 'maid')}・魅力檢定，參考 DC ${staffInviteDc(s, targetNpc.rec.id)}`"
                    @click="inviteStaff(targetNpc)"
                  >
                    <GameIcon name="home" :size="12" />家僕
                  </button>
                </template>
                <button
                  v-if="canAskCohabit(targetNpc.rec)"
                  type="button"
                  class="act-btn"
                  :disabled="busy || !!cohabitRefusal(s, targetNpc.rec.id)"
                  :title="cohabitRefusal(s, targetNpc.rec.id) ?? `請他搬進你的房子一起住・魅力檢定，參考 DC ${cohabitDc(s, targetNpc.rec.id)}`"
                  @click="inviteCohabit(targetNpc)"
                >
                  <GameIcon name="heart" :size="12" />同居
                </button>
                </template>
                <span v-if="targetIsSpouse" class="spouse-pill">💍 配偶</span>
                <button
                  v-else-if="canMarryTarget"
                  type="button"
                  class="act-btn marry-btn"
                  :disabled="busy"
                  title="你們的羈絆與心意已臻圓滿，可以向她求婚許下白首誓約，結為彼此的配偶（亦可前往神殿或自宅舉辦婚禮）"
                  @click="proposeOpen = !proposeOpen"
                >
                  💍 {{ proposeOpen ? '收起求婚' : '向她求婚（配偶）' }}
                </button>
                <button
                  v-else-if="canConfessTarget"
                  type="button"
                  class="act-btn confess-btn"
                  :disabled="busy"
                  title="你們的羈絆與心意已臻圓滿，可以主動向她傾訴心跡，彼此定情成為戀人"
                  @click="confessOpen = !confessOpen"
                >
                  <GameIcon name="heart" :size="12" />{{ confessOpen ? '收起告白' : '向她告白（情侶）' }}
                </button>
                <span v-else-if="targetIsLover" class="lover-pill">♥ 戀人</span>
                <span v-else-if="isCampCompanion && inCamp" class="camp-mate-pill">
                  {{ reserveMemberOfTarget?.campOnly ? '⛺ 營地後勤・不參戰' : reserveMemberOfTarget ? '⛺ 營地備戰中' : partyMemberOfTarget?.bond === 'hired' ? '雇傭同行中' : '⚔️ 出戰夥伴' }}
                </span>

                <details v-if="!isActivePartyMember" class="more-fold">
                  <summary class="act-btn ghost" title="獻媚、誘惑、偷竊、偷襲" aria-label="更多互動">
                    <GameIcon name="more" :size="14" />
                  </summary>
                  <div class="more-items">
                    <button type="button" class="act-btn" :disabled="busy" title="魅力檢定：奉承、討好" @click="interact('flatter', targetNpc)">獻媚</button>
                    <button type="button" class="act-btn" :disabled="busy" title="魅力檢定：勾引、挑逗" @click="interact('seduce', targetNpc)">誘惑</button>
                    <button
                      type="button"
                      class="act-btn"
                      :disabled="busy || guarded(targetNpc, 'steal')"
                      :title="guarded(targetNpc, 'steal') ? GUARDED : '靈巧檢定：偷錢或東西'"
                      @click="interact('steal', targetNpc)"
                    >偷竊</button>
                    <button
                      v-if="targetNpc.kind === 'adventurer' && !targetNpc.staff"
                      type="button"
                      class="act-btn danger"
                      :disabled="busy || guarded(targetNpc, 'attack')"
                      :title="guarded(targetNpc, 'attack') ? GUARDED : '靈巧檢定：成功就先手開戰'"
                      @click="attack(targetNpc)"
                    >偷襲</button>
                  </div>
                </details>
              </div>

              <div v-if="debateOpen" class="debate-goal-box">
                <div class="debate-goal-chips">
                  <button
                    v-for="opt in debateGoalOptions"
                    :key="`${opt.kind}:${opt.payload?.commissionId ?? ''}`"
                    type="button"
                    class="debate-chip"
                    :class="{
                      active: activeDebateGoalOption && activeDebateGoalOption.kind === opt.kind && activeDebateGoalOption.payload?.commissionId === opt.payload?.commissionId,
                      real: opt.kind !== 'free_custom',
                    }"
                    @click="selectDebateGoalOption(opt)"
                  >
                    <span>{{ opt.icon }} {{ opt.label }}</span>
                    <em v-if="opt.blockedStyles.length" class="chip-lock">{{ blockedStylesShortLabel(opt) }}</em>
                  </button>
                </div>
                <div v-if="activeDebateGoalOption" class="debate-goal-preview">
                  <span class="dgp-reward">🎯 {{ activeDebateGoalOption.rewardPreview }}</span>
                  <span v-if="activeDebateGoalOption.blockedStyles.length" class="dgp-lock">
                    🚫 {{ Object.values(activeDebateGoalOption.blockedReasons).filter(Boolean).join('；') }}
                  </span>
                </div>
                <div class="debate-goal-row">
                  <input
                    v-model="debateGoal"
                    type="text"
                    maxlength="60"
                    :placeholder="activeDebateGoalOption?.kind === 'free_custom'
                      ? `自由輸入任何交涉目的（勝利後寫入永久承諾＋AI安全白名單兌現）…`
                      : `可微調這場交涉的具體訴求（預設：${activeDebateGoalOption?.goalText ?? ''}）…`"
                    @keydown.enter.prevent="launchDebate(targetNpc)"
                  />
                  <button type="button" class="act-btn primary" :disabled="game.debateLoading" @click="launchDebate(targetNpc)">
                    🗣️ 開戰！
                  </button>
                </div>
              </div>

              <div v-if="!isActivePartyMember" class="gift-group">
                <select v-model="gift[targetNpc.rec.id]" class="mini-select gift-sel" aria-label="選擇禮物">
                  <option :value="undefined">選擇禮物…</option>
                  <option v-for="i in gifts" :key="i.name" :value="i.name">{{ i.name }} ×{{ i.qty }}</option>
                </select>
                <button
                  type="button"
                  class="act-btn"
                  :disabled="busy || !gift[targetNpc.rec.id]"
                  :title="giftHint(targetNpc.rec) || '選擇背包物品送給對方'"
                  @click="interact('gift', targetNpc)"
                >
                  <GameIcon name="gift" :size="12" />送禮
                </button>
                <span v-if="giftHint(targetNpc.rec)" class="gift-hint">{{ giftHint(targetNpc.rec) }}</span>
              </div>
              <p v-else class="bio-note">隊友可直接透過「主動行動」自由對話與互動。</p>
            </div>

            <!-- 主動求婚輸入條（戀人且好感 ≥ 85，許下誓言結為配偶） -->
            <form v-if="proposeOpen && canMarryTarget" class="confess-bar marry-bar" @submit.prevent="submitPlayerProposal">
              <input
                v-model="proposeVow"
                type="text"
                class="confess-inp"
                :placeholder="`寫下給${targetNpc.rec.name}的求婚誓言（留空亦可直接求婚）…`"
                maxlength="120"
              />
              <button type="submit" class="act-btn marry-btn">
                💍 許下誓言・結為配偶
              </button>
            </form>

            <!-- 主動告白輸入條（好感 ≥ 80，自由打字向隊內 NPC 告白結為情侶） -->
            <form v-if="confessOpen && canConfessTarget" class="confess-bar" @submit.prevent="submitPlayerConfess">
              <input
                v-model="confessWords"
                type="text"
                class="confess-inp"
                :placeholder="`親口寫下想對${targetNpc.rec.name}告白的話…`"
                maxlength="180"
              />
              <button type="submit" class="act-btn confess-btn" :disabled="!confessWords.trim()">
                ♥ 表明心意
              </button>
            </form>
            <p v-if="confessResult" class="confess-done">{{ confessResult }}</p>

            <!-- 雇用報價展開條 -->
            <div v-if="hiring === targetNpc.rec.id && candidateOf(targetNpc.rec.id) && bound" class="hire-bar">
              <span>要價 {{ formatMoney(askingFor(candidateOf(targetNpc.rec.id)!)) }}・主人出錢</span>
              <span v-if="proposedToday(targetNpc.rec.id)" class="muted">主人今天不想再聽你提這個人</span>
              <template v-else>
                <span class="muted">參考 DC {{ proposeDcOf(targetNpc.rec.id) ?? '—' }}</span>
                <button type="button" class="act-btn primary" :disabled="busy" @click="propose(targetNpc.rec.id)">向主人提議</button>
              </template>
            </div>
            <div v-else-if="hiring === targetNpc.rec.id && candidateOf(targetNpc.rec.id)" class="hire-bar">
              <span>要價 {{ formatMoney(askingFor(candidateOf(targetNpc.rec.id)!)) }}<template v-if="candidateOf(targetNpc.rec.id)!.counter_cc">（還價）</template></span>
              <span v-if="candidateOf(targetNpc.rec.id)!.declined" class="muted">今天不想再談了</span>
              <template v-else>
                <label class="offer-lbl">
                  出價（{{ CURRENCY.short }}）
                  <input v-model.number="offers[targetNpc.rec.id]" type="number" min="0" step="5" class="offer-inp" />
                </label>
                <button
                  type="button"
                  class="act-btn primary"
                  :disabled="(offers[targetNpc.rec.id] ?? 0) > s.money_cc || busy"
                  @click="hire(targetNpc.rec.id)"
                >
                  {{ (offers[targetNpc.rec.id] ?? 0) >= askingFor(candidateOf(targetNpc.rec.id)!) ? `雇用（${formatMoney(offers[targetNpc.rec.id] ?? 0)}）` : '提出條件（魅力檢定）' }}
                </button>
              </template>
            </div>
          </template>

          <!-- 敵對狀態操作 -->
          <template v-else>
            <div class="hostile-bar">
              <span class="bio-note bad">{{ targetNpc.rec.name }}對你充滿敵意。</span>
              <div class="acts-group">
                <button type="button" class="act-btn" :disabled="busy" @click="toAction(targetNpc)"><GameIcon name="d20" :size="12" />主動行動</button>
                <button
                  type="button"
                  class="act-btn"
                  :disabled="busy || guarded(targetNpc, 'steal')"
                  :title="guarded(targetNpc, 'steal') ? GUARDED : ''"
                  @click="interact('steal', targetNpc)"
                >偷竊</button>
                <button
                  v-if="targetNpc.kind === 'adventurer' && !targetNpc.staff"
                  type="button"
                  class="act-btn danger"
                  :disabled="busy || guarded(targetNpc, 'attack')"
                  :title="guarded(targetNpc, 'attack') ? GUARDED : ''"
                  @click="attack(targetNpc)"
                >偷襲</button>
              </div>
            </div>
          </template>
        </div>
      </div>

      <AppDialog
        :open="!!shopDialog"
        :title="shopDialog?.title ?? '商店交易'"
        icon="store"
        width="1400px"
        inline-error
        @close="shopDialog = null"
      >
        <ShopDialog
          v-if="shopDialog"
          :key="`dlg-shop-${shopDialog.type}-${s.location}-${s.time.day}`"
          :type="shopDialog.type"
          :loading="shopLoading"
        />
      </AppDialog>

      <!-- 平民漁夫／獵人直購視窗 -->
      <AppDialog
        :open="commonerTradeOpen"
        :title="`${targetNpc?.rec.name ?? ''}・${profId === 'fisher' ? '鮮魚漁獲直購' : '野味獸皮直購'}`"
        icon="store"
        width="640px"
        @close="commonerTradeOpen = false"
      >
        <div class="mini-trade-modal">
          <div class="mini-trade-head">
            <span>💰 錢袋：<b>{{ formatMoney(s.money_cc) }}</b></span>
            <span v-if="profFeedback" class="mini-trade-msg">{{ profFeedback }}</span>
          </div>
          <div class="mini-trade-list">
            <div v-for="g in commonerGoods" :key="g.name" class="mini-trade-row">
              <div class="mini-trade-info">
                <strong>{{ g.name }} <small v-if="g.owned > 0">（持有 {{ g.owned }}）</small></strong>
                <div class="mini-trade-desc">{{ g.desc }}</div>
              </div>
              <div class="mini-trade-act">
                <span class="mini-trade-price">{{ formatMoney(g.priceCc) }}</span>
                <button type="button" class="act-btn primary" :disabled="s.money_cc < g.priceCc" @click="doBuyCommoner(g.name, 1)">買 ×1</button>
                <button type="button" class="act-btn" :disabled="s.money_cc < g.priceCc * 5" @click="doBuyCommoner(g.name, 5)">×5</button>
              </div>
            </div>
          </div>
        </div>
      </AppDialog>

      <!-- 街邊駐守攤主專屬攤位視窗 -->
      <AppDialog
        :open="stallTradeOpen"
        :title="`${vendorStallMeta.icon} ${vendorStallMeta.stallName}・${targetNpc?.rec.name ?? ''}`"
        icon="store"
        width="680px"
        @close="stallTradeOpen = false"
      >
        <div class="mini-trade-modal">
          <div class="mini-trade-head">
            <div class="mini-trade-tabs">
              <button type="button" class="act-btn" :class="{ primary: stallSubTab === 'buy' }" @click="stallSubTab = 'buy'">🧺 購買攤位貨品（{{ stallGoods.length }}）</button>
              <button type="button" class="act-btn" :class="{ primary: stallSubTab === 'sell' }" @click="stallSubTab = 'sell'">🐟 賣出鮮魚／農產（{{ stallSellables.length }}）</button>
            </div>
            <span>💰 <b>{{ formatMoney(s.money_cc) }}</b></span>
          </div>
          <p v-if="profFeedback" class="mini-trade-msg">{{ profFeedback }}</p>
          <div v-if="stallSubTab === 'buy'" class="mini-trade-list">
            <div v-for="g in stallGoods" :key="g.name" class="mini-trade-row">
              <div class="mini-trade-info">
                <strong>{{ g.name }} <small v-if="g.owned > 0">（持有 {{ g.owned }}）</small></strong>
                <div class="mini-trade-desc">{{ g.desc }}</div>
              </div>
              <div class="mini-trade-act">
                <span class="mini-trade-price">{{ formatMoney(g.priceCc) }}</span>
                <button type="button" class="act-btn primary" :disabled="s.money_cc < g.priceCc" @click="doBuyStall(g.name, 1)">買 ×1</button>
                <button type="button" class="act-btn" :disabled="s.money_cc < g.priceCc * 5" @click="doBuyStall(g.name, 5)">×5</button>
              </div>
            </div>
          </div>
          <div v-else class="mini-trade-list">
            <p v-if="!stallSellables.length" class="mini-trade-desc">行囊裡目前沒有可賣出的鮮魚、蔬果或食材。</p>
            <div v-for="it in stallSellables" :key="it.name" class="mini-trade-row">
              <div class="mini-trade-info">
                <strong>{{ it.name }} <small>（持有 ×{{ it.qty }}）</small></strong>
                <div class="mini-trade-desc">{{ it.desc }}</div>
              </div>
              <div class="mini-trade-act">
                <span class="mini-trade-price">+{{ formatMoney(it.unitPrice) }}</span>
                <button type="button" class="act-btn primary" @click="doSellStall(it.name, 1)">賣 ×1</button>
                <button v-if="it.qty > 1" type="button" class="act-btn" @click="doSellStall(it.name, it.qty)">全賣</button>
              </div>
            </div>
          </div>
        </div>
      </AppDialog>

      <!-- 駐守肉鋪老闆／麵包房店主專屬直購視窗（嚴格綁定在 NPC 本人） -->
      <AppDialog
        :open="foodTradeOpen && !!specialtyFoodKind"
        :title="`${specialtyFoodKind === 'butcher' ? '🥩 鮮肉鋪' : '🥖 麵包房'}・${targetNpc?.rec.name ?? ''}`"
        icon="store"
        width="720px"
        @close="foodTradeOpen = false"
      >
        <div class="mini-trade-modal">
          <div class="mini-trade-head">
            <div class="mini-trade-tabs">
              <button type="button" class="act-btn" :class="{ primary: foodSubTab === 'prepared' }" @click="foodSubTab = 'prepared'">
                {{ specialtyFoodKind === 'butcher' ? '🍖 熟肉菜餚' : '🥐 現烤麵包派點' }}（{{ foodPreparedGoods.length }}）
              </button>
              <button type="button" class="act-btn" :class="{ primary: foodSubTab === 'ingredients' }" @click="foodSubTab = 'ingredients'">
                {{ specialtyFoodKind === 'butcher' ? '🥩 生鮮肉品主材' : '🧈 烘焙烹飪原料' }}（{{ foodIngGoods.length }}）
              </button>
              <button type="button" class="act-btn" :class="{ primary: foodSubTab === 'sell' }" @click="foodSubTab = 'sell'">
                💰 賣出食材（{{ stallSellables.length }}）
              </button>
            </div>
            <span>💰 <b>{{ formatMoney(s.money_cc) }}</b></span>
          </div>
          <p v-if="profFeedback" class="mini-trade-msg">{{ profFeedback }}</p>
          <div v-if="foodSubTab === 'prepared'" class="mini-trade-list">
            <div v-for="g in foodPreparedGoods" :key="g.name" class="mini-trade-row">
              <div class="mini-trade-info">
                <strong>{{ g.name }} <small v-if="g.owned > 0">（持有 {{ g.owned }}）</small></strong>
                <div class="mini-trade-desc">{{ g.desc }}</div>
              </div>
              <div class="mini-trade-act">
                <span class="mini-trade-price">{{ formatMoney(g.priceCc) }}</span>
                <button type="button" class="act-btn primary" :disabled="s.money_cc < g.priceCc" @click="doBuySpecialtyFood(g.name, 1)">買 ×1</button>
                <button type="button" class="act-btn" :disabled="s.money_cc < g.priceCc * 5" @click="doBuySpecialtyFood(g.name, 5)">×5</button>
                <button v-if="g.owned > 0" type="button" class="act-btn" @click="eatFoodItemNow(g.name)">開吃</button>
              </div>
            </div>
          </div>
          <div v-else-if="foodSubTab === 'ingredients'" class="mini-trade-list">
            <div v-for="g in foodIngGoods" :key="g.name" class="mini-trade-row">
              <div class="mini-trade-info">
                <strong>{{ g.name }} <small v-if="g.owned > 0">（持有 {{ g.owned }}）</small></strong>
                <div class="mini-trade-desc">{{ g.desc }}</div>
              </div>
              <div class="mini-trade-act">
                <span class="mini-trade-price">{{ formatMoney(g.priceCc) }}</span>
                <button type="button" class="act-btn primary" :disabled="s.money_cc < g.priceCc" @click="doBuySpecialtyFood(g.name, 1)">買 ×1</button>
                <button type="button" class="act-btn" :disabled="s.money_cc < g.priceCc * 5" @click="doBuySpecialtyFood(g.name, 5)">×5</button>
              </div>
            </div>
          </div>
          <div v-else class="mini-trade-list">
            <p v-if="!stallSellables.length" class="mini-trade-desc">行囊裡目前沒有可賣出的鮮魚、蔬果或食材。</p>
            <div v-for="it in stallSellables" :key="it.name" class="mini-trade-row">
              <div class="mini-trade-info">
                <strong>{{ it.name }} <small>（持有 ×{{ it.qty }}）</small></strong>
                <div class="mini-trade-desc">{{ it.desc }}</div>
              </div>
              <div class="mini-trade-act">
                <span class="mini-trade-price">+{{ formatMoney(it.unitPrice) }}</span>
                <button type="button" class="act-btn primary" @click="doSellSpecialtyFood(it.name, 1)">賣 ×1</button>
                <button v-if="it.qty > 1" type="button" class="act-btn" @click="doSellSpecialtyFood(it.name, it.qty)">全賣</button>
              </div>
            </div>
          </div>
        </div>
      </AppDialog>
  </section>
</template>

<style scoped>
.wc3-npc-dialogue {
  position: absolute;
  top: 0;
  left: 50%;
  transform: translate3d(-50%, 0, 0);
  width: min(616px, calc(100vw / var(--hud-scale, 1) - 180px));
  min-width: min(460px, calc(100vw / var(--hud-scale, 1) - 60px));
  z-index: 16;
  pointer-events: auto;
  filter: drop-shadow(0 20px 26px rgba(0, 0, 0, 0.82));
  animation: wc3-dlg-in 0.54s cubic-bezier(0.2, 0.86, 0.34, 1) both;
}

/* 魔獸爭霸 3 同款頂部雙重鍛鐵鏈（嚴格與 DM 頂欄 ±176px 鏈位對齊） */
.dlg-chain {
  position: absolute;
  bottom: calc(100% - 10px);
  width: 24px;
  height: 75vh;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-end;
  pointer-events: none;
  z-index: 1;
  transform: translateX(-50%);
  filter: drop-shadow(0 6px 8px rgba(0, 0, 0, 0.88));
}
.dlg-chain.left { left: calc(50% - 176px); }
.dlg-chain.right { left: calc(50% + 176px); }
.dlg-chain-links {
  width: 22px;
  flex: 1 1 auto;
  background-repeat: repeat-y;
  background-position: center bottom;
  background-size: 22px 34px;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='22' height='34' viewBox='0 0 22 34'%3E%3Cdefs%3E%3ClinearGradient id='g1' x1='0' y1='0' x2='1' y2='0'%3E%3Cstop offset='0' stop-color='%23231f1d'/%3E%3Cstop offset='0.35' stop-color='%236c665f'/%3E%3Cstop offset='0.65' stop-color='%233d3834'/%3E%3Cstop offset='1' stop-color='%23181412'/%3E%3C/linearGradient%3E%3ClinearGradient id='g2' x1='0' y1='0' x2='1' y2='0'%3E%3Cstop offset='0' stop-color='%231c1816'/%3E%3Cstop offset='0.5' stop-color='%237b7369'/%3E%3Cstop offset='1' stop-color='%23161311'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect x='3.5' y='1.5' width='15' height='21' rx='7.5' fill='none' stroke='url(%23g1)' stroke-width='4.2'/%3E%3Crect x='3.5' y='1.5' width='15' height='21' rx='7.5' fill='none' stroke='%230d0b0a' stroke-width='0.9'/%3E%3Crect x='8.5' y='15' width='5' height='18' rx='2.5' fill='url(%23g2)' stroke='%23120f0d' stroke-width='1.1'/%3E%3C/svg%3E");
}
.dlg-chain-shackle {
  width: 22px;
  height: 18px;
  margin-top: -5px;
  border-radius: 9px 9px 5px 5px;
  background: radial-gradient(circle at 38% 32%, #8a7f70, #3a332d 58%, #1a1512 100%);
  border: 2px solid #16110e;
  box-shadow: inset 0 1px 2px rgba(255, 232, 185, 0.35), 0 2px 5px rgba(0, 0, 0, 0.85);
}
.dlg-chain-shackle::after {
  content: '';
  display: block;
  width: 8px;
  height: 8px;
  margin: 3px auto 0;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 30%, #e4be73, #6d4d1d 70%, #2d1e09);
  border: 1px solid #1b1207;
}

/* 魔獸爭霸 3 經典重物鐵鏈垂降回彈動效（改用純 CSS 動畫，避免 Vue Transition 包裹含 Teleport/子元件區塊） */
@keyframes wc3-dlg-in {
  0% {
    transform: translate3d(-50%, -360px, 0);
    opacity: 0.92;
  }
  65% {
    transform: translate3d(-50%, 13px, 0);
    opacity: 1;
  }
  81% {
    transform: translate3d(-50%, -5px, 0);
  }
  92% {
    transform: translate3d(-50%, 2px, 0);
  }
  100% {
    transform: translate3d(-50%, 0, 0);
    opacity: 1;
  }
}
@keyframes wc3-dlg-out {
  0% {
    transform: translate3d(-50%, 0, 0);
    opacity: 1;
  }
  16% {
    transform: translate3d(-50%, 7px, 0);
  }
  100% {
    transform: translate3d(-50%, -380px, 0);
    opacity: 0.85;
  }
}

/* 紅棕木紋鎏金外框（100% 復刻 TabletopDmScreen 三翼掛牌材質） */
.dlg-plaque {
  position: relative;
  z-index: 2;
  display: flex;
  flex-direction: column;
  padding: 6px;
  background:
    repeating-linear-gradient(45deg, rgba(255, 206, 118, 0.045) 0 4px, transparent 4px 10px),
    linear-gradient(180deg, #581e18 0%, #3a120e 55%, #260b08 100%);
  border: 2px solid #c39448;
  border-radius: 5px;
  box-shadow:
    inset 0 0 0 1px rgba(255, 224, 152, 0.38),
    inset 0 0 14px rgba(0, 0, 0, 0.55);
}

.dlg-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 2px 4px 6px;
  color: #f4d389;
  min-width: 0;
}
.head-left {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  min-width: 0;
}
.head-right {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}
.mini-sprite {
  width: 28px;
  height: 28px;
  object-fit: contain;
  image-rendering: pixelated;
  background: rgba(18, 10, 8, 0.42);
  border-radius: 4px;
  border: 1px solid rgba(212, 166, 86, 0.52);
  flex: none;
}
.dlg-name :deep(.name),
.dlg-name :deep(button),
.dlg-name :deep(a) {
  color: #ffe6a3 !important;
  font-weight: 800;
  font-size: 0.92rem;
  text-shadow: 0 1px 2px #000;
}
.head-title {
  font-size: 0.74rem;
  color: #e7cca0;
  font-weight: 700;
}
.head-chip {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 6px;
  border-radius: 3px;
  font-size: 0.65rem;
  font-weight: 700;
  white-space: nowrap;
  background: rgba(16, 9, 6, 0.44);
  border: 1px solid rgba(232, 189, 108, 0.42);
  color: #f2daa6;
}
.head-chip.bad {
  background: rgba(138, 28, 22, 0.78);
  border-color: rgba(255, 146, 128, 0.65);
  color: #ffe2db;
}
.head-chip.bond-badge {
  background: rgba(16, 9, 6, 0.72);
  background: color-mix(in srgb, var(--bond-color, #d9a54a) 22%, rgba(16, 9, 6, 0.8));
  border-color: var(--bond-color, rgba(232, 189, 108, 0.65));
  color: #fff6e6;
  color: color-mix(in srgb, var(--bond-color, #ffe6a3) 34%, #fff7e8);
  box-shadow: 0 0 8px var(--bond-glow, transparent);
}
.head-chip.bond-tier {
  background: rgba(18, 10, 7, 0.56);
  border-color: rgba(232, 189, 108, 0.42);
  border-color: color-mix(in srgb, var(--bond-color, #e8bd6c) 46%, rgba(232, 189, 108, 0.34));
  color: #ecd4a2;
  font-weight: 600;
  letter-spacing: 0.02em;
}
.dlg-transition-row {
  display: flex;
  align-items: center;
  padding: 0 4px 5px;
  margin-top: -2px;
}
.transition-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1.5px 9px;
  border-radius: 999px;
  font-size: 0.65rem;
  font-weight: 700;
  letter-spacing: 0.02em;
  color: #fff6e6;
  color: color-mix(in srgb, var(--to-color, #f4d389) 34%, #fff6e6);
  background: rgba(16, 9, 6, 0.72);
  background: color-mix(in srgb, var(--to-color, #d9a54a) 20%, rgba(16, 9, 6, 0.76));
  border: 1px solid rgba(232, 189, 108, 0.65);
  border-color: color-mix(in srgb, var(--to-color, #e8bd6c) 72%, rgba(255, 232, 180, 0.32));
  box-shadow: 0 0 8px color-mix(in srgb, var(--to-color, #d9a54a) 32%, transparent);
  white-space: nowrap;
}
.transition-chip.ceremony {
  color: #ffe8f1;
  background: linear-gradient(90deg, rgba(168, 42, 82, 0.8), rgba(118, 28, 72, 0.84));
  border-color: rgba(255, 174, 208, 0.85);
  box-shadow: 0 0 10px rgba(244, 63, 94, 0.48);
  animation: bond-ceremony-glow 2.2s ease-in-out infinite;
}
@keyframes bond-ceremony-glow {
  0%, 100% {
    box-shadow: 0 0 8px rgba(244, 63, 94, 0.42);
  }
  50% {
    box-shadow: 0 0 14px rgba(255, 166, 204, 0.72);
  }
}
.head-chip.squad {
  background: rgba(34, 66, 102, 0.62);
  border-color: rgba(130, 188, 255, 0.55);
  color: #d6ecff;
}
.head-doing {
  font-size: 0.68rem;
  color: #d9be8d;
  max-width: 130px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dlg-close {
  width: 22px;
  height: 22px;
  padding: 0;
  min-height: 0;
  border-radius: 4px;
  border: 1px solid rgba(226, 184, 102, 0.48);
  background: rgba(20, 10, 8, 0.46);
  color: #f3d085;
  font-size: 0.76rem;
  line-height: 1;
  cursor: pointer;
}
.dlg-close:hover {
  background: rgba(182, 122, 42, 0.42);
  color: #fff0c2;
}

/* 暖米羊皮紙內頁 */
.dlg-paper {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
  max-height: min(calc((100vh - 220px * var(--hud-scale, 1)) / var(--hud-scale, 1)), 520px);
  overflow-y: auto;
  border-radius: 3px;
  background: linear-gradient(175deg, #f5ead0 0%, #e4cfa2 100%);
  border: 1px solid #96723c;
  color: #2f1e12;
  font-size: 0.75rem;
}

.npc-bio {
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: 62px;
  overflow-y: auto;
  padding-right: 3px;
}
.bio-meta {
  font-size: 0.74rem;
  color: #4b2f18;
  line-height: 1.35;
}
.age-edit-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin-left: 2px;
  padding: 0 3px;
  border: 1px solid transparent;
  border-radius: 4px;
  background: transparent;
  color: #8b5a2b;
  font-size: 0.68rem;
  line-height: 1.1;
  cursor: pointer;
  opacity: 0.72;
  transition: opacity 0.15s, background 0.15s, border-color 0.15s;
}
.age-edit-btn:hover {
  opacity: 1;
  background: rgba(180, 128, 56, 0.18);
  border-color: rgba(155, 102, 38, 0.4);
}
.age-edit-inline {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  vertical-align: middle;
}
.age-edit-input {
  width: 56px;
  padding: 1px 4px;
  font-size: 0.72rem;
  border: 1px solid #b88b52;
  border-radius: 4px;
  background: #fffaf0;
  color: #3a2310;
}
.age-edit-ok,
.age-edit-cancel {
  padding: 0 5px;
  font-size: 0.68rem;
  line-height: 1.35;
  border-radius: 4px;
  border: 1px solid rgba(130, 86, 38, 0.45);
  cursor: pointer;
}
.age-edit-ok {
  background: #4e8a52;
  border-color: #3a6b3e;
  color: #fff;
}
.age-edit-cancel {
  background: rgba(120, 84, 46, 0.14);
  color: #5a3818;
}
.bio-rel {
  color: #7c381a;
  font-weight: 700;
}
.bio-desc,
.bio-extra {
  margin: 0;
  font-size: 0.72rem;
  line-height: 1.42;
  color: #553b23;
}
.bio-note {
  margin: 0;
  font-size: 0.73rem;
  color: #6b4827;
}
.confess-btn {
  background: linear-gradient(180deg, #c24268, #8c2344) !important;
  border-color: #ff9ec0 !important;
  color: #fff2f7 !important;
  font-weight: 800;
}
.marry-btn {
  background: linear-gradient(180deg, #d49b38, #9b6714) !important;
  border-color: #ffe39e !important;
  color: #fffaf0 !important;
  font-weight: 800;
}
.marry-bar {
  background: rgba(212, 155, 56, 0.14);
  border-color: rgba(212, 155, 56, 0.48);
}
.spouse-pill,
.lover-pill,
.camp-mate-pill {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 0.7rem;
  font-weight: 800;
}
.spouse-pill {
  background: rgba(214, 158, 46, 0.2);
  border: 1px solid rgba(202, 144, 34, 0.62);
  color: #7c4d08;
}
.lover-pill {
  background: rgba(186, 48, 92, 0.16);
  border: 1px solid rgba(196, 62, 108, 0.48);
  color: #961f47;
}
.camp-mate-pill {
  background: rgba(132, 92, 38, 0.14);
  border: 1px solid rgba(154, 108, 44, 0.42);
  color: #684418;
}
.act-btn.camp-recruit-btn {
  background: linear-gradient(135deg, #216648, #2d845d);
  border-color: #194d36;
  color: #f2fff7;
  font-weight: 700;
}
.act-btn.camp-recruit-btn:hover:not(:disabled) {
  background: linear-gradient(135deg, #287a56, #359b6e);
}
.confess-bar {
  display: flex;
  gap: 6px;
  align-items: center;
  padding: 6px 8px;
  border-radius: 6px;
  background: rgba(176, 44, 86, 0.1);
  border: 1px solid rgba(186, 62, 104, 0.36);
}
.confess-inp {
  flex: 1;
  padding: 5px 8px;
  border-radius: 5px;
  border: 1px solid rgba(162, 92, 114, 0.52);
  background: #fff9ee;
  color: #311c18;
  font-size: 0.78rem;
}
.confess-done {
  margin: 0;
  padding: 5px 8px;
  border-radius: 5px;
  background: rgba(178, 46, 88, 0.14);
  color: #8c1a40;
  font-weight: 800;
  font-size: 0.78rem;
}
.bio-note.bad {
  color: #9e271a;
  font-weight: 700;
}
.far-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.input-row {
  display: flex;
  align-items: center;
  gap: 6px;
}
.say-input {
  flex: 1 1 auto;
  min-width: 0;
  padding: 5px 8px;
  border-radius: 4px;
  border: 1px solid #a8834b;
  background: rgba(255, 250, 238, 0.88);
  color: #2c1a0e;
  font-size: 0.76rem;
}
.say-input:focus {
  outline: none;
  border-color: #8c2c16;
  background: #fffcf4;
  box-shadow: 0 0 0 2px rgba(176, 114, 38, 0.22);
}
.ability-wrap {
  flex: 0 0 156px;
  min-width: 0;
}
.ability-wrap :deep(select) {
  width: 100%;
  padding: 5px 6px;
  border-radius: 4px;
  border: 1px solid #a8834b;
  background: rgba(255, 250, 238, 0.88);
  color: #2c1a0e;
  font-size: 0.73rem;
}

.actions-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px;
}
.acts-group,
.gift-group {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
}
.act-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 9px;
  min-height: 0;
  border-radius: 4px;
  border: 1px solid #a88248;
  background: linear-gradient(180deg, #faf1db 0%, #e4cca0 100%);
  color: #362010;
  font-size: 0.74rem;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
  box-shadow: 0 1px 2px rgba(56, 32, 12, 0.16);
}
.act-btn:hover:not(:disabled) {
  border-color: #8c2c16;
  background: linear-gradient(180deg, #fff7e6 0%, #edd5a6 100%);
  color: #6b1f10;
}
.act-btn:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}
.act-btn.primary {
  background: linear-gradient(180deg, #74281d 0%, #4b1610 100%);
  border-color: #c69648;
  color: #ffe39e;
}
.act-btn.primary:hover:not(:disabled) {
  background: linear-gradient(180deg, #8c3123 0%, #5b1b13 100%);
  color: #fff2c8;
}
.act-btn.danger {
  border-color: #b44b3c;
  color: #8e1e15;
  background: linear-gradient(180deg, #fae5df 0%, #ecc6bc 100%);
}
.act-btn.ghost {
  padding: 4px 7px;
  background: rgba(255, 248, 230, 0.55);
}

.more-fold {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}
.more-fold > summary {
  list-style: none;
}
.more-fold > summary::-webkit-details-marker {
  display: none;
}
.more-items {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}

.mini-select {
  padding: 4px 6px;
  min-height: 0;
  border-radius: 4px;
  border: 1px solid #a8834b;
  background: rgba(255, 250, 238, 0.88);
  color: #2c1a0e;
  font-size: 0.73rem;
}
.gift-sel {
  max-width: 138px;
}
.gift-hint {
  font-size: 0.68rem;
  color: #6f4821;
}

.hire-bar,
.hostile-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  padding: 5px 8px;
  border-radius: 4px;
  border: 1px dashed #a88248;
  background: rgba(255, 250, 236, 0.55);
  font-size: 0.73rem;
}
.offer-lbl {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.offer-inp {
  width: 72px;
  padding: 2px 5px;
  border-radius: 3px;
  border: 1px solid #a8834b;
  background: #fffcf4;
  color: #2c1a0e;
  font-size: 0.73rem;
}
.muted {
  color: #6d5031;
}
.head-chip.emerald {
  background: linear-gradient(180deg, rgba(22, 163, 74, 0.92), rgba(11, 95, 45, 0.96));
  color: #d7ffe6;
  border: 1px solid #4ade80;
  box-shadow: 0 0 8px rgba(34, 211, 107, 0.45);
}
.act-btn.teach {
  border-color: #2f855a;
  background: linear-gradient(180deg, #e7faee 0%, #c6ebd3 100%);
  color: #14492d;
}
.act-btn.teach:disabled {
  opacity: 0.56;
  cursor: not-allowed;
}
.prof-feedback-bar {
  margin: 0 0 8px;
  padding: 6px 10px;
  border-radius: 5px;
  background: rgba(34, 168, 92, 0.14);
  border: 1px solid rgba(34, 168, 92, 0.45);
  color: #1c4e31;
  font-size: 0.78rem;
  font-weight: 700;
}
.mini-trade-modal {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.mini-trade-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  padding-bottom: 6px;
  border-bottom: 1px solid rgba(168, 130, 72, 0.35);
}
.mini-trade-tabs {
  display: flex;
  gap: 6px;
}
.mini-trade-msg {
  color: #1b653c;
  font-size: 0.8rem;
  font-weight: 700;
  margin: 0;
}
.mini-trade-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 56vh;
  overflow-y: auto;
}
.mini-trade-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 6px;
  background: rgba(255, 250, 238, 0.78);
  border: 1px solid rgba(168, 130, 72, 0.32);
}
.mini-trade-info {
  min-width: 0;
}
.mini-trade-desc {
  font-size: 0.75rem;
  color: #6d5031;
  margin-top: 2px;
}
.mini-trade-act {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}
.mini-trade-price {
  font-weight: 700;
  color: #7c4d12;
  font-size: 0.82rem;
}

/* 臨時委託互動卡片（羊皮紙內嵌樣式，區分日常／隱秘試探／危險暗殺／可交付） */
.comm-card {
  margin: 4px 0 8px;
  padding: 9px 11px;
  border-radius: 7px;
  background: rgba(255, 250, 236, 0.88);
  border: 1.5px solid rgba(176, 128, 52, 0.58);
  box-shadow: 0 2px 8px rgba(48, 28, 10, 0.12);
  display: grid;
  gap: 5px;
}
.comm-card.hidden {
  background: rgba(246, 241, 252, 0.86);
  border-color: rgba(122, 86, 168, 0.56);
}
.comm-card.shady,
.comm-card.deadly {
  background: rgba(255, 243, 240, 0.9);
  border-color: rgba(178, 58, 48, 0.58);
}
.comm-card.ready {
  background: linear-gradient(180deg, rgba(255, 251, 224, 0.96), rgba(250, 237, 186, 0.92));
  border-color: rgba(196, 134, 24, 0.82);
  box-shadow: 0 0 0 1px rgba(245, 200, 75, 0.35), 0 3px 10px rgba(84, 52, 8, 0.18);
}
.comm-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.comm-badge {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 0.7rem;
  font-weight: 800;
  background: #ffffff;
  border: 1.5px solid #2b2118;
  color: #1f160d;
}
.comm-badge.mystery {
  background: #f5ecff;
  border-color: #5b3b8c;
  color: #3f216b;
}
.comm-badge.deadly,
.comm-badge.shady {
  background: #fff0ee;
  border-color: #9e2a22;
  color: #841d17;
}
.comm-badge.active {
  background: #e9f3ff;
  border-color: #2e5c8a;
  color: #1d4268;
}
.comm-badge.ready {
  background: #f5c84b;
  border-color: #6b4106;
  color: #3a1f00;
}
.comm-risk {
  font-size: 0.68rem;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 4px;
  background: rgba(120, 92, 52, 0.14);
  color: #5c401c;
}
.comm-risk.shady,
.comm-risk.deadly {
  background: rgba(180, 44, 34, 0.14);
  color: #8f1d16;
}
.comm-title {
  font-size: 0.86rem;
  color: #2c1a0a;
}
.comm-mood {
  font-size: 0.74rem;
  color: #634d7a;
}
.comm-expire {
  margin-left: auto;
  font-size: 0.7rem;
  color: #7c5c34;
}
.comm-tell {
  margin: 0;
  font-size: 0.76rem;
  font-style: italic;
  color: #563e70;
  line-height: 1.45;
}
.comm-quote {
  margin: 0;
  font-size: 0.8rem;
  color: #2c1d10;
  line-height: 1.5;
  padding-left: 8px;
  border-left: 2.5px solid rgba(164, 118, 48, 0.55);
}
.comm-card.hidden .comm-quote {
  border-left-color: rgba(116, 78, 162, 0.55);
}
.comm-brief {
  margin: 0;
  font-size: 0.75rem;
  color: #5b4124;
  line-height: 1.45;
}
.comm-obj-line {
  margin: 0;
  padding: 5px 8px;
  border-radius: 5px;
  background: rgba(196, 134, 24, 0.14);
  border-left: 3px solid #9e6514;
  font-size: 0.78rem;
  color: #2c1a08;
  line-height: 1.45;
}
.comm-obj-line.ready {
  background: rgba(245, 200, 75, 0.28);
  border-left-color: #b2720c;
}
.comm-notes {
  margin: 0;
  padding-left: 16px;
  font-size: 0.73rem;
  color: #4b3822;
  display: grid;
  gap: 2px;
}
.comm-foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 2px;
}
.comm-hint {
  font-size: 0.7rem;
  color: #7a5c38;
}
.comm-target-banner {
  margin: 2px 0 7px;
  padding: 6px 9px;
  border-radius: 6px;
  background: rgba(255, 245, 218, 0.88);
  border: 1px dashed rgba(176, 112, 34, 0.65);
  font-size: 0.75rem;
  color: #4f3212;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  line-height: 1.45;
}
.comm-target-tag {
  font-weight: 800;
  font-size: 0.7rem;
  padding: 1px 6px;
  border-radius: 4px;
  background: rgba(196, 126, 28, 0.18);
  color: #7c4208;
}

.debate-goal-box {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
  border-radius: 9px;
  background: rgba(154, 108, 52, 0.12);
  border: 1px solid rgba(154, 108, 52, 0.35);
}
.debate-goal-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
.debate-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 9px;
  font-size: 11px;
  border-radius: 999px;
  border: 1px solid rgba(130, 92, 48, 0.38);
  background: rgba(255, 248, 232, 0.9);
  color: #4b331b;
  cursor: pointer;
  transition: background 0.14s, border-color 0.14s, transform 0.12s;
}
.debate-chip:hover {
  background: #f2dfb8;
}
.debate-chip.active {
  background: linear-gradient(180deg, #e5b769, #c48b38);
  color: #241305;
  border-color: #8c5310;
  font-weight: 800;
}
.debate-chip .chip-lock {
  font-style: normal;
  font-size: 10px;
  padding: 0 4px;
  border-radius: 999px;
  background: rgba(153, 27, 27, 0.14);
  color: #991b1b;
  font-weight: 700;
}
.debate-chip.active .chip-lock {
  background: rgba(127, 29, 29, 0.85);
  color: #fecaca;
}
.debate-goal-preview {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 5px 8px;
  border-radius: 6px;
  background: rgba(255, 250, 238, 0.78);
  border: 1px dashed rgba(146, 102, 48, 0.35);
  font-size: 11px;
  line-height: 1.45;
}
.dgp-reward {
  color: #2d5a27;
  font-weight: 700;
}
.dgp-lock {
  color: #991b1b;
  font-weight: 700;
}
.debate-goal-row {
  display: flex;
  gap: 6px;
  align-items: center;
}
.debate-goal-row input {
  flex: 1;
  min-width: 0;
  padding: 5px 8px;
  border-radius: 6px;
  border: 1px solid rgba(130, 92, 48, 0.42);
  background: rgba(255, 252, 244, 0.95);
  color: #2b1d11;
  font-size: 12px;
}
.act-btn.noble-sponsor-btn.ready {
  border-color: #c9922c;
  background: linear-gradient(180deg, #fff1c2, #e8c36a);
  color: #3a1f05;
  font-weight: 800;
  box-shadow: 0 2px 10px rgba(212, 158, 52, 0.35);
}
.act-btn.noble-sponsor-btn.endorsed {
  border-color: rgba(45, 118, 66, 0.5);
  background: rgba(45, 118, 66, 0.12);
  color: #205c32;
}

@media (prefers-reduced-motion: reduce) {
  .wc3-npc-dialogue {
    animation: none;
  }
  .transition-chip.ceremony {
    animation: none;
  }
}
</style>

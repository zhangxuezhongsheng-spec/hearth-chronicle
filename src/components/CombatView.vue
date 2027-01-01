<script setup lang="ts">
import { useSummary } from '@/engine/inventory'
import { computed, defineAsyncComponent, h, inject, nextTick, onBeforeUnmount, onMounted, provide, ref, shallowRef, watch } from 'vue'
import mapUrl from '../../assets/map/elondia-map.webp'
import {
  abilityApCost, abilityNeedsTile, abilityRangeOf, activeCombatPassives, castCircle, combatAbilityDef, combatItems, currentActor, defenseMult, isActive, isDowned, isDying, isFriendlyFireAoe, isRooted,
  itemNeedsTarget, itemTargets, moveRangeFor, multLabel, passiveBadgesOf, shoveTargets, struggleDc, struggleTargets,
  threatMultOf, threatShares, unusableReason, validTargets, weaponRangeOf,
  type BattlePos, type Combatant,
} from '@/engine/combat'
import { computeCombatSummary } from '@/engine/combatStats'
import { luckyThreshold } from '@/engine/character'
import { currentStamina, maxStamina, staminaCheckBonus } from '@/engine/stamina'
import { abilities, abilityDef, className, classPassiveDef, combatRules, damageTypeName, lewdRules, describeStatus, monsterTraits, statusDef, type AbilityDef } from '@/engine/data'
import { formatClassWithSubclass, subclassName, unlockedSubclassMilestones } from '@/engine/subclasses'
import { upcastText } from '@/engine/upcast'
import { describeCombatLine, type CombatLogDamageGroup } from '@/narrator/describe'
import { banner, climaxBreath, fxOn, type BannerKind, flash, floatText, lustHit, screenFlash, screenShake, shake, shatter } from '@/fx/fx'
import { BUFF_COLOR, CRIT_COLOR, DEBUFF_COLOR, HEAL_COLOR, MISS_COLOR, PHYSICAL_COLOR, cuesFor, unplayedHpDelta } from '@/fx/combatFx'
import type { DamageBreakdown, TimelineEntry } from '@/engine/types'
import { useGame } from '@/stores/game'
import { useSettings } from '@/stores/settings'
import { useAchievements } from '@/stores/achievements'
import CombatGrid from './CombatGrid.vue'
import LustBar from './combat/LustBar.vue'
import { combatProjectionKey, type CombatProjection } from './tabletop/combatProjection'
import { entryPlaybackMs } from './combatPlayback'
import type { DiceRollCue } from './D20Overlay.vue'
import NameTag from './NameTag.vue'
import GameIcon from './ui/GameIcon.vue'
import ContentIcon from './icons/ContentIcon.vue'
import BottomSheet from './mobile/BottomSheet.vue'
import SwipeTabs from './mobile/SwipeTabs.vue'
import { isMobile } from './mobile/mobile'
import AbilityCategoryChips from './ui/AbilityCategoryChips.vue'
import { abilityCategory, isAbilityCategory } from '@/engine/abilityCategory'
import { COMBAT_ITEM_KINDS, combatItemKind } from '@/engine/combat'
import type { AbilityCategoryId } from '@/engine/data'
import { vMarquee } from './marquee'

const props = defineProps<{ tabletopSurface?: boolean }>()

const emit = defineEmits<{ finished: []; open: [what: 'party' | 'settings'] }>()
const game = useGame()
const outerProjection = inject(combatProjectionKey, null)
const tabletopProjection = outerProjection ?? shallowRef<CombatProjection | null>(null)
if (!outerProjection) provide(combatProjectionKey, tabletopProjection)

// 手機端 3D 戰典／平面戰場切換（預設啟用 3D 戰典，可隨時一鍵切為平面並記住偏好）
const MOBILE_3D_KEY = 'elondia.mobileCombat3d'
function readMobile3dPref(): boolean {
  try {
    const saved = localStorage.getItem(MOBILE_3D_KEY)
    return saved === null ? true : saved !== '0'
  } catch {
    return true
  }
}
const mobile3dMode = ref<boolean>(readMobile3dPref())
const mobile3dActive = computed(() => isMobile.value && mobile3dMode.value)
const rosterSheetOpen = ref(false)
function toggleMobile3dMode() {
  mobile3dMode.value = !mobile3dMode.value
  try { localStorage.setItem(MOBILE_3D_KEY, mobile3dMode.value ? '1' : '0') } catch { /* ignore */ }
  if (!mobile3dMode.value && !outerProjection) {
    tabletopProjection.value = null
  }
}
const MobileCombat3DScene = defineAsyncComponent({
  loader: () => import('./tabletop/Tabletop3DScene.vue'),
  delay: 100,
  loadingComponent: {
    render: () => h('div', { class: 'm3d-loading' }, '正在翻開 3D 戰典…'),
  },
})
const MobileFlatDiceHud = defineAsyncComponent(() => import('./tabletop/TabletopAttackDiceHud.vue'))
import type { AttackDiceRollMeta, AttackDiceRollOutcome, AttackDiceTelemetry, TabletopAttackDice3D } from './tabletop/tabletopAttackDice3D'
import type { AttackDieSpec } from '@/engine/combat'

// 手機 2D 平面戰場按需 3D 實體攻擊骰覆層（僅在平面模式開啟骰子動畫並真正攻擊時懶載入 Three.js，不佔首屏體積，隨時可由頂欄 🎲 按鈕關閉）
const flatDiceHost = ref<HTMLElement | null>(null)
const flatDiceTelemetry = ref<AttackDiceTelemetry | null>(null)
const flatDiceViewport = ref({ width: 390, height: 844 })
let flatDiceInst: TabletopAttackDice3D | null = null
let flatDiceCamera: { aspect: number; updateProjectionMatrix(): void } | null = null
let flatDiceRaf = 0
let flatDiceLastT = 0

function stopFlatDiceLoop() {
  if (flatDiceRaf) {
    cancelAnimationFrame(flatDiceRaf)
    flatDiceRaf = 0
  }
}
function cancelFlatAttackDice() {
  stopFlatDiceLoop()
  if (flatDiceInst) {
    flatDiceInst.cancel()
    flatDiceInst.domElement.style.display = 'none'
  }
  flatDiceTelemetry.value = null
}
async function rollFlatAttackDice(specs: readonly AttackDieSpec[], meta: AttackDiceRollMeta): Promise<AttackDiceRollOutcome> {
  const host = flatDiceHost.value
  if (!host || document.hidden) {
    const vals = specs.map((s) => 1 + Math.floor(Math.random() * Math.max(1, s.sides)))
    return { values: vals, total: vals.reduce((a, b) => a + b, 0) }
  }
  try {
    const [{ TabletopAttackDice3D: DiceCls }, THREE] = await Promise.all([
      import('./tabletop/tabletopAttackDice3D'),
      import('three'),
    ])
    const w = Math.max(1, host.clientWidth || window.innerWidth)
    const h = Math.max(1, host.clientHeight || window.innerHeight)
    if (!flatDiceInst) {
      flatDiceInst = new DiceCls(w, h)
      flatDiceInst.domElement.style.display = 'none'
      host.appendChild(flatDiceInst.domElement)
    } else {
      flatDiceInst.resize(w, h)
    }
    const cam = new THREE.PerspectiveCamera(42, w / h, 0.1, 40)
    cam.position.set(0, 6.2, 4.6)
    cam.lookAt(0, 0.65, 0)
    flatDiceCamera = cam
    flatDiceInst.domElement.style.display = 'block'
    flatDiceLastT = performance.now()
    const tick = () => {
      if (!flatDiceInst || !flatDiceInst.isActive) {
        stopFlatDiceLoop()
        if (flatDiceInst) flatDiceInst.domElement.style.display = 'none'
        flatDiceTelemetry.value = null
        return
      }
      const now = performance.now()
      const dt = Math.min(0.05, Math.max(0.001, (now - flatDiceLastT) / 1000))
      flatDiceLastT = now
      const rw = Math.max(1, host.clientWidth || window.innerWidth)
      const rh = Math.max(1, host.clientHeight || window.innerHeight)
      if (flatDiceCamera && Math.abs(flatDiceCamera.aspect - rw / rh) > 0.01) {
        flatDiceCamera.aspect = rw / rh
        flatDiceCamera.updateProjectionMatrix()
        flatDiceInst.resize(rw, rh)
      }
      flatDiceInst.updateAndRender(cam, dt)
      if (flatDiceInst.isActive) {
        const rect = host.getBoundingClientRect()
        flatDiceViewport.value = { width: Math.max(1, window.innerWidth), height: Math.max(1, window.innerHeight) }
        flatDiceTelemetry.value = flatDiceInst.getTelemetry(cam, rw, rh, rect.left, rect.top)
        flatDiceRaf = requestAnimationFrame(tick)
      } else {
        stopFlatDiceLoop()
        flatDiceInst.domElement.style.display = 'none'
        flatDiceTelemetry.value = null
      }
    }
    const promise = flatDiceInst.roll(specs, { ...meta, mobileCompact: true }, 0.62)
    stopFlatDiceLoop()
    flatDiceRaf = requestAnimationFrame(tick)
    return await promise
  } catch (err) {
    console.warn('手機平面模式 3D 攻擊骰初始化失敗，自動降級為數值擲骰：', err)
    const vals = specs.map((s) => 1 + Math.floor(Math.random() * Math.max(1, s.sides)))
    return { values: vals, total: vals.reduce((a, b) => a + b, 0) }
  }
}
onBeforeUnmount(() => {
  cancelFlatAttackDice()
  flatDiceInst?.dispose()
  flatDiceInst = null
})
function onMobileProjectionReady(proj: CombatProjection | null) {
  if (!outerProjection) tabletopProjection.value = proj
}
function onMobileWebglLost() {
  if (!mobile3dMode.value) return
  mobile3dMode.value = false
  if (!outerProjection) tabletopProjection.value = null
  game.flash('3D 畫面異常，已自動切換為平面戰場繼續戰鬥')
}
function zoomMobile3d(delta: number) {
  tabletopProjection.value?.zoom?.(delta)
}
function resetMobile3dOrbit() {
  tabletopProjection.value?.resetOrbit()
}
const combat = computed(() => game.state?.combat!)
// 仇恨值：敵人選目標的機率（不是絕對的）
const shares = computed(() => (combat.value ? threatShares(combat.value) : {}))
const actor = computed(() => (combat.value ? currentActor(combat.value) : undefined))
/** 當前行動者是否處於可由玩家主動操作的活躍狀態（排除瀕死、倒地、綠框自動友軍） */
const actorCanAct = computed(() => !!actor.value && actor.value.side === 'party' && !actor.value.autoAlly && isActive(actor.value) && !isDying(actor.value))
const party = computed(() => (combat.value ? combat.value.combatants.filter((c) => c.side === 'party') : []))
const foes = computed(() => (combat.value ? combat.value.combatants.filter((c) => c.side === 'enemy') : []))
const names = computed(() => Object.fromEntries([
  ...(game.state?.party ?? []).map((m) => [m.id, m.name]),
  ...(combat.value?.combatants ?? []).map((c) => [c.id, c.name]),
]))
function staminaOf(c: Combatant) {
  const member = game.state?.party.find((m) => m.id === c.id)
  if (!member) return null
  const cur = currentStamina(member)
  const max = maxStamina(member)
  const mod = staminaCheckBonus(member)
  return { cur, max, mod }
}
const log = ref<HTMLElement | null>(null)
const costs = combatRules.action_costs

/** 已選擇、等待指定目標的行動 */
const pending = ref<{ kind: 'attack' } | { kind: 'shove' } | { kind: 'struggle' } | { kind: 'ability'; ability: AbilityDef; circle?: number } | { kind: 'item'; item: string } | null>(null)
const isDeploy = computed(() => combat.value?.phase === 'deploy')
const mvpSummary = computed(() => (combat.value
  ? computeCombatSummary(combat.value)
  : { rounds: 0, skipped: false, totalFriendlyFireCount: 0, friendlyFireOffenders: [] }))

// 升環：選要用幾環施放下一個法術（null＝自動，用最低可用的）；施放後、換人時回到自動
const upcastPick = ref<number | null>(null)
watch(() => actor.value?.id, () => { upcastPick.value = null })
/** 能選的環數：第 2 環以上、還有剩的 */
const upcastCircles = computed(() => {
  const a = actor.value
  if (!a || !a.abilities.some((id) => abilities[id]?.type === 'spell')) return []
  return a.slotMax.map((max, i) => ({ circle: i + 1, left: a.slots[i] ?? 0, max })).filter((x) => x.circle > 1 && x.max > 0)
})
/** 這個法術要指定的環數（選的比法術本身高才算升環） */
function wantedCircle(a: AbilityDef): number | undefined {
  return a.type === 'spell' && upcastPick.value !== null && upcastPick.value > (a.circle ?? 1) ? upcastPick.value : undefined
}
/** 這個法術實際會用幾環施放 */
function usedCircle(a: AbilityDef): number | null {
  return actor.value && a.type === 'spell' ? castCircle(actor.value, a, wantedCircle(a)) : null
}
/** 升環的說明：「升 2 環：傷害 +2d6」 */
function upcastNote(a: AbilityDef): string {
  const used = usedCircle(a)
  const n = used !== null ? used - (a.circle ?? 1) : 0
  if (n <= 0) return ''
  return `升 ${n} 環：${upcastText(a, n) || '沒有額外效果'}`
}

const targets = computed(() => {
  if (!actor.value || !pending.value) return []
  if (pending.value.kind === 'item') return itemTargets(combat.value, pending.value.item)
  if (pending.value.kind === 'struggle') return struggleTargets(combat.value, actor.value)
  if (pending.value.kind === 'shove') return shoveTargets(combat.value, actor.value)
  if (pending.value.kind === 'ability' && abilityNeedsTile(pending.value.ability)) return []
  return validTargets(combat.value, actor.value.id, pending.value.kind === 'ability' ? pending.value.ability : undefined)
})

/** 目前行動者武器射程內能打到的敵人／相鄰可推擠的敵人 */
const weaponTargets = computed(() => (actor.value ? validTargets(combat.value, actor.value.id) : []))
const shovable = computed(() => (actor.value ? shoveTargets(combat.value, actor.value) : []))

// 掙脫（自己）、撕開（隊友）戰鬥中的拘束：只有一個對象時直接做
const struggleAp = lewdRules.unbind.combat.ap
/** 行動點上限超過這個數字時改寫數字（高等級的圓點會把生命值擠掉） */
const AP_PIPS_MAX = 8
const bound = computed(() => (actor.value ? struggleTargets(combat.value, actor.value) : []))
const struggleTitle = computed(() => bound.value.map((t) => `${t.id === actor.value?.id ? '掙脫' : `撕開${t.name}身上的`}拘束：DC ${struggleDc(combat.value, actor.value!, t)}`).join('\n'))
function struggle() {
  if (bound.value.length === 1) send({ type: 'struggle', target: bound.value[0]!.id })
  else pending.value = { kind: 'struggle' }
}

// 道具：行囊裡可以在戰鬥中使用的東西
const items = computed(() => combatItems(game.state!))
/** 道具依效果分組（回復、攻擊、增益・解除、慾望、逃脫）；電腦版的道具區可以摺疊（記在這個瀏覽器） */
const itemGroups = computed(() => COMBAT_ITEM_KINDS
  .map((k) => ({ ...k, items: items.value.filter((i) => combatItemKind(i.def.use) === k.id) }))
  .filter((g) => g.items.length))
const ITEMS_OPEN = 'elondia.combatItemsOpen'
const itemsOpen = ref(readItemsOpen())
function readItemsOpen(): boolean {
  try {
    return localStorage.getItem(ITEMS_OPEN) !== 'closed'
  } catch {
    return true
  }
}
function toggleItems(e: Event) {
  itemsOpen.value = (e.target as HTMLDetailsElement).open
  try {
    localStorage.setItem(ITEMS_OPEN, itemsOpen.value ? 'open' : 'closed')
  } catch {
    // 瀏覽器不給存：只是下次不記得
  }
}
function itemEffect(name: string): string {
  return useSummary(items.value.find((i) => i.name === name)?.def.use).replace('・戰鬥中', '')
}

// 技能的分類按鈕（engine/abilityCategory.ts）：記在這個瀏覽器，換人時那個人沒有這個分類就回到全部
const CAT_KEY = 'elondia.combatAbilityCat'
const abCat = ref<AbilityCategoryId | ''>(readCat())
function readCat(): AbilityCategoryId | '' {
  try {
    const v = localStorage.getItem(CAT_KEY)
    return isAbilityCategory(v) ? v : ''
  } catch {
    return ''
  }
}
watch(abCat, (v) => {
  try {
    localStorage.setItem(CAT_KEY, v)
  } catch {
    // 瀏覽器不給存：只是下次不記得
  }
})
const allAbilities = computed(() => (actor.value ? actor.value.abilities.filter((id) => !!abilities[id]).map((id) => combatAbilityDef(actor.value, id)) : []))
// 角色詳情隱藏的能力（Character.hiddenAbilities）：不列出來，「顯示隱藏的」可以臨時打開
const hiddenIds = computed(() => new Set(game.state?.party.find((m) => m.id === actor.value?.id)?.hiddenAbilities ?? []))
/** 本回合已無剩餘 AP，或所有進攻／技能／常規行動與移動力均已用盡時，高亮提醒玩家點擊「結束回合」 */
const endTurnRecommended = computed(() => {
  const a = actor.value
  if (!a || !actorCanAct.value || combat.value.status !== 'ongoing' || isDeploy.value || pending.value || isReplaying.value) return false
  if (a.ap <= 0) return true
  const canAtk = a.ap >= costs.weapon_attack && weaponTargets.value.length > 0
  const canAnyAbility = allAbilities.value.some((ab) => !hiddenIds.value.has(ab.id) && reason(ab) === null)
  const canDash = a.ap >= 1 && !a.dashed && !isRooted(a)
  const canShove = a.ap >= 1 && shovable.value.length > 0
  const canStruggle = bound.value.length > 0 && a.ap >= struggleAp.value
  const hasMove = (a.moveLeft ?? 0) > 0 && !isRooted(a)
  return !canAtk && !canAnyAbility && !canDash && !canShove && !canStruggle && !hasMove
})
const hiddenCount = computed(() => allAbilities.value.filter((a) => hiddenIds.value.has(a.id)).length)
const showHidden = ref(false)
// 「顯示隱藏的」只對這一位：換人時收起（各人的隱藏各自獨立）
watch(() => actor.value?.id, () => { showHidden.value = false })
const actorAbilities = computed(() => allAbilities.value.filter((a) => showHidden.value || !hiddenIds.value.has(a.id)))
const inCat = (x: AbilityDef) => !abCat.value || abilityCategory(x) === abCat.value

const groups = computed(() => {
  const a = actor.value
  if (!a) return []
  const list = actorAbilities.value.filter(inCat)
  // 慾望技能獨立成欄（abilityCategory 的 lust）：不留在技能／法術／戲法裡重複出現
  const notLust = (x: AbilityDef) => abilityCategory(x) !== 'lust'
  return [
    { name: '技能', items: list.filter((x) => x.type === 'skill' && notLust(x)) },
    { name: '法術', items: list.filter((x) => x.type === 'spell' && notLust(x)).sort((x, y) => (x.circle ?? 0) - (y.circle ?? 0)) },
    { name: '戲法', items: list.filter((x) => x.type === 'cantrip' && notLust(x)) },
    { name: '慾望', items: list.filter((x) => abilityCategory(x) === 'lust') },
  ].filter((g) => g.items.length > 0)
})

function reason(a: AbilityDef): string | null {
  return actor.value ? unusableReason(combat.value, actor.value, a.id, wantedCircle(a)) : '不是你的回合'
}

function rangeTag(a: AbilityDef): string {
  const r = actor.value ? abilityRangeOf(actor.value, a) : (a.range ?? 1)
  const parts: string[] = []
  if (a.move?.kind === 'teleport') parts.push(`瞬移 ${a.move.dist}`)
  else if (a.move?.kind === 'leap') parts.push(`飛躍 ${a.move.dist}`)
  else if (a.move?.kind === 'charge') parts.push(`衝鋒 ${a.move.dist}`)
  else if (a.aoe?.shape === 'self_area') parts.push(`周圍 ${a.aoe.radius * 2 + 1}×${a.aoe.radius * 2 + 1}`)
  else if (r === 0) parts.push('自身')
  else parts.push(r <= 2 ? `近戰 ${r}` : `射程 ${r}`)
  if (a.aoe?.shape === 'square') parts.push(`${a.aoe.radius * 2 + 1}×${a.aoe.radius * 2 + 1}`)
  else if (a.aoe?.shape === 'line') parts.push(`直線 ${a.aoe.radius}`)
  else if (a.aoe?.shape === 'cone') parts.push(`錐形 ${a.aoe.radius}`)
  if (a.move?.kind === 'knockback') parts.push(`擊退 ${a.move.dist}`)
  else if (a.move?.kind === 'retreat') parts.push(`後撤 ${a.move.dist}`)
  return parts.join('・')
}

function costText(a: AbilityDef): string {
  const ap = abilityApCost(a)
  const rt = rangeTag(a)
  if (a.type === 'cantrip') return `0 AP・${rt}`
  if (a.type === 'spell') {
    const used = usedCircle(a)
    return `${a.circle}${used !== null && used > (a.circle ?? 1) ? `→${used}` : ''} 環・${ap} AP・${rt}`
  }
  const gain = a.ap_gain ? `・+${a.ap_gain} AP` : a.ap_gain_on_hit ? `・命中 +${a.ap_gain_on_hit} AP` : ''
  return `${ap} AP${gain}・${rt}`
}

const resolvingAttackDice = ref(false)
let stagedHitDiceId: number | null = null
let stagedHitResolve: (() => void) | null = null
const preplayedHitSeqs = new Set<number>()

async function send(action: Parameters<typeof game.act>[0]) {
  if (resolvingAttackDice.value) return
  if (
    action.type !== 'deploy_move'
    && action.type !== 'deploy_confirm'
    && action.type !== 'auto_turn'
    && action.type !== 'skip_overlevel'
    && action.type !== 'surrender'
    && action.type !== 'end_turn'
    && !actorCanAct.value
  ) {
    return
  }
  pending.value = null
  if (action.type === 'ability' && abilities[action.ability]?.type === 'spell') upcastPick.value = null

  // 僅我方主動攻擊／傷害技能：先播原版命中骰 -> 命中後把所有攻擊骰從天而降掉在 3D 桌上滾停讀面 -> 再拿真實點數算傷害與播攻擊動畫！
  const roller = tabletopProjection?.value?.rollAttackDice ?? (isMobile.value ? rollFlatAttackDice : undefined)
  if (
    diceAnimOn.value
    && fxOn()
    && roller
    && (action.type === 'attack' || action.type === 'ability')
  ) {
    const probe = game.probePlayerAttack(action)
    if (probe?.hasAttackDice) {
      const startCombat = game.state?.combat
      const actorId = actor.value?.id
      // 先暫停背景時間軸計時器，避免前一條動畫的 timer 在我們播命中骰時搶占 diceCue 造成卡死
      if (timer) { clearTimeout(timer); timer = null }
      resolvingAttackDice.value = true
      try {
        if (probe.hitRoll && diceAnimOn.value) {
          const id = diceSeq++
          stagedHitDiceId = id
          diceCue.value = { id, ...probe.hitRoll }
          await new Promise<void>((resolve) => {
            let done = false
            const finishHit = () => {
              if (done) return
              done = true
              clearTimeout(hitGuard)
              resolve()
            }
            const hitGuard = setTimeout(finishHit, 4500)
            stagedHitResolve = finishHit
          })
          stagedHitDiceId = null
          stagedHitResolve = null
          diceCue.value = null
        }
        if (game.state?.combat !== startCombat || startCombat?.status !== 'ongoing') return
        const rollGuardMs = combatSpeed.value >= 2 ? 4200 : 6500
        let rollGuardTimer: ReturnType<typeof setTimeout> | null = null
        const outcome = await Promise.race([
          roller(probe.diceSpecs, {
            actorName: probe.actorName,
            actionName: probe.actionName,
            formulaText: probe.formulaText,
            crit: probe.crit,
            speed: combatSpeed.value,
            resolveDamage: (values) => game.evaluateAttackDiceOutcome(action, values),
          }).finally(() => {
            if (rollGuardTimer) { clearTimeout(rollGuardTimer); rollGuardTimer = null }
          }),
          new Promise<{ values: number[]; total: number }>((resolve) => {
            rollGuardTimer = setTimeout(() => {
              rollGuardTimer = null
              tabletopProjection?.value?.cancelAttackDice?.()
              cancelFlatAttackDice()
              const vals = probe.diceSpecs.map((s) => 1 + Math.floor(Math.random() * Math.max(1, s.sides)))
              resolve({ values: vals, total: vals.reduce((a, b) => a + b, 0) })
            }, rollGuardMs)
          }),
        ])
        if (game.state?.combat !== startCombat || startCombat?.status !== 'ongoing') return
        const prevLen = combat.value.timeline.length
        game.act(action, { attackDiceRolls: outcome.values })
        achievements.recordCombatRoll(
          {
            sides: probe.diceSpecs.map((d) => d.sides),
            values: outcome.values,
            crit: probe.crit,
            isAbility: action.type === 'ability',
            damageTotal: outcome.total,
          },
          game.state,
        )
        if (probe.hitRoll && actorId) {
          let skippedFirst = false
          for (const e of combat.value.timeline.slice(prevLen)) {
            if (e.actor !== actorId) break
            if (e.roll?.natural !== undefined && (!e.friendlyFire || !skippedFirst)) {
              preplayedHitSeqs.add(e.seq)
              skippedFirst = true
            }
          }
        }
        return
      } finally {
        stagedHitDiceId = null
        stagedHitResolve = null
        resolvingAttackDice.value = false
        pump()
      }
    }
  }
  // New actions may append to the timeline, but must not interrupt an entry
  // already animating (played counts started entries, not completed ones).
  game.act(action)
  if (action.type === 'ability') {
    achievements.recordAbilityCast(game.state)
  }
}

/** 慾望技能的短標籤（滑鼠提示的一行）：加減慾望、清淨反噬、引爆…… */
function lustTags(a: AbilityDef): string[] {
  const tags: string[] = []
  if (a.lust_gain?.flat) tags.push(`慾望 +${a.lust_gain.flat}`)
  if (a.lust_relief) tags.push(`消退慾望 ${a.lust_relief}`)
  if (a.lust_cost) tags.push(`耗慾望 ${a.lust_cost}`)
  if (a.requires_lust) tags.push(`需慾望 ≥ ${Math.round(a.requires_lust * 100)}%`)
  if (a.lust_transfer) {
    const t = a.lust_transfer
    tags.push(t.mode === 'spread' ? `分流 ${Math.round((t.ratio ?? 0) * 100)}% 的慾望` : `吸收隊友慾望 ${t.amount ?? 0}`)
    if (t.shield_per) tags.push(`每 ${t.shield_per} 點換 1 臨時生命`)
    if (t.dump) tags.push('不會高潮')
  }
  if (a.purity) tags.push(`清淨：需慾望 ≤ ${Math.round(a.purity.max * 100)}%・反噬 ${Math.round(a.purity.backlash * 100)}%`)
  if (a.burst) tags.push(`引爆${a.burst.heal ? '（轉為治療）' : a.burst.type ? ` ${damageTypeName(a.burst.type)}` : ''} ×${a.burst.mult}`)
  if (a.brood) tags.push(`苗床 ${Math.round(a.brood.chance * 100)}%`)
  return tags
}

/** 法術按鈕的滑鼠提示：說明、慾望標籤、射程／範圍、升環、不能用的原因 */
function abilityTitle(a: AbilityDef): string {
  const r = reason(a)
  const ffNote = a.aoe && a.damage?.length && a.target !== 'all_allies' && a.target !== 'self'
    ? (isFriendlyFireAoe(a) ? '⚠ 範圍會波及友軍' : '✓ 僅傷敵方（不誤傷隊友）')
    : ''
  const lust = lustTags(a)
  return [a.desc, lust.length ? `慾望：${lust.join('・')}` : '', `戰棋範圍：${rangeTag(a)}`, ffNote, upcastNote(a), r ? `（${r}）` : ''].filter(Boolean).join('\n')
}

// 自願戰敗：左邊切換「不幸／主動」（記在這個瀏覽器），右邊的「戰敗」長按一秒才以戰敗結束（避免誤觸）；規則和一般戰敗一樣，只影響交給 AI 的文字
const SURRENDER = 'elondia.surrender'
const willing = ref(readWilling())
function readWilling(): boolean {
  try {
    return localStorage.getItem(SURRENDER) === 'willing'
  } catch {
    return false
  }
}
function toggleWilling() {
  willing.value = !willing.value
  try {
    localStorage.setItem(SURRENDER, willing.value ? 'willing' : 'unlucky')
  } catch {
    // 記不住也沒關係
  }
}
const HOLD_MS = 1000
/** 長按「戰敗」：按住時填滿，放開或移開就取消 */
const holding = ref(false)
let holdTimer: ReturnType<typeof setTimeout> | undefined
function holdStart(e?: Event) {
  if (e instanceof PointerEvent && e.button !== 0) return
  if (holding.value) return
  holding.value = true
  holdTimer = setTimeout(() => {
    holding.value = false
    send({ type: 'surrender', willing: willing.value })
  }, HOLD_MS)
}
function holdCancel() {
  holding.value = false
  if (holdTimer) clearTimeout(holdTimer)
  holdTimer = undefined
}
onBeforeUnmount(holdCancel)

/** 開始選目標：一律高亮可攻擊對象，等玩家點擊地圖或目標按鈕才發動攻擊（即使只有一個敵人也不自動出手） */
function aim(p: NonNullable<typeof pending.value>) {
  if (resolvingAttackDice.value) return
  pending.value = p
}

function choose(a: AbilityDef) {
  if (resolvingAttackDice.value) return
  const circle = wantedCircle(a)
  if (abilityNeedsTile(a)) {
    pending.value = { kind: 'ability', ability: a, ...(circle ? { circle } : {}) }
    return
  }
  if (a.target === 'enemy' || a.target === 'ally' || a.target === 'ally_or_downed') aim({ kind: 'ability', ability: a, ...(circle ? { circle } : {}) })
  else send({ type: 'ability', ability: a.id, ...(circle ? { circle } : {}) })
}

function chooseItem(name: string) {
  if (itemNeedsTarget(name)) { aim({ kind: 'item', item: name }); return }
  // 全體範圍與逃脫道具：不用選目標
  const list = itemTargets(combat.value, name)
  const target = list.find((t) => t.id === actor.value?.id) ?? list[0]
  if (target) send({ type: 'item', item: name, target: target.id })
}

const isTarget = (c: Combatant) => targets.value.some((t) => t.id === c.id)

// Esc 取消選目標
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && pending.value) {
    e.preventDefault()
    pending.value = null
  }
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))

// ── 特效播放：紀錄新增的那幾筆依序播，每筆間隔約 0.2 秒；HP 條與紀錄跟著播到哪裡才更新。
// 播放中照樣可以操作（新的紀錄接在後面播）。特效關閉時直接全部顯示。
const played = ref(combat.value.timeline.length)
const firstPlayed = combat.value.timeline.length
const field = ref<HTMLElement | null>(null)
const cards = new Map<string, Element>()
function cardRef(id: string, el: unknown) {
  if (el instanceof Element) cards.set(id, el)
  else cards.delete(id)
}
const hpDelta = computed<Record<string, number>>(() => (combat.value ? unplayedHpDelta(combat.value.timeline.slice(played.value)) : {}))
/** 畫面上的 HP（還沒播到的傷害先不扣；我方隊員保留負血顯示） */
const shownHp = (c: Combatant) => {
  const raw = c.hp + (hpDelta.value[c.id] ?? 0)
  if (c.side === 'party' && (isDying(c) || isDowned(c) || c.hp < 0)) return Math.min(c.maxHp, raw)
  return Math.max(0, Math.min(c.maxHp, raw))
}
/** 畫面上是否處於瀕死狀態（待隊友治療至 1 HP 以上） */
const shownDying = (c: Combatant) => isDying(c) && shownHp(c) <= 0
/** 畫面上倒地了嗎（瀕死不算倒地，仍留在戰場上可被治療或再受擊；致命那一下還沒播到時先不算） */
const shownDown = (c: Combatant) => {
  if (shownDying(c)) return false
  if (c.fled) return true
  if (isDowned(c)) return !(c.hp <= 0 && (hpDelta.value[c.id] ?? 0) > 0 && shownHp(c) > 0)
  return !isActive(c) && !(c.hp <= 0 && (hpDelta.value[c.id] ?? 0) > 0 && shownHp(c) > 0)
}
/** 依尚未播到的時間軸紀錄倒推每位單位此刻應顯示的真實座標（徹底避免借機攻擊前瞬移、或敵人移動演兩遍！） */
const shownPosMap = computed(() => {
  const m = new Map<string, BattlePos>()
  if (!combat.value) return m
  for (const c of combat.value.combatants) {
    if (c.pos) m.set(c.id, c.pos)
  }
  const rest = combat.value.timeline.slice(played.value)
  for (let i = rest.length - 1; i >= 0; i--) {
    const t = rest[i]!
    if (t.moves?.length) {
      for (let j = t.moves.length - 1; j >= 0; j--) {
        const mv = t.moves[j]!
        if (mv.path.length >= 2) m.set(mv.id, mv.path[0]!)
      }
    } else if (t.movePath && t.movePath.length >= 2) {
      m.set(t.actor, t.movePath[0]!)
    }
  }
  return m
})
const shownPos = (c: Combatant): BattlePos | undefined => shownPosMap.value.get(c.id) ?? c.pos
const inFlightEntry = ref<TimelineEntry | null>(null)
const isReplaying = computed(() => !!combat.value && (resolvingAttackDice.value || !!inFlightEntry.value || played.value < combat.value.timeline.length || !!diceCue.value))
const playingActorId = computed<string | null>(() => {
  if (!combat.value || !isReplaying.value) return null
  if (diceCue.value && pendingDice) {
    const e = pendingDice.entry
    return e.action === '借機攻擊' && e.target ? e.target : e.actor
  }
  const idx = Math.min(played.value, combat.value.timeline.length - 1)
  const e = inFlightEntry.value ?? combat.value.timeline[idx]
  if (!e) return null
  return e.action === '借機攻擊' && e.target ? e.target : e.actor
})

// ---- 回合提示（新回合、敵方行動、輪到我方）：排隊播，一條播完再播下一條，不疊在一起 ----
const settings = useSettings()
const achievements = useAchievements()
const cueQueue: [string, BannerKind][] = []
let cueTimer: ReturnType<typeof setTimeout> | null = null
function cue(text: string, kind: BannerKind) {
  if (!settings.turnBanner || combat.value.status !== 'ongoing') return
  if (cueQueue.at(-1)?.[0] === text) return
  cueQueue.push([text, kind])
  if (!cueTimer) nextCue()
}
function nextCue() {
  cueTimer = null
  const c = cueQueue.shift()
  if (!c) return
  if (combat.value.status === 'ongoing') banner(c[0], c[1])
  cueTimer = setTimeout(nextCue, 750)
}
const sideOf = (id: string) => combat.value.combatants.find((c) => c.id === id)?.side
/** 畫面上播到第幾回合、上一個行動者站在哪一邊；從上次輪到我方之後，有沒有換回合或敵人行動過 */
let shownRound = combat.value.timeline.at(-1)?.round ?? combat.value.round
let lastSide: 'party' | 'enemy' | undefined
let othersActed = false
function roundCue(round: number | undefined) {
  if (!round || round <= shownRound) return
  shownRound = round
  cue(`第 ${round} 回合`, 'turn')
  othersActed = true
}
function turnCues(t: TimelineEntry) {
  roundCue(t.round)
  const side = sideOf(t.actor)
  if (side === 'enemy' && lastSide !== 'enemy') cue('敵方行動', 'foe')
  if (side === 'enemy') othersActed = true
  if (side) lastSide = side
}
/** 時間軸播完、輪到我方能操作的人：換過回合或敵人動過才提示 */
function yourTurnCue() {
  // 新回合由我方先動時，這一回合還沒有時間軸：照戰鬥目前的回合數
  roundCue(combat.value.round)
  const a = actor.value
  if (!othersActed || combat.value.status !== 'ongoing' || !a || a.side !== 'party' || a.ally) return
  othersActed = false
  lastSide = 'party'
  const pc = game.state?.party.find((m) => m.isPlayer)?.id
  cue(a.id === pc ? '輪到你了' : `輪到${a.name}`, 'ally')
}

const gridRef = ref<InstanceType<typeof CombatGrid> | null>(null)
const diceCue = ref<DiceRollCue | null>(null)
const SPEED_KEY = 'elondia.combatSpeed'
const DICE_ANIM_KEY = 'elondia.combatDiceAnim'
const combatSpeed = ref<1 | 2>(readCombatSpeed())
const diceAnimOn = ref<boolean>(readDiceAnim())
function readCombatSpeed(): 1 | 2 {
  try {
    return localStorage.getItem(SPEED_KEY) === '2' ? 2 : 1
  } catch {
    return 1
  }
}
function readDiceAnim(): boolean {
  try {
    return localStorage.getItem(DICE_ANIM_KEY) !== '0'
  } catch {
    return true
  }
}
function setCombatSpeed(s: 1 | 2) {
  combatSpeed.value = s
  try {
    localStorage.setItem(SPEED_KEY, String(s))
  } catch {
    // 瀏覽器不給存就只在這次生效
  }
}
function toggleDiceAnim() {
  diceAnimOn.value = !diceAnimOn.value
  try {
    localStorage.setItem(DICE_ANIM_KEY, diceAnimOn.value ? '1' : '0')
  } catch {
    // 瀏覽器不給存就只在這次生效
  }
  if (!diceAnimOn.value) {
    if (stagedHitResolve) {
      const r = stagedHitResolve
      stagedHitResolve = null
      stagedHitDiceId = null
      diceCue.value = null
      r()
    }
    tabletopProjection?.value?.cancelAttackDice?.()
    cancelFlatAttackDice()
    if (pendingDice) onDiceDone(pendingDice.id)
  }
}
let diceSeq = 1
let pendingDice: { id: number; entry: TimelineEntry } | null = null
let pendingDiceTimer: ReturnType<typeof setTimeout> | null = null
let lastDiceActionKey = ''
let timer: ReturnType<typeof setTimeout> | null = null

function clearPendingDiceTimer() {
  if (pendingDiceTimer) {
    clearTimeout(pendingDiceTimer)
    pendingDiceTimer = null
  }
}

function finishEntry(t: TimelineEntry) {
  inFlightEntry.value = t
  played.value++
  try {
    gridRef.value?.playEntryFx(t)
  } catch (err) {
    console.warn('[CombatView] playEntryFx failed; continuing timeline playback:', err)
  }
  try {
    play(t)
  } catch (err) {
    console.warn('[CombatView] combat entry FX failed; continuing timeline playback:', err)
  }
  const backlog = combat.value.timeline.length - played.value
  timer = setTimeout(step, entryPlaybackMs(t, combatSpeed.value, backlog))
}

function onDiceDone(id: number) {
  if (stagedHitDiceId !== null && stagedHitDiceId === id) {
    const r = stagedHitResolve
    stagedHitDiceId = null
    stagedHitResolve = null
    diceCue.value = null
    r?.()
    return
  }
  if (!pendingDice || pendingDice.id !== id) return
  clearPendingDiceTimer()
  const entry = pendingDice.entry
  pendingDice = null
  diceCue.value = null
  finishEntry(entry)
}

function skipReplayToResult() {
  if (timer) { clearTimeout(timer); timer = null }
  clearPendingDiceTimer()
  if (stagedHitResolve) {
    const r = stagedHitResolve
    stagedHitResolve = null
    stagedHitDiceId = null
    r()
  }
  tabletopProjection?.value?.cancelAttackDice?.()
  resolvingAttackDice.value = false
  pendingDice = null
  diceCue.value = null
  inFlightEntry.value = null
  played.value = combat.value.timeline.length
  drained()
}

function step() {
  timer = null
  inFlightEntry.value = null
  if (pendingDice || resolvingAttackDice.value || !combat.value) return
  const list = combat.value.timeline
  if (played.value >= list.length) {
    played.value = list.length
    lastDiceActionKey = ''
    drained()
    return
  }
  if (!fxOn()) {
    played.value = list.length
    pendingDice = null
    diceCue.value = null
    drained()
    return
  }
  const t = list[played.value]!
  turnCues(t)

  // 有 20 面骰檢定時：先播 D20 投擲動畫展示本次真實骰面，定格後再發動衝撞與技能特效（友方傷害檢定絕不跳過！）
  const actionKey = `${t.round ?? 0}:${t.actor}:${t.action}`
  const backlog = list.length - played.value
  const isFriendlyRoll = !!t.friendlyFire
  const skipRepeatAoeDice = !isFriendlyRoll && backlog > 2 && actionKey === lastDiceActionKey && !!t.roll?.save
  const skipPreplayedHit = preplayedHitSeqs.delete(t.seq)
  if (diceAnimOn.value && t.roll?.natural !== undefined && !skipRepeatAoeDice && !skipPreplayedHit) {
    lastDiceActionKey = actionKey
    const id = diceSeq++
    pendingDice = { id, entry: t }
    clearPendingDiceTimer()
    pendingDiceTimer = setTimeout(() => {
      if (pendingDice?.id === id) onDiceDone(id)
    }, 5500)
    const actorUnit = combat.value.combatants.find((c) => c.id === t.actor)
    const dcName = t.roll.dc_name ?? (t.roll.save ? '豁免 DC' : '迴避')
    const evadeNatural = !t.roll.save && dcName === '迴避'
      ? (t.roll.dc_natural ?? (t.roll.dc_parts?.[0]?.label.startsWith('迴避骰') ? t.roll.dc_parts[0].value : undefined))
      : undefined
    const evadeStunned = !t.roll.save && dcName === '迴避' && t.roll.dc === 0 && evadeNatural === undefined
    diceCue.value = {
      id,
      actorName: names.value[t.actor] ?? t.actor,
      actorSide: actorUnit?.side ?? 'party',
      actionName: t.action,
      natural: t.roll.natural,
      total: t.roll.value ?? t.roll.natural,
      dc: t.roll.dc,
      dcName,
      ...(evadeNatural !== undefined ? { evadeNatural } : {}),
      ...(evadeStunned ? { evadeStunned: true } : {}),
      result: t.result,
      save: t.roll.save,
      friendlyFire: isFriendlyRoll,
      targetName: t.target ? (names.value[t.target] ?? t.target) : undefined,
    }
    return
  }

  finishEntry(t)
}
function pump() {
  if (combat.value && !timer && !pendingDice && !resolvingAttackDice.value) step()
}

function play(t: TimelineEntry) {
  const enemyIds = new Set(foes.value.map((c) => c.id))
  const cues = cuesFor(t)
  for (const cue of cues) {
    switch (cue.kind) {
      case 'damage': {
        const el = cards.get(cue.target)
        const txt = t.friendlyFire && cue.amount > 0 ? `友方傷害 -${cue.amount}` : (cue.amount > 0 ? `-${cue.amount}` : '0')
        floatText(el, txt, { color: t.friendlyFire ? '#ff9c42' : (cue.amount > 0 ? cue.color : MISS_COLOR), big: cue.crit || !!t.friendlyFire })
        if (cue.amount > 0) shake(el, cue.crit || t.friendlyFire ? 2 : 1)
        flash(el, t.friendlyFire ? '#ff6a2b' : (cue.area || cue.color !== PHYSICAL_COLOR ? cue.color : '#ff5a4a'), cue.crit || !!t.friendlyFire)
        break
      }
      case 'lust':
        lustHit(cards.get(cue.target), cue.amount)
        break
      case 'climax':
        climaxBreath(cards.get(cue.target), cue.name)
        break
      case 'heal': {
        const el = cards.get(cue.target)
        floatText(el, `+${cue.amount}`, { color: HEAL_COLOR })
        flash(el, HEAL_COLOR)
        break
      }
      case 'crit':
        floatText(cards.get(cue.target), '幸運一擊！', { color: CRIT_COLOR, top: true })
        screenShake(field.value, 1.5)
        break
      case 'miss':
        floatText(cards.get(cue.target), cue.text, { color: MISS_COLOR, slide: true })
        break
      case 'fumble': {
        const el = cards.get(cue.actor)
        floatText(el, '大失敗', { color: '#c97a6e', slide: true })
        shake(el)
        break
      }
      case 'status': {
        const el = cards.get(cue.target)
        const color = cue.buff ? BUFF_COLOR : DEBUFF_COLOR
        floatText(el, cue.name, { color, top: true })
        flash(el, color)
        break
      }
      case 'down':
        // 敵人碎成像素；我方卡片的褪色下沉由 CSS 處理
        if (cue.enemy || enemyIds.has(cue.target)) {
          const el = cards.get(cue.target)
          setTimeout(() => shatter(el), 180)
        }
        break
    }
  }
}

/** 全部播完：戰鬥結束時出勝利或戰敗的橫幅 */
let ended = combat.value.status !== 'ongoing'
function drained() {
  yourTurnCue()
  if (ended || combat.value.status === 'ongoing') return
  ended = true
  if (combat.value.status === 'victory') banner('勝利', 'victory')
  else if (combat.value.status === 'defeat') banner('戰敗', 'defeat')
}

watch(() => combat.value, (next) => {
  if (timer) { clearTimeout(timer); timer = null }
  clearPendingDiceTimer()
  if (stagedHitResolve) {
    const r = stagedHitResolve
    stagedHitResolve = null
    stagedHitDiceId = null
    r()
  }
  tabletopProjection?.value?.cancelAttackDice?.()
  preplayedHitSeqs.clear()
  inFlightEntry.value = null
  pendingDice = null
  diceCue.value = null
  if (!next) return
  played.value = next.timeline.length
  ended = next.status !== 'ongoing'
})
watch(() => combat.value?.timeline.length ?? 0, (n) => {
  if (n < played.value) played.value = n
  pump()
})
watch(() => combat.value?.status, () => pump())
onMounted(() => {
  // 剛開戰（不是讀檔回來）：開場橫幅；有以 BOSS 出場或層主時改紅色並震一下
  if (combat.value.timeline.every((t) => t.staminaLog || t.joinAlly) && combat.value.status === 'ongoing') {
    const boss = foes.value.some((c) => c.headliner || c.boss)
    // 踩到地圖上的格子觸發：腳下那格閃紅、畫面紅一下；BOSS 格的地圖邊框轉紅
    if (combat.value.cell) {
      screenFlash('#c8483a')
      const here = document.querySelector('.map .cell.here')
      flash(here, '#ff3a2a', true)
      if (boss) flash(document.querySelector('.map'), '#ff3a2a', true)
    }
    banner(boss ? '強敵' : '遭遇', boss ? 'boss' : 'encounter')
    if (boss) screenShake(field.value, 1.2)
    // 開場橫幅播完之前不出回合提示
    cueTimer = setTimeout(nextCue, boss ? 1300 : 900)
  }
})
onBeforeUnmount(() => {
  if (timer) clearTimeout(timer)
  clearPendingDiceTimer()
  if (cueTimer) clearTimeout(cueTimer)
  if (stagedHitResolve) {
    const r = stagedHitResolve
    stagedHitResolve = null
    stagedHitDiceId = null
    r()
  }
  tabletopProjection?.value?.cancelAttackDice?.()
})

/** 瀕死、倒地、撤離、已逃走 */
function downText(c: Combatant): string {
  if (c.fled) return c.side === 'enemy' ? '已逃走' : '撤離'
  if (shownDying(c)) return '瀕死'
  return shownDown(c) ? (c.side === 'party' ? '倒地' : '倒下') : ''
}

const pct = (v: number, max: number) => `${max > 0 ? Math.max(0, Math.min(100, (v / max) * 100)) : 0}%`

/** 戰鬥紀錄依回合分組 */
const rounds = computed(() => {
  const out: {
    round: number
    lines: (ReturnType<typeof describeCombatLine> & {
      live: boolean
      friendlyFire: boolean
      friendlyHit: boolean
      flank?: 'side' | 'back'
      joinAlly: boolean
      staminaLog: boolean
    })[]
    key: number
  }[] = []
  combat.value.timeline.slice(0, played.value).forEach((t, i) => {
    const r = t.round ?? 0
    let g = out.at(-1)
    if (!g || g.round !== r) out.push((g = { round: r, lines: [], key: t.seq }))
    const friendlyFire = !!t.friendlyFire
    const friendlyHit = friendlyFire && (t.effects ?? []).some((e) => e.type === 'damage' && (e.amount ?? 0) > 0)
    // 這次打開畫面之後才播到、有擲骰的那一行：前面的 d20 先翻滾一下
    const described = describeCombatLine(t, names.value)
    g.lines.push({
      ...described,
      live: i >= firstPlayed && t.roll?.value !== undefined,
      friendlyFire,
      friendlyHit,
      flank: t.flank,
      joinAlly: !!t.joinAlly,
      staminaLog: !!t.staminaLog,
    })
  })
  return out
})

function chooseTarget(id: string) {
  const p = pending.value
  if (!p) return
  if (p.kind === 'item') send({ type: 'item', item: p.item, target: id })
  else if (p.kind === 'struggle') send({ type: 'struggle', target: id })
  else if (p.kind === 'shove') send({ type: 'shove', target: id })
  else send(p.kind === 'attack' ? { type: 'attack', target: id } : { type: 'ability', ability: p.ability.id, target: id, ...(p.circle ? { circle: p.circle } : {}) })
}

function chooseTile(tile: BattlePos) {
  const p = pending.value
  if (!p || p.kind !== 'ability') return
  send({ type: 'ability', ability: p.ability.id, tile, ...(p.circle ? { circle: p.circle } : {}) })
}

function finish() {
  if (game.finishCombat()) emit('finished')
}

/** 敵人的屬性抗性與弱點，讓玩家能針對弱點選擇攻擊 */
function affinityTags(c: Combatant): { text: string; kind: 'weak' | 'resist' | 'immune' }[] {
  const tags: { text: string; kind: 'weak' | 'resist' | 'immune' }[] = []
  for (const [key, delta] of Object.entries(c.resist)) {
    if (!delta) continue
    const m = Math.max(0, 1 + delta)
    const label = multLabel(m)
    tags.push({
      text: `${damageTypeName(key)} ${label} ×${m}`,
      kind: m === 0 ? 'immune' : m < 1 ? 'resist' : 'weak',
    })
  }
  return tags
}

function slotsText(c: Combatant): string {
  if (!c.slotMax.length) return ''
  return c.slotMax.map((max, i) => `${i + 1}環 ${c.slots[i] ?? 0}/${max}`).join('　')
}
/** 精簡版：「環 2/2・1/1」 */
function slotsShort(c: Combatant): string {
  return c.slotMax.map((max, i) => `${c.slots[i] ?? 0}/${max}`).join('・')
}

function statusTitle(id: string): string {
  const def = statusDef(id)
  return `${def.kind === 'buff' ? '增益' : '減益'}：${def.name}（${describeStatus(def)}）`
}

watch(
  played,
  async () => {
    await nextTick()
    log.value?.scrollTo({ top: log.value.scrollHeight })
  },
)

const resultText = { victory: '勝利！', defeat: '戰敗……', fled: '成功撤退', ongoing: '' }

// ── 手機版（docs/MOBILE_UI.md 第 4 節）：我方在上、敵人在下，兩欄小卡；紀錄只露最新兩行；
// 技能依類型分頁；長按卡片或技能看說明（電腦版的滑鼠提示）。
function tabAbilities(id: string): AbilityDef[] {
  const list = actorAbilities.value.filter(inCat)
  if (id === 'skill') return list.filter((x) => x.type === 'skill')
  if (id === 'spell') return list.filter((x) => x.type === 'spell').sort((x, y) => (x.circle ?? 0) - (y.circle ?? 0))
  if (id === 'cantrip') return list.filter((x) => x.type === 'cantrip')
  return []
}
interface AbilityTab { id: string; label: string; count: number }
const abilityTabs = computed<AbilityTab[]>(() => [
  ...([['skill', '技能'], ['spell', '法術'], ['cantrip', '戲法']] as const).map(([id, label]) => ({ id, label, count: tabAbilities(id).length })),
  { id: 'item', label: '道具', count: items.value.length },
].filter((t) => t.count > 0))
const abilityTab = ref('skill')
// 手機：選目標時把能選的卡片捲進畫面。技能與目標現在共用同一個槽位（見 .m-drawer），
// 這裡只在卡片真的被裁掉時做最小幅度的貼邊捲動，避免整個面板跳上跳下。
watch(pending, (p) => {
  if (!p || !isMobile.value || mobile3dActive.value) return
  void nextTick(() => {
    const cards = field.value?.querySelectorAll<HTMLElement>('.targetable')
    cards?.[0]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  })
})
watch(abilityTabs, (tabs) => { if (!tabs.some((t) => t.id === abilityTab.value)) abilityTab.value = tabs[0]?.id ?? 'skill' }, { immediate: true })

/** 卡片上最多兩個狀態，其餘「+N」（長按看全部） */
const MAX_TAGS = 2
const shownStatuses = (c: Combatant) => (isMobile.value ? c.statuses.slice(0, MAX_TAGS) : c.statuses)
const moreStatuses = (c: Combatant) => (isMobile.value ? Math.max(0, c.statuses.length - MAX_TAGS) : 0)

/** 夾在敵我之間的紀錄：最新兩行 */
const tickerLines = computed(() => rounds.value.flatMap((g) => g.lines).slice(-2).map((l) => l.text))
const logOpen = ref(false)
// 手機版的戰鬥紀錄：點一行展開拆解（傷害行優先展開傷害構成，無傷害行展開擲骰拆解）
const mobileRolls = ref<Set<string>>(new Set())
function toggleMobileRoll(key: string) {
  const next = new Set(mobileRolls.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  mobileRolls.value = next
}

// 桌面與手機共用：展開／懸停查看「單筆傷害構成拆解」（純聚焦傷害怎麼打出來，不塞命中檢定）
const expandedDamageLogs = ref<Set<string>>(new Set())
function toggleDamageLog(key: string) {
  const next = new Set(expandedDamageLogs.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  expandedDamageLogs.value = next
}
const hoverDamageCard = ref<{
  groups: CombatLogDamageGroup[]
  total: number
  /** 這次攻擊的命中骰拆解（擲骰 + 熟練 + 靈巧 … 對迴避），跟傷害一起放在同一張浮卡裡 */
  roll: string
  rightPx: number
  topPx: number
} | null>(null)
function showDamageHover(ev: MouseEvent, groups: CombatLogDamageGroup[], total: number, roll = '') {
  if (!groups.length || isMobile.value) return
  const el = ev.currentTarget as HTMLElement | null
  const rect = el?.getBoundingClientRect()
  const vw = window.innerWidth || 1280
  const vh = window.innerHeight || 800
  const rightPx = rect ? Math.max(20, vw - rect.left + 12) : 340
  const estHeight = Math.min(520, 92 + (roll ? 58 : 0) + groups.reduce((n, g) => n + g.items.length * 82 + 24, 0))
  const topPx = rect ? Math.max(64, Math.min(vh - estHeight - 20, rect.top - 12)) : 180
  hoverDamageCard.value = { groups, total, roll, rightPx, topPx }
}
function hideDamageHover() {
  hoverDamageCard.value = null
}
function formatDamageDice(bd: DamageBreakdown): string {
  if (!bd.diceFormula) return String(bd.diceTotal)
  if (!bd.diceRolls?.length) return `${bd.diceFormula}（${bd.diceTotal}）`
  const inner = bd.diceRolls.length === 1
    ? `${bd.diceRolls[0]}${bd.diceFlat ? (bd.diceFlat > 0 ? `+${bd.diceFlat}` : `${bd.diceFlat}`) : ''}`
    : `${bd.diceRolls.join('+')}${bd.diceFlat ? (bd.diceFlat > 0 ? `+${bd.diceFlat}` : `${bd.diceFlat}`) : ''} = ${bd.diceTotal}`
  return `${bd.diceFormula} [${inner}]`
}
function damageCategoryLabel(cat?: DamageBreakdown['category']): string {
  if (cat === 'weapon') return '武器'
  if (cat === 'ability') return '技能'
  if (cat === 'bonus') return '附傷'
  return ''
}
const menuOpen = ref(false)

// 長按（約 0.45 秒）看說明；手指移動就取消（讓捲動與左右滑照常）。長按後放開的那一下不算點擊
type Info = { kind: 'fighter'; id: string } | { kind: 'ability'; id: string } | { kind: 'item'; name: string }
const info = ref<Info | null>(null)
let longPressed = false
function press(e: PointerEvent, what: Info) {
  if (!isMobile.value || !e.isPrimary) return
  longPressed = false
  const x0 = e.clientX, y0 = e.clientY
  const stop = () => {
    clearTimeout(hold)
    window.removeEventListener('pointerup', stop)
    window.removeEventListener('pointercancel', stop)
    window.removeEventListener('pointermove', move)
  }
  const move = (m: PointerEvent) => { if (Math.hypot(m.clientX - x0, m.clientY - y0) > 10) stop() }
  const hold = setTimeout(() => {
    longPressed = true
    info.value = what
    stop()
    try { navigator.vibrate?.(10) } catch { /* 不能震動就算了 */ }
  }, 450)
  window.addEventListener('pointerup', stop)
  window.addEventListener('pointercancel', stop)
  window.addEventListener('pointermove', move)
}
function consumeLong(): boolean {
  if (!longPressed) return false
  longPressed = false
  return true
}
/** 點卡片：選目標時出手；手機上平常點一下看詳情 */
function onCard(c: Combatant) {
  if (consumeLong()) return
  if (pending.value) {
    if (isTarget(c)) chooseTarget(c.id)
    return
  }
  if (isMobile.value) info.value = { kind: 'fighter', id: c.id }
}
/** 手機上不能用的技能照樣可以點：說出原因（手機沒有滑鼠提示） */
function tapAbility(a: AbilityDef) {
  if (consumeLong()) return
  const r = reason(a)
  if (r) return game.flash(`${a.name}：${r}`)
  choose(a)
}
function tapItem(name: string) {
  if (consumeLong()) return
  if (actor.value && actor.value.ap < costs.item) return game.flash(`${name}：行動點不足`)
  chooseItem(name)
}
const infoFighter = computed(() => {
  const i = info.value
  return i?.kind === 'fighter' ? combat.value?.combatants.find((c) => c.id === i.id) ?? null : null
})
function combatantClassId(c: Combatant): string {
  return c.classId ?? game.state?.party.find((m) => m.id === c.id)?.class ?? ''
}
function combatantSubclassId(c: Combatant): string | undefined {
  const fromFighter = (c as Combatant & { subclass?: string }).subclass
  return fromFighter || game.state?.party.find((m) => m.id === c.id)?.subclass
}
function combatantClassTitle(c: Combatant): string {
  const cid = combatantClassId(c)
  return cid ? formatClassWithSubclass({ class: cid, subclass: combatantSubclassId(c) }) : ''
}
function combatantSubclassMilestones(c: Combatant) {
  const cid = combatantClassId(c)
  const sid = combatantSubclassId(c)
  if (!cid || !sid) return []
  return unlockedSubclassMilestones({ class: cid, level: c.level, subclass: sid })
}
const infoAbility = computed(() => (info.value?.kind === 'ability' ? combatAbilityDef(actor.value, info.value.id) : null))
const infoItem = computed(() => {
  const i = info.value
  return i?.kind === 'item' ? items.value.find((x) => x.name === i.name) ?? null : null
})
const infoTitle = computed(() => infoFighter.value?.name ?? infoAbility.value?.name ?? infoItem.value?.name ?? '')
function pickMenu(what: 'log' | 'party' | 'settings') {
  menuOpen.value = false
  if (what === 'log') logOpen.value = true
  else emit('open', what)
}
/** 結束時的結果與按鈕：特效播完才出現 */
const showResult = computed(() => !!combat.value && combat.value.status !== 'ongoing' && !isReplaying.value)

// ── 自動戰鬥開關（支援「全隊自動」與「僅隊友自動」兩種模式；隨時點擊關閉即可無縫收回手操） ──
const AUTO_BATTLE_KEY = 'elondia.autoBattle'
const AUTO_COMPANIONS_KEY = 'elondia.autoCompanions'
function readAutoBattle(): boolean {
  try {
    return localStorage.getItem(AUTO_BATTLE_KEY) === '1'
  } catch {
    return false
  }
}
function readAutoCompanions(): boolean {
  try {
    return localStorage.getItem(AUTO_COMPANIONS_KEY) === '1'
  } catch {
    return false
  }
}
const autoBattle = ref(readAutoBattle())
const autoCompanions = ref(readAutoCompanions())
let autoTurnTimer: ReturnType<typeof setTimeout> | null = null
function clearAutoTurnTimer() {
  if (autoTurnTimer) {
    clearTimeout(autoTurnTimer)
    autoTurnTimer = null
  }
}
function toggleAutoBattle() {
  autoBattle.value = !autoBattle.value
  try {
    localStorage.setItem(AUTO_BATTLE_KEY, autoBattle.value ? '1' : '0')
  } catch {
    // 忽略儲存受限環境
  }
  if (!autoBattle.value && !autoCompanions.value) clearAutoTurnTimer()
  if (autoBattle.value) pending.value = null
}
function toggleAutoCompanions() {
  autoCompanions.value = !autoCompanions.value
  try {
    localStorage.setItem(AUTO_COMPANIONS_KEY, autoCompanions.value ? '1' : '0')
  } catch {
    // 忽略儲存受限環境
  }
  if (!autoBattle.value && !autoCompanions.value) clearAutoTurnTimer()
  if (autoCompanions.value && actor.value && actor.value.id !== 'pc') pending.value = null
}
function shouldAutoActNow(): boolean {
  if (!combat.value || combat.value.status !== 'ongoing') return false
  if (isDeploy.value) return autoBattle.value
  if (!actorCanAct.value || !actor.value) return false
  if (autoBattle.value) return true
  return autoCompanions.value && actor.value.side === 'party' && actor.value.id !== 'pc' && !actor.value.autoAlly
}

watch(
  [
    autoBattle,
    autoCompanions,
    () => combat.value?.status,
    () => combat.value?.round,
    () => combat.value?.turn,
    () => actor.value?.id,
    isDeploy,
    actorCanAct,
    isReplaying,
    diceCue,
    resolvingAttackDice,
    combatSpeed,
  ],
  ([_allOn, _allyOn, status, _round, _turn, _actorId, _deploy, _canAct, replaying, cue, resolving]) => {
    clearAutoTurnTimer()
    if (status !== 'ongoing' || replaying || cue || resolving) return
    if (!shouldAutoActNow()) return
    const delayMs = combatSpeed.value >= 2 ? 150 : 280
    autoTurnTimer = setTimeout(() => {
      autoTurnTimer = null
      if (!combat.value || combat.value.status !== 'ongoing' || isReplaying.value || diceCue.value || resolvingAttackDice.value) return
      if (!shouldAutoActNow()) return
      send({ type: 'auto_turn' })
    }, delayMs)
  },
  { immediate: true },
)
onBeforeUnmount(() => clearAutoTurnTimer())
</script>

<template>
  <!-- 桌面版：一屏全覽零捲動戰棋佈局（左：完整 7×12 戰場 + 緊湊行動欄；右：隊伍敵人狀態 + 戰鬥紀錄，取代世界小地圖） -->
  <div v-if="combat && !isMobile" class="combat-desk" :class="{ 'tabletop-hud': tabletopSurface }">
    <div class="desk-main">
      <section ref="field" class="panel field desk-field" :class="{ picking: !!pending, lost: showResult && combat.status === 'defeat' }">
        <div class="row field-head">
          <h2 class="title"><GameIcon name="sword" :size="18" />戰鬥・{{ combat.scene ?? '' }}</h2>
          <span v-if="isDeploy" class="pick-hint">戰前部署：直接拖動隊員調整站位（拖到隊友上直接互換）</span>
          <span v-else-if="pending" class="pick-hint">請在地圖或右側卡片點選目標（滑鼠移上可看預判，Esc 取消）</span>
          <div class="row" style="gap: 6px; align-items: center;">
            <button
              type="button"
              class="small auto-battle-btn"
              :class="{ on: autoBattle }"
              :aria-pressed="autoBattle"
              :title="autoBattle ? '全隊自動戰鬥進行中：點擊立刻切回手動操作' : '開啟全隊自動戰鬥：由戰術 AI 接管主角與所有隊友的走位、繞後、位移、施法與治療'"
              @click="toggleAutoBattle"
            >{{ autoBattle ? '🤖 自動中' : '🤖 自動戰鬥' }}</button>
            <button
              type="button"
              class="small auto-battle-btn"
              :class="{ on: autoCompanions || autoBattle }"
              :aria-pressed="autoCompanions || autoBattle"
              :title="autoCompanions ? '隊友自動作戰開啟中：主角由你手操，隊友將自動繞後、施法、位移與支援治療' : '開啟隊友自動作戰：主角手動操控，隊友改由戰術 AI 自動協同戰鬥'"
              @click="toggleAutoCompanions"
            >{{ autoCompanions ? '🤝 隊友自動中' : '🤝 隊友自動' }}</button>
            <span class="speed-toggle" role="group" aria-label="戰鬥動畫倍速" title="調整 20 面骰與攻擊演出的播放倍速">
              <button type="button" class="small" :class="{ on: combatSpeed === 1 }" :aria-pressed="combatSpeed === 1" @click="setCombatSpeed(1)">🎲 1×</button>
              <button type="button" class="small" :class="{ on: combatSpeed === 2 }" :aria-pressed="combatSpeed === 2" @click="setCombatSpeed(2)">⚡ 2×</button>
            </span>
            <button
              type="button"
              class="small dice-anim-btn"
              :class="{ off: !diceAnimOn }"
              :aria-pressed="!diceAnimOn"
              :title="diceAnimOn ? '點擊關閉投骰子動畫（檢定紀錄照常顯示，略過 20 面骰彈窗）' : '已關閉投骰子動畫，點擊重新開啟'"
              @click="toggleDiceAnim"
            >{{ diceAnimOn ? '🎲 骰子開' : '🚫 關骰子' }}</button>
            <button
              type="button"
              class="small dice-skin-btn"
              title="打開骰子工坊與成就殿堂：自由更換武器／技能／附傷 3D 骰子外觀"
              @click="achievements.openDialog('dice')"
            >✨ 換骰子<span v-if="achievements.unreadCount > 0" class="dice-new-dot" /></button>
            <span class="tag round">{{ isDeploy ? '戰前部署' : `第 ${combat.round} 回合` }}</span>
          </div>
        </div>

        <CombatGrid
          ref="gridRef"
          :combat="combat"
          :pending="pending"
          :targets="targets"
          :shown-hp="shownHp"
          :shown-down="shownDown"
          :shown-pos="shownPos"
          :replaying="isReplaying"
          :playing-actor-id="playingActorId"
          :dice-cue="diceCue"
          :speed="combatSpeed"
          :fit="true"
          :tabletop-surface="tabletopSurface"
          @act="send"
          @choose-target="chooseTarget"
          @choose-tile="chooseTile"
          @cancel="pending = null"
          @dice-done="onDiceDone"
        />
      </section>

      <section class="panel actions desk-actions">
        <template v-if="combat.status === 'ongoing' && isDeploy">
          <div class="row" style="justify-content: space-between; align-items: center;">
            <div>
              <h3 class="title"><GameIcon name="shield" :size="16" />戰前部署</h3>
              <p class="small muted" style="margin: 2px 0 0;">按住拖動左側前三列的隊員擺好陣型（拖到隊友上直接互換），準備好就開戰。</p>
            </div>
            <div class="row" style="gap: 8px; flex-wrap: wrap;">
              <button type="button" class="small" title="在開戰前享用背包裡的料理，獲得持續至下次長休前的臨時生命與加成" @click="game.openLifeSkillsDialog('cooking')">🍱 戰前享菜</button>
              <button class="primary" @click="send({ type: 'deploy_confirm' })"><GameIcon name="sword" :size="15" /> 開始戰鬥</button>
            </div>
          </div>
        </template>
        <template v-else-if="combat.status === 'ongoing' && actor && !actorCanAct && isDying(actor)">
          <div class="row" style="justify-content: space-between; align-items: center;">
            <div>
              <h3 class="title"><GameIcon name="shield" :size="16" />{{ actor.name }} 處於瀕死狀態</h3>
              <p class="small muted" style="margin: 2px 0 0;">瀕死狀態下無法進行任何行動，需由隊友治療至 1 HP 以上才可恢復作戰。</p>
            </div>
            <button class="small" @click="send({ type: 'end_turn' })">跳過此回合</button>
          </div>
        </template>
        <template v-else-if="combat.status === 'ongoing' && actor && actorCanAct">
          <div class="row act-top">
            <h3 class="title"><GameIcon name="d20" :size="15" />{{ actor.name }} 的行動</h3>
            <div class="row" style="gap: 6px;">
              <span class="tag" title="移動力由靈巧決定（每回合刷新），直接點上方地圖青藍格移動">
                移動 <strong>{{ actor.moveLeft ?? 0 }}</strong>/{{ actor.moveMax ?? moveRangeFor(actor.attrs.dex) }} 格
              </span>
              <span class="tag ap-left">剩餘 <strong>{{ actor.ap }}</strong> AP</span>
            </div>
          </div>
          <template v-if="pending">
            <template v-if="pending.kind === 'ability' && abilityNeedsTile(pending.ability)">
              <div class="row targets" style="align-items: center;">
                <span class="small muted">請在上方 7×12 戰場地圖中點選發亮格施放「{{ pending.ability.name }}」（懸停看範圍，Esc 取消）</span>
                <button class="small" @click="pending = null">取消</button>
              </div>
            </template>
            <template v-else>
              <div class="row targets" style="align-items: center;">
                <span class="small muted">選擇目標（點地圖、右側卡片或按鈕，Esc 取消）：</span>
                <button v-for="t in targets" :key="t.id" class="small" @click="chooseTarget(t.id)">{{ t.name }}（{{ isDying(t) ? '瀕死 ' : '' }}{{ t.hp }}/{{ t.maxHp }}）</button>
                <button class="small" @click="pending = null">取消</button>
              </div>
            </template>
          </template>
          <template v-else>
            <div class="row basics">
              <button
                class="primary"
                :disabled="actor.ap < costs.weapon_attack || weaponTargets.length === 0"
                :title="weaponTargets.length === 0 ? `射程 ${weaponRangeOf(actor)} 格內沒有敵人（或視線被擋），先點擊地圖青藍格走近` : `${actor.weapon.name}（射程 ${weaponRangeOf(actor)} 格）`"
                @click="aim({ kind: 'attack' })"
              >
                {{ actor.weapon.name }}攻擊 <span class="small">{{ costs.weapon_attack }} AP・射程 {{ weaponRangeOf(actor) }}・{{ damageTypeName(actor.weapon.type) }}</span>
              </button>
              <button
                :disabled="actor.ap < 1 || !!actor.dashed || isRooted(actor)"
                :title="`花費 1 AP，本回合額外增加 ${actor.moveMax ?? moveRangeFor(actor.attrs.dex)} 格移動力（每回合限一次）`"
                @click="send({ type: 'dash' })"
              >疾跑 <span class="small muted">1 AP</span></button>
              <button
                :disabled="actor.ap < 1 || !!actor.disengaged"
                title="花費 1 AP，本回合離開敵人相鄰格時不會觸發借機攻擊"
                @click="send({ type: 'disengage' })"
              >脫離 <span class="small muted">1 AP</span></button>
              <button
                :disabled="actor.ap < 1 || shovable.length === 0"
                :title="shovable.length === 0 ? '相鄰 1 格內沒有敵人可推擠' : '花費 1 AP，將相鄰 1 格的敵人推退 1 格；撞上障礙物造成 1d4 撞擊傷害'"
                @click="aim({ kind: 'shove' })"
              >推擠 <span class="small muted">1 AP</span></button>
              <button :disabled="actor.ap < costs.defend" @click="send({ type: 'defend' })">防禦 <span class="small muted">{{ costs.defend }} AP</span></button>
              <button v-if="bound.length" :disabled="actor.ap < struggleAp" :title="`力量或靈巧（較高的）+ 熟練檢定\n${struggleTitle}`" @click="struggle">
                {{ bound.some((t) => t.id === actor!.id) ? '掙脫' : '撕開' }} <span class="small muted">{{ struggleAp }} AP</span>
              </button>
              <button class="danger" :disabled="actor.ap < costs.flee" @click="send({ type: 'flee' })">撤退 <span class="small">{{ costs.flee }} AP</span></button>
              <button
                class="end-turn-btn"
                :class="{ 'end-turn-ready': endTurnRecommended }"
                :title="endTurnRecommended ? '本回合行動已結束，點擊結束回合' : '結束目前角色的行動回合'"
                @click="send({ type: 'end_turn' })"
              >結束回合</button>
              <span class="surrender" role="group" aria-label="自願戰敗">
                <button
                  class="mode" :class="{ on: willing }" :aria-pressed="willing"
                  :title="willing ? '主動：主角自己放棄抵抗、向敵人認輸（點一下切換成不幸）' : '不幸：主角是力戰不敵才倒下的（點一下切換成主動）'"
                  @click="toggleWilling"
                >{{ willing ? '主動' : '不幸' }}</button>
                <button
                  class="danger go" :class="{ holding }" :style="{ '--hold': `${HOLD_MS}ms` }"
                  title="長按一秒：直接以戰敗結束這場戰鬥（規則和一般戰敗一樣，左邊的選擇只影響正文）"
                  @pointerdown="holdStart" @pointerup="holdCancel" @pointerleave="holdCancel" @pointercancel="holdCancel" @contextmenu.prevent
                  @keydown.enter.prevent="holdStart()" @keydown.space.prevent="holdStart()" @keyup="holdCancel" @blur="holdCancel"
                ><span class="fill" />戰敗</button>
              </span>
            </div>
            <div v-if="allAbilities.length || upcastCircles.length" class="cat-row">
              <AbilityCategoryChips v-if="actorAbilities.length" v-model="abCat" :abilities="actorAbilities" class="cats" />
              <div v-if="upcastCircles.length" class="row upcast" role="group" aria-label="升環">
                <span class="small muted" title="用比法術本身高的法術環施放（升環），效果寫在法術的說明裡；施放後回到自動">施放環數</span>
                <button class="small" :class="{ on: upcastPick === null }" :aria-pressed="upcastPick === null" @click="upcastPick = null">自動</button>
                <button
                  v-for="x in upcastCircles" :key="x.circle" class="small" :class="{ on: upcastPick === x.circle }" :aria-pressed="upcastPick === x.circle"
                  :disabled="x.left <= 0" @click="upcastPick = upcastPick === x.circle ? null : x.circle"
                >{{ x.circle }} 環 <span class="muted">{{ x.left }}/{{ x.max }}</span></button>
              </div>
              <button
                v-if="hiddenCount" class="small ghost show-hidden" :aria-pressed="showHidden"
                title="在角色詳情的能力頁隱藏的能力（照樣能用，只是不列在這裡）"
                @click="showHidden = !showHidden"
              >{{ showHidden ? '收起隱藏的' : `顯示隱藏的 ${hiddenCount} 個` }}</button>
            </div>
            <div class="groups">
              <div v-for="g in groups" :key="g.name" class="group">
                <h4 class="small muted">{{ g.name }}</h4>
                <div class="row">
                  <button
                    v-for="a in g.items"
                    :key="a.id"
                    :disabled="reason(a) !== null"
                    :title="abilityTitle(a)"
                    class="ability"
                    :class="{ veiled: hiddenIds.has(a.id) }"
                    @click="choose(a)"
                  >
                    <span class="an"><ContentIcon kind="ability" :def="a" :size="16" />{{ a.name }}</span>
                    <span class="small muted sub2">{{ costText(a) }}</span>
                  </button>
                </div>
              </div>
              <details v-if="items.length" class="group items" :open="itemsOpen" @toggle="toggleItems">
                <summary class="small muted"><span class="caret" aria-hidden="true">{{ itemsOpen ? '▾' : '▸' }}</span><GameIcon name="potion" :size="13" /> 道具（{{ costs.item }} AP）<span class="cnt">{{ items.length }} 種</span></summary>
                <div v-for="g in itemGroups" :key="g.id" class="item-group">
                  <span class="small muted ig-name">{{ g.name }}</span>
                  <div class="row">
                    <button
                      v-for="i in g.items"
                      :key="i.name"
                      class="ability"
                      :disabled="actor.ap < costs.item"
                      :title="`${i.def.desc ?? ''}${i.def.desc ? '\n' : ''}${itemEffect(i.name)}${actor.ap < costs.item ? '\n（行動點不足）' : ''}`"
                      @click="chooseItem(i.name)"
                    >
                      <span class="an">{{ i.name }} ×{{ i.qty }}</span>
                      <span class="small muted sub2">{{ itemEffect(i.name) }}</span>
                    </button>
                  </div>
                </div>
              </details>
            </div>
          </template>
        </template>
        <template v-else-if="showResult">
          <div class="mvp-box">
            <div class="row mvp-head">
              <h3 style="margin: 0;">{{ combat.scriptedDefeat && combat.status === 'defeat' ? '敵勢壓倒・被迫撤退' : resultText[combat.status] }} <span class="small muted">（第 {{ mvpSummary.rounds }} 回合{{ mvpSummary.skipped ? '・等級碾壓跳過' : '' }}）</span></h3>
              <button class="primary" @click="finish">{{ combat.scriptedDefeat && combat.status === 'defeat' ? '結束戰鬥・推進後續劇情' : '結束戰鬥並產生戰報' }}</button>
            </div>
            <div class="mvp-grid small">
              <div v-if="mvpSummary.mvp" class="mvp-item gold">
                <span class="ml">👑 本場 MVP</span>
                <strong>{{ mvpSummary.mvp.name }}</strong>
              </div>
              <div v-if="mvpSummary.topDamage" class="mvp-item">
                <span class="ml">⚔ 最高傷害</span>
                <strong>{{ mvpSummary.topDamage.name }}（{{ mvpSummary.topDamage.damageDealt }}）</strong>
              </div>
              <div v-if="mvpSummary.topTank" class="mvp-item">
                <span class="ml">🛡 最多承傷</span>
                <strong>{{ mvpSummary.topTank.name }}（{{ mvpSummary.topTank.damageTaken }}）</strong>
              </div>
              <div v-if="mvpSummary.topKiller" class="mvp-item">
                <span class="ml">💀 最多最後一擊</span>
                <strong>{{ mvpSummary.topKiller.name }}（{{ mvpSummary.topKiller.kills }} 擊殺）</strong>
              </div>
              <div class="mvp-item" :class="{ warn: mvpSummary.totalFriendlyFireCount > 0 }">
                <span class="ml">💥 友方傷害</span>
                <strong v-if="mvpSummary.friendlyFireOffenders.length">
                  {{ mvpSummary.friendlyFireOffenders.map((o) => `${o.name}(${o.friendlyFireCount}次/${o.friendlyFireDamage}傷)`).join('、') }}
                </strong>
                <strong v-else class="muted">無友軍誤傷</strong>
              </div>
            </div>
          </div>
        </template>
        <template v-else-if="combat.status !== 'ongoing'">
          <div class="mvp-box">
            <div class="row mvp-head">
              <h3 style="margin: 0;">{{ combat.scriptedDefeat && combat.status === 'defeat' ? '敵勢壓倒・正在結算劇情演出…' : `${resultText[combat.status]} 正在播放最終結算…` }}</h3>
              <div class="row" style="gap: 6px;">
                <button class="ghost small" @click="skipReplayToResult">跳過動畫</button>
                <button class="primary" @click="finish">{{ combat.scriptedDefeat && combat.status === 'defeat' ? '直接推進後續劇情' : '立即結束戰鬥' }}</button>
              </div>
            </div>
          </div>
        </template>
      </section>
    </div>

    <!-- 右側邊欄：隊伍／敵人狀態卡 + 全高戰鬥紀錄（戰鬥中取代世界小地圖） -->
    <aside class="desk-side">
      <section class="panel side-roster">
        <div class="roster-sec">
          <h3 class="title side"><GameIcon name="shield" :size="15" />隊伍</h3>
          <div class="cards side-cards">
            <div
              v-for="c in party"
              :key="c.id"
              :ref="(el) => cardRef(c.id, el)"
              class="fighter"
              :class="{ 'ally-auto': !!c.autoAlly, current: actor?.id === c.id, dying: shownDying(c), down: shownDown(c), fled: c.fled, targetable: pending && isTarget(c), dim: pending && !isTarget(c) }"
              @click="onCard(c)"
            >
              <div class="l1">
                <NameTag :id="c.id" class="fname" />
                <span v-if="c.autoAlly" class="ally-tag">友軍</span>
                <span v-if="combatantSubclassId(c)" class="tag sub-crest" :title="combatantClassTitle(c)">{{ subclassName(combatantSubclassId(c)) }}</span>
                <span class="small muted">Lv.{{ c.level }}・幸{{ luckyThreshold(c.attrs) }}+</span>
                <span v-if="downText(c)" class="tag bad state" :class="{ 'dying-tag': shownDying(c) }">{{ downText(c) }}</span>
              </div>
              <div class="l2">
                <span class="hpbar" :title="`HP ${shownHp(c)}/${c.maxHp}${shownDying(c) ? '（瀕死：需治療至 1 HP 以上）' : ''}${c.tempHp ? `（臨時 HP ${c.tempHp}）` : ''}`">
                  <span class="bar hp"><span class="ghost" :style="{ width: pct(shownHp(c), c.maxHp) }" /><span class="fill" :style="{ width: pct(shownHp(c), c.maxHp) }" /></span>
                  <span class="num" :class="{ neg: shownHp(c) <= 0 }">{{ shownHp(c) }}/{{ c.maxHp }}<template v-if="c.tempHp">+{{ c.tempHp }}</template></span>
                </span>
                <span class="ap" :title="`行動點 ${c.ap}/${c.apMax}（每回合 +${c.apRegen}）`">
                  <span v-if="c.apMax <= AP_PIPS_MAX" class="pips"><i v-for="n in c.apMax" :key="n" :class="{ on: n <= c.ap }" /></span>
                  <span v-else class="pips ap-num"><i class="on" />{{ c.ap }}/{{ c.apMax }}</span>
                </span>
              </div>
              <LustBar :combatant="c" />
              <div v-if="c.slotMax.length" class="l2 slots small muted" :title="slotsText(c)">環 {{ slotsShort(c) }}</div>
              <div v-if="staminaOf(c)" class="l2 stam-row" :title="`體力 ${staminaOf(c)!.cur}/${staminaOf(c)!.max}（戰鬥命中與豁免 ${staminaOf(c)!.mod >= 0 ? '+' : ''}${staminaOf(c)!.mod}）`">
                <span class="stamina-label">體力</span>
                <span class="bar stamina"><span :style="{ width: pct(staminaOf(c)!.cur, staminaOf(c)!.max) }" /></span>
                <span class="num">{{ staminaOf(c)!.cur }}/{{ staminaOf(c)!.max }}</span>
              </div>
              <div class="l3 small">
                <span v-if="isActive(c)" class="threat muted" :title="`仇恨值 ${Math.round(c.threat ?? 0)}・累積倍率 ×${threatMultOf(c).toFixed(2)}`">
                  <GameIcon name="target" :size="11" />{{ Math.round((shares[c.id] ?? 0) * 100) }}%
                  <span class="bar"><i :style="{ width: `${Math.round((shares[c.id] ?? 0) * 100)}%` }" /></span>
                </span>
                <span v-for="b in passiveBadgesOf(c)" :key="b.key" class="tag passive" :class="`p-${b.tone}`" :title="b.title">{{ b.label }}</span>
                <span v-for="st in shownStatuses(c)" :key="st.id" class="tag" :class="statusDef(st.id).kind" :title="statusTitle(st.id)">
                  {{ statusDef(st.id).name }}{{ st.turns < 99 ? ` ${st.turns}` : '' }}
                </span>
                <span v-if="moreStatuses(c)" class="tag">+{{ moreStatuses(c) }}</span>
                <span v-if="c.concentration" class="tag">專注：{{ abilityDef(c.concentration).name }}</span>
              </div>
            </div>
          </div>
        </div>

        <div class="roster-sec">
          <h3 class="title side foe"><GameIcon name="skull" :size="15" />敵人</h3>
          <div class="cards side-cards">
            <div
              v-for="c in foes"
              :key="c.id"
              :ref="(el) => cardRef(c.id, el)"
              class="fighter"
              :class="{ current: actor?.id === c.id, down: shownDown(c), fled: c.fled, targetable: pending && isTarget(c), dim: pending && !isTarget(c), headliner: c.headliner }"
              @click="onCard(c)"
            >
              <div class="l1">
                <span v-if="c.headliner" class="crown" title="以 BOSS 出場"><GameIcon name="crown" :size="13" /></span>
                <strong class="fname foe-name"><ContentIcon v-if="c.defId" kind="monster" :id="c.defId" :size="18" /><span v-marquee class="marquee"><span>{{ c.name }}</span></span></strong>
                <span class="small muted">Lv.{{ c.level }}</span>
                <span v-if="downText(c)" class="tag bad state">{{ downText(c) }}</span>
              </div>
              <div class="l2">
                <span class="hpbar" :title="`HP ${c.hp}/${c.maxHp}`">
                  <span class="bar hp"><span class="ghost" :style="{ width: pct(shownHp(c), c.maxHp) }" /><span class="fill" :style="{ width: pct(shownHp(c), c.maxHp) }" /></span>
                  <span class="num">{{ shownHp(c) }}/{{ c.maxHp }}</span>
                </span>
                <span class="tag">{{ damageTypeName(c.weapon.type) }}</span>
              </div>
              <LustBar :combatant="c" />
              <div class="l3 small">
                <span v-for="t in affinityTags(c)" :key="t.text" class="tag" :class="t.kind">{{ t.text }}</span>
                <span v-for="t in c.traits ?? []" :key="t" class="tag trait" :title="monsterTraits.traits[t]?.desc ?? ''">{{ monsterTraits.traits[t]?.name ?? t }}</span>
                <span v-for="st in shownStatuses(c)" :key="st.id" class="tag" :class="statusDef(st.id).kind" :title="statusTitle(st.id)">
                  {{ statusDef(st.id).name }}{{ st.turns < 99 ? ` ${st.turns}` : '' }}
                </span>
                <span v-if="moreStatuses(c)" class="tag">+{{ moreStatuses(c) }}</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section class="panel log-panel desk-log" @mouseleave="hideDamageHover">
        <h3 class="title log-head-row">
          <span><GameIcon name="scroll" :size="15" />戰鬥紀錄</span>
          <span class="log-dmg-tip">懸停／點擊傷害看構成</span>
        </h3>
        <div ref="log" class="log small" @scroll="hideDamageHover">
          <div v-for="g in rounds" :key="g.key" class="round-group">
            <h4 v-if="g.round" class="round-head">第 {{ g.round }} 回合</h4>
            <div
              v-for="(l, i) in g.lines"
              :key="i"
              class="line"
              :class="{
                rolled: !l.damages?.length && !!l.roll,
                'has-damage': !!l.damages?.length,
                'dmg-open': expandedDamageLogs.has(`${g.key}-${i}`),
                'ff-line': l.friendlyHit,
                'ff-dodged': l.friendlyFire && !l.friendlyHit,
                'join-line': l.joinAlly,
                'stamina-line': l.staminaLog,
              }"
              :title="!l.damages?.length ? ([l.roll, l.detail].filter(Boolean).join('\n') || undefined) : undefined"
              @mouseenter="l.damages?.length && showDamageHover($event, l.damages, l.totalDamage ?? 0, l.roll ?? '')"
              @mouseleave="l.damages?.length && hideDamageHover()"
              @click="l.damages?.length && toggleDamageLog(`${g.key}-${i}`)"
            >
              <span v-if="l.live" class="die" :title="l.roll || undefined"><GameIcon name="d20" :size="12" /></span>
              <span v-if="l.staminaLog" class="stamina-log-badge">體力</span>
              <span v-if="l.joinAlly" class="join-log-badge">合戰增援</span>
              <span v-if="l.friendlyHit" class="ff-log-badge">友方傷害</span>
              <span v-else-if="l.friendlyFire" class="ff-log-badge safe">友傷閃避</span>
              <span v-if="l.flank === 'back'" class="flank-log-badge back">背襲 +50%</span>
              <span v-else-if="l.flank === 'side'" class="flank-log-badge side">側襲 +30%</span>
              {{ l.text }}
              <span v-if="l.damages?.length" class="dmg-pill">
                ⚔ {{ l.totalDamage }} 構成 {{ expandedDamageLogs.has(`${g.key}-${i}`) ? '▴' : '▾' }}
              </span>
              <div
                v-for="(t, k) in l.targets ?? []"
                :key="k"
                class="sub"
                :class="{ 'sub-has-dmg': !!t.damages }"
                :title="!t.damages ? t.detail : undefined"
                @mouseenter.stop="t.damages && showDamageHover($event, [t.damages], t.damages.total)"
              >
                {{ t.text }}
                <span v-if="t.damages" class="dmg-pill mini">⚔ {{ t.damages.total }}</span>
              </div>
              <!-- 點擊鎖定展開的行內「傷害構成」明細卡片 -->
              <div v-if="l.damages?.length && expandedDamageLogs.has(`${g.key}-${i}`)" class="dmg-inline-box" @click.stop>
                <div v-if="l.roll" class="dmg-roll">
                  <div class="dmg-roll-k">🎯 命中骰<span class="dmg-roll-hint">（命中 vs 迴避）</span></div>
                  <div class="dmg-roll-v">{{ l.roll }}</div>
                </div>
                <div class="dmg-atk-hd">💥 攻擊骰<span class="dmg-atk-hint">（命中後打出來的傷害）</span></div>
                <div v-for="(dg, gi) in l.damages" :key="gi" class="dmg-group">
                  <div v-if="l.damages.length > 1" class="dmg-target-hd">
                    <span>目標：{{ dg.targetName }}</span>
                    <strong>{{ dg.total }} 點</strong>
                  </div>
                  <div v-for="(bd, bi) in dg.items" :key="bi" class="dmg-item">
                    <div class="dmg-item-top">
                      <span class="dmg-src">
                        <i v-if="bd.category" class="dmg-gem" :class="`cat-${bd.category}`" />
                        <b>{{ bd.source }}</b>
                        <span class="dmg-elem">{{ bd.element }}</span>
                        <span v-if="damageCategoryLabel(bd.category)" class="dmg-cat">{{ damageCategoryLabel(bd.category) }}</span>
                        <span v-if="bd.crit" class="dmg-crit">★ 暴擊×2骰</span>
                      </span>
                      <strong class="dmg-final">= {{ bd.finalAmount }}</strong>
                    </div>
                    <div class="dmg-step">
                      <span class="step-k">基礎</span>
                      <span class="step-v">
                        {{ formatDamageDice(bd) }}
                        <template v-for="(ap, ai) in bd.addParts" :key="ai">
                          {{ ap.value >= 0 ? ` + ${ap.label} ${ap.value}` : ` - ${ap.label} ${Math.abs(ap.value)}` }}
                        </template>
                        <template v-if="bd.addParts.length || bd.diceRolls?.length"> = <b>{{ bd.baseTotal }}</b></template>
                      </span>
                    </div>
                    <div v-if="bd.multParts.length" class="dmg-step">
                      <span class="step-k">倍率</span>
                      <span class="step-v">
                        <span v-for="(mp, mi) in bd.multParts" :key="mi" class="mult-chip" :class="{ pos: mp.mult > 1, neg: mp.mult < 1 }">
                          {{ mp.label }} ×{{ mp.mult }}
                        </span>
                        → <b>{{ bd.afterMult }}</b>
                      </span>
                    </div>
                    <div v-if="bd.cutParts.length || bd.ignoredPhysicalDr" class="dmg-step">
                      <span class="step-k">減傷</span>
                      <span class="step-v">
                        <span v-if="bd.ignoredPhysicalDr" class="cut-chip ignore">無視物理減傷</span>
                        <span v-for="(cp, ci) in bd.cutParts" :key="ci" class="cut-chip" :class="{ more: cp.value > 0 }">
                          {{ cp.label }} {{ cp.value > 0 ? `+${cp.value}` : cp.value }}
                        </span>
                        → <b>{{ bd.finalAmount }}</b>
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
          <div v-if="played === 0" class="muted">戰鬥開始。</div>
        </div>
      </section>

      <!-- 桌面端懸停「傷害構成」精裝浮卡（緊貼戰鬥紀錄左側展開，純粹拆解傷害由來） -->
      <Teleport to="body">
        <div
          v-if="hoverDamageCard && !isMobile"
          class="dmg-float-card"
          :style="{ right: `${hoverDamageCard.rightPx}px`, top: `${hoverDamageCard.topPx}px` }"
          aria-hidden="true"
        >
          <div class="dmg-float-hd">
            <span>⚔ 傷害構成拆解</span>
            <strong class="dmg-float-sum">合計 {{ hoverDamageCard.total }} 點</strong>
          </div>
          <!-- 命中骰（擲骰 + 加值 vs 迴避）：跟傷害拆解放同一張卡，方便一眼看出「先打中、才談傷害」 -->
          <div v-if="hoverDamageCard.roll" class="dmg-roll">
            <div class="dmg-roll-k">🎯 命中骰<span class="dmg-roll-hint">（命中 vs 迴避）</span></div>
            <div class="dmg-roll-v">{{ hoverDamageCard.roll }}</div>
          </div>
          <div class="dmg-atk-hd">💥 攻擊骰<span class="dmg-atk-hint">（命中後打出來的傷害）</span></div>
          <div v-for="(dg, gi) in hoverDamageCard.groups" :key="gi" class="dmg-group">
            <div v-if="hoverDamageCard.groups.length > 1" class="dmg-target-hd">
              <span>對 {{ dg.targetName }}</span>
              <strong>{{ dg.total }} 點</strong>
            </div>
            <div v-for="(bd, bi) in dg.items" :key="bi" class="dmg-item">
              <div class="dmg-item-top">
                <span class="dmg-src">
                  <i v-if="bd.category" class="dmg-gem" :class="`cat-${bd.category}`" />
                  <b>{{ bd.source }}</b>
                  <span class="dmg-elem">{{ bd.element }}</span>
                  <span v-if="damageCategoryLabel(bd.category)" class="dmg-cat">{{ damageCategoryLabel(bd.category) }}</span>
                  <span v-if="bd.crit" class="dmg-crit">★ 暴擊×2骰</span>
                </span>
                <strong class="dmg-final">= {{ bd.finalAmount }}</strong>
              </div>
              <div class="dmg-step">
                <span class="step-k">基礎</span>
                <span class="step-v">
                  {{ formatDamageDice(bd) }}
                  <template v-for="(ap, ai) in bd.addParts" :key="ai">
                    {{ ap.value >= 0 ? ` + ${ap.label} ${ap.value}` : ` - ${ap.label} ${Math.abs(ap.value)}` }}
                  </template>
                  <template v-if="bd.addParts.length || bd.diceRolls?.length"> = <b>{{ bd.baseTotal }}</b></template>
                </span>
              </div>
              <div v-if="bd.multParts.length" class="dmg-step">
                <span class="step-k">倍率</span>
                <span class="step-v">
                  <span v-for="(mp, mi) in bd.multParts" :key="mi" class="mult-chip" :class="{ pos: mp.mult > 1, neg: mp.mult < 1 }">
                    {{ mp.label }} ×{{ mp.mult }}
                  </span>
                  → <b>{{ bd.afterMult }}</b>
                </span>
              </div>
              <div v-if="bd.cutParts.length || bd.ignoredPhysicalDr" class="dmg-step">
                <span class="step-k">減傷</span>
                <span class="step-v">
                  <span v-if="bd.ignoredPhysicalDr" class="cut-chip ignore">無視物理減傷</span>
                  <span v-for="(cp, ci) in bd.cutParts" :key="ci" class="cut-chip" :class="{ more: cp.value > 0 }">
                    {{ cp.label }} {{ cp.value > 0 ? `+${cp.value}` : cp.value }}
                  </span>
                  → <b>{{ bd.finalAmount }}</b>
                </span>
              </div>
            </div>
          </div>
          <div class="dmg-float-foot">點擊該條紀錄可固定展開</div>
        </div>
      </Teleport>
    </aside>
  </div>

  <!-- 手機版：支援一鍵切換「3D 戰典」與「平面戰場」，並同時適配豎屏與橫屏 -->
  <div v-else-if="combat" class="m-combat-shell" :class="{ 'mode-3d': mobile3dActive }">
    <header class="m-top">
      <span class="scene"><GameIcon name="sword" :size="16" />戰鬥<template v-if="combat.scene">・{{ combat.scene }}</template></span>
      <button
        type="button"
        class="small view-mode-m"
        :class="{ on: mobile3dMode }"
        :aria-pressed="mobile3dMode"
        :title="mobile3dMode ? '目前為 3D 立體戰典，點擊切為平面戰場' : '目前為平面戰場，點擊切回 3D 立體戰典'"
        @click="toggleMobile3dMode"
      >{{ mobile3dMode ? '🎲 3D' : '🗺 平面' }}</button>
      <button
        type="button"
        class="small auto-battle-btn speed-m"
        :class="{ on: autoBattle }"
        :aria-pressed="autoBattle"
        :title="autoBattle ? '自動戰鬥進行中，點擊關閉' : '開啟自動戰鬥'"
        @click="toggleAutoBattle"
      >{{ autoBattle ? '🤖 自動' : '🤖' }}</button>
      <button
        type="button"
        class="small auto-battle-btn speed-m"
        :class="{ on: autoCompanions || autoBattle }"
        :aria-pressed="autoCompanions || autoBattle"
        :title="autoCompanions ? '隊友自動作戰中，點擊關閉' : '開啟隊友自動作戰'"
        @click="toggleAutoCompanions"
      >{{ autoCompanions ? '🤝 隊友' : '🤝' }}</button>
      <button type="button" class="small speed-m" @click="setCombatSpeed(combatSpeed === 1 ? 2 : 1)">{{ combatSpeed === 1 ? '1×' : '2×' }}</button>
      <button type="button" class="small dice-anim-btn speed-m" :class="{ off: !diceAnimOn }" :aria-pressed="!diceAnimOn" @click="toggleDiceAnim">{{ diceAnimOn ? '🎲' : '🚫' }}</button>
      <button type="button" class="small dice-skin-btn speed-m" title="更換骰子與查看成就" @click="achievements.openDialog('dice')">✨<span v-if="achievements.unreadCount > 0" class="dice-new-dot" /></button>
      <span class="tag round">{{ isDeploy ? '部署' : `R${combat.round}` }}</span>
      <button class="ghost m-menu" aria-label="選單" @click="menuOpen = true"><GameIcon name="more" :size="18" /></button>
    </header>

    <div class="m-combat-body">
      <section
        ref="field"
        class="panel field m"
        :class="{ picking: !!pending, lost: showResult && combat.status === 'defeat', 'stage-3d': mobile3dActive }"
      >
        <CombatGrid
          ref="gridRef"
          :combat="combat"
          :pending="pending"
          :targets="targets"
          :shown-hp="shownHp"
          :shown-down="shownDown"
          :shown-pos="shownPos"
          :replaying="isReplaying"
          :playing-actor-id="playingActorId"
          :dice-cue="diceCue"
          :speed="combatSpeed"
          :fit="mobile3dActive"
          :tabletop-surface="mobile3dActive"
          @act="send"
          @choose-target="chooseTarget"
          @choose-tile="chooseTile"
          @cancel="pending = null"
          @dice-done="onDiceDone"
        />

        <!-- 手機 3D 立體戰典舞台（按需懶載入；雙指拖動旋轉、雙指捏合縮放、單指操作戰棋） -->
        <div v-if="mobile3dActive" class="m-3d-stage">
          <MobileCombat3DScene
            :map-url="mapUrl"
            :interactive="false"
            :combat-active="true"
            :mobile-combat="true"
            @projection-ready="onMobileProjectionReady"
            @webgl-lost="onMobileWebglLost"
          />
          <div class="m-3d-cam-ctrls" @pointerdown.stop>
            <button type="button" class="m3d-cam-btn" title="放大戰場" aria-label="放大戰場" @click="zoomMobile3d(-0.14)">＋</button>
            <button type="button" class="m3d-cam-btn" title="縮小戰場" aria-label="縮小戰場" @click="zoomMobile3d(0.14)">－</button>
            <button type="button" class="m3d-cam-btn" title="回正視角" aria-label="回正視角" @click="resetMobile3dOrbit">↺</button>
          </div>
          <div class="m-3d-overlay-bar" @pointerdown.stop>
            <button type="button" class="m3d-ticker" @click="logOpen = true">
              <span class="m3d-ticker-text">{{ tickerLines.at(-1) ?? '雙指旋轉縮放 · 單指操作戰棋' }}</span>
              <span class="m3d-ticker-more">紀錄 ›</span>
            </button>
            <button type="button" class="m3d-roster-btn" @click="rosterSheetOpen = true">
              <GameIcon name="users" :size="13" />
              <span>隊敵 {{ party.length }}v{{ foes.length }}</span>
            </button>
          </div>
        </div>

        <div v-if="!mobile3dActive" class="sides">
        <div>
          <h3 class="title side"><GameIcon name="shield" :size="16" />隊伍</h3>
          <div class="cards">
            <div
              v-for="c in party"
              :key="c.id"
              :ref="(el) => cardRef(c.id, el)"
              class="fighter"
              :class="{ current: actor?.id === c.id, dying: shownDying(c), down: shownDown(c), fled: c.fled, targetable: pending && isTarget(c), dim: pending && !isTarget(c) }"
              @click="onCard(c)"
              @pointerdown="press($event, { kind: 'fighter', id: c.id })"
              @contextmenu.prevent
            >
              <div class="l1">
                <NameTag :id="c.id" class="fname" />
                <span v-if="combatantSubclassId(c)" class="tag sub-crest" :title="combatantClassTitle(c)">{{ subclassName(combatantSubclassId(c)) }}</span>
                <span class="small muted">Lv.{{ c.level }}</span>
                <span v-if="downText(c)" class="tag bad state" :class="{ 'dying-tag': shownDying(c) }">{{ downText(c) }}</span>
              </div>
              <div class="l2">
                <span class="hpbar" :title="`HP ${shownHp(c)}/${c.maxHp}${shownDying(c) ? '（瀕死：需治療至 1 HP 以上）' : ''}${c.tempHp ? `（臨時 HP ${c.tempHp}）` : ''}`">
                  <span class="bar hp"><span class="ghost" :style="{ width: pct(shownHp(c), c.maxHp) }" /><span class="fill" :style="{ width: pct(shownHp(c), c.maxHp) }" /></span>
                  <span class="num" :class="{ neg: shownHp(c) <= 0 }">{{ shownHp(c) }}/{{ c.maxHp }}<template v-if="c.tempHp">+{{ c.tempHp }}</template></span>
                </span>
                <span class="ap" :title="`行動點 ${c.ap}/${c.apMax}（每回合 +${c.apRegen}）`">
                  <span v-if="c.apMax <= AP_PIPS_MAX" class="pips"><i v-for="n in c.apMax" :key="n" :class="{ on: n <= c.ap }" /></span>
                  <span v-else class="pips ap-num"><i class="on" />{{ c.ap }}/{{ c.apMax }}</span>
                </span>
              </div>
              <LustBar :combatant="c" />
              <div v-if="c.slotMax.length" class="l2 slots small muted" :title="slotsText(c)">環 {{ slotsShort(c) }}</div>
              <div v-if="staminaOf(c)" class="l2 stam-row" :title="`體力 ${staminaOf(c)!.cur}/${staminaOf(c)!.max}（戰鬥命中與豁免 ${staminaOf(c)!.mod >= 0 ? '+' : ''}${staminaOf(c)!.mod}）`">
                <span class="stamina-label">體力</span>
                <span class="bar stamina"><span :style="{ width: pct(staminaOf(c)!.cur, staminaOf(c)!.max) }" /></span>
                <span class="num">{{ staminaOf(c)!.cur }}/{{ staminaOf(c)!.max }}</span>
              </div>
              <div class="l3 small">
                <span v-for="b in passiveBadgesOf(c)" :key="b.key" class="tag passive" :class="`p-${b.tone}`" :title="b.title">{{ b.label }}</span>
                <span v-for="st in shownStatuses(c)" :key="st.id" class="tag" :class="statusDef(st.id).kind" :title="statusTitle(st.id)">
                  {{ statusDef(st.id).name }}{{ st.turns < 99 ? ` ${st.turns}` : '' }}
                </span>
                <span v-if="moreStatuses(c)" class="tag">+{{ moreStatuses(c) }}</span>
              </div>
            </div>
          </div>
        </div>
        <button type="button" class="ticker" @click="logOpen = true">
          <span class="lines"><span v-for="(t, i) in tickerLines" :key="i">{{ t }}</span><span v-if="!tickerLines.length">戰鬥開始。</span></span>
          <span class="all">全部紀錄 ›</span>
        </button>
        <div>
          <h3 class="title side foe"><GameIcon name="skull" :size="16" />敵人</h3>
          <div class="cards">
            <div
              v-for="c in foes"
              :key="c.id"
              :ref="(el) => cardRef(c.id, el)"
              class="fighter"
              :class="{ current: actor?.id === c.id, down: shownDown(c), fled: c.fled, targetable: pending && isTarget(c), dim: pending && !isTarget(c), headliner: c.headliner }"
              @click="onCard(c)"
              @pointerdown="press($event, { kind: 'fighter', id: c.id })"
              @contextmenu.prevent
            >
              <div class="l1">
                <span v-if="c.headliner" class="crown" title="以 BOSS 出場"><GameIcon name="crown" :size="14" /></span>
                <strong class="fname foe-name"><ContentIcon v-if="c.defId" kind="monster" :id="c.defId" :size="22" /><span v-marquee class="marquee"><span>{{ c.name }}</span></span></strong>
                <span class="small muted">Lv.{{ c.level }}</span>
                <span v-if="downText(c)" class="tag bad state">{{ downText(c) }}</span>
              </div>
              <div class="l2">
                <span class="hpbar" :title="`HP ${c.hp}/${c.maxHp}`">
                  <span class="bar hp"><span class="ghost" :style="{ width: pct(shownHp(c), c.maxHp) }" /><span class="fill" :style="{ width: pct(shownHp(c), c.maxHp) }" /></span>
                  <span class="num">{{ shownHp(c) }}/{{ c.maxHp }}</span>
                </span>
                <span class="tag">{{ damageTypeName(c.weapon.type) }}攻擊</span>
              </div>
              <LustBar :combatant="c" />
              <div class="l3 small">
                <span v-for="st in shownStatuses(c)" :key="st.id" class="tag" :class="statusDef(st.id).kind" :title="statusTitle(st.id)">
                  {{ statusDef(st.id).name }}{{ st.turns < 99 ? ` ${st.turns}` : '' }}
                </span>
                <span v-if="moreStatuses(c)" class="tag">+{{ moreStatuses(c) }}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section v-if="!(combat.status === 'ongoing' && isDeploy)" class="panel actions m">
      <template v-if="combat.status === 'ongoing' && actor && !actorCanAct && isDying(actor)">
        <div class="row" style="justify-content: space-between; align-items: center;">
          <div>
            <h3 class="title"><GameIcon name="shield" :size="14" />{{ actor.name }} 瀕死中</h3>
            <p class="small muted" style="margin: 2px 0 0;">瀕死狀態下無法行動，需由隊友治療至 1 HP 以上。</p>
          </div>
          <button class="small end-turn" @click="send({ type: 'end_turn' })">跳過回合</button>
        </div>
      </template>
      <template v-else-if="combat.status === 'ongoing' && actor && actorCanAct">
        <div class="row m-act-head" style="justify-content: space-between; align-items: center;">
          <h3 class="title m-act-name"><GameIcon name="d20" :size="13" />{{ actor.name }}</h3>
          <div class="row m-act-tags" style="gap: 4px;">
            <span class="tag">移 <strong>{{ actor.moveLeft ?? 0 }}</strong>/{{ actor.moveMax ?? moveRangeFor(actor.attrs.dex) }}</span>
            <span class="tag ap-left"><strong>{{ actor.ap }}</strong> AP</span>
          </div>
          <button
            v-if="!pending"
            class="small end-turn end-turn-btn"
            :class="{ 'end-turn-ready': endTurnRecommended }"
            @click="send({ type: 'end_turn' })"
          >結束回合</button>
          <button v-if="pending" class="small end-turn" @click="pending = null">取消</button>
        </div>
        <div class="row basics" :class="{ veiled: !!pending }">
            <button class="primary" :disabled="actor.ap < costs.weapon_attack || weaponTargets.length === 0" @click="aim({ kind: 'attack' })">
              {{ actor.weapon.name }} <span class="ap-n">{{ costs.weapon_attack }}AP</span>
            </button>
            <button :disabled="actor.ap < 1 || !!actor.dashed || isRooted(actor)" @click="send({ type: 'dash' })">疾跑 <span class="ap-n muted">1</span></button>
            <button :disabled="actor.ap < 1 || !!actor.disengaged" @click="send({ type: 'disengage' })">脫離 <span class="ap-n muted">1</span></button>
            <button :disabled="actor.ap < 1 || shovable.length === 0" @click="aim({ kind: 'shove' })">推擠 <span class="ap-n muted">1</span></button>
            <button :disabled="actor.ap < costs.defend" @click="send({ type: 'defend' })">防禦 <span class="ap-n muted">{{ costs.defend }}</span></button>
            <button v-if="bound.length" :disabled="actor.ap < struggleAp" @click="struggle">
              {{ bound.some((t) => t.id === actor!.id) ? '掙脫' : '撕開' }} <span class="ap-n muted">{{ struggleAp }}</span>
            </button>
            <button class="danger" :disabled="actor.ap < costs.flee" @click="send({ type: 'flee' })">撤退 <span class="ap-n">{{ costs.flee }}</span></button>
            <span class="surrender" role="group" aria-label="自願戰敗">
              <button class="mode" :class="{ on: willing }" :aria-pressed="willing" @click="toggleWilling">{{ willing ? '主動' : '不幸' }}</button>
              <button
                class="danger go" :class="{ holding }" :style="{ '--hold': `${HOLD_MS}ms` }"
                @pointerdown="holdStart" @pointerup="holdCancel" @pointerleave="holdCancel" @pointercancel="holdCancel" @contextmenu.prevent
                @keydown.enter.prevent="holdStart()" @keydown.space.prevent="holdStart()" @keyup="holdCancel" @blur="holdCancel"
              ><span class="fill" />戰敗</button>
            </span>
          </div>
          <div v-if="!pending && allAbilities.length && (actorAbilities.length > 4 || hiddenCount > 0)" class="cat-row m-cat-row">
            <AbilityCategoryChips v-if="actorAbilities.length > 4" v-model="abCat" :abilities="actorAbilities" class="cats" />
            <button v-if="hiddenCount" class="small ghost show-hidden" :aria-pressed="showHidden" @click="showHidden = !showHidden">
              {{ showHidden ? '收起隱藏' : `隱藏 +${hiddenCount}` }}
            </button>
          </div>
          <div class="m-drawer">
            <template v-if="pending">
              <p class="small muted m-targets-hint">
                <template v-if="pending.kind === 'ability' && abilityNeedsTile(pending.ability)">請在上方 7×12 戰場地圖中點選發亮的格子施放「{{ pending.ability.name }}」</template>
                <template v-else>選擇目標：點上方地圖或卡片，或用下面的按鈕</template>
              </p>
              <div class="m-grid m-targets">
                <template v-if="pending.kind === 'ability' && abilityNeedsTile(pending.ability)">
                  <button class="ghost" @click="pending = null">取消</button>
                </template>
                <template v-else>
                  <button v-for="t in targets" :key="t.id" @click="chooseTarget(t.id)">{{ t.name }}（{{ t.hp }}/{{ t.maxHp }}）</button>
                  <button class="ghost" @click="pending = null">取消</button>
                </template>
              </div>
            </template>
            <SwipeTabs v-else v-model="abilityTab" :tabs="abilityTabs" swipe bar class="m-skills">
            <template #tab="{ tab: t }">{{ t.label }}<span class="cnt">{{ (t as AbilityTab).count }}</span></template>
            <template #default="{ id }">
              <div v-if="id === 'spell' && upcastCircles.length" class="row upcast m-upcast" role="group" aria-label="升環">
                <span class="small muted">施放環數</span>
                <button class="small" :class="{ on: upcastPick === null }" :aria-pressed="upcastPick === null" @click="upcastPick = null">自動</button>
                <button
                  v-for="x in upcastCircles" :key="x.circle" class="small" :class="{ on: upcastPick === x.circle }" :aria-pressed="upcastPick === x.circle"
                  :disabled="x.left <= 0" @click="upcastPick = upcastPick === x.circle ? null : x.circle"
                >{{ x.circle }} 環 <span class="muted">{{ x.left }}</span></button>
              </div>
              <div class="m-grid">
                <template v-if="id === 'item'">
                  <template v-for="g in itemGroups" :key="g.id">
                    <span v-if="itemGroups.length > 1" class="small muted m-ig">{{ g.name }}</span>
                    <button
                      v-for="i in g.items" :key="i.name" class="ability" :class="{ off: actor.ap < costs.item }"
                      @pointerdown="press($event, { kind: 'item', name: i.name })" @contextmenu.prevent @click="tapItem(i.name)"
                    >
                      <span class="an">{{ i.name }} ×{{ i.qty }}</span>
                      <span class="small muted sub2">{{ costs.item }} AP</span>
                    </button>
                  </template>
                </template>
                <template v-else>
                  <button
                    v-for="a in tabAbilities(id)" :key="a.id" class="ability" :class="{ off: reason(a) !== null, veiled: hiddenIds.has(a.id) }"
                    @pointerdown="press($event, { kind: 'ability', id: a.id })" @contextmenu.prevent @click="tapAbility(a)"
                  >
                    <span class="an"><ContentIcon kind="ability" :def="a" :size="12" />{{ a.name }}</span>
                    <span class="small muted sub2">{{ costText(a) }}</span>
                  </button>
                </template>
              </div>
            </template>
          </SwipeTabs>
          </div>
      </template>
      <template v-else-if="showResult">
        <div class="mvp-box">
          <div class="row mvp-head">
            <h3 style="margin: 0;">{{ combat.scriptedDefeat && combat.status === 'defeat' ? '敵勢壓倒・被迫撤退' : resultText[combat.status] }}</h3>
            <button class="primary" @click="finish">{{ combat.scriptedDefeat && combat.status === 'defeat' ? '結束戰鬥・推進後續劇情' : '結束戰鬥並產生戰報' }}</button>
          </div>
          <div class="mvp-grid small">
            <div v-if="mvpSummary.mvp" class="mvp-item gold"><span class="ml">👑 MVP</span><strong>{{ mvpSummary.mvp.name }}</strong></div>
            <div v-if="mvpSummary.topDamage" class="mvp-item"><span class="ml">⚔ 最高傷害</span><strong>{{ mvpSummary.topDamage.name }}（{{ mvpSummary.topDamage.damageDealt }}）</strong></div>
            <div v-if="mvpSummary.topTank" class="mvp-item"><span class="ml">🛡 最多承傷</span><strong>{{ mvpSummary.topTank.name }}（{{ mvpSummary.topTank.damageTaken }}）</strong></div>
            <div v-if="mvpSummary.topKiller" class="mvp-item"><span class="ml">💀 最後一擊</span><strong>{{ mvpSummary.topKiller.name }}（{{ mvpSummary.topKiller.kills }}）</strong></div>
            <div class="mvp-item" :class="{ warn: mvpSummary.totalFriendlyFireCount > 0 }">
              <span class="ml">💥 友傷</span>
              <strong v-if="mvpSummary.friendlyFireOffenders.length">{{ mvpSummary.friendlyFireOffenders.map((o) => `${o.name}(${o.friendlyFireCount}次)`).join('、') }}</strong>
              <strong v-else class="muted">無</strong>
            </div>
          </div>
        </div>
      </template>
      <template v-else-if="combat.status !== 'ongoing'">
        <div class="mvp-box">
          <div class="row mvp-head">
            <h3 style="margin: 0;">{{ combat.scriptedDefeat && combat.status === 'defeat' ? '敵勢壓倒・正在結算…' : `${resultText[combat.status]} 正在結算…` }}</h3>
            <div class="row" style="gap: 6px;">
              <button class="ghost small" @click="skipReplayToResult">跳過動畫</button>
              <button class="primary" @click="finish">{{ combat.scriptedDefeat && combat.status === 'defeat' ? '推進後續劇情' : '立即結束戰鬥' }}</button>
            </div>
          </div>
        </div>
      </template>
    </section>
    </div>

    <!-- 手機 2D 平面戰場專屬透明 3D 攻擊骰覆層與讀數 HUD（按需啟用，不阻擋點擊） -->
    <div v-if="!mobile3dActive" ref="flatDiceHost" class="m-flat-dice-host" aria-hidden="true" />
    <MobileFlatDiceHud
      v-if="!mobile3dActive && flatDiceTelemetry?.active"
      :telemetry="flatDiceTelemetry"
      :viewport-width="flatDiceViewport.width"
      :viewport-height="flatDiceViewport.height"
    />

    <!-- 手機 3D 模式下的隊伍／敵人狀態詳情半屏面板 -->
    <BottomSheet :open="rosterSheetOpen" title="戰場隊伍與敵人" @close="rosterSheetOpen = false">
      <div class="sides m-roster-sheet">
        <div>
          <h3 class="title side"><GameIcon name="shield" :size="15" />隊伍</h3>
          <div class="cards">
            <div
              v-for="c in party"
              :key="`r-${c.id}`"
              class="fighter"
              :class="{ current: actor?.id === c.id, dying: shownDying(c), down: shownDown(c), fled: c.fled, targetable: pending && isTarget(c), dim: pending && !isTarget(c) }"
              @click="onCard(c); if (pending && isTarget(c)) rosterSheetOpen = false"
            >
              <div class="l1">
                <NameTag :id="c.id" class="fname" />
                <span v-if="combatantSubclassId(c)" class="tag sub-crest" :title="combatantClassTitle(c)">{{ subclassName(combatantSubclassId(c)) }}</span>
                <span class="small muted">Lv.{{ c.level }}</span>
                <span v-if="downText(c)" class="tag bad state" :class="{ 'dying-tag': shownDying(c) }">{{ downText(c) }}</span>
              </div>
              <div class="l2">
                <span class="hpbar">
                  <span class="bar hp"><span class="ghost" :style="{ width: pct(shownHp(c), c.maxHp) }" /><span class="fill" :style="{ width: pct(shownHp(c), c.maxHp) }" /></span>
                  <span class="num" :class="{ neg: shownHp(c) <= 0 }">{{ shownHp(c) }}/{{ c.maxHp }}</span>
                </span>
                <span class="ap"><span class="pips ap-num"><i class="on" />{{ c.ap }}/{{ c.apMax }}</span></span>
              </div>
              <LustBar :combatant="c" />
            </div>
          </div>
        </div>
        <div>
          <h3 class="title side foe"><GameIcon name="skull" :size="15" />敵人</h3>
          <div class="cards">
            <div
              v-for="c in foes"
              :key="`rf-${c.id}`"
              class="fighter"
              :class="{ current: actor?.id === c.id, down: shownDown(c), fled: c.fled, targetable: pending && isTarget(c), dim: pending && !isTarget(c), headliner: c.headliner }"
              @click="onCard(c); if (pending && isTarget(c)) rosterSheetOpen = false"
            >
              <div class="l1">
                <span v-if="c.headliner" class="crown"><GameIcon name="crown" :size="13" /></span>
                <strong class="fname foe-name">{{ c.name }}</strong>
                <span class="small muted">Lv.{{ c.level }}</span>
                <span v-if="downText(c)" class="tag bad state">{{ downText(c) }}</span>
              </div>
              <div class="l2">
                <span class="hpbar">
                  <span class="bar hp"><span class="ghost" :style="{ width: pct(shownHp(c), c.maxHp) }" /><span class="fill" :style="{ width: pct(shownHp(c), c.maxHp) }" /></span>
                  <span class="num">{{ shownHp(c) }}/{{ c.maxHp }}</span>
                </span>
                <span class="tag">{{ damageTypeName(c.weapon.type) }}</span>
              </div>
              <LustBar :combatant="c" />
            </div>
          </div>
        </div>
      </div>
    </BottomSheet>

    <BottomSheet :open="!!info" :title="infoTitle" @close="info = null">
      <dl v-if="infoFighter" class="m-info">
        <dt>生命</dt><dd>{{ shownHp(infoFighter) }} / {{ infoFighter.maxHp }}<template v-if="infoFighter.tempHp">（臨時 {{ infoFighter.tempHp }}）</template><template v-if="downText(infoFighter)">・{{ downText(infoFighter) }}</template></dd>
        <template v-if="infoFighter.lustMax"><dt>慾望</dt><dd><LustBar :combatant="infoFighter" /></dd></template>
        <template v-if="infoFighter.side === 'party'">
          <template v-if="combatantClassId(infoFighter)"><dt>職業</dt><dd>{{ combatantClassTitle(infoFighter) }}・Lv.{{ infoFighter.level }}</dd></template>
          <template v-if="staminaOf(infoFighter)"><dt>體力</dt><dd>{{ staminaOf(infoFighter)!.cur }} / {{ staminaOf(infoFighter)!.max }}（檢定 {{ staminaOf(infoFighter)!.mod >= 0 ? '+' : '' }}{{ staminaOf(infoFighter)!.mod }}）</dd></template>
          <dt>行動點</dt><dd>{{ infoFighter.ap }} / {{ infoFighter.apMax }}（每回合 +{{ infoFighter.apRegen }}）</dd>
          <template v-if="infoFighter.slotMax.length"><dt>法術環</dt><dd>{{ slotsText(infoFighter) }}</dd></template>
          <dt>幸運一擊</dt><dd>自然骰 {{ luckyThreshold(infoFighter.attrs) }} 以上</dd>
          <template v-if="isActive(infoFighter)"><dt>仇恨</dt><dd>{{ Math.round((shares[infoFighter.id] ?? 0) * 100) }}%（累積倍率 ×{{ threatMultOf(infoFighter).toFixed(2) }}）。敵人依仇恨加權選目標，不是絕對的。</dd></template>
          <template v-if="infoFighter.concentration"><dt>專注</dt><dd>{{ abilityDef(infoFighter.concentration).name }}</dd></template>
          <template v-if="activeCombatPassives(infoFighter).length || combatantSubclassMilestones(infoFighter).length">
            <dt>核心被動</dt>
            <dd>
              <div v-for="cid in activeCombatPassives(infoFighter)" :key="cid">
                <b>{{ className(cid) }}・【{{ classPassiveDef(cid)?.name }}】</b>：{{ classPassiveDef(cid)?.short }}
              </div>
              <div v-for="ms in combatantSubclassMilestones(infoFighter)" :key="ms.id" class="sub-ms-info">
                <b>[Lv.{{ ms.level }}] 【{{ ms.name }}】</b>：{{ ms.short }}
              </div>
            </dd>
          </template>
        </template>
        <template v-else>
          <dt>等級</dt><dd>Lv.{{ infoFighter.level }}<template v-if="infoFighter.headliner">・以 BOSS 出場</template></dd>
          <dt>攻擊</dt><dd>{{ damageTypeName(infoFighter.weapon.type) }}</dd>
          <template v-if="affinityTags(infoFighter).length"><dt>抗性</dt><dd><span v-for="t in affinityTags(infoFighter)" :key="t.text" class="tag" :class="t.kind">{{ t.text }}</span></dd></template>
          <template v-if="infoFighter.traits?.length"><dt>特性</dt><dd><div v-for="t in infoFighter.traits" :key="t"><b>{{ monsterTraits.traits[t]?.name ?? t }}</b>：{{ monsterTraits.traits[t]?.desc ?? '' }}</div></dd></template>
        </template>
        <dt>狀態</dt>
        <dd>
          <div v-for="st in infoFighter.statuses" :key="st.id">{{ statusTitle(st.id) }}{{ st.turns < 99 ? `・剩 ${st.turns} 回合` : '' }}</div>
          <template v-if="!infoFighter.statuses.length">無</template>
        </dd>
      </dl>
      <div v-else-if="infoAbility" class="m-info">
        <p>{{ infoAbility.desc }}</p>
        <dl>
          <dt>花費</dt><dd>{{ costText(infoAbility) }}</dd>
          <template v-if="upcastNote(infoAbility)"><dt>升環</dt><dd>{{ upcastNote(infoAbility).replace(/^升 \d+ 環：/, '') }}</dd></template>
          <template v-if="reason(infoAbility)"><dt>現在</dt><dd class="bad">{{ reason(infoAbility) }}</dd></template>
        </dl>
      </div>
      <div v-else-if="infoItem" class="m-info">
        <p>{{ infoItem.def.desc }}</p>
        <dl><dt>效果</dt><dd>{{ itemEffect(infoItem.name) }}</dd><dt>花費</dt><dd>{{ costs.item }} AP</dd></dl>
      </div>
    </BottomSheet>
    <BottomSheet :open="logOpen" title="戰鬥紀錄" @close="logOpen = false">
      <div class="m-log small">
        <div v-for="g in rounds" :key="g.key">
          <h4 v-if="g.round" class="round-head">第 {{ g.round }} 回合</h4>
          <div
            v-for="(l, i) in g.lines"
            :key="`${g.key}-${i}`"
            class="line"
            :class="{ 'has-damage': !!l.damages?.length, 'ff-line': l.friendlyHit, 'join-line': l.joinAlly, 'stamina-line': l.staminaLog }"
            @click="l.damages?.length ? toggleDamageLog(`${g.key}-${i}`) : (l.roll && toggleMobileRoll(`${g.key}-${i}`))"
          >
            <span v-if="l.staminaLog" class="stamina-log-badge">體力</span>
            <span v-if="l.joinAlly" class="join-log-badge">合戰增援</span>
            <span v-if="l.friendlyHit" class="ff-log-badge">友方傷害</span>
            <span v-else-if="l.friendlyFire" class="ff-log-badge safe">友傷閃避</span>
            {{ l.text }}
            <span v-if="l.damages?.length" class="dmg-pill">⚔ {{ l.totalDamage }} 構成 {{ expandedDamageLogs.has(`${g.key}-${i}`) ? '▴' : '▾' }}</span>
            <div v-for="(t, k) in l.targets ?? []" :key="k" class="sub">{{ t.text }}</div>
            <div v-if="l.damages?.length && expandedDamageLogs.has(`${g.key}-${i}`)" class="dmg-inline-box" @click.stop>
              <div v-for="(dg, gi) in l.damages" :key="gi" class="dmg-group">
                <div v-if="l.damages.length > 1" class="dmg-target-hd">
                  <span>目標：{{ dg.targetName }}</span>
                  <strong>{{ dg.total }} 點</strong>
                </div>
                <div v-for="(bd, bi) in dg.items" :key="bi" class="dmg-item">
                  <div class="dmg-item-top">
                    <span class="dmg-src">
                      <i v-if="bd.category" class="dmg-gem" :class="`cat-${bd.category}`" />
                      <b>{{ bd.source }}</b>
                      <span class="dmg-elem">{{ bd.element }}</span>
                      <span v-if="bd.crit" class="dmg-crit">★ 暴擊</span>
                    </span>
                    <strong class="dmg-final">= {{ bd.finalAmount }}</strong>
                  </div>
                  <div class="dmg-step">
                    <span class="step-k">基礎</span>
                    <span class="step-v">
                      {{ formatDamageDice(bd) }}
                      <template v-for="(ap, ai) in bd.addParts" :key="ai">
                        {{ ap.value >= 0 ? ` + ${ap.label} ${ap.value}` : ` - ${ap.label} ${Math.abs(ap.value)}` }}
                      </template>
                      = <b>{{ bd.baseTotal }}</b>
                    </span>
                  </div>
                  <div v-if="bd.multParts.length" class="dmg-step">
                    <span class="step-k">倍率</span>
                    <span class="step-v">
                      <span v-for="(mp, mi) in bd.multParts" :key="mi" class="mult-chip" :class="{ pos: mp.mult > 1, neg: mp.mult < 1 }">
                        {{ mp.label }} ×{{ mp.mult }}
                      </span>
                      → <b>{{ bd.afterMult }}</b>
                    </span>
                  </div>
                  <div v-if="bd.cutParts.length || bd.ignoredPhysicalDr" class="dmg-step">
                    <span class="step-k">減傷</span>
                    <span class="step-v">
                      <span v-if="bd.ignoredPhysicalDr" class="cut-chip ignore">無視物理減傷</span>
                      <span v-for="(cp, ci) in bd.cutParts" :key="ci" class="cut-chip" :class="{ more: cp.value > 0 }">
                        {{ cp.label }} {{ cp.value > 0 ? `+${cp.value}` : cp.value }}
                      </span>
                      → <b>{{ bd.finalAmount }}</b>
                    </span>
                  </div>
                </div>
              </div>
            </div>
            <div v-else-if="l.detail && !l.damages?.length" class="muted detail">{{ l.detail }}</div>
            <div v-if="!l.damages?.length && l.roll && mobileRolls.has(`${g.key}-${i}`)" class="detail roll">{{ l.roll }}</div>
          </div>
        </div>
        <div v-if="played === 0" class="muted">戰鬥開始。</div>
      </div>
    </BottomSheet>
    <BottomSheet :open="menuOpen" title="選單" @close="menuOpen = false">
      <div class="m-menu-list">
        <button @click="toggleMobile3dMode(); menuOpen = false"><GameIcon name="d20" :size="18" />{{ mobile3dMode ? '切換為平面 2D 戰場' : '切換為 3D 立體戰典' }}</button>
        <button v-if="mobile3dActive" @click="menuOpen = false; rosterSheetOpen = true"><GameIcon name="users" :size="18" />查看戰場隊伍與敵人</button>
        <button @click="pickMenu('log')"><GameIcon name="scroll" :size="18" />戰鬥紀錄</button>
        <button @click="pickMenu('party')"><GameIcon name="users" :size="18" />隊伍</button>
        <button @click="pickMenu('settings')"><GameIcon name="settings" :size="18" />設定</button>
      </div>
    </BottomSheet>
  </div>
</template>

<style scoped>
/* Floating controls are never transformed with the physical board. */
.combat-desk.tabletop-hud {
  height: 100%;
  min-height: 0;
  overflow: visible;
  pointer-events: none;
}
.tabletop-hud .desk-main { overflow: visible; }
.tabletop-hud .desk-field {
  flex: none;
  overflow: visible;
  pointer-events: auto;
}
.tabletop-hud .desk-actions {
  margin-top: auto;
  max-height: min(46vh, 420px);
  overflow: hidden;
  pointer-events: auto;
}
.tabletop-hud .desk-side { pointer-events: auto; }
.tabletop-hud .panel {
  background: linear-gradient(145deg, rgba(30, 25, 22, .96), rgba(15, 17, 21, .94));
  border: 1px solid #bc975c88;
  border-radius: 8px;
  box-shadow: 0 6px 22px #0008, inset 0 1px 0 #ffefcd18;
}
.tabletop-hud .pick-hint { font-size: 11px; }
.tabletop-hud .field-head { flex-wrap: wrap; }
/* ── 桌面一屏全覽零捲動戰棋佈局 ── */
.combat-desk {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 336px;
  gap: 10px;
  height: calc(100vh - 120px);
  min-height: 520px;
  overflow: hidden;
  align-items: stretch;
}
.desk-main {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  gap: 6px;
  overflow: hidden;
}
.desk-field {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin: 0;
  padding: 8px 10px;
  overflow: hidden;
}
.desk-actions {
  flex: none;
  margin: 0;
  padding: 8px 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-height: 0;
}
.act-top {
  justify-content: space-between;
  align-items: center;
  flex-wrap: nowrap;
}
.desk-side {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  gap: 8px;
  overflow: hidden;
}
.side-roster {
  flex: 0 1 48%;
  min-height: 150px;
  margin: 0;
  padding: 8px 10px;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.roster-sec { display: grid; gap: 4px; }
.side-cards {
  grid-template-columns: 1fr;
  gap: 5px;
}
.desk-log {
  flex: 1 1 52%;
  min-height: 150px;
  margin: 0;
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.desk-log .log {
  flex: 1;
  min-height: 0;
  max-height: none;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
}

@media (max-width: 1120px) {
  .combat-desk {
    grid-template-columns: minmax(0, 1fr) 280px;
  }
}

.field-head { flex: none; justify-content: space-between; flex-wrap: nowrap; align-items: center; }
.field-head h2 { margin: 0; font-size: 1rem; }
.pick-hint { margin-left: auto; margin-right: 8px; color: var(--gold-hi); font-size: var(--fs-sm); }
.sides { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-top: 6px; }
.title { display: flex; align-items: center; gap: 6px; }
.title :deep(.game-icon) { color: var(--accent); }
.side { margin: 0 0 6px; }
.side.foe, .side.foe :deep(.game-icon) { color: var(--danger); }
.round { color: var(--gold-hi); border-color: var(--gold-lo); }
.speed-toggle {
  display: inline-flex;
  border: 1px solid #d4a65666;
  border-radius: 4px;
  overflow: hidden;
  background: #14100d;
}
.speed-toggle button {
  border: none;
  border-radius: 0;
  padding: 2px 8px;
  background: transparent;
  color: var(--muted);
  font-size: 12px;
}
.speed-toggle button.on {
  background: #3b2d18;
  color: #ffe28a;
  font-weight: 700;
  box-shadow: inset 0 0 0 1px #e2b45c77;
}
.dice-anim-btn {
  padding: 2px 8px;
  font-size: 12px;
  border: 1px solid #d4a65666;
  background: #1c1610;
  color: #f4d58d;
}
.dice-anim-btn.off {
  border-color: #ffffff2a;
  background: #141214;
  color: var(--muted);
}
.dice-skin-btn {
  position: relative;
  padding: 2px 9px;
  font-size: 12px;
  border: 1px solid #e6b85c88;
  background: linear-gradient(180deg, #2a1d10, #19120b);
  color: #ffe39a;
  font-weight: 700;
}
.dice-skin-btn:hover {
  border-color: #f4ca72;
  color: #fff6d6;
}
.dice-new-dot {
  position: absolute;
  top: -3px;
  right: -3px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #ff5638;
  border: 1px solid #ffe8a8;
  box-shadow: 0 0 6px #ff6e48;
}
.auto-battle-btn {
  padding: 2px 9px;
  font-size: 12px;
  border: 1px solid #d4a65666;
  background: #1a1510;
  color: #e6d5b8;
  font-weight: 700;
  transition: border-color 0.15s ease, background 0.15s ease, box-shadow 0.15s ease;
}
.auto-battle-btn.on {
  border-color: #6ee78e;
  background: linear-gradient(180deg, #1b4d2a, #11341c);
  color: #e2ffea;
  box-shadow: 0 0 10px rgba(84, 224, 124, 0.45), inset 0 0 0 1px rgba(136, 255, 166, 0.35);
}
.speed-m { padding: 2px 7px; font-size: 12px; }
.ap-left strong { color: var(--gold-hi); }
/* 精簡卡片：名字列、HP／AP／法術環、仇恨與狀態 */
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 6px; }
.fighter {
  border: 1px solid #ffffff14; border-radius: 3px; padding: 5px 8px; background: #0004; display: grid; gap: 3px; align-content: start;
  transition: border-color 0.15s, box-shadow 0.15s, opacity 0.15s; min-width: 0;
}
.fighter.current { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent), 0 0 10px #f0d08333; animation: breathe 2.4s ease-in-out infinite; }
/* 輪到誰：金框慢慢呼吸 */
@keyframes breathe { 50% { box-shadow: 0 0 0 1px var(--gold-hi), 0 0 16px #f0d08366; } }
:global(html[data-fx='lite']) .fighter.current { animation: none; }
/* 新加上的狀態標籤彈出來 */
.l3 .tag.buff, .l3 .tag.debuff { animation: tag-pop 0.3s steps(4, end); }
@keyframes tag-pop { from { transform: scale(0.4); opacity: 0; } 60% { transform: scale(1.2); opacity: 1; } }
/* 戰敗：整個戰場慢慢變灰變暗 */
.field { transition: filter 1.4s ease; }
.field.lost { filter: grayscale(0.85) brightness(0.7); }
.fighter.dying {
  border-color: #ef4444;
  background: linear-gradient(180deg, rgba(112, 16, 20, 0.56), rgba(34, 8, 10, 0.72));
  box-shadow: 0 0 0 1px rgba(239, 68, 68, 0.65), 0 0 12px rgba(220, 38, 38, 0.45);
}
.fighter .dying-tag {
  background: #c92424;
  color: #fff4dd;
  border-color: #ff8585;
  font-weight: 800;
}
.fighter .num.neg { color: #ff6b6b; font-weight: 700; }
.fighter.down { opacity: 0.4; filter: grayscale(0.7); transform: translateY(3px); transition: opacity 0.5s, filter 0.5s, transform 0.5s steps(4, end), border-color 0.15s, box-shadow 0.15s; }
/* 敵人倒下：碎片散開後卡片才淡掉 */
.side.foe + .cards .fighter.down:not(.fled) { transition-delay: 0.25s; }
.fighter.fled { transform: translateX(14px); opacity: 0.25; filter: none; }
.side.foe + .cards .fighter.fled { transform: translateX(-14px); }
.fighter.dim { opacity: 0.35; }
/* 以 BOSS 出場的怪物：金色邊框 */
.fighter.headliner {
  border: 2px solid #e2b04a; padding: 4px 7px;
  background: linear-gradient(180deg, #e2b04a1f, #0004 60%);
  box-shadow: 0 0 0 1px #6d5128, 0 0 12px #f0d08355, inset 0 0 0 1px #f0d08333;
}
.fighter.headliner.current { box-shadow: 0 0 0 1px var(--accent), 0 0 16px #f0d083aa; }
.fighter.headliner .fname { color: var(--gold-hi); }
.crown { display: inline-flex; color: var(--gold-hi); flex: none; }
.fighter.targetable { cursor: pointer; border-color: var(--gold-hi); border-style: dashed; box-shadow: 0 0 8px #f0d08355; opacity: 1; }
.fighter.targetable:hover { box-shadow: 0 0 0 1px var(--gold-hi), 0 0 14px #f0d08399; }
.l1, .l2 { display: flex; align-items: center; gap: 6px; min-width: 0; }
.l1 .fname { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.l1 .foe-name { display: flex; align-items: center; }
.foe-name .marquee { flex: 1 1 auto; }
.l1 > .small { white-space: nowrap; }
.state { margin-left: auto; padding: 0 5px; }
.l3 { display: flex; flex-wrap: wrap; gap: 3px; align-items: center; min-height: 0; }
.l3:empty { display: none; }
.l3 .tag, .l2 .tag { margin: 0; }
.hpbar { flex: 1; display: flex; align-items: center; gap: 6px; min-width: 70px; }
.hpbar .bar { flex: 1; height: 8px; }
/* 慾望條：粉紅色，比 HP 條細 */
.l2.lust .bar { height: 5px; }
.bar.lust > span { background: linear-gradient(180deg, #ff9ccb, #e0508f 50%, #9a2a5c); }
.l2.stam-row { gap: 5px; }
.l2.stam-row .stamina-label { font-size: var(--fs-xs); color: var(--muted); white-space: nowrap; }
.l2.stam-row .bar { flex: 1; height: 5px; }
/* HP 殘影：白色的一段先留著，再慢慢追上真實值 */
.bar > span.ghost { position: absolute; left: 0; top: 0; background: #fff6e0cc; transition: width 0.45s ease-out 0.35s; }
.bar > span.ghost::after { display: none; }
.bar > span.fill { transition: width 0.12s steps(3, end); }
.num { font-size: var(--fs-xs); color: var(--muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
.ap { flex: none; }
.pips { display: inline-flex; gap: 2px; }
.ap-num { align-items: center; gap: 3px; font-size: var(--fs-xs); color: var(--accent); font-variant-numeric: tabular-nums; white-space: nowrap; }
.pips i { width: 8px; height: 8px; border-radius: 50%; border: 1px solid var(--accent); display: inline-block; }
.pips i.on { background: var(--accent); }
.slots { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: block; }
.tag.buff { border-color: var(--good); color: var(--good); }
.tag.debuff, .tag.bad { border-color: var(--danger); color: var(--danger); }
.tag.weak { border-color: var(--good); color: var(--good); }
.tag.resist { border-color: var(--muted); }
.tag.immune { border-color: var(--danger); color: var(--danger); }
.threat { display: inline-flex; gap: 4px; align-items: center; }
.threat .bar { width: 40px; height: 4px; background: var(--border); border: none; box-shadow: none; border-radius: 2px; overflow: hidden; }
.threat .bar i { display: block; height: 100%; background: var(--danger); }
.trait { border-color: var(--accent-2); color: var(--accent-2); }
.foe-name { display: inline-flex; align-items: center; gap: 4px; }

/* 戰鬥紀錄：依回合分組，自己捲動 */
.log-panel h3 { margin: 0 0 4px; }
.log { max-height: 190px; overflow-y: auto; display: grid; gap: 0; padding-left: 8px; border-left: 2px solid #c8483a66; }
.round-head { margin: 4px 0 2px; font-size: var(--fs-xs); font-weight: normal; color: var(--accent-2); letter-spacing: 0.1em; }
.round-group:first-child .round-head { margin-top: 0; }
.line { padding: 2px 0 2px 6px; border-bottom: 1px dotted #ffffff10; }
.line.ff-line {
  background: rgba(196, 56, 28, 0.22);
  border-left: 3px solid #ff7b3b;
  padding: 3px 6px;
  border-radius: 3px;
  color: #ffe7cc;
}
.line.ff-dodged {
  border-left: 2px solid #59c97a88;
  padding-left: 6px;
}
.ff-log-badge {
  display: inline-block;
  margin-right: 5px;
  padding: 0 5px;
  border-radius: 3px;
  background: #c4361d;
  border: 1px solid #ff9452;
  color: #fff3d6;
  font-size: 10.5px;
  font-weight: 800;
  vertical-align: 1px;
}
.ff-log-badge.safe {
  background: #1b4a2b;
  border-color: #63d985;
  color: #c8ffd8;
}
.flank-log-badge {
  display: inline-block;
  margin-right: 5px;
  padding: 0 5px;
  border-radius: 3px;
  font-size: 10.5px;
  font-weight: 800;
  vertical-align: 1px;
}
.flank-log-badge.side {
  background: #473212;
  border: 1px solid #f0b24a;
  color: #ffe299;
}
.flank-log-badge.back {
  background: #4a1a42;
  border: 1px solid #e06be0;
  color: #ffd4ff;
}
.join-log-badge {
  display: inline-block;
  margin-right: 5px;
  padding: 0 5px;
  border-radius: 3px;
  background: #144023;
  border: 1px solid #58db83;
  color: #ceffe0;
  font-size: 10.5px;
  font-weight: 800;
  vertical-align: 1px;
}
.line.join-line {
  background: rgba(34, 130, 68, 0.2);
  border-left: 3px solid #52db80;
  padding: 3px 6px;
  border-radius: 3px;
  color: #dcffe6;
}
.stamina-log-badge {
  display: inline-block;
  margin-right: 5px;
  padding: 0 5px;
  border-radius: 3px;
  background: #173d28;
  border: 1px solid #63cf8b;
  color: #d6ffe5;
  font-size: 10.5px;
  font-weight: 800;
  vertical-align: 1px;
}
.line.stamina-line {
  background: rgba(38, 128, 72, 0.16);
  border-left: 3px solid #63cf8b;
  padding: 3px 6px;
  border-radius: 3px;
  color: #dcffe8;
}
.fighter.ally-auto {
  border-color: #4bd177aa;
  background: linear-gradient(180deg, rgba(22, 74, 42, 0.42), rgba(0, 0, 0, 0.28));
}
.ally-tag {
  padding: 0 5px;
  border-radius: 3px;
  background: #164527;
  border: 1px solid #52d97d;
  color: #ccffdc;
  font-size: 10px;
  font-weight: 800;
}
.skip-pill {
  padding: 2px 8px;
  border-color: #ffd25e;
  background: linear-gradient(180deg, #4e3711, #2e2009);
  color: #ffe899;
  font-weight: 800;
}
.mvp-box { display: grid; gap: 8px; }
.mvp-head { justify-content: space-between; align-items: center; }
.mvp-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.mvp-item {
  flex: 1 1 140px;
  display: grid;
  gap: 2px;
  padding: 5px 8px;
  border-radius: 4px;
  background: #17130f;
  border: 1px solid #ffffff1a;
}
.mvp-item.gold {
  border-color: #e6b856;
  background: linear-gradient(180deg, #332610, #1c150a);
}
.mvp-item.warn {
  border-color: #e66b42;
  background: linear-gradient(180deg, #381710, #1f0d09);
}
.mvp-item .ml { font-size: 11px; color: var(--muted); }
.mvp-item strong { color: var(--gold-hi); font-size: 12.5px; }
.line.rolled { cursor: help; }
.line[title] { cursor: help; }
.line.has-damage { cursor: pointer; transition: background 0.14s ease; }
.line.has-damage:hover { background: rgba(218, 162, 74, 0.12); border-radius: 4px; }
.line.dmg-open { background: rgba(218, 162, 74, 0.10); border-radius: 4px; }
.log-head-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.log-head-row > span:first-child {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.log-dmg-tip {
  font-size: 10.5px;
  font-weight: 500;
  color: rgba(236, 206, 146, 0.72);
  letter-spacing: 0.02em;
}
.dmg-pill {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  margin-left: 5px;
  padding: 0 6px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 700;
  color: #ffe3b0;
  background: rgba(138, 28, 30, 0.56);
  border: 1px solid rgba(235, 166, 92, 0.55);
  vertical-align: 1px;
  white-space: nowrap;
}
.dmg-pill.mini {
  font-size: 10px;
  padding: 0 5px;
}
.sub-has-dmg {
  cursor: pointer;
}
.sub-has-dmg:hover {
  color: #ffe8be;
}
.dmg-inline-box {
  margin: 5px 0 4px;
  padding: 7px 8px;
  border-radius: 6px;
  background: rgba(16, 12, 9, 0.86);
  border: 1px solid rgba(214, 168, 92, 0.36);
  display: grid;
  gap: 6px;
  cursor: default;
}
.dmg-group {
  display: grid;
  gap: 5px;
}
.dmg-target-hd {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 11px;
  color: #e6cb96;
  padding-bottom: 2px;
  border-bottom: 1px dashed rgba(214, 168, 92, 0.25);
}
.dmg-item {
  display: grid;
  gap: 3px;
  padding: 5px 7px;
  border-radius: 5px;
  background: rgba(34, 24, 17, 0.72);
  border: 1px solid rgba(214, 168, 92, 0.2);
}
.dmg-item-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.dmg-src {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
  font-size: 11.5px;
  color: #fff2d6;
}
.dmg-gem {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex: none;
}
.dmg-gem.cat-weapon {
  background: radial-gradient(circle at 35% 30%, #e6454e, #7a0f18 78%);
  border: 1px solid #ecc06c;
}
.dmg-gem.cat-ability {
  background: radial-gradient(circle at 35% 30%, #443930, #0d0907 78%);
  border: 1px solid #dfb159;
}
.dmg-gem.cat-bonus {
  background: radial-gradient(circle at 35% 30%, #ffffff, #d3dfee 82%);
  border: 1px solid #5d769b;
}
.dmg-elem {
  font-size: 10px;
  padding: 0 5px;
  border-radius: 3px;
  background: rgba(255, 255, 255, 0.08);
  color: #e8cfa0;
}
.dmg-cat {
  font-size: 10px;
  color: rgba(216, 198, 168, 0.78);
}
.dmg-crit {
  font-size: 10px;
  font-weight: 800;
  color: #ffd66b;
}
.dmg-final {
  font-size: 13px;
  font-weight: 800;
  color: #ff9c78;
  white-space: nowrap;
}
.dmg-step {
  display: flex;
  align-items: baseline;
  gap: 6px;
  font-size: 11px;
  line-height: 1.45;
  color: #dfd2bc;
}
.step-k {
  flex: none;
  font-size: 10px;
  font-weight: 700;
  padding: 0 4px;
  border-radius: 3px;
  background: rgba(214, 168, 92, 0.16);
  color: #e9c985;
}
.step-v {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
}
.step-v b {
  color: #fff3d4;
}
.mult-chip {
  padding: 0 5px;
  border-radius: 3px;
  font-size: 10.5px;
  font-weight: 700;
  background: rgba(255, 255, 255, 0.08);
  color: #f0dec0;
}
.mult-chip.pos {
  background: rgba(196, 128, 30, 0.28);
  border: 1px solid rgba(246, 194, 96, 0.45);
  color: #ffe299;
}
.mult-chip.neg {
  background: rgba(74, 112, 168, 0.28);
  border: 1px solid rgba(132, 176, 232, 0.42);
  color: #cde3ff;
}
.cut-chip {
  padding: 0 5px;
  border-radius: 3px;
  font-size: 10.5px;
  font-weight: 700;
  background: rgba(96, 124, 164, 0.24);
  border: 1px solid rgba(146, 176, 214, 0.36);
  color: #d6e7ff;
}
.cut-chip.ignore {
  background: rgba(186, 128, 28, 0.28);
  border-color: rgba(244, 198, 92, 0.55);
  color: #ffe6a2;
}
.cut-chip.more {
  background: rgba(176, 42, 42, 0.3);
  border-color: rgba(240, 112, 112, 0.48);
  color: #ffc8c8;
}
.dmg-float-card {
  position: fixed;
  z-index: 280;
  width: 332px;
  max-width: calc(100vw - 360px);
  padding: 10px 12px;
  border-radius: 9px;
  background: linear-gradient(180deg, rgba(26, 19, 14, 0.97), rgba(16, 11, 8, 0.98));
  border: 1.5px solid rgba(218, 172, 92, 0.72);
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.78), inset 0 1px 0 rgba(255, 236, 184, 0.18);
  pointer-events: none;
  display: grid;
  gap: 7px;
}
.dmg-float-hd {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 5px;
  border-bottom: 1px solid rgba(218, 172, 92, 0.32);
  font-size: 12.5px;
  font-weight: 800;
  color: #f3d28b;
  letter-spacing: 0.04em;
}
.dmg-float-sum {
  font-size: 13.5px;
  color: #ff9c78;
}
/* 命中骰與攻擊骰兩段：上面命中、下面傷害，各自標清楚 */
.dmg-roll {
  display: grid;
  gap: 3px;
  margin-top: -2px;
  padding: 6px 8px;
  border-radius: 7px;
  background: rgba(88, 148, 214, 0.12);
  border: 1px solid rgba(120, 176, 235, 0.38);
}
.dmg-roll-k { font-size: 11.5px; font-weight: 800; color: #9ecbff; letter-spacing: 0.03em; }
.dmg-roll-hint { font-weight: 500; color: rgba(158, 203, 255, 0.7); font-size: 10.5px; }
.dmg-roll-v {
  font-size: 11.5px;
  line-height: 1.5;
  color: #dbe9f8;
  white-space: pre-wrap;
  word-break: break-word;
}
.dmg-atk-hd {
  display: flex;
  align-items: baseline;
  gap: 5px;
  font-size: 11.5px;
  font-weight: 800;
  color: #ffb08a;
  letter-spacing: 0.03em;
}
.dmg-atk-hint { font-weight: 500; font-size: 10.5px; color: rgba(255, 176, 138, 0.7); }
.dmg-roll-k + .dmg-roll-v { margin-top: 1px; }
.dmg-float-foot {
  font-size: 10.5px;
  color: rgba(216, 196, 162, 0.65);
  text-align: right;
}
.line .sub { padding-left: 1.2em; color: var(--muted); }
/* 擲骰：d20 翻滾 0.3 秒，接著那一行的字才出來 */
.line .die { display: inline-flex; vertical-align: -2px; margin-right: 3px; color: var(--accent); animation: die-roll 0.3s steps(6, end); }
.line:has(.die) { animation: line-in 0.3s steps(1, end); }
@keyframes die-roll { from { transform: rotate(-360deg) scale(1.4); } }
@keyframes line-in { from { color: transparent; } }
.round-group:last-child .line:last-child { color: var(--text); border-bottom: none; }

/* 桌面行動面板緊湊駐底於戰場下方（不再 sticky 蓋住戰棋格！） */
.actions { margin-bottom: 0; background-color: var(--bg); }
.actions h3 { margin: 0; font-size: 0.92rem; }
.basics { margin: 2px 0; gap: 5px; }
.desk-actions .basics button { padding: 4px 9px; font-size: 12.5px; }
/* 結束回合按鈕：電腦端與手機端均適度加大；本回合行動耗盡時亮起暖金呼吸高光 */
.desk-actions .basics button.end-turn-btn {
  padding: 6px 18px;
  min-height: 34px;
  font-size: 14px;
  font-weight: 800;
  letter-spacing: 0.06em;
  border-color: rgba(226, 180, 92, 0.72);
  background: linear-gradient(180deg, rgba(64, 46, 24, 0.94), rgba(38, 26, 14, 0.96));
  color: #fce8b8;
}
.desk-actions .basics button.end-turn-btn:hover {
  border-color: #ffe08c;
  background: linear-gradient(180deg, rgba(88, 62, 28, 0.96), rgba(52, 35, 16, 0.98));
  color: #fff6dc;
}
button.end-turn-btn.end-turn-ready,
.desk-actions .basics button.end-turn-btn.end-turn-ready,
.actions.m button.end-turn-btn.end-turn-ready {
  border-color: #fff0ad;
  background: linear-gradient(180deg, #f8cf68, #cf891e);
  color: #1e1105;
  text-shadow: 0 1px 0 rgba(255, 244, 200, 0.45);
  box-shadow: 0 0 12px rgba(255, 212, 92, 0.75), 0 0 24px rgba(238, 164, 40, 0.45);
  animation: end-turn-pulse 1.35s ease-in-out infinite;
}
@keyframes end-turn-pulse {
  0%, 100% {
    box-shadow: 0 0 10px rgba(255, 212, 92, 0.65), 0 0 20px rgba(238, 164, 40, 0.35);
    filter: brightness(1);
  }
  50% {
    box-shadow: 0 0 18px rgba(255, 232, 138, 0.96), 0 0 32px rgba(255, 184, 52, 0.68);
    filter: brightness(1.1);
  }
}
/* 自願戰敗：「不幸／主動」和「戰敗」連成一顆按鈕 */
.surrender { display: inline-flex; margin-left: auto; }
.surrender > button { margin: 0; }
.surrender .mode { border-top-right-radius: 0; border-bottom-right-radius: 0; border-right-width: 0; min-width: 3.2em; color: var(--muted); }
.surrender .mode.on { color: var(--accent); }
.surrender .go { position: relative; overflow: hidden; border-top-left-radius: 0; border-bottom-left-radius: 0; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; touch-action: none; }
/* 長按的進度：按住時從左填到右，放開就退回 */
.surrender .go .fill { position: absolute; inset: 0; background: currentColor; opacity: 0.25; transform: scaleX(0); transform-origin: left; pointer-events: none; }
.surrender .go.holding .fill { transform: scaleX(1); transition: transform var(--hold) linear; }
.cats { margin: 0; }
@media (max-width: 768px), (max-height: 500px) and (pointer: coarse) { .cats { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; -webkit-overflow-scrolling: touch; } .cats :deep(button) { flex: none; white-space: nowrap; } }
.groups { flex: 1 1 auto; min-height: 0; max-height: min(28vh, 250px); overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; display: grid; gap: 6px; align-content: start; padding-right: 4px; padding-bottom: 2px; }
.group { min-width: 0; }
.group:not(.items) { display: grid; grid-template-columns: 44px minmax(0, 1fr); align-items: start; gap: 4px 8px; }
.group:not(.items) h4 { margin: 0; padding: 5px 4px; justify-content: center; text-align: center; border-radius: 4px; background: rgba(212, 166, 86, 0.11); border: 1px solid rgba(212, 166, 86, 0.28); color: var(--accent); font-weight: 700; font-size: 11.5px; line-height: 1.25; }
.cat-row { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; }
.cat-row .cats { flex: 0 1 auto; min-width: 0; }
.show-hidden { padding: 2px 9px; margin: 0; }
.group.items summary { cursor: pointer; margin: 2px 0; color: var(--accent-2); display: flex; align-items: center; gap: 4px; }
.group.items .cnt { color: var(--muted); }
.group.items summary::-webkit-details-marker { display: none; }
.group.items .caret { width: 0.8em; display: inline-block; }
/* 角色詳情隱藏、臨時顯示出來的能力：虛線邊框（和角色詳情的能力卡一樣） */
.ability.veiled { border-style: dashed; opacity: 0.85; }
.item-group { display: grid; gap: 2px; margin-bottom: 4px; }
.item-group .ig-name { font-size: var(--fs-xs); }
.group .row { gap: 5px; flex-wrap: wrap; }
.group h4 { margin: 2px 0; font-weight: normal; color: var(--accent-2); display: flex; align-items: center; gap: 4px; font-size: 11px; }
/* 技能與道具按鈕緊湊兩行高：不能用的原因放在滑鼠提示 */
.upcast { gap: 4px; align-items: center; margin: 0; flex-wrap: wrap; }
.upcast button.on { color: var(--accent); border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
.m-upcast { padding: 4px 2px 6px; }
.ability { display: inline-grid; grid-template-rows: auto auto; text-align: left; line-height: 1.28; min-width: 118px; max-width: 196px; padding: 4px 8px; font-size: 12px; }
.ability .an { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ability .sub2 { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
@media (max-width: 768px), (max-height: 500px) and (pointer: coarse) {
  .sides { grid-template-columns: 1fr; }
}

/* ── 手機版（MobileGame 裡：上方列、可捲動的戰場、固定在下面的行動區） */
.m-top {
  flex: none; display: flex; align-items: center; gap: 8px; padding: 6px 12px; min-height: 40px; box-sizing: border-box;
  background: linear-gradient(180deg, #2a1712, #1d1210); border-bottom: 1px solid #7a2f22;
}
.m-top .scene { flex: 1; min-width: 0; display: inline-flex; align-items: center; gap: 6px; font-weight: 800; color: var(--gold-hi); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.m-top .scene :deep(.game-icon) { color: var(--danger); }
.m-top .m-menu { width: 36px; height: 34px; padding: 0; display: grid; place-items: center; border: none; }
.field.m { padding: 8px 10px; margin: 0; }
/* 敵人貼在行動區上方（拇指好點），多出來的空白留在我方下面 */
.field.m .sides { display: flex; flex-direction: column; gap: 8px; margin-top: 0; min-height: 100%; }
.field.m .ticker { margin-top: auto; }
.field.m .side { font-size: var(--fs-xs); letter-spacing: 0.12em; }
.field.m .cards { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.field.m .fighter { padding: 5px 7px; cursor: pointer; -webkit-touch-callout: none; user-select: none; }
.field.m .hpbar { min-width: 0; }
/* 卡片上只留生命、慾望、行動點與狀態；武器屬性、法術環、仇恨、抗性、特性在長按（點一下）的詳情裡 */
.field.m .l2 > .tag, .field.m .l2.slots { display: none; }
.ticker {
  display: flex; align-items: center; gap: 8px; width: 100%; padding: 6px 10px; text-align: left; box-sizing: border-box;
  background: #1a1410; border: 1px solid var(--border); border-radius: var(--radius); box-shadow: none; font-size: var(--fs-sm);
}
.ticker .lines { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.ticker .lines span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted); }
.ticker .lines span:last-child { color: var(--text); }
.ticker .all { flex: none; font-size: var(--fs-xs); color: var(--accent); }
.actions.m { position: static; margin: 0; padding: 4px 7px 6px; box-shadow: none; border-left: none; border-right: none; border-radius: 0; }
.actions.m .end-turn {
  margin-left: auto;
  min-height: 28px;
  padding: 3px 14px;
  font-size: 12.5px;
  font-weight: 800;
  letter-spacing: 0.04em;
  line-height: 1.2;
  border-color: rgba(226, 180, 92, 0.72);
  background: linear-gradient(180deg, rgba(64, 46, 24, 0.94), rgba(38, 26, 14, 0.96));
  color: #fce8b8;
}
.actions.m .row { flex-wrap: nowrap; gap: 4px; }
.actions.m .m-act-head { min-height: 22px; }
.actions.m .m-act-name { font-size: 0.78rem; margin: 0; white-space: nowrap; }
.actions.m .m-act-tags .tag { padding: 0 5px; font-size: 10.5px; line-height: 18px; }
.actions.m .targets { overflow-x: auto; padding-bottom: 2px; }
.actions.m .targets button { flex: none; }
.actions.m .basics { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 3px; margin: 2px 0; }
.actions.m .surrender { display: flex; min-width: 0; margin-left: 0; }
.actions.m .surrender > button { flex: 1; min-width: 0; min-height: 24px; height: 24px; padding: 0 2px; font-size: 10px; line-height: 1; }
.actions.m .basics button { min-height: 24px; height: 24px; padding: 0 4px; font-size: 11px; line-height: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: inline-flex; align-items: center; justify-content: center; gap: 2px; }
.actions.m .basics .ap-n { font-size: 9.5px; opacity: 0.85; }
.actions.m .m-cat-row { margin: 0; gap: 4px; }
.actions.m .m-cat-row :deep(button) { min-height: 20px; padding: 1px 6px; font-size: 10.5px; line-height: 1.2; }
.m-skills :deep(.st-bar) { margin-bottom: 3px; gap: 3px; }
.m-skills :deep(.st-bar button) { min-height: 22px; padding: 1px 7px; font-size: 11px; }
.m-grid .m-ig { grid-column: 1 / -1; font-size: 10px; margin-top: 1px; }
.m-skills .cnt { margin-left: 2px; font-size: 10px; color: var(--muted); }
.m-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 3px; max-height: none; overflow-y: auto; overscroll-behavior: contain; }
.m-grid .ability { min-width: 0; max-width: none; min-height: 30px; padding: 2px 4px; font-size: 11px; line-height: 1.15; gap: 1px; -webkit-touch-callout: none; user-select: none; }
.m-grid .ability .an { gap: 2px; font-size: 11px; font-weight: 700; }
.m-grid .ability .sub2 { font-size: 9.5px; line-height: 1.1; }
.m-grid .ability.off { opacity: 0.45; }
.m-grid .ability.lewd .an { color: #ff9ccb; }
.m-info { margin: 0; display: grid; grid-template-columns: auto 1fr; gap: 6px 12px; font-size: var(--fs-sm); line-height: 1.6; }
.m-info p { grid-column: 1 / -1; margin: 0; }
.m-info dl { grid-column: 1 / -1; display: grid; grid-template-columns: auto 1fr; gap: 6px 12px; margin: 0; }
.m-info dt { color: var(--muted); }
.m-info dd { margin: 0; min-width: 0; }
.m-info .bad { color: var(--danger); }
.m-log .round-head { margin: 8px 0 2px; color: var(--accent); font-size: var(--fs-xs); letter-spacing: 0.12em; }
.m-log .line { padding: 2px 0; }
.m-log .sub { padding-left: 1em; color: var(--muted); }
.m-log .detail { font-size: var(--fs-xs); padding-left: 1em; }
.m-log .detail.roll { color: var(--accent); }
.m-menu-list { display: grid; gap: 6px; }
.m-menu-list button { display: flex; align-items: center; gap: 8px; min-height: 46px; justify-content: flex-start; }
.tag.passive { border-color: var(--accent); color: var(--accent); }
.tag.passive.p-ready { background: rgba(240, 208, 131, 0.16); color: var(--gold-hi, var(--accent)); font-weight: 700; }
.tag.passive.p-charge { background: rgba(125, 196, 255, 0.12); border-color: #7dc4ff; color: #b7dfff; }
.tag.passive.p-subclass { background: rgba(217, 165, 74, 0.22); border-color: #d9a54a; color: #f6dc96; font-weight: 700; }
.tag.sub-crest {
  max-width: 6.5em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  background: rgba(217, 165, 74, 0.18); border-color: #d9a54a; color: #f6dc96; font-weight: 700;
}
.sub-ms-info { margin-top: 3px; color: #f2d58b; }

/* 手機端 3D 戰典與平面雙模式容器 */
.m-combat-shell { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; position: relative; }
.m-flat-dice-host { position: fixed; inset: 0; pointer-events: none; z-index: 60; overflow: hidden; }
.m-combat-body { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.view-mode-m { padding: 2px 8px; min-height: 28px; font-size: var(--fs-xs); font-weight: 700; white-space: nowrap; }
.view-mode-m.on { border-color: var(--gold-hi); background: linear-gradient(180deg, #b87e2d, #7e4f16); color: #fff8e2; }
.field.m.stage-3d {
  padding: 0; overflow: hidden; position: relative; background: #0e0906; border-radius: 0; border: none;
  display: flex; flex-direction: column;
}
.field.m.stage-3d :deep(.tactical-wrap.tabletop-surface:not(.projected-ground)) {
  flex: none; margin: 0; gap: 3px; padding: 4px 6px; background: rgba(16, 11, 8, 0.94); border-bottom: 1px solid rgba(208, 166, 86, 0.3);
}
.field.m.stage-3d :deep(.tac-status) {
  flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; white-space: nowrap; gap: 4px;
}
.field.m.stage-3d :deep(.tac-status::-webkit-scrollbar) { display: none; }
.field.m :deep(.deploy-banner),
.field.m.stage-3d :deep(.deploy-banner) {
  padding: 4px 8px; gap: 4px 8px; flex-wrap: nowrap; align-items: center;
}
.field.m :deep(.deploy-banner .deploy-text),
.field.m.stage-3d :deep(.deploy-banner .deploy-text) {
  min-width: 0; font-size: 11px; line-height: 1.3;
}
.field.m :deep(.deploy-banner .deploy-text strong),
.field.m.stage-3d :deep(.deploy-banner .deploy-text strong) {
  font-size: 12px;
}
.field.m :deep(.deploy-banner .start-btn),
.field.m.stage-3d :deep(.deploy-banner .start-btn) {
  flex: none; min-height: 30px; padding: 4px 10px; font-size: 12px; white-space: nowrap;
}
.m-3d-stage { position: relative; flex: 1; min-height: 210px; width: 100%; overflow: hidden; touch-action: none; }
.m-3d-stage :deep(.scene-3d) { position: absolute; inset: 0; width: 100%; height: 100%; }
.m3d-loading { position: absolute; inset: 0; display: grid; place-items: center; color: var(--gold-hi); font-size: 0.92rem; background: #140d09; }
.m-3d-cam-ctrls {
  position: absolute; top: 8px; right: 8px; z-index: 22; display: flex; gap: 5px;
}
.m3d-cam-btn {
  width: 32px; height: 32px; min-height: 0; padding: 0; border-radius: 50%;
  border: 1px solid rgba(224, 180, 96, 0.65); background: rgba(18, 12, 8, 0.9); color: #fce5b0;
  font-size: 0.9rem; font-weight: 800; display: grid; place-items: center;
}
.m-3d-overlay-bar {
  position: absolute; left: 8px; right: 8px; bottom: 8px; z-index: 22;
  display: flex; align-items: center; gap: 6px; pointer-events: none;
}
.m3d-ticker {
  pointer-events: auto; flex: 1; min-width: 0; display: flex; align-items: center; gap: 6px;
  padding: 5px 10px; min-height: 32px; border-radius: 999px;
  border: 1px solid rgba(208, 166, 86, 0.5); background: rgba(16, 11, 8, 0.9); color: #f2e2c2;
  font-size: 0.74rem; text-align: left;
}
.m3d-ticker-text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.m3d-ticker-more { flex: none; color: var(--accent); font-weight: 700; }
.m3d-roster-btn {
  pointer-events: auto; flex: none; display: inline-flex; align-items: center; gap: 4px;
  padding: 5px 10px; min-height: 32px; border-radius: 999px;
  border: 1px solid rgba(226, 180, 92, 0.68); background: rgba(34, 22, 14, 0.95); color: #ffe7ac;
  font-size: 0.74rem; font-weight: 700; white-space: nowrap;
}
.m-roster-sheet { display: flex; flex-direction: column; gap: 10px; }
.m-roster-sheet .cards { grid-template-columns: repeat(2, minmax(0, 1fr)); }

/* ── 手機豎屏：戰場佔絕大部分高度，底部操作區壓縮在約 1/4 螢幕以內且 4 列緊湊平鋪免滾輪選技能 ── */
@media (max-width: 768px) and (orientation: portrait) {
  .m-combat-body { flex: 1 1 auto; min-height: 0; }
  .field.m { flex: 1 1 auto; min-height: 0; }
  .field.m .sides { min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
  .m-3d-stage { min-height: 220px; }
  .actions.m {
    flex: 0 0 auto;
    max-height: 27dvh;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 4px 6px 5px;
  }
  .actions.m .m-drawer {
    flex: 0 1 auto;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .actions.m .basics { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .actions.m .basics.veiled { opacity: 0.4; pointer-events: none; }
  .m-drawer .m-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); max-height: none; gap: 3px; }
  .m-drawer .m-grid .ability { min-height: 30px; }
  .m-skills { flex: 0 1 auto; min-height: 0; }
  .m-targets-hint { margin: 0; padding: 4px 4px 2px; line-height: 1.35; text-align: center; font-size: 11px; }
  .m-targets { grid-template-columns: repeat(3, minmax(0, 1fr)); align-content: start; }
  .m-targets button { min-height: 30px; font-size: 11px; }
  .m-targets .ghost { grid-column: 1 / -1; }
}

@media (max-height: 500px) and (pointer: coarse) {
  .m-top { min-height: 34px; padding: 3px 10px; font-size: var(--fs-xs); gap: 5px; }
  /* 手機橫屏 3D 戰典：左 60% 全高立體戰場 ＋ 右 40% 可捲動行動欄 */
  .m-combat-shell.mode-3d .m-combat-body { flex-direction: row; }
  .m-combat-shell.mode-3d .field.m.stage-3d { flex: 1 1 60%; min-width: 0; height: 100%; }
  .m-combat-shell.mode-3d .m-3d-stage { min-height: 0; height: 100%; }
  .m-combat-shell.mode-3d .actions.m {
    flex: 0 0 40%; max-width: 360px; height: 100%; overflow-y: auto; overscroll-behavior: contain;
    border-top: none; border-left: 1px solid var(--gold-lo); padding: 6px 8px;
  }
  .actions.m { padding: 5px 8px 6px; }
  .actions.m .basics button { min-height: 34px; font-size: var(--fs-xs); }
  .m-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); max-height: 112px; gap: 4px; }
  .m-grid .ability { min-height: 36px; padding: 3px 5px; }
}
</style>

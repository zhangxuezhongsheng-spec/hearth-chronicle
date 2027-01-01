<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import HearthDebateCard from './HearthDebateCard.vue'
import DebateIntroTransition from './DebateIntroTransition.vue'
import {
  DEBATE_MAX_UPGRADE,
  effectiveCardCost,
  ensureDebateProfile,
  resolveDebateNpcRecord,
  type ActiveDebateArgument,
  type DebateAdvantage,
  type DebateCardInstance,
  type DebateEnemyArchetype,
  type DebateVenueKind,
} from '@/engine/debate'
import {
  DEBATE_BUILD_META,
  DEBATE_CARDS,
  debateCardMeta,
  type DebateBuildArchetype,
  type DebateStyle,
} from '@/engine/debateCards'
import { pickCrowdQuip } from '@/engine/debateDialogues'
import { pcOf } from '@/engine/party'
import { classifyNpcSprite } from '@/components/ui/npcSprites'
import { extractPartyVisualMembers } from '@/components/worldmap/partyCartoonModels'
import {
  playDebateArgBreak,
  playDebateCardDraw,
  playDebateCardHover,
  playDebateCardPlay,
  playDebateCoinFlip,
  playDebateDiscardSweep,
  playDebateEnd,
  playDebateHit,
  playDebateReshuffle,
  playDebateTurnBanner,
} from '@/fx/debateSfx'
import {
  createDebateArena3D,
  type DebateArena3DController,
  type DebateArenaAnchors,
} from './debateArena3D'
import { useGame } from '@/stores/game'

const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'
const CARD_BACK_URL = `${BASE}assets/debate/cards/card_back.jpg`

const game = useGame()
const sess = computed(() => game.activeDebate)
const profile = computed(() => (game.state ? ensureDebateProfile(game.state) : null))
const pcName = computed(() => (game.state ? pcOf(game.state).name : '主角'))

const arenaEl = ref<HTMLDivElement | null>(null)
let arenaCtrl: DebateArena3DController | null = null

const anchors = ref<DebateArenaAnchors>({
  leftHead: { x: 320, y: 270 },
  leftFoot: { x: 320, y: 470 },
  rightHead: { x: 960, y: 270 },
  rightFoot: { x: 960, y: 470 },
  spectators: [],
})

const selectedEnemyArgUid = ref<string | null>(null)
const selectedPlayerArgUid = ref<string | null>(null)
const hoveredCardUid = ref<string | null>(null)
const showLogDrawer = ref(false)
const showInterjectBox = ref(false)
const interjectText = ref('')
const flippingCoin = ref(false)
const coinResultBanner = ref<string | null>(null)
const inspectPile = ref<'draw' | 'discard' | 'exhaust' | null>(null)

// ── 爐石級全套動態表現狀態 ──
const discardingHand = ref(false)
const drawPulse = ref(false)
const discardPulse = ref(false)
const reshuffleBanner = ref(false)
const freshlyDrawnMap = ref<Record<string, number>>({})
const turnBanner = ref<{ text: string; isPlayer: boolean } | null>(null)
const playerBubbleText = ref<string | null>(null)
const enemyBubbleText = ref<string | null>(null)
const crowdBubble = ref<{ id: string; text: string } | null>(null)
const lastPlayedStyle = ref<DebateStyle | 'idle'>('idle')
const crowdSeed = ref(17)

// 血條白色延遲掉血緩衝條百分比（先閃白再絲滑收落！）
const trailLogicPct = ref(100)
const trailIntimidatePct = ref(100)
const trailResolvePct = ref(100)

const activeTimers = new Set<number>()
let isUnmounted = false
let playerBubbleTimer: number | undefined
let enemyBubbleTimer: number | undefined
let crowdTimer: number | undefined
let turnBannerTimer: number | undefined
let coinTimer: number | undefined
let coinBannerTimer: number | undefined
const endTurnTimers: number[] = []

function trackTimeout(fn: () => void, ms: number): number {
  const id = window.setTimeout(() => {
    activeTimers.delete(id)
    if (isUnmounted) return
    fn()
  }, ms)
  activeTimers.add(id)
  return id
}

function clearTrackedTimeout(id: number | undefined): void {
  if (id !== undefined) {
    window.clearTimeout(id)
    activeTimers.delete(id)
  }
}

function clearTimers(): void {
  for (const id of activeTimers) {
    window.clearTimeout(id)
  }
  activeTimers.clear()
  endTurnTimers.length = 0
  playerBubbleTimer = undefined
  enemyBubbleTimer = undefined
  turnBannerTimer = undefined
  coinTimer = undefined
  coinBannerTimer = undefined
}

const vpW = ref(typeof window !== 'undefined' ? window.innerWidth : 1280)
function onWindowResize() {
  vpW.value = window.innerWidth
}
function clampOverheadX(x: number): number {
  const maxX = Math.max(92, vpW.value - 92)
  return Math.max(92, Math.min(maxX, x))
}
function clearDebateActionTimers() {
  clearTrackedTimeout(coinTimer)
  coinTimer = undefined
  clearTrackedTimeout(coinBannerTimer)
  coinBannerTimer = undefined
  while (endTurnTimers.length > 0) {
    const t = endTurnTimers.pop()
    clearTrackedTimeout(t)
  }
}
function scheduleEndTurnTimer(fn: () => void, ms: number) {
  const id = trackTimeout(() => {
    const idx = endTurnTimers.indexOf(id)
    if (idx >= 0) endTurnTimers.splice(idx, 1)
    fn()
  }, ms)
  endTurnTimers.push(id)
}

interface FlyingCardFx {
  id: number
  cardId: string
  upgradeLevel: number
  customName?: string
  customIcon?: string
  customDesc?: string
  isAbility?: boolean
  toSide: 'enemy' | 'player'
}
interface StagePopupFx {
  id: number
  side: 'left' | 'right' | 'center'
  text: string
  tone: 'logic' | 'intimidate' | 'charm' | 'shield' | 'hurt' | 'info'
}

const flyingCards = ref<FlyingCardFx[]>([])
const stagePopups = ref<StagePopupFx[]>([])
let fxSeq = 1

function showTurnBanner(text: string, isPlayer: boolean) {
  turnBanner.value = { text, isPlayer }
  playDebateTurnBanner(isPlayer)
  clearTrackedTimeout(turnBannerTimer)
  turnBannerTimer = trackTimeout(() => {
    turnBannerTimer = undefined
    turnBanner.value = null
  }, 1150)
}

function anchorsDiffer(a: DebateArenaAnchors, b: DebateArenaAnchors): boolean {
  const ptDiff = (p: { x: number; y: number }, q: { x: number; y: number }) =>
    Math.abs(p.x - q.x) >= 0.5 || Math.abs(p.y - q.y) >= 0.5
  if (
    ptDiff(a.leftHead, b.leftHead)
    || ptDiff(a.leftFoot, b.leftFoot)
    || ptDiff(a.rightHead, b.rightHead)
    || ptDiff(a.rightFoot, b.rightFoot)
    || a.spectators.length !== b.spectators.length
  ) return true
  for (let i = 0; i < a.spectators.length; i++) {
    const sa = a.spectators[i]!
    const sb = b.spectators[i]!
    if (sa.id !== sb.id || ptDiff(sa, sb)) return true
  }
  return false
}

function mountArena3D() {
  disposeArena3D()
  const s = sess.value
  const st = game.state
  const el = arenaEl.value
  if (!s || !st || !el) return

  const visuals = extractPartyVisualMembers(st.party)
  const playerSpriteId = visuals[0]?.spriteId || 'fighter_m'
  const oppMember = [...st.party, ...(st.campReserve ?? [])].find((p) => p.id === s.npcId && !p.isPlayer)
  const oppRec = resolveDebateNpcRecord(st, s.npcId)
  const enemySpriteId = (oppMember ? extractPartyVisualMembers([oppMember])[0]?.spriteId : undefined)
    || (oppRec ? classifyNpcSprite(oppRec).spriteId : 'commoner_m')

  const nearby = (game.here ?? [])
    .filter((p) => p.rec.id !== s.npcId && !p.rec.tags?.includes('hostile'))
    .slice(0, 4)
  const spectatorSprites = nearby.map((p) => ({
    id: p.rec.id,
    name: p.rec.name,
    spriteId: classifyNpcSprite(p.rec).spriteId,
  }))
  if (spectatorSprites.length > 0) {
    game.syncDebateSpectators(spectatorSprites.map((x) => x.name))
  }

  const hr = st.time.hour ?? 10
  const isNight = hr >= 19 || hr < 6

  try {
    arenaCtrl = createDebateArena3D({
      container: el,
      venueKind: s.venueKind,
      isNight,
      playerSpriteId,
      enemySpriteId,
      spectatorSprites,
      onAnchors: (next) => {
        if (anchorsDiffer(anchors.value, next)) {
          anchors.value = next
        }
      },
    })
  } catch (e) {
    console.error('[DebateArena3D] init failed:', e)
  }

  if (spectatorSprites.length > 0) {
    crowdTimer = window.setInterval(() => {
      if (!sess.value || sess.value.phase === 'ended') return
      const sp = spectatorSprites[Math.floor(Math.random() * spectatorSprites.length)]!
      crowdSeed.value += 13
      const q = pickCrowdQuip(lastPlayedStyle.value, crowdSeed.value)
      crowdBubble.value = { id: sp.id, text: q }
      trackTimeout(() => {
        if (crowdBubble.value?.id === sp.id) crowdBubble.value = null
      }, 3000)
    }, 4600)
  }
}

function disposeArena3D() {
  if (crowdTimer) {
    window.clearInterval(crowdTimer)
    crowdTimer = undefined
  }
  arenaCtrl?.dispose()
  arenaCtrl = null
  crowdBubble.value = null
}

onMounted(() => {
  vpW.value = window.innerWidth
  window.addEventListener('resize', onWindowResize)
})

onBeforeUnmount(() => {
  isUnmounted = true
  window.removeEventListener('resize', onWindowResize)
  clearTimers()
  disposeArena3D()
})

watch(
  () => sess.value?.id ?? null,
  async (id) => {
    clearTimers()
    selectedEnemyArgUid.value = null
    selectedPlayerArgUid.value = null
    hoveredCardUid.value = null
    showLogDrawer.value = false
    showInterjectBox.value = false
    inspectPile.value = null
    interjectText.value = ''
    flippingCoin.value = false
    discardingHand.value = false
    coinResultBanner.value = null
    turnBanner.value = null
    flyingCards.value = []
    stagePopups.value = []
    freshlyDrawnMap.value = {}
    lastPlayedStyle.value = 'idle'
    trailLogicPct.value = 100
    trailIntimidatePct.value = 100
    trailResolvePct.value = 100
    playerBubbleText.value = null
    enemyBubbleText.value = sess.value?.opening.openingLine ?? null
    if (!id) {
      disposeArena3D()
      return
    }
    await nextTick()
    mountArena3D()
  },
  { immediate: true },
)

watch(
  () => game.debatePlayerBubble,
  (txt) => {
    if (!txt) return
    playerBubbleText.value = txt
    clearTrackedTimeout(playerBubbleTimer)
    playerBubbleTimer = trackTimeout(() => {
      playerBubbleTimer = undefined
      playerBubbleText.value = null
    }, 4400)
  },
)

watch(
  () => game.debateEnemyBubble,
  (txt) => {
    if (!txt) return
    enemyBubbleText.value = txt
    clearTrackedTimeout(enemyBubbleTimer)
    enemyBubbleTimer = trackTimeout(() => {
      enemyBubbleTimer = undefined
      enemyBubbleText.value = null
    }, 4800)
  },
)

// 監聽勝負結束：播放勝利凱旋號角或落敗嘆息！
watch(
  () => sess.value?.status ?? null,
  (st, prev) => {
    if (prev === 'ongoing' && st && st !== 'ongoing') {
      playDebateEnd(st === 'victory')
    }
  },
)

function pushPopup(side: StagePopupFx['side'], text: string, tone: StagePopupFx['tone']) {
  const id = ++fxSeq
  stagePopups.value.push({ id, side, text, tone })
  trackTimeout(() => {
    stagePopups.value = stagePopups.value.filter((p) => p.id !== id)
  }, 1400)
}

function triggerFlyingCard(card: DebateCardInstance, toSide: 'enemy' | 'player') {
  const id = ++fxSeq
  flyingCards.value.push({
    id,
    cardId: card.cardId,
    upgradeLevel: card.upgradeLevel,
    customName: card.customName,
    customIcon: card.customIcon,
    customDesc: card.customDesc,
    isAbility: !!card.fromAbility,
    toSide,
  })
  trackTimeout(() => {
    flyingCards.value = flyingCards.value.filter((f) => f.id !== id)
    discardPulse.value = true
    trackTimeout(() => { discardPulse.value = false }, 360)
  }, 540)
}

// 監聽新抽到的手牌 UID：逐張 3D 翻牌飛入扇面＋逐張紙牌「刷—啪」音效！
watch(
  () => sess.value?.lastDrawnUids?.join(',') ?? '',
  (sig) => {
    if (!sig || !sess.value) return
    const uids = sess.value.lastDrawnUids
    const nextMap: Record<string, number> = {}
    uids.forEach((uid, idx) => {
      nextMap[uid] = idx
      trackTimeout(() => playDebateCardDraw(idx), idx * 80)
    })
    freshlyDrawnMap.value = nextMap
    drawPulse.value = true
    trackTimeout(() => { drawPulse.value = false }, 460)
    trackTimeout(() => {
      const cur = { ...freshlyDrawnMap.value }
      for (const uid of uids) delete cur[uid]
      freshlyDrawnMap.value = cur
    }, 620 + uids.length * 80)
  },
)

// 監聽棄牌堆洗回抽牌堆：橋式洗牌音效＋雙牌堆金芒脈衝！
watch(
  () => sess.value?.reshuffleCount ?? 0,
  (next, prev) => {
    if (next > (prev ?? 0)) {
      reshuffleBanner.value = true
      drawPulse.value = true
      discardPulse.value = true
      playDebateReshuffle()
      pushPopup('center', '♻️ 棄牌堆高速重洗回抽牌堆！', 'info')
      trackTimeout(() => {
        reshuffleBanner.value = false
        drawPulse.value = false
        discardPulse.value = false
      }, 980)
    }
  },
)

// 監聽敵我論點被擊破：觸發 3D 42 枚翻滾碎片爆破＋琉璃石碑崩碎音效！
watch(
  () => sess.value ? [sess.value.enemyArgs.length, sess.value.playerArgs.length] as const : null,
  (cur, prev) => {
    if (!cur || !prev) return
    if (cur[0] < prev[0]) {
      playDebateArgBreak()
      arenaCtrl?.triggerArgBreak?.('enemy')
      pushPopup('right', '💥 論點徹底擊碎！', 'info')
    }
    if (cur[1] < prev[1]) {
      playDebateArgBreak()
      arenaCtrl?.triggerArgBreak?.('player')
      pushPopup('left', '💥 我方論點遭破！', 'hurt')
    }
  },
)

// 監聽血條／護盾變動：飄字＋白色延遲緩衝條＋打擊音效＋3D 受擊震動！
watch(
  () => sess.value
    ? [
      sess.value.enemyLogic,
      sess.value.enemyIntimidate,
      sess.value.enemyCharm,
      sess.value.playerResolve,
      sess.value.playerComposure,
    ] as const
    : null,
  (cur, prev) => {
    if (!cur || !prev || !sess.value) return
    const [eLog, eInt, eCh, pRes, pComp] = cur
    const [peLog, peInt, peCh, ppRes, ppComp] = prev
    if (eLog < peLog) {
      pushPopup('right', `📘 邏輯 -${peLog - eLog}`, 'logic')
      playDebateHit('enemy')
      arenaCtrl?.triggerHit('enemy')
      trackTimeout(() => { trailLogicPct.value = logicPct.value }, 240)
    } else if (eLog > peLog) {
      trailLogicPct.value = logicPct.value
    }
    if (eInt < peInt) {
      pushPopup('right', `🔥 威懾 -${peInt - eInt}`, 'intimidate')
      playDebateHit('enemy')
      arenaCtrl?.triggerHit('enemy')
      trackTimeout(() => { trailIntimidatePct.value = intimidatePct.value }, 240)
    } else if (eInt > peInt) {
      trailIntimidatePct.value = intimidatePct.value
    }
    if (eCh > peCh) {
      pushPopup('right', `💖 心防 +${eCh - peCh}`, 'charm')
    }
    if (pRes < ppRes) {
      pushPopup('left', `💔 定力 -${ppRes - pRes}`, 'hurt')
      playDebateHit('player')
      arenaCtrl?.triggerHit('player')
      trackTimeout(() => { trailResolvePct.value = resolvePct.value }, 240)
    } else if (pRes > ppRes) {
      pushPopup('left', `🌿 定力 +${pRes - ppRes}`, 'shield')
      trailResolvePct.value = resolvePct.value
    }
    if (pComp > ppComp) {
      pushPopup('left', `🛡️ 冷靜 +${pComp - ppComp}`, 'shield')
      playDebateHit('shield')
    }
    arenaCtrl?.setCharmWavering(sess.value.enemyCharm / Math.max(1, sess.value.enemyMaxCharm) >= 0.5)
  },
)

watch(
  () => sess.value?.enemyArgs.map((a) => a.uid).join(','),
  () => {
    if (!sess.value) return
    if (selectedEnemyArgUid.value && !sess.value.enemyArgs.some((a) => a.uid === selectedEnemyArgUid.value)) {
      selectedEnemyArgUid.value = null
    }
  },
)

watch(
  () => sess.value?.playerArgs.map((a) => a.uid).join(','),
  () => {
    if (!sess.value) return
    if (selectedPlayerArgUid.value && !sess.value.playerArgs.some((a) => a.uid === selectedPlayerArgUid.value)) {
      selectedPlayerArgUid.value = null
    }
  },
)

const VENUE_ICON: Record<DebateVenueKind, string> = {
  plaza: '🏛️',
  hall: '👑',
  tavern: '🔥',
  market: '⛵',
  camp: '⛺',
}

const ARCHETYPE_LABEL: Record<DebateEnemyArchetype, string> = {
  merchant: '精明商賈',
  guard: '鐵面衛士',
  noble: '驕傲貴族',
  cleric: '嚴肅神官',
  thug: '街頭惡漢',
  keeper: '務實掌櫃',
}

const TIER_LABEL = ['T0 平民', 'T1 職守', 'T2 士紳', 'T3 爵士', 'T4 權貴']

const ADVANTAGE_META: Record<DebateAdvantage, { label: string; cls: string }> = {
  player_major_advantage: { label: '勢如破竹・大優開局', cls: 'adv-pos2' },
  player_advantage: { label: '佔得先機・小優開局', cls: 'adv-pos1' },
  balanced: { label: '旗鼓相當・勢均力敵', cls: 'adv-even' },
  player_disadvantage: { label: '處於下風・小劣開局', cls: 'adv-neg1' },
  player_major_disadvantage: { label: '逆風硬剛・大劣開局', cls: 'adv-neg2' },
}

const STYLE_NAME: Record<string, string> = {
  logic: '📘 邏輯',
  intimidate: '🔥 威懾',
  charm: '💖 魅惑',
  neutral: '⚖️ 通用',
}

const enemyMood = computed(() => {
  const s = sess.value
  if (!s) return { label: '冷靜', cls: 'mood-calm' }
  const charmPctVal = s.enemyCharm / Math.max(1, s.enemyMaxCharm)
  const logicPctVal = s.enemyLogic / Math.max(1, s.enemyMaxLogic)
  const intPctVal = s.enemyIntimidate / Math.max(1, s.enemyMaxIntimidate)
  if (charmPctVal >= 0.5) return { label: '💞 臉紅動搖', cls: 'mood-charm' }
  if (logicPctVal <= 0.35) return { label: '😰 語無倫次', cls: 'mood-logic' }
  if (intPctVal <= 0.35) return { label: '😨 氣勢受挫', cls: 'mood-intimidate' }
  if (s.enemyChargingUlt) return { label: '⚠️ 蓄力反撲', cls: 'mood-ult' }
  return { label: '🧐 嚴陣以待', cls: 'mood-calm' }
})

const logicPct = computed(() => {
  const s = sess.value
  return s ? Math.round((s.enemyLogic / Math.max(1, s.enemyMaxLogic)) * 100) : 100
})
const intimidatePct = computed(() => {
  const s = sess.value
  return s ? Math.round((s.enemyIntimidate / Math.max(1, s.enemyMaxIntimidate)) * 100) : 100
})
const charmPct = computed(() => {
  const s = sess.value
  return s ? Math.round((s.enemyCharm / Math.max(1, s.enemyMaxCharm)) * 100) : 0
})
const resolvePct = computed(() => {
  const s = sess.value
  return s ? Math.round((s.playerResolve / Math.max(1, s.playerMaxResolve)) * 100) : 100
})

function isBarLocked(style: 'logic' | 'intimidate' | 'charm'): boolean {
  return !!sess.value?.blockedStyles?.includes(style)
}
function lockedReason(style: 'logic' | 'intimidate' | 'charm'): string {
  const fallback: Record<'logic' | 'intimidate' | 'charm', string> = {
    logic: '對方此刻拒絕論理，邏輯攻勢對此目的無效',
    intimidate: '無法靠威脅恐嚇強迫對方答應此目的',
    charm: '溫言魅惑對當前場合與目的無效',
  }
  return sess.value?.blockedReasons?.[style] || fallback[style]
}
const presetConflictsWithBlock = computed(() => {
  const preset = profile.value?.activePreset
  if (!preset || preset === 'balanced' || preset === 'custom') return false
  if (preset === 'logic' || preset === 'intimidate' || preset === 'charm') {
    return isBarLocked(preset)
  }
  const buildMeta = DEBATE_BUILD_META[preset as DebateBuildArchetype]
  if (!buildMeta || buildMeta.primaryStyle === 'neutral') return false
  return isBarLocked(buildMeta.primaryStyle)
})

function onFlipCoin() {
  const sessionId = sess.value?.id
  if (flippingCoin.value || !sessionId) return
  flippingCoin.value = true
  playDebateCoinFlip()
  clearTrackedTimeout(coinTimer)
  coinTimer = trackTimeout(() => {
    coinTimer = undefined
    if (!sess.value || sess.value.id !== sessionId) {
      flippingCoin.value = false
      return
    }
    const res = game.flipDebateCoin()
    flippingCoin.value = false
    if (res) {
      coinResultBanner.value = `🪙 ${res.note}`
      if (res.winner === 'enemy') arenaCtrl?.triggerAction('enemy', 'enemy')
      showTurnBanner('⚔️ 你的回合！', true)
    }
    clearTrackedTimeout(coinBannerTimer)
    coinBannerTimer = trackTimeout(() => {
      coinBannerTimer = undefined
      coinResultBanner.value = null
    }, 2800)
  }, 520)
}

function smartTargetArgForCard(cardId: string): string | undefined {
  const s = sess.value
  if (!s) return undefined
  const def = DEBATE_CARDS[cardId]
  if (!def) return undefined
  if (def.target === 'enemy_arg' || def.target === 'enemy_or_arg') {
    if (selectedEnemyArgUid.value && s.enemyArgs.some((a) => a.uid === selectedEnemyArgUid.value)) {
      return selectedEnemyArgUid.value
    }
    if (def.target === 'enemy_arg') {
      const flaw = s.enemyArgs.find((a) => a.category === 'flaw')
      return (flaw ?? s.enemyArgs[0])?.uid
    }
    return undefined
  }
  if (def.target === 'self_or_arg') {
    if (selectedPlayerArgUid.value && s.playerArgs.some((a) => a.uid === selectedPlayerArgUid.value)) {
      return selectedPlayerArgUid.value
    }
    return undefined
  }
  return undefined
}

function canPlayCard(cardUid: string): boolean {
  const s = sess.value
  if (!s || discardingHand.value || s.phase !== 'player_turn' || s.status !== 'ongoing') return false
  const inst = s.hand.find((c) => c.uid === cardUid)
  if (!inst) return false
  const def = DEBATE_CARDS[inst.cardId]
  if (!def) return false
  const cost = effectiveCardCost(s, inst)
  if (cost > s.ap) return false
  if (def.target === 'enemy_arg' && s.enemyArgs.length === 0) return false
  return true
}

function onHoverCard(uid: string) {
  if (hoveredCardUid.value !== uid) {
    hoveredCardUid.value = uid
    playDebateCardHover()
  }
}

function onPlayCard(inst: DebateCardInstance) {
  if (!canPlayCard(inst.uid)) return
  const def = DEBATE_CARDS[inst.cardId]
  const style = def?.style ?? 'neutral'
  const toSide: 'enemy' | 'player' =
    def && (def.target === 'self' || def.target === 'self_or_arg') ? 'player' : 'enemy'
  const target = smartTargetArgForCard(inst.cardId)
  const snapshot = { ...inst }
  const res = game.playDebateCardAction(inst.uid, target)
  if (res.ok) {
    hoveredCardUid.value = null
    lastPlayedStyle.value = style
    playDebateCardPlay(style)
    triggerFlyingCard(snapshot, toSide)
    arenaCtrl?.triggerAction('player', toSide === 'enemy' ? style : 'neutral')
  }
}

function onEndTurnWithAnim() {
  const s = sess.value
  if (!s || discardingHand.value || s.phase !== 'player_turn' || s.status !== 'ongoing') return
  const sessionId = s.id
  hoveredCardUid.value = null
  const execEnemyPhase = () => {
    if (!sess.value || sess.value.id !== sessionId) {
      discardingHand.value = false
      return
    }
    showTurnBanner(`🛡️ ${s.npcName} 反擊！`, false)
    arenaCtrl?.triggerAction('enemy', 'enemy')
    scheduleEndTurnTimer(() => {
      if (!sess.value || sess.value.id !== sessionId) {
        discardingHand.value = false
        return
      }
      try {
        game.endDebateTurn()
      } finally {
        discardingHand.value = false
      }
      if (sess.value && sess.value.id === sessionId && sess.value.status === 'ongoing') {
        scheduleEndTurnTimer(() => {
          if (sess.value && sess.value.id === sessionId && sess.value.status === 'ongoing') {
            showTurnBanner('⚔️ 你的回合！', true)
          }
        }, 420)
      }
    }, 340)
  }
  if (s.hand.length > 0) {
    discardingHand.value = true
    discardPulse.value = true
    playDebateDiscardSweep()
    scheduleEndTurnTimer(() => {
      discardingHand.value = false
      discardPulse.value = false
      execEnemyPhase()
    }, 310)
  } else {
    execEnemyPhase()
  }
}

async function onSendInterjection() {
  const text = interjectText.value.trim()
  if (!text || game.debateInterjecting) return
  const res = await game.submitDebateInterjection(text)
  if (res.ok) {
    playDebateCardPlay('logic')
    arenaCtrl?.triggerAction('player', 'logic')
    interjectText.value = ''
    showInterjectBox.value = false
  }
}

function argCategoryLabel(arg: ActiveDebateArgument): string {
  switch (arg.category) {
    case 'shield': return '防護論點'
    case 'pressure': return '壓迫論點'
    case 'disrupt': return '干擾論點'
    case 'sustain': return '續航論點'
    case 'flaw': return '破綻！點此反駁'
    case 'stance': return '立論增幅'
    default: return '論點'
  }
}

function fanCardStyle(idx: number, total: number, uid: string): Record<string, string> {
  const mid = (total - 1) / 2
  const offset = idx - mid
  const isHover = hoveredCardUid.value === uid
  const deg = isHover ? 0 : offset * Math.min(5.0, 23 / Math.max(4, total))
  const dropY = isHover ? -54 : Math.abs(offset) * Math.abs(offset) * 4.5
  const scale = isHover ? 1.18 : 1
  const drawIdx = freshlyDrawnMap.value[uid]
  const style: Record<string, string> = {
    '--fan-deg': `${deg.toFixed(2)}deg`,
    '--fan-y': `${dropY.toFixed(1)}px`,
    '--fan-scale': `${scale}`,
    zIndex: isHover ? '80' : String(10 + idx),
  }
  if (drawIdx !== undefined) {
    style.animationDelay = `${drawIdx * 80}ms`
  }
  return style
}

function intentIcon(kind: string): string {
  switch (kind) {
    case 'attack': return '⚔️'
    case 'snipe_arg': return '🎯'
    case 'defend': return '🛡️'
    case 'recover': return '💚'
    case 'spawn_arg': return '📌'
    case 'disrupt': return '🌫️'
    case 'charge_ult': return '🔥'
    case 'release_ult': return '💥'
    default: return '🗣️'
  }
}

function insightBadge(cardId: string): string {
  const col = profile.value?.collection ?? {}
  if (!(cardId in col)) return '🆕 全新領悟'
  const lv = col[cardId] ?? 0
  if (lv < DEBATE_MAX_UPGRADE) return `⬆️ 精煉至 ${'+'.repeat(lv + 1)}`
  return '✨ 已達滿階'
}

function winTitle(): string {
  const s = sess.value
  if (!s) return ''
  if (s.status === 'victory') {
    if (s.winType === 'logic') return '📘 以理服人・舌戰大捷！'
    if (s.winType === 'intimidate') return '🔥 威懾壓服・舌戰大捷！'
    return '💖 魅惑攻心・舌戰大捷！'
  }
  if (s.status === 'forfeit') return '🏳️ 體面告退・改日再議'
  return '💔 舌戰失利・未能得手'
}

const inspectedCards = computed(() => {
  const s = sess.value
  if (!s || !inspectPile.value) return []
  if (inspectPile.value === 'draw') return s.drawPile
  if (inspectPile.value === 'discard') return s.discardPile
  return s.exhaustPile
})

const recentLogs = computed(() => {
  const s = sess.value
  if (!s) return []
  return [...s.logs].reverse().slice(0, 26)
})
</script>

<template>
  <!-- 電影級全屏舌戰開場過場動畫（覆蓋在 3D 舞台之上，就緒時雙翼帷幕華麗拉開無縫銜接！） -->
  <DebateIntroTransition />

  <Teleport to="body">
    <!-- ═══ 獨立全屏高精 3D 舌戰舞台（徹底清空大世界雜亂 UI！） ═══ -->
    <div v-if="sess" class="debate-stage-fullscreen">
      <!-- 3D 弧形油畫繪景＋車削浮雕法陣圓台＋火盆體積光＋高清像素小人 -->
      <div ref="arenaEl" class="arena-3d-canvas" />
      <div class="arena-vignette" aria-hidden="true" />

      <!-- 極簡暗金單行頂條（44px） -->
      <header class="slim-topbar">
        <div class="tb-left">
          <span class="venue-pill">{{ VENUE_ICON[sess.venueKind] }} {{ sess.venueName }}</span>
          <span class="tb-topic" :title="sess.playerGoal">🎯 {{ sess.playerGoal }}</span>
        </div>
        <div class="tb-mid">
          <span class="round-crest">第 {{ Math.max(1, sess.round) }} 回合</span>
        </div>
        <div class="tb-right">
          <span class="spec-pill" :title="sess.spectatorNames.length ? `圍觀路人：${sess.spectatorNames.join('、')}` : '場邊圍觀'">
            👀 {{ sess.spectatorCount }}
          </span>
          <button type="button" class="gold-btn" @click="game.openDebateDeckDialog()">📖 典籍</button>
          <button type="button" class="gold-btn" @click="showLogDrawer = !showLogDrawer">📜 戰報</button>
          <button v-if="sess.status === 'ongoing'" type="button" class="gold-btn danger" @click="game.forfeitDebateAction()">🏳️ 告退</button>
        </div>
      </header>

      <!-- 爐石經典：回合切換發光捲軸橫幅 -->
      <transition name="banner-sweep">
        <div v-if="turnBanner" class="turn-banner" :class="turnBanner.isPlayer ? 'tb-player' : 'tb-enemy'">
          <span>{{ turnBanner.text }}</span>
        </div>
      </transition>

      <!-- ═══ 角色頭頂數據＋大號對話氣泡論點層 ═══ -->
      <div class="anchors-layer">
        <!-- 後方圍觀路人實時按流派起鬨吃瓜氣泡 -->
        <template v-for="sp in anchors.spectators" :key="sp.id">
          <div
            v-if="crowdBubble && crowdBubble.id === sp.id"
            class="crowd-quip"
            :style="{ left: `${sp.x}px`, top: `${sp.y}px` }"
          >
            {{ crowdBubble.text }}
          </div>
        </template>

        <!-- 【左側主角小人頭頂】：實時發言氣泡 ＋ 暗金定力冷靜浮牌 -->
        <div
          class="overhead-box overhead-left"
          :style="{ left: `${clampOverheadX(anchors.leftHead.x)}px`, top: `${Math.max(66, anchors.leftHead.y)}px` }"
        >
          <transition name="pop-bubble">
            <div v-if="playerBubbleText" class="speech-bubble bubble-player">
              {{ playerBubbleText }}
            </div>
          </transition>
          <div class="overhead-card player-card">
            <div class="oh-title-row">
              <strong class="oh-name">{{ pcName }}</strong>
              <span v-if="sess.playerComposure > 0" class="oh-pill shield">🛡️ {{ sess.playerComposure }}/{{ sess.playerComposureCap }}</span>
              <span v-if="sess.dominance > 0" class="oh-pill dom">🔥 氣勢×{{ sess.dominance }}</span>
              <span v-if="sess.clues > 0" class="oh-pill shield" title="卷宗證據鏈資源">🔎 證據×{{ sess.clues }}</span>
              <span v-if="sess.chips > 0" class="oh-pill arch" title="銀鱗商道流籌碼">🪙 籌碼×{{ sess.chips }}</span>
              <span v-if="sess.retort > 0" class="oh-pill charm" title="太極借力反震層數">🌹 反震×{{ sess.retort }}</span>
              <span v-if="sess.echoNextCard > 0" class="oh-pill arch" title="下一張非消耗牌雙倍觸發">✨ 複誦×{{ sess.echoNextCard }}</span>
              <span v-if="sess.retainComposureNext" class="oh-pill shield" title="本回合剩餘冷靜全額保留至下回合">🛡️ 定心</span>
            </div>
            <div class="oh-bar resolve">
              <div class="oh-bar-meta"><span>❤️ 定力</span><b>{{ sess.playerResolve }}/{{ sess.playerMaxResolve }}</b></div>
              <div class="oh-track">
                <div class="oh-trail" :style="{ width: `${trailResolvePct}%` }" />
                <div class="oh-fill" :style="{ width: `${resolvePct}%` }" />
              </div>
            </div>
          </div>
        </div>

        <!-- 【右側 NPC 對手頭頂】：下回合預告意圖 ＋ 實時反嗆台詞 ＋ 三條防線（帶白條掉血緩衝！） -->
        <div
          class="overhead-box overhead-right"
          :style="{ left: `${clampOverheadX(anchors.rightHead.x)}px`, top: `${Math.max(66, anchors.rightHead.y)}px` }"
        >
          <div
            v-if="sess.status === 'ongoing'"
            class="intent-crest"
            :class="{ ult: sess.enemyIntent.kind === 'charge_ult' || sess.enemyIntent.kind === 'release_ult' }"
            :title="sess.enemyIntent.quote"
          >
            <span class="ic-em">{{ intentIcon(sess.enemyIntent.kind) }}</span>
            <span class="ic-lbl">{{ sess.enemyIntent.label }}</span>
            <b v-if="sess.enemyIntent.value" class="ic-val">{{ sess.enemyIntent.value }}</b>
          </div>

          <transition name="pop-bubble">
            <div v-if="enemyBubbleText" class="speech-bubble bubble-enemy">
              {{ enemyBubbleText }}
            </div>
          </transition>

          <div class="overhead-card enemy-card">
            <div class="oh-title-row">
              <strong class="oh-name">{{ sess.npcName }}</strong>
              <span class="oh-tier">Lv.{{ sess.npcLevel }}・{{ TIER_LABEL[sess.socialTier] }}</span>
              <span class="oh-mood" :class="enemyMood.cls">{{ enemyMood.label }}</span>
            </div>
            <div class="oh-sub-pills">
              <span class="oh-pill arch">{{ ARCHETYPE_LABEL[sess.archetype] }}</span>
              <span v-if="sess.enemyComposure > 0" class="oh-pill shield">🛡️ 冷靜 {{ sess.enemyComposure }}</span>
              <span v-if="sess.enemyTempAtkDelta < 0" class="oh-pill charm">💖 攻{{ sess.enemyTempAtkDelta }}</span>
              <span v-if="sess.allure > 0" class="oh-pill charm" title="迷情餘韻：每回合末自動推進心防">💖 迷情×{{ sess.allure }}</span>
            </div>
            <div class="tri-bars">
              <div
                class="oh-bar logic"
                :class="{ locked: isBarLocked('logic') }"
                :title="isBarLocked('logic') ? `🔒 邏輯無效：${lockedReason('logic')}` : '邏輯防線打空至 0 即以理服人勝出'"
              >
                <div class="oh-bar-meta">
                  <span>📘 邏輯</span>
                  <b v-if="isBarLocked('logic')" class="locked-tag">🔒 無效</b>
                  <b v-else>{{ sess.enemyLogic }}/{{ sess.enemyMaxLogic }}</b>
                </div>
                <div class="oh-track">
                  <template v-if="isBarLocked('logic')">
                    <div class="oh-locked-stripe" />
                  </template>
                  <template v-else>
                    <div class="oh-trail" :style="{ width: `${trailLogicPct}%` }" />
                    <div class="oh-fill" :style="{ width: `${logicPct}%` }" />
                  </template>
                </div>
              </div>
              <div
                class="oh-bar intimidate"
                :class="{ locked: isBarLocked('intimidate') }"
                :title="isBarLocked('intimidate') ? `🔒 威懾無效：${lockedReason('intimidate')}` : '威懾防線打空至 0 即強硬壓服勝出'"
              >
                <div class="oh-bar-meta">
                  <span>🔥 威懾</span>
                  <b v-if="isBarLocked('intimidate')" class="locked-tag">🔒 無效</b>
                  <b v-else>{{ sess.enemyIntimidate }}/{{ sess.enemyMaxIntimidate }}</b>
                </div>
                <div class="oh-track">
                  <template v-if="isBarLocked('intimidate')">
                    <div class="oh-locked-stripe" />
                  </template>
                  <template v-else>
                    <div class="oh-trail" :style="{ width: `${trailIntimidatePct}%` }" />
                    <div class="oh-fill" :style="{ width: `${intimidatePct}%` }" />
                  </template>
                </div>
              </div>
              <div
                class="oh-bar charm"
                :class="{ wavering: !isBarLocked('charm') && charmPct >= 50, locked: isBarLocked('charm') }"
                :title="isBarLocked('charm') ? `🔒 魅惑無效：${lockedReason('charm')}` : '心防填滿至 100% 即魅惑攻心勝出（過半 +35% 動搖加成）'"
              >
                <div class="oh-bar-meta">
                  <span>💖 心防<em v-if="!isBarLocked('charm') && charmPct >= 50">動搖!</em></span>
                  <b v-if="isBarLocked('charm')" class="locked-tag">🔒 無效</b>
                  <b v-else>{{ sess.enemyCharm }}/{{ sess.enemyMaxCharm }}</b>
                </div>
                <div class="oh-track">
                  <div v-if="isBarLocked('charm')" class="oh-locked-stripe" />
                  <div v-else class="oh-fill" :style="{ width: `${charmPct}%` }" />
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- ═══ 大號漫畫「對話氣泡式」外圍論點區（左我方論點氣泡 ｜ 右敵方論點氣泡，點擊直觀集火！） ═══ -->
        <div v-if="sess.playerArgs.length > 0" class="arg-bubbles-dock dock-arg-left">
          <div class="arg-dock-cap">💬 我方已立論點</div>
          <button
            v-for="arg in sess.playerArgs"
            :key="arg.uid"
            type="button"
            class="arg-bubble self"
            :class="[`cat-${arg.category}`, { selected: selectedPlayerArgUid === arg.uid }]"
            @click="selectedPlayerArgUid = selectedPlayerArgUid === arg.uid ? null : arg.uid"
          >
            <div class="ab-head">
              <span class="ab-ic">{{ arg.icon }}</span>
              <strong class="ab-name">{{ arg.name }}</strong>
              <span class="ab-hp">❤️ {{ arg.hp }}/{{ arg.maxHp }}</span>
              <span v-if="arg.composure > 0" class="ab-sh">🛡️{{ arg.composure }}</span>
            </div>
            <p class="ab-desc">{{ arg.desc }}</p>
            <span class="ab-tail tail-right" aria-hidden="true" />
          </button>
        </div>

        <div v-if="sess.enemyArgs.length > 0" class="arg-bubbles-dock dock-arg-right">
          <div class="arg-dock-cap">💬 敵方論點（點擊鎖定反駁！）</div>
          <button
            v-for="arg in sess.enemyArgs"
            :key="arg.uid"
            type="button"
            class="arg-bubble enemy"
            :class="[`cat-${arg.category}`, { selected: selectedEnemyArgUid === arg.uid }]"
            @click="selectedEnemyArgUid = selectedEnemyArgUid === arg.uid ? null : arg.uid"
          >
            <div class="ab-head">
              <span class="ab-ic">{{ arg.icon }}</span>
              <strong class="ab-name">{{ arg.name }}</strong>
              <span class="ab-cat">{{ argCategoryLabel(arg) }}</span>
              <span class="ab-hp">❤️ {{ arg.hp }}/{{ arg.maxHp }}</span>
              <span v-if="arg.composure > 0" class="ab-sh">🛡️{{ arg.composure }}</span>
            </div>
            <p class="ab-desc">{{ arg.desc }}</p>
            <span v-if="selectedEnemyArgUid === arg.uid" class="ab-lock-tag">🎯 已鎖定集火</span>
            <span class="ab-tail tail-left" aria-hidden="true" />
          </button>
        </div>

        <!-- 實體爐石卡出牌飛行幻影 -->
        <div
          v-for="fc in flyingCards"
          :key="fc.id"
          class="flying-hs-card"
          :class="fc.toSide === 'enemy' ? 'fly-to-right' : 'fly-to-left'"
        >
          <HearthDebateCard
            :card-id="fc.cardId"
            :upgrade-level="fc.upgradeLevel"
            :custom-name="fc.customName"
            :custom-icon="fc.customIcon"
            :custom-desc="fc.customDesc"
            :is-ability="fc.isAbility"
            size="hand"
          />
        </div>

        <!-- 頭頂大號飄字 -->
        <div
          v-for="pop in stagePopups"
          :key="pop.id"
          class="stage-popup"
          :class="[`tone-${pop.tone}`]"
          :style="
            pop.side === 'left'
              ? { left: `${anchors.leftHead.x}px`, top: `${Math.max(84, anchors.leftHead.y - 24)}px` }
              : pop.side === 'right'
                ? { left: `${anchors.rightHead.x}px`, top: `${Math.max(84, anchors.rightHead.y - 24)}px` }
                : { left: '50%', top: '34%' }
          "
        >
          {{ pop.text }}
        </div>

        <transition name="fade">
          <div v-if="coinResultBanner" class="coin-banner">{{ coinResultBanner }}</div>
        </transition>
      </div>

      <!-- 側邊戰報抽屜 -->
      <aside v-if="showLogDrawer" class="log-drawer">
        <div class="drawer-head">
          <strong>📜 舌戰實況記錄</strong>
          <button type="button" class="close-x" @click="showLogDrawer = false">✕</button>
        </div>
        <div class="drawer-body">
          <div v-for="(entry, i) in recentLogs" :key="i" class="log-row" :class="`act-${entry.actor}`">
            <span class="log-rd">R{{ entry.round }}</span>
            <span>{{ entry.text }}</span>
          </div>
        </div>
      </aside>

      <!-- 牌堆檢視彈層（完整實體爐石卡預覽！） -->
      <div v-if="inspectPile" class="pile-modal-wrap" @click.self="inspectPile = null">
        <div class="pile-modal">
          <div class="pile-modal-head">
            <strong>
              {{ inspectPile === 'draw' ? '🂠 抽牌堆（剩餘待抽）' : inspectPile === 'discard' ? '♻️ 棄牌堆（抽空自動洗回抽牌堆）' : '🔥 消耗堆（本場移出）' }}
              · {{ inspectedCards.length }} 張
            </strong>
            <button type="button" class="close-x" @click="inspectPile = null">✕</button>
          </div>
          <div class="pile-modal-grid">
            <HearthDebateCard
              v-for="inst in inspectedCards"
              :key="inst.uid"
              :card-id="inst.cardId"
              :upgrade-level="inst.upgradeLevel"
              :effective-cost="effectiveCardCost(sess, inst)"
              :custom-name="inst.customName"
              :custom-icon="inst.customIcon"
              :custom-desc="inst.customDesc"
              :is-ability="!!inst.fromAbility"
              :is-temp="!!inst.isTemp"
              size="hand"
            />
            <p v-if="!inspectedCards.length" class="pile-empty">目前沒有卡牌</p>
          </div>
        </div>
      </div>

      <!-- ═══ 開場簡報與拋硬幣卡片 ═══ -->
      <section v-if="sess.phase === 'opening'" class="opening-card">
        <div class="opening-head">
          <span class="adv-badge" :class="ADVANTAGE_META[sess.opening.advantage].cls">
            {{ ADVANTAGE_META[sess.opening.advantage].label }}
          </span>
          <span class="rec-pill">推薦流派：{{ STYLE_NAME[sess.opening.recommendedStyle] }}</span>
          <span class="src-pill">{{ sess.opening.source === 'ai' ? '✨ AI 局勢研判' : '⚙️ 即時規則研判' }}</span>
          <span class="src-pill">🃏 本場牌庫 {{ sess.drawPile.length }} 張</span>
        </div>
        <p class="adv-reason">{{ sess.opening.advantageReason }}</p>
        <div v-if="sess.goalSpec?.rewardPreview" class="opening-goal-banner">
          <span class="ogb-goal">🎯 <strong>{{ sess.goalSpec.icon }} {{ sess.goalSpec.label }}</strong>：{{ sess.goalSpec.rewardPreview }}</span>
        </div>
        <div v-if="sess.blockedStyles.length > 0" class="opening-lock-warn">
          <span class="olw-title">
            🔒 本場禁手（{{ sess.blockedStyles.map((st) => STYLE_NAME[st]).join('、') }}無效）：
          </span>
          <span class="olw-desc">
            {{ sess.blockedStyles.map((st) => lockedReason(st)).join('；') }}
          </span>
          <button
            v-if="presetConflictsWithBlock"
            type="button"
            class="olw-fix-btn"
            @click="game.switchDebatePreset(sess.opening.recommendedStyle)"
          >
            ⚠️ 當前牌組被克制 → 一鍵切換為{{ STYLE_NAME[sess.opening.recommendedStyle] }}
          </button>
        </div>
        <div class="opening-foot">
          <div class="preset-bar">
            <span class="p-lbl">出戰牌組：</span>
            <button type="button" class="p-btn" :class="{ on: profile?.activePreset === 'balanced' }" @click="game.switchDebatePreset('balanced')">⚖️ 均衡</button>
            <button type="button" class="p-btn" :class="{ on: profile?.activePreset === 'logic', warn: isBarLocked('logic') }" @click="game.switchDebatePreset('logic')">📘 邏輯<em v-if="isBarLocked('logic')">🔒</em></button>
            <button type="button" class="p-btn" :class="{ on: profile?.activePreset === 'intimidate', warn: isBarLocked('intimidate') }" @click="game.switchDebatePreset('intimidate')">🔥 威懾<em v-if="isBarLocked('intimidate')">🔒</em></button>
            <button type="button" class="p-btn" :class="{ on: profile?.activePreset === 'charm', warn: isBarLocked('charm') }" @click="game.switchDebatePreset('charm')">💖 魅惑<em v-if="isBarLocked('charm')">🔒</em></button>
            <button type="button" class="p-btn" @click="game.openDebateDeckDialog()">📖 翻開話術典籍</button>
          </div>
          <div class="coin-actions">
            <button type="button" class="btn-cancel" @click="game.closeDebate()">先算了</button>
            <button type="button" class="btn-coin" :class="{ spinning: flippingCoin }" :disabled="flippingCoin" @click="onFlipCoin">
              <span class="coin-ic">🪙</span>
              {{ flippingCoin ? '硬幣翻轉中…' : '拋硬幣並抽牌開戰！' }}
            </button>
          </div>
        </div>
      </section>

      <!-- ═══ 爐石×殺戮尖塔底部操控區：左能量球 ｜ 正中下弧形扇面爐石實體卡 ｜ 右燙金卡背牌堆與結束回合 ═══ -->
      <footer v-else-if="sess.phase === 'player_turn' || sess.phase === 'enemy_turn'" class="spire-bottom">
        <div v-if="showInterjectBox" class="interject-float">
          <input
            v-model="interjectText"
            type="text"
            maxlength="90"
            placeholder="輸入你的臨場話術（不花費能量，按 Enter 發言）…"
            :disabled="game.debateInterjecting"
            @keydown.enter.prevent="onSendInterjection"
          />
          <button type="button" class="btn-send" :disabled="game.debateInterjecting || interjectText.trim().length < 2" @click="onSendInterjection">
            {{ game.debateInterjecting ? '判定中…' : '發言！' }}
          </button>
          <button type="button" class="close-x" @click="showInterjectBox = false">✕</button>
        </div>

        <div class="spire-dock">
          <!-- 左下角：發光爐火能量晶球 + 自由插嘴 -->
          <div class="dock-left">
            <div class="energy-orb" :class="{ empty: sess.ap <= 0 }" :title="`本回合能量 ${sess.ap} / ${sess.maxAp}`">
              <span class="orb-val">{{ sess.ap }}<em>/{{ sess.maxAp }}</em></span>
              <small>能量</small>
            </div>
            <button
              type="button"
              class="btn-interject"
              :disabled="sess.freeInterjectionsLeft <= 0 || sess.phase !== 'player_turn'"
              @click="showInterjectBox = !showInterjectBox"
            >
              ⚡ 自由插嘴 ({{ sess.freeInterjectionsLeft }})
            </button>
          </div>

          <!-- 正中下方：弧形扇面《爐石傳說》實體手牌（3D 翻牌抽卡＋翠綠可出光暈＋傳說盤龍框！） -->
          <div class="dock-center-hand" :class="{ discarding: discardingHand }">
            <div
              v-for="(inst, idx) in sess.hand"
              :key="inst.uid"
              class="hand-slot"
              :class="{
                'draw-flip-in': freshlyDrawnMap[inst.uid] !== undefined,
                'discard-sweep-out': discardingHand,
              }"
              :style="fanCardStyle(idx, sess.hand.length, inst.uid)"
              @mouseenter="onHoverCard(inst.uid)"
              @mouseleave="hoveredCardUid === inst.uid && (hoveredCardUid = null)"
              @click="onPlayCard(inst)"
            >
              <HearthDebateCard
                :card-id="inst.cardId"
                :upgrade-level="inst.upgradeLevel"
                :effective-cost="effectiveCardCost(sess, inst)"
                :custom-name="inst.customName"
                :custom-icon="inst.customIcon"
                :custom-desc="inst.customDesc"
                :is-ability="!!inst.fromAbility"
                :is-temp="!!inst.isTemp"
                :playable="canPlayCard(inst.uid)"
                :disabled="!canPlayCard(inst.uid)"
                :target-hint="
                  DEBATE_CARDS[inst.cardId]?.target === 'enemy_arg'
                    ? `🎯 ${sess.enemyArgs.find((a) => a.uid === smartTargetArgForCard(inst.cardId))?.name ?? '需論點'}`
                    : undefined
                "
                size="hand"
              />
            </div>

            <div v-if="sess.hand.length === 0 && !discardingHand" class="empty-hand-tip">
              手牌已出盡，點擊右側「結束回合」進入下一輪抽牌
            </div>
          </div>

          <!-- 右下角：爐石同款「結束回合」按鈕 ＋ 精雕燙金卡背抽牌堆／棄牌堆 -->
          <div class="dock-right">
            <button
              type="button"
              class="btn-end-turn"
              :disabled="sess.phase !== 'player_turn' || discardingHand"
              @click="onEndTurnWithAnim"
            >
              結束回合
            </button>

            <div class="piles-cluster">
              <button
                type="button"
                class="pile-stack draw-pile"
                :class="{ pulse: drawPulse, reshuffle: reshuffleBanner }"
                title="抽牌堆（點擊查看待抽卡牌；抽空將自動洗入棄牌堆繼續抽）"
                @click="inspectPile = 'draw'"
              >
                <span class="stack-card back-2" />
                <span class="stack-card back-1" />
                <span class="stack-card top-face" :style="{ backgroundImage: `url(${CARD_BACK_URL})` }">
                  <span class="pile-cap">抽牌堆</span>
                </span>
                <span class="pile-badge">{{ sess.drawPile.length }}</span>
              </button>

              <button
                type="button"
                class="pile-stack discard-pile"
                :class="{ pulse: discardPulse, reshuffle: reshuffleBanner }"
                title="棄牌堆（點擊查看已棄卡牌；抽牌堆空時將自動重洗回抽牌堆）"
                @click="inspectPile = 'discard'"
              >
                <span class="stack-card back-2" />
                <span class="stack-card back-1" />
                <span class="stack-card top-face discard-tint" :style="{ backgroundImage: `url(${CARD_BACK_URL})` }">
                  <span class="pile-cap">棄牌堆</span>
                </span>
                <span class="pile-badge">{{ sess.discardPile.length }}</span>
              </button>

              <button
                v-if="sess.exhaustPile.length > 0"
                type="button"
                class="exhaust-pill"
                title="點擊查看本場已消耗移出的卡牌"
                @click="inspectPile = 'exhaust'"
              >
                🔥 {{ sess.exhaustPile.length }}
              </button>
            </div>
          </div>
        </div>
      </footer>

      <!-- ═══ 戰後結算＋爐石「進行選擇（發現）」風格 3 選 1 話術頓悟！ ═══ -->
      <section v-else-if="sess.phase === 'ended'" class="ended-overlay">
        <div class="ended-banner-ribbon" :class="`st-${sess.status}`">{{ winTitle() }}</div>
        <div v-if="sess.status === 'victory' && sess.goalExecution?.executed" class="ended-goal-card">
          <div class="egc-head">🏆 {{ sess.goalExecution.headline }}</div>
          <p v-if="sess.goalExecution.detail" class="egc-detail">{{ sess.goalExecution.detail }}</p>
          <div v-if="sess.freeFulfillPending" class="egc-pending">✨ 正在依自由約定結算真實後續影響…</div>
          <ul v-else-if="sess.freeFulfillNotes?.length" class="egc-free-list">
            <li v-for="(note, idx) in sess.freeFulfillNotes" :key="idx">{{ note }}</li>
          </ul>
        </div>
        <p class="ended-summary">{{ sess.summaryText }}</p>
        <div class="ended-meta">
          <span>⏱️ 歷時 {{ sess.round }} 回合</span>
          <span>👀 圍觀路人 {{ sess.spectatorCount }} 人</span>
          <span>📖 已寫入冒險日誌與 NPC 記憶</span>
        </div>

        <div v-if="sess.status === 'victory' && sess.insightChoices?.length && !sess.insightClaimed" class="discover-section">
          <div class="discover-ribbon">✨ 話術頓悟・進行選擇（收錄進典籍，重複自動升階至 ++）</div>
          <div class="discover-cards">
            <div
              v-for="(cid, idx) in sess.insightChoices"
              :key="`${cid}-${idx}`"
              class="discover-choice"
              @mouseenter="playDebateCardHover()"
              @click="game.claimDebateInsightAction(cid)"
            >
              <span class="discover-badge">{{ insightBadge(cid) }}</span>
              <HearthDebateCard
                :card-id="cid"
                :upgrade-level="Math.min(DEBATE_MAX_UPGRADE, Math.max(0, (profile?.collection[cid] ?? -1) + 1))"
                :playable="true"
                size="discover"
              />
            </div>
          </div>
          <button type="button" class="btn-skip" @click="game.claimDebateInsightAction(null)">跳過選牌，改領社交經驗 (+10 EXP)</button>
        </div>

        <div class="ended-foot">
          <button type="button" class="btn-sec" @click="game.openDebateDeckDialog()">📖 翻開話術典籍</button>
          <button type="button" class="btn-done" @click="game.closeDebate()">✅ 結束並返回街景</button>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
@keyframes pulse { 0%,100% { transform: scale(1); } 50% { transform: scale(1.1); } }

/* ═══ 全屏獨立高精 3D 舌戰舞台 ═══ */
.debate-stage-fullscreen {
  position: fixed; inset: 0; z-index: 260;
  background: #120b07;
  overflow: hidden;
  user-select: none;
  font-family: 'Noto Serif TC', 'LXGW WenKai TC', Georgia, serif;
}
.arena-3d-canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
.arena-vignette {
  position: absolute; inset: 0; pointer-events: none;
  background: radial-gradient(ellipse at 50% 44%, rgba(0, 0, 0, 0) 46%, rgba(10, 5, 2, 0.56) 100%);
}

/* 極簡暗金頂條 */
.slim-topbar {
  position: absolute; top: 0; left: 0; right: 0; z-index: 25;
  height: 44px; padding: 0 18px;
  display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 12px;
  background: linear-gradient(180deg, rgba(18, 10, 6, 0.9) 0%, rgba(18, 10, 6, 0.42) 78%, rgba(18, 10, 6, 0) 100%);
  color: #f6e7c8;
}
.tb-left { display: flex; align-items: center; gap: 10px; min-width: 0; }
.venue-pill {
  padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 800;
  background: rgba(212, 161, 77, 0.2); border: 1px solid rgba(212, 161, 77, 0.58);
  color: #ffe3a3; white-space: nowrap;
}
.tb-topic { font-size: 13px; color: #f0dec0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-shadow: 0 1px 4px #000; }
.tb-mid { display: flex; justify-content: center; }
.round-crest {
  padding: 3px 16px; border-radius: 999px; font-size: 12.5px; font-weight: 900; letter-spacing: 1px;
  background: linear-gradient(180deg, #543418, #28170a);
  border: 1.5px solid #dfa951; color: #ffe8aa;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.5);
}
.tb-right { display: flex; justify-content: flex-end; align-items: center; gap: 7px; }
.spec-pill {
  padding: 3px 9px; border-radius: 999px; font-size: 12px; font-weight: 700;
  background: rgba(34, 22, 13, 0.78); border: 1px solid rgba(212, 161, 77, 0.38); color: #edd7b0;
}
.gold-btn {
  padding: 4px 11px; border-radius: 8px; font-size: 12px; font-weight: 800; cursor: pointer;
  background: rgba(42, 26, 14, 0.88); color: #fce8c3; border: 1px solid rgba(212, 161, 77, 0.58);
  transition: filter 0.15s;
}
.gold-btn:hover { filter: brightness(1.18); }
.gold-btn.danger { color: #ffb3a7; border-color: rgba(214, 86, 72, 0.6); }

/* 爐石經典：回合切換發光捲軸橫幅 */
.turn-banner {
  position: absolute; top: 34%; left: 50%; transform: translate(-50%, -50%); z-index: 55;
  padding: 12px 54px; border-radius: 999px; pointer-events: none;
  font-size: 26px; font-weight: 900; letter-spacing: 4px; color: #fffdf2;
  text-shadow: 0 3px 10px rgba(0, 0, 0, 0.85);
  box-shadow: 0 12px 38px rgba(0, 0, 0, 0.65);
}
.turn-banner.tb-player {
  background: linear-gradient(90deg, rgba(24, 58, 122, 0) 0%, rgba(35, 96, 196, 0.94) 22%, rgba(35, 96, 196, 0.94) 78%, rgba(24, 58, 122, 0) 100%);
  border-top: 2px solid #8ad2ff; border-bottom: 2px solid #8ad2ff;
}
.turn-banner.tb-enemy {
  background: linear-gradient(90deg, rgba(112, 22, 22, 0) 0%, rgba(168, 32, 24, 0.94) 22%, rgba(168, 32, 24, 0.94) 78%, rgba(112, 22, 22, 0) 100%);
  border-top: 2px solid #ff9c7a; border-bottom: 2px solid #ff9c7a;
}
.banner-sweep-enter-active { animation: bannerIn 0.35s cubic-bezier(0.22, 1, 0.36, 1); }
.banner-sweep-leave-active { animation: bannerOut 0.32s ease-in forwards; }
@keyframes bannerIn { 0% { opacity: 0; transform: translate(-50%, -50%) scale(0.72); } 100% { opacity: 1; transform: translate(-50%, -50%) scale(1); } }
@keyframes bannerOut { 0% { opacity: 1; transform: translate(-50%, -50%) scale(1); } 100% { opacity: 0; transform: translate(-50%, -50%) scale(1.12); } }

/* ═══ 角色頭頂數據＋大號對話氣泡論點層 ═══ */
.anchors-layer { position: absolute; inset: 0; z-index: 15; pointer-events: none; }

.crowd-quip {
  position: absolute; transform: translate(-50%, -100%);
  padding: 4px 11px; border-radius: 999px; font-size: 11.5px; font-weight: 700;
  background: rgba(25, 17, 11, 0.85); color: #f6e7c8; border: 1px solid rgba(212, 161, 77, 0.48);
  white-space: nowrap; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.42);
}

.overhead-box {
  position: absolute; transform: translate(-50%, -100%);
  display: flex; flex-direction: column; align-items: center; gap: 6px;
}
.overhead-card {
  pointer-events: auto; padding: 8px 12px; border-radius: 12px;
  background: rgba(24, 15, 9, 0.88); backdrop-filter: blur(8px);
  border: 1.5px solid rgba(218, 168, 86, 0.72);
  box-shadow: 0 10px 26px rgba(0, 0, 0, 0.58), inset 0 1px 0 rgba(255, 232, 178, 0.2);
  color: #f8ebd0;
}
.player-card { width: 228px; }
.enemy-card { width: 274px; }

.oh-title-row { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; margin-bottom: 5px; }
.oh-name { font-size: 14px; font-weight: 900; color: #fff5df; }
.oh-tier { font-size: 10.5px; color: #dec495; background: rgba(214, 166, 86, 0.16); padding: 1px 6px; border-radius: 999px; }
.oh-mood { font-size: 10px; font-weight: 800; padding: 1px 6px; border-radius: 999px; background: rgba(255, 255, 255, 0.12); color: #fce8c3; margin-left: auto; }
.oh-mood.mood-charm { background: #a82468; color: #ffeef7; }
.oh-mood.mood-ult { background: #b51d1d; color: #fff0e8; animation: pulse 0.9s infinite; }

.oh-sub-pills { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 6px; }
.oh-pill { font-size: 10.5px; font-weight: 700; padding: 1px 7px; border-radius: 999px; }
.oh-pill.arch { background: rgba(212, 161, 77, 0.16); color: #edd4a6; }
.oh-pill.shield { background: rgba(59, 130, 214, 0.28); color: #a8d4ff; border: 1px solid rgba(90, 160, 240, 0.45); }
.oh-pill.dom { background: rgba(224, 82, 42, 0.34); color: #ffc19e; border: 1px solid rgba(240, 110, 60, 0.5); }
.oh-pill.charm { background: rgba(212, 56, 125, 0.32); color: #ffb3d6; }

.tri-bars { display: flex; flex-direction: column; gap: 5px; }
.oh-bar { display: flex; flex-direction: column; gap: 2px; }
.oh-bar-meta { display: flex; justify-content: space-between; font-size: 11px; font-weight: 800; color: #f4e2be; }
.oh-bar-meta em { font-style: normal; margin-left: 4px; padding: 0 5px; border-radius: 999px; background: #df3a84; color: #fff; font-size: 9.5px; }
.oh-track {
  position: relative; height: 8px; border-radius: 999px;
  background: rgba(0, 0, 0, 0.52); overflow: hidden; border: 1px solid rgba(255, 224, 160, 0.2);
}
/* 白色延遲掉血緩衝條 */
.oh-trail {
  position: absolute; inset: 0 auto 0 0; border-radius: 999px;
  background: rgba(255, 252, 232, 0.88);
  transition: width 0.55s cubic-bezier(0.22, 1, 0.36, 1);
}
.oh-fill { position: relative; z-index: 2; height: 100%; border-radius: 999px; transition: width 0.22s ease; }
.oh-bar.resolve .oh-fill { background: linear-gradient(90deg, #c93333, #f2685a); box-shadow: 0 0 8px rgba(242, 104, 90, 0.55); }
.oh-bar.logic .oh-fill { background: linear-gradient(90deg, #2b74c7, #68b5ff); box-shadow: 0 0 8px rgba(104, 181, 255, 0.5); }
.oh-bar.intimidate .oh-fill { background: linear-gradient(90deg, #cc3525, #ff8b42); box-shadow: 0 0 8px rgba(255, 139, 66, 0.5); }
.oh-bar.charm .oh-fill { background: linear-gradient(90deg, #d13885, #ff8ac4); box-shadow: 0 0 8px rgba(255, 138, 196, 0.55); }
.oh-bar.charm.wavering .oh-track { box-shadow: 0 0 11px rgba(255, 110, 180, 0.78); }

.intent-crest {
  pointer-events: auto;
  display: inline-flex; align-items: center; gap: 6px; padding: 4px 14px; border-radius: 999px;
  background: linear-gradient(180deg, rgba(72, 38, 18, 0.96), rgba(34, 18, 9, 0.96));
  border: 1.5px solid #ecc062; color: #ffebc0;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.58);
  font-size: 13px; font-weight: 800;
}
.intent-crest.ult {
  background: linear-gradient(180deg, #9e1818, #5c0c0c);
  border-color: #ff9c7a; color: #fff4ec; animation: pulse 0.95s infinite;
}
.ic-em { font-size: 17px; }
.ic-val { padding: 0 7px; border-radius: 999px; background: rgba(255, 220, 140, 0.24); color: #ffe38e; font-size: 13.5px; }

/* 角色實時互懟對話氣泡 */
.speech-bubble {
  max-width: 280px; padding: 7px 13px; border-radius: 14px;
  background: linear-gradient(180deg, #fffdf5, #f5e6c4); color: #291a0d;
  border: 2px solid #c99642; font-size: 12.5px; font-weight: 800; line-height: 1.42;
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.45); text-align: center;
}
.bubble-enemy { border-color: #c75a42; background: linear-gradient(180deg, #fff8f4, #f5ddd2); }
.pop-bubble-enter-active { animation: bubblePop 0.28s cubic-bezier(0.22, 1.25, 0.36, 1); }
.pop-bubble-leave-active { transition: opacity 0.22s; }
.pop-bubble-leave-to { opacity: 0; }
@keyframes bubblePop { 0% { opacity: 0; transform: scale(0.72) translateY(8px); } 100% { opacity: 1; transform: scale(1) translateY(0); } }

/* ═══ 大號漫畫「對話氣泡式」外圍論點區（左／右懸浮清晰展示，位於頭頂狀態卡下方零重疊！） ═══ */
.arg-bubbles-dock {
  position: absolute; top: clamp(276px, 35vh, 320px); z-index: 20;
  width: min(238px, 19vw);
  max-height: calc(100vh - 536px); overflow-y: auto;
  display: flex; flex-direction: column; gap: 8px;
  pointer-events: auto;
}
.dock-arg-left { left: 16px; align-items: flex-start; }
.dock-arg-right { right: 16px; align-items: flex-end; }
.arg-dock-cap {
  padding: 2px 10px; border-radius: 999px; font-size: 11px; font-weight: 800;
  background: rgba(24, 15, 9, 0.8); color: #f2d59b; border: 1px solid rgba(212, 161, 77, 0.45);
}

.arg-bubble {
  position: relative; width: 100%; text-align: left;
  padding: 10px 12px; border-radius: 16px;
  background: linear-gradient(180deg, rgba(252, 245, 228, 0.96), rgba(236, 217, 178, 0.96));
  color: #2c1d0f;
  border: 2.5px solid #a87b3c;
  box-shadow: 0 10px 24px rgba(0, 0, 0, 0.48), inset 0 1px 0 rgba(255, 255, 255, 0.75);
  cursor: pointer;
  transition: transform 0.16s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.16s;
}
.arg-bubble:hover { transform: translateY(-3px) scale(1.02); box-shadow: 0 14px 28px rgba(0, 0, 0, 0.56); }
.arg-bubble.self { border-color: #3b82d6; background: linear-gradient(180deg, #f2f8ff, #dcebff); }
.arg-bubble.enemy.cat-flaw {
  border-color: #f59e0b; background: linear-gradient(180deg, #fff9e3, #ffe5a8);
  animation: flawGlow 1.9s ease-in-out infinite;
}
@keyframes flawGlow {
  0%, 100% { box-shadow: 0 8px 22px rgba(245, 158, 11, 0.35); }
  50% { box-shadow: 0 8px 28px rgba(245, 158, 11, 0.78), 0 0 0 3px rgba(251, 191, 36, 0.45); }
}
.arg-bubble.enemy.cat-pressure { border-color: #c73c2e; background: linear-gradient(180deg, #fff5f2, #fad9d0); }
.arg-bubble.enemy.cat-shield { border-color: #4678b5; background: linear-gradient(180deg, #f3f8ff, #d9e7fa); }
.arg-bubble.selected {
  border-color: #ffbd2e !important;
  box-shadow: 0 0 0 3px rgba(255, 200, 56, 0.75), 0 14px 32px rgba(0, 0, 0, 0.62) !important;
  transform: scale(1.03);
}

.ab-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-bottom: 4px; }
.ab-ic { font-size: 18px; line-height: 1; }
.ab-name { font-size: 13.5px; font-weight: 900; color: #241508; }
.ab-cat {
  font-size: 10px; font-weight: 800; padding: 1px 6px; border-radius: 999px;
  background: rgba(94, 58, 22, 0.16); color: #6e3b10;
}
.cat-flaw .ab-cat { background: #d97706; color: #fff; }
.ab-hp {
  margin-left: auto; padding: 1px 8px; border-radius: 999px;
  background: #3d2410; color: #ffe28a; font-size: 11.5px; font-weight: 900;
}
.ab-sh { padding: 1px 6px; border-radius: 999px; background: #1e4b85; color: #cde6ff; font-size: 10.5px; font-weight: 800; }
.ab-desc { margin: 0; font-size: 11.5px; line-height: 1.42; color: #3d2a18; font-weight: 600; }
.ab-lock-tag {
  display: inline-block; margin-top: 5px; padding: 1px 8px; border-radius: 999px;
  background: #b5450b; color: #fff8e2; font-size: 10.5px; font-weight: 900;
}

/* 對話氣泡指向兩側角色的尖角尾巴 */
.ab-tail {
  position: absolute; top: 18px; width: 14px; height: 14px;
  background: inherit; border-right: 2.5px solid; border-top: 2.5px solid; border-color: inherit;
}
.ab-tail.tail-right { right: -9px; transform: rotate(45deg); }
.ab-tail.tail-left { left: -9px; transform: rotate(-135deg); }

/* 實體爐石卡飛行殘影 */
.flying-hs-card {
  position: absolute; left: 50%; bottom: 130px; pointer-events: none; z-index: 48;
}
.fly-to-right { animation: hsFlyRight 0.54s cubic-bezier(0.22, 1, 0.36, 1) forwards; }
.fly-to-left { animation: hsFlyLeft 0.54s cubic-bezier(0.22, 1, 0.36, 1) forwards; }
@keyframes hsFlyRight {
  0% { transform: translate(-50%, 30px) scale(0.95) rotate(0deg); opacity: 1; }
  36% { transform: translate(-50%, -175px) scale(1.16) rotate(-4deg); opacity: 1; }
  74% { transform: translate(115%, -190px) scale(0.92) rotate(14deg); opacity: 0.95; }
  100% { transform: translate(270%, 70px) scale(0.25) rotate(36deg); opacity: 0; }
}
@keyframes hsFlyLeft {
  0% { transform: translate(-50%, 30px) scale(0.95) rotate(0deg); opacity: 1; }
  36% { transform: translate(-50%, -160px) scale(1.14) rotate(3deg); opacity: 1; }
  74% { transform: translate(-170%, -165px) scale(0.92) rotate(-12deg); opacity: 0.95; }
  100% { transform: translate(240%, 70px) scale(0.25) rotate(30deg); opacity: 0; }
}

.stage-popup {
  position: absolute; transform: translate(-50%, -100%); z-index: 50;
  font-size: 23px; font-weight: 900;
  text-shadow: 0 3px 10px rgba(0, 0, 0, 0.9), 0 0 2px #000;
  white-space: nowrap; animation: popFloat 1.36s ease-out forwards;
}
.tone-logic { color: #7cc4ff; }
.tone-intimidate { color: #ff8552; }
.tone-charm { color: #ff94ca; }
.tone-shield { color: #86efac; }
.tone-hurt { color: #ff6b6b; }
.tone-info { color: #ffe58f; }
@keyframes popFloat {
  0% { opacity: 0; transform: translate(-50%, -50%) scale(0.68); }
  18% { opacity: 1; transform: translate(-50%, -115%) scale(1.2); }
  80% { opacity: 1; transform: translate(-50%, -185%) scale(1); }
  100% { opacity: 0; transform: translate(-50%, -240%) scale(0.92); }
}

.coin-banner {
  position: absolute; top: 60px; left: 50%; transform: translateX(-50%); z-index: 45;
  padding: 8px 20px; border-radius: 999px;
  background: rgba(26, 16, 9, 0.95); color: #ffe4a3;
  border: 1.5px solid #e6b45c; font-weight: 800; font-size: 13.5px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.52);
}

/* ═══ 爐石×殺戮尖塔底部操控區 ═══ */
.spire-bottom {
  position: absolute; left: 0; right: 0; bottom: 0; z-index: 30;
  pointer-events: none; padding: 0 18px 12px;
  display: flex; flex-direction: column; align-items: center; gap: 8px;
  background: linear-gradient(0deg, rgba(14, 8, 4, 0.78) 0%, rgba(14, 8, 4, 0.2) 56%, rgba(14, 8, 4, 0) 100%);
}
.interject-float {
  pointer-events: auto; width: min(560px, 92vw);
  display: flex; gap: 8px; align-items: center; padding: 6px 12px; border-radius: 999px;
  background: rgba(30, 19, 11, 0.96); border: 1.5px solid #e0a748;
  box-shadow: 0 10px 26px rgba(0, 0, 0, 0.58);
}
.interject-float input { flex: 1; border: none; background: transparent; font-size: 13px; color: #fff6e2; outline: none; }
.interject-float input::placeholder { color: rgba(240, 218, 180, 0.55); }
.btn-send { padding: 5px 14px; border-radius: 999px; border: 1px solid #f4cc77; background: linear-gradient(180deg, #c97b24, #8b4b0e); color: #fff9eb; font-weight: 800; font-size: 12px; cursor: pointer; }
.btn-send:disabled { opacity: 0.45; cursor: not-allowed; }

.spire-dock {
  width: 100%; max-width: 1320px;
  display: grid; grid-template-columns: 162px 1fr 224px; align-items: flex-end; gap: 10px;
}

.dock-left {
  pointer-events: auto;
  display: flex; flex-direction: column; align-items: center; gap: 9px; padding-bottom: 6px;
}
.energy-orb {
  width: 86px; height: 86px; border-radius: 50%;
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  background: radial-gradient(circle at 32% 28%, #fff1b8 0%, #e4912a 46%, #6e2d08 100%);
  border: 3px solid #f6cf78;
  box-shadow: 0 0 24px rgba(242, 164, 52, 0.72), inset 0 -8px 14px rgba(56, 20, 4, 0.58);
  color: #fffef7; text-shadow: 0 2px 5px rgba(0, 0, 0, 0.72);
  transition: filter 0.2s;
}
.energy-orb.empty { filter: grayscale(0.75) brightness(0.72); box-shadow: 0 4px 12px rgba(0, 0, 0, 0.4); }
.orb-val { font-size: 28px; font-weight: 900; line-height: 1; }
.orb-val em { font-style: normal; font-size: 14px; opacity: 0.9; }
.energy-orb small { font-size: 10.5px; font-weight: 800; opacity: 0.92; letter-spacing: 0.5px; }
.btn-interject {
  padding: 6px 13px; border-radius: 999px; border: 1.5px solid #d49d46;
  background: linear-gradient(180deg, rgba(58, 36, 18, 0.94), rgba(34, 20, 10, 0.95));
  color: #ffe6ad; font-size: 12px; font-weight: 800; cursor: pointer;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.45); white-space: nowrap;
}
.btn-interject:hover:not(:disabled) { border-color: #ffd97d; filter: brightness(1.15); }
.btn-interject:disabled { opacity: 0.42; cursor: not-allowed; }

/* 正中下方：弧形扇面《爐石傳說》實體手牌 + 3D 翻牌入槽動畫 */
.dock-center-hand {
  pointer-events: none; perspective: 1100px;
  display: flex; justify-content: center; align-items: flex-end;
  min-height: 236px; padding: 18px 10px 4px;
}
.hand-slot {
  pointer-events: auto;
  margin: 0 -14px;
  cursor: pointer;
  transform-origin: center bottom;
  transform: translateY(var(--fan-y, 0px)) rotate(var(--fan-deg, 0deg)) scale(var(--fan-scale, 1));
  transition: transform 0.2s cubic-bezier(0.22, 1.15, 0.36, 1);
}
.hand-slot.draw-flip-in {
  animation: hsDrawFlipIn 0.46s cubic-bezier(0.2, 0.92, 0.25, 1) both;
}
@keyframes hsDrawFlipIn {
  0% {
    opacity: 0;
    transform: translate(380px, 80px) rotate(28deg) rotateY(165deg) scale(0.32);
  }
  58% {
    opacity: 1;
    transform: translate(60px, -24px) rotate(6deg) rotateY(20deg) scale(0.92);
  }
  100% {
    opacity: 1;
    transform: translateY(var(--fan-y, 0px)) rotate(var(--fan-deg, 0deg)) rotateY(0deg) scale(var(--fan-scale, 1));
  }
}
.hand-slot.discard-sweep-out {
  animation: hsDiscardSweep 0.3s ease-in forwards !important;
  pointer-events: none;
}
@keyframes hsDiscardSweep {
  0% { opacity: 1; transform: translateY(var(--fan-y, 0px)) rotate(var(--fan-deg, 0deg)) scale(1); }
  100% { opacity: 0; transform: translate(380px, 90px) rotate(36deg) rotateY(-120deg) scale(0.26); }
}

.empty-hand-tip {
  pointer-events: auto; align-self: center; padding: 8px 18px; border-radius: 999px;
  background: rgba(24, 15, 9, 0.88); color: #fce8c3; font-size: 12.5px; font-weight: 700;
  border: 1px solid rgba(212, 162, 84, 0.55);
}

/* 右下角：爐石金黃結束回合鈕 ＋ 精雕燙金爐火卡背牌堆 */
.dock-right {
  pointer-events: auto;
  display: flex; flex-direction: column; align-items: flex-end; gap: 10px; padding-bottom: 4px;
}
.btn-end-turn {
  width: 164px; padding: 11px 16px; border-radius: 999px;
  border: 2.5px solid #fff0a8;
  background: linear-gradient(180deg, #e0bb38 0%, #b57b14 54%, #7d4a08 100%);
  color: #2b1704; font-size: 16px; font-weight: 900; letter-spacing: 2px;
  text-shadow: 0 1px 0 rgba(255, 245, 196, 0.7);
  cursor: pointer; box-shadow: 0 8px 22px rgba(0, 0, 0, 0.56), inset 0 2px 3px rgba(255, 255, 255, 0.55);
  transition: transform 0.14s, filter 0.14s;
}
.btn-end-turn:hover:not(:disabled) { transform: translateY(-2px) scale(1.03); filter: brightness(1.1); }
.btn-end-turn:disabled { opacity: 0.45; cursor: not-allowed; }

.piles-cluster { display: flex; align-items: flex-end; gap: 14px; }
.pile-stack {
  position: relative; width: 78px; height: 104px; padding: 0; border: none; background: transparent;
  cursor: pointer; transition: transform 0.16s;
}
.pile-stack:hover { transform: translateY(-5px) scale(1.04); }
.pile-stack.pulse { animation: pileBump 0.36s ease; }
.pile-stack.reshuffle .top-face { box-shadow: 0 0 26px #ffd666; border-color: #ffd666; }
@keyframes pileBump {
  0% { transform: scale(1); }
  45% { transform: scale(1.18) rotate(-4deg); }
  100% { transform: scale(1); }
}
.stack-card { position: absolute; inset: 0; border-radius: 10px; border: 2px solid #d4a14d; }
.draw-pile .back-2 { transform: translate(-5px, -5px); background: #26160b; }
.draw-pile .back-1 { transform: translate(-2.5px, -2.5px); background: #3b2312; }
.discard-pile .back-2 { transform: translate(5px, -5px); background: #2e1510; }
.discard-pile .back-1 { transform: translate(2.5px, -2.5px); background: #4a2219; }
.top-face {
  background-size: cover; background-position: center;
  display: flex; align-items: flex-end; justify-content: center; padding-bottom: 5px;
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.58);
}
.discard-tint { filter: sepia(0.35) brightness(0.82); }
.pile-cap {
  padding: 1px 7px; border-radius: 999px; font-size: 10px; font-weight: 900;
  background: rgba(18, 10, 5, 0.86); color: #ffe4a3; border: 1px solid rgba(212, 161, 77, 0.65);
}
.pile-badge {
  position: absolute; top: -9px; right: -9px; min-width: 26px; height: 26px; padding: 0 6px;
  border-radius: 999px; display: grid; place-items: center;
  background: linear-gradient(180deg, #3b2412, #1a0f07); color: #ffe399; border: 2px solid #f0be5b;
  font-size: 12.5px; font-weight: 900; box-shadow: 0 4px 10px rgba(0, 0, 0, 0.55);
}
.exhaust-pill {
  padding: 4px 8px; border-radius: 999px; border: 1.5px solid #a85426;
  background: rgba(45, 22, 12, 0.92); color: #ffb982; font-size: 11px; font-weight: 800; cursor: pointer;
}

/* 開場簡報卡 */
.opening-card {
  position: absolute; left: 50%; bottom: 18px; transform: translateX(-50%); z-index: 32;
  width: min(780px, 94vw); padding: 14px 18px; border-radius: 14px;
  background: rgba(26, 16, 10, 0.94); backdrop-filter: blur(10px);
  border: 2px solid #d4a14d; box-shadow: 0 16px 40px rgba(0, 0, 0, 0.62);
  color: #f7e9cc; display: flex; flex-direction: column; gap: 9px;
}
.opening-head { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; }
.adv-badge { padding: 3px 11px; border-radius: 999px; font-size: 12px; font-weight: 800; color: #fff; }
.adv-pos2 { background: #1e7a46; }
.adv-pos1 { background: #2e8b57; }
.adv-even { background: #7a5c38; }
.adv-neg1 { background: #b85d19; }
.adv-neg2 { background: #a82020; }
.rec-pill, .src-pill { font-size: 11.5px; padding: 2px 9px; border-radius: 999px; background: rgba(212, 161, 77, 0.16); color: #f4deb6; font-weight: 600; border: 1px solid rgba(212, 161, 77, 0.35); }
.adv-reason { margin: 0; font-size: 13px; color: #ebd7b3; line-height: 1.48; }
.opening-foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; padding-top: 8px; border-top: 1px solid rgba(212, 161, 77, 0.24); }
.preset-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; }
.p-lbl { font-size: 12px; color: #d4b98d; }
.p-btn { padding: 4px 9px; font-size: 11.5px; border-radius: 7px; border: 1px solid rgba(212, 161, 77, 0.42); background: rgba(54, 34, 18, 0.85); color: #f7e6c4; cursor: pointer; }
.p-btn.on { background: #b56d22; color: #fffaf0; border-color: #f4cd78; }
.coin-actions { display: flex; gap: 8px; align-items: center; }
.btn-cancel, .btn-sec { padding: 7px 14px; border-radius: 8px; border: 1.5px solid rgba(212, 161, 77, 0.48); background: rgba(54, 34, 18, 0.88); color: #f5e2be; cursor: pointer; font-size: 13px; font-weight: 700; }
.btn-coin {
  display: inline-flex; align-items: center; gap: 6px; padding: 8px 20px; border-radius: 9px;
  border: 1.5px solid #f7d688; background: linear-gradient(180deg, #d69332, #9e5d14);
  color: #fffaf0; font-size: 14px; font-weight: 900; cursor: pointer;
  box-shadow: 0 6px 18px rgba(158, 93, 20, 0.45);
}
.btn-coin.spinning .coin-ic { display: inline-block; animation: flip 0.42s linear infinite; }
@keyframes flip { 0% { transform: rotateY(0deg); } 100% { transform: rotateY(360deg); } }

/* ═══ 戰後結算＋爐石「進行選擇（發現）」3 選 1 大卡殿堂 ═══ */
.ended-overlay {
  position: absolute; inset: 44px 0 0; z-index: 42;
  max-height: calc(100vh - 36px); overflow-y: auto;
  background: radial-gradient(circle at 50% 42%, rgba(28, 17, 10, 0.82), rgba(10, 6, 3, 0.92));
  backdrop-filter: blur(6px);
  display: flex; flex-direction: column; align-items: center; justify-content: flex-start; gap: 10px;
  padding: 16px 18px 24px; color: #f7e9cc; box-sizing: border-box;
}
.ended-banner-ribbon {
  padding: 8px 36px; border-radius: 999px; font-size: 22px; font-weight: 900; letter-spacing: 2px;
  background: linear-gradient(180deg, #4f3117, #26160a); border: 2px solid #ecc062;
  box-shadow: 0 8px 26px rgba(0, 0, 0, 0.6);
}
.ended-banner-ribbon.st-victory { color: #9effb8; border-color: #59ff88; }
.ended-banner-ribbon.st-forfeit { color: #fde68a; }
.ended-banner-ribbon.st-defeat { color: #fca5a5; border-color: #ef4444; }

/* 鎖定免疫血條 + 開場禁手警告 + 結算真實兌現成果卡 */
.oh-bar.locked { opacity: 0.72; }
.oh-bar.locked .oh-bar-meta span { text-decoration: line-through; color: #9ca3af; }
.locked-tag { color: #fca5a5 !important; font-size: 10.5px; }
.oh-locked-stripe {
  position: absolute; inset: 0;
  background: repeating-linear-gradient(
    -45deg,
    rgba(127, 29, 29, 0.75),
    rgba(127, 29, 29, 0.75) 5px,
    rgba(30, 20, 18, 0.9) 5px,
    rgba(30, 20, 18, 0.9) 10px
  );
}
.opening-goal-banner {
  padding: 6px 10px; border-radius: 8px;
  background: rgba(34, 92, 54, 0.34); border: 1px solid rgba(110, 231, 183, 0.42);
  font-size: 12px; color: #d1fae5; line-height: 1.45;
}
.opening-lock-warn {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px;
  padding: 7px 11px; border-radius: 8px;
  background: rgba(127, 29, 29, 0.42); border: 1px solid rgba(248, 113, 113, 0.58);
  font-size: 12px; color: #fee2e2; line-height: 1.45;
}
.olw-title { font-weight: 900; color: #fca5a5; }
.olw-fix-btn {
  padding: 3px 10px; border-radius: 999px; border: 1px solid #fde047;
  background: linear-gradient(180deg, #b45309, #78350f); color: #fef9c3;
  font-size: 11.5px; font-weight: 800; cursor: pointer;
}
.p-btn.warn { opacity: 0.6; border-color: rgba(248, 113, 113, 0.55); }
.p-btn.warn em { font-style: normal; margin-left: 2px; font-size: 10px; }

.ended-goal-card {
  width: min(680px, 92vw); padding: 12px 18px; border-radius: 12px;
  background: linear-gradient(180deg, rgba(22, 72, 42, 0.78), rgba(14, 44, 27, 0.88));
  border: 1.5px solid #6ee7b7; box-shadow: 0 8px 26px rgba(16, 185, 129, 0.25);
  display: flex; flex-direction: column; gap: 6px; text-align: left;
}
.egc-head { font-size: 15.5px; font-weight: 900; color: #a7f3d0; }
.egc-detail { margin: 0; font-size: 13px; color: #ecfdf5; line-height: 1.55; }
.egc-pending { font-size: 12px; color: #fde68a; animation: pulse 1.2s ease-in-out infinite; }
.egc-free-list { margin: 2px 0 0; padding-left: 18px; font-size: 12.5px; color: #fef3c7; line-height: 1.55; }

.ended-summary { margin: 0; max-width: 720px; font-size: 14px; line-height: 1.6; text-align: center; color: #f6e7c8; white-space: pre-line; }
.ended-meta { display: flex; flex-wrap: wrap; justify-content: center; gap: 14px; font-size: 12.5px; color: #d6bc8e; }

.discover-section {
  display: flex; flex-direction: column; align-items: center; gap: 14px; margin: 4px 0;
}
.discover-ribbon {
  padding: 6px 26px; border-radius: 999px; font-size: 14px; font-weight: 900;
  background: linear-gradient(180deg, #e5c687, #b5893f); color: #2b1807;
  border: 2px solid #fff1c2; box-shadow: 0 0 22px rgba(84, 172, 255, 0.65);
}
.discover-cards { display: flex; flex-wrap: wrap; justify-content: center; gap: 26px; padding: 14px 8px 4px; }
.discover-choice {
  display: flex; flex-direction: column; align-items: center; gap: 8px; cursor: pointer;
  transition: transform 0.2s cubic-bezier(0.22, 1.2, 0.36, 1);
}
.discover-choice:hover { transform: translateY(-10px) scale(1.06); }
.discover-badge {
  padding: 2px 12px; border-radius: 999px; font-size: 12px; font-weight: 900;
  background: linear-gradient(180deg, #b85c14, #7a3406); color: #fff6d6; border: 1.5px solid #ffd478;
}
.btn-skip {
  padding: 5px 14px; border-radius: 999px; border: 1px solid rgba(212, 161, 77, 0.48);
  background: rgba(45, 28, 14, 0.85); color: #ebd2a6; font-size: 12px; cursor: pointer;
}
.ended-foot { display: flex; gap: 12px; margin-top: 4px; }
.btn-done {
  padding: 9px 22px; border-radius: 9px; border: 1.5px solid #f7d688;
  background: linear-gradient(180deg, #c27220, #7d3e0a); color: #fff9eb;
  font-weight: 900; cursor: pointer; font-size: 14px;
}

/* 牌堆檢視彈層 & 戰報抽屜 */
.pile-modal-wrap {
  position: fixed; inset: 0; z-index: 290;
  background: rgba(12, 7, 4, 0.68); backdrop-filter: blur(4px);
  display: grid; place-items: center; padding: 16px;
}
.pile-modal {
  width: min(860px, 96vw); max-height: 78vh; display: flex; flex-direction: column;
  border-radius: 14px; background: #26180e; color: #f6e7c8; border: 2px solid #d4a14d;
  box-shadow: 0 20px 52px rgba(0, 0, 0, 0.7); overflow: hidden;
}
.pile-modal-head {
  display: flex; justify-content: space-between; align-items: center; padding: 10px 16px;
  background: rgba(212, 161, 77, 0.16); border-bottom: 1px solid rgba(212, 161, 77, 0.3); font-size: 14px;
}
.pile-modal-grid {
  padding: 18px 14px; overflow-y: auto;
  display: flex; flex-wrap: wrap; justify-content: center; gap: 18px 14px;
}
.pile-empty { color: #c7ab7f; font-size: 13.5px; margin: 20px 0; }

.log-drawer {
  position: fixed; right: 14px; top: 54px; z-index: 48; width: 330px; max-height: 54vh;
  display: flex; flex-direction: column; border-radius: 12px;
  background: rgba(24, 15, 9, 0.95); backdrop-filter: blur(10px); color: #f6e7c8;
  border: 1.5px solid #d4a14d; box-shadow: 0 12px 32px rgba(0, 0, 0, 0.58);
}
.drawer-head { display: flex; justify-content: space-between; align-items: center; padding: 8px 12px; border-bottom: 1px solid rgba(212, 161, 77, 0.25); font-size: 12.5px; }
.drawer-body { overflow-y: auto; padding: 8px 12px; display: flex; flex-direction: column; gap: 6px; font-size: 11.5px; }
.log-row { display: flex; gap: 6px; line-height: 1.44; }
.log-rd { font-weight: 800; color: #e6b45c; flex: none; }
.log-row.act-player { color: #93c5fd; }
.log-row.act-enemy { color: #fca5a5; }
.log-row.act-crowd { color: #fde68a; }
.close-x { border: none; background: transparent; cursor: pointer; font-size: 15px; color: #e8cfa3; }

@media (max-width: 980px) {
  .slim-topbar { grid-template-columns: 1fr auto; }
  .tb-mid { display: none; }
  .arg-bubbles-dock { width: 195px; top: 58px; }
  .spire-dock { grid-template-columns: 1fr; gap: 4px; }
  .dock-left { flex-direction: row; justify-content: center; }
  .energy-orb { width: 62px; height: 62px; }
  .orb-val { font-size: 20px; }
  .dock-center-hand { min-height: 210px; overflow-x: auto; justify-content: flex-start; padding-left: 16px; }
  .dock-right { flex-direction: row; justify-content: space-between; align-items: center; width: 100%; }
}
@media (max-width: 720px) {
  .slim-topbar { padding: 0 8px; height: 42px; gap: 6px; }
  .tb-topic { display: none; }
  .venue-pill { font-size: 11px; padding: 2px 8px; }
  .gold-btn { font-size: 11px; padding: 3px 7px; }
  .overhead-card { min-width: 150px; max-width: 176px; padding: 6px 8px; }
  .oh-name { font-size: 12px; }
  .arg-bubbles-dock { width: 150px; top: 52px; }
  .dock-center-hand { min-height: 176px; padding-left: 8px; }
}
</style>

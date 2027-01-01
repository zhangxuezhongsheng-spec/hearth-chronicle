<script setup lang="ts">
import { ref, shallowRef, onMounted, onBeforeUnmount, watch, computed, nextTick } from 'vue'
import { useGame } from '@/stores/game'
import { usePartyControl, orderPartyForMap } from '@/stores/partyControl'
import { resolveCharSpriteId } from '../ui/charSprites'
import { classifyNpcSprite, type NpcSpriteInfo } from '../ui/npcSprites'
import { extractPartyVisualMembers } from '../worldmap/partyCartoonModels'
import { MAX_LOCAL_FOLLOWERS } from '../partyFollowTrain'
import { street } from './villageScene.js'
import { worldBossByMap } from '@/engine/worldBoss'
import { sceneSpots } from '@/engine/landmarks'
import { enemies, landmarkDef, townQuestTemplates } from '@/engine/data'
import { questSpot } from '@/engine/town'
import { storyMarks } from '@/engine/story'
import { commissionBadgeForNpc, type CommissionBadge } from '@/engine/commissions'
import { isHostile, type PresentNpc } from '@/engine/population'
import { resolveAtmosphere } from '@/engine/atmosphere'
import { stateCalendar } from '@/engine/calendar'
import { campStationAt, isCampAreaKey, resolveCampDiceDefaultOpponent, type CampStationKind } from '@/engine/campMaps'
import { isManorAreaKey, manorSitesForArea, parseManorAreaKey } from '@/engine/manor'
import {
  cellAt,
  cellName,
  GATE_TRIGGER_RADIUS,
  linkAreaShortName,
  linkEntryBlock,
  questRunnableHere,
  SEARCHABLE_PROPS,
  walkable,
} from '@/engine/grid'
import type { NpcSimRole } from '@/engine/freeMove'
import type { NpcBubbleRole } from '@/engine/npcBubbles'
import { isMobile, isTouchDevice } from '../mobile/mobile'
import MapWeatherOverlay from '../fx/MapWeatherOverlay.vue'

const props = withDefaults(
  defineProps<{
    blocked: boolean
    mobileMode?: boolean
    expanded?: boolean
    suspended?: boolean
  }>(),
  {
    mobileMode: false,
    expanded: false,
    suspended: false,
  },
)

const game = useGame()
const partyControl = usePartyControl()
const root = ref<HTMLElement>()
const near = shallowRef<any>()
const emit = defineEmits(['atlas', 'flat', 'place', 'bag', 'rest', 'sleep', 'toggle-expand', 'talk', 'manor'])

const touchUi = computed(() => props.mobileMode || isMobile.value || isTouchDevice.value)

type LightMode = 'auto' | 'dusk' | 'night'
const savedLight = localStorage.getItem('villageLight')
const lightMode = ref<LightMode>(savedLight === 'night' || savedLight === 'dusk' ? savedLight : 'auto')
watch(lightMode, (m) => localStorage.setItem('villageLight', m))

const atmosphere = computed(() => resolveAtmosphere(game.state, game.area))

const isNightEffective = computed(() => {
  if (lightMode.value === 'night') return true
  if (lightMode.value === 'dusk') return false
  return atmosphere.value.phase === 'night'
})

function cycleLightMode() {
  lightMode.value = lightMode.value === 'auto' ? 'dusk' : lightMode.value === 'dusk' ? 'night' : 'auto'
}

const lightButtonLabel = computed(() => {
  if (lightMode.value === 'auto') return isNightEffective.value ? '☾ 自動·夜' : '☀ 自動·晝'
  return lightMode.value === 'night' ? '☾ 黑夜' : '☀ 黃昏'
})

const area = game.area
const key = area.key
const bossGround = key.startsWith('sm/') ? worldBossByMap(key.slice(3)) : undefined
const camp = isCampAreaKey(key)
const manor = isManorAreaKey(key)
const backstage = key === 'sm/sm_idol_backstage'
import {worldCity} from './worldCities.js'
const capital = worldCity(key) || key.startsWith('rhineburg/') || key.startsWith('soriel/') || key.startsWith('dawnlight/')
const river = key.startsWith('rivervale/')
const city = river || capital
const canInteract = () =>
  !props.suspended
  && !props.blocked
  && !game.guildDialog
  && game.freeMoveAllowed
  && !game.activeDebate
  && game.area.key === key
  && !!root.value?.offsetWidth
const enabled = () =>
  canInteract() && !game.worldPaused && !game.dialogueNpcId
const canDismissDialogue = () =>
  canInteract() && !!game.dialogueNpcId

// ── 小隊領隊與跟隨陣列（長休營地內所有隊友均作為獨立自主 NPC 散落各處互動，故關閉列隊跟隨）
const partySprites = computed(() => {
  const ordered = orderPartyForMap(
    game.state?.party,
    partyControl.leaderId,
    partyControl.followEnabled,
  )
  const visuals = extractPartyVisualMembers(ordered)
  return {
    leader: visuals[0]?.spriteId || 'hero',
    followers: !camp && partyControl.followEnabled
      ? visuals.slice(1, 1 + MAX_LOCAL_FOLLOWERS).map((m) => m.spriteId)
      : [],
  }
})

// ── NPC 分類與完整生活邏輯種子（對齊 AreaMap.vue，確保河谷鎮日程與氣泡全數生效）
const PRIEST_BUBBLE_OCC = /(主教|大主教|樞機|神官|修女|修士|祭司|牧師|神殿)/

function mapSimRole(p: PresentNpc, info: NpcSpriteInfo): NpcSimRole {
  if (p.staff && !p.strollingOutdoors) return 'staff'
  if (info.age === 'child') return 'child'
  if (info.role === 'special') return 'special'
  if (info.role === 'merchant') return 'merchant'
  if (info.role === 'adventurer') return 'adventurer'
  return 'commoner'
}

function mapBubbleSubRole(p: PresentNpc, info: NpcSpriteInfo): NpcBubbleRole {
  if (info.age === 'child') return 'child'
  if (p.staff && !p.strollingOutdoors) return 'staff'
  const tags = p.rec.tags ?? []
  const occ = p.rec.occupation ?? ''
  if (tags.includes('royal')) return 'royal'
  if (tags.includes('noble')) return 'noble'
  if (tags.includes('bishop') || tags.includes('priest') || (occ && PRIEST_BUBBLE_OCC.test(occ))) return 'priest'
  if (info.role === 'merchant') return 'merchant'
  if (p.kind === 'adventurer' || info.role === 'adventurer') return 'adventurer'
  if (info.role === 'special') return 'special'
  return 'commoner'
}

const marks = computed(() => (game.state ? storyMarks(game.state) : { npcs: new Set<string>(), cells: new Set<string>() }))

const people = computed(() =>
  game.hereBase.map((p) => {
    const { rec, x, y, kind, staff } = p
    const info = classifyNpcSprite(p)
    const cls = (rec.character?.class ?? (rec as { class?: string }).class)?.toLowerCase()
    const hostile = game.state ? isHostile(game.state, rec) : false
    return {
      ...p,
      role: mapSimRole(p, info),
      subRole: mapBubbleSubRole(p, info),
      classId: cls,
      hostile,
      isAdventurer: kind === 'adventurer',
      squadKey: p.squadKey,
      followMasterId: p.followMasterId,
      followLeaderId: p.followLeaderId,
      isBard: p.isBard || cls === 'bard' || rec.profession === 'performer' || (rec.character?.lifeSkills?.camp_minstrel?.level ?? 0) >= 20,
      hasQuest: marks.value.npcs.has(rec.id),
      commissionBadge: game.state ? commissionBadgeForNpc(game.state, rec.id) : null,
      stationed: camp ? false : !!p.stationed,
      working: camp ? false : (!!p.working || (!!rec.fixed && rec.profession === 'soldier')),
      anchored: camp ? false : ((!!rec.fixed && rec.profession === 'soldier') || (!!p.stationed && !p.strollingOutdoors && !!p.working && (rec.profession === 'stall_vendor' || !!rec.stallKind || !!rec.stationAnchor || !!rec.fixed))),
      x: x - 16,
      z: y - 10,
      id: rec.id,
      name: rec.name,
      sprite: resolveCharSpriteId({ ...rec, role: 'npc', classId: rec.character?.class, kind, staff }),
    }
  }),
)

const peopleRosterSig = computed(() =>
  people.value
    .map((p) => `${p.id}:${p.sprite}:${p.squadKey ?? ''}:${p.followMasterId ?? ''}:${p.followLeaderId ?? ''}:${p.hasQuest ? 1 : 0}:${p.commissionBadge ?? ''}:${p.stationed ? 1 : 0}:${p.working ? 1 : 0}:${p.hostile ? 1 : 0}`)
    .join('|'),
)

// ── 城內除害委託活體怪
const activeHuntEncounters = computed(() => {
  const s = game.state
  const map = new Map<string, [string, number][]>()
  if (!s) return map
  for (const q of s.quests) {
    if (q.status !== 'accepted') continue
    if ((q.area === 'outskirts' || q.area === 'town') && (q.kind === 'hunt' || q.kind === 'pest')) {
      const tpl = q.template ? townQuestTemplates[q.template] : undefined
      if (tpl?.encounter?.length) {
        map.set(q.id, tpl.encounter.map(([id, n]) => [id, n] as [string, number]))
      }
    }
  }
  return map
})

function resolveHuntQuestGroup(questId: string): [string, number][] | undefined {
  return activeHuntEncounters.value.get(questId)
}

const monsterMetas = computed(() => {
  const a = game.area
  if (a.key !== key) return []
  const hunts = activeHuntEncounters.value
  const list: Array<{ id: string; name: string; count: number; questTarget: boolean }> = []
  for (let i = 0; i < a.cells.length; i++) {
    const c = a.cells[i]
    if (!c || c.done) continue
    let enc: [string, number][] | undefined
    let questTarget = false
    // Match freeMove.syncMonsterAgents, including generated hunt groups.
    if (c.kind === 'encounter' || c.kind === 'elite') {
      enc = c.group
    } else if (c.kind === 'quest' && !c.storyNode && c.questId) {
      enc = c.group?.length ? c.group : hunts.get(c.questId)
      questTarget = true
    }
    if (!enc?.length) continue
    const gx = i % a.width
    const gy = Math.floor(i / a.width)
    const leadId = enc[0]![0]
    const total = enc.reduce((sum, [, n]) => sum + n, 0)
    list.push({
      id: `${a.key}:${gx},${gy}`,
      name: c.name || enemies[leadId]?.name || '魔物',
      count: total,
      questTarget,
    })
  }
  return list
})

const monsterSig = computed(() =>
  monsterMetas.value.map((m) => `${m.id}:${m.name}:${m.count}:${m.questTarget ? 1 : 0}`).join('|'),
)

// ── 動態交互點（修正室內返回標籤，並納入寶箱／可搜查道具／劇情節點）
const sites = computed(() => {
  const a = game.area
  if (a.key !== key) return []
  const s = game.state
  if (camp) {
    const place = s?.campSession?.place ?? (key === 'camp/wild' ? 'camp' : key === 'camp/home' ? 'home' : key === 'camp/barracks' ? 'barracks' : key === 'camp/safe' ? 'safe' : 'inn')
    const out: Array<{ x: number; z: number; kind: string; interactable: boolean; campStation: CampStationKind; name: string }> = []
    for (let i = 0; i < a.cells.length; i++) {
      const gx = i % a.width
      const gy = Math.floor(i / a.width)
      const st = campStationAt(place, gx, gy)
      if (!st) continue
      out.push({
        x: gx - 16,
        z: gy - 10,
        kind: a.cells[i]!.kind,
        interactable: true,
        campStation: st.kind,
        name: st.label,
      })
    }
    return out
  }
  if (manor) {
    return manorSitesForArea(key).map((ms) => ({
      x: ms.x,
      z: ms.z,
      kind: ms.kind,
      interactable: true,
      manorAction: ms.manorAction,
      name: ms.name,
      hint: ms.hint,
    }))
  }
  const spots = backstage && s ? sceneSpots(s) : new Map<string, string>()
  const spot = (i: number) => spots.get([i % a.width, Math.floor(i / a.width)].join(','))
  return a.cells.flatMap((c, i) => {
    if (c.done && (c.kind === 'chest' || SEARCHABLE_PROPS.has(c.kind) || (c.kind === 'quest' && c.storyNode))) {
      return []
    }
    const isChest = c.kind === 'chest' && !c.done
    const isSearchable = SEARCHABLE_PROPS.has(c.kind) && !c.done
    const isStory = c.kind === 'quest' && !!c.storyNode && !c.done
    const moonShop = key === "silvermoon/gate" && (c.kind === "smithy" || c.kind === "shop")
    const isBoss = !!bossGround && c.kind === 'boss' && !c.done && !!c.group?.length
    const wildSite = (bossGround || a.kind === 'wild') && (c.kind === 'exit' || (!c.done && (c.kind === 'resource' || c.kind === 'quest')))
    const include = isBoss || (bossGround && c.kind === 'safe') || wildSite || moonShop ||
      (capital && (!!c.home || c.kind === 'lot')) ||
      (backstage && (c.kind === 'exit' || !!spot(i))) ||
      c.kind === 'link' ||
      isChest ||
      isSearchable ||
      isStory ||
      (city && !a.indoor && (landmarkDef(c.kind) || ['bank', 'cart', 'well'].includes(c.kind))) ||
      (a.indoor &&
        !['floor', 'wall', 'carpet', 'counter', 'plant', 'bed', 'shelf', 'crate', 'table', 'nightstand', 'barrel', 'fireplace', 'board', 'fence'].includes(
          c.kind,
        ) &&
        walkable(c)) ||
      ['board', 'gate', 'manor', 'stable', 'fountain','butcher','cobbler','bakery','apothecary','bathhouse'].includes(c.kind)
    if (!include) return []
    const indoorReturnName =
      city && (c.dir === 'up' || c.dir === 'down') ? c.name : c.kind === 'link' && a.indoor
        ? c.link && s
          ? `返回${linkAreaShortName(s, c.link.area) || '室外'}`
          : '出門'
        : ''
    const label = isBoss ? '挑战 · ' + (c.name || bossGround?.name)
      : bossGround && c.kind === 'exit' ? '离开此地'
      : bossGround && c.kind === 'safe' ? '安全营地 · 休息'
      : a.kind === 'wild' && c.kind === 'exit'
      ? '返回城镇'
      : (bossGround || a.kind === 'wild' || capital) && c.kind === 'link' && c.link && s && !a.indoor && !c.doorKind && !c.bldg
      ? '前往' + linkAreaShortName(s, c.link.area)
      : (river || moonShop) && !a.indoor && c.bldg?.part === 'door' && !c.link
      ? c.bldg.name
      : backstage
      ? c.kind === 'exit'
        ? '返回河岸舞台'
        : spot(i)
      : c.kind === 'board'
        ? '委托公告栏'
        : c.kind === 'link' && river && !c.doorKind && !a.indoor
          ? c.link?.area === 'rivervale/upper'
            ? '前往议事区'
            : '返回河岸区'
          : indoorReturnName
            ? indoorReturnName
            : c.kind === 'gate'
              ? city
                ? river && !a.indoor
                  ? (i % a.width) > a.width / 2
                    ? '东门 · 旅行与近郊'
                    : '西门 · 旅行与近郊'
                  : '城门 · 旅行与近郊'
                : '世界地图'
              : c.name || cellName(c.kind)
    return [
      {
        x: (i % a.width) - 16,
        z: Math.floor(i / a.width) - 10,
        kind: c.kind,
        enemyId: isBoss ? c.group?.[0]?.[0] : undefined,
        interactable: isBoss || isChest || isSearchable || isStory,
        storyNode: c.storyNode,
        name: label,
      },
    ]
  })
})

let selfSyncing = false
function step(x: number, y: number) {
  const a = game.area
  if (!enabled() || !walkable(a.cells[y * a.width + x])) return false
  selfSyncing = true
  try {
    game.syncFreeCell(x, y)
  } finally {
    selfSyncing = false
  }
  return game.state?.position?.x === x && game.state.position.y === y
}

function act(s: any) {
  if (!canInteract() || !s) return
  if (game.dialogueNpcId) game.closeNpcDialogue(false)
  if (game.worldPaused) game.setWorldPaused(false)
  if (!enabled()) return
  if (s.campStation) {
    if (s.campStation === 'cook') {
      if (!game.openCookingMinigame()) game.openLifeSkillsDialog('cooking')
    } else if (s.campStation === 'dice') {
      const livePos = view?.getAllNpcWorldPositions?.()
      const oppId = game.state ? resolveCampDiceDefaultOpponent(game.state, livePos) : undefined
      game.openCampDice(oppId)
    } else if (s.campStation === 'roster') {
      game.openCampRosterDialog()
    } else if (s.campStation === 'sleep') {
      emit('sleep')
    }
    return
  }
  if (s.manorAction) {
    if (s.manorAction === 'exit_world') {
      emit('atlas')
      return
    }
    if (s.manorAction === 'gate') {
      const parsed = parseManorAreaKey(key)
      emit('manor', parsed?.cityId ?? game.state?.location ?? 'dawnlight')
      return
    }
    if (s.manorAction === 'enter_villa' || s.manorAction === 'exit_villa' || s.manorAction === 'stairs_up' || s.manorAction === 'stairs_down') {
      const parsed = parseManorAreaKey(key)
      const targetZone =
        s.manorAction === 'enter_villa' || s.manorAction === 'stairs_down'
          ? 'hall_1f'
          : s.manorAction === 'stairs_up'
            ? 'hall_2f'
            : 'grounds'
      if (parsed) {
        game.enterManor(parsed.cityId, targetZone)
      } else {
        const gx = Math.round(s.x) + 16
        const gy = Math.round(s.z) + 10
        game.crossLink({ x: gx, y: gy })
      }
      return
    }
    if (s.manorAction === 'master_bed' || s.manorAction === 'guest_bed') {
      emit('rest')
      return
    }
    if (s.manorAction === 'storage') {
      emit('bag')
      return
    }
    if (s.manorAction === 'forge') {
      if (!game.openSmithingMinigame?.()) emit('place')
      return
    }
    // Scenic / manor landmarks open the manor estate overview panel
    const parsed = parseManorAreaKey(key)
    emit('manor', parsed?.cityId ?? game.state?.location ?? 'dawnlight')
    return
  }
  if (s.kind === 'board') {
    game.guildDialog = 'board'
    return
  }
  if (s.id) {
    focusLabel.value = ''
    view?.focusCamera(null)
    const livePos = view?.getNpcWorldPos(s.id)
    const px = livePos ? livePos.fx : s.x + 16.5
    const py = livePos ? livePos.fy : s.z + 10.5
    game.pinNpcPosition(s.id, key, px, py, true)
    if (props.mobileMode) {
      emit('talk', s.id)
    } else {
      game.openNpcDialogue(s.id)
    }
    return
  }
  const x = Math.round(s.x) + 16
  const y = Math.round(s.z) + 10
  const a = game.area
  const cell = cellAt(a, x, y)
  if (bossGround && cell?.kind === 'boss') {
    if (!cell.done) {
      game.cancelAutoRoute()
      game.engageLiveMonster(x, y)
    }
    return
  }
  if (cell?.kind === 'chest' && !cell.done) {
    game.openNearbyChest(x, y)
    return
  }
  if (cell && SEARCHABLE_PROPS.has(cell.kind) && !cell.done) {
    game.searchProp(x, y)
    return
  }
  if (cell?.kind === 'quest' && cell.storyNode && !cell.done) {
    game.playStoryNode(cell.storyNode)
    return
  }
  const p = game.state!.position!
  const inGateRange = (s.kind === 'gate' || s.kind === 'exit')
    && Math.max(Math.abs(p.x - x), Math.abs(p.y - y)) <= GATE_TRIGGER_RADIUS
  if (!inGateRange && (p.x !== x || p.y !== y) && !step(x, y)) return
  if (a.kind === 'wild' && cell?.kind === 'exit') game.returnToTown()
  else if ((bossGround || a.kind === 'wild') && cell?.kind === 'resource') return // stepFreeCell already gathers on entry.
  else if (bossGround && s.kind === 'safe') emit('rest')
  else if ((bossGround || backstage) && s.kind === 'exit') game.leaveSpecial()
  else if (s.kind === 'link') {
    const blocked = game.state ? linkEntryBlock(game.state) : null
    if (blocked) {
      if (blocked.zone === 'palace') emit('place')
      else game.blockedOnMap(blocked.reason)
      return
    }
    game.crossLink({ x, y })
  } else if (s.kind === 'gate' && !city) emit('atlas')
  else emit('place')
}

let view: ReturnType<typeof street> | undefined
const overviewOn = ref(false)
const focusLabel = ref('')

interface StreetOverlayItem {
  kind: 'npc' | 'monster'
  id: string
  name: string
  bubble?: string
  hasQuest?: boolean
  commissionBadge?: CommissionBadge
  commX?: number
  commY?: number
  stationed?: boolean
  hostile?: boolean
  focused?: boolean
  count?: number
  tier?: string
  questTarget?: boolean
  cellX?: number
  cellY?: number
  x: number
  y: number
  zIndex?: number
  dist: number
}
interface StreetOverlayPos {
  id: string
  x: number
  y: number
  zIndex: number
  dist: number
  hasComm: boolean
  commX: number
  commY: number
}
const overlays = shallowRef<StreetOverlayItem[]>([])
const overlayAnchorEls = new Map<string, HTMLElement>()
const overlayCommEls = new Map<string, HTMLElement>()
const overlayElCache = new WeakMap<HTMLElement, { tf: string; z: string }>()
const latestOverlayPos = new Map<string, { x: number; y: number; zIndex: number; dist: number; hasComm: boolean; commX: number; commY: number }>()

function writeOverlayElTransform(el: HTMLElement, x: number, y: number, zIndex: number) {
  const tf = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`
  const z = String(zIndex)
  const prev = overlayElCache.get(el)
  if (prev && prev.tf === tf && prev.z === z) return
  if (!prev || prev.tf !== tf) el.style.transform = tf
  if (!prev || prev.z !== z) el.style.zIndex = z
  if (prev) {
    prev.tf = tf
    prev.z = z
  } else {
    overlayElCache.set(el, { tf, z })
  }
}

function setOverlayAnchorRef(id: string, el: HTMLElement | null) {
  if (!el) {
    overlayAnchorEls.delete(id)
    return
  }
  overlayAnchorEls.set(id, el)
  const pos = latestOverlayPos.get(id)
  if (pos) {
    writeOverlayElTransform(el, pos.x, pos.y, pos.zIndex)
  } else {
    const item = overlays.value.find((o) => o.id === id)
    if (item) writeOverlayElTransform(el, item.x, item.y, item.zIndex ?? 10)
  }
}

function setOverlayCommRef(id: string, el: HTMLElement | null) {
  if (!el) {
    overlayCommEls.delete(id)
    return
  }
  overlayCommEls.set(id, el)
  const pos = latestOverlayPos.get(id)
  if (pos && pos.hasComm) {
    writeOverlayElTransform(el, pos.commX, pos.commY, pos.zIndex + 25)
  } else {
    const item = overlays.value.find((o) => o.id === id)
    if (item && item.commX !== undefined && item.commY !== undefined) {
      writeOverlayElTransform(el, item.commX, item.commY, (item.zIndex ?? 10) + 25)
    }
  }
}

function onOverlayPositions(list: readonly StreetOverlayPos[]) {
  for (let i = 0; i < list.length; i++) {
    const p = list[i]!
    let cached = latestOverlayPos.get(p.id)
    if (cached) {
      cached.x = p.x
      cached.y = p.y
      cached.zIndex = p.zIndex
      cached.dist = p.dist
      cached.hasComm = p.hasComm
      cached.commX = p.commX
      cached.commY = p.commY
    } else {
      cached = { x: p.x, y: p.y, zIndex: p.zIndex, dist: p.dist, hasComm: p.hasComm, commX: p.commX, commY: p.commY }
      latestOverlayPos.set(p.id, cached)
    }
    const anchorEl = overlayAnchorEls.get(p.id)
    if (anchorEl) writeOverlayElTransform(anchorEl, p.x, p.y, p.zIndex)
    if (p.hasComm) {
      const commEl = overlayCommEls.get(p.id)
      if (commEl) writeOverlayElTransform(commEl, p.commX, p.commY, p.zIndex + 25)
    }
  }
}

function onOverlayClick(item: StreetOverlayItem) {
  if (!canInteract() || !view) return
  if (game.dialogueNpcId) game.closeNpcDialogue(false)
  if (game.worldPaused) game.setWorldPaused(false)
  if (!enabled()) return
  const liveDist = latestOverlayPos.get(item.id)?.dist ?? item.dist
  if (item.kind === 'monster' && item.cellX !== undefined && item.cellY !== undefined) {
    if (liveDist <= 1.55) {
      game.engageLiveMonster(item.cellX, item.cellY)
    } else {
      view.walkToGrid(item.cellX, item.cellY, (arrived: boolean) => {
        if (arrived && item.cellX !== undefined && item.cellY !== undefined) {
          game.engageLiveMonster(item.cellX, item.cellY)
        }
      })
    }
    return
  }
  if (item.kind === 'npc') {
    game.cancelAutoRoute()
    focusLabel.value = ''
    game.focusNpc(item.id)
    view.walkToNpc(item.id)
  }
}

function clearFocusToHero() {
  focusLabel.value = ''
  view?.focusCamera(null)
  game.focusNpc(null)
}

function cancelAutoRouteNow() {
  view?.cancelWalk()
  game.cancelAutoRoute()
}

// ── 跨門自動尋路狀態機（完全對齊 AreaMap.vue）
function onAutoRouteSegmentReached() {
  const route = game.activeAutoRoute
  if (!route) return
  const seg = route.steps[route.index]
  if (!seg || seg.areaKey !== key) {
    game.cancelAutoRoute()
    return
  }
  selfSyncing = true
  let stopped = false
  try {
    stopped = game.syncFreeCell(seg.x, seg.y, 0.25)
  } finally {
    selfSyncing = false
  }
  if (stopped) {
    game.cancelAutoRoute()
    return
  }
  if (seg.crossAfter) {
    const blocked = game.state ? linkEntryBlock(game.state) : null
    if (blocked) {
      game.cancelAutoRoute()
      if (blocked.zone === 'palace') emit('place')
      else game.blockedOnMap(blocked.reason)
      return
    }
    const nextIdx = route.index + 1
    if (nextIdx >= route.steps.length) {
      game.cancelAutoRoute()
      return
    }
    route.index = nextIdx
    const prevKey = game.area.key
    game.crossLink({ x: seg.x, y: seg.y })
    if (game.area.key === prevKey) {
      game.cancelAutoRoute()
    }
    return
  }
  const destLabel = route.label
  game.cancelAutoRoute()
  const s = game.state
  const runnable = s
    ? s.quests.find((q) => q.status === 'accepted' && q.area !== 'dungeon' && questRunnableHere(s, { ...q, spot: questSpot(q) }))
    : undefined
  if (runnable) {
    game.flash(`🧭 已抵達：${destLabel}（可打開「場所」或點擊執行委託「${runnable.title}」）`, 3600)
  } else {
    game.flash(`🧭 已抵達：${destLabel}`, 2200)
  }
}

let pendingNpcWalkId: string | null = null

function startAutoRouteSegment() {
  const route = game.activeAutoRoute
  if (!route || !view) return
  const seg = route.steps[route.index]
  if (!seg || seg.areaKey !== key) {
    game.cancelAutoRoute()
    return
  }
  if (game.worldPaused) game.setWorldPaused(false)
  if (props.blocked || game.guildDialog || game.dialogueNpcId) {
    // 行動端查找抽屜或彈窗尚在關閉過渡中，等解除 blocked 後由 watcher 自動接手起步
    return
  }
  if (!game.canFreeMove()) {
    game.cancelAutoRoute()
    return
  }
  overviewOn.value = false
  focusLabel.value = ''
  const started = view.walkToGrid(seg.x, seg.y, (arrived: boolean) => {
    if (arrived) onAutoRouteSegmentReached()
    else if (game.activeAutoRoute && !props.blocked) game.cancelAutoRoute()
  })
  if (!started) {
    game.cancelAutoRoute()
    game.blockedOnMap(`暫時找不到前往「${route.label}」的可行道路`)
  }
}

// ── 實時時鐘推進（與 AreaMap.vue 同流速：嚴格每秒跳一次，基礎 +1 分鐘，點擊加速後每秒推進 game.timeSpeed 分鐘）
const REALTIME_MIN_INTERVAL_SEC = 1.0
let clockAccumSec = 0
function onClockTick(dt: number, _moving: boolean, didCrossCell: boolean) {
  if (
    document.hidden
    || game.dialogueNpcId
    || game.worldPaused
    || game.activeDebate
    || game.debateLoading
    || game.campTheatre
  ) {
    clockAccumSec = 0
    return
  }
  clockAccumSec += dt
  // 僅在剛跨格的那 1 幀做極短延讓（最多 100ms），避免玩家連續走動時餓死實時時鐘
  const ready = clockAccumSec >= REALTIME_MIN_INTERVAL_SEC && (!didCrossCell || clockAccumSec >= REALTIME_MIN_INTERVAL_SEC + 0.1)
  if (ready) {
    const ticks = Math.min(3, Math.floor(clockAccumSec / REALTIME_MIN_INTERVAL_SEC))
    if (ticks > 0) {
      clockAccumSec -= ticks * REALTIME_MIN_INTERVAL_SEC
      const speed = Math.max(1, game.timeSpeed ?? 1)
      game.tickRealtimeClock(ticks * speed)
    }
  }
}

function reset() {
  if (game.area.key !== key || game.state?.combat || props.blocked) return
  if (game.dialogueNpcId) game.closeNpcDialogue(false)
  const p = game.resetVillagePosition()
  if (p) {
    focusLabel.value = ''
    game.cancelAutoRoute()
    view?.reset(p.x, p.y)
    overviewOn.value = false
  }
}

function toggleOverview() {
  if (!view) return
  overviewOn.value = !!view.toggleOverview()
  if (overviewOn.value) focusLabel.value = ''
}

// =========================================================================
// 移動端雙操控引擎：陀螺儀傾斜操控（DeviceOrientationEvent）+ 虛擬搖桿
// =========================================================================
const gyroActive = ref(false)
const gyroNotice = ref('')
const gyroDot = ref({ x: 0, y: 0 })
let gyroNoticeTimer: ReturnType<typeof setTimeout> | undefined
let gyroProbeTimer: ReturnType<typeof setTimeout> | undefined
let gyroHasSample = false
let gyroBaseBeta: number | null = null
let gyroBaseGamma: number | null = null
let gyroSmoothX = 0
let gyroSmoothZ = 0

// 虛擬搖桿狀態（手指按住時優先於陀螺儀）
const joyPadRef = ref<HTMLElement | null>(null)
const joyActive = ref(false)
const joyKnob = ref({ x: 0, y: 0 })
let joyPointerId: number | null = null
let joyCenter = { x: 0, y: 0 }
const JOY_MAX_R = 32
let joyVec = { x: 0, z: 0 }

function flashGyroNotice(msg: string, ms = 2600) {
  gyroNotice.value = msg
  clearTimeout(gyroNoticeTimer)
  gyroNoticeTimer = setTimeout(() => {
    gyroNotice.value = ''
  }, ms)
}

function syncMoveVector() {
  if (!view) return
  if (!enabled()) {
    view.setMoveVector(0, 0)
    return
  }
  if (joyActive.value) {
    view.setMoveVector(joyVec.x, joyVec.z)
  } else if (gyroActive.value) {
    view.setMoveVector(gyroSmoothX, gyroSmoothZ)
  } else {
    view.setMoveVector(0, 0)
  }
}

function screenAngleDeg(): number {
  const so = typeof screen !== 'undefined' ? screen.orientation?.angle : undefined
  if (typeof so === 'number') return ((so % 360) + 360) % 360
  const wo = typeof window !== 'undefined' ? (window as Window & { orientation?: number }).orientation : undefined
  if (typeof wo === 'number') return ((wo % 360) + 360) % 360
  return 0
}

function recalibrateGyro() {
  gyroBaseBeta = null
  gyroBaseGamma = null
  gyroSmoothX = 0
  gyroSmoothZ = 0
  gyroDot.value = { x: 0, y: 0 }
  syncMoveVector()
  if (gyroActive.value) flashGyroNotice('已以目前持握姿勢歸零校準', 1600)
}

function onDeviceOrientation(e: DeviceOrientationEvent) {
  if (!gyroActive.value) return
  if (typeof e.beta !== 'number' || typeof e.gamma !== 'number') return
  if (!Number.isFinite(e.beta) || !Number.isFinite(e.gamma)) return
  gyroHasSample = true
  if (gyroProbeTimer) {
    clearTimeout(gyroProbeTimer)
    gyroProbeTimer = undefined
  }
  if (gyroBaseBeta === null || gyroBaseGamma === null) {
    gyroBaseBeta = e.beta
    gyroBaseGamma = e.gamma
    return
  }
  const dBeta = e.beta - gyroBaseBeta
  const dGamma = e.gamma - gyroBaseGamma
  const ang = screenAngleDeg()
  let rawX = 0
  let rawZ = 0
  // 依螢幕旋轉方向把設備傾角對應到螢幕左右（X）與前後（Z：前傾往前走即 -Z）
  if (ang === 90) {
    rawX = dBeta
    rawZ = -dGamma
  } else if (ang === 270) {
    rawX = -dBeta
    rawZ = dGamma
  } else if (ang === 180) {
    rawX = -dGamma
    rawZ = -dBeta
  } else {
    rawX = dGamma
    rawZ = dBeta
  }

  const DEAD = 6
  const MAX_TILT = 24
  const mapAxis = (deg: number) => {
    const abs = Math.abs(deg)
    if (abs <= DEAD) return 0
    const norm = Math.min(1, (abs - DEAD) / (MAX_TILT - DEAD))
    return Math.sign(deg) * norm
  }
  const tx = mapAxis(rawX)
  const tz = mapAxis(rawZ)
  // 低通濾波讓傾斜行走更滑順、不抖動
  gyroSmoothX += (tx - gyroSmoothX) * 0.28
  gyroSmoothZ += (tz - gyroSmoothZ) * 0.28
  if (Math.abs(gyroSmoothX) < 0.03) gyroSmoothX = 0
  if (Math.abs(gyroSmoothZ) < 0.03) gyroSmoothZ = 0
  gyroDot.value = { x: gyroSmoothX, y: gyroSmoothZ }
  syncMoveVector()
}

function disableGyro(silent = false) {
  if (typeof window !== 'undefined') {
    window.removeEventListener('deviceorientation', onDeviceOrientation)
  }
  clearTimeout(gyroProbeTimer)
  gyroProbeTimer = undefined
  gyroActive.value = false
  gyroHasSample = false
  gyroBaseBeta = null
  gyroBaseGamma = null
  gyroSmoothX = 0
  gyroSmoothZ = 0
  gyroDot.value = { x: 0, y: 0 }
  syncMoveVector()
  if (!silent) flashGyroNotice('已關閉陀螺儀操控', 1400)
}

async function toggleGyro() {
  if (gyroActive.value) {
    disableGyro()
    return
  }
  if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
    flashGyroNotice('目前瀏覽器不支援陀螺儀，可用搖桿或點擊地面移動', 2600)
    return
  }
  try {
    const DOE = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<'granted' | 'denied'> }
    if (typeof DOE.requestPermission === 'function') {
      const perm = await DOE.requestPermission()
      if (perm !== 'granted') {
        flashGyroNotice('未取得動作與方向權限，已保留搖桿與點地移動', 2600)
        return
      }
    }
  } catch {
    flashGyroNotice('無法申請陀螺儀權限（需 HTTPS），可用搖桿或點地移動', 2800)
    return
  }

  gyroBaseBeta = null
  gyroBaseGamma = null
  gyroSmoothX = 0
  gyroSmoothZ = 0
  gyroHasSample = false
  gyroActive.value = true
  window.addEventListener('deviceorientation', onDeviceOrientation, { passive: true })
  flashGyroNotice('陀螺儀已開啟：輕微傾斜手機移動，點「歸零」重校姿勢', 2400)

  clearTimeout(gyroProbeTimer)
  gyroProbeTimer = setTimeout(() => {
    if (gyroActive.value && !gyroHasSample) {
      disableGyro(true)
      flashGyroNotice('未偵測到陀螺儀感測器，已切換回搖桿與點地移動', 2800)
    }
  }, 1800)
}

function onOrientationChange() {
  if (gyroActive.value) {
    gyroBaseBeta = null
    gyroBaseGamma = null
  }
}

// 虛擬搖桿事件
function updateJoyFromPoint(clientX: number, clientY: number) {
  const dx = clientX - joyCenter.x
  const dy = clientY - joyCenter.y
  const dist = Math.hypot(dx, dy)
  const clamped = Math.min(JOY_MAX_R, dist)
  const ux = dist > 0.5 ? dx / dist : 0
  const uy = dist > 0.5 ? dy / dist : 0
  joyKnob.value = { x: ux * clamped, y: uy * clamped }
  const ratio = clamped / JOY_MAX_R
  if (ratio < 0.14) {
    joyVec = { x: 0, z: 0 }
  } else {
    const mag = (ratio - 0.14) / (1 - 0.14)
    joyVec = { x: ux * mag, z: uy * mag }
  }
  syncMoveVector()
}

function onJoyDown(e: PointerEvent) {
  if (!enabled() || !joyPadRef.value) return
  e.stopPropagation()
  e.preventDefault()
  const r = joyPadRef.value.getBoundingClientRect()
  joyCenter = { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  joyPointerId = e.pointerId
  joyActive.value = true
  ;(e.currentTarget as HTMLElement)?.setPointerCapture?.(e.pointerId)
  updateJoyFromPoint(e.clientX, e.clientY)
}

function onJoyMove(e: PointerEvent) {
  if (!joyActive.value || e.pointerId !== joyPointerId) return
  e.stopPropagation()
  e.preventDefault()
  updateJoyFromPoint(e.clientX, e.clientY)
}

function onJoyUp(e: PointerEvent) {
  if (e.pointerId !== joyPointerId) return
  e.stopPropagation()
  joyActive.value = false
  joyPointerId = null
  joyKnob.value = { x: 0, y: 0 }
  joyVec = { x: 0, z: 0 }
  syncMoveVector()
}

watch(
  () => [props.blocked, game.guildDialog, game.dialogueNpcId, !!game.activeDebate, game.worldPaused] as const,
  () => {
    if (!enabled()) {
      joyActive.value = false
      joyPointerId = null
      joyKnob.value = { x: 0, y: 0 }
      joyVec = { x: 0, z: 0 }
      view?.setMoveVector(0, 0)
    } else if (view) {
      if (pendingNpcWalkId) {
        const nid = pendingNpcWalkId
        pendingNpcWalkId = null
        view.walkToNpc(nid)
      } else if (game.activeAutoRoute) {
        startAutoRouteSegment()
      }
    }
  },
)

onMounted(() => {
  try {
    view = street(root.value!, {
      night: () => isNightEffective.value,
      getWeather: () => atmosphere.value.weather,
      season: stateCalendar(game.state).season,
      area,
      sites: sites.value,
      start: game.state!.position!,
      leader: partySprites.value.leader,
      followers: partySprites.value.followers,
      step,
      act,
      enabled,
      canDismissDialogue,
      onDismissDialogue: () => game.closeNpcDialogue(false),
      focus: (s: any) => (near.value = s),
      getNpcMovement: () => game.state?.npcMovement,
      getClockKey: () => {
        const t = game.state?.time
        return t ? `${key}|${t.day}:${t.hour ?? 0}:${t.minute ?? 0}` : ''
      },
      getLockedNpcId: () => game.dialogueNpcId ?? game.activeDebate?.npcId ?? game.focusedNpcId,
      isPaused: () => game.worldPaused,
      onTogglePause: () => game.toggleWorldPause(),
      onManualMove: () => {
        if (focusLabel.value) focusLabel.value = ''
        if (game.activeAutoRoute) game.cancelAutoRoute()
      },
      onEngageMonster: (cx: number, cy: number) => {
        game.cancelAutoRoute()
        game.engageLiveMonster(cx, cy)
      },
      onOverlayFrame: (items: StreetOverlayItem[]) => {
        overlays.value = items
      },
      onOverlayPositions,
      resolveHuntQuestGroup,
      onClockTick,
      onOverviewChange: (isOv: boolean) => {
        overviewOn.value = isOv
        if (isOv) focusLabel.value = ''
      },
      onDebateSpectators: (names: string[]) => {
        game.syncDebateSpectators(names)
      },
    })
    view.populate(people.value)
    view.syncMonsters(monsterMetas.value)
    if (props.suspended) view.setSuspended(true)
    if (game.activeDebate) {
      view.setDebateStage({
        npcId: game.activeDebate.npcId,
        enemyBubble: game.debateEnemyBubble,
        enemyBubbleSeq: game.debateEnemyBubble ? ++debateEnemyBubbleSeq : debateEnemyBubbleSeq,
        playerBubble: game.debatePlayerBubble,
        playerBubbleSeq: game.debatePlayerBubble ? ++debatePlayerBubbleSeq : debatePlayerBubbleSeq,
      })
    }
    // 若剛透過跨門自動尋路進入本區域，自動銜接下一段步行
    if (game.activeAutoRoute) {
      void nextTick(() => startAutoRouteSegment())
    }
  } catch (e) {
    console.error(e)
    emit('flat')
  }
  window.addEventListener('orientationchange', onOrientationChange)
})

// ── 響應式同步：NPC 名冊、怪物、小隊領隊/跟班、動態交互點、暫停渲染、外部位置變動
watch(() => props.suspended, (val) => view?.setSuspended(Boolean(val)))
watch(peopleRosterSig, () => view?.populate(people.value))
watch(monsterSig, () => view?.syncMonsters(monsterMetas.value))
watch(partySprites, (ps) => view?.setPartySprites(ps.leader, ps.followers), { deep: true })
watch(sites, (nextSites) => view?.setSites(nextSites))

watch(
  () => [game.state?.position?.area, game.state?.position?.x, game.state?.position?.y] as const,
  ([areaKey, gx, gy]) => {
    if (selfSyncing || !view || areaKey !== key || gx == null || gy == null) return
    view.syncHeroGrid(gx, gy)
  },
)

let debateEnemyBubbleSeq = 0
let debatePlayerBubbleSeq = 0
watch(
  () => [game.activeDebate?.npcId ?? null, game.debateEnemyBubble ?? null, game.debatePlayerBubble ?? null] as const,
  ([npcId, enemyBubble, playerBubble], prev) => {
    if (!view) return
    if (!npcId) {
      view.setDebateStage(null)
      return
    }
    overviewOn.value = false
    focusLabel.value = ''
    if (enemyBubble && enemyBubble !== prev?.[1]) debateEnemyBubbleSeq++
    if (playerBubble && playerBubble !== prev?.[2]) debatePlayerBubbleSeq++
    view.setDebateStage({
      npcId,
      enemyBubble,
      enemyBubbleSeq: debateEnemyBubbleSeq,
      playerBubble,
      playerBubbleSeq: debatePlayerBubbleSeq,
    })
  },
)

// ── 響應式對接定位器／任務指引指令（聚焦 & 自動尋路）
watch(
  () => game.npcMapCommand,
  (cmd) => {
    if (!cmd || !view || game.area.key !== key) return
    const target = people.value.find((p) => p.id === cmd.npcId)
    if (!target) return
    if (cmd.kind === 'pan') {
      overviewOn.value = false
      focusLabel.value = target.name
      game.focusNpc(cmd.npcId)
      view.focusCamera({ npcId: cmd.npcId })
      return
    }
    if (game.worldPaused) game.setWorldPaused(false)
    focusLabel.value = ''
    overviewOn.value = false
    game.cancelAutoRoute()
    game.focusNpc(cmd.npcId)
    if (props.blocked || game.guildDialog || game.dialogueNpcId) {
      pendingNpcWalkId = cmd.npcId
    } else {
      pendingNpcWalkId = null
      view.walkToNpc(cmd.npcId)
    }
  },
)

watch(
  () => game.placeMapCommand,
  (cmd) => {
    if (!cmd || !view || game.area.key !== key) return
    if (cmd.kind === 'pan') {
      overviewOn.value = false
      focusLabel.value = cmd.label
      game.focusNpc(null)
      view.focusCamera({ x: cmd.x - 16, z: cmd.y - 10 })
      return
    }
    focusLabel.value = ''
    overviewOn.value = false
    game.focusNpc(null)
    startAutoRouteSegment()
  },
)

onBeforeUnmount(() => {
  clearTimeout(gyroNoticeTimer)
  clearTimeout(gyroProbeTimer)
  disableGyro(true)
  window.removeEventListener('orientationchange', onOrientationChange)
  overlayAnchorEls.clear()
  overlayCommEls.clear()
  latestOverlayPos.clear()
  view?.dispose()
})

defineExpose({ reset, toggleOverview })
</script>

<template>
  <div class="street" :class="{ 'is-mobile': mobileMode, 'is-touch': touchUi }">
    <div ref="root" class="view"></div>
    <MapWeatherOverlay v-if="atmosphere.outdoor" :atmosphere="atmosphere" :skip-day-tint="true" />

    <!-- 2D 投影疊加層：NPC 名牌、河谷鎮日常台詞氣泡、任務星標、敵對標記與 3D 委託怪名牌 -->
    <div v-if="overlays.length" class="street-overlays">
      <div
        v-for="item in overlays"
        :key="item.id"
        :ref="(el) => setOverlayAnchorRef(item.id, el as HTMLElement | null)"
        class="so-anchor"
      >
        <div class="so-stack">
          <template v-if="item.kind === 'npc'">
            <div v-if="item.bubble" class="so-bubble">{{ item.bubble }}</div>
            <button
              type="button"
              class="so-tag npc"
              :class="{ quest: item.hasQuest, stationed: item.stationed, hostile: item.hostile, focused: item.focused }"
              @pointerdown.stop
              @click.stop="onOverlayClick(item)"
            >
              <span v-if="item.stationed" class="so-emerald" title="固定駐守 NPC">◆</span>
              <span v-if="item.hasQuest" class="so-star">★</span>
              <span v-if="item.hostile" class="so-danger">⚔</span>
              <span>{{ item.name }}</span>
            </button>
          </template>
          <button
            v-else
            type="button"
            class="so-tag monster"
            :class="{ elite: item.tier === 'elite', quest: item.questTarget }"
            @pointerdown.stop
            @click.stop="onOverlayClick(item)"
          >
            <span v-if="item.questTarget" class="so-star">◆</span>
            <span>{{ item.name }}<template v-if="(item.count ?? 1) > 1"> ×{{ item.count }}</template></span>
          </button>
        </div>
      </div>
      <!-- 臨時委託專屬標記：懸浮於 NPC 小人右上角的白色感嘆號氣泡（可交付時為暖金問號） -->
      <template v-for="item in overlays" :key="`comm-${item.id}`">
        <button
          v-if="item.kind === 'npc' && (item.commissionBadge === 'offer' || item.commissionBadge === 'ready') && item.commX !== undefined && item.commY !== undefined"
          :ref="(el) => setOverlayCommRef(item.id, el as HTMLElement | null)"
          type="button"
          class="so-comm-bubble"
          :class="item.commissionBadge"
          :title="item.commissionBadge === 'ready' ? `${item.name}：臨時委託可交付` : `${item.name}：有臨時委託（點擊上前詢問）`"
          @pointerdown.stop
          @click.stop="onOverlayClick(item)"
        >
          <span class="so-comm-glyph">{{ item.commissionBadge === 'ready' ? '?' : '!' }}</span>
        </button>
      </template>
    </div>

    <!-- 頂部狀態橫幅：世界暫停／正在聚焦／自動尋路 -->
    <div v-if="game.worldPaused" class="street-status-banner paused" :class="{ mobile: mobileMode }">
      <span>⏸ 時間已暫停</span>
      <button type="button" @click="game.setWorldPaused(false)">繼續</button>
    </div>
    <div v-else-if="focusLabel" class="street-status-banner focus" :class="{ mobile: mobileMode }">
      <span>👁 正在聚焦：{{ focusLabel }}</span>
      <button type="button" @click="clearFocusToHero">回到主角</button>
    </div>
    <div v-else-if="game.activeAutoRoute" class="street-status-banner route" :class="{ mobile: mobileMode }">
      <span>🧭 正在前往：{{ game.activeAutoRoute.label }}</span>
      <button type="button" @click="cancelAutoRouteNow">取消</button>
    </div>

    <!-- 手機專屬頂部半透明黑金微膠囊列（暫停／光照／全景／陀螺儀／2D平面／復位／全屏展開） -->
    <div v-if="mobileMode" class="m-street-bar" @pointerdown.stop>
      <button
        type="button"
        class="m-chip"
        :class="{ active: game.worldPaused }"
        :title="game.worldPaused ? '恢復世界時間' : '暫停世界時間'"
        @click="game.toggleWorldPause()"
      >
        {{ game.worldPaused ? '▶ 繼續' : '⏸ 暫停' }}
      </button>
      <button type="button" class="m-chip" title="切換自動／黃昏／黑夜光照" @click="cycleLightMode">
        {{ lightButtonLabel }}
      </button>
      <button type="button" class="m-chip" :class="{ active: overviewOn }" @click="toggleOverview">
        🗺 {{ overviewOn ? '跟隨' : '全景' }}
      </button>
      <button type="button" class="m-chip" :class="{ active: gyroActive }" @click="toggleGyro">
        🧭 {{ gyroActive ? '陀螺儀開' : '陀螺儀' }}
      </button>
      <button v-if="gyroActive" type="button" class="m-chip recenter" @click="recalibrateGyro">歸零</button>
      <button type="button" class="m-chip" @click="emit('flat')">⊞ 平面</button>
      <button type="button" class="m-chip" @click="reset">↺ 復位</button>
      <button type="button" class="m-chip" @click="emit('toggle-expand')">{{ expanded ? '⤡ 收起' : '⤢ 全屏' }}</button>
    </div>

    <!-- 桌面版：保留原有光照按鈕（支援自動隨晝夜同步）；長休營地固定暖夜不需切換晝夜 -->
    <template v-else>
      <button v-if="!camp" class="sunset" title="點擊切換：自動隨遊戲晝夜 / 黃昏 / 黑夜" @click="cycleLightMode">{{ lightButtonLabel }}　⇄</button>
      <button v-if="touchUi" type="button" class="gyro-float" :class="{ active: gyroActive }" @click="toggleGyro">
        🧭 {{ gyroActive ? '陀螺儀開' : '陀螺儀' }}
      </button>
    </template>

    <!-- 陀螺儀微型水平儀與狀態提示 -->
    <div v-if="gyroActive" class="gyro-gauge" :class="{ mobile: mobileMode }" aria-hidden="true">
      <span class="gauge-cross" />
      <span
        class="gauge-dot"
        :style="{ transform: `translate(${(gyroDot.x * 14).toFixed(1)}px, ${(gyroDot.y * 14).toFixed(1)}px)` }"
      />
    </div>
    <div v-if="gyroNotice" class="gyro-toast" :class="{ mobile: mobileMode }" role="status">{{ gyroNotice }}</div>

    <!-- 移動端／觸控設備：左下角半透明虛擬搖桿（與點地尋路、陀螺儀三合一無縫並存） -->
    <div
      v-if="touchUi"
      ref="joyPadRef"
      class="joy-pad"
      :class="{ active: joyActive, mobile: mobileMode }"
      aria-label="虛擬搖桿移動"
      @pointerdown="onJoyDown"
      @pointermove="onJoyMove"
      @pointerup="onJoyUp"
      @pointercancel="onJoyUp"
    >
      <span class="joy-arrows" aria-hidden="true">
        <i class="a-up">▲</i>
        <i class="a-dn">▼</i>
        <i class="a-lt">◀</i>
        <i class="a-rt">▶</i>
      </span>
      <span
        class="joy-knob"
        :style="{ transform: `translate(${joyKnob.x.toFixed(1)}px, ${joyKnob.y.toFixed(1)}px)` }"
      />
    </div>

    <!-- 底部交互按鈕／操作提示 -->
    <button v-if="near" type="button" class="hint interactive" :class="{ mobile: mobileMode }" @click="act(near)">
      <kbd v-if="!mobileMode">E</kbd>
      <span v-else class="touch-ico" aria-hidden="true">{{ near.id ? '💬' : '✨' }}</span>
      <span>{{ near.name }}</span>
    </button>
    <div v-else-if="!mobileMode" class="hint passive" aria-hidden="true">
      <kbd>WASD</kbd><span class="or">/</span><kbd>左键</kbd><span>移动</span>
      <i class="sep">·</i>
      <kbd>Space</kbd><span>暂停</span>
      <i class="sep">·</i>
      <kbd>M</kbd><span>全景</span>
      <i class="sep">·</i>
      <kbd>滚轮</kbd><span>缩放</span>
    </div>
    <div v-else class="hint passive mobile" aria-hidden="true">
      <span>{{ gyroActive ? '傾斜手機移動 · 點地尋路 · 雙指縮放' : '搖桿／點地移動 · 可開陀螺儀 · 雙指縮放' }}</span>
    </div>
  </div>
</template>

<style scoped>
.street {
  position: absolute;
  inset: 0;
  z-index: 5;
  background: #48331c;
  user-select: none;
  -webkit-user-select: none;
}
.sunset {
  position: absolute;
  right: 16px;
  top: calc(80px * var(--hud-scale, 1) + 10px);
  color: #ffdf9a;
  background: #1c1624eb;
  border: 1px solid #bb9458;
  border-radius: 16px;
  padding: 5px 15px;
  font: 15px KaiTi, serif;
  z-index: 7;
  cursor: pointer;
}
.gyro-float {
  position: absolute;
  right: 16px;
  top: calc(80px * var(--hud-scale, 1) + 52px);
  z-index: 7;
  padding: 5px 12px;
  border-radius: 16px;
  background: rgba(24, 18, 13, 0.86);
  border: 1px solid rgba(206, 166, 94, 0.62);
  color: #f3dba4;
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
}
.gyro-float.active {
  background: linear-gradient(180deg, rgba(164, 112, 34, 0.92), rgba(108, 68, 16, 0.94));
  border-color: #ffe28c;
  color: #fff8de;
  box-shadow: 0 0 12px rgba(246, 200, 96, 0.45);
}

/* 手機 3D 街道頂欄微膠囊 */
.m-street-bar {
  position: absolute;
  top: 6px;
  left: 6px;
  right: 6px;
  z-index: 8;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 5px;
  pointer-events: none;
}
.m-chip {
  pointer-events: auto;
  min-height: 28px;
  padding: 3px 9px;
  border-radius: 999px;
  background: rgba(18, 13, 10, 0.9);
  border: 1px solid rgba(214, 174, 102, 0.48);
  color: #f7e6bf;
  font-size: 11.5px;
  font-weight: 700;
  line-height: 1.2;
  white-space: nowrap;
  cursor: pointer;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.42);
}
.m-chip.active {
  background: linear-gradient(180deg, rgba(176, 120, 38, 0.92), rgba(114, 72, 18, 0.94));
  border-color: #ffe28c;
  color: #fff8e2;
  box-shadow: 0 0 10px rgba(244, 198, 92, 0.45);
}
.m-chip.recenter {
  background: rgba(42, 68, 56, 0.84);
  border-color: rgba(128, 218, 172, 0.65);
  color: #d8ffea;
}

/* 陀螺儀微型水平儀 */
.gyro-gauge {
  position: absolute;
  right: 16px;
  top: calc(80px * var(--hud-scale, 1) + 92px);
  z-index: 7;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: rgba(18, 14, 10, 0.72);
  border: 1.5px solid rgba(235, 192, 104, 0.72);
  box-shadow: 0 3px 12px rgba(0, 0, 0, 0.5), inset 0 0 8px rgba(240, 196, 98, 0.16);
  display: grid;
  place-items: center;
  pointer-events: none;
}
.gyro-gauge.mobile {
  top: auto;
  right: 12px;
  bottom: 48px;
  width: 42px;
  height: 42px;
}
.gauge-cross {
  position: absolute;
  width: 14px;
  height: 14px;
  border: 1px dashed rgba(242, 206, 130, 0.45);
  border-radius: 50%;
}
.gauge-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 35%, #fff5cc, #efb242);
  box-shadow: 0 0 8px rgba(255, 212, 102, 0.9);
  transition: transform 0.06s linear;
}
.gyro-toast {
  position: absolute;
  left: 50%;
  top: 52px;
  transform: translateX(-50%);
  z-index: 10;
  max-width: min(92%, 340px);
  padding: 6px 12px;
  border-radius: 999px;
  background: rgba(20, 14, 10, 0.88);
  border: 1px solid rgba(235, 190, 96, 0.72);
  color: #ffefc8;
  font-size: 12px;
  font-weight: 600;
  text-align: center;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.55);
  pointer-events: none;
}
.gyro-toast.mobile {
  top: 44px;
  font-size: 11.5px;
}

/* 左下角半透明虛擬搖桿 */
.joy-pad {
  position: absolute;
  left: 14px;
  bottom: 18px;
  z-index: 8;
  width: 92px;
  height: 92px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(24, 18, 12, 0.34) 0%, rgba(16, 12, 8, 0.58) 100%);
  border: 1.5px solid rgba(226, 186, 108, 0.45);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.42), inset 0 0 12px rgba(245, 206, 124, 0.12);
  display: grid;
  place-items: center;
  touch-action: none;
  opacity: 0.82;
  transition: opacity 0.16s, border-color 0.16s;
}
.joy-pad:not(.mobile) {
  bottom: calc(96px * var(--hud-scale, 1));
}
.joy-pad.active {
  opacity: 1;
  border-color: rgba(250, 212, 124, 0.88);
}
.joy-arrows {
  position: absolute;
  inset: 0;
  pointer-events: none;
  color: rgba(242, 208, 138, 0.38);
  font-style: normal;
  font-size: 9px;
}
.joy-arrows i {
  position: absolute;
  font-style: normal;
}
.joy-arrows .a-up { top: 6px; left: 50%; transform: translateX(-50%); }
.joy-arrows .a-dn { bottom: 6px; left: 50%; transform: translateX(-50%); }
.joy-arrows .a-lt { left: 7px; top: 50%; transform: translateY(-50%); }
.joy-arrows .a-rt { right: 7px; top: 50%; transform: translateY(-50%); }
.joy-knob {
  width: 38px;
  height: 38px;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 30%, rgba(255, 232, 174, 0.92), rgba(186, 134, 52, 0.88));
  border: 1.5px solid rgba(255, 240, 198, 0.82);
  box-shadow: 0 3px 10px rgba(0, 0, 0, 0.55);
  pointer-events: none;
}

.view::after {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  box-shadow: inset 0 0 12vw #180d2966;
}
.view {
  position: absolute;
  inset: 0;
  overflow: hidden;
  touch-action: none;
}
.hint {
  position: absolute;
  left: 50%;
  bottom: calc(98px * var(--hud-scale, 1));
  transform: translateX(-50%) scale(var(--hud-scale, 1));
  transform-origin: bottom center;
  z-index: 7;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
  border-radius: 999px;
  font-family: inherit;
}
.hint.mobile {
  bottom: 10px;
  transform: translateX(-50%);
}
.hint.passive {
  padding: 4px 13px;
  background: rgba(18, 13, 10, 0.8);
  border: 1px solid rgba(214, 174, 102, 0.28);
  color: rgba(244, 232, 206, 0.82);
  font-size: 12px;
  letter-spacing: 0.03em;
  pointer-events: none;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.72);
}
.hint.passive.mobile {
  padding: 3px 10px;
  font-size: 11px;
  max-width: calc(100% - 126px);
  left: auto;
  right: 10px;
  transform: none;
  overflow: hidden;
  text-overflow: ellipsis;
}
.hint.passive kbd {
  display: inline-block;
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(255, 234, 186, 0.14);
  border: 1px solid rgba(235, 198, 126, 0.34);
  color: #f7dfa6;
  font: 700 11px/1.3 system-ui, sans-serif;
}
.hint.passive .sep {
  font-style: normal;
  opacity: 0.48;
  margin: 0 1px;
}
.hint.interactive {
  padding: 6px 15px 6px 10px;
  background: linear-gradient(180deg, rgba(44, 30, 18, 0.94), rgba(24, 16, 10, 0.96));
  border: 1.5px solid #ddb05c;
  color: #fff0cb;
  font-size: 13.5px;
  font-weight: 700;
  cursor: pointer;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.52), 0 0 14px rgba(232, 184, 88, 0.28);
  transition: transform 0.14s, filter 0.14s, border-color 0.14s;
}
.hint.interactive.mobile {
  min-height: 38px;
  padding: 6px 14px;
  font-size: 13px;
  left: 50%;
  right: auto;
  bottom: 14px;
  transform: translateX(-50%);
  max-width: calc(100% - 178px);
}
.hint.interactive:hover {
  border-color: #ffe08c;
  filter: brightness(1.1);
}
.hint.interactive kbd {
  display: inline-grid;
  place-items: center;
  min-width: 22px;
  height: 20px;
  padding: 0 5px;
  border-radius: 5px;
  background: linear-gradient(180deg, #f3d282, #c79234);
  color: #261608;
  font: 800 12px/1 system-ui, sans-serif;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.5);
}
.touch-ico {
  font-size: 14px;
  line-height: 1;
}

/* ── 2D 投影疊加層：NPC 名牌、日常台詞氣泡、任務星標、3D 委託怪名牌 ── */
.street-overlays {
  position: absolute;
  inset: 0;
  z-index: 6;
  pointer-events: none;
  overflow: hidden;
}
.so-anchor {
  position: absolute;
  left: 0;
  top: 0;
  will-change: transform;
}
.so-stack {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  transform: translate(-50%, -100%);
}
.so-bubble {
  max-width: 170px;
  padding: 3px 8px;
  border-radius: 9px;
  background: rgba(252, 245, 226, 0.94);
  border: 1px solid rgba(164, 120, 56, 0.85);
  color: #2c1c0f;
  font-size: 11px;
  font-weight: 600;
  line-height: 1.3;
  text-align: center;
  box-shadow: 0 3px 10px rgba(0, 0, 0, 0.42);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
}
.so-tag {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1.5px 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  line-height: 1.25;
  white-space: nowrap;
  cursor: pointer;
  transition: transform 0.12s, filter 0.12s, border-color 0.12s;
  font-family: inherit;
}
.so-tag.npc {
  background: rgba(20, 15, 11, 0.72);
  border: 1px solid rgba(214, 174, 102, 0.44);
  color: #f6e7c4;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.85);
}
.so-tag.npc:hover {
  border-color: #ffe28e;
  filter: brightness(1.14);
}
.so-tag.npc.quest {
  border-color: rgba(255, 214, 92, 0.92);
  background: rgba(54, 36, 12, 0.86);
  color: #fff2b2;
  box-shadow: 0 0 8px rgba(255, 210, 74, 0.42);
}
.so-tag.npc.stationed {
  border-color: rgba(74, 222, 128, 0.86);
  box-shadow: 0 0 8px rgba(34, 211, 107, 0.36);
}
.so-emerald {
  color: #4ade80;
  text-shadow: 0 0 6px rgba(34, 211, 107, 0.95);
  margin-right: 2px;
  font-size: 0.92em;
}
.so-tag.npc.hostile {
  border-color: rgba(236, 92, 78, 0.88);
  background: rgba(62, 16, 14, 0.86);
  color: #ffd0c8;
}
.so-tag.npc.focused {
  border-color: #ffe694;
  box-shadow: 0 0 10px rgba(255, 224, 124, 0.65);
}
.so-tag.monster {
  background: rgba(74, 16, 14, 0.88);
  border: 1px solid rgba(242, 102, 82, 0.85);
  color: #ffdfd8;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.55);
}
.so-tag.monster.elite {
  background: rgba(94, 18, 34, 0.92);
  border-color: #ff9c5a;
  color: #ffe8c8;
}
.so-tag.monster.quest {
  border-color: #ffd858;
  box-shadow: 0 0 10px rgba(255, 212, 74, 0.52);
}
.so-star {
  color: #ffd854;
  font-size: 10.5px;
}
/* 臨時委託右上角白色氣泡（! / ?），定位在小人頭頂右上方，與居中綠寶石清晰分區 */
.so-comm-bubble {
  position: absolute;
  left: 0;
  top: 0;
  margin-left: 0px;
  margin-top: -18px;
  min-width: 22px;
  height: 22px;
  padding: 0 6px;
  border-radius: 11px 11px 11px 3px;
  background: #ffffff;
  border: 2px solid #2b2118;
  color: #1d140c;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 3px 9px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.9);
  pointer-events: auto;
  cursor: pointer;
  will-change: transform;
  transition: filter 0.14s ease;
}
.so-comm-bubble::after {
  content: '';
  position: absolute;
  left: 2px;
  bottom: -6px;
  width: 0;
  height: 0;
  border-style: solid;
  border-width: 6px 6px 0 0;
  border-color: #2b2118 transparent transparent transparent;
}
.so-comm-bubble::before {
  content: '';
  position: absolute;
  left: 4px;
  bottom: -3px;
  width: 0;
  height: 0;
  border-style: solid;
  border-width: 4px 4px 0 0;
  border-color: #ffffff transparent transparent transparent;
  z-index: 1;
}
.so-comm-bubble.ready {
  background: linear-gradient(180deg, #fff4be 0%, #f5c84b 100%);
  border-color: #5b3608;
  color: #3a1f00;
  box-shadow: 0 0 10px rgba(255, 206, 72, 0.72), 0 3px 8px rgba(0, 0, 0, 0.42);
}
.so-comm-bubble.ready::after {
  border-color: #5b3608 transparent transparent transparent;
}
.so-comm-bubble.ready::before {
  border-color: #f5c84b transparent transparent transparent;
}
.so-comm-bubble:hover {
  filter: brightness(1.08);
}
.so-comm-glyph {
  font-size: 13px;
  font-weight: 900;
  line-height: 1;
  font-family: ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif;
  animation: so-comm-bob 1.9s ease-in-out infinite;
}
@keyframes so-comm-bob {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-1.5px); }
}
.so-danger {
  color: #ff7e6e;
  font-size: 10.5px;
}

/* ── 狀態橫幅（世界暫停／正在聚焦／自動尋路：桌面端置於底部操作條正上方避開頂部三卡，手機端置於頂欄膠囊下方） ── */
.street-status-banner {
  position: absolute;
  left: 50%;
  bottom: calc(134px * var(--hud-scale, 1));
  transform: translateX(-50%);
  z-index: 12;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 5px 10px 5px 14px;
  border-radius: 999px;
  background: rgba(22, 16, 11, 0.94);
  border: 1px solid rgba(226, 184, 104, 0.72);
  color: #ffefc8;
  font-size: 12.5px;
  font-weight: 700;
  white-space: nowrap;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.56);
}
.street-status-banner.mobile {
  bottom: auto;
  top: 76px;
  font-size: 11.5px;
  padding: 4px 8px 4px 11px;
  max-width: calc(100% - 16px);
}
.street-status-banner.paused {
  border-color: rgba(246, 198, 92, 0.92);
  background: rgba(44, 28, 12, 0.92);
}
.street-status-banner.route {
  border-color: rgba(114, 214, 186, 0.85);
}
.street-status-banner button {
  padding: 2px 9px;
  border-radius: 999px;
  background: rgba(246, 204, 114, 0.2);
  border: 1px solid rgba(246, 204, 114, 0.65);
  color: #fff3d2;
  font-size: 11.5px;
  font-weight: 700;
  cursor: pointer;
}
.street-status-banner button:hover {
  background: rgba(246, 204, 114, 0.34);
}
</style>

// 嘴炮系統（爐火舌戰）「結構化目的 × 流派禁手免疫 × 戰勝真實兌現 × 自由目的安全白名單」核心模組：
// 1. listDebateGoalsForNpc(state, npc)：依 NPC 身分、商店／旅店／委託／俘虜／衛兵／營地／住宅狀態，動態生成對該 NPC 真正可落地的目的選單；
// 2. resolveDebateGoalSpec(state, npc, opts)：將玩家點選或手打的目的（含自由輸入智慧識別）封裝為完整的目的規格與流派禁手清單；
// 3. executeDebateGoalOnVictory(state, npc, goal, winType, report)：勝利後直接改寫真實遊戲狀態（真打折、真入隊、真進營地、真放行、真轉正俘虜、真推進委託等）；
// 4. applyFreeDebateFulfillment(state, npc, goalText, winType, verdict, report)：為「程式碼沒有預設模板的自由目的」提供受控安全白名單兌現＋持久化承諾記憶！

import { canonicalReputationFaction, itemDef, itemRules, locationById, STAFF_JOBS, type StaffJob } from './data'
import { askAround, askAroundBlock } from './askAround'
import { campReserveRoom, isInAnyRoster, joinPartyOrReserve, previewCampCommonerRecruit, recruitCommonerToCamp } from './campRoster'
import { applyCohabitInvite, cohabitHome, cohabitRefusal } from './cohabit'
import { commissionsInvolvingNpc, npcGiverCommission, progressCommission, revealCommission } from './commissions'
import { inviteRefusal } from './companions'
import type { DebateAttackStyle } from './debateCards'
import { npcKind } from './npcs'
import { NOBLE_RANK_ORDER, resolveNpcProfession } from './npcProfessions'
import { addAffinity, isBound, partyRoom } from './party'
import { isUnhireable } from './population'
import { alertLevel, factionName, palaceNeedsPersuading, raiseAlert, reputationOf, settlePalacePersuasion } from './security'
import { reconcileHostileBond } from './bondWeb'
import { grantNobleEndorsement, reputationCapForFaction } from './nobility'
import { addMemory, ensureRelationship } from './social'
import { applyStaffInvite, inviteHome, jobName, staffInviteRefusal } from './staff'
import { addItem } from './state'
import { shopKey, shopTypeOfNpc } from './trade'
import type { GameState, NpcRecord, Report } from './types'

export type DebateGoalKind =
  | 'shop_discount'
  | 'inn_discount'
  | 'recruit_party'
  | 'camp_recruit'
  | 'staff_invite'
  | 'cohabit_invite'
  | 'commission_reveal'
  | 'commission_resolve'
  | 'gather_intel'
  | 'guard_pass'
  | 'captive_persuade'
  | 'noble_endorse'
  | 'free_custom'

export interface DebateGoalOption {
  kind: DebateGoalKind
  label: string
  icon: string
  /** 預設給玩家／AI 看的具體目的敘述 */
  goalText: string
  /** 勝利後預期效果的簡短預告（顯示於戰前與戰報） */
  rewardPreview: string
  /** 在這個目的下無效／鎖定的流派 */
  blockedStyles: DebateAttackStyle[]
  /** 每個被鎖定流派的具體原因（給 UI 與局內嘲諷提示） */
  blockedReasons: Partial<Record<DebateAttackStyle, string>>
  /** 推薦用來打這個目的的流派 */
  preferredStyle: DebateAttackStyle
  /** 可選附加目標 ID（如委託 id、商鋪 key、家僕職位等） */
  payload?: {
    shopKey?: string
    commissionId?: string
    staffJob?: StaffJob
  }
}

export interface DebateGoalExecutionResult {
  executed: boolean
  headline: string
  detail: string
  tags: string[]
  /** 若是自由目的且需要 AI 追加白名單兌現，回傳 true */
  needsFreeAiFulfill?: boolean
}

export interface DebateFreeFulfillVerdict {
  /** 白名單動作列表（最多執行 2 項，避免數值失控） */
  effects: Array<
    | { type: 'money_gift'; amount: number; reason: string }
    | { type: 'item_gift'; itemName: string; qty: number; reason: string }
    | { type: 'affinity_delta'; delta: number; reason: string }
    | { type: 'reputation_delta'; delta: number; reason: string }
    | { type: 'alert_delta'; delta: number; reason: string }
    | { type: 'unlock_lead'; reason: string }
    | { type: 'promise'; summary: string }
    | { type: 'adult_scene'; label: string }
  >
  fulfillSummary: string
}

/** 判斷這位 NPC 是否為旅店老闆／客棧掌櫃 */
function isInnKeeperNpc(npc: NpcRecord): boolean {
  if (npc.keeper === 'inn' || npc.spot === 'inn') return true
  const occ = `${npc.occupation ?? ''} ${npc.name}`.toLowerCase()
  return /旅店|客棧|酒館老闆|掌櫃|旅館/.test(occ) && (!!npc.keeper || !!npc.stationed || !!npc.fixed)
}

/** 判斷這位 NPC 是否為衛兵／巡邏隊／王宮守衛／執法官 */
function isGuardOrOfficialNpc(npc: NpcRecord): boolean {
  const tags = npc.tags ?? []
  if (tags.some((t) => ['guard', 'soldier', 'palace_guard', 'official', 'warden'].includes(t))) return true
  const prof = resolveNpcProfession(npc)
  if (prof === 'soldier' || prof === 'official') return true
  const text = `${npc.occupation ?? ''} ${npc.name}`
  return /衛兵|守衛|巡警|憲兵|治安官|城門官|侍衛|衛隊長|警衛/.test(text)
}

/** 判斷這位 NPC 是否為權貴／教會高層／公會領袖 */
function isNobleOrEminentNpc(npc: NpcRecord): boolean {
  const tags = npc.tags ?? []
  if (tags.some((t) => ['noble', 'royal', 'bishop', 'guild_master', 'mayor'].includes(t))) return true
  if (npc.nobleRank && NOBLE_RANK_ORDER.indexOf(npc.nobleRank) >= 1) return true
  const prof = resolveNpcProfession(npc)
  if (prof === 'noble' || prof === 'cleric') return true
  return /公爵|侯爵|伯爵|子爵|男爵|女卿|城主|大主教|主教|會長|大臣|領主/.test(`${npc.occupation ?? ''} ${npc.name}`)
}

/** 檢驗並正規化流派禁手列表：鐵律「絕不可同時鎖死全部 3 條防線」，至少保留 1 條可擊破的血條！ */
export function sanitizeBlockedStyles(
  raw: readonly DebateAttackStyle[] | undefined,
  preferredStyle?: DebateAttackStyle,
): DebateAttackStyle[] {
  const unique: DebateAttackStyle[] = []
  for (const s of raw ?? []) {
    if ((s === 'logic' || s === 'intimidate' || s === 'charm') && !unique.includes(s)) {
      unique.push(s)
    }
  }
  if (unique.length >= 3) {
    const keep: DebateAttackStyle = preferredStyle && unique.includes(preferredStyle) ? preferredStyle : 'logic'
    return unique.filter((s) => s !== keep)
  }
  return unique
}

/** 為某位 NPC 動態組裝所有當前合法、可真實兌現的舌戰目的選單 */
export function listDebateGoalsForNpc(state: GameState, npc: NpcRecord): DebateGoalOption[] {
  const options: DebateGoalOption[] = []
  const loc = locationById(state.location)
  const inParty = state.party.some((m) => m.id === npc.id)
  const partyMember = state.party.find((m) => m.id === npc.id && !m.isPlayer)

  // 1) 隨隊俘虜攻心勸降（優先顯示）
  if (partyMember && partyMember.bond === 'captive') {
    options.push({
      kind: 'captive_persuade',
      label: '攻心勸降轉正',
      icon: '⛓️',
      goalText: `說服隨隊俘虜${npc.name}放下戒心，自願成為並肩作戰的夥伴`,
      rewardPreview: '勝利後直接解除俘虜狀態，轉為正式戰鬥隊友',
      blockedStyles: ['intimidate'],
      blockedReasons: { intimidate: '恐嚇只會加深俘虜的怨恨，無法令其真心歸順並肩作戰' },
      preferredStyle: 'charm',
    })
  }

  // 2) 臨時委託：隱秘委託撬真相 / 目標 NPC 舌戰推成 ready
  const giverComm = npcGiverCommission(state, npc.id)
  if (giverComm && giverComm.visibility === 'hidden' && giverComm.status === 'offered') {
    options.push({
      kind: 'commission_reveal',
      label: '撬出隱秘委託真相',
      icon: '🕵️',
      goalText: `套出${npc.name}欲言又止的隱秘委託實情`,
      rewardPreview: `勝利後立即揭露隱秘委託「${giverComm.title}」`,
      blockedStyles: [],
      blockedReasons: {},
      preferredStyle: 'logic',
      payload: { commissionId: giverComm.id },
    })
  }
  const targetComms = commissionsInvolvingNpc(state, npc.id).filter(
    (c) => c.status === 'accepted' && c.targetNpcId === npc.id,
  )
  for (const comm of targetComms) {
    const isIntimComm = comm.category === 'intimidate'
    const isPeaceComm = comm.category === 'mediate' || comm.category === 'persuade'
    const blockedStyles: DebateAttackStyle[] = isIntimComm ? ['charm'] : isPeaceComm ? ['intimidate'] : []
    const blockedReasons: Partial<Record<DebateAttackStyle, string>> = isIntimComm
      ? { charm: '這樁委託要求強硬震懾對方，柔情魅惑派不上用場' }
      : isPeaceComm
        ? { intimidate: '調解與勸服講究以理服人，強硬威懾只會適得其反' }
        : {}
    options.push({
      kind: 'commission_resolve',
      label: `委託交涉：${comm.title.slice(0, 12)}`,
      icon: '📜',
      goalText: `就委託「${comm.title}」與${npc.name}當面交涉並促成結果`,
      rewardPreview: `勝利後直接完成本環節，可回去向${comm.giverName}覆命領獎`,
      blockedStyles,
      blockedReasons,
      preferredStyle: isIntimComm ? 'intimidate' : 'logic',
      payload: { commissionId: comm.id },
    })
  }

  // 3) 商鋪砍價（有對應商店類型）
  const shopType = shopTypeOfNpc(npc)
  if (shopType && !inParty) {
    const key = shopKey(state, shopType)
    const curDisc = Math.round((Number(state.flags[`discount:${key}`] ?? 0) || 0) * 100)
    if (curDisc < 25) {
      options.push({
        kind: 'shop_discount',
        label: curDisc > 0 ? `繼續砍價（現折 ${curDisc}%）` : '商鋪砍價拿折扣',
        icon: '🛒',
        goalText: `說服${npc.name}給予長期熟客折扣（目前額外折扣 ${curDisc}%）`,
        rewardPreview: '勝利後真實提高本店購買折扣 +8%~10%（最高疊至 25%；威懾會降好感並漲警戒）',
        blockedStyles: [],
        blockedReasons: {},
        preferredStyle: 'logic',
        payload: { shopKey: key },
      })
    }
  }

  // 4) 旅店殺價住店
  if (isInnKeeperNpc(npc) && !inParty) {
    options.push({
      kind: 'inn_discount',
      label: '旅店殺價省房費',
      icon: '🛏️',
      goalText: `向${npc.name}講價，爭取今日入住旅店的房費大幅優惠`,
      rewardPreview: '勝利後今日在該城旅店長休房費減半（魅惑勝出可享 3 折特惠）',
      blockedStyles: [],
      blockedReasons: {},
      preferredStyle: 'charm',
    })
  }

  // 5) 衛兵／城門放行／王宮進見／減輕警戒
  if (isGuardOrOfficialNpc(npc) && !inParty) {
    const curAlert = alertLevel(state, state.location)
    const needPalace = palaceNeedsPersuading(state)
    const goalDesc = curAlert > 0
      ? `向${npc.name}據理陳情，爭取當日城門放行並減輕本地警戒`
      : needPalace
        ? `說服${npc.name}通融放行，允許進入王城／禁區`
        : `向${npc.name}據理交涉，爭取守衛信任與城門通行便利`
    options.push({
      kind: 'guard_pass',
      label: curAlert > 0 ? '求情減警戒／放行' : needPalace ? '說服通融進王宮' : '爭取城防通行信任',
      icon: '🏰',
      goalText: goalDesc,
      rewardPreview: curAlert > 0
        ? '勝利後本地警戒 -1 並簽發當日通行證'
        : needPalace
          ? '勝利後直接獲得王城／禁區通行許可'
          : '勝利後簽發當日通行證並微幅提升城邦聲望',
      blockedStyles: ['intimidate', 'charm'],
      blockedReasons: {
        intimidate: '對執法衛兵公然威懾無效，硬碰硬只會招來巡邏隊圍捕',
        charm: '值勤衛兵受軍紀約束，普通調情與甜言蜜語無法矇混過關',
      },
      preferredStyle: 'logic',
    })
  }

  // 6) 勸自由冒險者或符合條件的平民入隊／免佣同行
  const kind = npcKind(npc)
  if (
    (kind === 'adventurer' || (kind === 'commoner' && !npc.tags?.includes('child') && !npc.tags?.includes('royal') && !npc.tags?.includes('noble')))
    && !inParty
    && !isInAnyRoster(state, npc.id)
    && !isUnhireable(npc.id)
    && !npc.fixed
    && !npc.keeper
    && !npc.stationed
    && !npc.dead
    && !npc.tags?.includes('slave')
    && !isBound(state)
  ) {
    const refusal = inviteRefusal(state, npc.id)
    // 允許即使尚未達一般邀請好感門檻也能硬靠嘴炮挑戰，但過濾掉完全不可入隊／滿編情況
    const hardBlocked = refusal && /不能自己邀請|已經在隊伍|不會隨便跟人走|沒辦法跟你們同行|有自己的事/.test(refusal)
    if (!hardBlocked) {
      const targetDesc = kind === 'adventurer' ? '自由冒險者' : '平民'
      options.push({
        kind: 'recruit_party',
        label: '說服入隊同行',
        icon: '⚔️',
        goalText: `說服${targetDesc}${npc.name}認同你的理念與實力，免費加入你的隊伍`,
        rewardPreview: partyRoom(state) > 0
          ? '勝利後直接免佣加入戰鬥隊伍（若好感偏低則開局處於劣勢）'
          : campReserveRoom(state) > 0
            ? '主力滿編：勝利後直接加入「長休營地備戰席」隨時換班'
            : '編制已滿：勝利後大幅提升好感並記住入隊約定',
        blockedStyles: ['intimidate'],
        blockedReasons: {
          intimidate: '絕不會有人因為恐嚇威脅而真心把後背交給你！請改用邏輯或魅惑',
        },
        preferredStyle: 'logic',
      })
    }
  }

  // 7) 邀平民加入營地後勤（免安家費）
  if (kind === 'commoner' && !inParty && !isInAnyRoster(state, npc.id) && !isBound(state)) {
    const campPreview = previewCampCommonerRecruit(state, npc)
    const onlyMoneyShort = !campPreview.allowed && (campPreview.reason?.includes('安家路費不足') ?? false)
    if (campPreview.allowed || onlyMoneyShort) {
      options.push({
        kind: 'camp_recruit',
        label: `邀入營地（${campPreview.skillName}）`,
        icon: '⛺',
        goalText: `誠邀${npc.name}免安家費加入你的長休營地後勤團隊，施展${campPreview.skillName}專長`,
        rewardPreview: `勝利後免付 ${campPreview.feeCc} 白鶴直接入駐營地後勤席！`,
        blockedStyles: ['intimidate'],
        blockedReasons: {
          intimidate: '靠恐嚇強拉來的工匠只會陽奉陰違，無法真心照料營地後勤',
        },
        preferredStyle: 'logic',
      })
    }
  }

  // 8) 邀平民來自宅當家僕
  if (kind === 'commoner' && !inParty && !npc.staff && !npc.cohabit && inviteHome(state)) {
    const ref = staffInviteRefusal(state, npc.id)
    // 允許親密度略低也能用嘴炮試圖說服，只過濾硬體限制（沒房/固定職責/滿員）
    const hardBlocked = ref && !/親密度要/.test(ref)
    if (!hardBlocked) {
      const job: StaffJob = STAFF_JOBS[Math.abs(npc.id.charCodeAt(npc.id.length - 1) || 0) % STAFF_JOBS.length] ?? 'maid'
      options.push({
        kind: 'staff_invite',
        label: `邀來自宅當${jobName(job)}`,
        icon: '🏠',
        goalText: `說服${npc.name}前來你的自宅擔任${jobName(job)}`,
        rewardPreview: `勝利後直接敲定家僕聘約（擔任${jobName(job)}）`,
        blockedStyles: ['intimidate'],
        blockedReasons: {
          intimidate: '強迫來的家僕絕不可靠，無法以威懾迫使普通人來家裡做事',
        },
        preferredStyle: 'charm',
        payload: { staffJob: job },
      })
    }
  }

  // 9) 邀心儀之人同居（需已有自宅、非固定店主，且好感至少 >= 25）
  if (!inParty && !npc.cohabit && cohabitHome(state)) {
    const aff = state.relationships?.[npc.id]?.affinity ?? 0
    const ref = cohabitRefusal(state, npc.id)
    const hardBlocked = ref && !/親密度要/.test(ref)
    if (!hardBlocked && aff >= 25) {
      options.push({
        kind: 'cohabit_invite',
        label: '打動心防邀同居',
        icon: '💕',
        goalText: `向${npc.name}傾訴真心，打動對方搬進你的自宅共同生活`,
        rewardPreview: '勝利後直接答應搬入你的自宅同居！',
        blockedStyles: ['intimidate'],
        blockedReasons: {
          intimidate: '感情與同居絕不能靠恐嚇脅迫！威懾對同居交涉完全無效',
        },
        preferredStyle: 'charm',
      })
    }
  }

  // 10) 貴族／權貴結交與城邦美譽
  if (isNobleOrEminentNpc(npc) && !inParty && loc.faction) {
    options.push({
      kind: 'noble_endorse',
      label: '結交權貴贏城邦美譽',
      icon: '👑',
      goalText: `在談吐與見識上折服${npc.name}，贏得對方在${loc.name}上流圈的讚譽與引薦`,
      rewardPreview: '勝利後真實提升本地勢力聲望 +3~5 與顯著親密度',
      blockedStyles: ['intimidate'],
      blockedReasons: {
        intimidate: '在公眾場合威懾有頭有臉的權貴不僅無效，還只會讓對方認定你粗鄙失禮',
      },
      preferredStyle: 'logic',
    })
  }

  // 11) 免費套取城中情報／線索（未鎖死且還有線索可挖時）
  if (!inParty && !askAroundBlock(state)) {
    options.push({
      kind: 'gather_intel',
      label: '免費套取城中情報',
      icon: '🗞️',
      goalText: `不動聲色地向${npc.name}套話，免費打探${loc.name}與周邊不為人知的線索`,
      rewardPreview: '勝利後免付打聽費，直接觸發一次真實城鎮情報探索',
      blockedStyles: [],
      blockedReasons: {},
      preferredStyle: 'charm',
    })
  }

  // 12) 永遠保留的自由交涉選項（含 AI 安全白名單兌現＋持久化承諾記憶）
  options.push({
    kind: 'free_custom',
    label: '自由交涉（自訂目的）',
    icon: '💬',
    goalText: `說服${npc.name}答應你的請求`,
    rewardPreview: '勝利後寫入永久口頭承諾記憶；連線 AI 時按安全白名單自動兌現合理收穫',
    blockedStyles: inferFreeGoalBlockedStyles(npc, ''),
    blockedReasons: buildFreeGoalBlockedReasons(npc, inferFreeGoalBlockedStyles(npc, '')),
    preferredStyle: 'logic',
  })

  return options
}

/** 針對玩家手打的自由目的，依關鍵詞與 NPC 身分智慧推導合理的流派禁手 */
export function inferFreeGoalBlockedStyles(npc: NpcRecord, goalText: string): DebateAttackStyle[] {
  const txt = goalText.trim()
  const blocked: DebateAttackStyle[] = []
  if (isGuardOrOfficialNpc(npc)) {
    blocked.push('intimidate')
    if (/放行|通融|王宮|罰金|警戒|通行/.test(txt)) blocked.push('charm')
  }
  if (isNobleOrEminentNpc(npc) && /引薦|支持|合作|美言|結交|賞賜|資助/.test(txt)) {
    blocked.push('intimidate')
  }
  if (/入隊|同行|加入|當夥伴|跟我走|同居|搬進|交往|戀愛|表白|喜歡|約會|親|家僕|營地|當朋友/.test(txt)) {
    blocked.push('intimidate')
  }
  if ((npc.hostile || npc.tags?.some((t) => ['bandit', 'thug', 'outlaw'].includes(t))) && /退讓|放過|滾|別打|投降|繳械/.test(txt)) {
    blocked.push('charm')
  }
  return sanitizeBlockedStyles(blocked, 'logic')
}

export function buildFreeGoalBlockedReasons(
  npc: NpcRecord,
  blocked: readonly DebateAttackStyle[],
): Partial<Record<DebateAttackStyle, string>> {
  const reasons: Partial<Record<DebateAttackStyle, string>> = {}
  if (blocked.includes('intimidate')) {
    reasons.intimidate = isGuardOrOfficialNpc(npc)
      ? '對執法守衛公然威懾無效，只會激怒對方'
      : '這類講求自願或體面的請求無法靠恐嚇逼迫達成'
  }
  if (blocked.includes('charm')) {
    reasons.charm = isGuardOrOfficialNpc(npc)
      ? '對方受紀律約束，軟語魅惑難以奏效'
      : '對方戒心極重或殺意正濃，溫言魅惑行不通'
  }
  if (blocked.includes('logic')) {
    reasons.logic = '對方此刻完全不講道理，純論理難以打動'
  }
  return reasons
}

/**
 * 智慧解析本次舌戰的目的規格：
 * - 若明確傳了 goalKind（玩家點了快捷目的晶片），直接取對應規格；
 * - 若玩家沒點晶片而是自己手打文字，先試著自動比對本 NPC 可執行的結構化目的（例如對商人打「便宜點打折」→ 自動綁定 shop_discount！），
 *   比對不到再平滑落入 `free_custom` 並套用智慧禁手推導！
 */
export function resolveDebateGoalSpec(
  state: GameState,
  npc: NpcRecord,
  opts: {
    goalKind?: DebateGoalKind
    playerGoal?: string
    commissionId?: string
  },
): DebateGoalOption {
  const available = listDebateGoalsForNpc(state, npc)
  const rawText = (opts.playerGoal ?? '').trim()

  if (opts.goalKind && opts.goalKind !== 'free_custom') {
    const exact = available.find(
      (g) => g.kind === opts.goalKind && (!opts.commissionId || g.payload?.commissionId === opts.commissionId),
    )
    if (exact) {
      return {
        ...exact,
        goalText: rawText || exact.goalText,
      }
    }
  }

  // 未明確指定類型但手打了文字：做一次保守且高準確率的意圖自動路由
  if ((!opts.goalKind || opts.goalKind === 'free_custom') && rawText) {
    const find = (k: DebateGoalKind) => available.find((g) => g.kind === k)
    if (/打折|砍價|便宜|優惠|算少|讓利|減價/.test(rawText)) {
      const shop = find('shop_discount')
      if (shop) return { ...shop, goalText: rawText }
      const inn = find('inn_discount')
      if (inn) return { ...inn, goalText: rawText }
    }
    if (/住店|房費|免費住|免單|開房/.test(rawText)) {
      const inn = find('inn_discount')
      if (inn) return { ...inn, goalText: rawText }
    }
    if (/入隊|跟我走|一起冒險|加入隊伍|當隊友|免佣|免費雇/.test(rawText)) {
      const rec = find('recruit_party') ?? find('captive_persuade')
      if (rec) return { ...rec, goalText: rawText }
    }
    if (/營地|後勤|駐紮/.test(rawText)) {
      const camp = find('camp_recruit')
      if (camp) return { ...camp, goalText: rawText }
    }
    if (/家僕|來我家做事|當女僕|當廚師|當園丁|當管家/.test(rawText)) {
      const stf = find('staff_invite')
      if (stf) return { ...stf, goalText: rawText }
    }
    if (/同居|搬進我家|跟我一起住/.test(rawText)) {
      const coh = find('cohabit_invite')
      if (coh) return { ...coh, goalText: rawText }
    }
    if (/放行|進城|進王宮|王城|通行證|減警戒|別抓我/.test(rawText)) {
      const guard = find('guard_pass')
      if (guard) return { ...guard, goalText: rawText }
    }
    if (/情報|打聽|線索|消息|傳聞|黑市/.test(rawText)) {
      const intel = find('gather_intel')
      if (intel) return { ...intel, goalText: rawText }
    }
  }

  // 落入自由目的
  const goalText = rawText || `說服${npc.name}答應你的請求`
  const blocked = inferFreeGoalBlockedStyles(npc, goalText)
  return {
    kind: 'free_custom',
    label: '自由交涉',
    icon: '💬',
    goalText,
    rewardPreview: '勝利後寫入永久承諾記憶，並依安全白名單兌現合理成果',
    blockedStyles: blocked,
    blockedReasons: buildFreeGoalBlockedReasons(npc, blocked),
    preferredStyle: blocked.includes('logic') ? (blocked.includes('charm') ? 'intimidate' : 'charm') : 'logic',
  }
}

/** 幫當前城邦所屬勢力加減聲望（透過 report.changes.reputation 交由 commitReport 統一受爵位封頂並落盤） */
function adjustLocalReputation(state: GameState, report: Report, delta: number): string {
  const loc = locationById(state.location)
  const fid = canonicalReputationFaction(loc.faction)
  if (!fid || !delta) return ''
  ;(report.changes.reputation ??= []).push({ faction: fid, delta })
  const cur = reputationOf(state, fid)
  const cap = reputationCapForFaction(state, fid)
  const label = factionName(fid)
  if (delta > 0 && cap !== null && cur >= cap) {
    return `${label}聲望已達當前爵位上限（${cap}）`
  }
  return `${label}聲望 ${delta > 0 ? '+' : ''}${delta}`
}

/**
 * 舌戰勝利後，根據本次目的規格「真正改寫遊戲世界狀態」！
 * 絕不空轉、絕不破壞既有規則上限。
 */
export function executeDebateGoalOnVictory(
  state: GameState,
  npc: NpcRecord | undefined,
  goal: DebateGoalOption,
  winType: DebateAttackStyle,
  report: Report,
): DebateGoalExecutionResult {
  if (!npc) {
    return { executed: false, headline: '交涉結束', detail: '', tags: [] }
  }

  switch (goal.kind) {
    case 'shop_discount': {
      const key = goal.payload?.shopKey
      if (!key) break
      const flagKey = `discount:${key}`
      const cur = Number(state.flags[flagKey] ?? 0) || 0
      const add = winType === 'charm' ? 0.1 : 0.08
      const next = Math.min(0.25, Math.round((cur + add) * 100) / 100)
      state.flags[flagKey] = next
      ;(report.changes.flags ??= {})[flagKey] = next
      const pct = Math.round(next * 100)
      const gainedPct = Math.round((next - cur) * 100)
      let extra = ''
      if (winType === 'intimidate') {
        raiseAlert(state, state.location, 1)
        extra = '（但你強硬施壓引來旁人側目，本地警戒 +1）'
      }
      return {
        executed: true,
        headline: `🛒 商鋪真實折扣生效：總折扣達 ${pct}%！`,
        detail: gainedPct > 0
          ? `${npc.name}當場讓利，本店談判折扣提高 +${gainedPct}%（累計 ${pct}%，下次購物立刻生效）！${extra}`
          : `${npc.name}已給出最高上限 ${pct}% 的破盤價！${extra}`,
        tags: ['商鋪砍價成功', `折扣${pct}%`],
      }
    }

    case 'inn_discount': {
      const pct = winType === 'charm' ? 0.7 : 0.5
      const dayKey = `inn_discount_day:${state.location}`
      const pctKey = `inn_discount_pct:${state.location}`
      state.flags[dayKey] = state.time.day
      state.flags[pctKey] = pct
      ;(report.changes.flags ??= {})[dayKey] = state.time.day
      ;(report.changes.flags ??= {})[pctKey] = pct
      const payFold = Math.round((1 - pct) * 10)
      return {
        executed: true,
        headline: `🛏️ 今日旅店房費 ${payFold} 折生效！`,
        detail: `${npc.name}答應今日入住旅店給你破例打 ${payFold} 折（今日在本地旅店長休自動扣減房費）！`,
        tags: ['旅店殺價成功'],
      }
    }

    case 'recruit_party': {
      if (partyRoom(state) > 0 || campReserveRoom(state) > 0) {
        const res = joinPartyOrReserve(state, npc, 'voluntary', report)
        const stored = state.npcs?.[npc.id]
        if (stored) delete stored.hostile
        const rel = ensureRelationship(state, npc)
        rel.toPlayer = winType === 'charm'
          ? '被你的溫言魅力與真誠深深打動，甘願追隨左右。'
          : '在舌戰中折服於你的見識與格局，決定與你並肩冒險。'
        // 若對方原本在今日酒館候選中，從候選清單移除避免重複
        const tav = state.taverns?.[state.location]
        if (tav) {
          tav.candidates = tav.candidates.filter((c) => c.npc !== npc.id)
        }
        return {
          executed: true,
          headline: res.placedIn === 'combat'
            ? `⚔️ ${npc.name}正式免佣加入你的隊伍！`
            : `⛺ ${npc.name}正式加入長休營地備戰席！`,
          detail: res.placedIn === 'combat'
            ? `${npc.name}徹底被你說服，不收分文直接入隊隨行！`
            : `戰鬥主力已滿 4 人，${npc.name}欣然進駐你的「長休營地備戰席」，下次長休可隨時換班出戰！`,
          tags: ['舌戰募才成功'],
        }
      }
      addAffinity(state, report, npc.id, 12, '舌戰折服，約定日後空出位置再同行')
      return {
        executed: true,
        headline: `⚔️ ${npc.name}心服口服（目前 8 人編制已滿）`,
        detail: `${npc.name}已答應追隨你，但目前戰鬥隊與營地備戰席全滿，親密度額外 +12，騰出位置即可隨時招入！`,
        tags: ['編制已滿'],
      }
    }

    case 'camp_recruit': {
      // 舌戰勝出免安家費：先補貼掉安家費再呼叫 recruitCommonerToCamp，確保走完所有正規入營邏輯
      const preview = previewCampCommonerRecruit(state, npc)
      const waivedFee = preview.feeCc
      if (waivedFee > 0) state.money_cc += waivedFee
      const res = recruitCommonerToCamp(state, npc)
      if (!res.ok) {
        if (waivedFee > 0) state.money_cc = Math.max(0, state.money_cc - waivedFee)
        return {
          executed: false,
          headline: `⛺ 未能完成入營：${res.error ?? '席位不足'}`,
          detail: res.error ?? '營地後勤席位已滿。',
          tags: [],
        }
      }
      return {
        executed: true,
        headline: `⛺ ${npc.name}免安家費入駐營地後勤！`,
        detail: `${npc.name}被你說動，免去 ${waivedFee} 白鶴安家費直接加入長休營地後勤隊（專精 ${preview.skillIcon} ${preview.skillName}）！`,
        tags: ['營地招賢成功'],
      }
    }

    case 'staff_invite': {
      const job: StaffJob = goal.payload?.staffJob ?? 'maid'
      const msg = applyStaffInvite(state, report, `${npc.id}:${job}`, 'success')
      return {
        executed: true,
        headline: `🏠 ${npc.name}答應到自宅擔任${jobName(job)}！`,
        detail: msg,
        tags: ['家僕聘約達成'],
      }
    }

    case 'cohabit_invite': {
      const msg = applyCohabitInvite(state, report, npc.id, 'success')
      return {
        executed: true,
        headline: `💕 ${npc.name}點頭答應與你同居！`,
        detail: msg,
        tags: ['同居約定達成'],
      }
    }

    case 'commission_reveal': {
      const commId = goal.payload?.commissionId
      const revealed = commId ? revealCommission(state, commId, `在舌戰交鋒中被你撬出實情。`) : null
      if (revealed) {
        return {
          executed: true,
          headline: `🕵️ 撬出隱秘委託：「${revealed.title}」`,
          detail: `${npc.name}終於吐露真言，隱秘委託「${revealed.title}」已完整揭露，現在可以直接接取！`,
          tags: ['隱秘委託揭露'],
        }
      }
      break
    }

    case 'commission_resolve': {
      const commId = goal.payload?.commissionId
      if (commId) {
        const res = progressCommission(state, commId, {
          markReady: true,
          note: `你在舌戰中以${winType === 'logic' ? '嚴密邏輯' : winType === 'intimidate' ? '強硬氣場' : '溫言攻心'}徹底說服了${npc.name}，交涉圓滿落幕。`,
          nextObjective: '交涉已辦妥，回去向委託人覆命領賞吧！',
        })
        if (res.ok) {
          return {
            executed: true,
            headline: `📜 委託「${res.commission.title}」交涉圓滿完成！`,
            detail: `${npc.name}已點頭照辦！快回去找「${res.commission.giverName}」覆命領取報酬！`,
            tags: ['委託交涉完成'],
          }
        }
      }
      break
    }

    case 'gather_intel': {
      if (!askAroundBlock(state)) {
        // 免付打聽費：先補上打聽成本再跑正規 askAround 邏輯，或者檢查執行結果
        const beforeMoney = state.money_cc
        try {
          const askReport = askAround(state)
          state.money_cc = beforeMoney // 嘴炮白嫖情報，退還所有打聽花費！
          return {
            executed: true,
            headline: '🗞️ 免費套出城中重要情報！',
            detail: askReport.outcome.summary || `你從${npc.name}口中免費套出了新的城鎮與地下城線索！`,
            tags: ['免費套取情報'],
          }
        } catch {
          state.money_cc = beforeMoney
        }
      }
      const repNote = adjustLocalReputation(state, report, 1)
      return {
        executed: true,
        headline: '🗞️ 套出當地風聲與人脈',
        detail: `${npc.name}和你聊了不少城中秘辛（本地線索已探明殆盡${repNote ? `，${repNote}` : ''}）。`,
        tags: ['打探消息'],
      }
    }

    case 'guard_pass': {
      const notes: string[] = []
      const locId = state.location
      const curAlert = alertLevel(state, locId)
      if (curAlert > 0) {
        const nextLevel = Math.max(0, curAlert - 1)
        if (nextLevel === 0) delete state.alerts?.[locId]
        else (state.alerts ??= {})[locId] = { level: nextLevel, day: state.time.day }
        notes.push(`本地警戒降至 ${nextLevel}`)
      }
      ;(state.gatePass ??= {})[locId] = state.time.day
      notes.push('簽發今日城門通行許可')
      if (palaceNeedsPersuading(state)) {
        const palaceMsg = settlePalacePersuasion(state, true, false)
        notes.push(palaceMsg)
      } else {
        const repMsg = adjustLocalReputation(state, report, 2)
        if (repMsg) notes.push(repMsg)
      }
      return {
        executed: true,
        headline: '🏰 守衛點頭放行，通行許可生效！',
        detail: `${npc.name}認可了你的說詞：${notes.join('；')}。`,
        tags: ['城防放行成功'],
      }
    }

    case 'captive_persuade': {
      const member = state.party.find((m) => m.id === npc.id && !m.isPlayer && m.bond === 'captive')
      if (member) {
        member.bond = 'voluntary'
        delete member.nonCombatant
        const stored = state.npcs?.[npc.id]
        if (stored) delete stored.hostile
        const rel = ensureRelationship(state, npc)
        rel.toPlayer = '在舌戰交鋒中被你打動心防，從俘虜轉為自願並肩的夥伴。'
        addAffinity(state, report, npc.id, 10, '舌戰攻心成功，放下芥蒂自願同行')
        reconcileHostileBond(state, npc.id, 'comrade', '舌戰攻心化敵為友')
        const afterAff = report.changes.affinity?.find((a) => a.npc === npc.id)?.after
        if (afterAff !== undefined) member.affinity = afterAff
        else member.affinity = state.relationships?.[npc.id]?.affinity ?? member.affinity
        return {
          executed: true,
          headline: `⛓️ ${npc.name}解除俘虜身分，成為自願戰鬥隊友！`,
          detail: `${npc.name}徹底放下敵意與防備，正式解除俘虜束縛、以自願戰友身分加入作戰隊列！`,
          tags: ['俘虜勸降成功'],
        }
      }
      break
    }

    case 'noble_endorse': {
      const delta = winType === 'charm' ? 5 : 4
      const repNote = adjustLocalReputation(state, report, delta)
      addAffinity(state, report, npc.id, 6, '在舌戰中展現不凡氣度與見識')
      const flagKey = `noble_endorsed:${npc.id}`
      state.flags[flagKey] = state.time.day
      ;(report.changes.flags ??= {})[flagKey] = state.time.day
      const endRes = grantNobleEndorsement(state, npc, undefined, 'debate')
      const letterNote = endRes.ok && endRes.endorsement
        ? `並親筆簽發【${endRes.endorsement.sponsorTitle}】晉爵書面引薦信！`
        : '並願在宮廷上流圈為你美言引薦！'
      return {
        executed: true,
        headline: endRes.ok ? `📜 贏得貴族書面引薦信，${repNote || '聲望大增'}！` : `👑 贏得權貴青睞，${repNote || '上流圈美譽大增'}！`,
        detail: `${npc.name}對你刮目相看，${letterNote}（${repNote || '聲望提升'}，親密度額外 +6）`,
        tags: ['權貴引薦'],
      }
    }

    case 'free_custom':
    default: {
      // 自由目的：先立即落地一條高重要度的「口頭承諾記憶」，讓後續所有 AI 對話／自由行動都會認帳！
      const promiseNote = `${npc.name}在舌戰中輸給了你，當面答應履行約定：「${goal.goalText.slice(0, 48)}」。`
      addMemory(
        state,
        {
          time: { ...state.time },
          location: state.location,
          scene: '舌戰口頭約定',
          participants: ['pc', npc.id],
          summary: promiseNote,
          importance: 3,
          bondTag: 'debate',
          indelible: true,
        },
        { allowBetrayal: false, targetNpcIds: [npc.id] },
      )
      const rel = ensureRelationship(state, npc)
      rel.toPlayer = `${rel.toPlayer ? `${rel.toPlayer.slice(0, 60)} ` : ''}（曾於舌戰中答應：${goal.goalText.slice(0, 26)}）`
      return {
        executed: true,
        headline: '💬 對方當面立下承諾（已載入永久記憶）',
        detail: `${promiseNote} 後續與${npc.name}對話或發起自由行動時，對方將記得並配合兌現此事！`,
        tags: ['口頭承諾生效'],
        needsFreeAiFulfill: true,
      }
    }
  }

  return { executed: false, headline: '交涉達成共識', detail: '', tags: [] }
}

/** 依 NPC 社會階層 T0~T4 嚴格封頂「自由目的」AI 白名單可給予的錢與物品價值，杜絕白嫖刷錢／刷神裝 */
export function freeFulfillCaps(socialTier: number): { maxMoneyCc: number; maxItemPriceCc: number } {
  if (socialTier <= 0) return { maxMoneyCc: 20, maxItemPriceCc: 25 }
  if (socialTier === 1) return { maxMoneyCc: 55, maxItemPriceCc: 60 }
  if (socialTier === 2) return { maxMoneyCc: 120, maxItemPriceCc: 130 }
  if (socialTier === 3) return { maxMoneyCc: 220, maxItemPriceCc: 220 }
  return { maxMoneyCc: 320, maxItemPriceCc: 300 }
}

/** 安全驗證一個自由目的 AI 贈禮物品是否在真實物品庫且不超過該階層價格上限 */
export function isSafeFreeGiftItem(itemName: string, maxPriceCc: number): boolean {
  const def = itemDef(itemName)
  if (!def) return false
  if (def.rarity === 'epic' || def.rarity === 'legendary') return false
  if (def.category === 'key') return false
  const price = def.price_cc ?? 0
  return price > 0 && price <= maxPriceCc
}

/** 列出可供 AI 參考的少量安全常見小禮物名單（節省 Token） */
export function sampleSafeGiftItems(maxPriceCc: number): string[] {
  return itemRules.items
    .filter((it) => isSafeFreeGiftItem(it.name, maxPriceCc) && ['food', 'consumable', 'material', 'misc'].includes(it.category))
    .slice(0, 18)
    .map((it) => it.name)
}

/**
 * 執行自由目的的 AI 安全白名單追加兌現（嚴格限額、最多 2 項效果、寫入同一份 Report）
 */
export function applyFreeDebateFulfillment(
  state: GameState,
  npc: NpcRecord,
  socialTier: number,
  winType: DebateAttackStyle,
  verdict: DebateFreeFulfillVerdict,
  report: Report,
): string[] {
  const caps = freeFulfillCaps(socialTier)
  const appliedNotes: string[] = []
  let appliedCount = 0

  for (const eff of verdict.effects.slice(0, 3)) {
    if (appliedCount >= 2) break
    if (eff.type === 'money_gift') {
      const amt = Math.max(0, Math.min(caps.maxMoneyCc, Math.round(eff.amount)))
      if (amt > 0) {
        state.money_cc += amt
        report.changes.money_cc = (report.changes.money_cc ?? 0) + amt
        appliedNotes.push(`💰 獲得 ${amt} 白鶴（${eff.reason}）`)
        appliedCount++
      }
    } else if (eff.type === 'item_gift') {
      if (isSafeFreeGiftItem(eff.itemName, caps.maxItemPriceCc)) {
        const qty = Math.max(1, Math.min(2, Math.round(eff.qty || 1)))
        addItem(state.inventory, eff.itemName, qty)
        ;(report.changes.items ??= []).push({ item: eff.itemName, qty })
        appliedNotes.push(`🎁 獲得「${eff.itemName}」×${qty}（${eff.reason}）`)
        appliedCount++
      }
    } else if (eff.type === 'affinity_delta') {
      const delta = Math.max(-12, Math.min(15, Math.round(eff.delta)))
      if (delta !== 0) {
        addAffinity(state, report, npc.id, delta, eff.reason || '舌戰自由交涉結果')
        appliedNotes.push(`❤️ 親密度 ${delta > 0 ? '+' : ''}${delta}`)
        appliedCount++
      }
    } else if (eff.type === 'reputation_delta') {
      const delta = Math.max(-4, Math.min(6, Math.round(eff.delta)))
      const msg = adjustLocalReputation(state, report, delta)
      if (msg) {
        appliedNotes.push(`🏛️ ${msg}`)
        appliedCount++
      }
    } else if (eff.type === 'alert_delta') {
      const delta = Math.max(-1, Math.min(2, Math.round(eff.delta)))
      if (delta > 0) {
        raiseAlert(state, state.location, delta)
        appliedNotes.push(`🚨 城鎮警戒 +${delta}`)
        appliedCount++
      } else if (delta < 0) {
        const cur = alertLevel(state, state.location)
        if (cur > 0) {
          const next = Math.max(0, cur + delta)
          if (next === 0) delete state.alerts?.[state.location]
          else (state.alerts ??= {})[state.location] = { level: next, day: state.time.day }
          appliedNotes.push(`🛡️ 城鎮警戒降至 ${next}`)
          appliedCount++
        }
      }
    } else if (eff.type === 'unlock_lead') {
      if (!askAroundBlock(state)) {
        const before = state.money_cc
        try {
          const r = askAround(state)
          state.money_cc = before
          appliedNotes.push(`🗞️ ${r.outcome.summary || '獲得新線索'}`)
          appliedCount++
        } catch {
          state.money_cc = before
        }
      }
    } else if (eff.type === 'promise' && eff.summary.trim()) {
      addMemory(
        state,
        {
          time: { ...state.time },
          location: state.location,
          scene: '舌戰承諾補充',
          participants: ['pc', npc.id],
          summary: eff.summary.trim().slice(0, 80),
          importance: 3,
          bondTag: 'debate',
          indelible: true,
        },
        { allowBetrayal: false, targetNpcIds: [npc.id] },
      )
      appliedNotes.push(`📌 約定成真：${eff.summary.trim().slice(0, 40)}`)
      appliedCount++
    } else if (eff.type === 'adult_scene' && winType === 'charm' && eff.label.trim()) {
      report.narration = {
        ...report.narration,
        adult_scene: eff.label.trim().slice(0, 60),
      }
      appliedNotes.push(`💋 觸發親密後續：${eff.label.trim().slice(0, 32)}`)
      appliedCount++
    }
  }

  return appliedNotes
}

/** 查詢本地今天是否有生效中的「舌戰旅店殺價折扣」（供 rest.ts 的 innCost 直接讀取） */
export function activeInnDebateDiscount(state: GameState): number {
  const day = Number(state.flags[`inn_discount_day:${state.location}`] ?? 0)
  if (day !== state.time.day) return 0
  const pct = Number(state.flags[`inn_discount_pct:${state.location}`] ?? 0)
  return Number.isFinite(pct) && pct > 0 ? Math.min(0.85, pct) : 0
}

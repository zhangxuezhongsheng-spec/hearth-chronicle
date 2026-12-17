// 長休記事本（Camp Log）＋ 優先級排隊與關聯融合 ＋ 關係轉折結算（40 好感雇傭轉夥伴 / 80 好感表白成情侶 / 僅雇傭可散夥）。
// 核心原則：程式碼是主體，所有狀態變動、里程碑判定、優先級排序與關係落盤皆由引擎精確驅動，AI 僅負責潤飾劇本與正文。

import { cancelBondTransition, confirmRomanceBond } from './bondWeb'
import { locationById, npcs as namedNpcs } from './data'
import { npcRecord } from './npcs'
import { leaveParty, pcOf } from './party'
import { addMemory, ensureRelationship, setAffinity } from './social'
import { hasStoryConfession, pruneStoryConfessionCampLogs, syncStoryLoversFromFlags } from './storyRomance'
import type { CampEventKind, CampNoteEntry, Character, GameState, Report } from './types'

export const PARTNER_AFFINITY_THRESHOLD = 40
export const ROMANCE_AFFINITY_THRESHOLD = 80
export const CRISIS_AFFINITY_THRESHOLD = -10

export const CAMP_EVENT_PRIORITY: Record<CampEventKind, number> = {
  confession: 100,
  trust_crisis: 92,
  hired_to_partner: 86,
  companion_conflict: 82,
  friendly_fire: 80,
  near_death_rescue: 76,
  boss_victory: 70,
  defeat_morale: 66,
  team_chemistry: 58,
  growth_milestone: 52,
  hometown_visit: 46,
  new_region: 40,
}

export const CAMP_EVENT_LABEL: Record<CampEventKind, string> = {
  confession: '心意表白',
  trust_crisis: '信任危機',
  hired_to_partner: '雇傭轉正',
  companion_conflict: '隊友矛盾・調停',
  friendly_fire: '誤傷復盤',
  near_death_rescue: '生死相救',
  boss_victory: '強敵慶功',
  defeat_morale: '敗後寬慰',
  team_chemistry: '隊內暗流',
  growth_milestone: '實力突破',
  hometown_visit: '故鄉夜話',
  new_region: '異鄉見聞',
}

export interface CampNightPlan {
  /** 本晚主戲事件（若無待演事件則為 null，走溫馨營地日常夜話） */
  primary: CampNoteEntry | null
  /** 可與主戲自然串聯的關聯事件（例如：剛一起打贏 Boss ＋ 她好感突破 40／80，讓劇本 AI 順勢串在一起寫） */
  linked: CampNoteEntry[]
  /** 排隊順延至下次長休的剩餘事件數 */
  remainingCount: number
}

function logOf(state: GameState): CampNoteEntry[] {
  return (state.campLog ??= [])
}

function flagsOf(state: GameState): Record<string, boolean | number | string> {
  return (state.flags ??= {})
}

export function isSpouse(state: GameState, npcId: string): boolean {
  return (
    state.relationships?.[npcId]?.romance === 'spouse' ||
    !!state.flags?.[`camp:spouse:${npcId}`] ||
    !!state.marriages?.some((m) => m.npcId === npcId)
  )
}

export function isLover(state: GameState, npcId: string): boolean {
  const r = state.relationships?.[npcId]?.romance
  return r === 'lover' || r === 'spouse' || !!state.flags?.[`camp:lover:${npcId}`] || isSpouse(state, npcId)
}

/** 隊內 NPC 是否符合「玩家白天／營地主動告白成為情侶」條件（戀人轉變進度已滿或好感 ≥ 80、非奴隸／俘虜／敵對、尚非戀人、且不在專屬故事表白名單中） */
export function canPlayerConfess(state: GameState, npcId: string): boolean {
  const m = state.party.find((c) => c.id === npcId && !c.isPlayer)
  if (!m) return false
  if (m.bond === 'slave' || m.bond === 'captive' || m.bond === 'guest') return false
  if (isLover(state, npcId)) return false
  if (hasStoryConfession(npcId)) return false
  const stored = state.npcs?.[npcId]
  if (stored?.dead || stored?.hostile) return false
  const rel = state.relationships?.[npcId]
  const bond = rel?.bond
  if (bond && (bond.type === 'enemy' || bond.type === 'rival')) return false
  if (bond?.transition?.to === 'lover' && bond.transition.awaitingCeremony === true) return true
  const aff = rel?.affinity ?? m.affinity ?? 0
  return aff >= ROMANCE_AFFINITY_THRESHOLD
}

/** 取得目前尚未結算且未過期的長休記事本條目（依優先級高到低排序） */
export function campLogActive(state: GameState): CampNoteEntry[] {
  const day = state.time.day
  return (state.campLog ?? [])
    .filter((e) => !e.consumed && (!e.expiresDay || e.expiresDay >= day))
    .sort((a, b) => b.priority - a.priority || a.day - b.day)
}

/** 往長休記事本寫入一筆待演事件（同類同對象未結算時去重覆寫） */
export function noteCampEvent(
  state: GameState,
  input: Omit<CampNoteEntry, 'id' | 'priority' | 'day' | 'location'> & {
    id?: string
    priority?: number
    day?: number
    location?: string
  },
): CampNoteEntry {
  const list = logOf(state)
  const day = input.day ?? state.time.day
  const location = input.location ?? state.location
  const priority = input.priority ?? CAMP_EVENT_PRIORITY[input.kind]

  const existing = list.find(
    (e) =>
      !e.consumed
      && e.kind === input.kind
      && (e.npcId ?? '') === (input.npcId ?? '')
      && (input.kind === 'confession' || input.kind === 'hired_to_partner' || input.kind === 'trust_crisis' || e.title === input.title),
  )
  if (existing) {
    existing.summary = input.summary
    existing.day = day
    existing.location = location
    existing.priority = Math.max(existing.priority, priority)
    if (input.meta) existing.meta = { ...(existing.meta ?? {}), ...input.meta }
    return existing
  }

  const entry: CampNoteEntry = {
    id: input.id ?? `camp_${input.kind}_${input.npcId ?? 'party'}_d${day}_${list.length + 1}`,
    kind: input.kind,
    priority,
    day,
    location,
    ...(input.npcId ? { npcId: input.npcId } : {}),
    ...(input.npcName ? { npcName: input.npcName } : {}),
    ...(input.secondaryNpcId ? { secondaryNpcId: input.secondaryNpcId } : {}),
    ...(input.secondaryNpcName ? { secondaryNpcName: input.secondaryNpcName } : {}),
    title: input.title,
    summary: input.summary,
    ...(input.expiresDay !== undefined ? { expiresDay: input.expiresDay } : {}),
    ...(input.meta ? { meta: input.meta } : {}),
  }
  list.push(entry)
  // 控制記事本總長度，保留未結算與最近 30 條已結算紀錄
  if (list.length > 60) {
    const active = list.filter((e) => !e.consumed)
    const done = list.filter((e) => e.consumed).slice(-24)
    state.campLog = [...done, ...active]
  }
  return entry
}

/** 掃描目前隊伍好感、雇傭狀態、故鄉、戀情吃醋等條件，自動補齊長休記事本條目（不重複建立） */
export function syncCampLogMilestones(state: GameState): void {
  // 0. 同步已完成專屬劇情表白的戀人狀態，並清理「劇情自帶表白角色」誤記的高好感長休表白待辦
  syncStoryLoversFromFlags(state)
  pruneStoryConfessionCampLogs(state)

  const flags = flagsOf(state)
  const day = state.time.day
  const loc = locationById(state.location)
  const companions = state.party.filter((m) => !m.isPlayer && m.bond !== 'slave' && m.bond !== 'captive' && m.bond !== 'guest')

  // 1. 清理超過過期日的低優先級雜談
  if (state.campLog?.length) {
    for (const e of state.campLog) {
      if (!e.consumed && e.expiresDay && e.expiresDay < day) {
        e.consumed = true
      }
    }
  }

  const lovers: Character[] = []
  const highAffCompanions: Character[] = []

  for (const m of companions) {
    const rel = state.relationships?.[m.id]
    const aff = rel?.affinity ?? m.affinity ?? 0
    const bond = rel?.bond

    const alreadyPlayed = (kind: CampEventKind) =>
      (state.campLog ?? []).some((e) => e.consumed && e.kind === kind && e.npcId === m.id)

    // (a) 雇傭狀態且已結成並肩戰友／知心摯友或好感 ≥ 40 → 記下「雇傭主動提出成為正式夥伴」
    const partnerReady =
      bond?.type === 'comrade' || bond?.type === 'confidant' || aff >= PARTNER_AFFINITY_THRESHOLD
    if (
      m.bond === 'hired'
      && partnerReady
      && !flags[`camp:partner:${m.id}`]
      && !flags[`camp:partner_declined:${m.id}`]
      && !alreadyPlayed('hired_to_partner')
    ) {
      noteCampEvent(state, {
        kind: 'hired_to_partner',
        npcId: m.id,
        npcName: m.name,
        title: `${m.name}想成為你的正式夥伴`,
        summary: `原以雇傭身分同行的${m.name}在一次次並肩歷險中早已將你視為信得過的同伴，今晚打算主動找你談心，提出不再計較雇傭費用、正式以夥伴身分與你並肩同行。`,
        meta: { affinity: aff, prevBond: 'hired', ...(bond?.type ? { bondType: bond.type } : {}) },
      })
    }

    // (b) 隊內成員戀人轉變進度滿（awaitingCeremony）或好感 ≥ 80 且尚非戀人（且非「個人故事自帶表白」的特殊角色）→ 記下最高優先級表白夜話
    const romanceCeremonyReady =
      bond?.transition?.to === 'lover' && bond.transition.awaitingCeremony === true
    if (
      (romanceCeremonyReady || aff >= ROMANCE_AFFINITY_THRESHOLD)
      && !isLover(state, m.id)
      && !hasStoryConfession(m.id)
      && !flags[`camp:confess_declined:${m.id}`]
      && !alreadyPlayed('confession')
    ) {
      noteCampEvent(state, {
        kind: 'confession',
        npcId: m.id,
        npcName: m.name,
        title: `${m.name}鼓起勇氣向你表白`,
        summary: `與${m.name}彼此間累積的深刻記憶與情愫已然滿溢，今晚打算在營火夜色下向你表明心意、確立戀人關係！`,
        meta: {
          affinity: aff,
          bond: m.bond ?? 'voluntary',
          ...(romanceCeremonyReady ? { fromBondTransition: true } : {}),
        },
      })
    }

    // (c) 信任危機：好感跌至 -10 以下（僅雇傭關係會提出可能散夥；正式夥伴不會散夥，但會坦誠攤牌溝通）
    if (aff <= CRISIS_AFFINITY_THRESHOLD && !flags[`camp:crisis_d${day}:${m.id}`]) {
      const canLeave = m.bond === 'hired' && !isLover(state, m.id)
      noteCampEvent(state, {
        kind: 'trust_crisis',
        npcId: m.id,
        npcName: m.name,
        title: `${m.name}心中的芥蒂與攤牌`,
        summary: canLeave
          ? `${m.name}（雇傭狀態，好感 ${aff}）對最近的經歷頗有微詞，今晚找你直面溝通；若未能安撫，她可能會解除雇傭散夥離開。`
          : `${m.name}（已是並肩夥伴，好感 ${aff}）心裡積著委屈與不滿，雖不至於離隊散夥，但今晚想跟你把話說開。`,
        expiresDay: day + 2,
        meta: { affinity: aff, canLeave },
      })
    }

    // (d) 首次帶隊友回到她的故鄉／所屬城鎮
    const rec = npcRecord(state, m.id)
    const homeLoc = rec?.location ?? namedNpcs.find((n) => n.id === m.id)?.location
    if (homeLoc && homeLoc === state.location && loc.type !== 'dungeon' && !flags[`camp:hometown:${m.id}:${homeLoc}`]) {
      flags[`camp:hometown:${m.id}:${homeLoc}`] = true
      noteCampEvent(state, {
        kind: 'hometown_visit',
        npcId: m.id,
        npcName: m.name,
        title: `重返${m.name}的故地「${loc.name}」`,
        summary: `隊伍來到了${m.name}熟悉的「${loc.name}」，夜晚休整時她忍不住聊起這座城邦的往事與舊記憶。`,
        expiresDay: day + 2,
      })
    }

    if (isLover(state, m.id)) lovers.push(m)
    if (aff >= 60) highAffCompanions.push(m)
  }

  // (e) 隊內修羅場／吃醋／化學反應：已有戀人且隊裡還有另一位高好感（≥60）隊友，或兩位彼此在 toOthers 有關係的隊友同行
  if (lovers.length >= 1 && highAffCompanions.length >= 2) {
    const other = highAffCompanions.find((m) => !lovers.some((l) => l.id === m.id))
    const lover = lovers[0]
    if (other && lover && !flags[`camp:jealousy:${lover.id}:${other.id}`]) {
      flags[`camp:jealousy:${lover.id}:${other.id}`] = true
      noteCampEvent(state, {
        kind: 'team_chemistry',
        npcId: lover.id,
        npcName: lover.name,
        secondaryNpcId: other.id,
        secondaryNpcName: other.name,
        title: `${lover.name}與${other.name}之間微妙的眼神交鋒`,
        summary: `已是戀人的${lover.name}察覺你與${other.name}走得很近，營地燈火下氣氛微妙又帶著幾分吃醋與試探。`,
        expiresDay: day + 3,
      })
    }
  }

  // (f) 首次抵達新大區（主角出生地所屬大區不算異鄉）
  const pcBirth = state.party.find((m) => m.isPlayer)?.birthplace
  const birthRegion = pcBirth ? locationById(pcBirth).region : undefined
  const regionFlag = `camp:region:${loc.region}`
  if (companions.length > 0 && !flags[regionFlag] && day > 1 && loc.region !== birthRegion) {
    flags[regionFlag] = true
    const leadNpc = companions[0]!
    noteCampEvent(state, {
      kind: 'new_region',
      npcId: leadNpc.id,
      npcName: leadNpc.name,
      title: `初抵異鄉・${loc.name}的夜晚`,
      summary: `隊伍首次踏入「${loc.name}」一帶歇腳，${leadNpc.name}與大夥聊起這片土地的風土人情與傳聞。`,
      expiresDay: day + 2,
    })
  }
}

/** 提交報告時自動擷取值得記進長休記事本的大事（首領慶功、瀕死獲救、戰敗低落、實力突破、好感門檻） */
export function recordCampEventsFromReport(state: GameState, report: Report): void {
  const day = state.time.day
  const companions = state.party.filter((m) => !m.isPlayer && m.bond !== 'slave' && m.bond !== 'captive')

  // 1. 戰鬥里程碑
  if (report.kind === 'combat' && companions.length > 0) {
    const tags = report.outcome.tags ?? []
    const summary = report.outcome.summary ?? ''
    const lead = companions[0]!
    if (report.outcome.result === 'victory') {
      const isBossFight = tags.some((t) => /層主|首領|世界|Boss|頭目/i.test(t)) || /層主|首領|世界 Boss|巨魔|古龍/.test(summary)
      if (isBossFight) {
        noteCampEvent(state, {
          kind: 'boss_victory',
          npcId: lead.id,
          npcName: lead.name,
          title: '強敵討伐後的慶功之夜',
          summary: `隊伍齊心擊倒了強敵（${summary.slice(0, 70)}），眾人帶著戰利品與劫後餘生的暢快回到休整處。`,
          expiresDay: day + 3,
        })
      }
      const hadNearDeath = tags.some((t) => /倒下|重傷|瀕死/.test(t))
        || state.party.some((m) => m.status.includes('grievous_wound') || m.hp <= Math.max(2, Math.round(m.maxHp * 0.25)))
      if (hadNearDeath) {
        const hurt = companions.find((m) => m.status.includes('grievous_wound') || m.hp <= m.maxHp * 0.35) ?? lead
        noteCampEvent(state, {
          kind: 'near_death_rescue',
          npcId: hurt.id,
          npcName: hurt.name,
          title: '死裡逃生後的換藥夜談',
          summary: `剛才的激戰九死一生，有人險些倒在血泊中；今晚換藥包紮時，${hurt.name}忍不住說起剛才差點失去彼此的後怕。`,
          expiresDay: day + 3,
        })
      }
      // 偵測戰鬥中的誤傷／大失敗失手波及（供長休夜談復盤安撫）
      const hadFumble = (report.timeline ?? []).some((ev) => ev.roll?.natural === 1)
        || /誤傷|误伤|波及|失手/.test(summary)
      if (hadFumble && !flagsOf(state)[`camp:ff_d${day}`]) {
        flagsOf(state)[`camp:ff_d${day}`] = true
        const affected = companions.find((m) => m.hp < m.maxHp) ?? lead
        const partner = companions.find((m) => m.id !== affected.id)
        noteCampEvent(state, {
          kind: 'friendly_fire',
          npcId: affected.id,
          npcName: affected.name,
          ...(partner ? { secondaryNpcId: partner.id, secondaryNpcName: partner.name } : {}),
          title: `激戰中的誤傷與失手復盤（${affected.name}）`,
          summary: partner
            ? `白天混戰裡一次走火／失誤險些波及${affected.name}，${partner.name}也目睹全程；夜裡回營包紮吃飯後，大夥需要你來安撫並說清往後的配合。`
            : `白天混戰中出現一次險象環生的失手與誤傷，${affected.name}雖硬撐著打完了仗，夜裡休整時心頭仍憋著後怕與疙瘩，等著你的表態。`,
          expiresDay: day + 2,
        })
      }
      // 偵測慘烈戰鬥後兩名隊友因戰術／分贓／作風產生的摩擦（需主角調停）
      if (companions.length >= 2 && hadNearDeath) {
        const a = companions[0]!
        const b = companions[1]!
        const cKey = `camp:conflict:${a.id}:${b.id}:d${Math.floor(day / 3)}`
        if (!flagsOf(state)[cKey]) {
          flagsOf(state)[cKey] = true
          noteCampEvent(state, {
            kind: 'companion_conflict',
            npcId: a.id,
            npcName: a.name,
            secondaryNpcId: b.id,
            secondaryNpcName: b.name,
            title: `${a.name}與${b.name}的理念摩擦・待你調停`,
            summary: `險戰之後，${a.name}嫌${b.name}太過冒進不顧隊形，${b.name}則反嗆對方太保守差點錯過戰機；兩人在營地爐火邊越說火氣越旺，雙雙轉頭要你這個領隊評理。`,
            expiresDay: day + 3,
          })
        }
      }
    } else if (report.outcome.result === 'defeat') {
      noteCampEvent(state, {
        kind: 'defeat_morale',
        npcId: lead.id,
        npcName: lead.name,
        title: '戰敗撤退後的營地低氣壓',
        summary: `剛經歷了一場慘敗撤退，大夥身心俱疲；${lead.name}在休整時試著和你復盤並穩住隊伍士氣。`,
        expiresDay: day + 2,
      })
    }
  }

  // 2. 實力突破（跨生命層級 Lv 5 / 10 / 15 / 21）
  const pc = pcOf(state)
  for (const tierLv of [5, 10, 15, 21]) {
    if (pc.level >= tierLv && !state.flags?.[`camp:tier:${tierLv}`] && companions.length > 0) {
      flagsOf(state)[`camp:tier:${tierLv}`] = true
      const mate = companions[0]!
      noteCampEvent(state, {
        kind: 'growth_milestone',
        npcId: mate.id,
        npcName: mate.name,
        title: `突破 Lv.${tierLv} 的夜下切磋`,
        summary: `你的實力正式邁入 Lv.${tierLv} 新境界，${mate.name}對你的蛻變刮目相看，夜晚想與你切磋交流心得。`,
        expiresDay: day + 3,
      })
    }
  }

  // 3. 同步所有好感與關係門檻
  syncCampLogMilestones(state)
}

/** 依優先級挑出今晚長休的「主事件 + 可自然串聯的關聯事件」（其餘順延至下次長休） */
export function planCampNight(state: GameState): CampNightPlan {
  syncCampLogMilestones(state)
  const queue = campLogActive(state)
  if (!queue.length) {
    return { primary: null, linked: [], remainingCount: 0 }
  }
  const primary = queue[0]!
  const rest = queue.slice(1)

  // 可跟主戲自然融合的「背景事件」類型（避免把兩個表白／兩個轉正硬塞在同一晚寫糊）
  const linkableKinds = new Set<CampEventKind>(['boss_victory', 'near_death_rescue', 'defeat_morale', 'growth_milestone', 'hometown_visit', 'new_region'])
  const linked: CampNoteEntry[] = []
  for (const item of rest) {
    if (linked.length >= 2) break
    if (!linkableKinds.has(item.kind)) continue
    // 優先串聯同一位 NPC 或剛剛發生的戰鬥／探索背景
    if (item.npcId === primary.npcId || item.kind === 'boss_victory' || item.kind === 'near_death_rescue' || item.day === state.time.day) {
      linked.push(item)
    }
  }

  const remainingCount = Math.max(0, rest.length - linked.length)
  return { primary, linked, remainingCount }
}

/** 將本晚已演出的長休事件標記為已結算 */
export function markCampEventsConsumed(state: GameState, ids: readonly string[]): void {
  const set = new Set(ids)
  for (const e of state.campLog ?? []) {
    if (set.has(e.id)) e.consumed = true
  }
}

// ---- 關係轉折程式碼精確落盤 ----

export interface CampRelationOutcome {
  changed: boolean
  banner: string
  detail: string
  leftParty?: boolean
}

/** 好感 ≥ 40：被雇傭 NPC 主動提出轉為正式夥伴的結果落盤 */
export function promoteHiredToPartner(state: GameState, npcId: string, accept: boolean): CampRelationOutcome {
  const member = state.party.find((m) => m.id === npcId && !m.isPlayer)
  if (!member) return { changed: false, banner: '', detail: '隊伍中已無此角色。' }
  const rel = ensureRelationship(state, { id: member.id, name: member.name })
  const flags = flagsOf(state)

  if (accept) {
    member.bond = 'voluntary'
    rel.toPlayer = rel.romance === 'lover' || rel.romance === 'spouse'
      ? rel.toPlayer
      : '從雇傭關係一步步並肩走來的正式冒險夥伴，早已把後背託付給彼此。'
    setAffinity(state, member.id, (rel.affinity ?? member.affinity ?? 40) + 5)
    flags[`camp:partner:${member.id}`] = true
    delete flags[`camp:partner_declined:${member.id}`]
    addMemory(state, {
      time: { ...state.time },
      location: state.location,
      participants: ['pc', member.id],
      summary: `${member.name}與${pcOf(state).name}在營火夜色下敞開心扉，不再計較雇傭酬金，正式成為託付後背的並肩夥伴。`,
      importance: 3,
      bondTag: 'combat',
      indelible: true,
    })
    return {
      changed: true,
      banner: `✦ ${member.name} 已正式成為你的冒險夥伴！`,
      detail: `${member.name}不再以雇傭關係計費，身分轉為「正式夥伴」（親密度 +5）。`,
    }
  }

  flags[`camp:partner_declined:${member.id}`] = true
  return {
    changed: false,
    banner: `${member.name} 暫時維持雇傭關係`,
    detail: `你婉拒了轉正提議，${member.name}點了點頭，決定照原本的雇傭約定繼續同行。`,
  }
}

/** 好感 ≥ 80：長休主動表白或白天玩家主動告白的結果落盤 */
export function resolveConfession(
  state: GameState,
  npcId: string,
  accept: boolean,
  initiator: 'npc' | 'player' = 'npc',
): CampRelationOutcome {
  const member = state.party.find((m) => m.id === npcId && !m.isPlayer)
  if (!member) return { changed: false, banner: '', detail: '隊伍中已無此角色。' }
  const rel = ensureRelationship(state, { id: member.id, name: member.name })
  const flags = flagsOf(state)

  if (accept) {
    if (member.bond === 'hired') member.bond = 'voluntary'
    rel.toPlayer = '彼此心意相通的戀人與最親密的冒險伴侶，願與你共赴未來的每一段旅程。'
    setAffinity(state, member.id, Math.min(100, (rel.affinity ?? member.affinity ?? 80) + 6))
    flags[`camp:partner:${member.id}`] = true
    delete flags[`camp:confess_declined:${member.id}`]
    // 同步標記待演的表白事件已結算（避免白天剛告白完、晚上又重複演一次）
    for (const e of state.campLog ?? []) {
      if (!e.consumed && e.npcId === member.id && (e.kind === 'confession' || e.kind === 'hired_to_partner')) {
        e.consumed = true
      }
    }
    // 先保留既有催化記憶並寫入定情記憶，再由 confirmRomanceBond 統一定格關係與穩固度，避免二次暴漲與清空催化清單
    const mem = addMemory(
      state,
      {
        time: { ...state.time },
        location: state.location,
        participants: ['pc', member.id],
        summary: initiator === 'player'
          ? `${pcOf(state).name}向${member.name}真誠傾訴心意，兩人互許深情、正式確立戀人關係。`
          : `${member.name}在營火夜色下鼓起勇氣向${pcOf(state).name}表明心意，兩人互許深情、正式確立戀人關係。`,
        importance: 3,
        bondTag: 'romance',
        indelible: true,
      },
      { allowBetrayal: false, targetNpcIds: [member.id] },
    )
    confirmRomanceBond(state, member.id, false, mem.id)
    return {
      changed: true,
      banner: `♥ 你與 ${member.name} 正式成為情侶！`,
      detail: initiator === 'player'
        ? `你向 ${member.name} 傾訴心意，她欣然答應，關係已更新為「戀人」（親密度 +6）。`
        : `${member.name}的表白得到了你的回應，關係已正式更新為「戀人」（親密度 +6）。`,
    }
  }

  rel.romance = 'declined'
  flags[`camp:confess_declined:${member.id}`] = true
  if (rel.bond?.transition?.to === 'lover') {
    cancelBondTransition(state, member.id)
  }
  return {
    changed: false,
    banner: `你與 ${member.name} 維持摯友夥伴關係`,
    detail: `你溫和地表達了目前的想法，${member.name}收起心意，依然願以並肩夥伴的身分留在你身邊。`,
  }
}

/** 信任危機結算：嚴格遵守「僅雇傭關係（hired）會散夥，成為正式夥伴（voluntary）或戀人後永不散夥」 */
export function resolveTrustCrisis(
  state: GameState,
  npcId: string,
  outcome: 'reconcile' | 'split',
): CampRelationOutcome {
  const member = state.party.find((m) => m.id === npcId && !m.isPlayer)
  if (!member) return { changed: false, banner: '', detail: '隊伍中已無此角色。' }
  const rel = ensureRelationship(state, { id: member.id, name: member.name })
  flagsOf(state)[`camp:crisis_d${state.time.day}:${member.id}`] = true

  const canLeave = member.bond === 'hired' && !isLover(state, member.id)
  if (outcome === 'split' && canLeave) {
    leaveParty(state, member.id, undefined, '長休攤牌談崩，解除雇傭散夥')
    return {
      changed: true,
      leftParty: true,
      banner: `${member.name} 解除了雇傭並離開隊伍`,
      detail: `由於雙方未能達成共識，處於雇傭關係的 ${member.name} 收拾行囊結束了這份契約。`,
    }
  }

  if (outcome === 'reconcile') {
    setAffinity(state, member.id, (rel.affinity ?? member.affinity ?? -10) + 12)
    return {
      changed: true,
      banner: `與 ${member.name} 冰釋前嫌`,
      detail: `坦誠的夜談化解了隔閡，${member.name}的心結鬆開了不少（親密度 +12）。`,
    }
  }

  // 正式夥伴即使吵架也不散夥！
  setAffinity(state, member.id, (rel.affinity ?? member.affinity ?? -10) + 3)
  return {
    changed: false,
    banner: `${member.name} 雖仍有微詞，但依然選擇留下並肩同行`,
    detail: `成為正式夥伴之後的羈絆不會輕易斬斷，${member.name}決定給你時間用行動證明。`,
  }
}

/** 隊友間矛盾調停結算（兩位隊友互嗆，由主角自由打字調停：端水和解 / 偏袒 A / 偏袒 B / 各打五十大板） */
export function resolveCompanionConflict(
  state: GameState,
  npcAId: string,
  npcBId: string | undefined,
  verdict: 'mediate' | 'side_a' | 'side_b' | 'scold',
): CampRelationOutcome {
  const a = state.party.find((m) => m.id === npcAId && !m.isPlayer)
  const b = npcBId ? state.party.find((m) => m.id === npcBId && !m.isPlayer) : state.party.find((m) => !m.isPlayer && m.id !== npcAId)
  if (!a) return { changed: false, banner: '', detail: '涉事隊友已不在隊伍中。' }
  const relA = ensureRelationship(state, { id: a.id, name: a.name })
  const relB = b ? ensureRelationship(state, { id: b.id, name: b.name }) : null
  const affA = relA.affinity ?? a.affinity ?? 0
  const affB = b ? (relB?.affinity ?? b.affinity ?? 0) : 0

  if (verdict === 'mediate') {
    setAffinity(state, a.id, affA + 5)
    if (b) setAffinity(state, b.id, affB + 5)
    return {
      changed: true,
      banner: b ? `🤝 ${a.name} 與 ${b.name} 在你的調停下握手言和` : `🤝 ${a.name} 的心結已被化解`,
      detail: b
        ? `你穩住了兩邊的情緒並給足台階，${a.name}與${b.name}碰杯一笑泯恩仇（兩人親密度各 +5）。`
        : `你的話說進了心坎裡，${a.name}露出了釋然的笑容（親密度 +5）。`,
    }
  }
  if (verdict === 'side_a') {
    setAffinity(state, a.id, affA + 5)
    if (b) setAffinity(state, b.id, affB - 3)
    return {
      changed: true,
      banner: `⚖️ 你站隊力挺了 ${a.name}`,
      detail: b
        ? `${a.name}因你的支持眉開眼笑（+5），${b.name}雖有些不服氣（-3），但看在領隊面子上還是先壓下了火氣。`
        : `${a.name}感受到你的力挺，語氣明顯柔和下來（親密度 +5）。`,
    }
  }
  if (verdict === 'side_b' && b) {
    setAffinity(state, a.id, affA - 3)
    setAffinity(state, b.id, affB + 5)
    return {
      changed: true,
      banner: `⚖️ 你站隊力挺了 ${b.name}`,
      detail: `${b.name}得了你的支持暗自得意（+5），${a.name}撇了撇嘴雖有些鬱悶（-3），但仍願顧全大局。`,
    }
  }
  setAffinity(state, a.id, affA + 1)
  if (b) setAffinity(state, b.id, affB + 1)
  return {
    changed: true,
    banner: b ? `⚡ 你嚴詞喝止了 ${a.name} 與 ${b.name} 的爭執` : `⚡ 你果斷穩住了營地紀律`,
    detail: b
      ? `兩人被你的領隊氣勢鎮住，各自反思後乖乖收聲（兩人親密度各 +1）。`
      : `${a.name}收起火氣，默默點頭認可你的原則（親密度 +1）。`,
  }
}

/** 戰鬥誤傷／配合失誤復盤結算（溫柔安撫擔責 vs 嚴厲苛責） */
export function resolveFriendlyFire(
  state: GameState,
  npcId: string,
  verdict: 'reconcile' | 'blame',
): CampRelationOutcome {
  const m = state.party.find((c) => c.id === npcId && !c.isPlayer)
  if (!m) return { changed: false, banner: '', detail: '隊伍中已無此角色。' }
  const rel = ensureRelationship(state, { id: m.id, name: m.name })
  const aff = rel.affinity ?? m.affinity ?? 0
  if (verdict === 'reconcile') {
    setAffinity(state, m.id, aff + 6)
    return {
      changed: true,
      banner: `🩹 與 ${m.name} 化解誤傷心結，默契更上一層`,
      detail: `你的坦誠安撫與擔當讓 ${m.name} 徹底放下後怕，兩人重新約好了戰場暗號（親密度 +6）。`,
    }
  }
  setAffinity(state, m.id, aff - 4)
  return {
    changed: true,
    banner: `💢 你嚴厲批評了白天的失誤`,
    detail: `${m.name}紅著眼眶咬牙記下了這份教訓（親密度 -4），發誓下次絕不再犯同樣的錯。`,
  }
}

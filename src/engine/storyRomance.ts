// 特殊角色「劇情自帶表白」清單、旗標同步與統一戀人關係升級引擎：
// 1. 凡在 data/rules/stories.json 個人劇情中自帶表白／定情結局的特殊角色（如琥珀 npc_amber、莉莉安 npc_lilian 等），
//    不允許透過「長休 80 好感通用表白」寫入長休記事本，其表白統一保留在專屬劇情或事件中發生。
// 2. 其他未自帶劇情表白的正式夥伴，依舊透過長休高好感（≥ 80）觸發營地表白。
// 3. 角色透過專屬劇情或事件正文表白成功成為戀人時，統一經由 promoteNpcToLover 更新個人關係（romance='lover'、toPlayer、camp:lover 旗標並清理多餘長休待辦）。

import { npcs as namedNpcs } from './data'
import { npcRecord } from './npcs'
import { confirmRomanceBond } from './bondWeb'
import { ensureRelationship } from './social'
import type { GameState, Report } from './types'

/**
 * 全大陸所有「個人劇情自帶表白／定情結局」的劇情旗標 → 主角戀人 NPC ID 對照表。
 * 嚴格排除旁觀加好感的無關角色（如塔洛、希爾薇、零號線裡的伊格妮絲等），只收錄真正與主角確立戀人關係的角色。
 */
export const STORY_ROMANCE_FLAGS: Readonly<Record<string, readonly string[]>> = {
  // 西大陸／晨曦／萊茵／血羽／阿爾貝納／河谷鎮／沿海／熔爐／影谷／森語／銀月／靜墓／赤鬃等
  amb_lover: ['npc_amber'],
  ame_lover: ['npc_amelia'],
  ana_lover: ['npc_anastasia'],
  aya_lover: ['npc_aya'],
  belv_lover: ['npc_belvia'],
  brun_lover: ['npc_brunhild'],
  cas_lover: ['npc_cassandra'],
  clara_lover: ['npc_clara'],
  eil_lover: ['npc_eileen'],
  eil_married: ['npc_eileen'],
  ele_lover: ['npc_eleanora_rhine'],
  eve_lover: ['npc_eve'],
  ila_lover: ['npc_ilania'],
  isa_eloped: ['npc_isadora'],
  isa_engaged: ['npc_isadora'],
  isab_lover: ['npc_isabella_rowan'],
  ith_lover: ['npc_ithrandil'],
  kar_lover: ['npc_karen'],
  kara_lover: ['npc_kara_redmane'],
  lena_lover: ['npc_lena'],
  liese_lover: ['npc_lieselotte'],
  lil_graduated: ['npc_lilian'],
  lisr_lover: ['npc_lisar'],
  luc_lover: ['npc_lucia'],
  marg_lover: ['npc_margarete'],
  mat_lover: ['npc_matilda_rosen'],
  mimi_lover: ['npc_mimi'],
  mor_lover: ['npc_morphe'],
  noel_lover: ['npc_noel'],
  noir_lover: ['npc_noir'],
  oboro_lover: ['npc_oboro'],
  pil_lovers: ['npc_aurelia', 'npc_gwendolyn'],
  pom_lover: ['npc_pom'],
  pru_lover: ['npc_pururu'],
  pru_married: ['npc_pururu'],
  ren_lover: ['npc_ren'],
  sak_lover: ['npc_sakurashio'],
  ser_lover: ['npc_serena'],
  stella_lover: ['npc_stella'],
  twin_lovers: ['npc_rona', 'npc_lana'],
  val_lover: ['npc_valerie'],
  wl_lovers: ['npc_camilla', 'npc_elena'],
  zero_lover: ['npc_zero'],

  // 媞丹草原（金帳／鷹河）
  tdcc_lover: ['npc_td_chalan'],
  tdch_lover: ['npc_td_hailan'],
  tdcq_lover: ['npc_td_qiqige'],
  tdct_lover: ['npc_td_toya'],
  tdcu_lover: ['npc_td_ulantuya'],
  tdsr_lover: ['npc_td_sarilang'],
  tdur_lover: ['npc_td_urina'],
  tdwn_lover: ['npc_td_wanning'],

  // 炎華（龍安／萍江／泉州／青丘）
  yach_lover: ['npc_yh_chihuan'],
  yaql_lover: ['npc_yh_qingluo'],
  yasn_lover: ['npc_yh_hu_sanniang'],
  yasz_lover: ['npc_yh_su_wanzhen'],
  yawr_lover: ['npc_yh_wen_ruyu'],
  yawy_lover: ['npc_yh_wen_yi'],
  yaxf_lover: ['npc_yh_xiao_fengyi'],
  yaxs_lover: ['npc_yh_xuanshuang'],
  yayx_lover: ['npc_yh_hu_yuxiao'],
  ycap_lover: ['npc_yh_apao'],
  ycbx_lover: ['npc_yh_bai_xiaoqiao'],
  ychj_lover: ['npc_yh_hu_jiuniang'],
  ychn_lover: ['npc_yh_huiyin'],
  ychw_lover: ['npc_yh_haiyao'],
  ycjy_lover: ['npc_yh_jin_yutang'],
  yclq_lover: ['npc_yh_lu_qinghe'],
  ycsh_lover: ['npc_yh_su_huaijin'],
  ycsz_lover: ['npc_yh_shen_zhilan'],
  ycxq_lover: ['npc_yh_xie_qingwu'],
  ycyt_lover: ['npc_yh_yaoting'],
  yczh_lover: ['npc_yh_zhaohua'],
}

/** 所有「在專屬故事劇情中自帶表白／定情」的特殊角色 ID 集合（共 72 位） */
export const STORY_CONFESSION_NPC_IDS: ReadonlySet<string> = new Set(
  Object.values(STORY_ROMANCE_FLAGS).flat(),
)

/** 判斷該 NPC 是否在專屬故事中自帶表白（true = 不應由長休 80 好感通用記事本觸發表白） */
export function hasStoryConfession(npcId: string): boolean {
  return STORY_CONFESSION_NPC_IDS.has(npcId)
}

function npcDisplayName(state: GameState, npcId: string): string {
  const member = state.party.find((m) => m.id === npcId)
  if (member?.name) return member.name
  const rel = state.relationships?.[npcId]
  if (rel?.name) return rel.name
  const rec = npcRecord(state, npcId)
  if (rec?.name) return rec.name
  return namedNpcs.find((n) => n.id === npcId)?.name ?? npcId
}

function alreadyLoverOrSpouse(state: GameState, npcId: string): boolean {
  const r = state.relationships?.[npcId]?.romance
  return r === 'lover' || r === 'spouse' || !!state.flags?.[`camp:lover:${npcId}`] || !!state.flags?.[`camp:spouse:${npcId}`]
}

const LOVER_TEXT_RE = /戀人|恋人|情侶|情侣|伴侶|伴侣|配偶|愛人|爱人|妻子|丈夫|未婚妻|未婚夫/

export interface LoverPromotionResult {
  changed: boolean
  npcId: string
  npcName: string
  banner?: string
}

/**
 * 統一將某位 NPC 的個人關係正式升級為「戀人」（無論對方是否在隊內皆可生效）：
 * - 寫入 rel.romance = 'lover'（已是 spouse 時不降級）
 * - 寫入 camp:lover:<id> 旗標，若在隊且為雇傭則同步轉為正式夥伴
 * - 更新 rel.toPlayer，確保關係文字明確呈現戀人身分
 * - 清理長休記事本中該角色未結算的 confession / hired_to_partner 條目
 */
export function promoteNpcToLover(
  state: GameState,
  npcId: string,
  opts: { reason?: string; toPlayer?: string; source?: 'story' | 'ai' | 'camp' } = {},
): LoverPromotionResult {
  const name = npcDisplayName(state, npcId)
  if (!npcId || npcId === 'pc') return { changed: false, npcId, npcName: name }
  const wasLover = alreadyLoverOrSpouse(state, npcId)

  const rel = ensureRelationship(state, { id: npcId, name })
  const flags = (state.flags ??= {})
  const member = state.party.find((m) => m.id === npcId && !m.isPlayer)

  if (member && member.bond === 'hired') {
    member.bond = 'voluntary'
    flags[`camp:partner:${npcId}`] = true
  }

  if (rel.romance !== 'spouse') {
    rel.romance = 'lover'
  }
  flags[`camp:lover:${npcId}`] = true
  delete flags[`camp:confess_declined:${npcId}`]

  const customText = opts.toPlayer?.trim()
  if (customText && LOVER_TEXT_RE.test(customText)) {
    rel.toPlayer = customText
  } else if (!rel.toPlayer || !LOVER_TEXT_RE.test(rel.toPlayer)) {
    const suffix = opts.reason?.trim() ? `（${opts.reason.trim()}）` : ''
    rel.toPlayer = member
      ? `彼此心意相通的戀人與最親密的冒險伴侶${suffix}，願與你共赴未來的每一段旅程。`
      : `彼此心意相通的戀人${suffix}，已向你敞開心扉並許下相伴的心意。`
  }

  // 清理該角色待演的長休表白／轉正條目，避免重複觸發
  if (state.campLog?.length) {
    for (const e of state.campLog) {
      if (!e.consumed && e.npcId === npcId && (e.kind === 'confession' || e.kind === 'hired_to_partner')) {
        e.consumed = true
      }
    }
  }

  // 同步確立羈絆星圖的戀人／配偶狀態（避免劇情表白後星圖脫節）
  confirmRomanceBond(state, npcId, rel.romance === 'spouse')

  if (wasLover) return { changed: false, npcId, npcName: name }
  return {
    changed: true,
    npcId,
    npcName: name,
    banner: `♥ 你與 ${name} 正式成為戀人！`,
  }
}

/**
 * 依據已完成的故事表白旗標同步升級戀人關係：
 * - 傳入 onlyFlags 時只掃描本次剛設定的旗標（供 story.ts 即時結算）；
 * - 省略時掃描整個 state.flags（供讀檔／長休前自動補齊老存檔）。
 */
export function syncStoryLoversFromFlags(
  state: GameState,
  onlyFlags?: readonly string[],
): { id: string; name: string; banner: string }[] {
  const flags = state.flags ?? {}
  const keys = onlyFlags ? onlyFlags.filter((f) => !!STORY_ROMANCE_FLAGS[f]) : Object.keys(STORY_ROMANCE_FLAGS).filter((f) => !!flags[f])
  const promoted: { id: string; name: string; banner: string }[] = []
  for (const flag of keys) {
    const npcIds = STORY_ROMANCE_FLAGS[flag]
    if (!npcIds) continue
    for (const npcId of npcIds) {
      const res = promoteNpcToLover(state, npcId, { source: 'story' })
      if (res.changed && res.banner) {
        promoted.push({ id: npcId, name: res.npcName, banner: res.banner })
      }
    }
  }
  return promoted
}

/**
 * 清理長休記事本中「劇情自帶表白角色」被舊版誤記的高好感表白待辦條目。
 * 回傳清理掉的條目數。
 */
export function pruneStoryConfessionCampLogs(state: GameState): number {
  if (!state.campLog?.length) return 0
  const before = state.campLog.length
  state.campLog = state.campLog.filter(
    (e) => !(e.kind === 'confession' && !e.consumed && e.npcId && hasStoryConfession(e.npcId)),
  )
  return before - state.campLog.length
}

const STORY_ROMANCE_SIGNAL_RE = /表白|告白|戀人|恋人|情侶|情侣|伴侶|伴侣|在一起|喜歡你|喜欢你|愛你|爱你|心意|定情|求婚|嫁給|嫁给|娶你|娶我|親吻|亲吻|吻了|相擁|相拥|陪你一輩子|陪你一辈子|一起過日子|一起过日子|私奔|屬於你|属于你|留在我身邊|留在我身边/
const GENERAL_ROMANCE_SIGNAL_RE = /表白|告白|成為戀人|成为恋人|做你的戀人|當你的戀人|当你的恋人|我的戀人|我的恋人|我們在一起|我们在一起|在一起吧|在一起了|成為情侶|成为情侣|定情|求婚|嫁給你|嫁给你|娶你|答應了.*心意|答应了.*心意|我也喜歡你|我也喜欢你|我愛你|我爱你|正式成為.*戀人|正式成为.*恋人|互訴衷腸|互诉衷肠|許下終身|许下终身/

/**
 * 判斷這則日誌寫完正文後，是否需要請 AI 檢查「是否有人剛剛表白成為戀人」，
 * 並回傳在場／相關且尚未成為戀人的候選 NPC ID 清單（空陣列表示無須呼叫 AI）。
 */
export function romanceCheckCandidates(state: GameState, report: Report, narrativeText: string): string[] {
  const combined = `${report.outcome.summary ?? ''}\n${narrativeText ?? ''}`.trim()
  if (!combined) return []

  const triggered = report.story
    ? STORY_ROMANCE_SIGNAL_RE.test(combined)
    : GENERAL_ROMANCE_SIGNAL_RE.test(combined)
  if (!triggered) return []

  const ids = new Set<string>()
  for (const o of report.others ?? []) {
    if (o.id && o.id !== 'pc' && !o.monster) ids.add(o.id)
  }
  for (const a of report.changes.affinity ?? []) {
    if (a.npc && a.npc !== 'pc') ids.add(a.npc)
  }
  // 若正文中直接點到隊友或已知關係角色的名字，也納入候選
  for (const m of state.party) {
    if (!m.isPlayer && m.name && combined.includes(m.name)) ids.add(m.id)
  }
  for (const [id, rel] of Object.entries(state.relationships ?? {})) {
    if (id !== 'pc' && rel.name && rel.name.length >= 2 && combined.includes(rel.name)) ids.add(id)
  }

  return [...ids].filter((id) => {
    if (alreadyLoverOrSpouse(state, id)) return false
    const rec = npcRecord(state, id)
    if (rec?.dead) return false
    const member = state.party.find((m) => m.id === id)
    if (member && (member.bond === 'slave' || member.bond === 'captive')) return false
    return !!(member || rec || state.relationships?.[id])
  })
}

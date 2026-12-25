// 羈絆關係網 AI 心靈側寫協議（含 100% 離線規則兜底）：
// - 根據主角與 NPC 的真實未淡忘記憶、當前羈絆類型、堅硬程度、過往淵源與轉變進度，
//   提煉出最具人情味的連線成因短簽（causeTag）、對方此刻的真實心理獨白（innerView）與後續關係提示（nextHint）。
// - 鐵律：隱性好感度僅供 AI 內心參考語氣溫度，輸出文案中嚴禁出現任何好感度／親密度數字與數值字樣。

import {
  BOND_MEMORY_TAG_META,
  BOND_TYPE_META,
  ensureBondState,
  listNpcBondMemories,
  solidityTier,
  type BondMemoryTag,
  type BondType,
  type RelationshipBondState,
} from '@/engine/bondWeb'
import { findLocation, genderName, npcs as namedNpcs } from '@/engine/data'
import { npcIdentity, npcRecord } from '@/engine/npcs'
import type { Memory } from '@/engine/social'
import type { GameState } from '@/engine/types'
import type { Prompt } from './prompt'

export interface BondAiInsight {
  causeTag: string
  innerView: string
  nextHint: string
  source: 'ai' | 'rules'
}

type BondMemoryEntry = {
  memory: Memory
  tag: BondMemoryTag
  role: 'core' | 'catalyst' | 'indelible' | 'faded' | 'normal'
}

const MEMORY_ROLE_PRIORITY: Record<BondMemoryEntry['role'], number> = {
  catalyst: 4,
  indelible: 3,
  core: 2,
  normal: 1,
  faded: 0,
}

const MEMORY_ROLE_LABEL: Record<BondMemoryEntry['role'], string> = {
  catalyst: '轉變催化',
  indelible: '不可磨滅',
  core: '核心印記',
  normal: '一般經歷',
  faded: '已淡忘',
}

const TAG_ACTION_HINT: Record<BondMemoryTag, string> = {
  meet: '多加照面往來',
  trade: '往來商貿並恪守信用',
  combat: '並肩征戰共赴險境',
  heart_talk: '長休夜話或傾心交談',
  romance: '溫柔陪伴並表達心意',
  noble_favor: '展現功績與得體氣度',
  rescue: '危難之際伸出援手',
  mentorship: '虛心請教或切磋技藝',
  household: '共理家計與日常照應',
  betrayal: '誠心彌補過往裂痕',
  debate: '以理服人深入交鋒',
}

const BOND_NEXT_ACTION_HINT: Record<BondType, string> = {
  acquaintance: '多些並肩、商貿或談心互動，便可結下正式羈絆。',
  business: '持續履約交易可加固商譽，若轉入談心亦能昇華情誼。',
  friend: '常相寒暄陪伴，累積深厚信任後將水到渠成步入摯友。',
  comrade: '共克強敵可淬鍊默契，長休夜話能讓情誼邁向摯友。',
  confidant: '常伴左右並傾訴心聲，情誼醇厚後或將萌生心動情愫。',
  lover: '相伴同行與溫柔夜話能加深愛意，時機成熟可許下婚約。',
  spouse: '白首誓約已成，共度朝暮與風雨便是彼此最深的歸宿。',
  kin: '至親之情歷久彌堅，日常照應與長久守護即是歸宿。',
  patron: '累積名望與實績能贏得更多提攜，亦有機會化為私交。',
  benefactor: '這份過命恩情份量極重，持續同行將開出更深厚的牽絆。',
  mentor: '時常請教與精進技藝，能讓這段薪火相傳的情分更醇厚。',
  household: '善待起居與長久相伴，日常燈火間自會沉澱出深厚歸屬。',
  rival: '心頭芥蒂未散，唯有誠意彌補或危難相助才有望冰釋。',
  enemy: '彼此積怨甚深，尋常言語難解，行旅途中務必多加留意。',
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = raw
    .replace(/<think(?:_[a-z0-9_-]+)?>[\s\S]*?<\/think(?:_[a-z0-9_-]+)?>/gi, '')
    .replace(/<disclaimer>[\s\S]*?<\/disclaimer>/gi, '')
    .trim()
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(cleaned)?.[1] ?? cleaned
  const start = fenced.indexOf('{')
  const end = fenced.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    const parsed = JSON.parse(fenced.slice(start, end + 1))
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/** 過濾任何誤寫的好感度／親密度／堅硬度／進度數字，確保前台完全零數字洩漏 */
function sanitizeNoAffinityNumbers(text: string): string {
  let out = text
    .replace(/[（(][^）)]*(?:好感度?|親密度?|亲密度?|信任度?|堅硬度?|坚硬度?|穩固度?|稳固度?|羈絆值|羁绊值|親密值|亲密值|好感值|進度|进度|affinity|solidity)[^）)]*\d+[^）)]*[）)]/gi, '')
    .replace(/(?:好感度?|親密度?|亲密度?|信任度?|堅硬度?|坚硬度?|穩固度?|稳固度?|羈絆值|羁绊值|親密值|亲密值|好感值|轉變進度|转变进度|進度|进度)\s*(?:已經?|已经?)?(?:達到?|达到?|高達|高达|升至|跌至|降到|降至|為|为|是|約|约|超過|超过|不到|不足|[：:=])?\s*[+-]?\s*\d+(?:\s*\/\s*\d+)?\s*(?:點|点|分|%)?/gi, '')
    .replace(/(?:affinity|solidity)\s*[:=]?\s*[+-]?\s*\d+(?:\s*\/\s*\d+)?%?/gi, '')
    .replace(/[+-]\s*\d+\s*(?:點|点|分)?\s*(?:好感度?|親密度?|亲密度?|信任度?)/gi, '')
    .replace(/\b\d+\s*\/\s*100\b/g, '')
    .replace(/\b\d{1,3}\s*%/g, '')
    .replace(/\s+/g, ' ')
    .replace(/([，、；。！？])\1+/g, '$1')
    .replace(/^[，、；：\s]+/, '')
    .replace(/（\s*）|\(\s*\)/g, '')
    .trim()

  // 移除因截去數值子句造成的尷尬斷句標點
  out = out.replace(/[，、；：]+([。！？」』])/g, '$1').trim()
  return out
}

function cleanShortPlace(locationId?: string, scene?: string): string {
  const raw = scene?.split(/[・·\-—：:（(]/)[0]?.trim() || findLocation(locationId)?.name || ''
  if (!raw) return ''
  return raw.length > 5 ? raw.slice(0, 5) : raw
}

function pickCoreMemories(state: GameState, npcId: string, limit = 6): BondMemoryEntry[] {
  const bond = ensureBondState(state, npcId)
  const bondType: BondType = bond?.type ?? 'acquaintance'
  const isHostile = bondType === 'enemy' || bondType === 'rival'
  const isRomantic = bondType === 'lover' || bondType === 'spouse' || bond?.transition?.to === 'lover'
  const npcName = state.relationships?.[npcId]?.name ?? npcRecord(state, npcId)?.name ?? ''

  const all = listNpcBondMemories(state, npcId).filter((e) => {
    if (e.role === 'faded' || e.memory.faded) return false
    // 正面羈絆過濾掉旁觀第三方的背叛記憶（如隊友旁觀處置俘虜），避免誤導 AI 與規則兜底
    if (!isHostile && e.tag === 'betrayal') return false
    // 非戀愛關係過濾掉旁觀他人婚禮／表白的浪漫記憶（摘要未提本人且多人參與）
    if (!isRomantic && e.tag === 'romance' && e.memory.participants.length > 2 && npcName && !(e.memory.summary ?? '').includes(npcName)) {
      return false
    }
    return true
  })
  if (all.length <= limit) {
    return [...all].sort(
      (a, b) => a.memory.time.day - b.memory.time.day || (a.memory.time.hour ?? 0) - (b.memory.time.hour ?? 0),
    )
  }
  const ranked = [...all].sort((a, b) => {
    const prioDiff = MEMORY_ROLE_PRIORITY[b.role] - MEMORY_ROLE_PRIORITY[a.role]
    if (prioDiff !== 0) return prioDiff
    const impDiff = b.memory.importance - a.memory.importance
    if (impDiff !== 0) return impDiff
    return b.memory.time.day - a.memory.time.day || (b.memory.time.hour ?? 0) - (a.memory.time.hour ?? 0)
  })
  return ranked
    .slice(0, limit)
    .sort((a, b) => a.memory.time.day - b.memory.time.day || (a.memory.time.hour ?? 0) - (b.memory.time.hour ?? 0))
}

function formatTransitionLine(bond: RelationshipBondState | null): string {
  const t = bond?.transition
  if (!t) return '無（關係穩定）'
  const fromLabel = BOND_TYPE_META[t.from].label
  const toLabel = BOND_TYPE_META[t.to].label
  const pct = Math.min(100, Math.round((t.progress / Math.max(1, t.required)) * 100))
  if (t.awaitingCeremony && t.to === 'lover') {
    return `${fromLabel} → ${toLabel}（進度已滿，正等待長休夜話或當面表白定情）`
  }
  return `${fromLabel} → ${toLabel} ${pct}%`
}

function lookupNpcInfo(state: GameState, npcId: string) {
  const rel = state.relationships?.[npcId]
  const rec = npcRecord(state, npcId) ?? namedNpcs.find((n) => n.id === npcId)
  const member = state.party.find((m) => m.id === npcId && !m.isPlayer)
  const name = rel?.name ?? member?.name ?? rec?.name ?? npcId
  const identityParts: string[] = []
  if (member) {
    identityParts.push(member.bond === 'hired' ? '雇傭隨隊同伴' : member.bond === 'slave' ? '契約奴隸' : '隨隊冒險夥伴')
  }
  const baseId = rec ? npcIdentity(rec) : ''
  if (baseId) identityParts.push(baseId)
  else if (rec?.occupation) identityParts.push(rec.occupation)
  const personality = (rel?.personality ?? member?.personality ?? rec?.personality ?? '').trim()
  const rawGender = rec?.gender
  const gender = rawGender ? genderName(rawGender) : ''
  return { rel, rec, member, name, identity: identityParts.join('／') || '埃隆迪亞居民', personality, gender }
}

/** 1) 構造「AI 羈絆深度側寫」精簡提示詞 */
export function buildBondInsightPrompt(state: GameState, npcId: string): Prompt {
  const pc = state.party.find((m) => m.isPlayer)
  const bond = ensureBondState(state, npcId)
  const info = lookupNpcInfo(state, npcId)
  const bondType: BondType = bond?.type ?? 'acquaintance'
  const meta = BOND_TYPE_META[bondType]
  const tier = solidityTier(bond?.solidity ?? 10)
  const pastBonds = (bond?.pastBonds ?? []).map((b) => BOND_TYPE_META[b]?.label ?? b)
  const coreMemories = pickCoreMemories(state, npcId, 6)

  const system = [
    '你是奇幻 RPG《埃隆迪亞大陸》的「人際羈絆心靈側寫師」。請閱讀主角與這位角色之間的關係現況、性格底色與最核心的真實共同記憶，凝練出一段極具人情味與臨場感的羈絆側寫。',
    '【最高鐵律】：',
    '1. 必須只輸出合法純 JSON，不要任何思考標籤、解釋文字或 Markdown 圍欄。',
    '2. 隱性好感度數值僅供你私下拿捏對方語氣的溫度與親疏，**嚴禁**在輸出的任何欄位（causeTag、innerView、nextHint）中出現好感度、親密度、堅硬度、進度百分比或任何數值字樣！',
    '3. 必須嚴格忠於提供的真實記憶，優先提煉真實發生的地點與事件，切忌憑空捏造未發生的劇情。',
    '4. 全部使用自然生動的繁體中文：',
    '   - causeTag：4~10 字極具畫面感與人情味的具體連線成因短簽（例如：蛇溪洞窟背靠背脫險、晨光酒館爐火交心）。',
    '   - innerView：35~80 字對方此刻對主角最真實的心理獨白或內心看法（須貼合其性格、當前關係與轉變中的微妙心境，絕不提好感數字）。',
    '   - nextHint：≤32 字自然貼心的後續關係走向提示（不帶系統口吻，不寫數值）。',
    '輸出格式：{"causeTag":"4~10字具體連線成因短簽","innerView":"35~80字對方此刻最真實的心理獨白或看法","nextHint":"≤32字自然貼心的後續關係走向提示"}',
  ].join('\n')

  const user = JSON.stringify({
    主角: {
      姓名: pc?.name ?? '主角',
      性別: pc?.gender || '未特別標註',
    },
    對象: {
      姓名: info.name,
      性別: info.gender || undefined,
      身分: info.identity,
      性格: info.personality ? info.personality.slice(0, 90) : '未詳述，請依身分與記憶自然呈現',
    },
    羈絆現況: {
      當前關係: meta.label,
      堅硬程度檔位: `${tier.label}（${tier.desc.slice(0, 28)}）`,
      過往淵源: pastBonds.length ? pastBonds.join(' → ') : '無',
      轉變狀態: formatTransitionLine(bond),
      隱性好感度參考_嚴禁寫進輸出: info.rel?.affinity ?? info.member?.affinity ?? 0,
    },
    核心共同記憶: coreMemories.length
      ? coreMemories.map((e) => ({
          日期: `第 ${e.memory.time.day} 天`,
          地點: e.memory.scene || findLocation(e.memory.location)?.name || e.memory.location,
          性質: BOND_MEMORY_TAG_META[e.tag].label,
          份量: MEMORY_ROLE_LABEL[e.role],
          經過: e.memory.summary.slice(0, 90),
        }))
      : ['尚未留下明確的共同大事，僅有初識印象'],
  })

  return { system, user }
}

function buildRuleCauseTag(
  state: GameState,
  bond: RelationshipBondState | null,
  coreMemories: readonly BondMemoryEntry[],
): string {
  const existing = bond?.causeTag ? sanitizeNoAffinityNumbers(bond.causeTag) : ''
  const bondType: BondType = bond?.type ?? 'acquaintance'
  const rev = [...coreMemories].reverse()
  const topMem =
    bondType === 'enemy' || bondType === 'rival'
      ? rev.find((e) => e.tag === 'betrayal')
      : bondType === 'spouse' || bondType === 'lover'
        ? rev.find((e) => e.tag === 'romance')
        : (rev.find((e) => e.role === 'catalyst' && e.tag !== 'betrayal')
          ?? rev.find((e) => e.tag !== 'betrayal' && (e.role === 'core' || (e.role === 'indelible' && e.tag !== 'romance')))
          ?? rev.find((e) => e.tag !== 'betrayal' && e.tag !== 'romance')
          ?? rev[0])

  if (topMem) {
    const place = cleanShortPlace(topMem.memory.location, topMem.memory.scene)
    const sum = topMem.memory.summary
    if (topMem.tag === 'rescue') {
      return (place ? `${place}危難相救` : '生死關頭伸手相救').slice(0, 10)
    }
    if (topMem.tag === 'romance') {
      if (/婚禮|結婚|配偶/.test(sum)) return (place ? `${place}締結白首約` : '執手立下白首誓約').slice(0, 10)
      return (place ? `${place}夜下互許心意` : '傾心表白互許深情').slice(0, 10)
    }
    if (topMem.tag === 'combat') {
      if (/首領|頭目|層主|魔龍/.test(sum)) return (place ? `${place}合力斬強敵` : '並肩力戰強敵脫險').slice(0, 10)
      return (place ? `${place}背靠背並肩` : '刃鋒之下並肩同行').slice(0, 10)
    }
    if (topMem.tag === 'heart_talk') {
      if (/夜話|營火|長休/.test(sum)) return (place ? `${place}爐火夜話交心` : '營火夜話互吐心聲').slice(0, 10)
      return (place ? `${place}卸防傾心長談` : '卸下心防知心長談').slice(0, 10)
    }
    if (topMem.tag === 'trade') {
      return (place ? `${place}守信成交結緣` : '商場往來互信結緣').slice(0, 10)
    }
    if (topMem.tag === 'noble_favor') {
      return (place ? `${place}席間青眼賞識` : '名流青眼賞識引薦').slice(0, 10)
    }
    if (topMem.tag === 'mentorship') {
      return (place ? `${place}切磋請教傳藝` : '傾囊相授薪火相傳').slice(0, 10)
    }
    if (topMem.tag === 'household') {
      if (/同居|搬進/.test(sum)) return (place ? `${place}同簷共居相伴` : '同簷燈火朝夕相伴').slice(0, 10)
      return (place ? `${place}照料家計起居` : '長伴屋簷照應起居').slice(0, 10)
    }
    if (topMem.tag === 'betrayal') {
      return (place ? `${place}反目結下裂痕` : '舊事背信反目生隙').slice(0, 10)
    }
  }

  if (existing && existing.length >= 4) return existing.slice(0, 10)

  const fallbackMap: Record<BondType, string> = {
    acquaintance: '旅途初逢一面之緣',
    business: '商場守信往來結緣',
    friend: '相識投緣日常好友',
    comrade: '險境並肩託付後背',
    confidant: '燈下長談知心相交',
    lover: '心意相通互許深情',
    spouse: '執手相許白首之約',
    kin: '血脈相依至親家人',
    patron: '青眼垂青賞識提攜',
    benefactor: '危難伸手過命恩情',
    mentor: '授業解惑薪火相傳',
    household: '同簷照應相守起居',
    rival: '昔日齟齬心生芥蒂',
    enemy: '血仇裂痕勢同水火',
  }
  const loc = cleanShortPlace(state.location)
  if (bondType === 'acquaintance' && loc) return `初逢於${loc}`.slice(0, 10)
  return fallbackMap[bondType]
}

function buildRuleNextHint(bond: RelationshipBondState | null): string {
  if (!bond) return BOND_NEXT_ACTION_HINT.acquaintance
  const t = bond.transition
  if (t) {
    if (t.awaitingCeremony && t.to === 'lover') {
      return '心意已然滿溢，今晚長休夜話或當面表白便是定情良機。'
    }
    const toLabel = BOND_TYPE_META[t.to].label
    const targetTag = (Object.entries(BOND_MEMORY_TAG_META).find(([, v]) => v.targetBond === t.to)?.[0] ?? 'heart_talk') as BondMemoryTag
    const action = TAG_ACTION_HINT[targetTag]
    return `正悄然朝「${toLabel}」靠近，${action}便能水到渠成。`.slice(0, 32)
  }
  return BOND_NEXT_ACTION_HINT[bond.type].slice(0, 32)
}

/** 2) 100% 離線規則兜底：依真實記憶與羈絆狀態產出自然繁體中文側寫 */
export function buildRuleBondInsight(state: GameState, npcId: string): BondAiInsight {
  const bond = ensureBondState(state, npcId)
  const info = lookupNpcInfo(state, npcId)
  const coreMemories = pickCoreMemories(state, npcId, 6)
  const causeTag = buildRuleCauseTag(state, bond, coreMemories)
  const nextHint = buildRuleNextHint(bond)

  const bondType: BondType = bond?.type ?? 'acquaintance'
  const meta = BOND_TYPE_META[bondType] ?? BOND_TYPE_META.acquaintance
  const tier = solidityTier(bond?.solidity ?? 10)
  const pastLast = bond?.pastBonds?.length ? BOND_TYPE_META[bond.pastBonds[bond.pastBonds.length - 1]!] : undefined
  const pastText = pastLast ? `從昔日的${pastLast.label}一路走來，` : ''
  const highlight = [...coreMemories].reverse().find((e) => e.role === 'catalyst' || e.role === 'indelible')
    ?? coreMemories[coreMemories.length - 1]
  const place = highlight ? cleanShortPlace(highlight.memory.location, highlight.memory.scene) : ''
  const placePrefix = place ? `想起在${place}的那段經歷，` : ''

  let innerView = ''
  if (bondType === 'enemy') {
    const grudge = place ? `在${place}結下的這筆帳，` : '你我之間的這筆血帳，'
    innerView = `「${pastText}${grudge}此仇不共戴天，再相見絕不會對你留半點情面。」`
  } else if (bondType === 'rival') {
    const rift = place ? `在${place}那回鬧得不愉快之後，` : '那道裂痕已經刻在心頭，'
    innerView = `「${pastText}${rift}我對你始終存著戒心與芥蒂，若無誠意彌補，休想回到從前。」`
  } else if (bondType === 'acquaintance' && !bond?.transition) {
    const meetAt = place ? `在${place}有一面之緣，` : '咱們不過初識數面，'
    innerView = `「${meetAt}目前對你還談不上深交，日後如何還得慢慢看。」`
  } else if (bond?.transition?.awaitingCeremony && bond.transition.to === 'lover') {
    innerView = `「${pastText}${placePrefix}這份藏在心底的情愫早已滿到再也壓不住了，只盼找個安靜的夜晚，親口把心裡的話全告訴你。」`
  } else if (bond?.transition) {
    const toLabel = (BOND_TYPE_META[bond.transition.to] ?? BOND_TYPE_META.acquaintance).label
    const baseLine = bond.innerView ? bond.innerView.replace(/^[「『]+|[」』]+$/g, '') : ''
    if (baseLine.length >= 24 && baseLine.length <= 72) {
      const prefix = placePrefix && !baseLine.includes(place) ? placePrefix : ''
      innerView = `「${prefix}${baseLine}」`
    } else {
      innerView = `「${pastText}${placePrefix}對你的看法正悄悄改變，也許再多幾回相伴，我們之間就不止於${meta.label}，而是真正的${toLabel}了。」`
    }
  } else {
    const baseLine = bond?.innerView ? bond.innerView.replace(/^[「『]+|[」』]+$/g, '') : ''
    if (baseLine && baseLine.length >= 28 && !/\d/.test(baseLine)) {
      const p1 = placePrefix && !baseLine.includes(place) ? placePrefix : ''
      const p2 = pastText && !baseLine.includes(pastText.slice(0, 4)) ? pastText : ''
      const augmented = `${p1}${p2}${baseLine}`
      innerView = `「${augmented.length <= 78 ? augmented : baseLine}」`
    } else {
      const traitHint = info.personality ? `以我這般性子本不輕易交心，但` : ''
      innerView = `「${placePrefix}${pastText}${traitHint}如今你在我心中已是${tier.label}的${meta.label}，這份情分我會一直記在心裡。」`
    }
  }

  innerView = sanitizeNoAffinityNumbers(innerView)
  if (innerView.length > 82) {
    innerView = `${innerView.slice(0, 79).replace(/[，、；：]+$/, '')}……」`
  }

  return {
    causeTag: sanitizeNoAffinityNumbers(causeTag).slice(0, 12) || '旅途初逢之緣',
    innerView,
    nextHint: sanitizeNoAffinityNumbers(nextHint).slice(0, 32),
    source: 'rules',
  }
}

/** 3) 安全解析 AI JSON 回傳，做長度截斷並嚴格清掉任何誤寫的好感度／親密度數字 */
export function parseBondInsightResponse(raw: string, state: GameState, npcId: string): BondAiInsight {
  const fallback = buildRuleBondInsight(state, npcId)
  const obj = extractJsonObject(raw)
  if (!obj) return fallback

  const rawCause = typeof obj.causeTag === 'string' ? obj.causeTag.trim() : ''
  const rawView = typeof obj.innerView === 'string' ? obj.innerView.trim() : ''
  const rawHint = typeof obj.nextHint === 'string' ? obj.nextHint.trim() : ''

  const cleanCause = sanitizeNoAffinityNumbers(rawCause)
    .replace(/^[「『"'【\[《]+|[」』"'】\]》]+$/g, '')
    .replace(/[。！!？?，,、；;]+$/g, '')
    .trim()
  const cleanView = sanitizeNoAffinityNumbers(rawView)
  const cleanHint = sanitizeNoAffinityNumbers(rawHint)

  const hasCause = cleanCause.length >= 3
  const hasView = cleanView.length >= 12
  const hasHint = cleanHint.length >= 4

  // 至少要有 AI 產出的 causeTag 或 innerView 才標記為 'ai'，避免僅靠 nextHint 偽稱 AI 成功
  if (!hasCause && !hasView) return fallback

  const causeTag = hasCause ? cleanCause.slice(0, 12) : fallback.causeTag
  const innerView = hasView
    ? (cleanView.length > 85 ? `${cleanView.slice(0, 82).replace(/[，、；：]+$/, '')}…` : cleanView)
    : fallback.innerView
  const nextHint = hasHint ? cleanHint.slice(0, 32) : fallback.nextHint

  return {
    causeTag,
    innerView,
    nextHint,
    source: 'ai',
  }
}

/** 4) 將側寫結果寫回 rel.bond（並於 rel.toPlayer 仍為預設「初次見面。」時順勢潤色） */
export function applyBondAiInsight(state: GameState, npcId: string, insight: BondAiInsight): void {
  const rel = state.relationships?.[npcId]
  if (!rel) return
  const bond = ensureBondState(state, npcId)
  if (!bond) return

  const safeCause = sanitizeNoAffinityNumbers(insight.causeTag).slice(0, 12)
  const safeView = sanitizeNoAffinityNumbers(insight.innerView).slice(0, 90)
  if (safeCause) bond.causeTag = safeCause
  if (safeView) bond.innerView = safeView
  // 僅真正由 AI 生成的側寫才寫入 aiRefinedDay，離線規則兜底絕不凍結後續規則自動更新
  if (insight.source === 'ai') {
    bond.aiRefinedDay = state.time.day
  }

  const curToPlayer = (rel.toPlayer ?? '').trim()
  if (!curToPlayer || curToPlayer === '初次見面。' || curToPlayer === '初次见面。') {
    const label = (BOND_TYPE_META[bond.type] ?? BOND_TYPE_META.acquaintance).label
    const plainView = safeView.replace(/^[「『]+|[」』]+$/g, '').trim()
    const polished = plainView
      ? `${label}（${bond.causeTag}）——${plainView}`
      : `${label}（${bond.causeTag}）。`
    rel.toPlayer = polished.slice(0, 110)
  }
}

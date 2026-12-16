// 長休雙段 AI 演繹引擎 ＋ 無 AI 純程式碼 100% 獨立運作兜底：
// 1) 階段一（劇本大綱 AI — 走 judge 來源，未設定時回落 narration）：依「三幕式長休營地結構」（歸營吃飯玩樂鋪墊 → 散場安歇／矛盾升溫 → 核心高潮與主角表態）編排完整群像＋雙人劇本。
// 2) 階段二（正文潤飾 AI — 走 narration 來源）：寫出標準 Galgame 交替幀（一幀純旁白、點擊後下一幀純角色對話，輪流推進，不把旁白和台詞擠在同一框）。
// 3) 玩家自由打字回應（無預設選擇題）：覆蓋告白、雇傭轉正、隊友矛盾調停、誤傷復盤安撫、信任危機五類決策；階段一裁判 AI 判定意圖 → 階段二正文 AI 寫出 3～4 幀交替收尾戲。
// 4) 任何一段 AI 未設定 API Key、關閉或連線失敗時，純程式碼立刻接管，依然完整演出 12～16 幀三幕式長休大戲！

import { locationById } from './data'
import { isLover, type CampNightPlan } from './campEvents'
import type { RestPlace } from './rest'
import type { CampNoteEntry, Character, GameState } from './types'
import { compactReasoningConfig, type ProviderConfig, type ProviderId, type TokenUsage } from '@/narrator/providerInfo'
import type { Prompt } from '@/narrator/prompt'
import { extractGalgameReturnMeta, stripThinkingTags, type GalgameContextBundle } from '@/narrator/galgameContext'

export interface CampAiRoute {
  ready: boolean
  provider: ProviderId
  config: ProviderConfig
  onUsage?: (usage: TokenUsage) => void
}

export type CampBeatMood = 'warm' | 'shy' | 'serious' | 'happy' | 'tease' | 'sad'

export interface CampBeat {
  /** 明確標示本幀為純旁白或純角色對話（省略時若兩欄皆有文字，顯示端會自動拆成先旁白、後對話兩幀交替呈現） */
  kind?: 'narration' | 'dialogue'
  /** 旁白文字（環境、動作、神態、心境描寫，絕不混入引號對白） */
  narration: string
  /** 角色對話文字（純對白，絕不混入括號旁白） */
  dialogue?: string
  speakerId?: string
  speakerName?: string
  mood?: CampBeatMood
}

export type CampDecisionKind =
  | 'none'
  | 'hired_to_partner'
  | 'confession'
  | 'trust_crisis'
  | 'companion_conflict'
  | 'friendly_fire'

export type CampReplyIntent =
  | 'accept'
  | 'decline'
  | 'reconcile'
  | 'split'
  | 'mediate'
  | 'side_a'
  | 'side_b'
  | 'scold'
  | 'blame'
  | 'chat'

export interface CampScriptOutline {
  title: string
  sceneMood: string
  linkedBridge: string
  beats: {
    kind?: 'narration' | 'dialogue'
    speakerId?: string
    speakerName?: string
    mood?: CampBeatMood
    narrationOutline: string
    dialogueOutline?: string
  }[]
  decisionKind: CampDecisionKind
  decisionNpcId?: string
  decisionNpcName?: string
  decisionSecondaryNpcId?: string
  decisionSecondaryNpcName?: string
  inputPlaceholder?: string
}

export interface CampNightDrama {
  title: string
  place: RestPlace
  backgroundUrl: string
  beats: CampBeat[]
  decisionKind: CampDecisionKind
  decisionNpcId?: string
  decisionNpcName?: string
  decisionSecondaryNpcId?: string
  decisionSecondaryNpcName?: string
  inputPlaceholder?: string
  source: 'dual_ai' | 'single_ai' | 'rules'
  linkedSummaries: string[]
  /** 若原本設定了 AI 但呼叫或解析失敗而回落，記錄具體原因供提示與診斷 */
  aiErrors?: string[]
  /** AI 回傳的 NPC 關係／記憶更新提議（供寫回遊戲狀態） */
  relationshipUpdates?: { id: string; to_player: string }[]
  /** AI 標記的親密／性行為場景摘要（供觸發性經歷記錄） */
  intimateScene?: string
}

export interface CampReplyEvaluation {
  intent: CampReplyIntent
  /** 收尾第一幀（相容舊呼叫端） */
  replyBeat: CampBeat
  /** 完整收尾交替幀（旁白與對話輪流推進，3～4 幀） */
  replyBeats: CampBeat[]
  source: 'dual_ai' | 'single_ai' | 'rules'
  aiErrors?: string[]
  relationshipUpdates?: { id: string; to_player: string }[]
  intimateScene?: string
}

/** 將可能同時包含 narration 與 dialogue 的節拍展開為嚴格的單框交替幀（先純旁白，點一下換純對話） */
export function normalizeGalgameFrames(beats: readonly CampBeat[]): CampBeat[] {
  const out: CampBeat[] = []
  for (const b of beats) {
    const nar = (b.narration ?? '').trim()
    const dlg = (b.dialogue ?? '').trim()
    if (b.kind === 'narration') {
      if (nar) {
        out.push({
          kind: 'narration',
          narration: nar,
          ...(b.speakerId ? { speakerId: b.speakerId } : {}),
          ...(b.speakerName ? { speakerName: b.speakerName } : {}),
          ...(b.mood ? { mood: b.mood } : {}),
        })
      }
      continue
    }
    if (b.kind === 'dialogue') {
      if (dlg) {
        out.push({
          kind: 'dialogue',
          narration: '',
          dialogue: dlg,
          ...(b.speakerId ? { speakerId: b.speakerId } : {}),
          ...(b.speakerName ? { speakerName: b.speakerName } : {}),
          ...(b.mood ? { mood: b.mood } : {}),
        })
      } else if (nar) {
        out.push({
          kind: 'narration',
          narration: nar,
          ...(b.speakerId ? { speakerId: b.speakerId } : {}),
          ...(b.speakerName ? { speakerName: b.speakerName } : {}),
          ...(b.mood ? { mood: b.mood } : {}),
        })
      }
      continue
    }
    if (nar) {
      out.push({
        kind: 'narration',
        narration: nar,
        ...(b.speakerId ? { speakerId: b.speakerId } : {}),
        ...(b.speakerName ? { speakerName: b.speakerName } : {}),
        ...(b.mood ? { mood: b.mood } : {}),
      })
    }
    if (dlg) {
      out.push({
        kind: 'dialogue',
        narration: '',
        dialogue: dlg,
        ...(b.speakerId ? { speakerId: b.speakerId } : {}),
        ...(b.speakerName ? { speakerName: b.speakerName } : {}),
        ...(b.mood ? { mood: b.mood } : {}),
      })
    }
  }
  return out
}

/** 16 條長休前預備動作文案（供轉圈載入條生動輪播） */
export const CAMP_PREP_LINES: readonly string[] = [
  '正在卸下染塵的戰甲與護腕…',
  '正在換上寬鬆舒適的夜行便服…',
  '正在往火盆與壁爐裡添上一把乾柴…',
  '正在擦拭武器刃口上的缺口與血痕…',
  '正在煮一壺溫熱驅寒的麥芽熱茶…',
  '正在清點今天搜刮來的戰利品與銅幣…',
  '正在把濡濕的旅途披風掛到爐邊烘乾…',
  '正在給疲憊的肩膀敷上清涼草藥膏…',
  '正在核對今日冒險筆記裡的點滴線索…',
  '正在點亮床頭與桌角的黃銅油燈…',
  '正在鋪平軟墊與厚實的羊毛毯…',
  '正在替隊友遞上一碗冒著熱氣的燉湯…',
  '正在整理背包裡叮噹作響的藥水瓶…',
  '正在給長靴刷去泥濘並排好在門邊…',
  '正在鎖好門閂並確認四周平安無事…',
  '正在深吸一口暖融融的夜氣，準備夜談…',
]

export const CAMP_BACKGROUNDS: Record<'inn' | 'camp' | 'safe' | 'home', { url: string; placeName: string; ambient: string; mealText: string }> = {
  inn: {
    url: '/backgrounds/camp/camp_inn.webp',
    placeName: '旅店暖室',
    ambient: '壁爐柴火噼啪作響，暖黃燈火灑在木桌與羊毛毯上，窗外是靜謐的城邦星夜',
    mealText: '店主端上冒著白氣的香料燉牛肉、烤得外脆內軟的麥包與一大壺冰爽麥酒',
  },
  camp: {
    url: '/backgrounds/camp/camp_wild.webp',
    placeName: '野外星夜營地',
    ambient: '林間篝火躍動，火星隨夜風飄向銀河，蟲鳴與樹影圍繞著搭好的帳篷與鋪蓋',
    mealText: '火架上的鐵鍋咕嘟咕嘟燉著肉乾野菇湯，木串上的烤肉滋滋冒油、香氣飄散在林間',
  },
  safe: {
    url: '/backgrounds/camp/camp_safe.webp',
    placeName: '地下城安全房',
    ambient: '厚重石門隔開幽暗深窟，中央火盆燃起暖橘色火焰，照亮石磚與行軍鋪蓋',
    mealText: '眾人圍在火盆邊把乾糧烤得焦香，再分喝著溫熱的草藥茶驅散地底陰冷的潮氣',
  },
  home: {
    url: '/backgrounds/camp/camp_home.webp',
    placeName: '溫馨私宅',
    ambient: '自家起居室點著柔暖燭火，爐火與熱茶香氣瀰漫，木書架與厚地毯透著家的安穩',
    mealText: '餐桌上擺滿剛出爐的熱菜、蜂蜜麵包與果酒，卸下盔甲的眾人總算能徹底放鬆下來',
  },
}

export function campBgFor(place: RestPlace) {
  if (place === 'barracks') return { ...CAMP_BACKGROUNDS.safe, placeName: '灰石堡營房' }
  if (place === 'camp') return CAMP_BACKGROUNDS.camp
  if (place === 'safe') return CAMP_BACKGROUNDS.safe
  if (place === 'home') return CAMP_BACKGROUNDS.home
  return CAMP_BACKGROUNDS.inn
}

function decisionKindFor(primary: CampNoteEntry | null): CampDecisionKind {
  if (!primary) return 'none'
  if (primary.kind === 'confession') return 'confession'
  if (primary.kind === 'hired_to_partner') return 'hired_to_partner'
  if (primary.kind === 'trust_crisis') return 'trust_crisis'
  if (primary.kind === 'companion_conflict') return 'companion_conflict'
  if (primary.kind === 'friendly_fire') return 'friendly_fire'
  return 'none'
}

function pickCompanion(state: GameState, npcId?: string): Character | undefined {
  if (npcId) {
    const hit = state.party.find((m) => m.id === npcId && !m.isPlayer)
    if (hit) return hit
  }
  return state.party.find((m) => !m.isPlayer && m.bond !== 'slave' && m.bond !== 'captive') ?? state.party.find((m) => !m.isPlayer)
}

function narFrame(text: string, speaker?: Character, mood?: CampBeatMood): CampBeat {
  return {
    kind: 'narration',
    narration: text,
    ...(speaker ? { speakerId: speaker.id, speakerName: speaker.name } : {}),
    ...(mood ? { mood } : {}),
  }
}

function dlgFrame(speaker: Character, text: string, mood?: CampBeatMood): CampBeat {
  return {
    kind: 'dialogue',
    narration: '',
    dialogue: text,
    speakerId: speaker.id,
    speakerName: speaker.name,
    ...(mood ? { mood } : {}),
  }
}

/** 第一幕：群像歸營、吃飯玩樂與今日見聞鋪墊（純程式碼兜底用，4～6 幀交替） */
function buildAct1GroupWarmup(
  pcName: string,
  place: RestPlace,
  companions: Character[],
  focus: Character | undefined,
  linked: CampNoteEntry[],
): CampBeat[] {
  const bg = campBgFor(place)
  const frames: CampBeat[] = []
  const others = companions.filter((c) => c.id !== focus?.id)
  const buddy1 = others[0]
  const buddy2 = others[1]

  const linkedTopic = linked[0]
  const bossNote = linked.find((e) => e.kind === 'boss_victory')
  const rescueNote = linked.find((e) => e.kind === 'near_death_rescue')

  frames.push(narFrame(
    `夜色沉落，一行人終於回到${bg.placeName}。${bg.ambient}。卸下沉重行囊與滿身塵土後，${bg.mealText}，緊繃了一整天的神經頓時鬆弛下來。`,
    focus,
    'warm',
  ))

  if (focus && bossNote) {
    frames.push(dlgFrame(
      focus,
      `來，各位——先把酒杯舉起來！今天能把那頭硬骨頭強敵硬生生撂倒，可全靠咱們沒一個掉鏈子的！乾杯！`,
      'happy',
    ))
    frames.push(narFrame(
      `木杯清脆地碰在一起，酒沫濺上桌沿。火光映得每個人臉頰泛起暖意，白天的生死搏殺此刻化作飯桌上一陣爽朗的笑鬧。`,
      buddy1 ?? focus,
      'happy',
    ))
  } else if (focus && rescueNote) {
    frames.push(dlgFrame(
      focus,
      `呼……熱湯一下肚，總算覺得自己還活著了。白天那一瞬間我真以為差點要交代在那兒了，多虧大夥互相拉了一把。`,
      'warm',
    ))
    frames.push(narFrame(
      `眾人先是靜了一拍，隨即相視一笑，順手把最厚實的那塊烤肉和乾淨繃帶往桌上推近了些。`,
      buddy1 ?? focus,
      'warm',
    ))
  } else if (focus) {
    frames.push(dlgFrame(
      focus,
      `總算能坐下來好好吃頓熱飯了！${pcName}，你先別急著清點背包，再磨蹭鍋裡最好吃的那塊肉可要被搶光囉。`,
      'tease',
    ))
    frames.push(narFrame(
      `爐火旁飄起濃郁的食物香氣，餐具碰撞與打趣笑聲填滿了整個空間，連旅途的疲憊都被這股煙火氣融化了大半。`,
      buddy1 ?? focus,
      'warm',
    ))
  }

  if (buddy1) {
    const line = linkedTopic
      ? `說真的，今天那場「${linkedTopic.title}」夠我吹上好幾天了。吃飽喝足後咱們再搓兩把骰子？輸的人明天負責背水壺！`
      : `哈哈，這頓飯比行軍乾糧強太多了！趁火正旺，大夥一邊吃一邊聊聊明天往哪邊走吧，順便玩兩局骰子助興！`
    frames.push(dlgFrame(buddy1, line, 'happy'))
  }

  if (buddy2) {
    frames.push(dlgFrame(
      buddy2,
      `少來，你每次輸了骰子都賴帳。不過今晚確實難得清閒——${pcName}，你也多吃點，今天一路帶隊最辛苦的就是你了。`,
      'warm',
    ))
  }

  return frames
}

/** 100% 純程式碼三幕式長休劇本（歸營群像吃飯玩樂 → 夜深散場／火藥味升溫 → 核心高潮與自由表態） */
export function buildRulesCampOutline(state: GameState, place: RestPlace, plan: CampNightPlan): CampScriptOutline {
  const pc = state.party.find((m) => m.isPlayer)
  const pcName = pc?.name ?? '你'
  const companions = state.party.filter((m) => !m.isPlayer && m.bond !== 'slave' && m.bond !== 'captive')
  const primary = plan.primary
  const bg = campBgFor(place)
  const linkedBridge = plan.linked.map((e) => e.summary).join('；')
  const decisionKind = decisionKindFor(primary)

  const focus = pickCompanion(state, primary?.npcId)
  const second = primary?.secondaryNpcId
    ? pickCompanion(state, primary.secondaryNpcId)
    : companions.find((c) => c.id !== focus?.id)
  const focusName = focus?.name ?? primary?.npcName ?? '隊友'
  const secondName = second?.name ?? primary?.secondaryNpcName ?? '另一位隊友'

  const frames: CampBeat[] = []

  // === 1. 告白（好感 ≥ 80）===
  if (primary?.kind === 'confession' && focus) {
    frames.push(...buildAct1GroupWarmup(pcName, place, companions, focus, plan.linked))
    // 第二幕：散場與獨處鋪墊
    frames.push(narFrame(
      `晚飯與玩笑一直鬧到夜半。碗盤收淨後，其他隊友陸續打著哈欠伸了個懶腰，各自道了晚安回到鋪位歇息，四周漸漸只剩柴火偶爾爆開的輕響。`,
      focus,
      'warm',
    ))
    frames.push(narFrame(
      `只有${focusName}沒有立刻回床。她獨自靠在溫暖的光影裡，指尖無意識摩挲著還帶著餘溫的茶杯，偶爾抬眼瞥向你，又很快移開視線。`,
      focus,
      'warm',
    ))
    frames.push(dlgFrame(
      focus,
      `${pcName}……先別急著去睡。陪我再坐一會兒吧，好嗎？趁大夥都睡沉了，有些話我憋了一路，今晚不想再吞回去了。`,
      'warm',
    ))
    // 第三幕：核心表白高潮
    frames.push(narFrame(
      `${plan.linked.length ? `想到方才飯桌上還笑著談起的種種生死並肩，${focusName}唇邊的笑意慢慢沉澱成無比認真的柔軟。` : `${focusName}輕輕深吸了一口氣，往前挪近了半步。`}昏黃燈火映上她的臉頰，原本總是從容的神色此刻罕見地泛起一抹緋紅，耳尖也悄悄滾燙起來。`,
      focus,
      'shy',
    ))
    frames.push(dlgFrame(
      focus,
      `以前我總覺得，冒險者嘛，能遇到把後背放心交給對方的同伴就已經是天大的運氣了。可不知道從什麼時候開始，每次你衝在最前面，我心裡揪著的早就已經不只是「隊友」的分量。`,
      'shy',
    ))
    frames.push(narFrame(
      `她抬起眼直直望進你的瞳孔裡，心跳聲在安靜的夜裡彷彿清晰可聞，指尖微微收緊又鼓足勇氣朝你伸出了一點。`,
      focus,
      'shy',
    ))
    frames.push(dlgFrame(
      focus,
      `我喜歡你，${pcName}。不是嘴上說著玩的，是想在每一場風暴結束之後，都能正大光明待在你身邊、牽著你手的那種喜歡。……你願意，跟我在一起嗎？`,
      'shy',
    ))

    return {
      title: primary.title,
      sceneMood: '喧鬧漸歇後的深情表白',
      linkedBridge,
      beats: frames.map((f) => ({
        kind: f.kind,
        speakerId: f.speakerId,
        speakerName: f.speakerName,
        mood: f.mood,
        narrationOutline: f.narration,
        dialogueOutline: f.dialogue,
      })),
      decisionKind: 'confession',
      decisionNpcId: focus.id,
      decisionNpcName: focusName,
      inputPlaceholder: `直接打字回應${focusName}的表白（例如答應成為戀人，或溫柔說出你的想法）…`,
    }
  }

  // === 2. 雇傭轉正式夥伴（好感 ≥ 40）===
  if (primary?.kind === 'hired_to_partner' && focus) {
    frames.push(...buildAct1GroupWarmup(pcName, place, companions, focus, plan.linked))
    frames.push(narFrame(
      `酒足飯飽後，隊友們各自整理行囊準備安歇。${focusName}卻留到最後，順手把桌上散落的銅幣與收據理成整齊的一疊，輕輕推回你面前。`,
      focus,
      'serious',
    ))
    frames.push(dlgFrame(
      focus,
      `${pcName}，等一下。這袋算我明天份的雇傭訂金，你收回去吧。`,
      'serious',
    ))
    frames.push(narFrame(
      `火光跳動在她眉眼間，她看著你微怔的神情，忽然噗嗤一笑，整個人的肩頭徹底放鬆下來。`,
      focus,
      'warm',
    ))
    frames.push(dlgFrame(
      focus,
      `別緊張，我可不是要跳槽走人！只是這陣子跟著你一起出生入死、晚上又一起圍著爐火吃肉喝酒……${plan.linked.length ? `尤其是剛才那趟經歷之後，` : ''}我再拿你當雇主收薪水，自己都覺得太見外了。`,
      'happy',
    ))
    frames.push(narFrame(
      `她站起身，把那張皺巴巴的雇傭字據折成兩半，眼神明亮而坦蕩地朝你伸出手。`,
      focus,
      'warm',
    ))
    frames.push(dlgFrame(
      focus,
      `從今往後不要什麼雇傭契約了。讓我以真正「正式夥伴」的身分跟著你走完這片大陸——你肯點頭收下我嗎？`,
      'warm',
    ))

    return {
      title: primary.title,
      sceneMood: '飯後散場的真誠託付',
      linkedBridge,
      beats: frames.map((f) => ({
        kind: f.kind,
        speakerId: f.speakerId,
        speakerName: f.speakerName,
        mood: f.mood,
        narrationOutline: f.narration,
        dialogueOutline: f.dialogue,
      })),
      decisionKind: 'hired_to_partner',
      decisionNpcId: focus.id,
      decisionNpcName: focusName,
      inputPlaceholder: `直接打字回覆${focusName}（答應她成為正式夥伴，或繼續維持雇傭契約）…`,
    }
  }

  // === 3. 隊友間起矛盾・需主角調停 ===
  if (primary?.kind === 'companion_conflict' && focus && second) {
    frames.push(narFrame(
      `回到${bg.placeName}後，大夥本想照常熱鬧吃頓晚飯。${bg.mealText}，可今天餐桌上的氣氛卻不像平時那樣輕鬆。`,
      focus,
      'serious',
    ))
    frames.push(narFrame(
      `飯過半巡，眾人剛開始復盤白天的戰鬥與戰利品分配，${focusName}手裡的木杯「咚」地一聲重重磕在桌面上，眉頭瞬間擰了起來。`,
      focus,
      'serious',
    ))
    frames.push(dlgFrame(
      focus,
      `我忍了一路了，${secondName}——白天你根本沒看隊形就自己往前莽，要不是我硬頂著補位，咱們半支隊伍都要被捲進去！`,
      'serious',
    ))
    frames.push(narFrame(
      `${secondName}本來正低頭擦拭裝備，聞言手一頓，冷哼一聲抬起頭，毫不示弱地反唇相譏。`,
      second,
      'serious',
    ))
    frames.push(dlgFrame(
      second,
      `呵，照你那種縮手縮腳的打法，等擺好陣勢敵人早把咱們包餃子了！我搶到先手明明打開了缺口，你反倒在後頭嫌這嫌那，是覺得這趟功勞全該算你的？`,
      'serious',
    ))
    frames.push(narFrame(
      `兩個人一句頂一句，聲音越拔越高，連火盆裡跳動的火苗都彷彿被這股火藥味驚得晃了晃。一時間誰也不肯先低頭。`,
      focus,
      'serious',
    ))
    frames.push(dlgFrame(
      focus,
      `好啊，咱們別光自己吵——${pcName}是領隊，當時就在正中間看得清清楚楚！${pcName}，你來說句公道話，這事到底該怎麼算？`,
      'serious',
    ))
    frames.push(dlgFrame(
      second,
      `行，${pcName}你來評理。你站在哪邊，還是打算怎麼調停，我都聽著呢。`,
      'serious',
    ))

    return {
      title: primary.title,
      sceneMood: '針鋒相對的營地爭執',
      linkedBridge,
      beats: frames.map((f) => ({
        kind: f.kind,
        speakerId: f.speakerId,
        speakerName: f.speakerName,
        mood: f.mood,
        narrationOutline: f.narration,
        dialogueOutline: f.dialogue,
      })),
      decisionKind: 'companion_conflict',
      decisionNpcId: focus.id,
      decisionNpcName: focusName,
      decisionSecondaryNpcId: second.id,
      decisionSecondaryNpcName: secondName,
      inputPlaceholder: `輪到你調停了！打字勸和雙方、力挺${focusName}或${secondName}，或各打五十大板…`,
    }
  }

  // === 4. 戰鬥誤傷／失誤復盤 ===
  if (primary?.kind === 'friendly_fire' && focus) {
    frames.push(...buildAct1GroupWarmup(pcName, place, companions, focus, plan.linked))
    frames.push(narFrame(
      `飯桌漸漸散去，大夥開始互相檢查裝備與包紮傷口。${focusName}默默坐在火光邊緣，盯著手裡剛纏好的新繃帶，臉上少了平日的笑意。`,
      focus,
      'sad',
    ))
    frames.push(narFrame(
      `聽到你的腳步聲，她肩膀微微一緊，猶豫了幾秒才低聲開了口，語氣裡混著劫後餘生的後怕與幾分自責。`,
      focus,
      'sad',
    ))
    frames.push(dlgFrame(
      focus,
      `${pcName}……白天混戰裡那一下失手誤傷，我一直在回想。當時煙塵亂成一團，差一點就釀成大禍了……要是以後再遇到這種局面，你是不是會覺得我很靠不住？`,
      'sad',
    ))
    frames.push(narFrame(
      `她抬起頭望向你，燈影在她眼底輕輕晃動，顯然十分在意你這個領隊對白天那場意外的態度。`,
      focus,
      'serious',
    ))

    return {
      title: primary.title,
      sceneMood: '換藥包紮時的坦誠復盤',
      linkedBridge,
      beats: frames.map((f) => ({
        kind: f.kind,
        speakerId: f.speakerId,
        speakerName: f.speakerName,
        mood: f.mood,
        narrationOutline: f.narration,
        dialogueOutline: f.dialogue,
      })),
      decisionKind: 'friendly_fire',
      decisionNpcId: focus.id,
      decisionNpcName: focusName,
      ...(second ? { decisionSecondaryNpcId: second.id, decisionSecondaryNpcName: secondName } : {}),
      inputPlaceholder: `直接打字安撫${focusName}、約定戰場暗號，或嚴肅指出失誤…`,
    }
  }

  // === 5. 信任危機（僅雇傭狀態可能散夥）===
  if (primary?.kind === 'trust_crisis' && focus) {
    frames.push(narFrame(
      `夜幕下的${bg.placeName}格外安靜。晚飯草草吃完後，眾人各自沉默地擦拭裝備，沒人開玩笑，連炭火爆響都顯得刺耳。`,
      focus,
      'serious',
    ))
    frames.push(narFrame(
      `${focusName}默默把包袱束緊放到門邊，停在燈影之外看了你許久，終究還是走過來站定在你面前。`,
      focus,
      'serious',
    ))
    frames.push(dlgFrame(
      focus,
      `${pcName}，我們把話攤開說清楚吧。這幾天的行事方式讓我心裡很不踏實——繼續這樣走下去，遲早會把彼此都拖進泥潭裡。`,
      'serious',
    ))
    frames.push(narFrame(
      `她盯著你的眼睛，既沒有立刻轉身推門，也沒有鬆開緊攥著背包帶子的手指，顯然在等你最後的回應。`,
      focus,
      'serious',
    ))
    frames.push(dlgFrame(
      focus,
      `你是打算給我一個說法、大家重新磨合，還是乾脆今晚算清帳目，明早就此分道揚鑣？`,
      'serious',
    ))

    return {
      title: primary.title,
      sceneMood: '緊繃對峙的夜下攤牌',
      linkedBridge,
      beats: frames.map((f) => ({
        kind: f.kind,
        speakerId: f.speakerId,
        speakerName: f.speakerName,
        mood: f.mood,
        narrationOutline: f.narration,
        dialogueOutline: f.dialogue,
      })),
      decisionKind: 'trust_crisis',
      decisionNpcId: focus.id,
      decisionNpcName: focusName,
      inputPlaceholder: `直接打字回應${focusName}（誠懇挽留化解心結，或坦然好聚好散）…`,
    }
  }

  // === 6. 一般主事件（Boss 慶功 / 瀕死獲救 / 隊內暗流 / 故鄉夜話 / 日常溫馨長休）===
  frames.push(...buildAct1GroupWarmup(pcName, place, companions, focus, primary ? [primary, ...plan.linked] : plan.linked))
  if (focus) {
    frames.push(narFrame(
      `鬧騰過一陣後，碗碟收拾妥當，爐火也轉為柔和的暗橘色。大夥有的在擦拭刀刃，有的靠著軟墊打起盹，只有${focusName}還端著熱茶坐在你身旁。`,
      focus,
      'warm',
    ))
    frames.push(dlgFrame(
      focus,
      primary
        ? `${primary.summary}……呼，一想到明天還有新的路要走，能像今晚這樣跟大家圍坐在一起吃頓熱飯，其實就已經很滿足了。`
        : `今天這趟走得可真夠充實的。趁天還沒亮，待會兒咱們在營地裡再隨便聊兩句，然後就早點睡吧，明天還要繼續往前闖呢。`,
      primary?.kind === 'defeat_morale' ? 'sad' : 'warm',
    ))
    frames.push(narFrame(
      `暖融融的夜風拂過窗沿，營地裡彌漫著安穩又踏實的氣息——在真正躺下入眠前，你還可以走近每一位隊友再多聊上幾句。`,
      focus,
      'warm',
    ))
  } else {
    frames.push(narFrame(
      `四下萬籟俱寂，只有火苗靜靜跳動。你仔細檢查了隨身裝備與行囊，準備在暖意中卸下一整天的疲憊。`,
      undefined,
      'warm',
    ))
  }

  return {
    title: primary?.title ?? `${bg.placeName}・長休夜話`,
    sceneMood: '熱鬧用餐後的溫馨夜話',
    linkedBridge,
    beats: frames.map((f) => ({
      kind: f.kind,
      speakerId: f.speakerId,
      speakerName: f.speakerName,
      mood: f.mood,
      narrationOutline: f.narration,
      dialogueOutline: f.dialogue,
    })),
    decisionKind,
    ...(focus ? { decisionNpcId: focus.id, decisionNpcName: focusName } : {}),
    ...(second ? { decisionSecondaryNpcId: second.id, decisionSecondaryNpcName: secondName } : {}),
  }
}

function outlineToRulesDrama(outline: CampScriptOutline, place: RestPlace, plan: CampNightPlan): CampNightDrama {
  const bg = campBgFor(place)
  const rawBeats: CampBeat[] = outline.beats.map((b) => ({
    ...(b.kind ? { kind: b.kind } : {}),
    narration: b.narrationOutline ?? '',
    ...(b.dialogueOutline ? { dialogue: b.dialogueOutline } : {}),
    ...(b.speakerId ? { speakerId: b.speakerId } : {}),
    ...(b.speakerName ? { speakerName: b.speakerName } : {}),
    ...(b.mood ? { mood: b.mood } : {}),
  }))
  return {
    title: outline.title,
    place,
    backgroundUrl: bg.url,
    beats: normalizeGalgameFrames(rawBeats),
    decisionKind: outline.decisionKind,
    ...(outline.decisionNpcId ? { decisionNpcId: outline.decisionNpcId } : {}),
    ...(outline.decisionNpcName ? { decisionNpcName: outline.decisionNpcName } : {}),
    ...(outline.decisionSecondaryNpcId ? { decisionSecondaryNpcId: outline.decisionSecondaryNpcId } : {}),
    ...(outline.decisionSecondaryNpcName ? { decisionSecondaryNpcName: outline.decisionSecondaryNpcName } : {}),
    ...(outline.inputPlaceholder ? { inputPlaceholder: outline.inputPlaceholder } : {}),
    source: 'rules',
    linkedSummaries: plan.linked.map((e) => e.title),
  }
}

function safeParseJson<T>(raw: string): T | null {
  const stripped = stripThinkingTags(raw).trim()
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(stripped)
  const cleaned = (fenced ? fenced[1]! : stripped).trim()
  const first = cleaned.indexOf('{')
  const last = cleaned.lastIndexOf('}')
  if (first < 0 || last <= first) return null
  const slice = cleaned.slice(first, last + 1)
  try {
    return JSON.parse(slice) as T
  } catch {
    try {
      return JSON.parse(slice.replace(/,(\s*[}\]])/g, '$1')) as T
    } catch {
      try {
        // 容錯：修補 JSON 字串內未跳脫的換行
        const escaped = slice.replace(/,(\s*[}\]])/g, '$1').replace(/"([^"\\]*(?:\\.[^"\\]*)*)"/g, (m) => m.replace(/\r?\n/g, '\\n'))
        return JSON.parse(escaped) as T
      } catch {
        return null
      }
    }
  }
}

/** 兜底救場：若正文 AI 沒照 JSON 輸出而是直接寫了一段可讀小說正文，自動按段拆成旁白／對話交替幀，避免整段被丟棄 */
function fallbackSplitProseToBeats(
  rawText: string,
  defaultSpeaker?: { id?: string; name?: string },
): CampBeat[] {
  const cleaned = extractGalgameReturnMeta(rawText).text
    .replace(/```[a-zA-Z]*\n?/g, '')
    .replace(/```/g, '')
    .trim()
  if (cleaned.length < 24 || cleaned.startsWith('{')) return []
  const lines = cleaned.split(/\r?\n+/).map((l) => l.trim()).filter((l) => l.length >= 4)
  if (!lines.length) return []
  const beats: CampBeat[] = []
  for (const line of lines.slice(0, 14)) {
    const dlgMatch = /^([^「『“":：\n]{1,12})[：:]\s*[「『“"](.+)[」』”"]\s*$/.exec(line)
    if (dlgMatch) {
      beats.push({
        kind: 'dialogue',
        narration: '',
        dialogue: dlgMatch[2]!.trim(),
        ...(defaultSpeaker?.id ? { speakerId: defaultSpeaker.id } : {}),
        speakerName: dlgMatch[1]!.trim() || defaultSpeaker?.name || '隊友',
        mood: 'warm',
      })
      continue
    }
    const pureQuote = /^[「『“"](.+)[」』”"]$/.exec(line)
    if (pureQuote) {
      beats.push({
        kind: 'dialogue',
        narration: '',
        dialogue: pureQuote[1]!.trim(),
        ...(defaultSpeaker?.id ? { speakerId: defaultSpeaker.id } : {}),
        ...(defaultSpeaker?.name ? { speakerName: defaultSpeaker.name } : {}),
        mood: 'warm',
      })
      continue
    }
    beats.push({
      kind: 'narration',
      narration: line,
      ...(defaultSpeaker?.id ? { speakerId: defaultSpeaker.id } : {}),
      ...(defaultSpeaker?.name ? { speakerName: defaultSpeaker.name } : {}),
      mood: 'warm',
    })
  }
  return normalizeGalgameFrames(beats)
}

export type CampAiStage = 'script' | 'prose' | 'judge' | 'reply_prose' | 'free_chat'

export interface CampAiProgress {
  stage: CampAiStage
  stageLabel: string
  provider: ProviderId
  model: string
  inputChars: number
  receivedChars: number
  thinkingChars: number
  elapsedMs: number
  firstTokenMs: number | null
}

export interface CampAiMonitor {
  /** 單段 API 呼叫硬超時毫秒數（預設：長休劇本 90s／對話回覆 65s），避免中轉站斷流造成無限死等 */
  stageTimeoutMs?: number
  onProgress?: (progress: CampAiProgress) => void
}

const STAGE_LABEL: Record<CampAiStage, string> = {
  script: '階段 1/2：劇本大綱規劃',
  prose: '階段 2/2：Galgame 正文潤飾',
  judge: '階段 1/2：回覆意圖裁判',
  reply_prose: '階段 2/2：收尾劇情演繹',
  free_chat: '營地自由對話續寫',
}

async function runSingleCompletion(
  route: CampAiRoute,
  prompt: Prompt,
  stage: CampAiStage,
  signal?: AbortSignal,
  monitor?: CampAiMonitor,
  defaultTimeoutMs = 90_000,
): Promise<string> {
  const { streamNarration } = await import('@/narrator/providers')
  const timeoutMs = Math.max(5_000, monitor?.stageTimeoutMs ?? defaultTimeoutMs)
  const inputChars = (prompt.system?.length ?? 0) + (prompt.user?.length ?? 0)
  const startedAt = Date.now()
  let receivedChars = 0
  let thinkingChars = 0
  let firstTokenMs: number | null = null
  let timedOut = false

  const ctrl = new AbortController()
  const onExternalAbort = () => ctrl.abort()
  if (signal) {
    if (signal.aborted) ctrl.abort()
    else signal.addEventListener('abort', onExternalAbort, { once: true })
  }

  const emitProgress = () => {
    monitor?.onProgress?.({
      stage,
      stageLabel: STAGE_LABEL[stage],
      provider: route.provider,
      model: route.config.model || '未指定模型',
      inputChars,
      receivedChars,
      thinkingChars,
      elapsedMs: Date.now() - startedAt,
      firstTokenMs,
    })
  }
  emitProgress()

  const timer = setTimeout(() => {
    timedOut = true
    ctrl.abort()
  }, timeoutMs)

  const reasoningMode: 'judge' | 'outline' | 'prose' | 'short_prose' =
    stage === 'judge'
      ? 'judge'
      : stage === 'script'
        ? 'outline'
        : stage === 'prose'
          ? 'prose'
          : 'short_prose'
  const effectiveConfig = compactReasoningConfig(route.config, reasoningMode)

  let acc = ''
  try {
    for await (const chunk of streamNarration(
      route.provider,
      effectiveConfig,
      prompt,
      ctrl.signal,
      route.onUsage,
      (tChunk) => {
        if (firstTokenMs === null) firstTokenMs = Date.now() - startedAt
        thinkingChars += tChunk.length
        emitProgress()
      },
    )) {
      if (firstTokenMs === null) firstTokenMs = Date.now() - startedAt
      acc += chunk
      receivedChars += chunk.length
      emitProgress()
    }
    return acc.trim()
  } catch (e) {
    if (timedOut) {
      const sec = Math.round(timeoutMs / 1000)
      const hint = firstTokenMs === null
        ? '全程未收到首字，請檢查 API 金鑰、網路／中轉站或是否被限流'
        : thinkingChars > 0 && receivedChars === 0
          ? `模型已思考 ${thinkingChars} 字但尚未開始輸出正文，建議調低思考預算或更換較快模型`
          : `已接收 ${receivedChars} 字但逾時未結束，疑似串流中斷`
      throw new Error(`API 連線逾時（${STAGE_LABEL[stage]} 超過 ${sec} 秒未完成；${hint}）`)
    }
    throw e
  } finally {
    clearTimeout(timer)
    if (signal) signal.removeEventListener('abort', onExternalAbort)
  }
}

/**
 * 雙段 AI 長休劇本生成（先由劇本 AI 規劃三幕式大綱 → 再交由正文 AI 寫成嚴格交替的 Galgame 旁白幀與對話幀）：
 * 若任一段 AI 未設定或超時／報錯，自動無縫回落至飽滿的三幕規則劇本。
 */
export async function generateCampNightDrama(opts: {
  state: GameState
  place: RestPlace
  plan: CampNightPlan
  language: 'zh-Hant' | 'zh-Hans'
  scriptAi: CampAiRoute
  proseAi: CampAiRoute
  contextBundle?: GalgameContextBundle
  signal?: AbortSignal
  monitor?: CampAiMonitor
}): Promise<CampNightDrama> {
  const { state, place, plan, language, scriptAi, proseAi, contextBundle, signal, monitor } = opts
  const fallbackOutline = buildRulesCampOutline(state, place, plan)
  const fallbackDrama = outlineToRulesDrama(fallbackOutline, place, plan)

  if (!scriptAi.ready && !proseAi.ready) {
    return fallbackDrama
  }

  const bg = campBgFor(place)
  const locName = locationById(state.location).name
  const pc = state.party.find((m) => m.isPlayer)
  const pcName = pc?.name ?? '主角'
  const partyDesc = state.party
    .filter((m) => !m.isPlayer)
    .map((m) => {
      const rel = state.relationships?.[m.id]
      const aff = rel?.affinity ?? m.affinity ?? 0
      const role = isLover(state, m.id) ? '戀人' : m.bond === 'hired' ? '雇傭狀態' : '正式夥伴'
      const pers = (rel?.personality || m.personality || '沉穩').slice(0, 24)
      const relNote = (rel?.toPlayer || '同伴').slice(0, 36)
      return `- ${m.name}（id:${m.id}，${role}，好感:${aff}，性格:${pers}，關係:${relNote}）`
    })
    .join('\n')
  const speakerIdMap = state.party
    .filter((m) => !m.isPlayer)
    .map((m) => `${m.name}=${m.id}`)
    .join('、')

  const langRule = language === 'zh-Hans' ? '全程使用简体中文。' : '全程使用繁體中文。'

  // ---- 階段 1：精簡三幕式劇本大綱 AI（只定骨架不寫長文，零冗餘上下文、快速出 JSON） ----
  let workingOutline: CampScriptOutline = fallbackOutline
  let usedScriptAi = false
  const aiErrors: string[] = []
  const effectiveScriptAi = scriptAi.ready ? scriptAi : proseAi
  if (effectiveScriptAi.ready) {
    const scriptPrompt: Prompt = {
      system: [
        '你是奇幻 RPG《埃隆迪亞大陸》的「長休營地劇本大綱規劃 AI」。',
        '請根據今晚主事件與全隊成員，快速編排精煉的「三幕式長休劇本骨架（共 10～12 個交替幀）」，只輸出純 JSON，不要解釋與長文。',
        '編排原則：',
        '1. 【第一幕・歸營群像鋪墊（3～4 幀）】：隊伍結束冒險歸營吃飯閒聊，自然帶入關聯事件，讓在場多名隊友都有戲份。',
        '2. 【第二幕・散場獨處或矛盾升溫（3～4 幀）】：感情線寫其他隊友陸續散場、燈火漸靜只剩兩人獨處；隊友矛盾線寫復盤爭執、互不相讓。',
        '3. 【第三幕・核心高潮（3～4 幀）】：推進至主事件高潮；若 decisionKind 非 none，最後一幀必須停在角色發問或請主角調停的瞬間，絕不替主角作答。',
        '4. 【單框交替・極簡骨架】：每幀設 kind 為 "narration" 或 "dialogue" 交替推進；每幀大綱限 15～35 字要點即可，留給下一階段潤飾。',
        `5. ${langRule}`,
        '輸出 JSON：{"title":"標題","sceneMood":"氛圍","linkedBridge":"串聯說明","beats":[{"kind":"narration|dialogue","speakerId":"npc_xxx","speakerName":"角色名","mood":"warm|shy|serious|happy|tease|sad","narrationOutline":"15-35字旁白要點","dialogueOutline":"15-35字對白要點"}]}',
        ...(contextBundle?.stage1GuardAddendum ? ['', contextBundle.stage1GuardAddendum] : []),
      ].join('\n'),
      user: [
        `長休地點：${locName}・${bg.placeName}（${bg.ambient}；餐點：${bg.mealText}）`,
        `主角：${pcName}`,
        `在場隊友：\n${partyDesc || '無'}`,
        `今晚主事件：${plan.primary ? `[${plan.primary.kind}] ${plan.primary.title} — ${plan.primary.summary}` : '平靜熱鬧的營地夜話'}`,
        plan.linked.length ? `關聯事件（融入第一幕聊天）：${plan.linked.map((e) => `${e.title}（${e.summary.slice(0, 60)}）`).join('；')}` : '',
        `決策類型：${fallbackOutline.decisionKind}`,
        fallbackOutline.decisionNpcName ? `核心角色 A：${fallbackOutline.decisionNpcName}（${fallbackOutline.decisionNpcId}）` : '',
        fallbackOutline.decisionSecondaryNpcName ? `涉事角色 B：${fallbackOutline.decisionSecondaryNpcName}（${fallbackOutline.decisionSecondaryNpcId}）` : '',
        ...(contextBundle?.userEndAddendum ? ['', contextBundle.userEndAddendum] : []),
      ].filter(Boolean).join('\n'),
    }
    try {
      const raw = await runSingleCompletion(effectiveScriptAi, scriptPrompt, 'script', signal, monitor, 75_000)
      const parsed = safeParseJson<Partial<CampScriptOutline>>(raw)
      if (parsed?.beats && parsed.beats.length >= 3) {
        workingOutline = {
          ...fallbackOutline,
          title: parsed.title?.trim() || fallbackOutline.title,
          sceneMood: parsed.sceneMood?.trim() || fallbackOutline.sceneMood,
          linkedBridge: parsed.linkedBridge?.trim() || fallbackOutline.linkedBridge,
          beats: parsed.beats.slice(0, 14).map((b, idx) => {
            const k: 'narration' | 'dialogue' = b.kind === 'dialogue' || (!b.kind && !!b.dialogueOutline && !b.narrationOutline) ? 'dialogue' : 'narration'
            return {
              kind: k,
              speakerId: b.speakerId || fallbackOutline.decisionNpcId,
              speakerName: b.speakerName || fallbackOutline.decisionNpcName,
              mood: b.mood || (idx === 0 ? 'warm' : 'shy'),
              narrationOutline: String(b.narrationOutline ?? ''),
              dialogueOutline: b.dialogueOutline ? String(b.dialogueOutline) : undefined,
            }
          }),
        }
        usedScriptAi = true
      } else {
        aiErrors.push('長休劇本大綱 AI 未回傳足夠的 JSON 幀數')
      }
    } catch (e) {
      aiErrors.push(`長休劇本大綱 AI 失敗：${e instanceof Error ? e.message : String(e)}`)
    }
  }

  // ---- 階段 2：Galgame 文筆潤飾 AI（嚴控全篇 1000～1500 字，去重輸入、輕量思考快速出稿） ----
  const effectiveProseAi = proseAi.ready ? proseAi : scriptAi
  if (effectiveProseAi.ready && !signal?.aborted) {
    const prosePrompt: Prompt = {
      system: [
        '你是奇幻 RPG《埃隆迪亞大陸》的「長休 Galgame 正文主筆 AI」。',
        '請將三幕劇本大綱潤飾成生動有畫面感的 Galgame 演出幀陣列，只輸出純 JSON，不要輸出思考過程或額外說明。',
        '鐵律：',
        '1. 嚴格單框交替：每幀只能是純旁白（kind:"narration"，只填 narration，不夾帶引號對白）或純對話（kind:"dialogue"，只填 dialogue 與 speakerId/speakerName/mood，不夾帶括號動作旁白），兩者交錯推進。',
        '2. 單幀節奏：旁白約 85～135 字，對話約 65～115 字；全場 10～14 幀，完整保留「歸營鋪墊 → 散場／升溫 → 核心高潮停在等待主角回應」的起承轉合。',
        '3. 絕不替主角回答決策問題，不捏造不存在的新角色，嚴格貼合角色關係與性格。',
        `4. ${langRule}`,
        '輸出 JSON：{"title":"標題","beats":[{"kind":"narration|dialogue","speakerId":"npc_xxx","speakerName":"角色名","mood":"warm|shy|serious|happy|tease|sad","narration":"kind=narration填此欄","dialogue":"kind=dialogue填此欄"}]}',
        ...(contextBundle?.systemAddendum ? ['', contextBundle.systemAddendum] : []),
        '',
        '【硬性篇幅與節奏約束（最高優先級，覆蓋任何長文預設）】全篇所有幀合計總字數嚴格控制在 1000～1500 字之間（嚴禁超過 1500 字，亦勿低於 900 字）。文字緊湊凝練、直擊戲劇張力與鮮活對白，嚴禁反覆描寫環境或注水湊字數。',
      ].join('\n'),
      user: [
        ...(contextBundle?.userContextBlock ? [contextBundle.userContextBlock] : []),
        `場景：${locName}・${bg.placeName}（${bg.ambient}）｜主角：${pcName}${speakerIdMap ? `｜角色ID對照：${speakerIdMap}` : ''}`,
        `三幕劇本大綱 JSON：\n${JSON.stringify(workingOutline)}`,
        ...(contextBundle?.userEndAddendum ? [contextBundle.userEndAddendum] : []),
      ].join('\n\n'),
    }
    try {
      const raw = await runSingleCompletion(effectiveProseAi, prosePrompt, 'prose', signal, monitor, 85_000)
      const parsed = safeParseJson<{ title?: string; beats?: Partial<CampBeat>[]; relationship_updates?: unknown; intimate_scene?: unknown }>(raw)
      const meta = extractGalgameReturnMeta(raw, parsed as Record<string, unknown> | null)
      let normalized: CampBeat[] = []
      if (parsed?.beats && parsed.beats.length >= 2) {
        const mapped: CampBeat[] = parsed.beats
          .slice(0, 16)
          .map((b) => ({
            ...(b.kind === 'narration' || b.kind === 'dialogue' ? { kind: b.kind } : {}),
            narration: String(b.narration ?? '').trim(),
            ...(b.dialogue ? { dialogue: String(b.dialogue).trim() } : {}),
            ...(b.speakerId ? { speakerId: b.speakerId } : fallbackOutline.decisionNpcId ? { speakerId: fallbackOutline.decisionNpcId } : {}),
            ...(b.speakerName ? { speakerName: b.speakerName } : fallbackOutline.decisionNpcName ? { speakerName: fallbackOutline.decisionNpcName } : {}),
            ...(b.mood ? { mood: b.mood } : {}),
          }))
        normalized = normalizeGalgameFrames(mapped)
      }
      if (normalized.length < 2) {
        normalized = fallbackSplitProseToBeats(raw, { id: fallbackOutline.decisionNpcId, name: fallbackOutline.decisionNpcName })
      }
      if (normalized.length >= 2) {
        return {
          title: parsed?.title?.trim() || workingOutline.title,
          place,
          backgroundUrl: bg.url,
          beats: normalized,
          decisionKind: fallbackOutline.decisionKind,
          ...(fallbackOutline.decisionNpcId ? { decisionNpcId: fallbackOutline.decisionNpcId } : {}),
          ...(fallbackOutline.decisionNpcName ? { decisionNpcName: fallbackOutline.decisionNpcName } : {}),
          ...(fallbackOutline.decisionSecondaryNpcId ? { decisionSecondaryNpcId: fallbackOutline.decisionSecondaryNpcId } : {}),
          ...(fallbackOutline.decisionSecondaryNpcName ? { decisionSecondaryNpcName: fallbackOutline.decisionSecondaryNpcName } : {}),
          ...(fallbackOutline.inputPlaceholder ? { inputPlaceholder: fallbackOutline.inputPlaceholder } : {}),
          source: usedScriptAi ? 'dual_ai' : 'single_ai',
          linkedSummaries: plan.linked.map((e) => e.title),
          ...(aiErrors.length ? { aiErrors } : {}),
          ...(meta.updates.length ? { relationshipUpdates: meta.updates } : {}),
          ...(meta.intimate ? { intimateScene: meta.intimate } : {}),
        }
      }
      aiErrors.push('長休正文 AI 未回傳合法的演出 JSON 幀')
    } catch (e) {
      aiErrors.push(`長休正文 AI 失敗：${e instanceof Error ? e.message : String(e)}`)
    }
  }

  const fb = outlineToRulesDrama(workingOutline, place, plan)
  return aiErrors.length ? { ...fb, aiErrors } : fb
}

/** 純程式碼意圖推斷（完全離線無 AI 時也能準確讀懂玩家的自由輸入！） */
export function inferPlayerReplyIntent(
  decisionKind: CampDecisionKind,
  playerText: string,
  opts?: { npcAName?: string; npcBName?: string },
): CampReplyIntent {
  const t = playerText.trim()
  const declineRe = /不願意|不愿意|拒絕|拒绝|算了|抱歉|對不起|对不起|暫時|暂时|保持朋友|還是朋友|还是朋友|只是朋友|別|不要|維持現狀|维持现状|再想想|以後再說|以后再说|不答應|不答应|不太適合|不太适合/i
  const acceptRe = /好啊|好的|願意|愿意|答應|答应|同意|當然|当然|我也喜歡|我也喜欢|我也愛|我也爱|在一起|牽手|牵手|擁抱|拥抱|抱住|抱緊|抱紧|親吻|亲吻|親你|亲你|沒問題|没问题|歡迎|欢迎|夥伴|伙伴|一起走|留下|肯定|點頭|点头|必須|必须/i
  const splitRe = /走吧|散夥|散伙|離開|离开|解除|解雇|分道揚鑣|分道扬镳|滾|滚|各走各的|不留|算清/i
  const mediateRe = /和解|握手|言和|各退一步|消消氣|消消气|碰杯|別生氣|别生气|好好說|好好说|都有理|都有道理|互相|體諒|体谅/i
  const scoldRe = /閉嘴|闭嘴|夠了|够了|住口|罰|罚|反省|各打五十大板|紀律|纪律|聽我的|听我的|滾出去|滚出去/i
  const blameRe = /怎麼搞的|怎么搞的|太蠢|不小心|怪你|你的錯|你的错|差點害死|差点害死|下次別|下次别|嚴肅|严肃|批評|批评|笨/i
  const reconcileRe = /沒事|没事|別自責|别自责|不是你的錯|不是你的错|別放在心上|别放在心上|我也有責任|我也有责任|一起扛|下次注意|原諒|原谅|理解|抱歉|對不起|对不起|留下|磨合|聊聊|信任/i

  if (decisionKind === 'trust_crisis') {
    if (splitRe.test(t)) return 'split'
    return 'reconcile'
  }
  if (decisionKind === 'friendly_fire') {
    if (blameRe.test(t) && !reconcileRe.test(t)) return 'blame'
    return 'reconcile'
  }
  if (decisionKind === 'companion_conflict') {
    const aName = opts?.npcAName?.trim()
    const bName = opts?.npcBName?.trim()
    const mentionsA = !!aName && t.includes(aName)
    const mentionsB = !!bName && t.includes(bName)
    if (mediateRe.test(t)) return 'mediate'
    if (mentionsA && !mentionsB && /對|对|有道理|支持|聽|听|站|沒錯|没错/.test(t)) return 'side_a'
    if (mentionsB && !mentionsA && /對|对|有道理|支持|聽|听|站|沒錯|没错/.test(t)) return 'side_b'
    if (scoldRe.test(t)) return 'scold'
    return 'mediate'
  }
  if (decisionKind === 'confession' || decisionKind === 'hired_to_partner') {
    if (declineRe.test(t)) return 'decline'
    if (acceptRe.test(t)) return 'accept'
    return 'accept'
  }
  return 'chat'
}

function buildRulesReplyBeats(
  kind: CampDecisionKind,
  intent: CampReplyIntent,
  npcId: string | undefined,
  npcName: string,
  secondNpcId: string | undefined,
  secondNpcName: string | undefined,
  playerText: string,
): CampBeat[] {
  const quote = playerText.trim().slice(0, 46)
  const spA: Character | undefined = npcId ? ({ id: npcId, name: npcName } as Character) : undefined
  const spB: Character | undefined = secondNpcId && secondNpcName ? ({ id: secondNpcId, name: secondNpcName } as Character) : undefined

  if (kind === 'confession') {
    if (intent === 'accept') {
      return [
        narFrame(`聽見你毫不遲疑地說出「${quote}」，${npcName}原本緊繃的肩頭一下子鬆開，眼眶瞬間泛起藏不住的亮光，耳尖紅得像染上了晚霞。`, spA, 'shy'),
        ...(spA ? [dlgFrame(spA, `真的嗎……太好了！哼，話說出口就別想反悔囉——從今晚起，你可就是我名正言順的戀人了！`, 'happy')] : []),
        narFrame(`她笑著往前一步輕輕牽住你的手，十指在暖黃爐火下悄然扣緊，連夜風都彷彿變得甜軟起來。`, spA, 'warm'),
      ]
    }
    return [
      narFrame(`聽完你溫和說出的「${quote}」，${npcName}怔了半秒，隨即輕輕呼出一口氣，眼底的熾熱慢慢化為釋然而溫柔的笑意。`, spA, 'sad'),
      ...(spA ? [dlgFrame(spA, `沒關係，謝謝你願意對我說實話。我會把這份心意好好收著，依然陪你並肩走完這場冒險。`, 'warm')] : []),
    ]
  }

  if (kind === 'hired_to_partner') {
    if (intent === 'accept') {
      return [
        narFrame(`聽到你的答覆，${npcName}眼睛瞬間亮了起來，爽朗地把那疊雇傭契約往旁一丟，端起酒杯朝你揚了揚。`, spA, 'happy'),
        ...(spA ? [dlgFrame(spA, `成交！乾杯——從今往後不談雇傭、不計工錢，這一路不管前面是什麼龍潭虎穴，我都跟你並肩闖到底！`, 'happy')] : []),
        narFrame(`清脆的碰杯聲在營地裡迴盪，她臉上的笑容比爐火還要明朗幾分。`, spA, 'warm'),
      ]
    }
    return [
      narFrame(`${npcName}點了點頭，把雇傭字據整齊折回懷裡，嘴角仍帶著從容的笑意。`, spA, 'warm'),
      ...(spA ? [dlgFrame(spA, `公私分明也挺好。放心吧，只要雇傭一天在，我就一定會替你守好背後。`, 'warm')] : []),
    ]
  }

  if (kind === 'companion_conflict') {
    const bLabel = secondNpcName || '對方'
    if (intent === 'mediate') {
      return [
        narFrame(`你條理分明的一番調停落下，劍拔弩張的營地頓時安靜了下來。${npcName}與${bLabel}互相瞄了一眼，原本豎起的刺慢慢收了回去。`, spA, 'warm'),
        ...(spA ? [dlgFrame(spA, `……行吧，聽${bLabel}這麼說我剛才語氣也確實衝了點。看在領隊的面子上，這杯我先乾了。`, 'warm')] : []),
        ...(spB ? [dlgFrame(spB, `哼，既然你都遞台階了，那我也少說兩句。明天上場前咱們把暗號對清楚，別再各打各的了。`, 'happy')] : []),
        narFrame(`兩個木杯輕輕一碰，僵硬的氣氛瞬間化開，爐火旁總算重新恢復了並肩作戰的默契。`, spA, 'warm'),
      ]
    }
    if (intent === 'side_a') {
      return [
        narFrame(`見你開口力挺${npcName}，${npcName}頓時眉頭舒展、抱起雙臂微微頷首，而${bLabel}則抿緊嘴角別開了臉。`, spA, 'tease'),
        ...(spA ? [dlgFrame(spA, `看吧，領隊眼睛是雪亮的。以後照規矩配合，對大夥都好。`, 'happy')] : []),
        ...(spB ? [dlgFrame(spB, `……行，既然領隊這麼定，那我就按你的意思辦。先回鋪位歇著了。`, 'sad')] : []),
      ]
    }
    if (intent === 'side_b' && spB) {
      return [
        narFrame(`聽見你站在${bLabel}這邊，${bLabel}眉眼一揚露出了滿意的神色，${npcName}則無奈地嘆了口氣。`, spB, 'happy'),
        dlgFrame(spB, `多謝領隊明理！放心，明天我衝鋒時會多留個心眼，絕不讓你失望。`, 'happy'),
        ...(spA ? [dlgFrame(spA, `好吧……既然你都拍板了，那今晚這事就翻篇，我先去檢查繃帶了。`, 'sad')] : []),
      ]
    }
    return [
      narFrame(`你沉聲喝止了這場無謂的爭吵，領隊的威嚴讓爐火邊瞬間鴉雀無聲。兩人對視一眼，都不好意思地垂下目光。`, spA, 'serious'),
      ...(spA ? [dlgFrame(spA, `抱歉，是我們太上頭了……今晚就先各自冷靜，明天照你的指揮來。`, 'serious')] : []),
      ...(spB ? [dlgFrame(spB, `……嗯，我也反思一下。不會耽誤明天的行程。`, 'serious')] : []),
    ]
  }

  if (kind === 'friendly_fire') {
    if (intent === 'reconcile') {
      return [
        narFrame(`聽見你坦蕩安撫的話語，${npcName}緊繃了一整個晚上的眉宇瞬間鬆開，長長吐出一口壓抑的濁氣。`, spA, 'warm'),
        ...(spA ? [dlgFrame(spA, `謝謝你沒怪我……能有你這樣願意一起扛責的領隊，我心裡踏實多了。咱們這就把戰場暗號重新約好，下次絕不再失手！`, 'happy')] : []),
      ]
    }
    return [
      narFrame(`你的嚴肅批評讓${npcName}臉色微微一白，她抿著唇低下頭，手指用力攥緊了衣角。`, spA, 'sad'),
      ...(spA ? [dlgFrame(spA, `……我明白了。是我太大意，以後絕不會再犯同樣的錯。`, 'sad')] : []),
    ]
  }

  if (kind === 'trust_crisis') {
    if (intent === 'split') {
      return [
        narFrame(`${npcName}深深看了你一眼，沉默地背起行囊，向你點頭致意後轉身走向門外。`, spA, 'sad'),
        ...(spA ? [dlgFrame(spA, `那我們的緣分就到此為止吧。願你接下來的旅途一切保重。`, 'sad')] : []),
      ]
    }
    return [
      narFrame(`聽完你坦誠的解釋，${npcName}緊鎖的眉頭漸漸鬆開，終於把肩上的行囊重新放回了地上。`, spA, 'warm'),
      ...(spA ? [dlgFrame(spA, `好，既然你願意把話講明白，那我就再信你一次。別讓我失望啊，領隊。`, 'warm')] : []),
    ]
  }

  return [
    narFrame(`${npcName}認真聽完你的話，微笑著輕輕點了點頭，夜色在溫暖的爐火中顯得愈發安寧。`, spA, 'warm'),
    ...(spA ? [dlgFrame(spA, `嗯，今晚能跟你說上這些真好。待會兒去營地裡再跟大夥打個招呼，然後好好睡一覺吧。`, 'warm')] : []),
  ]
}

/**
 * 玩家在長休 Galgame 關係轉折處自由打字回覆後的「雙段 AI 裁判＋正文收尾」：
 * 1) 裁判 AI 判斷玩家表態意圖；
 * 2) 正文 AI 寫出 2～4 幀交替的旁白與台詞收尾；
 * 3) 無 AI 時 100% 由規則推斷與三幕收尾無縫接管。
 */
export async function evaluateCampPlayerReply(opts: {
  state: GameState
  drama: CampNightDrama
  playerText: string
  language: 'zh-Hant' | 'zh-Hans'
  judgeAi: CampAiRoute
  proseAi: CampAiRoute
  contextBundle?: GalgameContextBundle
  signal?: AbortSignal
  monitor?: CampAiMonitor
}): Promise<CampReplyEvaluation> {
  const { state, drama, playerText, language, judgeAi, proseAi, contextBundle, signal, monitor } = opts
  const npcId = drama.decisionNpcId
  const npcName = drama.decisionNpcName || '隊友'
  const secondNpcId = drama.decisionSecondaryNpcId
  const secondNpcName = drama.decisionSecondaryNpcName
  const fallbackIntent = inferPlayerReplyIntent(drama.decisionKind, playerText, { npcAName: npcName, npcBName: secondNpcName })
  const fallbackBeats = buildRulesReplyBeats(drama.decisionKind, fallbackIntent, npcId, npcName, secondNpcId, secondNpcName, playerText)

  if (!judgeAi.ready && !proseAi.ready) {
    return { intent: fallbackIntent, replyBeat: fallbackBeats[0]!, replyBeats: fallbackBeats, source: 'rules' }
  }

  const pc = state.party.find((m) => m.isPlayer)
  const pcName = pc?.name ?? '主角'
  const langRule = language === 'zh-Hans' ? '全程使用简体中文。' : '全程使用繁體中文。'

  const allowedIntentsByKind: Record<CampDecisionKind, readonly CampReplyIntent[]> = {
    confession: ['accept', 'decline'],
    hired_to_partner: ['accept', 'decline'],
    trust_crisis: ['reconcile', 'split'],
    companion_conflict: ['mediate', 'side_a', 'side_b', 'scold'],
    friendly_fire: ['reconcile', 'blame'],
    none: ['chat'],
  }
  const allowedIntents = allowedIntentsByKind[drama.decisionKind]

  let intent: CampReplyIntent = fallbackIntent
  let usedJudgeAi = false
  const aiErrors: string[] = []
  const effectiveJudge = judgeAi.ready ? judgeAi : proseAi
  if (effectiveJudge.ready) {
    const judgePrompt: Prompt = {
      system: [
        '你是奇幻 RPG《埃隆迪亞大陸》的長休營地裁判 AI。請根據剛才的營地夜談情境與玩家的自由打字回覆，精確判斷玩家的意圖，只輸出純 JSON。',
        `本場決策類型：${drama.decisionKind}`,
        `允許的 intent 枚舉（必須從中擇一）：${allowedIntents.join(' / ')}`,
        drama.decisionKind === 'companion_conflict'
          ? `補充說明：角色 A 是「${npcName}」，角色 B 是「${secondNpcName || '另一隊友'}」；mediate=勸和端水讓兩人和解、side_a=明確力挺A、side_b=明確力挺B、scold=各打五十大板嚴詞喝止。`
          : '',
        '輸出 JSON 格式：{"intent":"<枚舉值>","reason":"簡短理由"}',
        ...(contextBundle?.stage1GuardAddendum ? ['', contextBundle.stage1GuardAddendum] : []),
      ].filter(Boolean).join('\n'),
      user: [
        `決策情境：${drama.title}\n角色 A：${npcName}${secondNpcName ? `\n角色 B：${secondNpcName}` : ''}\n玩家（${pcName}）剛打出的回覆：「${playerText}」`,
        ...(contextBundle?.userEndAddendum ? [contextBundle.userEndAddendum] : []),
      ].join('\n\n'),
    }
    try {
      const raw = await runSingleCompletion(effectiveJudge, judgePrompt, 'judge', signal, monitor, 55_000)
      const parsed = safeParseJson<{ intent?: string }>(raw)
      if (parsed?.intent && allowedIntents.includes(parsed.intent as CampReplyIntent)) {
        intent = parsed.intent as CampReplyIntent
        usedJudgeAi = true
      } else {
        aiErrors.push('長休回覆裁判 AI 未回傳合法的 intent JSON')
      }
    } catch (e) {
      aiErrors.push(`長休回覆裁判 AI 失敗：${e instanceof Error ? e.message : String(e)}`)
    }
  }

  const effectiveProse = proseAi.ready ? proseAi : judgeAi
  if (effectiveProse.ready && !signal?.aborted) {
    const prosePrompt: Prompt = {
      system: [
        '你是奇幻 RPG《埃隆迪亞大陸》的長休 Galgame 正文主筆 AI。',
        '請承接玩家剛打出的自由回覆與裁判意圖，寫出 2～4 幀「嚴格交替」的收尾演出（一幀純旁白、下一幀純角色對話），只輸出純 JSON。',
        '規則：',
        '1. kind:"narration" 只寫環境與神態動作（35～90 字），不帶引號對白；kind:"dialogue" 只寫角色台詞（25～85 字），不帶括號旁白。',
        drama.decisionKind === 'companion_conflict' && secondNpcName
          ? `2. 這是兩人矛盾調停收尾，請讓角色 A（${npcName}，id:${npcId}）與角色 B（${secondNpcName}，id:${secondNpcId}）都各有反應與台詞！`
          : `2. 讓角色（${npcName}，id:${npcId}）對玩家的回應做出真實動人的神態變化與收尾對白。`,
        `3. ${langRule}`,
        '輸出 JSON 格式：{"beats":[{"kind":"narration|dialogue","speakerId":"npc_xxx","speakerName":"角色名","mood":"warm|shy|serious|happy|tease|sad","narration":"...","dialogue":"..."}]}',
        ...(contextBundle?.systemAddendum ? ['', contextBundle.systemAddendum] : []),
        '',
        '【硬性篇幅約束（最高優先級）】2～4 幀合計控制在 280～550 字（嚴禁超過 600 字），直入情緒反應與收束，不拖沓注水。',
      ].join('\n'),
      user: [
        ...(contextBundle?.userContextBlock ? [contextBundle.userContextBlock] : []),
        `本場標題：${drama.title}\n決策類型：${drama.decisionKind}\n玩家（${pcName}）說：「${playerText}」\n裁判判定意圖：${intent}`,
        ...(contextBundle?.userEndAddendum ? [contextBundle.userEndAddendum] : []),
      ].join('\n\n'),
    }
    try {
      const raw = await runSingleCompletion(effectiveProse, prosePrompt, 'reply_prose', signal, monitor, 65_000)
      const parsed = safeParseJson<{ beats?: Partial<CampBeat>[]; relationship_updates?: unknown; intimate_scene?: unknown }>(raw)
      const meta = extractGalgameReturnMeta(raw, parsed as Record<string, unknown> | null)
      let normBeats: CampBeat[] = []
      if (parsed?.beats?.length) {
        const mapped: CampBeat[] = parsed.beats.slice(0, 5).map((b) => ({
          ...(b.kind === 'narration' || b.kind === 'dialogue' ? { kind: b.kind } : {}),
          narration: String(b.narration ?? '').trim(),
          ...(b.dialogue ? { dialogue: String(b.dialogue).trim() } : {}),
          ...(b.speakerId ? { speakerId: b.speakerId } : npcId ? { speakerId: npcId } : {}),
          ...(b.speakerName ? { speakerName: b.speakerName } : { speakerName: npcName }),
          ...(b.mood ? { mood: b.mood } : {}),
        }))
        normBeats = normalizeGalgameFrames(mapped)
      }
      if (!normBeats.length) {
        normBeats = fallbackSplitProseToBeats(raw, { id: npcId, name: npcName })
      }
      if (normBeats.length) {
        return {
          intent,
          replyBeat: normBeats[0]!,
          replyBeats: normBeats,
          source: usedJudgeAi ? 'dual_ai' : 'single_ai',
          ...(aiErrors.length ? { aiErrors } : {}),
          ...(meta.updates.length ? { relationshipUpdates: meta.updates } : {}),
          ...(meta.intimate ? { intimateScene: meta.intimate } : {}),
        }
      }
      aiErrors.push('長休回覆正文 AI 未回傳合法的收尾幀 JSON')
    } catch (e) {
      aiErrors.push(`長休回覆正文 AI 失敗：${e instanceof Error ? e.message : String(e)}`)
    }
  }

  const finalBeats = buildRulesReplyBeats(drama.decisionKind, intent, npcId, npcName, secondNpcId, secondNpcName, playerText)
  return {
    intent,
    replyBeat: finalBeats[0]!,
    replyBeats: finalBeats,
    source: usedJudgeAi ? 'single_ai' : 'rules',
    ...(aiErrors.length ? { aiErrors } : {}),
  }
}

function buildRulesFreeChatBeats(
  state: GameState,
  drama: CampNightDrama,
  playerText: string,
): CampBeat[] {
  const npcId = drama.decisionNpcId ?? state.party.find((m) => !m.isPlayer)?.id
  const member = npcId ? state.party.find((m) => m.id === npcId) : undefined
  const npcName = member?.name ?? drama.decisionNpcName ?? '隊友'
  const sp: Character | undefined = npcId ? ({ id: npcId, name: npcName } as Character) : undefined
  const lover = !!npcId && isLover(state, npcId)
  const t = playerText.trim()
  const snippet = t.slice(0, 48)

  if (/親|亲|吻|抱|擁|拥|摸頭|摸头|貼近|贴近|靠過來|靠过来|牽手|牵手/.test(t)) {
    return [
      narFrame(
        lover
          ? `你順著心意做出「${snippet}」的舉動，${npcName}耳尖瞬間泛起滾燙的紅暈，卻沒有躲開，反而輕輕往你懷裡又靠進了半分。`
          : `面對你突如其來的「${snippet}」，${npcName}微微一怔，臉頰悄悄染上淺紅，燈火映著她略顯慌亂又帶著暖意的眼神。`,
        sp,
        'shy',
      ),
      ...(sp
        ? [dlgFrame(
            sp,
            lover
              ? `笨、笨蛋……大夥雖然都歇下了，也別突然這麼撩人啊。……不過，既然現在是戀人了，多靠一會兒也沒關係喔。`
              : `喂、喂！突然這樣也太犯規了吧……不過看在今晚氣氛這麼好的份上，就先不跟你計較啦。`,
            'shy',
          )]
        : []),
    ]
  }

  if (/乾杯|干杯|喝|酒|倒茶|茶/.test(t)) {
    return [
      narFrame(`你提起「${snippet}」，${npcName}笑著把木杯往前一遞，琥珀色的酒液與暖茶在爐火下微微晃動。`, sp, 'happy'),
      ...(sp ? [dlgFrame(sp, `那還等什麼？再碰一杯！今晚難得這麼痛快，喝完這杯可就不准耍賴先溜去睡喔。`, 'happy')] : []),
    ]
  }

  if (/睡|晚安|睏|困|休息|床|躺/.test(t)) {
    return [
      narFrame(`聽見你說起「${snippet}」，${npcName}輕輕打了個哈欠，眼角染上一層慵懶的睡意，柔聲朝你笑了笑。`, sp, 'warm'),
      ...(sp
        ? [dlgFrame(
            sp,
            lover
              ? `嗯……折騰了一整天確實有點犯睏了。你要是準備好了，咱們隨時可以進營地歇下，明天一早醒來還想第一個看見你。`
              : `確實不早啦，再聊下去明天該起不來了。等你想歇息時就進營地睡覺吧，晚安！`,
            'warm',
          )]
        : []),
    ]
  }

  if (/明天|計畫|计划|任務|任务|冒險|冒险|出發|出发|去哪/.test(t)) {
    return [
      narFrame(`你把話題帶向「${snippet}」，${npcName}托著下巴眼睛亮了起來，順手把桌邊的地圖又攤開了一角。`, sp, 'tease'),
      ...(sp
        ? [dlgFrame(
            sp,
            `說到明天我可就來勁了！不管你想先去城裡採買補給、還是直接去闖下一處秘境，只要你拍板，我隨時整裝出發。`,
            'happy',
          )]
        : []),
    ]
  }

  return [
    narFrame(
      `暖黃的燈火靜靜跳動，${npcName}專注地聽完你說的「${snippet}」，唇角揚起柔和又鮮活的弧度，目光始終停留在你身上。`,
      sp,
      lover ? 'shy' : 'warm',
    ),
    ...(sp
      ? [dlgFrame(
          sp,
          lover
            ? `真好啊……像這樣兩個人安安靜靜待在一起，不管聊什麼、做什麼都不會覺得膩。你還想再說點什麼，或者做點別的嗎？`
            : `嗯，有你在身邊聊這些，感覺一整天的疲憊都散得差不多了。趁夜還沒深，還想繼續聊聊什麼嗎？`,
          'warm',
        )]
      : []),
  ]
}

/**
 * 關係轉折完成後（或日常夜話末尾），玩家繼續在 Galgame 劇場裡自由聊天／自由行動的無限續演引擎：
 * - 承接本場至今的上下文與最新角色關係（例如剛剛成為戀人／正式夥伴），只輸出 2～3 幀交替的旁白與台詞；
 * - 不重複觸發關係結算，玩家可一直互動直到自己點擊進入營地地圖。
 */
export async function continueCampFreeChat(opts: {
  state: GameState
  drama: CampNightDrama
  playerText: string
  language: 'zh-Hant' | 'zh-Hans'
  proseAi: CampAiRoute
  contextBundle?: GalgameContextBundle
  signal?: AbortSignal
  monitor?: CampAiMonitor
}): Promise<{
  beats: CampBeat[]
  source: 'ai' | 'rules'
  aiErrors?: string[]
  relationshipUpdates?: { id: string; to_player: string }[]
  intimateScene?: string
}> {
  const { state, drama, playerText, language, proseAi, contextBundle, signal, monitor } = opts
  const fallbackBeats = buildRulesFreeChatBeats(state, drama, playerText)
  if (!proseAi.ready) {
    return { beats: fallbackBeats, source: 'rules' }
  }

  const pc = state.party.find((m) => m.isPlayer)
  const pcName = pc?.name ?? '主角'
  const npcId = drama.decisionNpcId ?? state.party.find((m) => !m.isPlayer)?.id
  const npcMember = npcId ? state.party.find((m) => m.id === npcId) : undefined
  const npcName = npcMember?.name ?? drama.decisionNpcName ?? '隊友'
  const roleDesc = npcId && isLover(state, npcId) ? '戀人' : npcMember?.bond === 'hired' ? '雇傭同伴' : '正式夥伴'
  const bg = campBgFor(drama.place)
  const langRule = language === 'zh-Hans' ? '全程使用简体中文。' : '全程使用繁體中文。'

  const recentContext = drama.beats
    .slice(-5)
    .map((b) => (b.kind === 'dialogue' ? `${b.speakerName || npcName}：「${b.dialogue}」` : `（旁白）${b.narration}`))
    .join('\n')

  const prompt: Prompt = {
    system: [
      '你是奇幻 RPG《埃隆迪亞大陸》的長休 Galgame 正文主筆 AI。',
      '目前剛結束本晚的營地主戲，玩家選擇繼續留在現場進行自由聊天或自由行動（例如互動、擁抱、親密相處、閒聊、倒茶、約定明天等）。',
      '請自然承接前文氛圍與雙方最新關係，寫出 2～3 幀「嚴格交替」的 Galgame 演出（一幀純旁白、下一幀純角色對話），只輸出純 JSON。',
      '規則：',
      '1. kind:"narration" 只寫環境、動作、肢體接觸與微表情（40～95 字），絕不夾帶引號台詞。',
      '2. kind:"dialogue" 只寫角色自然鮮活的回應台詞（30～85 字），絕不夾帶括號旁白。',
      '3. 不要強行趕玩家去睡覺或強行結束場景，讓玩家還能接著往下互動！',
      `4. ${langRule}`,
      '輸出 JSON 格式：{"beats":[{"kind":"narration|dialogue","speakerId":"npc_xxx","speakerName":"角色名","mood":"warm|shy|serious|happy|tease|sad","narration":"...","dialogue":"..."}]}',
      ...(contextBundle?.systemAddendum ? ['', contextBundle.systemAddendum] : []),
      '',
      '【硬性篇幅約束（最高優先級）】2～3 幀合計控制在 240～520 字（嚴禁超過 600 字），互動鮮活緊湊，不冗長水字數。',
    ].join('\n'),
    user: [
      ...(contextBundle?.userContextBlock ? [contextBundle.userContextBlock] : []),
      `場景：${bg.placeName}（${bg.ambient}）`,
      `主角：${pcName}`,
      `主要互動角色：${npcName}（id:${npcId || 'npc'}，目前與主角關係：${roleDesc}）`,
      `剛才的上下文：\n${recentContext}`,
      `玩家（${pcName}）接下來的話語或自由行動：「${playerText}」`,
      ...(contextBundle?.userEndAddendum ? [contextBundle.userEndAddendum] : []),
    ].join('\n\n'),
  }

  const aiErrors: string[] = []
  try {
    const raw = await runSingleCompletion(proseAi, prompt, 'free_chat', signal, monitor, 65_000)
    const parsed = safeParseJson<{ beats?: Partial<CampBeat>[]; relationship_updates?: unknown; intimate_scene?: unknown }>(raw)
    const meta = extractGalgameReturnMeta(raw, parsed as Record<string, unknown> | null)
    let normalized: CampBeat[] = []
    if (parsed?.beats?.length) {
      const mapped: CampBeat[] = parsed.beats.slice(0, 4).map((b) => ({
        ...(b.kind === 'narration' || b.kind === 'dialogue' ? { kind: b.kind } : {}),
        narration: String(b.narration ?? '').trim(),
        ...(b.dialogue ? { dialogue: String(b.dialogue).trim() } : {}),
        ...(b.speakerId ? { speakerId: b.speakerId } : npcId ? { speakerId: npcId } : {}),
        ...(b.speakerName ? { speakerName: b.speakerName } : { speakerName: npcName }),
        ...(b.mood ? { mood: b.mood } : {}),
      }))
      normalized = normalizeGalgameFrames(mapped)
    }
    if (!normalized.length) {
      normalized = fallbackSplitProseToBeats(raw, { id: npcId, name: npcName })
    }
    if (normalized.length) {
      return {
        beats: normalized,
        source: 'ai',
        ...(meta.updates.length ? { relationshipUpdates: meta.updates } : {}),
        ...(meta.intimate ? { intimateScene: meta.intimate } : {}),
      }
    }
    aiErrors.push('長休自由續聊 AI 未回傳合法的演出幀 JSON')
  } catch (e) {
    aiErrors.push(`長休自由續聊 AI 失敗：${e instanceof Error ? e.message : String(e)}`)
  }

  return { beats: fallbackBeats, source: 'rules', ...(aiErrors.length ? { aiErrors } : {}) }
}

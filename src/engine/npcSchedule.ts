// 24 小時活人 NPC 行動日程引擎（Radiant NPC Schedule）
//
// 核心設計原則：
// 1. 每個 NPC 都是活生生的人，依遊戲時間（day / hour / minute）流轉於公會、郊外、商店、酒館、娼館、神殿、街道與居所之間。
// 2. 錯峰隨機進出：每個 NPC 每日與每個時段切換點都有獨立的確定性分鐘偏移（±25~45 分鐘），絕不會整點同時瞬移出現或同時消失。
// 3. 冒險者（全職業通用，僅「吟遊詩人」例外）：
//    - 早上 9 點前後：約 80% 錯峰前往冒險者公會接取委託；
//    - 接取委託後：分流去郊外打野怪、前往鄰近地下城探險，或去商店（酒館、雜貨鋪、魔法/飾品/鐵匠鋪等）補給；
//    - 中午：一部分留在郊外或地下城深處探索，一部分回城在酒館吃飯或到公會提交委託；
//    - 下午（14:00–17:00）：約 55% 集中在郊外、約 16% 深入地下城攻略，其餘在城內閒逛（娼館、酒館、雜貨鋪等）；
//    - 晚飯（18:00–19:00）：約 80% 集中在酒館吃飯喝酒；
//    - 夜晚（19:00–24:00）：人數隨時間平滑遞減，或回旅店休息或進房間歸寢消失，到午夜酒館最終只剩約 10% 的冒險者。
//    - 吟遊詩人（bard）例外：在遵循大循環的同時，大幅提高留駐酒館與城市街道傳唱的比例。
// 4. 各職業／身分專屬作息：
//    - 娼妓（prostitute）：基本只出現在娼館與城市街道；
//    - 商人（merchant）：基本只出現在自己的商鋪與城市街道；
//    - 貴族／皇族（noble / royal）：基本只在城內，高頻出現在娼館與高端街區，幾乎絕不出現在郊外與地下城；
//    - 奴隸（slave）：完全無法獨立出現，必定綁定跟隨在貴族或皇族身邊；
//    - 好人／惡人（good / villain）：屬於品行陣營，不設專屬地點限制；
//    - 其餘所有身分（神官、主教、各類工匠、學者、藝人、衛兵／更夫、孩童、獵人／農夫／漁夫／水手、盜賊／走私客、旅人、普通市民）皆有各自鮮活的日夜作息！

import { hashString, npcKind } from './npcs'
import type { CellKind } from './grid'
import type { GameTime, NpcRecord } from './types'

/** NPC 當下日程的目標場所類型 */
export type ScheduleVenue =
  | 'guild'     // 冒險者公會
  | 'outskirts' // 城鎮近郊／野外
  | 'dungeon'   // 鄰近地下城
  | 'tavern'    // 酒館
  | 'inn'       // 旅店休息
  | 'shop'      // 商店／雜貨鋪／魔法飾品鋪／工坊
  | 'brothel'   // 娼館
  | 'street'    // 城市街道／廣場／小巷
  | 'noble'     // 貴族區／王城街區
  | 'temple'    // 神殿
  | 'sleep'     // 已進房間歸寢休息（從室外／大廳消失）
  | 'follow_master' // 奴隸：必須緊跟綁定的貴族／皇族主人

/** NPC 的日程身分檔案分類 */
export type ScheduleArchetype =
  | 'slave'
  | 'bard'
  | 'adventurer'
  | 'prostitute'
  | 'royal'
  | 'noble'
  | 'merchant'
  | 'clergy'
  | 'child'
  | 'guard'
  | 'artisan'
  | 'scholar'
  | 'performer'
  | 'outdoorsman'
  | 'underworld'
  | 'traveler'
  | 'commoner'

export interface NpcScheduleSlot {
  archetype: ScheduleArchetype
  venue: ScheduleVenue
  /** 給地圖氣泡／UI 提示用的簡短當前活動標籤 */
  activity: string
  /** 若進入室內或城鎮區塊，優先站位偏向的地格種類 */
  preferredCells: readonly CellKind[]
}

/** 將時間轉為當日總分鐘數 [0, 1440) */
export function minuteOfDay(time: Pick<GameTime, 'hour' | 'minute'>): number {
  const h = ((time.hour ?? 9) % 24 + 24) % 24
  const m = Math.max(0, Math.min(59, time.minute ?? 0))
  return h * 60 + m
}

/** 確定性 [0, 1) 偽隨機值，不污染主遊戲 RNG */
function detUnit(key: string): number {
  return (hashString(key) % 10000) / 10000
}

/** 為某位 NPC 在某個時間點產生錯峰偏移（分鐘），讓進場與離場自然分散而非整點齊刷刷瞬移 */
function staggerMinutes(npcId: string, day: number, salt: string, spreadMinutes = 30): number {
  const u = detUnit(`${npcId}@${day}:stagger:${salt}`)
  return Math.round((u * 2 - 1) * spreadMinutes)
}

const SHOP_CELLS: readonly CellKind[] = ['shop', 'magic', 'jeweler', 'smithy', 'tailor', 'carver', 'adult_shop', 'floor', 'plaza']
const STREET_CELLS: readonly CellKind[] = ['plaza', 'floor', 'alley', 'bridge', 'gate', 'fountain']
const TAVERN_CELLS: readonly CellKind[] = ['tavern', 'table', 'carpet', 'floor']
const GUILD_CELLS: readonly CellKind[] = ['guild', 'board', 'floor', 'plaza']
const BROTHEL_CELLS: readonly CellKind[] = ['brothel', 'carpet', 'bed', 'floor']
const TEMPLE_CELLS: readonly CellKind[] = ['temple', 'plaza', 'floor']
const INN_CELLS: readonly CellKind[] = ['inn', 'bed', 'tavern', 'floor']
const NOBLE_CELLS: readonly CellKind[] = ['plaza', 'fountain', 'floor', 'jeweler', 'tailor', 'temple']

/** 依 NPC 的類型、職業、身分標籤與職業稱謂判定其日程原形（好人 good 與惡人 villain 不作為獨立隔離原形） */
export function classifyScheduleArchetype(rec: Pick<NpcRecord, 'kind' | 'class' | 'tags' | 'occupation'>): ScheduleArchetype {
  const tags = rec.tags ?? []
  const occ = rec.occupation ?? ''

  // 奴隸絕對優先：完全無法獨立出現，必定跟隨貴族或皇族
  if (tags.includes('slave')) return 'slave'
  // 皇族（國王／公主／王子）無論是否具備戰鬥等級皆遵循王室在城內作息，不會深夜滯留酒館或單獨出城刷野
  if (tags.includes('royal')) return 'royal'

  const kind = npcKind(rec)
  if (kind === 'adventurer') {
    // 冒險者中僅「吟遊詩人」例外，其餘所有職業統一遵循冒險者作息循環
    if (rec.class === 'bard' || tags.includes('performer') || /吟遊詩人|樂手/.test(occ)) {
      return 'bard'
    }
    return 'adventurer'
  }

  // 非冒險者的各身分與職業
  if (tags.includes('prostitute') || /娼妓|陪酒|花魁/.test(occ)) return 'prostitute'
  if (tags.includes('noble')) return 'noble'
  if (tags.includes('child') || /孩子|孩童/.test(occ)) return 'child'
  if (tags.includes('bishop') || tags.includes('priest') || /神官|修女|修士|祭司|主教|治療師/.test(occ)) return 'clergy'
  if (tags.includes('merchant') || /商|牙人|販/.test(occ)) return 'merchant'
  if (tags.includes('thief') || tags.includes('smuggler') || /扒手|飛賊|走私|私梟/.test(occ)) return 'underworld'
  if (tags.includes('mercenary') || /衛兵|守衛|巡邏兵|護衛|更夫/.test(occ)) return 'guard'
  if (
    tags.includes('blacksmith') || tags.includes('carpenter') || tags.includes('leatherworker')
    || tags.includes('jeweler') || tags.includes('alchemist') || tags.includes('cook')
    || /鐵匠|鎧甲匠|木匠|皮匠|裁縫|珠寶匠|藥劑師|煉金|廚師|廚娘|麵包師|鐘錶匠|窯工|繡娘|織工/.test(occ)
  ) {
    return 'artisan'
  }
  if (tags.includes('scholar') || /書生|學徒|抄寫|抄書|太學生|畫師|通譯/.test(occ)) return 'scholar'
  if (tags.includes('performer') || /吟遊|說書|雜耍|舞者|馬頭琴/.test(occ)) return 'performer'
  if (
    tags.includes('hunter') || tags.includes('farmer') || tags.includes('fisher') || tags.includes('sailor')
    || /獵戶|農夫|牧羊|牧民|漁夫|船夫|水手|採參|木把|馬夫|馬倌/.test(occ)
  ) {
    return 'outdoorsman'
  }
  if (tags.includes('traveler')) return 'traveler'
  return 'commoner'
}

function preferredCellsForVenue(venue: ScheduleVenue): readonly CellKind[] {
  switch (venue) {
    case 'guild': return GUILD_CELLS
    case 'tavern': return TAVERN_CELLS
    case 'inn': return INN_CELLS
    case 'shop': return SHOP_CELLS
    case 'brothel': return BROTHEL_CELLS
    case 'temple': return TEMPLE_CELLS
    case 'noble': return NOBLE_CELLS
    case 'street': return STREET_CELLS
    default: return STREET_CELLS
  }
}

/** 冒險者（含吟遊詩人例外）24 小時錯峰日程解析 */
function resolveAdventurerSchedule(
  npcId: string,
  day: number,
  nowMin: number,
  isBard: boolean,
): NpcScheduleSlot {
  const archetype: ScheduleArchetype = isBard ? 'bard' : 'adventurer'

  // 每個關鍵節點獨立錯峰偏移（分鐘），讓到場與離場自然錯開，絕不同時瞬移
  const wakeMin = 6 * 60 + 20 + staggerMinutes(npcId, day, 'wake', 45)          // ~05:35 - 07:05
  const guildInMin = 8 * 60 + 30 + staggerMinutes(npcId, day, 'guildIn', 25)    // ~08:05 - 08:55
  const guildOutMin = 10 * 60 + 5 + staggerMinutes(npcId, day, 'guildOut', 30)  // ~09:35 - 10:35
  const noonInMin = 11 * 60 + 55 + staggerMinutes(npcId, day, 'noonIn', 25)     // ~11:30 - 12:20
  const pmInMin = 14 * 60 + staggerMinutes(npcId, day, 'pmIn', 25)              // ~13:35 - 14:25
  const pmOutMin = 17 * 60 + 25 + staggerMinutes(npcId, day, 'pmOut', 25)       // ~17:00 - 17:50
  const dinnerInMin = 18 * 60 + staggerMinutes(npcId, day, 'dinIn', 20)         // ~17:40 - 18:20
  const dinnerOutMin = 19 * 60 + 15 + staggerMinutes(npcId, day, 'dinOut', 20)  // ~18:55 - 19:35

  const slot = (venue: ScheduleVenue, activity: string): NpcScheduleSlot => ({
    archetype,
    venue,
    activity,
    preferredCells: preferredCellsForVenue(venue),
  })

  // 夜晚 19:00–24:00 平滑離場曲線 + 深夜 00:00–06:00 留守（最終只剩 ~10% 留在酒館；吟遊詩人留得稍久）
  const nightOwlRoll = detUnit(`${npcId}@${day}:nightOwl`)
  const staysLateThreshold = isBard ? 0.18 : 0.10

  // 00:00 至清晨起床前：僅約 10% 熬夜冒險者在酒館，其餘 90% 已歸寢消失
  if (nowMin < wakeMin) {
    if (nightOwlRoll < staysLateThreshold) {
      return slot('tavern', isBard ? '深夜低聲彈唱' : '深夜在酒館獨酌')
    }
    return slot('sleep', '在房內歇息')
  }

  // 清晨準備（起床 ~ 公會早高峰前）：陸續出門、吃早飯、整裝
  if (nowMin < guildInMin) {
    const r = detUnit(`${npcId}@${day}:early`)
    if (isBard) {
      return r < 0.45
        ? slot('tavern', '在酒館調弦吃早飯')
        : r < 0.85
          ? slot('street', '在晨街漫步構思新曲')
          : slot('guild', '早起去公會聽傳聞')
    }
    if (r < 0.34) return slot('tavern', '在酒館吃早飯')
    if (r < 0.60) return slot('street', '在街頭整裝熱身')
    if (r < 0.74) return slot('inn', '在旅店整理行囊')
    if (r < 0.86) return slot('guild', '早早來公會看委託板')
    if (r < 0.93) return slot('outskirts', '趁晨光先去郊外巡獵')
    return slot('dungeon', '趁晨光動身前往地下城探險')
  }

  // 早上 9 點前後（guildInMin ~ guildOutMin）：大多錯峰前往冒險者公會接取委託，少數早班冒險者已在郊外或地下城
  if (nowMin < guildOutMin) {
    const r = detUnit(`${npcId}@${day}:morningGuild`)
    if (isBard) {
      // 吟遊詩人約半數也去公會打聽委託與故事，另一半留在酒館／街道傳唱
      if (r < 0.45) return slot('guild', '在公會接委託兼採風')
      if (r < 0.75) return slot('street', '在城內街道彈琴傳唱')
      return slot('tavern', '在酒館吟唱晨曲')
    }
    if (r < 0.78) return slot('guild', '在冒險者公會接取委託')
    if (r < 0.85) return slot('shop', '先去商鋪採買補給')
    if (r < 0.90) return slot('tavern', '在酒館多坐會兒')
    if (r < 0.95) return slot('outskirts', '一早出城在郊外巡獵野怪')
    return slot('dungeon', '一早動身前往地下城探險')
  }

  // 上午接完委託後（guildOutMin ~ noonInMin）：分流前往郊外打怪、深入鄰近地下城探險，或去商店／酒館補給
  if (nowMin < noonInMin) {
    const r = detUnit(`${npcId}@${day}:lateMorning`)
    if (isBard) {
      if (r < 0.42) return slot('street', '在廣場街道傳唱歌謠')
      if (r < 0.78) return slot('tavern', '在酒館說唱冒險故事')
      if (r < 0.90) return slot('shop', '逛街挑選琴弦與飾品')
      return slot('outskirts', '去郊外散步找靈感')
    }
    if (r < 0.46) return slot('outskirts', '接完委託前往郊外討伐野怪')
    if (r < 0.60) return slot('dungeon', '接完委託動身前往地下城探險')
    if (r < 0.84) return slot('shop', '到雜貨鋪／魔法飾品屋採買補給')
    return slot('tavern', '出發前在酒館喝一杯')
  }

  // 中午（noonInMin ~ pmInMin）：一部分仍在郊外或地下城，一部分回城在酒館吃午飯或去公會提交委託
  if (nowMin < pmInMin) {
    const r = detUnit(`${npcId}@${day}:noon`)
    if (isBard) {
      if (r < 0.52) return slot('tavern', '在酒館邊吃午飯邊彈唱')
      if (r < 0.84) return slot('street', '在午間街道吟遊傳唱')
      if (r < 0.94) return slot('guild', '順路回公會交差')
      return slot('outskirts', '在近郊小憩')
    }
    if (r < 0.30) return slot('outskirts', '中午繼續在郊外狩獵')
    if (r < 0.45) return slot('dungeon', '中午繼續在地下城深處探索')
    if (r < 0.76) return slot('tavern', '回城在酒館吃午飯')
    return slot('guild', '回公會提交委託領賞')
  }

  // 下午 2–5 點（pmInMin ~ pmOutMin）：約 58% 在郊外狩獵、約 11% 深入地下城攻略，其餘在城內閒逛（娼館、酒館、雜貨鋪等）
  if (nowMin < pmOutMin) {
    const r = detUnit(`${npcId}@${day}:afternoon`)
    if (isBard) {
      if (r < 0.44) return slot('street', '在午後街道與廣場傳唱')
      if (r < 0.78) return slot('tavern', '在酒館撥弦助興')
      if (r < 0.90) return slot('outskirts', '去郊外陪同冒險者採風')
      return slot('shop', '逛逛街上商鋪')
    }
    if (r < 0.58) return slot('outskirts', '午後在郊外狩獵野怪')
    if (r < 0.69) return slot('dungeon', '午後結伴深入地下城攻略魔物')
    // 剩下的 31% 在城內閒逛：酒館、雜貨鋪/魔法飾品屋、娼館、街道
    const sub = (r - 0.69) / 0.31
    if (sub < 0.30) return slot('tavern', '在酒館歇腳閒聊')
    if (sub < 0.58) return slot('shop', '在城內商鋪閒逛採買')
    if (sub < 0.82) return slot('brothel', '去娼館消遣放鬆')
    return slot('street', '在城內街道閒逛')
  }

  // 傍晚回城過渡（pmOutMin ~ dinnerInMin）：陸續收工往酒館聚攏
  if (nowMin < dinnerInMin) {
    const r = detUnit(`${npcId}@${day}:dusk`)
    if (isBard) {
      return r < 0.62 ? slot('tavern', '準備在酒館開唱晚場') : slot('street', '在暮色街道彈唱')
    }
    if (r < 0.45) return slot('tavern', '早點來酒館佔位等晚飯')
    if (r < 0.75) return slot('street', '剛從郊外回城走在街上')
    if (r < 0.88) return slot('guild', '傍晚順路交完委託')
    if (r < 0.94) return slot('outskirts', '正從郊外收工折返')
    return slot('dungeon', '正從地下城收工折返')
  }

  // 晚飯 6–7 點（dinnerInMin ~ dinnerOutMin）：80% 集中在酒館吃飯喝酒
  if (nowMin < dinnerOutMin) {
    const r = detUnit(`${npcId}@${day}:dinner`)
    if (isBard) {
      if (r < 0.84) return slot('tavern', '晚飯黃金檔在酒館獻唱')
      return slot('street', '在夜市街道彈唱')
    }
    if (r < 0.80) return slot('tavern', '在酒館吃晚飯喝酒')
    if (r < 0.88) return slot('brothel', '傍晚去娼館尋樂')
    if (r < 0.95) return slot('street', '晚間在街上散步')
    return slot('inn', '提早回旅店休息')
  }

  // 夜晚 7–12 點（dinnerOutMin ~ 24:00）：人數平滑遞減，進旅店休息或回房消失，最終酒館只剩 ~10%
  if (nightOwlRoll < staysLateThreshold) {
    return slot('tavern', isBard ? '在夜色酒館彈唱助興' : '留在酒館喝夜酒')
  }
  // 每個會離場的人在 [dinnerOutMin, 23:50] 之間按確定性比例擁有各自的「收工歸寢時間」
  const retireFraction = (nightOwlRoll - staysLateThreshold) / (1 - staysLateThreshold) // [0, 1)
  const nightSpan = Math.max(60, 23 * 60 + 50 - dinnerOutMin)
  const retireMin = dinnerOutMin + Math.round(retireFraction * nightSpan)

  if (nowMin < retireMin) {
    // 還沒到歸寢時間：大部分還在酒館，少數在街道／娼館（吟遊詩人也在街道或酒館傳唱）
    const r = detUnit(`${npcId}@${day}:eveningStay`)
    if (isBard) {
      return r < 0.72 ? slot('tavern', '在夜間酒館傳唱歌謠') : slot('street', '在晚風街道低吟淺唱')
    }
    if (r < 0.76) return slot('tavern', '在酒館喝酒聊天')
    if (r < 0.88) return slot('street', '夜裡在街上吹風')
    return slot('brothel', '夜裡在娼館流連')
  }

  // 到點離場後：一小段緩衝在旅店登記休息，隨後進入房間完全歸寢消失
  const innRestRoll = detUnit(`${npcId}@${day}:innRest`)
  if (innRestRoll < 0.28 && nowMin < retireMin + 55) {
    return slot('inn', '回旅店準備就寢')
  }
  return slot('sleep', '已回房歇息')
}

/** 非冒險者（各身分與職業）的 24 小時活人作息解析 */
function resolveCivilianSchedule(
  npcId: string,
  day: number,
  nowMin: number,
  archetype: ScheduleArchetype,
): NpcScheduleSlot {
  const shift = staggerMinutes(npcId, day, 'civShift', 30)
  const t = ((nowMin + shift) % 1440 + 1440) % 1440
  const h = t / 60
  const r1 = detUnit(`${npcId}@${day}:civA`)
  const r2 = detUnit(`${npcId}@${day}:civB`)
  const slot = (venue: ScheduleVenue, activity: string): NpcScheduleSlot => ({
    archetype,
    venue,
    activity,
    preferredCells: preferredCellsForVenue(venue),
  })

  switch (archetype) {
    case 'slave':
      return slot('follow_master', '貼身侍奉主人')

    case 'prostitute':
      // 娼妓：基本只出現在娼館與城市街道，絕不去郊外／地下城／公會
      if (h >= 2 && h < 8.5) return r1 < 0.18 ? slot('brothel', '在娼館值夜') : slot('sleep', '在閨房歇息')
      if (h < 12) return r1 < 0.55 ? slot('brothel', '在娼館梳妝整理') : slot('street', '在城內街道買胭脂透氣')
      if (h < 17) return r1 < 0.68 ? slot('brothel', '在娼館迎客') : slot('street', '在街道散步採買')
      // 17:00 - 02:00 黃金營業時段
      return r2 < 0.88 ? slot('brothel', '在娼館接客陪酒') : slot('street', '在娼館外街道招徠客人')

    case 'merchant':
      // 商人：基本只出現在商鋪與城市街道，傍晚偶去酒館，夜間歸家
      if (h < 6.5 || h >= 21.5) return slot('sleep', '打烊回家歇息')
      if (h < 8.5) return r1 < 0.55 ? slot('shop', '開鋪清點貨物') : slot('street', '在商街運貨開市')
      if (h < 18) return r1 < 0.68 ? slot('shop', '守在商鋪做買賣') : slot('street', '在城內商街洽談生意')
      if (h < 20.5) {
        if (r2 < 0.42) return slot('shop', '盤點帳本準備打烊')
        if (r2 < 0.78) return slot('street', '傍晚在商街走動')
        return slot('tavern', '收攤後去酒館小酌')
      }
      return slot('sleep', '回家歇息')

    case 'royal':
    case 'noble':
      // 貴族／皇族：基本只出現在城內，且高頻能在娼館找到他們，幾乎絕不出現在郊外與地下城
      if (h >= 1 && h < 8.5) return slot('sleep', '在府邸安寢')
      if (h < 11.5) {
        if (r1 < 0.52) return slot('noble', '在貴族街區晨步巡遊')
        if (r1 < 0.80) return slot('shop', '逛高端珠寶與裁縫坊')
        return slot('temple', '在神殿祈福捐獻')
      }
      if (h < 14) {
        if (r1 < 0.35) return slot('tavern', '在雅間用午膳')
        if (r1 < 0.60) return slot('brothel', '午間在娼館尋歡')
        return slot('noble', '在城內高檔街區巡行')
      }
      if (h < 18) {
        if (r2 < 0.42) return slot('brothel', '午後在娼館享樂')
        if (r2 < 0.74) return slot('noble', '在城內社交會友')
        return slot('shop', '挑選奢華精品')
      }
      // 18:00 - 01:00：娼館與宴飲高峰
      if (h < 23.5) {
        if (r2 < 0.56) return slot('brothel', '夜裡在娼館流連作樂')
        if (r2 < 0.82) return slot('tavern', '在酒館設宴飲酒')
        return slot('noble', '在城中夜遊')
      }
      return r1 < 0.25 ? slot('brothel', '深夜仍留在娼館') : slot('sleep', '乘車回府歇息')

    case 'clergy':
      // 神官／主教：晨禱神殿 -> 白天布道接診 -> 晚禱 -> 清修歸寢
      if (h < 6 || h >= 21) return slot('sleep', '在聖堂靜室歇息')
      if (h < 9.5) return slot('temple', '在神殿主持晨禱')
      if (h < 16.5) return r1 < 0.72 ? slot('temple', '在神殿祈福與照料信徒') : slot('street', '在城街布道行善')
      if (h < 19.5) return slot('temple', '在神殿舉行晚禱')
      return r2 < 0.5 ? slot('temple', '在聖堂點燭靜思') : slot('sleep', '回房靜修')

    case 'child':
      // 孩童：白天廣場與街道玩耍，中午回家吃飯，傍晚 18:30 後乖乖回家睡覺
      if (h < 8 || h >= 18.5) return slot('sleep', '在家中睡覺')
      if (h >= 11.5 && h < 13.5) return r1 < 0.65 ? slot('sleep', '回家吃午飯') : slot('street', '幫家裡跑腿買菜')
      return slot('street', '在廣場與巷弄玩耍')

    case 'guard':
      // 衛兵／巡邏兵／更夫：日夜兩班倒，永遠有人守衛街道與城門
      if (r1 < 0.65) {
        // 白班巡邏（06:00–18:30）
        if (h >= 6 && h < 18.5) return slot('street', '在城門與主街值勤巡邏')
        if (h >= 18.5 && h < 20.5 && r2 < 0.45) return slot('tavern', '下班到酒館喝杯麥酒')
        return slot('sleep', '在兵營換班休息')
      } else {
        // 夜班更夫／守衛（18:00–06:30）
        if (h >= 18 || h < 6.5) return slot('street', '提燈巡視夜間街巷')
        return slot('sleep', '白天在營房補覺')
      }

    case 'artisan':
      // 工匠／鐵匠／裁縫／鍊金師／廚師：白天守工坊、傍晚酒館解乏、夜間早睡
      if (h < 7 || h >= 21.5) return slot('sleep', '收工回家休息')
      if (h >= 12 && h < 13.5) return r1 < 0.65 ? slot('tavern', '午休在酒館吃飯') : slot('street', '出門透氣買料')
      if (h < 18) return r1 < 0.78 ? slot('shop', '在工坊打磨趕工') : slot('street', '出門採買原料')
      return r2 < 0.62 ? slot('tavern', '下工後在酒館喝麥酒') : slot('street', '傍晚散步回家')

    case 'scholar':
      // 學者／書生／學徒法師：魔法坊與神殿研學、酒館清談
      if (h < 8 || h >= 22) return slot('sleep', '回書房歇息')
      if (h < 12) return r1 < 0.60 ? slot('shop', '在魔法與書卷坊研讀') : slot('temple', '在神殿閱覽典籍')
      if (h < 14) return slot('tavern', '在酒館吃飯兼記筆記')
      if (h < 18) return r2 < 0.55 ? slot('street', '在廣場書攤與街區考察') : slot('shop', '在工坊請教學問')
      return r1 < 0.55 ? slot('tavern', '在酒館與人談天論道') : slot('sleep', '回家挑燈讀書')

    case 'performer':
      // 非冒險者街頭藝人／說書人／舞者：白天街道賣藝，晚上酒館黃金檔
      if (h < 9 || h >= 23.5) return slot('sleep', '收攤回房歇息')
      if (h < 17) return r1 < 0.74 ? slot('street', '在城市廣場街道賣藝傳唱') : slot('tavern', '在酒館排練曲目')
      return r2 < 0.80 ? slot('tavern', '在夜間酒館說書獻藝') : slot('street', '在夜市街頭表演')

    case 'outdoorsman':
      // 獵人／農夫／漁夫／水手：清晨出城郊外勞作，午後進城叫賣，早睡早起
      if (h < 5.5 || h >= 20.5) return slot('sleep', '早早回家安睡')
      if (h < 12) return r1 < 0.68 ? slot('outskirts', '清晨在近郊打獵／農作') : slot('street', '一早送貨進城')
      if (h < 17) return r2 < 0.75 ? slot('street', '在集市街道售賣收穫') : slot('shop', '到商鋪交貨換錢')
      return r1 < 0.50 ? slot('tavern', '收工在酒館吃口熱飯') : slot('street', '收拾行具返家')

    case 'underworld':
      // 盜賊／走私客：晝伏夜出，入夜後活躍於街巷、酒館角落與娼館外圍
      if (h >= 3 && h < 14) return r1 < 0.22 ? slot('street', '白日喬裝在街上踩點') : slot('sleep', '藏身暗處補覺')
      if (h < 18) return r2 < 0.65 ? slot('street', '在暗巷與集市觀察動靜') : slot('tavern', '在酒館角落打聽消息')
      // 18:00 - 03:00 夜間活躍高峰
      if (r1 < 0.45) return slot('street', '趁夜色在街巷穿梭接頭')
      if (r1 < 0.78) return slot('tavern', '在酒館陰影裡低聲交易')
      return slot('brothel', '在娼館混跡打探情報')

    case 'traveler':
      // 旅人：白天逛街與商鋪，晚間投宿酒館旅店
      if (h < 7 || h >= 23) return r1 < 0.30 ? slot('inn', '在旅店投宿') : slot('sleep', '在客房歇息')
      if (h < 17.5) return r1 < 0.62 ? slot('street', '在異鄉街道漫遊見聞') : slot('shop', '逛當地商鋪買特產')
      return r2 < 0.65 ? slot('tavern', '在酒館聽各地傳聞') : slot('inn', '回旅店休息')

    case 'commoner':
    default:
      // 一般平民百姓：早市采買 -> 午飯 -> 午後街坊串門 -> 傍晚歸家
      if (h < 6.5 || h >= 21.5) return slot('sleep', '熄燈在家安歇')
      if (h < 11.5) return r1 < 0.72 ? slot('street', '逛早市與料理日常') : slot('shop', '在商鋪採買日用品')
      if (h < 13.5) return r2 < 0.40 ? slot('tavern', '在外頭吃頓便飯') : slot('street', '午間在街坊走動')
      if (h < 17.5) {
        if (r1 < 0.72) return slot('street', '午後在廣場街巷忙活')
        if (r1 < 0.90) return slot('shop', '逛市集商鋪')
        return slot('outskirts', '去城郊採點野菜柴火')
      }
      if (h < 20) return r2 < 0.42 ? slot('tavern', '傍晚在酒館聊天吃飯') : slot('street', '晚飯前後在街頭乘涼')
      return slot('sleep', '各自回家歇息')
  }
}

/** 日程可能變更的當日分鐘。平民所有閾值均為半小時，統一列舉並扣除錯峰；
 * 冒險者列出每個錯峰閾值與退場緩衝。同小隊冒險者共用組別鍵以便結伴進出近郊。多列不會改變日程，只會多一次檢查。 */
export function npcScheduleBoundaryMinutes(rec: Pick<NpcRecord, 'id' | 'kind' | 'class' | 'tags' | 'occupation' | 'group'>, day: number): number[] {
  const archetype = classifyScheduleArchetype(rec)
  if (archetype !== 'adventurer' && archetype !== 'bard') {
    const shift = staggerMinutes(rec.id, day, 'civShift', 30)
    return Array.from({ length: 48 }, (_, i) => ((i * 30 - shift) % 1440 + 1440) % 1440).sort((a, b) => a - b)
  }
  const id = rec.group ?? rec.id
  const dinnerOut = 19 * 60 + 15 + staggerMinutes(id, day, 'dinOut', 20)
  const threshold = archetype === 'bard' ? 0.18 : 0.10
  const roll = detUnit(`${id}@${day}:nightOwl`)
  const retire = dinnerOut + Math.round(((roll - threshold) / (1 - threshold)) * Math.max(60, 23 * 60 + 50 - dinnerOut))
  return [...new Set([
    0, 6 * 60 + 20 + staggerMinutes(id, day, 'wake', 45),
    8 * 60 + 30 + staggerMinutes(id, day, 'guildIn', 25),
    10 * 60 + 5 + staggerMinutes(id, day, 'guildOut', 30),
    11 * 60 + 55 + staggerMinutes(id, day, 'noonIn', 25),
    14 * 60 + staggerMinutes(id, day, 'pmIn', 25),
    17 * 60 + 25 + staggerMinutes(id, day, 'pmOut', 25),
    18 * 60 + staggerMinutes(id, day, 'dinIn', 20), dinnerOut, retire, retire + 55,
  ].filter((n) => n >= 0 && n < 1440))].sort((a, b) => a - b)
}

/** 計算嚴格位於 (startAbsMin, endAbsMin] 之間的日程邊界絕對分鐘，避免單分鐘推進分配整日陣列。 */
export function npcScheduleBoundariesBetween(
  rec: Pick<NpcRecord, 'id' | 'kind' | 'class' | 'tags' | 'occupation' | 'group'>,
  startAbsMin: number,
  endAbsMin: number,
): number[] {
  if (endAbsMin <= startAbsMin) return []
  const out: number[] = []
  const archetype = classifyScheduleArchetype(rec)
  const firstDay = Math.floor(startAbsMin / 1440)
  const lastDay = Math.floor(endAbsMin / 1440)
  for (let day = firstDay; day <= lastDay; day++) {
    const base = day * 1440
    const lo = Math.max(0, Math.floor(startAbsMin - base) + 1)
    const hi = Math.min(1439, Math.floor(endAbsMin - base))
    if (lo > hi) continue
    if (archetype !== 'adventurer' && archetype !== 'bard') {
      const shift = staggerMinutes(rec.id, day, 'civShift', 30)
      const offset = ((-shift) % 30 + 30) % 30
      if (lo === 0 && offset !== 0) out.push(base)
      let m = lo + ((offset - (lo % 30) + 30) % 30)
      while (m <= hi) {
        out.push(base + m)
        m += 30
      }
    } else {
      for (const m of npcScheduleBoundaryMinutes(rec, day)) {
        if (m >= lo && m <= hi) out.push(base + m)
      }
    }
  }
  return out
}

export interface ShopkeeperPhase {
  mode: 'in_shop' | 'city_stroll'
  activity: string
  strollIndex: number
}

/**
 * 店主／功能建築駐守商人專屬 24 小時作息：
 * - 大多數時間（全天約 89.6%、日間營業時段約 80%）穩守在自己的店面建築內，絕不擅離；
 * - 少部分時間（每日 12:30–19:30 之間錯峰安排 1 段 150 分鐘的空閒時段）在所屬城市內的街道逛街透氣；
 * - 絕對不會離開自己的城市（絕不赴郊外、地下城或跨城）。
 */
export function resolveShopkeeperPhase(
  npcId: string,
  day: number,
  time: Pick<GameTime, 'hour' | 'minute'>,
): ShopkeeperPhase {
  const nowMin = minuteOfDay(time)
  // 逛街窗口起點錯峰分佈於 12:30 (750) ～ 17:00 (1020)，持續 150 分鐘（2.5 小時）
  const strollStart = 12 * 60 + 30 + Math.floor(detUnit(`${npcId}@${day}:shopkeeper_stroll_start`) * 270)
  const strollEnd = strollStart + 150
  const strollIndex = hashString(`${npcId}@${day}:shopkeeper_stroll_block`)
  if (nowMin >= strollStart && nowMin < strollEnd) {
    const act = detUnit(`${npcId}@${day}:shopkeeper_stroll_act`) < 0.55
      ? '趁閒暇在城內商街逛街透氣'
      : '在同城街道散步採買日用品'
    return { mode: 'city_stroll', activity: act, strollIndex }
  }
  const shopAct = nowMin < 8 * 60
    ? '在店內開門備貨理帳'
    : nowMin < 18 * 60
      ? '守在店內照看生意迎客'
      : '在店內盤點帳本與貨物'
  return { mode: 'in_shop', activity: shopAct, strollIndex }
}

/** 計算指定 NPC 在當前遊戲時間的完整行動日程 */
export function resolveNpcSchedule(
  rec: Pick<NpcRecord, 'id' | 'kind' | 'class' | 'tags' | 'occupation' | 'group' | 'keeper' | 'facilityStaff'>,
  time: Pick<GameTime, 'day' | 'hour' | 'minute'>,
): NpcScheduleSlot {
  if (rec.keeper || rec.facilityStaff || /^(keeper|clerk|staff)_/.test(rec.id)) {
    const phase = resolveShopkeeperPhase(rec.id, time.day, time)
    const venue: ScheduleVenue = phase.mode === 'city_stroll' ? 'street' : 'shop'
    return {
      archetype: 'merchant',
      venue,
      activity: phase.activity,
      preferredCells: preferredCellsForVenue(venue),
    }
  }
  const archetype = classifyScheduleArchetype(rec)
  const day = time.day
  const nowMin = minuteOfDay(time)
  if (archetype === 'adventurer' || archetype === 'bard') {
    return resolveAdventurerSchedule(rec.group ?? rec.id, day, nowMin, archetype === 'bard')
  }
  return resolveCivilianSchedule(rec.id, day, nowMin, archetype)
}

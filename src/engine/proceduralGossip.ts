// 《白鸛月報》程序化無限奇聞、荒誕廣告與動態跨期連續劇合成引擎（> 500,000 種 Elona 式搞笑組合）
// 嚴格零循環依賴鐵律：本模組嚴禁 import state.ts 或 worldEvents.ts！

import { SEASON_META } from './calendar'
import {
  enemies,
  findLocation,
  geography,
  itemRules,
  landmarksIn,
  npcs as namedNpcs,
  wildEncounters,
  type ItemDef,
  type Location,
} from './data'
import { hashString, npcRecord } from './npcs'
import { Rng } from './rng'
import { shopTitle, type NamedShop } from './shopNames'
import { locationOpen } from './storyFlags'
import type { GameState, NpcRecord } from './types'
import type { PlayerAnticRecord, WorldEventSeason, WorldMajorEvent } from './worldNewsTypes'

// ---- 對外介面型別 ----

export type FluffGrammarKind =
  | 'magic_alchemy'
  | 'market_dispute'
  | 'beast_nuisance'
  | 'tavern_boast'
  | 'noble_obsession'
  | 'seasonal_embarrassment'

export interface ProceduralFluffContext {
  season: WorldEventSeason
  absMonth?: number
  issueNo?: number
  excludeTownIds?: Set<string>
  excludeGrammarKeys?: Set<string>
  activeEvents?: WorldMajorEvent[]
}

export interface SynthesizedFluff {
  grammarKey: FluffGrammarKind
  tag: string
  headline: string
  body: string
  rumor: string
  locationId: string
  locationName: string
}

export interface ProceduralClassifiedContext {
  season: WorldEventSeason
  preferKind?: 'classified' | 'letter'
  excludeTownIds?: Set<string>
}

export interface SynthesizedClassified {
  kind: 'classified' | 'letter'
  tag: string
  headline: string
  body: string
  rumor: string
  locationId: string
  locationName: string
}

export interface DynamicSerialDrama {
  seriesId: string
  seriesTitle: string
  townId: string
  townName: string
  npcName: string
  episodes: { title: string; body: string; rumor: string }[]
}

// ---- 真實世界語料實時採樣器 ----

interface WorldSample {
  loc: Location
  town: string
  landmark: string
  shop: string
  tavern: string
  actor: string
  npc: string
  npc2: string
  food: string
  item: string
  gear: string
  monster: string
  seasonName: string
  monthName: string
}

const PROCEDURAL_ARCHETYPES: readonly string[] = [
  '醉醺醺的矮人鐵匠',
  '迷糊的見習法師',
  '自命不凡的吟遊詩人',
  '潔癖嚴重的精靈游俠',
  '精打細算的貓魅族攤主',
  '熱心過頭的見習修女',
  '熬夜爆肝的煉金學徒',
  '值夜班的城門老衛兵',
  '一絲不苟的貴族管家',
  '剛退役的重甲騎士',
  '神神叨叨的流浪占卜師',
  '愛湊熱鬧的半身人廚師',
  '固執己見的矮人礦工',
  '偷懶打盹的公會執事',
  '嘴毒心軟的裁縫鋪學徒',
  '視力欠佳的老藥草師',
  '口音古怪的跑商車夫',
  '熱愛發明的鐘錶匠',
  '記性極差的書院抄經員',
  '滿嘴行話的古董鑑寶師',
  '自稱劍聖的退役傭兵',
  '脾氣暴躁的碼頭老漁夫',
  '愛吹牛皮的獵戶大叔',
  '膽小如鼠的魔導技師',
  '毛手毛腳的兔人郵差',
  '嗜辣如命的角族廚娘',
  '愛看熱鬧的茶樓小二',
  '深居簡出的古怪學者',
  '滿街竄的見習冒險者',
  '愛講冷笑話的巡夜更夫',
  '嫌棄客人的花店老闆娘',
  '自帶算盤的錢莊帳房',
  '懷才不遇的戲班龍套',
  '怕黑的見習聖騎士',
  '愛囤雜貨的倉房管事',
  '愛跟動物吵架的馬夫',
]

const FALLBACK_NPC_NAMES: readonly string[] = [
  '老巴倫', '霍克大叔', '梅莉大嬸', '小湯姆', '格林師傅', '莎拉小姐',
  '布魯克', '奧莉薇', '老羅德', '克萊爾', '托比', '莫里斯',
]

const SAFE_ADULT_TAGS = new Set(['adult', 'lewd', 'bdsm', 'slave', 'erotic', 'nsfw'])

function isSafeNewspaperItem(it: ItemDef): boolean {
  if (it.charm_min && it.charm_min > 0) return false
  if (it.tags?.some((t) => SAFE_ADULT_TAGS.has(t))) return false
  return true
}

function getSafeItemsByCategory(cat: ItemDef['category']): ItemDef[] {
  return itemRules.items.filter((i) => i.category === cat && isSafeNewspaperItem(i))
}

function openSettlementsForGossip(state: GameState): Location[] {
  const list = geography.locations.filter(
    (l) => l.type !== 'dungeon' && l.id !== 'novice_village' && locationOpen(state, l.id),
  )
  if (list.length) return list
  return geography.locations.filter((l) => l.type !== 'dungeon')
}

function pickAliveNpcNames(state: GameState, locId: string): string[] {
  const partyIds = new Set(state.party.map((m) => m.id))
  const captiveIds = new Set(state.captives?.npcs ?? [])
  const day = state.time.day
  const seen = new Set<string>()
  const names: string[] = []

  const consider = (rec: NpcRecord | undefined) => {
    if (!rec || seen.has(rec.id)) return
    if (rec.dead || partyIds.has(rec.id) || captiveIds.has(rec.id)) return
    if (rec.awayUntilDay && day <= rec.awayUntilDay) return
    if (rec.tags?.includes('slave') && !rec.stationed && !rec.keeper) return
    const inTown = rec.location === locId
      || state.rosters?.[locId]?.members.includes(rec.id)
      || rec.fixed?.area.startsWith(`${locId}/`)
      || rec.stationAnchor?.area.startsWith(`${locId}/`)
      || rec.haunts?.some((h) => h.location === locId && h.zone !== 'dungeon')
    if (!inTown) return
    seen.add(rec.id)
    names.push(rec.name)
  }

  for (const id of state.rosters?.[locId]?.members ?? []) consider(npcRecord(state, id))
  for (const rec of Object.values(state.npcs ?? {})) consider(rec)
  for (const def of namedNpcs) {
    if (def.location === locId && !def.adult) consider(npcRecord(state, def.id))
  }
  return names
}

function pickLowTierMonster(loc: Location, rng: Rng): string {
  const wild = wildEncounters(loc.region)
  const regionPool: string[] = []
  for (const group of wild) {
    for (const [id] of group) {
      const e = enemies[id]
      if (e && e.level <= 6 && !regionPool.includes(e.name)) regionPool.push(e.name)
    }
  }
  if (regionPool.length && rng.chance(0.7)) return rng.pick(regionPool)
  const globalPool = Object.values(enemies)
    .filter((e) => e.level <= 5 && e.kind !== 'undead')
    .map((e) => e.name)
  if (globalPool.length) return rng.pick(globalPool)
  return rng.pick(['史萊姆', '哥布林', '巨鼠', '野狼', '野豬'])
}

function sampleWorldForTown(
  state: GameState,
  loc: Location,
  season: WorldEventSeason,
  rng: Rng,
): WorldSample {
  const lms = landmarksIn(loc.id).filter((l) => !l.open?.adult && !l.at.area.startsWith('sm/'))
  const landmark = lms.length ? rng.pick(lms).name : `${loc.name}中央廣場`
  const shopKinds: NamedShop[] = ['tavern', 'general', 'smithy', 'inn', 'tailor', 'magic', 'jeweler']
  const shop = shopTitle(loc.id, rng.pick(shopKinds)).name
  const tavern = shopTitle(loc.id, 'tavern').name

  const liveNames = pickAliveNpcNames(state, loc.id)
  const npc = liveNames.length ? rng.pick(liveNames) : rng.pick(FALLBACK_NPC_NAMES)
  const otherLive = liveNames.filter((n) => n !== npc)
  const npc2 = otherLive.length
    ? rng.pick(otherLive)
    : rng.pick(FALLBACK_NPC_NAMES.filter((n) => n !== npc))
  // 55% 用真實活人 NPC，45% 用程序化種族職業角色，兼顧代入感與豐富度
  const actor = liveNames.length > 0 && rng.chance(0.55)
    ? `${loc.name}居民「${npc}」`
    : `一名${rng.pick(PROCEDURAL_ARCHETYPES)}`

  const foods = getSafeItemsByCategory('food')
  const materials = getSafeItemsByCategory('material')
  const equipments = getSafeItemsByCategory('equipment')
  const consumables = getSafeItemsByCategory('consumable')

  const food = foods.length ? rng.pick(foods).name : '黑麵包'
  const itemPool = [...materials, ...consumables]
  const item = itemPool.length ? rng.pick(itemPool).name : '藥草'
  const gear = equipments.length ? rng.pick(equipments).name : '鐵製長劍'
  const monster = pickLowTierMonster(loc, rng)

  return {
    loc,
    town: loc.name,
    landmark,
    shop,
    tavern,
    actor,
    npc,
    npc2,
    food,
    item,
    gear,
    monster,
    seasonName: SEASON_META[season].name,
    monthName: SEASON_META[season].monthName,
  }
}

function pickSettlement(state: GameState, rng: Rng, exclude?: Set<string>): Location {
  const all = openSettlementsForGossip(state)
  const filtered = exclude?.size ? all.filter((l) => !exclude.has(l.id)) : all
  const pool = filtered.length ? filtered : all
  const visited = new Set([state.location, ...(state.visitedTowns ?? [])])
  const weighted = pool.map((loc) => ({ loc, w: visited.has(loc.id) ? 2.6 : 1 }))
  const total = weighted.reduce((s, x) => s + x.w, 0)
  let r = rng.next() * total
  for (const x of weighted) {
    r -= x.w
    if (r <= 0) return x.loc
  }
  return pool[0]!
}

function clampShortRumor(text: string, maxLen = 16): string {
  const clean = text.replace(/[「」『』【】\s]+/g, '').trim()
  if (clean.length <= maxLen) return clean
  return clean.slice(0, maxLen)
}

function fillSample(tpl: string, s: WorldSample, extra?: Record<string, string>): string {
  let out = tpl
    .split('{town}').join(s.town)
    .split('{landmark}').join(s.landmark)
    .split('{shop}').join(s.shop)
    .split('{tavern}').join(s.tavern)
    .split('{actor}').join(s.actor)
    .split('{npc}').join(s.npc)
    .split('{npc2}').join(s.npc2)
    .split('{food}').join(s.food)
    .split('{item}').join(s.item)
    .split('{gear}').join(s.gear)
    .split('{monster}').join(s.monster)
    .split('{season}').join(s.seasonName)
    .split('{month}').join(s.monthName)
  if (extra) {
    for (const [k, v] of Object.entries(extra)) {
      out = out.split(`{${k}}`).join(v)
    }
  }
  return out
}

// ---- 一、六維積木語法合成器（synthesizeProceduralFluff） ----

interface CauseBrick {
  tag: string
  headline: string
  lead: string
  rumor: string
}

const CAUSES_BY_GRAMMAR: Record<Exclude<FluffGrammarKind, 'seasonal_embarrassment'>, readonly CauseBrick[]> = {
  magic_alchemy: [
    {
      tag: '魔法烏龍',
      headline: '{town}離譜法術事故：試圖給「{food}」施放保鮮術反造出反重力飛餅',
      lead: '昨日清晨，{actor}在{landmark}旁突發奇想，試圖以自創節省魔力咒文替一盤「{food}」加熱保鮮，卻因手抖唸反了兩個音節。',
      rumor: '{town}施法保鮮把{food}送上天',
    },
    {
      tag: '煉金翻車',
      headline: '{shop}後院炸出七彩濃霧：竟是用「{item}」提煉省力洗碗水失敗',
      lead: '據{town}街坊目擊，{actor}為了偷懶少刷三個鍋，竟在{shop}後門將三份「{item}」倒進滾燙的銅鍋裡強行催火煉製萬能清潔劑。',
      rumor: '{shop}煉洗碗水炸出七彩濃霧',
    },
    {
      tag: '魔法烏龍',
      headline: '{town}傳送微調走鐘：{actor}想瞬移買「{food}」結果只傳走左腳靴子',
      lead: '{actor}嫌走去{shop}買「{food}」太遠，決定在{landmark}台階上現畫廉價短距傳送陣，豈料粉筆畫漏了最後一道收尾符文。',
      rumor: '{town}傳送買菜結果靴子先到了',
    },
    {
      tag: '煉金翻車',
      headline: '山寨提神藥水釀奇景：{town}半條街貓狗喝到殘渣後原地學人排隊',
      lead: '{actor}自稱研發出以「{item}」為基底的終極熬夜秘藥，昨日在{shop}外免費試喝推廣，不料藥瓶滑手摔碎在青石溝渠裡。',
      rumor: '{town}提神藥水外洩貓狗排起長隊',
    },
    {
      tag: '魔法烏龍',
      headline: '附魔失誤名場面：「{gear}」被意外賦予了嫌棄主人步法的碎念靈智',
      lead: '昨日午時，{actor}在{shop}試圖替一件「{gear}」鍍上微弱幸運光澤，卻因打噴嚏把一段戲劇台詞捲軸燒進了法陣裡。',
      rumor: '{town}有人把{gear}附魔成話癆',
    },
    {
      tag: '煉金翻車',
      headline: '{town}除臭噴霧慘遭魔改：一噴下去全巷飄滿烤「{food}」的誘人香氣',
      lead: '為了清除地窖潮氣，{actor}拿「{item}」與過期香料在{landmark}附近調和魔力薰香，結果剛拔開木塞就冒出刺眼金煙。',
      rumor: '{town}除臭噴霧反而噴出滿街菜香',
    },
  ],
  market_dispute: [
    {
      tag: '市井奇聞',
      headline: '{shop}爆出世紀砍價戰：為爭三枚銅幣差價竟當場推演出高階複利',
      lead: '昨日早市，{actor}在{shop}相中一批「{item}」，與掌櫃就抹零規則僵持不下，情急之下乾脆在青石地上拿木炭畫起財務曲線。',
      rumor: '{shop}砍價砍出三枚銅幣世紀辯論',
    },
    {
      tag: '街巷軼事',
      headline: '{town}集市驚現「正宗吃法」派系之爭，兩撥食客為一碗「{food}」險些互丟木勺',
      lead: '本是一場尋常午餐，卻因{actor}在{tavern}門口大聲評點「{food}」該沾醬還是直接咬，瞬間引爆半條街吃貨的派系對立。',
      rumor: '{town}食客為{food}吃法差點決裂',
    },
    {
      tag: '商市奇觀',
      headline: '{town}二手攤真偽羅生門：一塊陳年「{food}」被誤當成上古鈍器高價競拍',
      lead: '{actor}清理行囊時順手把一包放了半月的「{food}」與「{gear}」擺在一起出清，未料路過收藏家看走了眼，硬說那是失傳矮人戰錘。',
      rumor: '{town}陳年{food}被當古董搶拍',
    },
    {
      tag: '街巷軼事',
      headline: '排隊秩序大崩壞：{actor}在{landmark}前用稻草人佔位引發全巷效仿',
      lead: '因聽聞{shop}將限量供應特價「{item}」，{actor}天未亮便搬來一尊戴草帽的稻草人排在隊首，自己則躲進茶棚補眠。',
      rumor: '{town}有人拿稻草人排隊買特價貨',
    },
    {
      tag: '市井奇聞',
      headline: '{town}稱重天平風波：兩名買家堅持要先把鞋子脫掉才肯結帳',
      lead: '{actor}懷疑{shop}的銅秤偏心，遂在眾目睽睽下把隨身的「{gear}」壓在秤盤另一頭做反驗證，場面一時極其學術。',
      rumor: '{shop}買菜驗秤竟驗出學術風波',
    },
    {
      tag: '商市奇觀',
      headline: '{town}招牌拼字烏龍：「特供{food}」寫成「特供{monster}」反把冒險者全引來',
      lead: '{shop}昨日請{actor}代筆重繪門前木匾，無奈對方墨水太濃又邊寫邊打瞌睡，把好端端的促銷招牌寫成了驚悚狩獵公告。',
      rumor: '{shop}招牌寫錯字反引來大批勇者',
    },
  ],
  beast_nuisance: [
    {
      tag: '市井奇聞',
      headline: '{town}街角驚現成精「{monster}」：不傷人只搶路人手裡的「{food}」',
      lead: '昨日晌午，一隻眼神格外聰明的幼年「{monster}」大搖大擺溜進{town}，繞過城門哨卡直奔{landmark}前的點心攤。',
      rumor: '{town}鬧市闖進專搶{food}的{monster}',
    },
    {
      tag: '郊野軼事',
      headline: '{actor}誤把幼年「{monster}」當成名種看門犬養了七天，直到牠咬彎鐵門',
      lead: '心腸極軟的{actor}日前在{town}郊外拾獲一隻圓滾滾的小東西，每日拿溫熱的「{food}」與「{item}」細心伺候，甚至替牠縫了紅圍巾。',
      rumor: '{town}有人拿{monster}當看門狗養',
    },
    {
      tag: '市井奇聞',
      headline: '{landmark}大鐘離奇罷工：查明係一窩肥雀拿「{item}」把齒輪縫塞成了糧倉',
      lead: '連日來{town}早市總是莫名延遲半刻鐘，{actor}受託爬上{landmark}頂端檢修，一掀開機匣便與七隻胖得飛不動的麻雀四目相對。',
      rumor: '{landmark}大鐘被肥雀塞成私人糧倉',
    },
    {
      tag: '街巷軼事',
      headline: '{shop}門前爆發跨物種對峙：一頭固執大鵝憑眼神逼退三名手持「{gear}」的新人',
      lead: '一隻常年混跡{town}水溝的大白鵝昨日突然霸佔了{shop}門檻，{actor}原想好言相勸，卻被一記凌厲翅膀拍飛了草帽。',
      rumor: '{town}大白鵝單挑逼退三名新人',
    },
    {
      tag: '郊野軼事',
      headline: '商隊老馬獨自進城逛「{tavern}」，熟門熟路點頭討要半桶溫麥酒與「{food}」',
      lead: '當{actor}還在{town}城門外跟關稅書記扯皮時，他那匹駕齡十年的老夥計早已自行掙開韁繩，昂首闊步推開了{tavern}的大門。',
      rumor: '{town}老馬丟下主人自己進酒館蹭喝',
    },
    {
      tag: '市井奇聞',
      headline: '一隻溜進{town}的「{monster}」吞了「{item}」後狂打嗝，竟吐出一串陳年假幣',
      lead: '昨夜巡街時，{actor}在{landmark}暗巷撞見一隻正扶牆乾嘔的「{monster}」，本以為要爆發惡戰，豈料對方含淚吐出一堆亮閃閃的破爛。',
      rumor: '{town}暗巷{monster}吃壞肚子原地吐贓',
    },
  ],
  tavern_boast: [
    {
      tag: '酒館風波',
      headline: '{tavern}吹牛翻車現場：號稱單手放倒十隻「{monster}」，卻被酒館胖貓嚇跳上桌',
      lead: '昨夜三巡過後，{actor}在{tavern}拍案豪言自己曾僅憑一件「{gear}」橫掃荒野，吹得周圍新人一愣一愣，正要示範絕招之際。',
      rumor: '{tavern}猛漢吹牛反被胖貓嚇上桌',
    },
    {
      tag: '酒館風波',
      headline: '豪賭「一口悶整鍋特辣{food}」翻車：{actor}噴火瞬間點燃了酒館價目牌',
      lead: '為了在{town}酒友面前贏下十枚白鸛賭注，{actor}在{tavern}挑戰連吞三大碗雙倍魔鬼椒「{food}」，剛吃第二口便雙眼放空。',
      rumor: '{tavern}有人吃特辣{food}差點噴火',
    },
    {
      tag: '酒館風波',
      headline: '{tavern}酒客破天荒集資二十白鸛，只求駐唱高手「今晚安靜吃{food}別開嗓」',
      lead: '{actor}自認嗓音宛如天籟，昨夜在{tavern}硬是拿「{gear}」當節拍器連唱四十段即興史詩，震得樑上灰塵簌簌落下。',
      rumor: '{tavern}眾客籌錢求歌神別再開嗓',
    },
    {
      tag: '酒館風波',
      headline: '傳奇倒楣蛋誕生：{actor}在{tavern}連擲八把一點，骰子最後自愧裂成兩半',
      lead: '本想靠擲骰贏回買「{item}」的本錢，{actor}昨夜在{tavern}角落開局，不料運氣黑到連隔壁桌的蠟燭都莫名熄了兩根。',
      rumor: '{tavern}賭徒連擲八把一點把骰子震裂',
    },
    {
      tag: '酒館風波',
      headline: '醉漢揚言要教「{monster}」寫字，扛著空酒桶出城五步便栽進花壇',
      lead: '{actor}在{tavern}喝了半壇陳釀後豪情萬丈，高舉著一塊「{food}」宣稱要去{town}郊外感化魔物，結果連門檻都沒跨過去。',
      rumor: '{town}醉漢揚言感化{monster}結果栽花壇',
    },
    {
      tag: '酒館風波',
      headline: '「我這把{gear}削鐵如泥！」試刀現場卻把酒館最結實的陳年「{food}」磕崩了口',
      lead: '為向{tavern}滿座賓客炫耀剛淘來的「{gear}」，{actor}自信滿滿揮刃劈向桌上一塊風乾「{food}」，清脆的金屬崩響響徹全場。',
      rumor: '{tavern}炫耀神兵反被硬{food}磕崩刃',
    },
  ],
  noble_obsession: [
    {
      tag: '名流怪癖',
      headline: '{town}貴族沙龍新風尚：花重金請人評鑑「{food}」擺盤是否符合星象對稱',
      lead: '近日{actor}在{landmark}旁舉辦高雅品鑑會，堅稱只有用銀尺量過邊角的「{food}」配得上尊貴身分，把主廚逼得差點現場辭職。',
      rumor: '{town}雅士拿銀尺量{food}引爆笑話',
    },
    {
      tag: '學術奇譚',
      headline: '古怪學者蹲點{landmark}統計「{monster}」打哈欠頻率，卻先把自己催眠了',
      lead: '為撰寫曠世論文《論{town}周邊生態節律》，{actor}攜帶三份「{item}」與厚重筆記本在城外潛伏半日，誓言要記錄歷史性一刻。',
      rumor: '{town}學者考察{monster}反先睡著',
    },
    {
      tag: '名流怪癖',
      headline: '{actor}斥巨資給愛馬訂製全套絲絨斗篷，結果馬兒嫌太癢一腳踹飛馬廄門',
      lead: '受某本過期時尚畫冊啟發，{actor}昨日在{shop}一口氣掃光半櫃「{item}」，執意要將自家坐騎打扮成全{town}最閃亮的焦點。',
      rumor: '{town}老爺給馬穿披風反被踹飛門',
    },
    {
      tag: '學術奇譚',
      headline: '「此乃前衛大地藝術！」一塊滾進{town}後巷的怪石因學者死命攔阻至今沒人敢砸',
      lead: '昨日山坡滾落一塊長相酷似發呆青蛙的巨石堵住通往{shop}的捷徑，正當城工掄錘時，{actor}突然張開雙臂撲上石面痛哭讚嘆。',
      rumor: '{town}堵路怪石被誇成藝術沒人敢搬',
    },
    {
      tag: '名流怪癖',
      headline: '{town}上流圈突興「懷舊苦行體驗」：豪紳花十倍高價只為排隊啃冷「{food}」',
      lead: '{actor}宣稱唯有體驗基層旅人生活方能陶冶情操，昨午帶著四名撐傘隨從光臨{tavern}，鄭重其事點了一盤最便宜的「{food}」。',
      rumor: '{town}豪紳帶隨從排隊體驗啃冷{food}',
    },
    {
      tag: '學術奇譚',
      headline: '發明家在{landmark}試飛「發條傘翼」，滑翔三步便精準降落進「{food}」菜筐',
      lead: '宣稱要徹底取代馬車的{actor}用「{item}」與舊披風拼出一對巨翅，昨晨在{town}眾目睽睽下從{landmark}石階縱身一躍。',
      rumor: '{town}發明家試飛傘翼精準砸進菜筐',
    },
  ],
}

const SEASONAL_CAUSES: Record<WorldEventSeason, readonly CauseBrick[]> = {
  spring: [
    {
      tag: '春日軼事',
      headline: '花粉季社死現場：火系學徒在{landmark}連打七個噴嚏差點烤熟城門旗幟',
      lead: '時值{season}百花齊放，過敏體質的{actor}在{town}剛走出{shop}便迎面撞上一陣楊絮，鼻尖猛地竄出七道金紅火星。',
      rumor: '{town}法師花粉過敏差點點燃城門',
    },
    {
      tag: '春日軼事',
      headline: '{season}春泥深過腳踝：{actor}踩丟靴子後索性在{landmark}旁原地擺起泥雕攤',
      lead: '昨夜一場春雨把{town}通往{shop}的土路泡成了天然沼澤，急著去買「{food}」的{actor}剛邁出第三步便連人帶鞋陷了進去。',
      rumor: '{town}春泥吞鞋苦主乾脆原地捏泥雕',
    },
    {
      tag: '春日軼事',
      headline: '春睏來襲擋不住：守門衛兵站著睡著，竟把一頭路過「{monster}」當成繳稅商旅放行',
      lead: '暖洋洋的{season}午後催人欲睡，{actor}靠在{landmark}柱邊點頭如搗蒜，稀裡糊塗對著一團毛茸茸影子蓋下了入城通關印。',
      rumor: '{town}春日打盹竟給{monster}蓋了入城章',
    },
    {
      tag: '春日軼事',
      headline: '{town}踏青大烏龍：誤將發芽「{item}」當成嫩野菜炒了一大鍋，全隊吃完嘴唇發藍',
      lead: '趁著{season}草長鶯飛，{actor}興沖沖邀約街坊赴郊外採青，結果把一筐外形相似的「{item}」全切進了野餐「{food}」鍋裡。',
      rumor: '{town}踏青炒錯{item}眾人嘴唇全發藍',
    },
    {
      tag: '春日軼事',
      headline: '春季換毛災難：兩隻巨型牧羊犬在{shop}門口甩毛，整條街下起三分鐘「白雪」',
      lead: '{season}氣溫驟暖，{actor}熱心替商隊愛犬在{landmark}前梳毛，不料一陣穿堂春風捲過，絨毛瞬間糊滿了路人的「{food}」。',
      rumor: '{town}春風捲狗毛糊了半條街行人',
    },
    {
      tag: '春日軼事',
      headline: '野花編冠惹大禍：{actor}頭戴鮮花逛{town}，身後竟跟了整整兩百隻採蜜工蜂',
      lead: '為了迎接{season}慶典，{actor}用沾滿花蜜的野花與「{item}」紮了一頂華麗花環戴在頭上，大步流星走過{shop}。',
      rumor: '{town}有人戴花環逛街引來兩百隻蜜蜂',
    },
  ],
  summer: [
    {
      tag: '盛夏奇聞',
      headline: '{season}酷暑創紀錄：{shop}掌櫃直接在青石台階煎蛋配「{food}」，排隊堵死半條街',
      lead: '{town}連日烈日炙烤，{actor}在{shop}門口不小心摔破一籃禽蛋，驚見蛋液三息之內滋滋成型，當即掏出鹽罐開張營業。',
      rumor: '{town}熱到青石板能直接煎蛋賣',
    },
    {
      tag: '盛夏奇聞',
      headline: '高溫融化現場：重甲戰士把「{gear}」曬得滾燙，穿上去那一刻在{landmark}跳起踢踏舞',
      lead: '{season}正午日頭毒辣，{actor}隨手把「{gear}」晾在{town}石牆上曬除霉味，半個時辰後沒試溫度就一把套在了身上。',
      rumor: '{town}鐵甲曬太燙戰士原地跳踢踏舞',
    },
    {
      tag: '盛夏奇聞',
      headline: '防暑偏方翻車：{actor}頭頂冰涼「{item}」走進{tavern}，融水順鼻尖滴成小型瀑布',
      lead: '為了抵抗{season}悶熱，{actor}在帽簷裡塞滿冰鎮「{item}」進城辦事，未料剛走進{tavern}談生意便開始當眾「流淚不止」。',
      rumor: '{town}防暑帽融水害苦主當眾噴泉',
    },
    {
      tag: '盛夏奇聞',
      headline: '{season}午後雷陣雨太急：{actor}撐著「{gear}」當雨傘衝刺，差點引來天雷圍觀',
      lead: '昨日未時{town}烏雲壓頂，沒帶斗篷的{actor}在{landmark}前急中生智舉起金屬「{gear}」遮雨，嚇得整條街法師集體臥倒。',
      rumor: '{town}暴雨有人舉鐵器當傘嚇趴法師',
    },
    {
      tag: '盛夏奇聞',
      headline: '消暑西瓜滾坡案：三顆大瓜衝破草繩，沿{town}斜坡一路連撞翻四個「{food}」攤',
      lead: '{season}瓜果大熟，{actor}拉著滿車冰甜西瓜趕往{shop}叫賣，豈料進城轉角車軸一聲脆響，整車巨瓜化作綠色保齡球。',
      rumor: '{town}西瓜斷繩滾下坡把集市撞成球道',
    },
    {
      tag: '盛夏奇聞',
      headline: '蚊蟲驅散過頭：{actor}在{tavern}點燃三倍劑量驅蚊「{item}」，把酒客連同蚊子一併燻出門',
      lead: '受夠了{season}夏夜蚊鳴，{actor}在{tavern}牆角豪氣點燃一大把秘製「{item}」，濃煙十秒內瀰漫大廳，效果確實立竿見影。',
      rumor: '{tavern}驅蚊煙太猛連酒客一起燻跑了',
    },
  ],
  autumn: [
    {
      tag: '金秋軼事',
      headline: '{town}豐收大南瓜失控滾坡，一路精準停進{shop}門檻嚇呆結帳掌櫃',
      lead: '逢此{season}豐收良辰，{actor}自豪地推著一枚磨盤大的巨型南瓜準備赴{landmark}參賽，誰知剛上石坡繩索應聲而斷。',
      rumor: '{town}百斤大南瓜斷繩滾進{shop}',
    },
    {
      tag: '金秋軼事',
      headline: '落葉堆裡藏驚喜：{actor}瀟灑撲進金黃落葉堆凹造型，卻精準砸中打盹的「{monster}」',
      lead: '{season}楓葉鋪滿{town}街角，滿懷詩意的{actor}在{landmark}前張開雙臂仰面倒進厚實葉堆，隨即傳來一聲憤怒的獸吼。',
      rumor: '{town}文青撲落葉堆砸醒打盹{monster}',
    },
    {
      tag: '金秋軼事',
      headline: '秋風捲起神級烏龍：三名體面紳士的禮帽在{landmark}半空完成完美互換',
      lead: '昨日一陣凜冽{season}旋風掠過{town}主街，把{actor}與兩名外地貴客的羽毛帽齊齊捲上三丈高空，落地時竟無一頂戴回原主。',
      rumor: '{town}秋風把三名紳士帽子吹換了頭',
    },
    {
      tag: '金秋軼事',
      headline: '囤糧過冬走火入魔：{actor}在床底塞滿三十斤「{food}」，半夜把床板撐成蹺蹺板',
      lead: '深信今年冬日必有大雪，{actor}昨日在{shop}瘋狂掃貨「{food}」與「{item}」，連夜堆進閣樓，結果一翻身便連人帶被滑下樓梯。',
      rumor: '{town}有人囤{food}過猛把床撐成蹺蹺板',
    },
    {
      tag: '金秋軼事',
      headline: '新釀秋酒後勁太足：{actor}喝完半碗便對著{landmark}石像鄭重結拜為異姓兄弟',
      lead: '{tavern}剛開壇的{season}新釀香氣撲鼻，自詡千杯不醉的{actor}豪飲三盞後步出門檻，對著路邊石雕深情傾訴了兩個時辰人生。',
      rumor: '{town}新酒後勁大醉客跟石像拜把子',
    },
    {
      tag: '金秋軼事',
      headline: '烤栗子攤火星亂竄：烤爐爆響一聲，滿街路人以為敵襲齊刷刷拔出「{gear}」',
      lead: '{season}傍晚微涼，{actor}在{landmark}旁支起碳爐悶烤栗子與「{food}」，因忘記在殼上劃口子，一聲悶響震得半條街雞飛狗跳。',
      rumor: '{town}烤栗子炸鍋害半條街拔劍戒備',
    },
  ],
  winter: [
    {
      tag: '冬日奇談',
      headline: '大雪堆出三丈巨型雪人，{town}哨兵大驚誤報「冰霜巨人兵臨城下」',
      lead: '{season}初雪覆城，閒極無聊的{actor}領著街童在{landmark}外連夜堆出一尊手持木杖的巨型雪人，天未亮便把值班哨兵嚇丟了號角。',
      rumor: '{town}大雪人把城衛嚇得差點敲警鐘',
    },
    {
      tag: '冬日奇談',
      headline: '重裝戰士坐塔盾滑坡買「{food}」，一路飄移獲評「本季最省鞋底交通法」',
      lead: '{season}晨霜將{town}斜坡凍得宛如明鏡，懶得一步步挪動的{actor}靈光一閃，拿「{gear}」當雪橇一路俯衝滑向{shop}。',
      rumor: '{town}戰士拿裝備當雪橇滑坡買{food}',
    },
    {
      tag: '冬日奇談',
      headline: '切勿在嚴寒天舔鐵門！{actor}試探門環溫度結果當場與{shop}大門深情相擁半小時',
      lead: '因與酒友打賭{season}清晨究竟有多冷，{actor}在{shop}門外勇敢伸出舌尖輕觸銅環，下一秒便只能發出絕望的「唔唔」求救聲。',
      rumor: '{town}有人冬日舔門環黏住半小時',
    },
    {
      tag: '冬日奇談',
      headline: '取暖炭盆放太近：{actor}在{tavern}打盹醒來，披風下擺烤成了最新鏤空流蘇款',
      lead: '{season}寒風刺骨，剛進{town}的{actor}抱著一碗熱「{food}」緊貼{tavern}壁爐取暖，直到全場飄起一股熟悉的燒布味才猛然驚醒。',
      rumor: '{tavern}烤火睡過頭披風烤成流蘇裝',
    },
    {
      tag: '冬日奇談',
      headline: '冰面連環摔跤奇觀：七名路人互相攙扶去買「{item}」，最終抱團滑行二十丈',
      lead: '昨晨{landmark}前水窪結成暗冰，拎著「{item}」的{actor}率先腳底打滑，熱心伸手相救的六名街坊隨即像多米諾骨牌般串成一列。',
      rumor: '{town}冰面滑倒七人抱團滑出二十丈',
    },
    {
      tag: '冬日奇談',
      headline: '雪球大戰演變為軍演：{town}孩童憑掩體擊潰三名路過冒險者，繳獲一袋「{food}」',
      lead: '{season}積雪齊膝，{actor}一時興起在{landmark}與城中孩童切磋扔雪球，豈料對手早已修好三道雪牆並配備了雙人連發投石槽。',
      rumor: '{town}孩童雪球陣擊潰三名路過勇者',
    },
  ],
}

const ESCALATIONS_BY_GRAMMAR: Record<FluffGrammarKind, readonly string[]> = {
  magic_alchemy: [
    '下一刻，一團閃著詭異微光的氣泡呼嘯沖上屋簷，把附近晾曬的十餘件披風與{shop}的旗幌全數吹成了迎風起舞的螺旋狀。',
    '短短三息內，詭異波紋席捲半條街，連路過商車裡的「{item}」都開始發出有節奏的蜂鳴聲，圍觀行人還以為碰上了古遺跡覺醒。',
    '濃煙散去後無人受傷，但方圓十步內的石板全都染上了炫目螢光，連一旁看熱鬧的「{npc2}」的眉毛都泛起淡淡藍暈。',
    '失控魔力順著排水溝一路亂竄，硬是把{landmark}噴泉裡的水蒸出漫天肥皂泡，害巡邏衛兵一度以為有水元素微服私訪。',
    '更離譜的是，這股怪異餘波竟精準覆蓋了{shop}整排貨架，讓原本滯銷的「{food}」散發出彷彿聖物降臨般的柔和金光。',
  ],
  market_dispute: [
    '雙方嗓門越抬越高，很快引來半條街商販放下稱錘圍觀，甚至有熱心腸的「{npc2}」現場掏出小黑板幫雙方記分開盤。',
    '爭執白熱化之際，圍觀群眾自動分成兩派展開唇槍舌劍，連原本趕著送貨的車夫都把馬車停在路邊掏出瓜子全程旁聽。',
    '混亂之中，一筐無辜的「{food}」翻倒在地，路過的幾隻流浪貓趁機開起自助宴會，場面一度比公會考核還熱鬧。',
    '正當氣氛劍拔弩張、眾人以為要動拳頭時，兩名當事人卻忽然就「{item}」的批發行情聊出了共鳴，反倒吵得更起勁。',
    '這場拉鋸戰整整堵住了{landmark}通道半個時辰，連前來維持秩序的城衛隊長聽完前因後果都忍不住皺眉加入了辯論。',
  ],
  beast_nuisance: [
    '眼見人多勢眾，這傢伙絲毫不見慌張，反倒優雅地叼起一份「{food}」躍上{shop}雨棚，居高臨下與下方眾人對峙了一刻鐘。',
    '三名自告奮勇的年輕路人試圖合圍包抄，卻被牠一記假動作晃得撞成一團，連「{npc2}」手裡的帳本都飛進了旁邊花盆。',
    '更叫人哭笑不得的是，附近孩童非但沒被嚇跑，還排起長隊拿「{item}」試圖與之握手，現場瞬間演變成大型露天馬戲。',
    '一番你追我趕繞著{landmark}跑了整整三圈後，追捕隊伍全員氣喘吁吁扶牆休息，肇事者則淡定地坐在石階上理起毛來。',
    '巡街衛兵聞訊趕來原本掏出捕網，結果一見牠歪頭賣萌的無辜模樣，三名壯漢竟集體猶豫著收起了傢伙。',
  ],
  tavern_boast: [
    '全場酒客瞬間安靜三秒，隨即爆發出差點掀翻屋頂的哄堂大笑，連廚房裡切菜的大廚都探出半個身子鼓掌叫好。',
    '慌亂之間，桌上的「{food}」與酒杯齊齊翻飛，一旁的「{npc2}」眼疾手快接住了酒壺，卻任由當事人華麗滑進了牆角草垛。',
    '不甘心丟臉的當事人試圖就地挽尊，又連著補救了兩招，結果不僅撞歪了{tavern}的吊燈，還把自己的靴帶打了個死結。',
    '酒館吟遊詩人見狀如獲至寶，當場調準琴弦把整段翻車經過譜成三段押韻小調，還沒唱完第二段就已有客人跟著拍桌合唱。',
    '更絕的是，原本劍拔弩張的賭桌瞬間化干戈為玉帛，眾人一致決定把當事人這番壯舉寫進{tavern}的「年度名場面牆」。',
  ],
  noble_obsession: [
    '圍觀百姓看得目瞪口呆，紛紛交頭接耳猜測這莫非是王都最新流行的某種高深儀式，連「{npc2}」都忍不住學著比劃了兩下。',
    '隨行僕從雖然滿臉生無可戀，卻仍敬業地在一旁高聲喝彩，硬是把一場徹頭徹尾的鬧劇襯托出了皇家慶典的排場。',
    '不出半刻鐘，這股奇特執念便波及了鄰近的{shop}，掌櫃被迫臨時配合演出，換來一袋沉甸甸的小費與滿腦袋問號。',
    '混亂收場時，一旁路過的冒險小隊甚至主動停下腳步鼓掌致意，真誠詢問這是否屬於某種高獎勵隱藏支線。',
    '整場風波搞得{landmark}前人山人海，連原本神情嚴肅的巡邏衛隊都悄悄放慢腳步，生怕錯過最精彩的下半場。',
  ],
  seasonal_embarrassment: [
    '突如其來的變故令{landmark}前瞬間亂作一團，十餘名路人手忙腳亂前來施援，卻把場面越幫越忙地推向了高潮。',
    '在場的「{npc2}」本來舉著「{food}」準備看戲，豈料餘波掃過，自己也光榮加入了現場狼狽大軍，引得全巷爆笑。',
    '整段社死經過恰巧被三名路過的吟遊詩人完整目擊，據說當晚{tavern}就已經流傳出帶伴奏的詳細重演版本。',
    '待一切終於平息，{shop}門口已圍滿了嗑瓜子復盤細節的街坊，眾人一致公認這是今年{season}最具觀賞性的免費節目。',
    '連原本只是路過查驗的巡邏衛兵都忍不住停下來做了半頁非正式筆記，邊寫邊努力憋住不笑出聲。',
  ],
}

/** 36 條神反轉／官方荒誕結案／街坊跟風／當事人神吐槽結尾 */
const TWIST_POOL: readonly string[] = [
  '治安官到場做完筆錄後，以「法典沒寫且懶得增訂」為由，判令當事人請在場圍觀群眾喝一輪溫水結案。',
  '城議會緊急閉門商議兩小時，最終通過決議：下月起在{landmark}門口新立一塊「切勿模仿」木牌。',
  '令人費解的是，翌日{shop}順勢推出同名限量特賣，不到晌午便被聞風而來的旅人搶購一空。',
  '當事人受訪時面無表情地吐出八字箴言：「別問，問就是{season}風水太旺。」',
  '稅務書記官聞訊趕來，對現場掌聲過於熱烈一事是否構成「未申報街頭雜耍」展開了兩日嚴肅稽查。',
  '此事傳開後，城中半數吟遊詩人連夜改詞搶唱，據說押韻押得比當事人的求饒聲還淒慘。',
  '神殿值班牧師沉吟良久，認為此乃「諸神午睡時的偶發偏差」，在祈福冊補記一筆後便宣布無事發生。',
  '公會執事在回函中表示：該事件既不算魔物入侵也不算民事違約，故永久歸檔於「誰愛管誰管」抽屜。',
  '不出三日，附近孩童已把整場鬧劇編成跳繩歌謠，連城門口的哨兵都忍不住跟著哼了兩句。',
  '事後當事人堅稱這一切全在精密計畫之中，只是「計畫的後半段剛好忘在床頭了」。',
  '本案原定提交巡迴仲裁庭，但捲宗在半路被一隻路過山羊啃掉了關鍵證詞，只得當庭作罷。',
  '精明商販立刻嗅到商機，現已在{landmark}街角兜售「現場見證者紀念徽章」，每枚索價兩白鸛。',
  '面對本報追訪，當事人抓起一塊「{food}」塞進嘴裡，含糊宣稱自己「正在進行無聲冥想」。',
  '審計官最終將此事定性為「無害但極度費解的地方風俗」，並順手報銷了三枚白鸛的茶水費。',
  '{shop}老闆連忙貼出大字告示澄清本店與此事毫無干係，結果告示本身反倒成了新的熱門打卡點。',
  '當晚有三名不信邪的外地新人試圖照樣復刻，全部在十息之內被巡邏衛兵整齊按進了水溝。',
  '莫名其妙的是，此事竟帶動{town}本地的「{food}」銷量暴漲兩成，攤主至今沒想明白兩者有何關聯。',
  '當事人對此非但不覺羞恥，還強烈要求本報把名字印大兩號——經總編深思熟慮，我們決定印小兩號。',
  '巡邏衛兵在結案報告末行鄭重批註：「下次若再上演同等級荒唐事，懇請挑我休假那天。」',
  '圍觀酒客就「究竟誰最該賠禮」在{tavern}開出賭盤，賠率一夜之間竟離奇翻轉了三次。',
  '更離譜的是，據說鄰城商隊聽聞後特地繞道半日而來，只為親眼瞻仰事發現場那塊無辜青石磚。',
  '據「{npc2}」透露，當事人回屋對著銅鏡深刻反省了一刻鐘，然後出門又把同一件事幹了一遍。',
  '本報截稿前收到當事人匿名免責聲明：日後若見其再次靠近{landmark}，煩請熱心群眾直接架走。',
  '面對街坊指指點點，當事人淡定回敬一句：「酸什麼？至少我上了《白鸛月報》，你們上過嗎？」',
  '城防隊長親自勘驗現場後得出權威結論：問題不在人也不在獸，純屬今年{month}氣壓太過活潑。',
  '書記處最終裁定雙方平攤修繕費，不過開單手續費恰好比修繕費本身高出整整兩枚白鸛。',
  '據稱當事人連夜寫就三頁辯解長信寄到報社，可惜字跡龍飛鳳舞，總編只認出了末尾的三個嘆號。',
  '原本冷清的{landmark}台階，這兩天擠滿了捧著「{food}」逐格復盤現場走位的熱心街坊。',
  '公會老牌冒險者點評此事稱：「這水平別去下地下城了，直接去王都演喜劇能賺翻。」',
  '事後有人檢舉此乃商行自導自演的宣傳噱頭，{shop}掌櫃苦笑反問：「我哪請得起這麼敬業的奇才？」',
  '當地裁縫師靈感大發，據稱正籌備以這起風波為題推出「{town}限定荒誕披風」系列。',
  '當事人至今拒絕認錯，堅稱真正該寫檢討的是那個長得太像「{monster}」的無辜路標。',
  '白鸛總編按：本報記者採訪時笑場四次，已按社規罰抄《新聞嚴肅性守則》兩遍。',
  '消息傳至周邊鄉鎮後，已有兩名說書先生搶著向當事人收購故事改編權，開價三碗熱「{food}」。',
  '總之整樁風波有驚無險，唯一受創的只有{town}市民對常識底線的最後一點心理防線。',
  '最後雙方在{tavern}碰杯言和，並鄭重約定「下個月絕對不幹這麼蠢的事」——本報對此深表懷疑。',
]

const GRAMMAR_LIST: readonly FluffGrammarKind[] = [
  'magic_alchemy',
  'market_dispute',
  'beast_nuisance',
  'tavern_boast',
  'noble_obsession',
  'seasonal_embarrassment',
]

/**
 * 6 維積木語法程序化奇聞合成器（組合空間遠超 500,000 種）：
 * 實時抽取開放城鎮、真實地標、真實店名、活人 NPC／多樣角色、真實物品／魔物與當季氣候。
 */
export function synthesizeProceduralFluff(
  state: GameState,
  rng: Rng,
  ctx: ProceduralFluffContext,
): SynthesizedFluff {
  const loc = pickSettlement(state, rng, ctx.excludeTownIds)
  const sample = sampleWorldForTown(state, loc, ctx.season, rng)

  const availGrammars = ctx.excludeGrammarKeys?.size
    ? GRAMMAR_LIST.filter((g) => !ctx.excludeGrammarKeys!.has(g))
    : GRAMMAR_LIST
  const grammarKey = rng.pick(availGrammars.length ? availGrammars : GRAMMAR_LIST)

  const causePool = grammarKey === 'seasonal_embarrassment'
    ? SEASONAL_CAUSES[ctx.season]
    : CAUSES_BY_GRAMMAR[grammarKey]
  const cause = rng.pick(causePool)
  const escalation = rng.pick(ESCALATIONS_BY_GRAMMAR[grammarKey])
  const twist = rng.pick(TWIST_POOL)

  // 若當地剛好有活躍大事件，25% 機率補一句俏皮時局背景句，強化世界連動感
  const localEv = ctx.activeEvents?.find(
    (e) => !e.resolved && (e.locationIds.includes(loc.id) || e.regionId === loc.region),
  )
  const eventFlavor = localEv && rng.chance(0.28)
    ? `正值當地受「${localEv.title}」餘波牽動、人心微緊之際，這樁哭笑不得的小插曲反倒替街坊添了幾分談資。`
    : ''

  const headline = fillSample(cause.headline, sample)
  const body = [
    fillSample(cause.lead, sample),
    fillSample(escalation, sample),
    eventFlavor,
    fillSample(twist, sample),
  ].filter(Boolean).join('')
  const rumor = clampShortRumor(fillSample(cause.rumor, sample), 16)

  return {
    grammarKey,
    tag: cause.tag,
    headline,
    body,
    rumor,
    locationId: loc.id,
    locationName: loc.name,
  }
}

// ---- 二、動態隨機分類廣告 & 毒舌讀者來信合成器（synthesizeProceduralClassified） ----

const PET_SPECIES: readonly string[] = [
  '完全透明的家養史萊姆',
  '會用前爪算加法的幼年「{monster}」',
  '重達十四斤、眼神高傲的三花胖貓',
  '只啄左腳鞋帶的銅製發條鴨',
  '習慣穿紅肚兜的退役大白鵝',
  '背著迷你鐵鍋當殼的巨型寄居蟹',
  '愛在半夜背誦商隊帳目的灰毛鸚鵡',
  '專挑軟麵包下口的圓滾小山羊',
  '會自己推門逛酒館的老黃狗',
  '長相酷似發芽土豆的矮腳小豬',
]

const PET_TRAITS: readonly string[] = [
  '對自己名字毫無反應，但一聽見「開飯」或開酒塞聲便會原地彈射',
  '體型圓潤、腳步無聲，若您突然覺得腳踝涼絲絲並少了一隻襪子，八成就是牠',
  '生性膽小卻極愛面子，若有人笑牠胖，牠會氣鼓鼓地坐在對方靴子上拒不挪窩',
  '左耳缺一小角、自帶微弱「{food}」香氣，平素最愛窩在暖烘烘的炭爐邊',
  '極度迷戀亮晶晶的銅幣與「{item}」，見人不會咬，只會禮貌地伸爪討債',
  '平時裝作普通擺件一動不動，唯獨聞到{tavern}燉湯味便會當場原形畢露',
  '眼神兇悍得像剛退伍的教官，其實見到一隻飛蛾都能嚇得縮進草筐',
  '出走前順腳叼走了主人半塊「{food}」，目前極可能正藏在{landmark}陰影裡大快朵頤',
]

const PET_REWARDS: readonly string[] = [
  '完好送回{shop}者，敬奉熱騰騰「{food}」兩份及誠摯鞠躬三次',
  '知情通報者願贈精選「{item}」一包，若能連同被牠叼走的襪子一併找回再加碼三枚白鸛',
  '煩請先用碎「{food}」穩住牠的情緒並通知{npc}，事成必有薄酬與免費擦靴服務一次',
  '若閣下不幸已被牠賴上，恕不接受「幫我順便養兩天」方案，請速送至{landmark}旁認領',
]

const SECONDHAND_DEFECTS: readonly string[] = [
  '成色九成新、實戰極佳，唯獨半夜三更愛自己哼跑調的矮人酒歌',
  '外表光鮮霸氣，缺點是只要沾上雨水就會散發出濃郁的「{food}」味',
  '前任主人用來切過「{monster}」也拍過蒜，附魔狀態極不穩定，偶爾會大聲點評使用者站姿',
  '做工精良到令鐵匠落淚，唯一小毛病是重量全集中在一邊，拿久了容易歪著肩膀走路',
  '號稱自帶微弱辟邪光輝，實測只在天黑找鑰匙時特別管用，對付真魔物全看閣下誠意',
  '據傳沾過某位名士的幸運之氣，不過原主昨日剛在{tavern}連輸六把骰子，故忍痛割愛',
  '平時乖巧好用，唯有靠近{shop}時會莫名發燙，疑似前任在此賒過一筆陳年老帳',
  '外觀威懾力滿分，但只要揮動過快便會發出宛如老鵝打鳴的清脆破空聲',
]

const SECONDHAND_TERMS: readonly string[] = [
  '一口價絕不接受史萊姆代付，亦謝絕拿過期「{food}」以物易物，買即倒貼棉耳塞一對。',
  '意者請赴{town}之{shop}尋「{npc}」驗貨，試用期間恕不對「引來城衛圍觀」負責。',
  '支援分期付清，但須先押下一句誠懇誓言與兩份「{item}」，謝絕見習法師拿來做爆破實驗。',
  '非誠勿擾！若閣下砍價超過三輪，本人將直接漲價兩成以示對藝術品的尊重。',
]

const HIRING_JOBS: readonly string[] = [
  '誠徵三名面相兇悍之冒險者假扮貼身護衛，只需雙臂抱胸皺眉佇立半個時辰',
  '高薪急招「專業試聞員」一名，協助鑑定本工坊新批「{item}」會不會讓人瞬間打噴嚏',
  '急聘口才犀利且不帶髒字之代吵高手，陪同本人赴{landmark}與嘴硬鄰居理論地界',
  '誠徵膽大心細之夜行陪走員：本騎士白天無畏「{monster}」，唯獨入夜怕走{town}無燈暗巷',
  '招募兼職「氣氛組觀眾」四名，專責在本人於{tavern}吹牛講古時準時鼓掌驚呼',
  '急徵擅長跟頑固山羊溝通的獸語奇才，協助勸離盤踞在{shop}門前啃招牌的不速之客',
  '誠聘臨時「背人下山專家」，專為在郊外採「{item}」閃到腰的體面人士提供平穩託運',
  '高薪誠徵無味覺偏好之美食評測員，試吃本人最新研發的七味融合版「{food}」',
]

const HIRING_REQS: readonly string[] = [
  '要求全程嚴禁笑場、嚴禁當眾偷吃桌上「{food}」、亦不可趁機向旁人推銷二手「{gear}」。',
  '需自備良好心理素質與基本耐跑腳力；若現場出現毛髮暫時變綠屬正常職業現象，不另補貼。',
  '男女種族不拘，唯謝絕亡靈法師攜帶骷髏家屬混充人頭，一經查獲立扣當日茶水錢。',
  '須自帶體面披風並能熟練說出三句以上聽起來很厲害的江湖黑話，日薪現結絕不拖欠。',
]

const LOST_ITEMS: readonly string[] = [
  '做工精良、刻有防滑紋路的精鐵假牙一副',
  '寫滿肉麻押韻情詩卻忘記署名的小羊皮筆記本一冊',
  '左腳鞋底沾滿紅泥、右腳不知去向的鑲銅皮靴一隻',
  '內藏半塊風乾「{food}」與一張未寄出辭職信的布包一個',
  '正面繡著「從今戒酒」、背面卻塞滿{tavern}賒帳單的空錢袋一隻',
  '附有「{monster}」清晰牙印的半張郊外尋寶草圖',
  '疑似用來冒充貴族家徽的鍍銅鍋蓋迷你墜飾一枚',
  '標籤脫落、搖起來會發出微弱喵叫聲的神秘藥水瓶一隻',
]

const LOST_SCENES: readonly string[] = [
  '昨日散場打掃時在{tavern}酒桶縫裡發現，當時角落曾傳出清脆一聲悶響，推測失主此刻正頗為尷尬',
  '今晨巡街民眾於{landmark}長椅下拾獲，旁邊還遺留著半截咬了一口的「{food}」作為現場線索',
  '係{shop}夥計清點貨架時從「{item}」堆裡翻出，掌櫃表示已代為擦淨並妥善鎖進抽屜',
  '被一隻好心流浪狗叼到{town}告示欄前鄭重放下，狗子已獲賞肉骨一條，現靜候正主現身',
]

const LOST_PICKUP: readonly string[] = [
  '請失主攜帶能證明身分的窘迫表情親赴{shop}認領，逾期三日將轉贈街角戲班充當道具。',
  '認領暗號無須複雜，只要進門小聲報出裡頭藏了什麼即可，本處承諾絕不對外張揚（除非太好笑）。',
  '領取時請自備一枚白鸛保管費，或請拾獲者「{npc}」喝一碗熱湯以表謝意。',
]

const LETTER_COMPLAINTS: readonly { headline: string; body: string; rumor: string }[] = [
  {
    headline: '【讀者來信】貴報油墨太濕，害我拿報紙包「{food}」吃出滿嘴黑牙！',
    body: '尊敬的總編：我向來節儉，讀完《白鸛月報》都會順手拿去包熱騰騰的「{food}」。不料上期油墨未乾，害我在{town}集市張嘴講價時牙齒黑得像剛吞完暗影煤塊，嚇得{shop}老闆差點拿聖水潑我！',
    rumor: '讀者拿月報包{food}吃成滿嘴黑牙',
  },
  {
    headline: '【讀者來信】強烈呼籲公會開設「替鄰居公雞調時差」的 F 級常駐委託！',
    body: '編輯部各位大人：我家住在{town}的{landmark}後方，隔壁養的那隻紅公雞從不看日頭，每晚丑時準點開嗓飆高音。我高度懷疑牠吸收了地下城漏出的混亂魔力，請問報社能不能幫我聯繫驅魔師？',
    rumor: '{town}住戶寫信控訴公雞半夜飆高音',
  },
  {
    headline: '【讀者來信】每次照貴報商情去賣「{item}」，總有人跑得比馬車還快搶先出貨！',
    body: '總編閣下：我一介老實行商，每次剛看第三版商情便連夜背著「{item}」趕路，結果次次都在城門口撞見某位不知名的神速冒險者已經賣爆庫房笑著往回走！能不能收我三枚白鸛提前半天發個私信？',
    rumor: '行商寫信抗議冒險者跑商太捲',
  },
  {
    headline: '【讀者來信】你們信鷹送報很準時，但別每次都順腳叼走我窗台的「{food}」！',
    body: '白鸛發行部諸君：本人乃{town}忠實年訂戶，對貴報送報速度讚不絕口。唯獨負責本巷那隻大白信鷹極講派頭，每次丟下報紙後都要理直氣壯順走我晾在窗沿的「{food}」當小費，這算包含在年費裡嗎？',
    rumor: '月報信鷹送報順腳搶走訂戶{food}',
  },
  {
    headline: '【讀者來信】抗議！為什麼城裡一丟鍋碗瓢盆，貴報就先懷疑是哥布林或「{monster}」？',
    body: '總編你好：我在{town}合法納稅擺攤整整六年！每回{landmark}附近丟了曬衣繩或「{gear}」，你們文章開頭總把鍋往魔物身上甩，有沒有想過其實是某些窮瘋了的見習新人順手拿去湊裝備了？',
    rumor: '攤主來信抗議月報老把黑鍋甩給魔物',
  },
  {
    headline: '【讀者來信】{season}天氣這麼怪，我把「{gear}」反著穿進城到底違不違反市規？',
    body: '編輯大人：今年{season}實在難熬，我前日為了防風把全套「{gear}」倒著套在身上走進{town}，結果在{landmark}被巡邏衛兵當成無頭怪異人士圍了半刻鐘。試問法典裡哪條禁止時尚創新？',
    rumor: '旅人反穿{gear}進城差點被當怪人圍捕',
  },
  {
    headline: '【讀者來信】為在{tavern}獻唱卻被酒客集資買閉嘴的吟遊同行討個公道！',
    body: '刻薄的副刊編輯：我們靠嗓子吃飯，怎的在你們筆下倒像天災？上回我在{tavern}連唱兩百行英雄史詩，明明有三位客人感動得當場趴桌安睡——那分明是藝術撫慰靈魂的鐵證！',
    rumor: '吟遊詩人來信為魔性歌聲喊冤',
  },
  {
    headline: '【讀者來信】呼籲各地地下城管理方增設路標、火盆與乾淨啃「{food}」的歇腳凳！',
    body: '總編閣下：請替基層冒險者發聲！每次去{town}外頭探秘，裡頭岔路繞得像迷宮不說，連塊指明出口的木牌都沒有，打完「{monster}」想找塊乾爽石頭坐下吃口「{food}」都難如登天！',
    rumor: '冒險者來信投訴地下城不裝路標',
  },
]

const LETTER_SIGNATURES: readonly string[] = [
  '{town}黑眼圈比熊貓還重的住戶',
  '在{tavern}角落喝溫水的老讀者',
  '忍辱負重的{town}小本行商',
  '雙腳起泡的銅牌冒險者',
  '不願具名的{town}市民「{npc}」',
  '愛護公物的熱心路人甲',
  '差點改行賣「{food}」的無名旅人',
  '剛從{landmark}逃回家的苦主',
]

const SAVAGE_EDITOR_REPLIES: readonly string[] = [
  '（總編毒舌按：下次建議改包冷麵包，或者多花一枚銅幣買專用紙袋，本報油墨概不負責美齒。）',
  '（總編毒舌按：這叫內線交易，會被奧德商會吊在風誓塔上吹風的，恕本報愛莫能助。）',
  '（總編毒舌按：經轉達地城魔物代表，對方嚴正回覆「你們自己不請自來還挑三揀四」。）',
  '（總編毒舌按：據當事酒保私下透露，那幾位客人其實是喝醉提前昏迷，與您的歌藝無關。）',
  '（總編毒舌按：建議直接與鄰居協商改燉湯，成本遠低於在公會掛單，且立竿見影。）',
  '（總編毒舌按：那隻貪嘴信鷹編號七號，已列入本季強制減肥名單，感謝熱心舉報。）',
  '（總編毒舌按：建議改買一頂草帽，既便宜透氣，又不至於讓城門衛兵原地拔出長矛。）',
  '（總編毒舌按：深表歉意，下期我們一定把「窮瘋了的見習冒險者」排在頭號嫌疑位。）',
  '（總編毒舌按：您的建議極富建設性，我們已鄭重將來信折成紙飛機送交檔案室。）',
  '（總編毒舌按：本報一貫只管報導混亂，不管收拾殘局，祝您本月好運！）',
  '（總編毒舌按：看在您每期準時花兩枚白鸛買報的份上，這條吐槽我們免費替您加粗刊登。）',
  '（總編毒舌按：閣下這份邏輯堪稱一絕，誠邀您有空來報社應徵勘誤專員。）',
  '（總編毒舌按：已派見習記者實地核查，結果記者也被那陣仗嚇回來了，暫且擱置。）',
  '（總編毒舌按：請務必保重身體，下期我們還指望著寫您的後續故事呢。）',
]

/**
 * 動態隨機分類廣告 & 毒舌讀者來信合成器：
 * 隨機組合尋寵／奇葩二手／荒誕招聘／失物招領／匿名讀者來信 × 真實城鎮道具店名 × 毒舌總編回覆。
 */
export function synthesizeProceduralClassified(
  state: GameState,
  rng: Rng,
  ctx: ProceduralClassifiedContext,
): SynthesizedClassified {
  const loc = pickSettlement(state, rng, ctx.excludeTownIds)
  const sample = sampleWorldForTown(state, loc, ctx.season, rng)

  const pickLetter = ctx.preferKind === 'letter'
    || (ctx.preferKind !== 'classified' && rng.chance(0.42))

  if (pickLetter) {
    const c = rng.pick(LETTER_COMPLAINTS)
    const sig = rng.pick(LETTER_SIGNATURES)
    const reply = rng.pick(SAVAGE_EDITOR_REPLIES)
    return {
      kind: 'letter',
      tag: '讀者來信',
      headline: fillSample(c.headline, sample),
      body: `${fillSample(c.body, sample)}——${fillSample(sig, sample)} 敬上。${fillSample(reply, sample)}`,
      rumor: clampShortRumor(fillSample(c.rumor, sample), 16),
      locationId: loc.id,
      locationName: loc.name,
    }
  }

  const adType = rng.pick(['lost_pet', 'weird_secondhand', 'absurd_hiring', 'lost_and_found'] as const)

  if (adType === 'lost_pet') {
    const pet = fillSample(rng.pick(PET_SPECIES), sample)
    const trait = fillSample(rng.pick(PET_TRAITS), sample)
    const reward = fillSample(rng.pick(PET_REWARDS), sample)
    return {
      kind: 'classified',
      tag: '尋寵啟事',
      headline: `急尋於${sample.town}走失之「${pet}」，見者請勿驚動！`,
      body: `昨日在${sample.town}不慎遺失愛寵（${pet}）。特徵：${trait}。${reward}。`,
      rumor: clampShortRumor(`${sample.town}有人懸賞尋走失怪寵`, 16),
      locationId: loc.id,
      locationName: loc.name,
    }
  }

  if (adType === 'weird_secondhand') {
    const targetObj = rng.chance(0.6) ? sample.gear : `一批「${sample.item}」`
    const defect = fillSample(rng.pick(SECONDHAND_DEFECTS), sample)
    const terms = fillSample(rng.pick(SECONDHAND_TERMS), sample)
    const snark = rng.chance(0.4) ? fillSample(rng.pick(SAVAGE_EDITOR_REPLIES), sample) : ''
    return {
      kind: 'classified',
      tag: '奇葩二手',
      headline: `忍痛割愛！${sample.town}出讓「${targetObj}」，性能極佳唯獨有點個性`,
      body: `本人急需騰出背包空間，現忍痛出讓珍藏「${targetObj}」。實話實說：${defect}。${terms}${snark}`,
      rumor: clampShortRumor(`${sample.town}二手攤出讓古怪${sample.gear}`, 16),
      locationId: loc.id,
      locationName: loc.name,
    }
  }

  if (adType === 'absurd_hiring') {
    const job = fillSample(rng.pick(HIRING_JOBS), sample)
    const req = fillSample(rng.pick(HIRING_REQS), sample)
    const pay = rng.int(8, 25)
    return {
      kind: 'classified',
      tag: '荒誕招聘',
      headline: `【高薪急聘】${sample.town}「${sample.npc}」：${job.slice(0, 26)}`,
      body: `${sample.town}居民「${sample.npc}」透過本報緊急發帖：${job}。應徵須知：${req}事成每人現結 ${pay} 枚白鸛並附贈熱茶一盞，意者請至${sample.shop}面議。`,
      rumor: clampShortRumor(`${sample.town}${sample.npc}高薪招奇葩幫手`, 16),
      locationId: loc.id,
      locationName: loc.name,
    }
  }

  // lost_and_found
  const lostObj = fillSample(rng.pick(LOST_ITEMS), sample)
  const scene = fillSample(rng.pick(LOST_SCENES), sample)
  const pickup = fillSample(rng.pick(LOST_PICKUP), sample)
  return {
    kind: 'classified',
    tag: '失物招領',
    headline: `【失物招領】${sample.town}拾獲「${lostObj.slice(0, 18)}」，請失主速領！`,
    body: `本報代為公告：${scene}，現場拾獲${lostObj}。${pickup}`,
    rumor: clampShortRumor(`${sample.shop}拾獲古怪失物等失主`, 16),
    locationId: loc.id,
    locationName: loc.name,
  }
}

// ---- 三、動態隨機跨期沙雕連續劇合成器（synthesizeDynamicSerialDrama） ----

interface DramaMotif {
  id: string
  build: (s: WorldSample, rng: Rng) => {
    seriesTitle: string
    episodes: { title: string; body: string; rumor: string }[]
  }
}

const DRAMA_MOTIFS: readonly DramaMotif[] = [
  {
    id: 'plaza_animals',
    build: (s, rng) => {
      const beast = rng.pick(['大白鵝方陣', '三花胖貓幫', '頑固山羊隊', '發條機械鴨群', '海鷗搶糧團'])
      const leader = rng.pick(['鵝王', '胖橘老大', '獨角羊酋長', '一號銅鴨', '獨眼大隊長'])
      const snack = rng.pick(['兩斗嫩菜葉', `半筐熱「${s.food}」`, '三桶香脆燕麥', '每日十條小魚乾'])
      return {
        seriesTitle: `${s.town}${beast}霸佔${s.landmark}事件`,
        episodes: [
          {
            title: `【第一回】${beast}清晨列隊封鎖${s.landmark}，只因嫌路人腳步聲吵了午睡`,
            body: `${s.town}昨日一早爆發罕見交通癱瘓——十餘隻精神抖擻的${beast}整齊排成橫陣堵住${s.landmark}主通道，見人靠近便齊聲示威。受困其中的「${s.npc}」請來懂獸語的牧師翻譯，對方竟理直氣壯控訴近期街頭太吵，要求每日賠償${snack}。`,
            rumor: `${s.town}${beast}堵住${s.landmark}抗議`,
          },
          {
            title: `【第二回】城防隊全副武裝勸離反遭包夾，「${s.npc}」的帽子被叼上屋簷`,
            body: `為維護${s.town}秩序，城防隊與「${s.npc}」今晨端著捕網列陣推進，試圖和平請走這幫不速之客。不料${leader}指揮若定，分三路佯攻小腿與腳踝，短短半刻鐘便令陣腳大亂，連${s.shop}門口的促銷小旗都被叼走插進了花壇。`,
            rumor: `${s.town}驅趕${beast}反被搶走店旗`,
          },
          {
            title: `【第三回】市民反手成立「應援會」，${s.shop}順勢推出聯名款「${s.food}」賣爆`,
            body: `風波非但沒平息，反而迎來荒誕反轉：滿街看熱鬧的旅人紛紛讚嘆${leader}英姿颯爽，甚至自發捐糧聲援；「${s.npc2}」更在${s.shop}掛出肖像畫賣起周邊「${s.food}」。迫於全城輿論，官署只好請書記官在${s.landmark}擺下談判桌。`,
            rumor: `${s.town}市民竟給${leader}建了應援會`,
          },
          {
            title: `【大結局】《和平共處憲章》簽署，${leader}榮任${s.landmark}夜間義務巡查長`,
            body: `歷經三輪拉鋸，${s.town}官署與${leader}終於達成歷史性和解：街坊每日定時投餵${snack}，作為回報，這支${beast}正式接管${s.landmark}夜間防盜值守——據「${s.npc}」最新回報，昨晚已有兩名意圖偷貨的毛賊被追著繞廣場跑了整整五圈。`,
            rumor: `${s.town}${leader}轉正當上夜間巡查長`,
          },
        ],
      }
    },
  },
  {
    id: 'slime_ledger',
    build: (s, rng) => {
      const color = rng.pick(['透明藍', '琥珀金', '薄荷綠', '櫻花粉'])
      const nick = rng.pick(['小藍團', '圓滾滾', '阿算', '果凍大人'])
      return {
        seriesTitle: `${s.town}${color}史萊姆偷帳本奇案`,
        episodes: [
          {
            title: `【第一回】${s.shop}馴養史萊姆幫忙點銅幣，準確率震驚半個${s.town}`,
            body: `${s.town}的${s.shop}近來想出省錢奇招：店主「${s.npc}」收編了一隻性情溫順的${color}史萊姆「${nick}」，專門負責清點散碎白鸛幣。硬幣一進牠半透明身體便自動按面額分層懸浮，效率硬生生壓過三位老帳房。`,
            rumor: `${s.shop}雇史萊姆當點鈔機爆紅`,
          },
          {
            title: `【第二回】高材生史萊姆突發叛逆，連夜吞走總帳本並溜去${s.landmark}逛夜市`,
            body: `過度啟蒙終於迎來反噬！昨夜打烊前，「${nick}」竟趁「${s.npc}」轉身倒茶之際，一口吸走全店最關鍵的月度流水帳，順道捲走兩塊「${s.food}」，沿著水溝彈跳著一路奔向${s.landmark}看雜耍去了。`,
            rumor: `${s.town}點鈔史萊姆捲帳本逛夜市`,
          },
          {
            title: `【第三回】全城懸賞尋寵鬧烏龍：稅務官隔著牠肚皮直接把年度查帳做完了`,
            body: `「${s.npc}」急得滿街張貼尋寵啟事，連「${s.npc2}」也幫著挨巷搜尋。豈料稅務書記官早一步在${s.tavern}門口截住這團果凍——隔著晶瑩剔透的身軀，帳本字跡反倒放大了兩倍清晰無比，稅官順手就把本季稽核蓋章結案了。`,
            rumor: `${s.town}稅官隔著史萊姆肚皮查完帳`,
          },
          {
            title: `【大結局】「${nick}」榮升防偽顧問，商會緊急立法禁止教魔物高階複利`,
            body: `鬧劇最終喜氣收場：${s.town}商會正式明令禁止向任何黏液生物傳授避稅與複利技巧，只准停留在基礎加減法。至於早熟的「${nick}」，如今每日乖乖蹲在${s.shop}櫃台挑假幣，薪水是一勺溫熱糖漿與半口「${s.food}」。`,
            rumor: `${s.town}立法禁止教史萊姆複利避稅`,
          },
        ],
      }
    },
  },
  {
    id: 'ghost_landlord',
    build: (s, rng) => {
      const ghostTrait = rng.pick(['愛午夜唸詩的古代書生幽靈', '執著於打掃灰塵的潔癖管家幽靈', '生前當過樂師的愛哼歌幽靈', '生前是老會計的碎念幽靈'])
      return {
        seriesTitle: `${s.town}老宅幽靈嫌房客太吵維權記`,
        episodes: [
          {
            title: `【第一回】荒廢十年兇宅迎來鐵血新租客，${ghostTrait}半夜顯靈卻反遭數落`,
            body: `${s.town}緊鄰${s.landmark}的一棟老屋傳聞鬧鬼多年，租金低得驚人。日前「${s.npc}」搬入首夜，正值${ghostTrait}照例飄出牆壁打算嚇人，不料「${s.npc}」眼皮都沒抬，嫌對方飄過來的穿堂風吹涼了桌上的「${s.food}」。`,
            rumor: `${s.town}新房客嫌兇宅幽靈吹涼了飯`,
          },
          {
            title: `【第二回】反客為主！住戶向幽靈開出「半份取暖費與精神損失帳單」`,
            body: `見恐嚇無效，幽靈連續三晚敲響壁爐試圖挽回尊嚴。沒想到精明的「${s.npc}」次日便在客廳貼出一張詳盡分攤表，連同修繕門鎖與買「${s.item}」的費用統統算在幽靈頭上，逼得鬼影在半空氣得直冒冷煙。`,
            rumor: `${s.town}有人找幽靈平攤房租和暖氣費`,
          },
          {
            title: `【第三回】幽靈氣極托夢給鄰居「${s.npc2}」喊冤，神殿調解員被迫半夜開庭`,
            body: `這段奇葩人鬼糾紛迅速傳遍${s.tavern}。委屈透頂的幽靈竟連續兩晚托夢給隔壁「${s.npc2}」，控訴房東與新客不講鬼權、半夜還用大聲呼嚕蓋過牠的嘆氣。無奈之下，神殿只好派人提燈赴老宅主持跨界調停。`,
            rumor: `${s.town}幽靈托夢喊冤請神殿主持公道`,
          },
          {
            title: `【大結局】人鬼達成合租公約：幽靈兼職防盜保全，換取每週一碗「${s.food}」香火`,
            body: `在街坊見證下，雙方正式簽下《老宅文明同住協議》：幽靈承諾亥時後保持靜音，並負責嚇跑翻牆小偷；「${s.npc}」則免除一切雜費，每逢朔望在供桌擺上一份熱騰騰「${s.food}」。如今這棟老宅反倒成了${s.town}治安最穩的模範民居。`,
            rumor: `${s.town}人鬼簽合租公約老宅變治安模範`,
          },
        ],
      }
    },
  },
  {
    id: 'denture_inheritance',
    build: (s, rng) => {
      const relic = rng.pick(['一副秘銀防滑假牙', '一把雕花黃金湯匙', '一頂鑲銅祖傳睡帽', '一隻刻滿符文的萬能開瓶器'])
      return {
        seriesTitle: `${s.town}「${relic}」離譜權屬爭奪戰`,
        episodes: [
          {
            title: `【第一回】${s.shop}翻出失傳「${relic}」，三方人馬同日宣稱擁有繼承權`,
            body: `近日「${s.npc}」整理${s.shop}陳年儲物櫃時，意外清出${relic}，工藝之精湛令過路鑑寶師連連稱奇。消息才剛傳過半條街，便有三撥互不相識的鎮民齊齊衝上門，人手一張泛黃字據搶認祖產。`,
            rumor: `${s.town}三撥人搶認一副祖傳奇物`,
          },
          {
            title: `【第二回】現場驗明正身笑料百出，連「${s.npc2}」家老狗都湊上前聞了半天`,
            body: `為了證實真偽，三名聲稱者同意在${s.landmark}公開對質：甲稱這是曾祖父啃硬「${s.food}」的戰利品，乙堅稱裡頭藏著秘寶密碼，丙則現場試用卻差點卡住。混亂間，這件寶貝還被「${s.npc2}」錯當成「${s.item}」差點收進雜物箱。`,
            rumor: `${s.landmark}公開驗寶演變成相聲現場`,
          },
          {
            title: `【第三回】鐵匠放大鏡一照真相大白：刻字原是「${s.tavern}十年前賒帳抵押品」`,
            body: `正當眾人準備聘請法務書記官打官司時，城中老匠人拿油燈細照內側小字，當場唸出一行清晰銘文——原來那根本不是什麼王室遺珍，而是某位醉漢十年前在${s.tavern}喝光三大桶麥酒後留下的抵押物！`,
            rumor: `${s.town}祖傳寶物竟是十年前酒館抵押品`,
          },
          {
            title: `【大結局】三名搶遺產者瞬間光速撤訴，奇物進駐${s.tavern}榮任鎮店笑柄`,
            body: `聽聞領回該物須先補繳十年連本帶利的陳年酒債，方才還爭得面紅耳赤的三位「繼承人」瞬間改口稱自己認錯了家門、轉身快步離場。最終「${s.npc}」將其高掛於${s.tavern}吧台上方，成了招攬好奇旅人的活招牌。`,
            rumor: `${s.town}奇物牽出陳年酒債三人光速跑路`,
          },
        ],
      }
    },
  },
  {
    id: 'runaway_alembic',
    build: (s, rng) => {
      const hue = rng.pick(['星霧螢光紫', '翡翠閃光綠', '日落金橙色', '冰晶炫彩藍'])
      return {
        seriesTitle: `${s.town}煉金爐炸鍋染出「${hue}」風暴`,
        episodes: [
          {
            title: `【第一回】凌晨煉金爐轟然掀頂，全巷晾曬衣裳一夜變成「${hue}」`,
            body: `${s.town}工坊巷昨夜三更傳出悶響，一朵碩大的${hue}煙雲衝破瓦頂扶搖直上。所幸肇事的「${s.npc}」僅燻黑了鼻尖，但天亮後整條街住民出門驚呆：外頭曬著的所有床單、披風與襪子全散發出高階附魔般的${hue}光澤。`,
            rumor: `${s.town}煉金炸爐染遍全巷成${hue}`,
          },
          {
            title: `【第二回】公開質詢金句頻出：「這不叫爆炸，叫快速體積膨脹實驗！」`,
            body: `面對城議會與怒氣沖沖的「${s.npc2}」索賠，肇事者「${s.npc}」抱著算稿神態自若，堅稱瓦片飛上天只是「順應魔力氣流完成階段性位移」，並極力推銷該批用「${s.item}」炸出的顏色天然防蚊，理應酌情免罰。`,
            rumor: `${s.town}炸爐當事人稱那是體積膨脹實驗`,
          },
          {
            title: `【第三回】世紀大反轉：${hue}披風在沙龍爆紅，受害鄰居排隊求「再炸一次」`,
            body: `正當罰單即將落印之際，兩名外來名流竟一眼相中那批閃閃發亮的${hue}布料，高價買走後瞬間點燃${s.town}潮流！昨日還舉著掃帚索賠的六戶街坊連夜態度一百八十度大轉彎，紛紛提著舊衣求「${s.npc}」幫他們再精準炸一爐。`,
            rumor: `${s.town}炸鍋${hue}爆紅街坊反求再炸`,
          },
          {
            title: `【大結局】學徒罰掃${s.landmark}一月換得專利，全城煉金爐強制加裝減壓鐵帽`,
            body: `仲裁庭最終敲下折中木槌：「${s.npc}」照罰清掃${s.landmark}台階三十日以儆效尤，但獲准在城外安全工坊合法量產「${hue}染劑」，於${s.shop}限量發售。自此${s.town}新增一條鐵律——所有煉金鍋一律須加裝三層防爆罩！`,
            rumor: `${s.town}炸爐染劑合法化煉金爐裝防爆罩`,
          },
        ],
      }
    },
  },
  {
    id: 'tavern_cat_mayor',
    build: (s, rng) => {
      const candidate = rng.pick(['橘座大胖貓', '獨眼退役大公雞', '長鬚老黃狗', '端坐高凳的肥灰鴿'])
      return {
        seriesTitle: `${s.town}「${candidate}」意外參選榮譽鎮長風雲`,
        episodes: [
          {
            title: `【第一回】${s.tavern}「${candidate}」端坐告示欄七日，酒客喝高竟紛紛提名參選`,
            body: `自本月初起，${s.tavern}常客都認得那隻重逾十斤的「${candidate}」每日雷打不動趴在${s.landmark}告示欄頂端俯瞰全城。因神情過於威嚴冷靜，「${s.npc}」等十餘名醉客一時興起，竟聯手將牠的名字寫進了民間榮譽評選箱。`,
            rumor: `${s.town}醉客聯名推舉${candidate}選鎮長`,
          },
          {
            title: `【第二回】荒唐民調一路領跑！對手氣急敗壞質問：「牠連『${s.food}』都唸不出來！」`,
            body: `誰知玩笑越鬧越大，短短五日內這隻「${candidate}」的支持票數竟遙遙領先三名正經候選人！落後的「${s.npc2}」在${s.landmark}激動發表演說痛陳此風不可長，結果「${candidate}」只是優雅打了一個長哈欠，便又多收割了三十張笑出來的選票。`,
            rumor: `${s.town}${candidate}民調碾壓正經候選人`,
          },
          {
            title: `【第三回】競選陣營爆出「賄選風波」：有人用半筐「${s.food}」誘惑牠改投他黨`,
            body: `眼看局勢失控，城中竟有人深夜潛近${s.tavern}，企圖以剛出爐的「${s.food}」與「${s.item}」拉攏這位人氣偶像退選。不料「${candidate}」吃完抹嘴扭頭就走，全然不認帳，正直作風反倒令支持率再飆新高。`,
            rumor: `${s.town}有人拿${s.food}賄賂${candidate}反被無視`,
          },
          {
            title: `【大結局】城議會順應民意頒發「榮譽親善大使」銅牌，從此專職鎮守${s.tavern}`,
            body: `為顧全體面又讓市民開心，${s.town}城議會最終拍板特設「榮譽親善大使」一職，由「${npcOrDefault(s.npc)}」代表為「${candidate}」佩戴迷你黃銅小勳章。據稱凡日後於${s.tavern}發生口角，只要把牠抱上桌看一眼，當場就能消氣一半。`,
            rumor: `${s.town}${candidate}獲封榮譽親善大使`,
          },
        ],
      }
    },
  },
  {
    id: 'broom_strike',
    build: (s, rng) => {
      const workers = rng.pick(['附魔掃帚群', '發條清潔傀儡', '穿圍裙的兼職骷髏工友', '自動拖把小隊'])
      return {
        seriesTitle: `${s.town}${workers}集體罷工遊行案`,
        episodes: [
          {
            title: `【第一回】嫌夜市落葉太多工時過長，${s.town}${workers}集體排隊放下工具罷工`,
            body: `今晨${s.town}主街呈現奇景：原本替${s.shop}與附近商戶默默清掃的十餘位「${workers}」，竟整齊列隊佇立在${s.landmark}台階前一動不動，旁邊還立著一塊歪歪扭扭寫著「拒絕加班」的木板。`,
            rumor: `${s.town}${workers}在${s.landmark}集體罷工`,
          },
          {
            title: `【第二回】商戶被迫親自拿掃帚上陣，半日不到「${s.npc}」便閃了老腰喊投降`,
            body: `起初眾店主不以為意，揚言「沒了魔法雜工照樣開門」。豈料才掃完半條街，平日只會撥算盤的「${s.npc}」與「${s.npc2}」便已腰痠背痛、灰頭土臉，看著滿地被風重新吹回來的枯葉欲哭無淚。`,
            rumor: `${s.town}老闆自己掃街半天全閃了腰`,
          },
          {
            title: `【第三回】魔導技師檢查發現真相：竟是學徒省錢改灌了劣質「${s.item}」當燃料`,
            body: `眼見街道積灰越來越厚，公會請來資深技師檢查這批「${workers}」的驅動核心，拆開外殼頓時哭笑不得——原來有人偷工減料，把該用的標準魔力油換成了過期「${s.item}」，弄得這幫勞模集體卡頓抗議！`,
            rumor: `${s.town}罷工真相竟是燃料偷工減料`,
          },
          {
            title: `【大結局】換回正品保養油並增設午休半刻鐘，${s.town}榮獲年度最潔淨街區`,
            body: `查明症結後，商會立即撥款替這批功臣換回上等潤滑劑，並由「${s.npc}」代表公開致歉、承諾每逢雨天放假半日。當晚「${workers}」歡快復工，把${s.landmark}青石板擦得能當鏡子照出路人鬍渣。`,
            rumor: `${s.town}${workers}獲加薪保養歡快復工`,
          },
        ],
      }
    },
  },
  {
    id: 'pan_duel',
    build: (s, rng) => {
      const weapon = rng.pick(['厚底黑鐵平底鍋', '放了三週的硬核黑麵包', '加長實木拖把桿', '商隊防風大鐵勺'])
      return {
        seriesTitle: `${s.town}比武大會「${weapon}」奪冠爭議記`,
        episodes: [
          {
            title: `【第一回】倉促上場拿錯裝備！參賽者抄起「${weapon}」竟一招敲暈熱門種子`,
            body: `${s.town}春季武藝交流賽昨日爆出驚天冷門：輪到「${s.npc}」登台時，卻發現原本託管的「${s.gear}」不見蹤影，情急之下順手抄起廚房旁的一把「${weapon}」上陣，竟憑奇特揮擊角度清脆一聲放倒了奪冠熱門。`,
            rumor: `${s.town}比武有人拿${weapon}敲贏種子選手`,
          },
          {
            title: `【第二回】連勝三輪勢不可擋，裁判團翻爛三百頁賽規找不到禁用條文`,
            body: `本以為首勝只是僥倖，誰知「${s.npc}」越戰越順，憑藉「${weapon}」既能格擋又能反拍的離奇手感連克三名正規劍士！抗議書如雪片飛向裁判席，無奈舊賽規只禁止劇毒與禁忌法術，壓根沒提過廚具。`,
            rumor: `${s.town}比武裁判翻遍法典禁不了${weapon}`,
          },
          {
            title: `【第三回】${s.shop}瞬間賣斷貨，全城新人改練「鍋鏟流」引得鐵匠哭笑不得`,
            body: `奇招流派一夜風靡${s.town}！短短兩日內，${s.shop}架上的鐵鍋與「${s.item}」被熱血學徒搶購一空，「${s.npc2}」更在${s.landmark}旁開起速成班，口號響亮：「劍術要練十年，拍平底鍋只要三天！」`,
            rumor: `${s.town}掀鍋鏟流熱潮鐵鍋全城斷貨`,
          },
          {
            title: `【大結局】大會特設「民間創意兵器獎」，並明文規定賽後兵器須洗淨才能煮「${s.food}」`,
            body: `決賽雖最終由老牌武者險勝奪魁，但主辦方破格授予「${s.npc}」一枚「傳奇廚衛勇士」錦旗，同時在明年賽規附錄補上鄭重一條：允許攜帶非制式日常器具出賽，但嚴禁把場上用過的傢伙直接帶回廚房煮「${s.food}」。`,
            rumor: `${s.town}比武新設民間創意兵器組`,
          },
        ],
      }
    },
  },
  {
    id: 'pigeon_bell',
    build: (s, rng) => {
      const critter = rng.pick(['圓球巨鴿', '囤糧肥松鼠', '迷路胖浣熊', '築巢大花貓'])
      return {
        seriesTitle: `${s.town}${critter}卡鐘樓作息大亂記`,
        episodes: [
          {
            title: `【第一回】${s.landmark}報時晨鐘離奇變調，抬頭驚見一隻${critter}塞滿音孔`,
            body: `今晨${s.town}全城居民集體一頭霧水——平日清越洪亮的報時鐘突然發出沉悶的「咕嚕」怪聲。值班執事氣喘吁吁爬上高台，只見一隻因常年蹭吃旅人「${s.food}」而圓成西瓜的${critter}，正嚴絲合縫卡在共鳴孔中央。`,
            rumor: `${s.town}${critter}把報時鐘堵變調了`,
          },
          {
            title: `【第二回】三套營救方案激辯半日：抹油推人太危險，最終靠半塊「${s.food}」破局`,
            body: `既要保住鐘體又不能傷及生靈，「${s.npc}」與工匠團爭論了整整一上午。有人提議塗抹滑石油將其推出，卻擔心把牠發射成高速砲彈；還是${s.tavern}廚娘端著剛出爐的「${s.food}」站到對面窗沿，這小傢伙激動一吸氣居然瘦了半寸滑了出來。`,
            rumor: `${s.town}拿熱${s.food}誘救鐘樓${critter}`,
          },
          {
            title: `【第三回】脫困爆紅惹反效果：全城遊客排隊投餵只為看牠「再卡一次」`,
            body: `大難不死的${critter}瞬間榮升${s.town}第一網紅，獲街坊親切賜號「圓滾大鐘師」。儘管官署連貼三道告示嚴禁餵食，但「${s.npc2}」等熱心路人仍悄悄在${s.landmark}下撒滿碎「${s.food}」，害牠體重五天內反彈了兩成。`,
            rumor: `${s.town}鐘樓${critter}爆紅被遊客越餵越胖`,
          },
          {
            title: `【大結局】音孔焊上精緻黃銅防胖網，明星${critter}被迫接受三個月清淡食譜`,
            body: `${s.town}工務處連夜替${s.landmark}鐘樓加裝黃銅格柵，徹底堵死「二度卡孔」隱患；藥師同時為這隻明星小胖子量身訂製了純青菜與「${s.item}」減脂餐。如今牠每早被監督繞廣場慢跑三圈，身形總算初見輕盈。`,
            rumor: `${s.town}鐘樓裝防胖柵欄明星被迫減肥`,
          },
        ],
      }
    },
  },
  {
    id: 'beard_contraband',
    build: (s, rng) => {
      const hidingSpot = rng.pick(['編辮大鬍子', '雙層寬大斗篷袖口', '高筒絨毛禮帽', '特製多口袋圍裙'])
      const foundJunk = rng.pick(['三把生鏽扳手、半塊起司與前年走失的鑰匙', `兩份風乾「${s.food}」、一把迷你算盤與三張欠條`, `一包「${s.item}」、一雙備用襪子與半張藏寶圖`])
      return {
        seriesTitle: `${s.town}技藝大賽「${hidingSpot}藏私」仲裁案`,
        episodes: [
          {
            title: `【第一回】年度工坊比試爆出奇案：「${s.npc}」被疑在${hidingSpot}裡藏了作弊神器`,
            body: `${s.town}年度匠藝大賽決賽現場突起波瀾！評委見老手「${s.npc}」操作手法快得離奇，湊近細瞧，對方那顯眼的${hidingSpot}裡竟隱約閃過金屬寒光，對手「${s.npc2}」當即拍桌抗議其違規夾帶副工具。`,
            rumor: `${s.town}大賽爆出${hidingSpot}藏私風波`,
          },
          {
            title: `【第二回】現場嚴肅安檢大翻車：沒翻出秘寶，卻抖落出${foundJunk}`,
            body: `為維護賽場公信力，主辦方在${s.landmark}眾目睽睽下展開莊嚴的「隨身清理」。結果眾人期待的違規秘銀器具半件沒見著，反倒接連抖落出${foundJunk}，圍觀群眾瞬間笑倒一片。`,
            rumor: `${s.town}賽場查作弊竟翻出一堆生活雜物`,
          },
          {
            title: `【第三回】法理辯論陷入死結：「個人收納天賦算不算違規夾帶？」`,
            body: `評審團隨後就「無意間塞太滿究竟算不算作弊」展開長達兩日的學術激辯。控方堅稱規則寫明禁帶多餘物件，辯方則理直氣壯反擊：「隨身忘掏東西乃人之常情，難道連記憶力差也要扣分？」旁聽席吵得差點掀翻桌椅。`,
            rumor: `${s.town}評審為忘掏口袋算不算作弊吵翻`,
          },
          {
            title: `【大結局】新規出爐「賽前須原地跳三下」，「${s.npc}」順勢開班授課講收納術`,
            body: `${s.town}工坊聯會最終高票通過幽默新章程：今後凡登台參賽者，一律須在公證人面前原地輕跳三下，凡未發出叮噹響聲者皆判清白。風波主角「${s.npc}」更是化危機為商機，在${s.shop}開班傳授「工坊級超強收納心法」。`,
            rumor: `${s.town}大賽新規：上台前先原地跳三下`,
          },
        ],
      }
    },
  },
  {
    id: 'mimic_guild',
    build: (s, rng) => {
      const criticName = rng.pick(['挑嘴箱爺', '阿蓋師傅', '鐵舌箱', '毒舌木匣'])
      return {
        seriesTitle: `${s.town}拍賣場混進毒舌寶箱怪奇譚`,
        episodes: [
          {
            title: `【第一回】拍賣台上一只古董箱突然打嗝吐假幣，竟是野生寶箱怪混了進來`,
            body: `昨日${s.town}舊貨拍賣會正要落槌之際，編號七號的雕花木箱突然劇烈咳嗽，當眾吐出十幾枚發綠劣質假幣與半隻破靴。全場嚇得正欲拔出「${s.gear}」，卻見這隻寶箱怪嫌棄地合上蓋子，毫無攻擊意圖。`,
            rumor: `${s.town}拍賣會古董箱竟是挑食寶箱怪`,
          },
          {
            title: `【第二回】驚天發現：牠只吐贗品不吐真貨，精準度竟壓過城中老鑑定師`,
            body: `冷靜下來的「${s.npc}」壯著膽子拿一件假古董湊過去試探，果見這隻被喚作「${criticName}」的小傢伙立刻做嘔吐狀；換上真品「${s.item}」時牠卻發出滿足的呼嚕聲。圍觀商販頓時雙眼放光！`,
            rumor: `${s.town}寶箱怪竟能秒辨真假古董`,
          },
          {
            title: `【第三回】同行集體危機：兩名賣贗品的奸商連夜扛包逃出${s.town}城門`,
            body: `自從${s.shop}請「${criticName}」坐鎮大廳免費幫忙嗅貨後，城中二手市集風氣為之一清。「${s.npc2}」笑稱前日有兩名慣於以次充好的外地奸商剛拎箱進門，遠遠聽見木箱咔嗒一聲便臉色慘白轉身狂奔。`,
            rumor: `${s.town}寶箱怪坐鎮把奸商全嚇跑了`,
          },
          {
            title: `【大結局】「${criticName}」正式領編當上商會首席驗真官，薪資為每日兩碗「${s.food}」`,
            body: `經公會與商會聯合評估安全無虞後，${s.town}正式破格收編「${criticName}」為榮譽鑑定助理，專屬軟墊就擺在${s.shop}櫃台旁。如今外地豪商進城驗貨都得先恭敬遞上一口熱「${s.food}」討個好彩頭。`,
            rumor: `${s.town}寶箱怪轉正當商會首席驗真官`,
          },
        ],
      }
    },
  },
  {
    id: 'bard_quiet_pact',
    build: (s, rng) => {
      const songTheme = rng.pick(['《論黑麵包的七十種硬度》', `《我與${s.monster}的跨種族誤會》`, `《在${s.landmark}丟掉左腳鞋的哀歌》`, `《${s.tavern}賒帳者的最後尊嚴》`])
      return {
        seriesTitle: `${s.town}魔性詩人「集資閉嘴公約」風波`,
        episodes: [
          {
            title: `【第一回】流浪詩人在${s.tavern}連唱三日${songTheme}，眾酒客含淚湊錢買安靜`,
            body: `近來${s.town}的${s.tavern}陷入甜蜜又折磨的困境：一名精力無限的吟遊奇才連著三天在壁爐邊循環高唱自創神曲${songTheme}，旋律極度洗腦卻句句跑調。「${s.npc}」忍無可忍，牽頭湊了三十枚白鸛只求他今晚專心吃「${s.food}」。`,
            rumor: `${s.tavern}眾客湊錢買魔性詩人閉嘴`,
          },
          {
            title: `【第二回】越禁越想聽！這首神曲反而在${s.town}小巷引發地下秘密傳唱潮`,
            body: `豈料詩人收錢安靜後不到兩日，全城竟爆發離奇戒斷反應！街坊發現腦子裡揮之不去那段古怪副歌，「${s.npc2}」甚至在半夜聽見十幾名路人躲在${s.landmark}暗角裡偷偷壓低聲音合唱${songTheme}。`,
            rumor: `${s.town}禁唱神曲反而引發半夜秘密合唱`,
          },
          {
            title: `【第三回】商戶聯名改口高價返聘：「請回吧！少了你這曲子大家反而吃不下飯！」`,
            body: `更魔幻的一幕發生在週五傍晚：原本出錢讓他閉嘴的幾位掌櫃發現，自從沒了魔性伴奏，酒館氣氛反倒冷清了三成。無奈之下，「${s.npc}」只得捧著熱騰騰「${s.food}」親自登門，硬著頭皮開出雙倍酬金請歌神出山。`,
            rumor: `${s.town}掌櫃反悔高價請回魔性詩人`,
          },
          {
            title: `【大結局】「每日限唱一曲」條約落地，${s.tavern}每晚亥時竟成外地旅人必逛奇景`,
            body: `經過友好協商，${s.tavern}與該詩人簽署了嚴格的《聲學節制公約》：每日僅限亥時整演唱一次完整版${songTheme}，其餘時段一律改彈輕柔小調。如今每到點兒，${s.town}酒館座無虛席，成了大陸獨一份的減壓神地。`,
            rumor: `${s.tavern}神曲限時開唱竟成熱門景點`,
          },
        ],
      }
    },
  },
]

function npcOrDefault(name: string): string {
  return name.trim() || '熱心街坊'
}

/**
 * 動態隨機跨期沙雕連續劇合成器：
 * 現場抽取開放城鎮 + 真實地標/店名 + 活人 NPC + 12 種荒誕母題，
 * 動態現編完整 4 回劇本（起/承/轉/合），徹底告別固定寫死劇集！
 */
export function synthesizeDynamicSerialDrama(
  state: GameState,
  rng: Rng,
  excludeSeriesIds: readonly string[] = [],
): DynamicSerialDrama {
  const usedMotifIds = new Set<string>()
  for (const sid of excludeSeriesIds) {
    if (sid.startsWith('dyn_')) {
      const parts = sid.split('_')
      // dyn_<motif_part1>[_<motif_part2>]_<townId>_<hash>
      for (const m of DRAMA_MOTIFS) {
        if (sid.startsWith(`dyn_${m.id}_`)) usedMotifIds.add(m.id)
      }
      if (parts[1]) usedMotifIds.add(parts[1])
    }
  }

  let motifPool = DRAMA_MOTIFS.filter((m) => !usedMotifIds.has(m.id))
  if (!motifPool.length) motifPool = [...DRAMA_MOTIFS]
  const motif = rng.pick(motifPool)

  const loc = pickSettlement(state, rng)
  const season: WorldEventSeason = rng.pick(['spring', 'summer', 'autumn', 'winter'] as const)
  const sample = sampleWorldForTown(state, loc, season, rng)
  const built = motif.build(sample, rng)

  const salt = hashString(`${motif.id}@${loc.id}@${state.time.day}@${rng.int(1, 999999)}`).toString(36).slice(0, 5)
  const seriesId = `dyn_${motif.id}_${loc.id}_${salt}`

  return {
    seriesId,
    seriesTitle: built.seriesTitle,
    townId: loc.id,
    townName: loc.name,
    npcName: sample.npc,
    episodes: built.episodes.map((ep) => ({
      title: ep.title,
      body: ep.body,
      rumor: clampShortRumor(ep.rumor, 16),
    })),
  }
}

// ---- 四、程序化江湖暗號合成器（供第二版隱語密託動態使用） ----

const CODE_SUBJECTS: readonly string[] = [
  '白鸛', '鐘樓胖鴿', '北門銅鈴', '三隻黑貓', '石橋舊燈', '鐵砧火星',
  '南風青梅', '枯井回聲', '舊皮靴', '紅蠟封印', '夜雨茶葉', '爐邊溫酒',
  '七顆松果', '銀狐尾影', '斷弦琴盒', '雙尾錦鯉', '霜降橡果', '驛站白旗',
]

const CODE_ACTIONS: readonly string[] = [
  '今晚不吃魚', '響兩聲莫回頭', '借半碗火', '裡頭藏著舊帳', '又迷了南路',
  '涼了再敲門', '留著半盞茶', '不賣紅蘋果', '換三句真話', '未熄等歸客',
  '只問昨夜風', '不收新銅幣', '三更聽瓦響', '莫提去歲債', '順水送故人',
]

export function synthesizeUnderworldCodePhrase(rng: Rng): string {
  return `${rng.pick(CODE_SUBJECTS)}${rng.pick(CODE_ACTIONS)}`
}

// ---- 五、玩家真實經歷轉「據傳某冒險者在 XX 的時候……」匿名江湖趣聞合成器 ----

export interface SynthesizedAnonymousPlayerRumor {
  tag: string
  headline: string
  body: string
  locationId: string
  locationName: string
  rumor: string
}

const ANON_OPENERS: readonly string[] = [
  '據傳某冒險者在{loc}',
  '傳聞一名不願透露姓名的旅人日前在{loc}',
  '據目擊者稱，有位冒險者前幾日在{loc}',
  '酒館裡最近都在竊竊私語，說某位冒險者在{loc}',
  '本報線人打聽到，有位臉生卻很有膽色的冒險者在{loc}',
]

const ANON_CLOSERS_FAIL: readonly string[] = [
  '路過酒客聽聞後紛紛搖頭嘆氣，隨即給自己又續了半杯麥酒壓驚。',
  '該城公會接待員婉拒透露當事人姓名，只淡淡補了一句：「下次記得多帶兩瓶藥水。」',
  '如今當地酒館已悄悄流傳起這個段子，據說點酒時提這件事能換來掌櫃一聲會心長嘆。',
  '事後有人在城門口撿到一隻落單的靴子，但始終沒有任何冒險者願意站出來認領。',
  '本報編輯部善意提醒：冒險有風險，裝帥須謹慎，真打不過時體面撤退並不丟人。',
]

const ANON_CLOSERS_WIN: readonly string[] = [
  '消息傳開後，酒館裡至少有四名老兵當場把還沒吹完的牛吞回了肚子裡。',
  '當地居民紛紛猜測這位神秘高手究竟是何方神聖，但當事人據說早已深藏功與名溜之大吉。',
  '駐城吟游詩人正連夜改詞傳唱此事，唯獨苦惱於不知道主角大名，只好暫且統稱為「那位猛人」。',
]

/**
 * 將玩家近期真實發生的翻車／吃癟／高光事件（例如打 Boss 打輸、臨陣逃跑、舌戰啞火、做飯炸鍋）
 * 動態合稱為「據傳某冒險者在 XX 的時候……」口吻的第四版匿名江湖趣聞（絕不直接點破主角真名！）。
 */
export function synthesizeAnonymousPlayerRumor(
  state: GameState,
  rng: Rng,
  antic: PlayerAnticRecord,
): SynthesizedAnonymousPlayerRumor {
  const loc = findLocation(antic.locationId ?? state.location) ?? pickSettlement(state, rng)
  const locName = loc.name
  const shop = shopTitle(loc.id, 'tavern').name
  const opener = rng.pick(ANON_OPENERS).replace('{loc}', locName)
  const target = (antic.targetName || '').trim()

  switch (antic.kind) {
    case 'boss_defeat': {
      const boss = target || '當地兇名赫赫的首領'
      const h = rng.pick([
        `據傳某冒險者在${locName}挑戰「${boss}」的時候慘遭團滅式教育`,
        `江湖秘聞：某旅人日前於${locName}硬剛「${boss}」的時候折戟而歸`,
        `傳聞有位冒險者在${locName}向「${boss}」叫陣的時候被打得滿地找牙`,
      ])
      const mid = rng.pick([
        `挑戰「${boss}」的時候，開場架勢拉得比王室儀仗還足，結果交手沒多久就被對方連人帶包拍飛出戰場，連滾帶爬逃回城門時據說還咬牙丟下一句「這把不算，我沒吃飽」。`,
        `硬闖「${boss}」地盤的時候自信滿滿，豈料對方一招重擊便讓整場對決提前進入撤退環節；當事人灰頭土臉摸回${shop}時，背上還沾著半斤灰土。`,
        `與「${boss}」正面過招的時候豪氣干雲，不料低估了對方的脾氣與拳頭分量，最後靠著驚人的求生本能狼狽撤出戰圈，令圍觀採藥人看呆了眼。`,
      ])
      return {
        tag: '匿名傳聞',
        headline: h,
        body: `${opener}${mid}${rng.pick(ANON_CLOSERS_FAIL)}`,
        locationId: loc.id,
        locationName: locName,
        rumor: clampShortRumor(`聽說有人在${locName}打${boss}翻車了`, 16),
      }
    }
    case 'combat_defeat': {
      const foe = target || '野外魔物'
      const h = rng.pick([
        `據傳某冒險者在${locName}清剿「${foe}」的時候大意翻車`,
        `傳聞有位旅人在${locName}與「${foe}」交手的時候慘遭反殺`,
      ])
      const mid = rng.pick([
        `與「${foe}」交手的時候疑似走神分心，反被對方追著滿山坡抱頭鼠竄，害路過商隊差點以為當地新開了越野長跑賽。`,
        `對付「${foe}」的時候輕敵大意，結果被揍得鼻青臉腫一路逃回城內，據說連藥鋪學徒看了都默默遞上一整捆繃帶。`,
      ])
      return {
        tag: '匿名傳聞',
        headline: h,
        body: `${opener}${mid}${rng.pick(ANON_CLOSERS_FAIL)}`,
        locationId: loc.id,
        locationName: locName,
        rumor: clampShortRumor(`某冒險者在${locName}被${foe}追著跑`, 16),
      }
    }
    case 'combat_fled': {
      const foe = target || '強敵'
      const h = rng.pick([
        `據傳某冒險者在${locName}遭遇「${foe}」的時候展現神級撤退步法`,
        `傳聞某旅人在${locName}面見「${foe}」的時候三秒內果斷戰術轉進`,
      ])
      const mid = rng.pick([
        `撞見「${foe}」的時候，僅與對方對視三秒便腳底抹油撒腿狂奔，邊跑還邊高喊「戰術轉進不算輸」，速度之快讓精靈游俠都自嘆弗如。`,
        `遭遇「${foe}」的時候果斷選擇留得青山在，一路翻坡越嶺跑得塵土飛揚，連追在後頭的魔物都因喘不上氣被迫原地放棄。`,
      ])
      return {
        tag: '江湖趣聞',
        headline: h,
        body: `${opener}${mid}${rng.pick(ANON_CLOSERS_FAIL)}`,
        locationId: loc.id,
        locationName: locName,
        rumor: clampShortRumor(`有人在${locName}見了${foe}拔腿狂奔`, 16),
      }
    }
    case 'boss_victory': {
      const boss = target || '盤踞多時的大首領'
      const h = rng.pick([
        `據傳某冒險者在${locName}單槍匹馬撂倒「${boss}」的時候神色淡定`,
        `神秘高手現身？傳聞某旅人在${locName}斬殺「${boss}」後悄然離去`,
      ])
      const mid = rng.pick([
        `迎戰「${boss}」的時候出手乾脆俐落，硬是將盤踞一方的強敵斬於馬下，完事後拍拍斗篷灰塵便揚長而去，連個名字都沒留下。`,
        `討伐「${boss}」的時候展現出驚人戰力，據稱整場大戰打得天昏地暗，而勝者走進${shop}時竟只平靜地點了一碗熱湯。`,
      ])
      return {
        tag: '匿名傳聞',
        headline: h,
        body: `${opener}${mid}${rng.pick(ANON_CLOSERS_WIN)}`,
        locationId: loc.id,
        locationName: locName,
        rumor: clampShortRumor(`聽說有人在${locName}撂倒了${boss}`, 16),
      }
    }
    case 'debate_loss': {
      const rival = target || '當地名士'
      const h = rng.pick([
        `據傳某冒險者在${locName}與「${rival}」當街舌戰的時候當場啞火`,
        `街頭奇觀：某旅人在${locName}試圖說服「${rival}」的時候反被說教半小時`,
      ])
      const mid = rng.pick([
        `與「${rival}」當街唇槍舌劍的時候，起初口若懸河，不料被對方三句反問直接堵得啞口無言，最後只好假裝低頭繫鞋帶悄悄溜出圍觀人群。`,
        `和「${rival}」據理力爭的時候語速飛快，卻不小心把自己的論點繞進死胡同，反被圍觀街坊笑著送上了「今日最佳捧哏」稱號。`,
      ])
      return {
        tag: '匿名傳聞',
        headline: h,
        body: `${opener}${mid}${rng.pick(ANON_CLOSERS_FAIL)}`,
        locationId: loc.id,
        locationName: locName,
        rumor: clampShortRumor(`有人在${locName}吵架被${rival}懟傻了`, 16),
      }
    }
    case 'debate_win': {
      const rival = target || '城中大人物'
      const h = rng.pick([
        `據傳某冒險者在${locName}與「${rival}」公開辯論的時候大獲全勝`,
        `嘴上功夫了得！傳聞某旅人在${locName}把「${rival}」說得連連點頭`,
      ])
      const mid = rng.pick([
        `與「${rival}」當眾舌戰的時候出口成章、句句直戳要害，硬是把見多識廣的對手說得服服貼貼，圍觀群眾拍手直呼比劇場還過癮。`,
        `和「${rival}」交鋒的時候步步緊逼，幾個回合便扭轉全場風向，當事人離場時留下滿街仍在回味金句的聽客。`,
      ])
      return {
        tag: '江湖趣聞',
        headline: h,
        body: `${opener}${mid}${rng.pick(ANON_CLOSERS_WIN)}`,
        locationId: loc.id,
        locationName: locName,
        rumor: clampShortRumor(`有人在${locName}舌戰贏了${rival}`, 16),
      }
    }
    case 'cook_fail': {
      const h = `據傳某冒險者在${locName}借用灶台做飯的時候炸出半條街黑煙`
      const mid = `下廚料理的時候不知往鍋裡混入了什麼奇門配料，一聲悶響後紫黑色濃煙直衝房樑，把屋頂曬太陽的三隻野貓嚇得連夜搬去鄰街。`
      return {
        tag: '匿名傳聞',
        headline: h,
        body: `${opener}${mid}${rng.pick(ANON_CLOSERS_FAIL)}`,
        locationId: loc.id,
        locationName: locName,
        rumor: clampShortRumor(`聽說有人在${locName}做飯把鍋炸了`, 16),
      }
    }
    case 'fishing_fail': {
      const h = `據傳某冒險者在${locName}水畔枯坐半日垂釣的時候連一根魚鱗都沒見著`
      const mid = `架竿垂釣的時候神情肅穆得宛如悟道高僧，然而浮標一整天紋絲不動，反倒引來幾尾肥魚探出水面好奇端詳這位「會呼吸的新石像」。`
      return {
        tag: '江湖趣聞',
        headline: h,
        body: `${opener}${mid}${rng.pick(ANON_CLOSERS_FAIL)}`,
        locationId: loc.id,
        locationName: locName,
        rumor: clampShortRumor(`有人在${locName}釣魚釣了個寂寞`, 16),
      }
    }
    case 'sell_glut': {
      const goods = target || '成堆雜貨'
      const h = `據傳某冒險者在${locName}傾銷「${goods}」的時候差點把店鋪倉庫撐爆`
      const mid = `走進商鋪售貨的時候，一口氣從行囊裡倒出小山般的「${goods}」，嚇得掌櫃一邊狂撥算盤一邊連聲求饒說庫房真的連下腳的地方都沒了。`
      return {
        tag: '匿名傳聞',
        headline: h,
        body: `${opener}${mid}${rng.pick(ANON_CLOSERS_FAIL)}`,
        locationId: loc.id,
        locationName: locName,
        rumor: clampShortRumor(`某旅人在${locName}賣貨塞爆了掌櫃倉庫`, 16),
      }
    }
    case 'wanted': {
      const h = `據傳某冒險者在${locName}與衛兵打交道的時候鬧出全城追逐大戲`
      const mid = `在城中行事的時候不小心惹毛了巡邏衛兵，雙方在集市巷弄間上演精彩追逐，隔日城門佈告欄上便多了一張畫風極其抽象的匿名畫像。`
      return {
        tag: '匿名傳聞',
        headline: h,
        body: `${opener}${mid}${rng.pick(ANON_CLOSERS_FAIL)}`,
        locationId: loc.id,
        locationName: locName,
        rumor: clampShortRumor(`聽說有人在${locName}被衛兵追著滿街跑`, 16),
      }
    }
    default: {
      const h = `據傳某冒險者在${locName}歷險的時候鬧出一樁令人津津樂道的奇事`
      const mid = `四處奔波的時候留下了「${antic.detail.slice(0, 34)}」這般離奇傳聞，眼下正成為${shop}酒客們下酒的最新談資。`
      return {
        tag: '匿名傳聞',
        headline: h,
        body: `${opener}${mid}${rng.pick(ANON_CLOSERS_FAIL)}`,
        locationId: loc.id,
        locationName: locName,
        rumor: clampShortRumor(`酒館都在聊某冒險者在${locName}的奇事`, 16),
      }
    }
  }
}

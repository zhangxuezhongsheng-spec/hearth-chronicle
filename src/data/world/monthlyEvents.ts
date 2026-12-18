// 埃隆迪亞大陸月度大事件模板庫（100% 原創世界觀：10 則常規動態 + 6 則意外變局 + 3 則原創黑天鵝）
// 嚴格對應 data/world/geography.json 的真實地點／大區／路線／勢力 ID，以及 data/rules/market.json 的貿易類別。

import type {
  EventWorldModifier,
  WorldEventCategory,
  WorldEventSeason,
  WorldEventStage,
  WorldEventTier,
} from '../../engine/worldNewsTypes'

/** 六維約束條件：季節、地理開放度、勢力／世界態、互斥組與單大區負面上限、模板冷卻、題材衰減 */
export interface EventConstraints {
  /** 允許觸發的季節（黑天鵝自動無視季節限制） */
  seasons?: WorldEventSeason[]
  /** 禁止觸發的季節（黑天鵝自動無視季節限制） */
  forbidSeasons?: WorldEventSeason[]
  /** 最早可觸發的絕對月份（0-based，Math.floor((day - 1) / 30)） */
  minMonth?: number
  /** 必須成立的劇情旗標（無 'story:' 前綴） */
  requireFlags?: string[]
  /** 必須不成立的劇情旗標 */
  forbidFlags?: string[]
  /** 額外要求必須已開放的地點 ID（模板的 locationIds 預設都會自動檢查開放度與非園區） */
  requireOpenLocations?: string[]
  /** 互斥組 ID：同組事件不可同時活躍 */
  mutexGroup?: string
  /** 是否屬於該大區的「負面／動盪事件」（單大區同時最多 1 則負面事件） */
  negative?: boolean
  /** 同模板再次觸發的冷卻月數 */
  cooldownMonths: number
  /** 一次性唯一史詩／黑天鵝事件（觸發過後寫入 triggeredUniqueEvents） */
  unique?: boolean
}

export interface WorldEventStageContent {
  /** 該階段見報標題 */
  title: string
  /** 規則層事實摘要（≤50字，離線可用且作為 AI 潤色錨點） */
  factSummary: string
  /** 報紙正文展開（多段敘事，離線可讀） */
  articleBody: string
  /** 本階段生效的世界規則修正 */
  modifiers: EventWorldModifier[]
  /** 街頭路人與酒館 NPC 議論短句（6~16 字） */
  rumorBubbles: {
    general: string[]
    chat: string[]
  }
}

export interface WorldEventTemplate {
  id: string
  tier: WorldEventTier
  category: WorldEventCategory
  /** 世界壓力預算占用：常規 1 / 意外 2 / 黑天鵝 4 */
  stress: number
  /** 基礎抽取權重 */
  weight: number
  regionId: string
  locationIds: string[]
  routeKeys?: string[]
  factionIds?: string[]
  constraints: EventConstraints
  stages: Record<WorldEventStage, WorldEventStageContent>
  resolutions: {
    player: string
    npc_heroes: string
    faction: string
    natural: string
  }
  /** 熟人／關係人劫後餘生寫入 npcLife.news 的範本（{name} 角色名、{place} 地名） */
  npcSurvivorLine: string
  /** P4 商機漣漪簡述 */
  tradeHookHint?: string
}

export const MONTHLY_EVENT_TEMPLATES: readonly WorldEventTemplate[] = [
  // =========================================================================
  // 一、常規動態池（10 則，tier: 'common', stress: 1）
  // =========================================================================
  {
    id: 'evt_snake_creek_collapse',
    tier: 'common',
    category: 'adventurer',
    stress: 1,
    weight: 10,
    regionId: 'central',
    locationIds: ['snake_creek', 'albena'],
    routeKeys: ['albena|snake_creek'],
    factionIds: ['guild', 'aude_federation'],
    constraints: {
      seasons: ['spring', 'summer', 'autumn'],
      mutexGroup: 'central_dungeon',
      negative: true,
      cooldownMonths: 5,
    },
    stages: {
      1: {
        title: '蛇溪洞窟岩壁塌方，公會急募搜救人手',
        factSummary: '蛇溪洞窟中段因地下暗河漲水塌方，數支採礦與探險小隊受困，阿爾貝納公會懸賞搜救。',
        articleBody:
          '本月初，位於奧德聯邦境內的蛇溪洞窟傳出深處岩層鬆動塌方，兩支進入淺中層採掘蛇紋礦與毒囊的冒險者小隊與地面失聯。暗河水位連日上漲，令狹窄的舊坑道更添濕滑暗湧。\n\n阿爾貝納冒險者公會已掛出加急搜救紅榜，除提高當地公會委託報酬外，亦大量收購繩索、火把與解毒藥水。資深嚮導提醒，近期洞內殘留落石未歇，貿然孤身深入極易受困。',
        modifiers: [
          {
            id: 'snake_creek_state_1',
            kind: 'dungeon_state',
            scope: 'location',
            targetId: 'snake_creek',
            subKey: 'collapsed',
            value: 1.25,
            badgeText: '蛇溪洞窟塌方異變・戰利品 +25%',
          },
          {
            id: 'snake_creek_quest_1',
            kind: 'quest_reward_mult',
            scope: 'location',
            targetId: 'albena',
            value: 1.25,
            badgeText: '阿爾貝納公會懸賞 +25%',
          },
          {
            id: 'snake_creek_herb_1',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'albena',
            subKey: 'herb',
            value: 1.22,
            badgeText: '阿爾貝納草藥藥水 +22%',
          },
        ],
        rumorBubbles: {
          general: ['蛇溪洞窟塌了，公會正招搜救隊', '阿爾貝納的傷藥這陣子貴了不少'],
          chat: ['聽說蛇溪裡頭困了兩隊人，賞金挺厚。', '你要去蛇溪洞窟？多備些火把和解毒劑吧。'],
        },
      },
      2: {
        title: '蛇溪塌方掘出古暗道，毒鱗群巢騷動外湧',
        factSummary: '搜救隊在蛇溪塌方處炸開缺口，卻驚動深處毒鱗獸巢穴，阿爾貝納急需戰力壓制。',
        articleBody:
          '連日清障後，來自阿爾貝納的搜救聯隊總算在蛇溪洞窟第二岔道鑿開一條通風窄隙，確認多數受困者仍躲在乾燥岩棚內待援。然而爆破震動同時喚醒了原本盤踞暗河深槽的毒鱗群巢，大量魔物沿新裂隙湧往淺層。\n\n公會執事緊急上調阿爾貝納與蛇溪一帶的清剿賞格，並派員駐守洞口收購解毒草與耐腐皮甲。往返阿爾貝納與蛇溪的小徑如今屢見魔物徘徊，旅人宜結伴而行。',
        modifiers: [
          {
            id: 'snake_creek_state_2',
            kind: 'dungeon_state',
            scope: 'location',
            targetId: 'snake_creek',
            subKey: 'collapsed',
            value: 1.35,
            badgeText: '蛇溪洞窟毒巢騷動・掉落 +35%',
          },
          {
            id: 'snake_creek_quest_2',
            kind: 'quest_reward_mult',
            scope: 'location',
            targetId: 'albena',
            value: 1.35,
            badgeText: '阿爾貝納清剿報酬 +35%',
          },
          {
            id: 'snake_creek_road_2',
            kind: 'encounter_rate',
            scope: 'route',
            targetId: 'albena|snake_creek',
            value: 1.35,
            badgeText: '蛇溪山道魔物出沒 +35%',
          },
          {
            id: 'snake_creek_herb_2',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'albena',
            subKey: 'herb',
            value: 1.3,
            badgeText: '阿爾貝納藥水緊俏 +30%',
          },
        ],
        rumorBubbles: {
          general: ['蛇溪底下的毒蛇全鑽出來了！', '阿爾貝納公會又把清剿賞金調高了'],
          chat: ['塌方把老巢震醒了，現在敢進蛇溪的都是硬骨頭。', '聽說新裂縫裡露出不少古礦石，就是太兇險。'],
        },
      },
      3: {
        title: '蛇溪搜救告一段落，新通風坑道逐步加固',
        factSummary: '蛇溪受困探險者已陸續脫險，工匠正加固新坑道，阿爾貝納物價與委託逐漸回穩。',
        articleBody:
          '在多支冒險隊與工兵隊輪班支撐下，蛇溪洞窟的受困者已全數沿新鑿通道撤出，僅剩零星外溢魔物尚待清點。阿爾貝納商會出資請來矮人工匠架設松木撐梁，塌方處露出的新礦脈反而吸引不少尋寶客摩拳擦掌。\n\n當地草藥價格已從高點回落，公會仍保留少量巡檢補貼以防二次滑坡。',
        modifiers: [
          {
            id: 'snake_creek_quest_3',
            kind: 'quest_reward_mult',
            scope: 'location',
            targetId: 'albena',
            value: 1.1,
            badgeText: '阿爾貝納善後委託 +10%',
          },
          {
            id: 'snake_creek_monster_3',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'albena',
            subKey: 'monster',
            value: 0.88,
            badgeText: '阿爾貝納怪物素材回落 -12%',
          },
        ],
        rumorBubbles: {
          general: ['謝天謝地，蛇溪困住的人都救出來了', '聽說蛇溪新開的坑道藏著好礦'],
          chat: ['蛇溪那場塌方總算收尾了，酒館裡全是劫後餘生請客的。', '現在去蛇溪收素材比上個月便宜些了。'],
        },
      },
    },
    resolutions: {
      player: '在你的奔走馳援與多方配合下，蛇溪塌方受困者全數脫險，坑道迅速重開。',
      npc_heroes: '數支常駐奧德聯邦的銀級冒險隊聯手鑿通副道，將受困同僚平安帶回阿爾貝納。',
      faction: '奧德聯邦工兵與公會聯隊架設支護鋼架，順利封堵湧水並清退毒鱗群。',
      natural: '塌方區經反覆滲水後自行沉降穩定，雖有裝備遺失，受困者皆狼狽循暗溪逃出。',
    },
    npcSurvivorLine: '在{place}一帶遇上蛇溪洞窟塌方風波，雖灰頭土臉卻靠臨機應變平安脫險，事後在酒館連喝了三大杯麥酒壓驚。',
    tradeHookHint: '阿爾貝納急缺草藥與解毒藥水，收購價顯著上浮。',
  },

  {
    id: 'evt_sea_fog_silk_arbitrage',
    tier: 'common',
    category: 'trade',
    stress: 1,
    weight: 10,
    regionId: 'east_sea',
    locationIds: ['tidehaven', 'quanzhou', 'coast_ferry'],
    routeKeys: ['tidehaven|quanzhou', 'coast_ferry|tidehaven'],
    factionIds: ['seven_tides', 'yanye_court'],
    constraints: {
      seasons: ['spring', 'summer'],
      mutexGroup: 'sea_lanes',
      cooldownMonths: 5,
    },
    stages: {
      1: {
        title: '東海平流濃霧鎖航，潮汐與瑔州絲瓷價差拉闊',
        factSummary: '東海暖流交會引發連日濃霧，遠洋商船延誤靠岸，潮汐港絲綢奢侈品看漲、瑔州港壓貨降價。',
        articleBody:
          '暖濕洋流在風痕島與炎華外海交匯，形成綿延數百里的乳白平流霧。七潮議會海務司已下令大型福船與三桅商船降帆緩行，往返潮汐港與瑔州港的遠洋航線平均延誤一日以上，船資亦隨風險水漲船高。\n\n受此影響，潮汐港貨棧內來自大燁的絲綢、青瓷與茶葉迅速告急，買盤溢價高掛；反觀瑔州港碼頭因外運受阻，布匹與奢侈品積壓待售，精明海商已開始暗中籌備冒霧套利。',
        modifiers: [
          {
            id: 'sea_fog_days_1',
            kind: 'route_days_delta',
            scope: 'route',
            targetId: 'tidehaven|quanzhou',
            value: 1,
            badgeText: '潮汐—瑔州航線延誤 +1 天',
          },
          {
            id: 'sea_fog_fare_1',
            kind: 'route_fare_mult',
            scope: 'route',
            targetId: 'tidehaven|quanzhou',
            value: 1.25,
            badgeText: '遠洋船資上浮 +25%',
          },
          {
            id: 'sea_fog_tide_cloth_1',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'tidehaven',
            subKey: 'cloth',
            value: 1.32,
            badgeText: '潮汐港布料絲綢 +32%',
          },
          {
            id: 'sea_fog_tide_lux_1',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'tidehaven',
            subKey: 'luxury',
            value: 1.28,
            badgeText: '潮汐港奢侈品 +28%',
          },
          {
            id: 'sea_fog_qz_cloth_1',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'quanzhou',
            subKey: 'cloth',
            value: 0.78,
            badgeText: '瑔州港壓貨布匹 -22%',
          },
        ],
        rumorBubbles: {
          general: ['東海大霧三天沒散，船期全亂了', '潮汐港的炎華絲綢一天一個價'],
          chat: ['這時候敢從瑔州帶布到潮汐港，一趟就能賺翻。', '聽說船老大正花大價錢請懂風象的領航員呢。'],
        },
      },
      2: {
        title: '濃霧深處鬼礁暗流作祟，玉璘領航船隊開闢霧道',
        factSummary: '濃霧未散且暗礁遇險頻傳，七潮議會重金僱請護航與玉璘引水，兩港套利窗口達至頂峰。',
        articleBody:
          '東海濃霧延續至次月仍未完全消散，數艘心存僥倖的私販帆船在鬼礁帶觸淺，甚至傳出海妖藉霧誘船的驚魂報告。沿海渡口往潮汐港的渡船亦暫時縮減班次。\n\n為免貨棧斷炊，七潮議會與大燁市舶司聯手向玉璘族租借「聽潮螺舟」充當引水先導，並懸賞冒險者登船押運。眼下潮汐港布料與奢侈品溢價逼近四成，瑔州港與萍江府的絲織庫存則急欲出清。',
        modifiers: [
          {
            id: 'sea_fog_days_2',
            kind: 'route_days_delta',
            scope: 'route',
            targetId: 'tidehaven|quanzhou',
            value: 2,
            badgeText: '潮汐—瑔州航線延誤 +2 天',
          },
          {
            id: 'sea_fog_danger_2',
            kind: 'travel_danger',
            scope: 'route',
            targetId: 'tidehaven|quanzhou',
            value: 2,
            badgeText: '東海遠洋霧航危險 +2',
          },
          {
            id: 'sea_fog_tide_cloth_2',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'tidehaven',
            subKey: 'cloth',
            value: 1.4,
            badgeText: '潮汐港布料急缺 +40%',
          },
          {
            id: 'sea_fog_qz_cloth_2',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'quanzhou',
            subKey: 'cloth',
            value: 0.72,
            badgeText: '瑔州港絲布清倉 -28%',
          },
          {
            id: 'sea_fog_quest_2',
            kind: 'quest_reward_mult',
            scope: 'location',
            targetId: 'tidehaven',
            value: 1.25,
            badgeText: '潮汐港護航賞金 +25%',
          },
        ],
        rumorBubbles: {
          general: ['玉璘族的領航舟開進霧海了', '潮汐港的絲綢價錢衝上天啦'],
          chat: ['瑔州那邊絲布堆滿碼頭，潮汐港卻一匹難求。', '霧裡頭聽見歌聲千萬別靠船舷，那是海妖！'],
        },
      },
      3: {
        title: '東風吹散東海海霧，積壓商船百帆齊發',
        factSummary: '季風轉向吹散濃霧，積壓月餘的遠洋船隊陸續入港，潮汐港與瑔州貨價迅速回落平衡。',
        articleBody:
          '隨著清冽季風自東南洋面吹來，盤桓東海近兩月的濃霧終於在晨曦中散盡。瑔州港與潮汐港同時升起放行青旗，數十艘滿載絲綢、瓷器、珊瑚與西陸酒桶的商船排成綿長船列駛入航道。\n\n大批新貨湧入使潮汐港的布匹價格驟降，不少未能及時脫手的囤貨行商叫苦連天，而普通水手與居民總算迎回平價好貨。',
        modifiers: [
          {
            id: 'sea_fog_tide_cloth_3',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'tidehaven',
            subKey: 'cloth',
            value: 0.85,
            badgeText: '潮汐港大批到貨・布料 -15%',
          },
          {
            id: 'sea_fog_fare_3',
            kind: 'route_fare_mult',
            scope: 'route',
            targetId: 'tidehaven|quanzhou',
            value: 0.9,
            badgeText: '海運復常折扣 -10%',
          },
        ],
        rumorBubbles: {
          general: ['霧散了，碼頭上全是剛靠岸的大船', '前陣子囤絲綢的老闆這下賠慘囉'],
          chat: ['海上終於放晴，渡船票也便宜下來了。', '潮汐港這幾天熱鬧得很，碼頭卸貨卸到半夜。'],
        },
      },
    },
    resolutions: {
      player: '在你協助護航破霧的佳話傳開後，兩港商船提前恢復通航，絲瓷貿易圓滿疏通。',
      npc_heroes: '幾位成名海獵手與玉璘引水師聯手驅散霧中海妖，護送主商隊安然抵港。',
      faction: '七潮議會與大燁市舶司聯手派駐引航燈船，在季風到來前穩住了遠洋航道。',
      natural: '東南強季風一夜吹散平流霧，雖然延誤了不少貨期，積壓船隊最終悉數歸航。',
    },
    npcSurvivorLine: '搭船途經{place}時被東海濃霧困在礁海兩日，幸得領航老手帶路才平安上岸，順手還低價撿了幾匹受潮絲綢。',
    tradeHookHint: '瑔州港布匹低價積壓、潮汐港高價急缺，正是跨海倒賣良機。',
  },

  {
    id: 'evt_yanhua_autumn_arena',
    tier: 'common',
    category: 'adventurer',
    stress: 1,
    weight: 10,
    regionId: 'yanhua_south',
    locationIds: ['longan', 'yinghe', 'pingjiang'],
    routeKeys: ['longan|yinghe', 'pingjiang|longan'],
    factionIds: ['yanye_court', 'tidan_khanate'],
    constraints: {
      seasons: ['autumn'],
      mutexGroup: 'yanhua_festival',
      cooldownMonths: 6,
    },
    stages: {
      1: {
        title: '炎華秋市與龍安武擂同啟，南北豪傑雲集',
        factSummary: '大燁龍安府開辦秋季演武擂台，鷹河榷場同步舉辦茶馬秋市，兵甲酒食與皮革交易熱絡。',
        articleBody:
          '金風送爽，大燁龍安府御街與瓦舍同時張燈結綵，一年一度的「炎華秋市演武會」正式揭幕。不僅化龍武夫、靈狐術士紛紛報名登台，連北原媞丹汗國的騎射好手亦跨過鷹河前來切磋。\n\n與此同時，鷹河榷場茶馬大市迎來全年最旺交易期，西陸客商、金墨盟商隊齊聚收購皮革與名駒，龍安城內的佳釀、服飾與良兵一時供不應求。',
        modifiers: [
          {
            id: 'yanhua_autumn_liq_1',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'longan',
            subKey: 'liquor',
            value: 1.25,
            badgeText: '龍安府秋宴佳釀 +25%',
          },
          {
            id: 'yanhua_autumn_wpn_1',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'longan',
            subKey: 'weapon',
            value: 1.2,
            badgeText: '龍安武擂兵器看漲 +20%',
          },
          {
            id: 'yanhua_autumn_lea_1',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'yinghe',
            subKey: 'leather',
            value: 0.78,
            badgeText: '鷹河榷場秋市皮毛 -22%',
          },
          {
            id: 'yanhua_autumn_quest_1',
            kind: 'quest_reward_mult',
            scope: 'location',
            targetId: 'longan',
            value: 1.2,
            badgeText: '龍安府秋會委託賞金 +20%',
          },
        ],
        rumorBubbles: {
          general: ['龍安府的秋市武擂開打啦！', '鷹河榷場今年馬市便宜得很'],
          chat: ['聽說今年有媞丹的馬族豪傑南下踢館，熱鬧得很。', '龍安酒樓連站腳的地方都沒有，酒價漲了一截。'],
        },
      },
      2: {
        title: '龍安武擂決出十強，茶馬商隊滿載南下',
        factSummary: '炎華武擂進入高潮，名匠武器與療傷丹藥熱銷，鷹河至龍安茶馬道商旅絡繹不絕。',
        articleBody:
          '秋市演武會戰至白熱化，十強對決場場拳風劍氣四溢，引得御街觀戰看台座無虛席。各派武館與賭坊開盤如火如荼，城中醫館的跌打金瘡藥與鐵匠鋪的精鍛兵刃被搶購一空。\n\n茶馬路上車馬如龍，鷹河榷場的皮貨、乾酪與龍安、萍江的細茶錦緞雙向暢流，官府亦增派巡騎維安，一路堪稱太平繁華。',
        modifiers: [
          {
            id: 'yanhua_autumn_herb_2',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'longan',
            subKey: 'herb',
            value: 1.28,
            badgeText: '龍安傷藥丹散搶手 +28%',
          },
          {
            id: 'yanhua_autumn_wpn_2',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'longan',
            subKey: 'weapon',
            value: 1.25,
            badgeText: '龍安兵器需求高漲 +25%',
          },
          {
            id: 'yanhua_autumn_road_2',
            kind: 'encounter_rate',
            scope: 'route',
            targetId: 'longan|yinghe',
            value: 0.75,
            badgeText: '茶馬道官騎巡護・遇敵 -25%',
          },
        ],
        rumorBubbles: {
          general: ['武擂十強開打了，御街擠得水洩不通', '茶馬道巡騎多，走商安穩得很'],
          chat: ['上台比武的個個下手沒輕重，城裡金瘡藥都賣斷貨了。', '萍江過來的錦緞車隊在龍安賺得盆滿缽滿。'],
        },
      },
      3: {
        title: '秋擂鳴金頒賞，江湖豪客散赴四方',
        factSummary: '炎華秋市武擂圓滿落幕，賽後餘貨與戰損兵甲流入坊市，龍安與鷹河回歸常態。',
        articleBody:
          '伴隨彩幡徐徐降下，本屆龍安秋市演武會正式鳴金頒賞。奪魁者除獲大燁朝廷御賜玉牌外，亦在瓦舍擺下流水席款待各路同道。大批外地武人準備返鄉，紛紛將用不上的備用兵刃與特產在坊市低價出手。\n\n茶馬市集亦隨著北風轉涼逐步收攤，來往客商皆稱今年是個少見的豐收秋市。',
        modifiers: [
          {
            id: 'yanhua_autumn_wpn_3',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'longan',
            subKey: 'weapon',
            value: 0.9,
            badgeText: '賽後坊市兵器小幅回落 -10%',
          },
        ],
        rumorBubbles: {
          general: ['秋市武擂散場了，街上清靜不少', '坊市裡收了不少武人們留下的好貨'],
          chat: ['今年這屆武擂真是精彩，茶館說書的夠講一整冬了。', '趁武人返鄉前去龍安淘貨，能撿著便宜。'],
        },
      },
    },
    resolutions: {
      player: '你在秋市武擂與商路間留下亮眼名聲，龍安茶樓至今仍在傳頌你的身影。',
      npc_heroes: '一名無名化龍槍客與媞丹弓手在決賽激戰百招握手言和，成就今秋佳話。',
      faction: '大燁朝廷與媞丹商使順利簽妥來年茶馬互市約章，秋會賓主盡歡。',
      natural: '秋會隨著霜降自然散場，南北商隊趁初雪前各自滿載歸返。',
    },
    npcSurvivorLine: '在{place}湊了場炎華秋市武擂的熱鬧，和幾名外地武夫切磋兩招後把酒言歡，精神頭足得很。',
    tradeHookHint: '鷹河榷場皮毛大降、龍安府兵器傷藥與美酒齊漲。',
  },

  {
    id: 'evt_ironforge_stariron_vein',
    tier: 'common',
    category: 'trade',
    stress: 1,
    weight: 10,
    regionId: 'north',
    locationIds: ['ironforge', 'greyrock', 'redemption_pit'],
    routeKeys: ['snowridge|ironforge', 'ironforge|greyrock'],
    factionIds: ['dwarf_clans'],
    constraints: {
      seasons: ['autumn', 'winter', 'spring'],
      mutexGroup: 'north_mine',
      cooldownMonths: 6,
    },
    stages: {
      1: {
        title: '鐵爐堡深脈掘出星鐵母礦，萬爐徹夜開鍛',
        factSummary: '矮人礦師在鐵爐堡深層掘出富集星鐵母礦，北境金屬原礦驟降、鍛造大軍急缺糧酒。',
        articleBody:
          '北境鐵爐堡傳來振奮山谷的捷報——銅鬚與玄鐵兩大氏族在深層橫坑鑿穿花崗岩壁，赫然發現一條泛著銀藍微光的「星鐵母礦脈」。消息一出，整座地下大城鍛爐全開，連夜鎚聲震耳欲聾。\n\n隨著大批高純度原礦源源運出，鐵爐堡的礦石與金屬價格顯著下探；與此同時，連軸轉的矮人鐵匠們消耗了海量烈酒與乾糧，運糧入北的商隊利潤水漲船高。',
        modifiers: [
          {
            id: 'stariron_metal_1',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'ironforge',
            subKey: 'metal',
            value: 0.72,
            badgeText: '鐵爐堡礦石金屬 -28%',
          },
          {
            id: 'stariron_liq_1',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'ironforge',
            subKey: 'liquor',
            value: 1.32,
            badgeText: '鐵爐堡烈酒大缺 +32%',
          },
          {
            id: 'stariron_grain_1',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'ironforge',
            subKey: 'grain',
            value: 1.22,
            badgeText: '鐵爐堡糧食需求 +22%',
          },
        ],
        rumorBubbles: {
          general: ['矮人在鐵爐堡挖出星鐵母礦了！', '運酒去鐵爐堡，矮人出價大方得很'],
          chat: ['現在鐵爐堡的精鐵錠便宜得像白撿，鍛匠都瘋了。', '矮人熬夜打鐵，把酒窖都快喝空啦。'],
        },
      },
      2: {
        title: '北境星鐵名器批量出爐，商旅蜂擁赴鐵爐堡採購',
        factSummary: '首批星鐵精鍛兵甲面世，鐵爐堡兵器防具性價比大增，雪嵴山道商車排成長龍。',
        articleBody:
          '經過整月精煉退火，鐵爐堡大鍛廳終於交出第一批以星鐵母礦合金打造的兵刃與板甲。這些新裝備韌度出眾且略帶魔導親和，令萊茵帝國軍需官與各方冒險者蜂擁北上。\n\n雪嵴哨站通往鐵爐堡的山道上貨車鱗次櫛比，因大宗礦石與成器湧出，當地金屬與護具皆有誘人折扣；唯獨深贖之穴邊緣因爆破採礦驚動了地底石魔，矮人正高價徵召礦脈護衛。',
        modifiers: [
          {
            id: 'stariron_metal_2',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'ironforge',
            subKey: 'metal',
            value: 0.75,
            badgeText: '鐵爐堡原礦持續便宜 -25%',
          },
          {
            id: 'stariron_wpn_2',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'ironforge',
            subKey: 'weapon',
            value: 0.84,
            badgeText: '鐵爐堡星鐵兵器特惠 -16%',
          },
          {
            id: 'stariron_armor_2',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'ironforge',
            subKey: 'armor',
            value: 0.84,
            badgeText: '鐵爐堡精鍛防具特惠 -16%',
          },
          {
            id: 'stariron_quest_2',
            kind: 'quest_reward_mult',
            scope: 'location',
            targetId: 'ironforge',
            value: 1.2,
            badgeText: '鐵爐堡礦道護衛賞金 +20%',
          },
        ],
        rumorBubbles: {
          general: ['鐵爐堡的新一批星鐵甲出爐了！', '雪嵴山道全是南下來買鐵器的商車'],
          chat: ['想換好裝備就趁現在去鐵爐堡，比平常省一大筆。', '矮人一邊打鐵一邊懸賞清地底石魔呢。'],
        },
      },
      3: {
        title: '星鐵富礦轉入精細開採，北境鐵價趨於平穩',
        factSummary: '星鐵母礦主脈進入長遠配額開採，矮人氏族論功行賞，鐵爐堡市場恢復常態。',
        articleBody:
          '矮人長老院正式頒布星鐵配額令，將主脈轉為細水長流的深井開採，以確保氏族未來十年的軍工底氣。連月加班的鍛匠總算輪休，鐵爐堡各酒館連擺三日慶功麥酒宴，金屬與糧酒價位亦平穩回歸日常。',
        modifiers: [
          {
            id: 'stariron_metal_3',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'ironforge',
            subKey: 'metal',
            value: 0.9,
            badgeText: '鐵爐堡金屬餘惠 -10%',
          },
        ],
        rumorBubbles: {
          general: ['矮人把星鐵礦設了配額，礦價回穩了', '鐵爐堡大擺慶功酒宴呢'],
          chat: ['這一波星鐵潮讓矮人氏族又富了一圈。', '之前囤了星鐵錠的商行這回賺麻了。'],
        },
      },
    },
    resolutions: {
      player: '你在礦道護衛與物資運補中立下功勞，矮人長老記下了你的名字。',
      npc_heroes: '幾隊身手了得的北境冒險者替氏族清空地底石魔，保住了星鐵主坑。',
      faction: '矮人氏族聯盟順利完成主脈支護與配額立法，北境鍛業聲威大振。',
      natural: '富礦熱潮隨著表層礦石採盡自然退燒，鍛城重回有條不紊的節奏。',
    },
    npcSurvivorLine: '趁著{place}星鐵開礦潮接了幾趟護礦活計，雖被地底石魔震麻了虎口，卻也分到一筆頗豐的紅利。',
    tradeHookHint: '鐵爐堡原礦與兵甲大跌、烈酒與糧食大漲，南北對流獲利可觀。',
  },

  {
    id: 'evt_withered_sulfur_ashstorm',
    tier: 'common',
    category: 'disaster',
    stress: 1,
    weight: 9,
    regionId: 'south',
    locationIds: ['ashport', 'bloodplume', 'moltenhold'],
    routeKeys: ['bloodplume|ashport', 'bloodplume|moltenhold'],
    factionIds: ['demon_council'],
    constraints: {
      seasons: ['summer', 'autumn'],
      mutexGroup: 'south_weather',
      negative: true,
      cooldownMonths: 5,
    },
    stages: {
      1: {
        title: '枯萎荒原紅硫灰暴席捲，灰港商道受阻',
        factSummary: '南境熔岩裂口噴發引發紅硫灰暴，血羽至灰港商道能見度驟降，糧水與濾毒藥劑緊俏。',
        articleBody:
          '南境枯萎荒原深處的數座硫磺氣孔於本月初同時噴湧，強熱風捲起赤紅火山灰，形成遮天蔽日的「紅硫灰暴」。血羽城堡通往灰港鎮與熔火堡壘的荒原商路黃沙漫天，行旅須戴濕巾護口鼻方能勉強前行。\n\n灰港鎮作為荒原對外唯一穩定商港，近來進城駝隊銳減，城中淨水、糧食與解毒抗灼草藥應聲看漲。',
        modifiers: [
          {
            id: 'sulfur_danger_1',
            kind: 'travel_danger',
            scope: 'region',
            targetId: 'south',
            value: 2,
            badgeText: '南境紅硫灰暴・行旅危險 +2',
          },
          {
            id: 'sulfur_days_1',
            kind: 'route_days_delta',
            scope: 'route',
            targetId: 'bloodplume|ashport',
            value: 1,
            badgeText: '血羽—灰港商道延誤 +1 天',
          },
          {
            id: 'sulfur_grain_1',
            kind: 'price_mult',
            scope: 'region',
            targetId: 'south',
            subKey: 'grain',
            value: 1.28,
            badgeText: '南境糧食緊缺 +28%',
          },
          {
            id: 'sulfur_herb_1',
            kind: 'price_mult',
            scope: 'region',
            targetId: 'south',
            subKey: 'herb',
            value: 1.25,
            badgeText: '南境清肺草藥 +25%',
          },
        ],
        rumorBubbles: {
          general: ['南境又颳紅硫灰暴，天都是暗紅的', '灰港鎮的糧價和藥水價都飆了'],
          chat: ['沒帶夠水和防毒巾，這陣子千萬別硬闖血羽大道。', '聽說灰暴過後地面會露出不少火晶碎屑呢。'],
        },
      },
      2: {
        title: '灰暴捲出熾岩魔群，灰港鎮高價懸賞護糧隊',
        factSummary: '紅硫灰暴引來嗜熱魔物沿商道覓食，灰港與血羽商會聯合加價招募押糧冒險者。',
        articleBody:
          '紅硫灰暴進入第二個月仍未平息，炙熱灰雲更吸引了大量熔岩爬蟲與灰燼獵犬離開裂谷，沿著商隊氣味在血羽與灰港間伏擊落單旅人。腐沼村一帶亦因酸灰沉降而藥圃受損。\n\n灰港鎮中立商盟緊急貼出高薪護糧榜，凡從珊瑚灣運糧入港或護送駝隊進血羽者，皆可領取額外補貼。',
        modifiers: [
          {
            id: 'sulfur_enc_2',
            kind: 'encounter_rate',
            scope: 'region',
            targetId: 'south',
            value: 1.35,
            badgeText: '南境灰暴魔物活躍 +35%',
          },
          {
            id: 'sulfur_grain_2',
            kind: 'price_mult',
            scope: 'region',
            targetId: 'south',
            subKey: 'grain',
            value: 1.35,
            badgeText: '南境糧食高價急購 +35%',
          },
          {
            id: 'sulfur_quest_2',
            kind: 'quest_reward_mult',
            scope: 'location',
            targetId: 'ashport',
            value: 1.3,
            badgeText: '灰港鎮護商委託 +30%',
          },
        ],
        rumorBubbles: {
          general: ['紅灰裡全是被熱浪引出來的魔物', '灰港商盟出大錢找人押糧呢'],
          chat: ['走南境的船商這回靠賣糧食賺了個缽滿盆滿。', '連魔族老兵都在抱怨這場灰暴嗆死人了。'],
        },
      },
      3: {
        title: '荒原風息灰塵落定，商隊清理焦土重開商路',
        factSummary: '紅硫氣孔逐漸沉寂，灰暴散去後留下一層富硫礦灰，南境商道與物價緩步回穩。',
        articleBody:
          '隨著地底氣壓釋放完畢，肆虐兩月的紅硫灰暴終於化作稀薄煙嵐散去。灰港鎮與血羽城堡各自派出除灰隊疏通驛站，不少冒險者趁機在風蝕露出的岩層間拾取煉金硫晶，荒原物價亦隨補給船隊靠岸而漸次平復。',
        modifiers: [
          {
            id: 'sulfur_metal_3',
            kind: 'price_mult',
            scope: 'region',
            targetId: 'south',
            subKey: 'metal',
            value: 0.88,
            badgeText: '南境風蝕露礦・礦石 -12%',
          },
        ],
        rumorBubbles: {
          general: ['南邊的天總算清亮了些', '荒原風過後撿到不少硫磺原石'],
          chat: ['灰暴停了，灰港的糧船一靠岸價錢就掉回來啦。', '這場紅灰讓荒原又荒了幾分，好在沒出大亂子。'],
        },
      },
    },
    resolutions: {
      player: '在你協助護送補給隊穿越灰幕後，灰港與血羽順利度過最艱困的斷糧期。',
      npc_heroes: '幾隊熟諳荒原地形的魔族與人族傭兵輪番開路，擊退了沿途嗜熱魔群。',
      faction: '魔族領主議會調派黑曜法師架起臨時避風陣，穩住了主幹線補給。',
      natural: '氣孔自行熄歇後灰雲散盡，雖有數處驛棚受損，商路很快恢復通行。',
    },
    npcSurvivorLine: '在{place}碰上鋪天蓋地的紅硫灰暴，躲在岩穴裡啃了兩天乾糧才等到風小，倒也順手摸了幾塊品相不錯的火硫晶。',
    tradeHookHint: '南境灰港與血羽極缺糧食與清肺草藥，運糧過去溢價頗高。',
  },

  {
    id: 'evt_forest_herb_bumper',
    tier: 'common',
    category: 'trade',
    stress: 1,
    weight: 10,
    regionId: 'forest',
    locationIds: ['silvermoon', 'mosswhisper', 'windspeak'],
    routeKeys: ['windspeak|silvermoon', 'silvermoon|mosswhisper'],
    factionIds: ['elf_court'],
    constraints: {
      seasons: ['spring', 'summer'],
      mutexGroup: 'forest_ecology',
      cooldownMonths: 5,
    },
    stages: {
      1: {
        title: '古樹森林月露藥草大豐年，銀月採藥令遍發',
        factSummary: '古樹森林自然魔力溫潤充盈，銀月城與苔語村罕見藥草遍野盛放，草藥價跌、採藥商旅雲集。',
        articleBody:
          '今歲古樹森林靈脈舒暢，晨露攜著淡淡銀輝浸潤林間苔床，月露草、星語蘭與止血藤迎來十年難遇的大豐年。精靈王庭難得放寬外來採藥人的入林憑證，苔語村與風語崗哨一時藥簍成山。\n\n大量鮮草上市令古樹森林的草藥與藥水售價大幅下探，不少來自晨光城與萊茵堡的藥師行商正趕往銀月城掃貨。',
        modifiers: [
          {
            id: 'herb_bumper_herb_1',
            kind: 'price_mult',
            scope: 'region',
            targetId: 'forest',
            subKey: 'herb',
            value: 0.68,
            badgeText: '古樹森林草藥藥水 -32%',
          },
          {
            id: 'herb_bumper_goods_1',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'mosswhisper',
            subKey: 'goods',
            value: 1.2,
            badgeText: '苔語村採集器具熱銷 +20%',
          },
        ],
        rumorBubbles: {
          general: ['古樹森林藥草大豐收，銀月城便宜得離譜', '藥師們全往苔語村跑囉'],
          chat: ['趁現在去森林囤些治療藥水，拿到王都轉手穩賺。', '精靈今年脾氣好，連外族採藥人都肯放行呢。'],
        },
      },
      2: {
        title: '銀月煉藥大會開幕，各地藥商齊聚競購月露膏',
        factSummary: '銀月城舉辦精靈煉藥品鑑會，森林藥草持續物美價廉，護送藥車任務報酬提高。',
        articleBody:
          '豐收餘韻未歇，銀月城長老院順勢在古樹穹頂下召開「月露煉藥品鑑會」，吸引眾多學者、精靈德魯伊與人族商賈赴會。苔語村則忙著烘乾壓製成捆草藥，準備裝車運往中央平原與西部荒野。\n\n由於滿載珍貴藥材的貨車頻遭林邊山匪覬覦，風語崗哨與銀月公會皆提高了護送與林間巡邏的賞格。',
        modifiers: [
          {
            id: 'herb_bumper_herb_2',
            kind: 'price_mult',
            scope: 'region',
            targetId: 'forest',
            subKey: 'herb',
            value: 0.72,
            badgeText: '古樹森林藥材持續平價 -28%',
          },
          {
            id: 'herb_bumper_quest_2',
            kind: 'quest_reward_mult',
            scope: 'region',
            targetId: 'forest',
            value: 1.2,
            badgeText: '古樹森林護藥委託 +20%',
          },
          {
            id: 'herb_bumper_lux_2',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'silvermoon',
            subKey: 'luxury',
            value: 1.18,
            badgeText: '銀月品鑑會精品看漲 +18%',
          },
        ],
        rumorBubbles: {
          general: ['銀月城開煉藥品鑑會，香飄十里', '風語崗哨外頭停滿了裝藥的大車'],
          chat: ['這批月露草品質極好，做成藥水多賣三成價都搶著要。', '森林公會正招人護送藥車回萊茵堡呢。'],
        },
      },
      3: {
        title: '藥草季尾聲封山養林，古樹林重歸靜謐',
        factSummary: '精靈王庭結束採藥開放期，外來客商陸續滿載離去，古樹森林藥價小幅回升。',
        articleBody:
          '隨著花期將盡，精靈巡林客吹響歸林號角，宣布今年採藥盛季圓滿收官。滿載乾藥與香膏的商隊陸續駛離風語崗哨，古樹森林重回幽靜，唯留林間淡淡草木餘香。',
        modifiers: [
          {
            id: 'herb_bumper_herb_3',
            kind: 'price_mult',
            scope: 'region',
            targetId: 'forest',
            subKey: 'herb',
            value: 0.88,
            badgeText: '古樹森林尾季藥草 -12%',
          },
        ],
        rumorBubbles: {
          general: ['精靈收起採藥令了，今年真是大豐年', '各地藥鋪這下存夠一整年的草藥了'],
          chat: ['錯過這回豐年，想買這麼便宜的藥水又得等好幾年囉。', '森林安靜下來了，精靈們還是喜歡清淨。'],
        },
      },
    },
    resolutions: {
      player: '你在採藥季協助巡林護商，精靈與藥商們都對你的信譽讚不絕口。',
      npc_heroes: '精靈遊俠與外來冒險者攜手清除了林緣劫匪，藥車全數平安出林。',
      faction: '精靈王庭以優雅有序的配額管理完成豐收季，外匯與名望雙收。',
      natural: '花期自然謝幕後靈脈歸於平緩，豐收藥材順利流通至大陸各地。',
    },
    npcSurvivorLine: '趁著{place}藥草大豐年進林採了好幾背簍月露草，沒遇上什麼兇險，反倒和精靈藥師學了兩手辨草訣竅。',
    tradeHookHint: '古樹森林草藥與藥水跌價逾三成，搬運至中央或南境利潤豐厚。',
  },

  {
    id: 'evt_caravan_escort_shortage',
    tier: 'common',
    category: 'adventurer',
    stress: 1,
    weight: 10,
    regionId: 'central',
    locationIds: ['rhineburg', 'dawnlight', 'rivervale'],
    routeKeys: ['rhineburg|dawnlight', 'rivervale|dawnlight'],
    factionIds: ['rhine_empire', 'dawn_kingdom', 'guild'],
    constraints: {
      seasons: ['spring', 'autumn', 'winter'],
      mutexGroup: 'central_roads',
      negative: true,
      cooldownMonths: 5,
    },
    stages: {
      1: {
        title: '兩都主商道盜蹤頻現，大商隊急缺護鏢好手',
        factSummary: '萊茵堡與晨光城官道接連出現流寇劫車，商會高薪急徵護鏢，沿線公會懸賞上調。',
        articleBody:
          '近來連接萊茵堡與晨光城的帝國—王國主商道頗不平靜，一夥自稱「灰鴉幫」的騎馬流寇趁晨霧與林蔭拐彎處頻頻突襲散商，數批布匹與日用品被洗劫一空。\n\n各大行商聯會連夜向兩都及河谷鎮的冒險者公會追加懸賞，急缺肯隨車壓陣的護鏢好手；受盜患牽連，部分外地貨物運費見漲，行路者務必提防埋伏。',
        modifiers: [
          {
            id: 'escort_enc_1',
            kind: 'encounter_rate',
            scope: 'route',
            targetId: 'rhineburg|dawnlight',
            value: 1.4,
            badgeText: '兩都主商道遇敵率 +40%',
          },
          {
            id: 'escort_danger_1',
            kind: 'travel_danger',
            scope: 'route',
            targetId: 'rhineburg|dawnlight',
            value: 1,
            badgeText: '萊茵—晨光商道危險 +1',
          },
          {
            id: 'escort_quest_1',
            kind: 'quest_reward_mult',
            scope: 'location',
            targetId: 'rhineburg',
            value: 1.25,
            badgeText: '萊茵堡護鏢委託 +25%',
          },
          {
            id: 'escort_quest_1b',
            kind: 'quest_reward_mult',
            scope: 'location',
            targetId: 'dawnlight',
            value: 1.25,
            badgeText: '晨光城護鏢委託 +25%',
          },
        ],
        rumorBubbles: {
          general: ['灰鴉幫在兩都官道上搶了三支商隊', '萊茵堡跟晨光城都在高價招護鏢呢'],
          chat: ['現在商隊寧可多出三成工錢，也不敢不帶冒險者上路。', '那夥流寇騎快馬打完就跑，正規騎兵都很難追上。'],
        },
      },
      2: {
        title: '商聯重金懸賞灰鴉首領，兩國聯騎合圍丘陵',
        factSummary: '灰鴉幫劫案升級，商聯與兩國駐軍聯手圍剿，官道沿線日用品微漲而公會賞金飆升。',
        articleBody:
          '灰鴉幫愈發猖獗，竟連帶甲馬車都敢設障攔截，逼得萊茵帝國與晨曦王國罕見地放下門戶之見，簽署臨時聯合緝盜令。兩國輕騎與大批接榜冒險者正分進合擊，搜查丘陵間的廢棄獵屋。\n\n受商路延滯影響，中央平原多座城鎮的日用品與布匹價格小幅上浮，反倒讓河谷鎮的中轉客棧生意爆滿。',
        modifiers: [
          {
            id: 'escort_enc_2',
            kind: 'encounter_rate',
            scope: 'route',
            targetId: 'rhineburg|dawnlight',
            value: 1.5,
            badgeText: '兩都商道緝盜激戰・遇敵 +50%',
          },
          {
            id: 'escort_quest_2',
            kind: 'quest_reward_mult',
            scope: 'region',
            targetId: 'central',
            value: 1.25,
            badgeText: '中央平原清匪賞金 +25%',
          },
          {
            id: 'escort_goods_2',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'dawnlight',
            subKey: 'goods',
            value: 1.2,
            badgeText: '晨光城日用品微漲 +20%',
          },
        ],
        rumorBubbles: {
          general: ['萊茵跟晨曦聯手圍剿灰鴉幫啦', '公會把抓流寇的賞金又抬高一截'],
          chat: ['這回灰鴉幫踢到鐵板，兩國騎兵都出動了。', '要是能順手接幾張清匪榜，這個月盤纏就不愁了。'],
        },
      },
      3: {
        title: '灰鴉幫巢穴遭搗毀，兩都官道恢復暢行',
        factSummary: '流寇主力潰散、贓物部分追回，萊茵堡至晨光城官道重歸平穩，巡邏力度維持充沛。',
        articleBody:
          '歷經數場丘陵追逐戰，灰鴉幫的藏身谷地終遭查抄，多名頭目束手就擒。兩國商會聯手出資在官道沿線加建三座烽燧哨亭，商車再度川流不息，連旅費與貨物運價亦隨之回落。',
        modifiers: [
          {
            id: 'escort_enc_3',
            kind: 'encounter_rate',
            scope: 'route',
            targetId: 'rhineburg|dawnlight',
            value: 0.85,
            badgeText: '兩都官道加哨・遇敵 -15%',
          },
        ],
        rumorBubbles: {
          general: ['灰鴉幫的老窩被端掉啦！', '現在走兩都官道可比前陣子安生多了'],
          chat: ['官道上新修了好幾座哨亭，流寇一時半刻不敢冒頭。', '商會這回可算鬆了口氣，酒館裡請了好多護鏢喝大酒。'],
        },
      },
    },
    resolutions: {
      player: '你親身參與護商清匪，令灰鴉幫聞風喪膽，兩都商聯傳書致謝。',
      npc_heroes: '數隊公會老練獵手循馬蹄跡摸清賊巢，一舉配合騎兵端掉灰鴉幫。',
      faction: '萊茵帝國與晨曦王國聯合輕騎完成掃蕩，重整兩都官道哨卡。',
      natural: '灰鴉幫因內部分贓不均自行瓦解，殘黨遁入荒野，商道漸復太平。',
    },
    npcSurvivorLine: '替商隊護鏢途經{place}時遭灰鴉幫騎匪半路劫道，激戰一番把賊人打退，自己只擦破了點皮毛。',
    tradeHookHint: '中央平原公會護鏢與清匪委託賞金全面提高。',
  },

  {
    id: 'evt_rivervale_fish_harvest_fair',
    tier: 'common',
    category: 'trade',
    stress: 1,
    weight: 10,
    regionId: 'central',
    locationIds: ['rivervale', 'soriel', 'novice_village'],
    routeKeys: ['soriel|rivervale', 'rivervale|novice_village'],
    factionIds: ['human_alliance'],
    constraints: {
      seasons: ['spring', 'autumn'],
      mutexGroup: 'central_fair',
      cooldownMonths: 5,
    },
    stages: {
      1: {
        title: '河谷鎮四河漁汛與農市同開，煙火氣冠絕平原',
        factSummary: '聖河支流迎來銀鯉漁汛，河谷鎮三橋農市糧食與鮮貨價廉物美，八方行腳齊聚趕集。',
        articleBody:
          '春暖花開或秋水澄澈之際，環繞平原的聖河支流迎來罕見大漁汛，成群肥美銀鯉逆流而上。河谷鎮漁民與農戶在河岸搭起綿延半里的遮陽棚，糧食、燻魚、乳酪與新釀果酒擺滿長街。\n\n作為中立談判與交通樞紐，河谷鎮的農市吸引索里耶爾與新手村周邊大批採買客，糧食價格大幅親民，反倒讓城中酒館與旅舍的日用品與服飾買氣十足。',
        modifiers: [
          {
            id: 'rivervale_grain_1',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'rivervale',
            subKey: 'grain',
            value: 0.72,
            badgeText: '河谷鎮漁糧大集 -28%',
          },
          {
            id: 'rivervale_goods_1',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'rivervale',
            subKey: 'goods',
            value: 1.18,
            badgeText: '河谷鎮集市日用品熱銷 +18%',
          },
          {
            id: 'rivervale_enc_1',
            kind: 'encounter_rate',
            scope: 'route',
            targetId: 'soriel|rivervale',
            value: 0.8,
            badgeText: '索里耶爾—河谷鎮遊人如織・遇敵 -20%',
          },
        ],
        rumorBubbles: {
          general: ['河谷鎮漁汛來了，烤銀鯉香死個人', '去河谷鎮買糧比平常便宜快三成'],
          chat: ['河岸集市熱鬧得很，連索里耶爾的老爺都派車來買鮮魚。', '這幾天去河谷鎮歇腳，酒館菜餚分量都比平常足！'],
        },
      },
      2: {
        title: '河谷鎮百攤競廚與商隊會市，平原物資活絡',
        factSummary: '河谷農市升格為四方會市，糧食皮毛貨源充沛，吸引各地商旅交換布匹與手工雜貨。',
        articleBody:
          '漁汛熱潮帶動了整片丘陵的鄉鎮交易，河谷鎮長老會順勢舉辦河岸廚藝評比與畜牧會市。來自各村的牧民牽著肥羊、挑著鮮乳趕來換購布匹、鐵鍋與香料，索里耶爾至河谷鎮官道整日馬車不絕。\n\n對精明旅人而言，眼下在河谷鎮低價收進糧食與皮革、轉赴他城或邊鎮脫手，是最穩妥不過的日常營生。',
        modifiers: [
          {
            id: 'rivervale_grain_2',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'rivervale',
            subKey: 'grain',
            value: 0.75,
            badgeText: '河谷鎮糧食平價 -25%',
          },
          {
            id: 'rivervale_lea_2',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'rivervale',
            subKey: 'leather',
            value: 0.84,
            badgeText: '河谷鎮會市皮毛 -16%',
          },
          {
            id: 'rivervale_cloth_2',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'rivervale',
            subKey: 'cloth',
            value: 1.2,
            badgeText: '河谷鎮鄉民搶購布匹 +20%',
          },
        ],
        rumorBubbles: {
          general: ['河谷鎮正在辦河岸百攤廚藝賽呢', '布商把車拉去河谷鎮轉眼就賣光'],
          chat: ['河谷鎮今年豐年大集辦得真體面，糧價實惠得很。', '要補乾糧跟皮具，趁會市還沒散快去河谷鎮吧。'],
        },
      },
      3: {
        title: '銀鯉漁汛漸歇，河谷鎮秋收冬藏各歸常業',
        factSummary: '漁汛退潮、會市圓滿收尾，河谷鎮倉廩充實，糧價平緩回升至尋常水準。',
        articleBody:
          '滿載銀鯉的最後一批漁船靠岸收網，熱鬧近兩月的河谷鎮農市緩緩落幕。家家戶戶簷下掛滿風乾魚乾與麥穗，市集空地清掃一新，唯有河風裡仍殘留幾分烘焙麥餅的暖香。',
        modifiers: [
          {
            id: 'rivervale_grain_3',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'rivervale',
            subKey: 'grain',
            value: 0.9,
            badgeText: '河谷鎮餘糧略廉 -10%',
          },
        ],
        rumorBubbles: {
          general: ['河谷鎮漁汛過了，今年家家倉庫都滿著', '集市散了，河岸又清靜回來囉'],
          chat: ['前陣子在河谷鎮買的燻銀鯉真下酒，可惜沒多囤幾條。', '好年景啊，但願來年也是這般風調雨順。'],
        },
      },
    },
    resolutions: {
      player: '你在河谷鎮會市留下好人緣，鎮民提起今年漁汛總會順口誇讚幾句。',
      npc_heroes: '幾位休整中的冒險者主動替集市巡夜防扒手，讓大集全程零失竊。',
      faction: '人類諸國聯盟中立議事官妥善協調攤稅，河谷鎮迎來近年最興旺的一季。',
      natural: '漁汛隨水溫變化自然退去，豐饒的糧魚足以滋養整個中央平原。',
    },
    npcSurvivorLine: '在{place}趕上難得的四河漁汛農市，大快朵頤了一頓烤銀鯉，還順手幫攤主搬了兩筐鮮果。',
    tradeHookHint: '河谷鎮糧食與皮毛走低、布匹與日用品暢銷，適合近線套利。',
  },

  {
    id: 'evt_dawnlight_royal_salon',
    tier: 'common',
    category: 'politics',
    stress: 1,
    weight: 9,
    regionId: 'central',
    locationIds: ['dawnlight', 'soriel'],
    routeKeys: ['soriel|dawnlight'],
    factionIds: ['dawn_kingdom'],
    constraints: {
      seasons: ['spring', 'winter'],
      mutexGroup: 'central_court',
      cooldownMonths: 6,
    },
    stages: {
      1: {
        title: '晨光城王庭金盞沙龍盛啟，華服佳釀一席難求',
        factSummary: '晨曦王國王都舉辦季會沙龍，貴族名流雲集，奢侈品、華服與陳年佳釀價格急漲。',
        articleBody:
          '晨曦王國宮廷宣禮官於晨光城金盞廣場宣讀請帖，為期兩月的「王庭金盞沙龍」盛大揭幕。來自中央諸國的男爵、伯爵、詩人與大商行代表紛紛乘飾金馬車入城，王都貴族區夜夜笙歌。\n\n受宴會風潮帶動，晨光城內的珠寶奢侈品、體面禮服與上等陳酒瞬間供不應求；王城衛隊同時加強宮門外圍儀仗與盤查，外來陌生面孔須格外守禮。',
        modifiers: [
          {
            id: 'salon_lux_1',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'dawnlight',
            subKey: 'luxury',
            value: 1.35,
            badgeText: '晨光城奢侈品搶購 +35%',
          },
          {
            id: 'salon_cloth_1',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'dawnlight',
            subKey: 'clothing',
            value: 1.3,
            badgeText: '晨光城禮服華裳 +30%',
          },
          {
            id: 'salon_liq_1',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'dawnlight',
            subKey: 'liquor',
            value: 1.25,
            badgeText: '晨光城名酒看漲 +25%',
          },
          {
            id: 'salon_alert_1',
            kind: 'alert_mod',
            scope: 'location',
            targetId: 'dawnlight',
            value: 1,
            badgeText: '王庭沙龍期間晨光城盤查 +1',
          },
        ],
        rumorBubbles: {
          general: ['晨光城貴族沙龍開了，裁縫鋪排到街尾', '現在拿好酒跟首飾去晨光城準能賣高價'],
          chat: ['聽說沙龍裡一張請帖都被炒到數百白鸛了。', '王都城門查得比平常嚴，貴人多嘛，免不了的。'],
        },
      },
      2: {
        title: '金盞沙龍掀詩辯與聯姻熱潮，王都奇珍行情見頂',
        factSummary: '晨光城沙龍進入辯論與商約簽署高潮，異域珍寶與名酒溢價達至頂峰，外交委託增多。',
        articleBody:
          '金盞沙龍進入第二個月，由單純宴飲轉為暗潮湧動的貴族論政與聯姻相親。多位大貴族私下重金收購來自炎華與東海的稀罕擺件，以求在舞會壓過政敵一頭。\n\n城中公會亦承接了不少護送貴賓、尋回遺失徽章與調查冒牌男爵的體面委託，報酬較往常更為優渥。',
        modifiers: [
          {
            id: 'salon_lux_2',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'dawnlight',
            subKey: 'luxury',
            value: 1.4,
            badgeText: '晨光城珠寶奇珍 +40%',
          },
          {
            id: 'salon_liq_2',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'dawnlight',
            subKey: 'liquor',
            value: 1.28,
            badgeText: '晨光城宴會佳釀 +28%',
          },
          {
            id: 'salon_quest_2',
            kind: 'quest_reward_mult',
            scope: 'location',
            targetId: 'dawnlight',
            value: 1.2,
            badgeText: '晨光城王都委託 +20%',
          },
        ],
        rumorBubbles: {
          general: ['沙龍上兩位伯爵吵翻天，差點決鬥', '晨光城珠寶行的貨櫃全賣空囉'],
          chat: ['有個假男爵在舞會上被當場拆穿，笑死整個王都。', '若是身上有爵位，這陣子去晨光城可體面得很。'],
        },
      },
      3: {
        title: '王庭沙龍閉幕贈別，貴族舊裳名酒流入典當行',
        factSummary: '金盞沙龍圓滿收官，外地貴族打道回府，晨光城奢侈品與服飾行情回落平穩。',
        articleBody:
          '最後一場燭光假面舞會散場後，王庭金盞沙龍宣告圓滿閉幕。各國使節與外地領主車隊陸續出城，王都戒備恢復常態，許多貴族在舞會後汰換下來的錦袍與未拆封名酒流入市面，價格反倒比平日實惠幾分。',
        modifiers: [
          {
            id: 'salon_cloth_3',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'dawnlight',
            subKey: 'clothing',
            value: 0.9,
            badgeText: '晨光城宴後服飾回落 -10%',
          },
        ],
        rumorBubbles: {
          general: ['沙龍結束了，晨光城馬車少了一半', '王都城門盤查鬆下來囉'],
          chat: ['這屆沙龍簽了好幾筆大商約，酒館裡都在猜誰升官發財。', '現在去晨光城逛裁縫店不用排長隊了。'],
        },
      },
    },
    resolutions: {
      player: '你在沙龍期間展現的風度與手腕成為王都佳話，不少貴族記住了你的名號。',
      npc_heroes: '幾名王國騎士與公會名宿妥善化解了舞會失竊案，保住了沙龍體面。',
      faction: '晨曦王國王庭藉沙龍穩固了與聖環教廷及奧德聯邦的外交默契。',
      natural: '沙龍隨季節更迭順利散場，留下滿城茶餘飯後的貴族軼聞。',
    },
    npcSurvivorLine: '在{place}碰上王庭金盞沙龍盛會，雖未擠進內廳，倒也在外場結識了幾名出手闊綽的貴族幕僚。',
    tradeHookHint: '晨光城高價搶購奢侈品、華服與美酒，適合從港市或阿爾貝納運貨。',
  },

  {
    id: 'evt_arcane_academy_trial',
    tier: 'common',
    category: 'mana_anomaly',
    stress: 1,
    weight: 9,
    regionId: 'central',
    locationIds: ['dawnlight', 'mist_abbey', 'silvermoon'],
    routeKeys: ['dawnlight|mist_abbey'],
    factionIds: ['dawn_kingdom', 'elf_court'],
    constraints: {
      seasons: ['summer', 'autumn', 'winter'],
      mutexGroup: 'arcane_event',
      cooldownMonths: 6,
    },
    stages: {
      1: {
        title: '晨光與銀月魔導聯合競試，秘法卷軸需求暴漲',
        factSummary: '兩大魔導學府於晨光城舉行聯合考校，魔法物品與怪物魔核行情急升，晨霧修道院作試煉場。',
        articleBody:
          '晨曦王國魔導院與精靈王庭星輝書院宣布舉辦三年一度的「聯合魔導競試」，數百名年輕法師與煉金學徒齊聚晨光城，並以城郊晨霧修道院遺址作為外場試煉點。\n\n臨考在即，市面上的空白卷軸、法杖配件與穩定魔核被學徒搶購一空，晨光城與銀月城的魔法物品價格節節攀升；試煉餘波亦使晨霧修道院遺址魔素異常活躍。',
        modifiers: [
          {
            id: 'arcane_magic_1',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'dawnlight',
            subKey: 'magic',
            value: 1.34,
            badgeText: '晨光城魔法物品 +34%',
          },
          {
            id: 'arcane_monster_1',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'dawnlight',
            subKey: 'monster',
            value: 1.24,
            badgeText: '晨光城怪物魔核素材 +24%',
          },
          {
            id: 'arcane_dungeon_1',
            kind: 'dungeon_state',
            scope: 'location',
            targetId: 'mist_abbey',
            subKey: 'anomaly',
            value: 1.25,
            badgeText: '晨霧修道院魔導共振・掉落 +25%',
          },
        ],
        rumorBubbles: {
          general: ['魔導學院聯合大考，卷軸全賣斷貨了', '晨霧修道院晚上老冒藍光，是法師在試法'],
          chat: ['學徒們為了過考啥都肯買，怪物素材這陣子可值錢了。', '聽說銀月城派來的精靈學徒個個眼高於頂。'],
        },
      },
      2: {
        title: '競試實戰驚現失控法陣，學院高價聘請外援收場',
        factSummary: '晨霧修道院試煉陣受魔力共振干擾，學院緊急懸賞冒險者清剿異化魔像並收購法材。',
        articleBody:
          '聯合競試進入實戰環節，豈料多組高階法術在同一時辰內共鳴，意外喚醒了晨霧修道院地底沉睡的舊紀元守衛魔像。幸得導師團及時拉起結界，未釀成傷亡，卻令試煉場不得不暫時移交外援清理。\n\n魔導院當即向公會發出高報酬清場單，同時繼續高價收購修復結界所需的魔法物品與稀有怪物素材。',
        modifiers: [
          {
            id: 'arcane_dungeon_2',
            kind: 'dungeon_state',
            scope: 'location',
            targetId: 'mist_abbey',
            subKey: 'anomaly',
            value: 1.38,
            badgeText: '晨霧修道院魔像甦醒・掉落 +38%',
          },
          {
            id: 'arcane_magic_2',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'dawnlight',
            subKey: 'magic',
            value: 1.38,
            badgeText: '晨光城法材急缺 +38%',
          },
          {
            id: 'arcane_quest_2',
            kind: 'quest_reward_mult',
            scope: 'location',
            targetId: 'dawnlight',
            value: 1.25,
            badgeText: '晨光城學院懸賞 +25%',
          },
        ],
        rumorBubbles: {
          general: ['法師考試把修道院的古魔像吵醒啦！', '學院急著花錢請冒險者去擦屁股呢'],
          chat: ['這群學徒魔力猛是猛，一失控就得靠我們拿刀劍頂上去。', '晨霧修道院現在掉出來的魔導碎片特別多。'],
        },
      },
      3: {
        title: '聯合競試放榜清倉，練習卷軸平價流出市面',
        factSummary: '魔導競試圓滿放榜，結界修復完畢，大批考餘卷軸與法材平價出清。',
        articleBody:
          '失控魔像順利平息後，聯合魔導競試終於張榜公布甲乙名單。通過考核的學徒忙著慶祝，未用完的練習卷軸與多餘魔導耗材被一股腦送往城中商行折價出清，正是冒險者添置法術補給的好時機。',
        modifiers: [
          {
            id: 'arcane_magic_3',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'dawnlight',
            subKey: 'magic',
            value: 0.84,
            badgeText: '晨光城考後卷軸清倉 -16%',
          },
        ],
        rumorBubbles: {
          general: ['魔導大考放榜了，商行一堆便宜卷軸', '修道院的古法陣已經重新封好了'],
          chat: ['考完試的法師學徒急著換酒錢，卷軸打折打得可狠。', '聽說這次頭名被一位沒沒無聞的寒門學徒拿走了。'],
        },
      },
    },
    resolutions: {
      player: '你協助壓制失控魔像、替學院挽回顏面，魔導院導師對你青眼有加。',
      npc_heroes: '幾名資深魔劍士與公會小隊聯手拆解古魔像核心，保住了修道院遺址。',
      faction: '晨光與銀月兩院導師聯手重繪封印符文，順利收束魔力共振。',
      natural: '修道院古魔像在耗盡地脈殘能後自行停機，競試草草收尾卻也無大礙。',
    },
    npcSurvivorLine: '在{place}圍觀魔導聯合競試時差點被失控法陣的氣浪掀翻，所幸閃得快，只燒焦了一小撮衣角。',
    tradeHookHint: '晨光城高價收購魔法物品與怪物素材，考後則有低價卷軸清倉。',
  },

  // =========================================================================
  // 二、意外變局池（6 則，tier: 'unexpected', stress: 2）
  // =========================================================================
  {
    id: 'evt_border_demon_skirmish',
    tier: 'unexpected',
    category: 'war',
    stress: 2,
    weight: 8,
    regionId: 'south',
    locationIds: ['bone_hills', 'soriel', 'bloodplume'],
    routeKeys: ['soriel|bone_hills', 'bone_hills|bloodplume'],
    factionIds: ['demon_council', 'human_alliance', 'holy_ring'],
    constraints: {
      minMonth: 1,
      mutexGroup: 'south_border_war',
      negative: true,
      cooldownMonths: 7,
    },
    stages: {
      1: {
        title: '獸骨荒丘前哨爆發衝突，魔族先鋒試探北進',
        factSummary: '獸骨荒丘南北斥候爆發流血交鋒，魔族強硬派試探北境防線，兵甲糧草看漲、官道高危。',
        articleBody:
          '長期維持脆弱默契的南境前線再起波瀾。魔族領主議會內數名主戰氏族未經全會批准，私自遣出赤甲斥候越過獸骨荒丘界碑，與聖環教廷及人類聯盟的南巡騎兵爆發數起流血前哨戰。\n\n索里耶爾與血羽城堡之間的無人荒道立時風聲鶴唳，商旅稀絕。索里耶爾軍需官與公會迅速提高兵器、防具收購價，並加強南門盤查以防奸細滲透。',
        modifiers: [
          {
            id: 'border_war_danger_1',
            kind: 'travel_danger',
            scope: 'route',
            targetId: 'soriel|bone_hills',
            value: 3,
            badgeText: '索里耶爾—獸骨荒丘戰線危險 +3',
          },
          {
            id: 'border_war_enc_1',
            kind: 'encounter_rate',
            scope: 'route',
            targetId: 'soriel|bone_hills',
            value: 1.55,
            badgeText: '南境前線遇敵率 +55%',
          },
          {
            id: 'border_war_wpn_1',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'soriel',
            subKey: 'weapon',
            value: 1.32,
            badgeText: '索里耶爾戰備兵器 +32%',
          },
          {
            id: 'border_war_arm_1',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'soriel',
            subKey: 'armor',
            value: 1.28,
            badgeText: '索里耶爾護具緊俏 +28%',
          },
          {
            id: 'border_war_alert_1',
            kind: 'alert_mod',
            scope: 'location',
            targetId: 'soriel',
            value: 1,
            badgeText: '索里耶爾戰時警戒 +1',
          },
        ],
        rumorBubbles: {
          general: ['獸骨荒丘又打起來了，魔族先鋒過了界碑', '索里耶爾軍需處正在瘋狂收兵甲'],
          chat: ['聽說只是魔族裡幾家主戰派在試水溫，但前線已經見血了。', '這陣子別往獸骨荒丘走，兩邊斥候見人就射箭。'],
        },
      },
      2: {
        title: '獸骨荒丘拉鋸戰升級，南北雙方急徵傭兵與軍藥',
        factSummary: '前哨衝突擴大為營級拉鋸，獸骨荒丘與索里耶爾懸賞飆升，兵器防具與傷藥全面告急。',
        articleBody:
          '試探性交火未能及時止步，雙方增援陸續開抵獸骨荒丘，沿著乾涸骨谷展開長達數週的拉鋸對峙。雖然血羽城堡的穩健派領主與人類聯盟特使已在暗中遞話尋求停火，但前線傷亡令兩邊都不肯率先退步。\n\n眼下索里耶爾與獸骨荒丘的公會委託報酬雙雙大漲，兵器、護具與治療草藥價格攀至高位；走私商與膽大冒險者正從這場邊境風暴中尋覓機遇。',
        modifiers: [
          {
            id: 'border_war_danger_2',
            kind: 'travel_danger',
            scope: 'route',
            targetId: 'soriel|bone_hills',
            value: 4,
            badgeText: '南境前線戰火危險 +4',
          },
          {
            id: 'border_war_enc_2',
            kind: 'encounter_rate',
            scope: 'route',
            targetId: 'soriel|bone_hills',
            value: 1.7,
            badgeText: '前線斥候交火・遇敵 +70%',
          },
          {
            id: 'border_war_quest_2',
            kind: 'quest_reward_mult',
            scope: 'location',
            targetId: 'soriel',
            value: 1.35,
            badgeText: '索里耶爾前線懸賞 +35%',
          },
          {
            id: 'border_war_wpn_2',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'soriel',
            subKey: 'weapon',
            value: 1.4,
            badgeText: '索里耶爾兵器急缺 +40%',
          },
          {
            id: 'border_war_herb_2',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'bone_hills',
            subKey: 'herb',
            value: 1.38,
            badgeText: '獸骨荒丘軍藥大漲 +38%',
          },
        ],
        rumorBubbles: {
          general: ['獸骨荒丘打成拉鋸戰了，傷兵一批批運回來', '公會開了高價招前線偵察與護糧隊'],
          chat: ['打仗最賺錢的就是鐵匠和藥師，刀劍都快賣空了。', '據說河谷鎮那邊已經有秘密使者在談停戰條件啦。'],
        },
      },
      3: {
        title: '獸骨荒丘簽署停火備忘，前線軍械餘貨回流',
        factSummary: '南北雙方於河谷鎮達成停火撤兵協議，獸骨荒丘恢復通商，冗餘軍械與戰利品流出坊市。',
        articleBody:
          '在人類諸國聯盟與魔族領主議會穩健派的共同施壓下，雙方代表於中立城鎮河谷鎮簽下臨時停火備忘，各自將主力後撤三十里。挑事的魔族先鋒將領亦遭議會訓斥罰俸。\n\n隨著戰事降溫，索里耶爾城門警戒放寬，大批未派上用場的備用軍械與戰場回收素材流入市集，價格回跌。',
        modifiers: [
          {
            id: 'border_war_wpn_3',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'soriel',
            subKey: 'weapon',
            value: 0.9,
            badgeText: '戰後軍械微幅回落 -10%',
          },
          {
            id: 'border_war_danger_3',
            kind: 'travel_danger',
            scope: 'route',
            targetId: 'soriel|bone_hills',
            value: 1,
            badgeText: '前線餘波未清・危險 +1',
          },
        ],
        rumorBubbles: {
          general: ['謝天謝地，獸骨荒丘簽了停火協議', '前線撤兵了，兵甲價錢掉下來囉'],
          chat: ['總算沒打成全面大戰，老百姓哪經得起折騰。', '河谷鎮那場閉門和談，據說吵了整整兩夜。'],
        },
      },
    },
    resolutions: {
      player: '你在前線奔走建功，迅速壓制失控局勢，促成南北雙方提早回到談判桌。',
      npc_heroes: '數名跨種族的銀金級冒險者聯手截斷主戰派補給線，迫使前哨戰提早收兵。',
      faction: '聖環教廷與魔族領主議會穩健派在河谷鎮簽署停火備忘，重申舊界碑協議。',
      natural: '雙方在連月耗損後皆無力擴大戰果，只得各自慘勝撤軍，荒丘留下焦土殘壁。',
    },
    npcSurvivorLine: '在{place}附近不幸捲入南北前哨流矢，幸虧反應機敏鑽進亂石溝脫身，只挨了點皮外傷並無大礙。',
    tradeHookHint: '索里耶爾高價急收兵器護具，獸骨荒丘則重金求購療傷草藥。',
  },

  {
    id: 'evt_forest_pale_spore_quarantine',
    tier: 'unexpected',
    category: 'disaster',
    stress: 2,
    weight: 8,
    regionId: 'forest',
    locationIds: ['windspeak', 'mosswhisper', 'verdant_hollow'],
    routeKeys: ['rhineburg|windspeak', 'windspeak|silvermoon'],
    factionIds: ['elf_court'],
    constraints: {
      seasons: ['spring', 'summer', 'autumn'],
      minMonth: 1,
      mutexGroup: 'forest_ecology',
      negative: true,
      cooldownMonths: 7,
    },
    stages: {
      1: {
        title: '古樹林緣現蒼白菌霧，風語崗哨啟動檢疫封控',
        factSummary: '翠影空洞外溢會令人昏沉的蒼白菌霧，風語崗哨嚴格盤查入林者，草藥急漲、木材受阻。',
        articleBody:
          '古樹森林東南的翠影空洞近日滲出一股異常的「蒼白菌霧」，吸入者雖不致命卻會頭暈嗜睡、魔力滯澀。精靈王庭反應迅捷，立即責令風語崗哨對所有出入林地的商隊與冒險者實施薰香檢疫。\n\n受檢疫延滯影響，進出森林的路程多耗半日至一日，伐木與運木作業暫停令木材看漲，淨化草藥亦一時緊俏。',
        modifiers: [
          {
            id: 'spore_alert_1',
            kind: 'alert_mod',
            scope: 'location',
            targetId: 'windspeak',
            value: 2,
            badgeText: '風語崗哨菌霧檢疫警戒 +2',
          },
          {
            id: 'spore_days_1',
            kind: 'route_days_delta',
            scope: 'route',
            targetId: 'windspeak|silvermoon',
            value: 1,
            badgeText: '林道檢疫延誤 +1 天',
          },
          {
            id: 'spore_dungeon_1',
            kind: 'dungeon_state',
            scope: 'location',
            targetId: 'verdant_hollow',
            subKey: 'quarantine',
            value: 1.3,
            badgeText: '翠影空洞菌霧檢疫・稀有素材 +30%',
          },
          {
            id: 'spore_wood_1',
            kind: 'price_mult',
            scope: 'region',
            targetId: 'forest',
            subKey: 'wood',
            value: 1.32,
            badgeText: '古樹森林木材供應受阻 +32%',
          },
          {
            id: 'spore_herb_1',
            kind: 'price_mult',
            scope: 'region',
            targetId: 'forest',
            subKey: 'herb',
            value: 1.28,
            badgeText: '森林淨化藥草緊俏 +28%',
          },
        ],
        rumorBubbles: {
          general: ['風語崗哨設了檢疫站，進林要先燻藥草', '古樹林邊緣飄出會讓人犯睏的白霧'],
          chat: ['那蒼白菌霧是從翠影空洞漏出來的，精靈緊張得很。', '最近木料不好運出來，木匠鋪都在喊漲價呢。'],
        },
      },
      2: {
        title: '菌霧催生變異菇群，精靈德魯伊高價徵求淨化母菌',
        factSummary: '蒼白菌霧在潮濕林地擴散並異化魔物，銀月城與風語崗哨加賞徵求深入翠影空洞清除母孢。',
        articleBody:
          '連日陰雨令蒼白菌霧擴散至苔語村外圍，少數林間魔獸因長期吸入菌孢而變得狂躁嗜血。精靈大德魯伊查明源頭正是翠影空洞深處異常膨脹的古菌母體，但精靈守衛需分兵維持檢疫線，難以抽身全殲。\n\n王庭破例向冒險者公會發出高價淨林榜，凡能採回變異菌核或清剿母孢者皆重重有賞；同時淨化草藥與火油需求達至高峰。',
        modifiers: [
          {
            id: 'spore_dungeon_2',
            kind: 'dungeon_state',
            scope: 'location',
            targetId: 'verdant_hollow',
            subKey: 'quarantine',
            value: 1.42,
            badgeText: '翠影空洞母孢異化・掉落 +42%',
          },
          {
            id: 'spore_quest_2',
            kind: 'quest_reward_mult',
            scope: 'region',
            targetId: 'forest',
            value: 1.35,
            badgeText: '古樹森林淨林懸賞 +35%',
          },
          {
            id: 'spore_enc_2',
            kind: 'encounter_rate',
            scope: 'route',
            targetId: 'windspeak|silvermoon',
            value: 1.35,
            badgeText: '林道菌獸躁動・遇敵 +35%',
          },
          {
            id: 'spore_herb_2',
            kind: 'price_mult',
            scope: 'region',
            targetId: 'forest',
            subKey: 'herb',
            value: 1.36,
            badgeText: '森林解毒淨化藥草 +36%',
          },
        ],
        rumorBubbles: {
          general: ['精靈破例重金請外族進翠影空洞清菌母！', '苔語村整天燒松枝薰霧呢'],
          chat: ['被菌霧染上的野獸兇得很，不過掉的變異菌核超值錢。', '風語崗哨的精靈最近連日值班，臉色都青了。'],
        },
      },
      3: {
        title: '蒼白母孢遭淨化焚毀，風語檢疫線逐步撤除',
        factSummary: '翠影空洞菌源清除，林間白霧散盡，風語崗哨解除延誤管制、森林恢復暢行。',
        articleBody:
          '隨著翠影空洞底層的蒼白母孢被淨火徹底焚盡，瀰漫古樹林緣近兩月的白霧在一週內顯著消散。精靈醫官確認無殘留孢子後，風語崗哨正式收起檢疫柵欄，久違的伐木車與藥商再度魚貫入林。',
        modifiers: [
          {
            id: 'spore_monster_3',
            kind: 'price_mult',
            scope: 'region',
            targetId: 'forest',
            subKey: 'monster',
            value: 0.9,
            badgeText: '林間戰利品素材回落 -10%',
          },
        ],
        rumorBubbles: {
          general: ['蒼白菌霧散了，風語崗哨重新開放啦', '森林裡總算不用戴藥草口罩走路了'],
          chat: ['聽說清完菌母後，翠影空洞長出了不少珍稀靈芝。', '精靈王庭這回對幫忙的冒險者大方得很。'],
        },
      },
    },
    resolutions: {
      player: '你深入疫區協助斬除母孢，贏得精靈巡林客與苔語村民的誠摯敬意。',
      npc_heroes: '一支精通火焰與淨化術的冒險小隊配合德魯伊潛入翠影空洞，成功焚毀母菌。',
      faction: '精靈王庭動用月井聖水布下淨林儀式，徹底逼退蒼白菌霧。',
      natural: '氣溫驟變與一場傾盆雷雨沖刷掉了大半菌孢，雖有大片林木受損，霧災終歸止息。',
    },
    npcSurvivorLine: '路過{place}時不慎吸了幾口蒼白菌霧，昏昏沉沉在精靈醫棚睡了一整日，喝完苦藥湯後已完全康復。',
    tradeHookHint: '古樹森林檢疫期間木材與淨化草藥雙雙大漲，公會懸賞優渥。',
  },

  {
    id: 'evt_aude_wine_tax_strike',
    tier: 'unexpected',
    category: 'politics',
    stress: 2,
    weight: 8,
    regionId: 'central',
    locationIds: ['albena', 'rhineburg'],
    routeKeys: ['rhineburg|albena', 'soriel|albena'],
    factionIds: ['aude_federation'],
    constraints: {
      minMonth: 1,
      mutexGroup: 'central_politics',
      negative: true,
      cooldownMonths: 7,
    },
    stages: {
      1: {
        title: '奧德聯邦「金酒新稅」引爆罷市，阿爾貝納商行鎖門',
        factSummary: '奧德聯邦議會驟增釀酒與過境商稅，阿爾貝納酒坊商會聯手罷市抗議，酒類與布貨暴漲。',
        articleBody:
          '奧德聯邦財務議院於本月初強行通過《金酒與通商附加稅案》，對阿爾貝納出產的葡萄烈酒與過境奢侈品加徵兩成半重稅。消息公布當日，釀酒行會與半數大商行憤而降下鐵閘，在市政廣場拉起抗議橫幅。\n\n向來以平價佳釀聞名的阿爾貝納一夜之間一酒難求，酒價不降反升，鄰近萊茵堡的酒館老闆亦紛紛囤貨避險；市政衛隊加派人手巡街維持秩序。',
        modifiers: [
          {
            id: 'winetax_liq_1',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'albena',
            subKey: 'liquor',
            value: 1.55,
            badgeText: '阿爾貝納罷市・酒價 +55%',
          },
          {
            id: 'winetax_lux_1',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'albena',
            subKey: 'luxury',
            value: 1.25,
            badgeText: '阿爾貝納商稅轉嫁・奢侈品 +25%',
          },
          {
            id: 'winetax_alert_1',
            kind: 'alert_mod',
            scope: 'location',
            targetId: 'albena',
            value: 1,
            badgeText: '阿爾貝納集會戒備 +1',
          },
        ],
        rumorBubbles: {
          general: ['阿爾貝納酒坊全關門罷市啦！', '奧德聯邦這回加稅加得商人都炸鍋了'],
          chat: ['堂堂釀酒之城居然買不到便宜酒，真是活久見。', '現在把外地酒運進阿爾貝納黑市，能賺翻天呢。'],
        },
      },
      2: {
        title: '酒稅風潮引發私酒暗流，聯邦議會緊急與商盟談判',
        factSummary: '罷市進入僵持，阿爾貝納地下私酒盛行、衛兵嚴查城門，調停與護商委託報酬拉升。',
        articleBody:
          '金酒稅僵局拖入次月，合法酒莊依舊大門緊閉，卻催生出遍布小巷的夜間私酒交易。聯邦議會眼見稅收不增反減、民怨四起，終於軟化姿態邀請商會巨賈展開馬拉松式談判。\n\n談判期間，阿爾貝納城門對貨車抽查嚴格，走萊茵堡至阿爾貝納小道的商旅屢遭盤問；公會與商行則高價徵募中立信使與護衛。',
        modifiers: [
          {
            id: 'winetax_liq_2',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'albena',
            subKey: 'liquor',
            value: 1.65,
            badgeText: '阿爾貝納酒荒高峰 +65%',
          },
          {
            id: 'winetax_liq_2b',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'rhineburg',
            subKey: 'liquor',
            value: 1.25,
            badgeText: '萊茵堡連帶酒價 +25%',
          },
          {
            id: 'winetax_alert_2',
            kind: 'alert_mod',
            scope: 'location',
            targetId: 'albena',
            value: 2,
            badgeText: '阿爾貝納嚴查私酒・警戒 +2',
          },
          {
            id: 'winetax_quest_2',
            kind: 'quest_reward_mult',
            scope: 'location',
            targetId: 'albena',
            value: 1.25,
            badgeText: '阿爾貝納商盟委託 +25%',
          },
        ],
        rumorBubbles: {
          general: ['阿爾貝納晚上到處都在偷運私酒', '聽說聯邦議員快撐不住，準備讓步了'],
          chat: ['連萊茵堡的酒館都跟著漲價，大家天天罵聯邦議會。', '要是你口才好，去阿爾貝納幫商會跑腿準有好價錢。'],
        },
      },
      3: {
        title: '奧德聯邦撤回附加稅，阿爾貝納開倉慶賀酒價跳水',
        factSummary: '議會與商盟達成減稅折衷案，阿爾貝納全城復市開桶狂歡，積壓陳酒大打折扣。',
        articleBody:
          '歷經四晝夜閉門爭辯，奧德聯邦議會正式宣布撤銷金酒附加稅，改以溫和的年終商會捐納替代。判決出爐當晚，阿爾貝納鐘聲大作，所有酒莊齊齊卸下門板，積壓兩月的橡木桶酒傾巢出清，價格創下近年新低！',
        modifiers: [
          {
            id: 'winetax_liq_3',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'albena',
            subKey: 'liquor',
            value: 0.72,
            badgeText: '阿爾貝納復市傾銷・酒價 -28%',
          },
        ],
        rumorBubbles: {
          general: ['金酒稅廢掉了！阿爾貝納全城開酒桶慶祝', '現在阿爾貝納的酒便宜到像白開水'],
          chat: ['商會這回大獲全勝，連帶把兩個月囤的酒全打折清倉了。', '快去阿爾貝納搬幾桶好酒，下個月就沒這價錢囉。'],
        },
      },
    },
    resolutions: {
      player: '你在罷市風波間替各方穿針引線，促成稅案和平落幕，商盟奉你為座上賓。',
      npc_heroes: '幾名享有聲望的民間律師與資深冒險者公開揭露稅案漏洞，逼使議會撤案。',
      faction: '奧德聯邦總議長出面仲裁，以漸進商捐取代苛稅，平息全城怒火。',
      natural: '聯邦國庫因罷市陷入窘境，最終只得草草擱置新稅，留下一地政商裂痕。',
    },
    npcSurvivorLine: '在{place}正好撞上金酒稅罷市，差點被巡街衛兵當成私酒販子盤問半天，總算靠巧舌解釋清楚脫身。',
    tradeHookHint: '阿爾貝納罷市期間酒價暴漲、復市第三月則劇烈跳水清倉。',
  },

  {
    id: 'evt_thorn_corridor_drift',
    tier: 'unexpected',
    category: 'mana_anomaly',
    stress: 2,
    weight: 7,
    regionId: 'forest',
    locationIds: ['thorn_corridor', 'silvermoon', 'rivervale'],
    routeKeys: ['silvermoon|thorn_corridor', 'rhineburg|windspeak'],
    factionIds: ['elf_court', 'guild'],
    constraints: {
      minMonth: 1,
      mutexGroup: 'wandering_dungeon',
      negative: true,
      cooldownMonths: 8,
    },
    stages: {
      1: {
        title: '游移地城「荊棘迴廊」月相暴走，枝蔓探入平原邊境',
        factSummary: '隨月相游移的荊棘迴廊異常偏移，古藤裂隙逼近中央平原與古樹林界線，奇異魔植大肆滋生。',
        articleBody:
          '向來只在新月之夜於古樹森林深處隱現的游移地城「荊棘迴廊」，本月因不明月相潮汐劇烈偏移，外層荊棘門戶竟一路蔓延至萊茵堡與風語崗哨之間的林緣丘陵，連河谷鎮北坡都出現了發光古藤。\n\n精靈王庭與冒險者公會緊急派出斥候標定裂隙座標，警告行旅勿隨意觸碰帶刺花苞；與此同時，迴廊內湧出的稀有魔植與古遺物也令高階探索隊躍躍欲試。',
        modifiers: [
          {
            id: 'thorn_dungeon_1',
            kind: 'dungeon_state',
            scope: 'location',
            targetId: 'thorn_corridor',
            subKey: 'surge',
            value: 1.4,
            badgeText: '荊棘迴廊月相暴走・掉落 +40%',
          },
          {
            id: 'thorn_enc_1',
            kind: 'encounter_rate',
            scope: 'route',
            targetId: 'rhineburg|windspeak',
            value: 1.45,
            badgeText: '林緣官道荊棘魔物 +45%',
          },
          {
            id: 'thorn_monster_1',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'silvermoon',
            subKey: 'monster',
            value: 0.8,
            badgeText: '銀月城魔植素材湧入 -20%',
          },
        ],
        rumorBubbles: {
          general: ['荊棘迴廊撞出來了，林邊長滿發光大藤', '冒險者全跑去荊棘迴廊淘古遺物了'],
          chat: ['那座會自己搬家的地城這回跑太遠了，差點撞進平原。', '聽說裡面掉的魔導花蕊在王都貴得嚇人。'],
        },
      },
      2: {
        title: '荊棘迴廊深門洞開，公會聯合精靈築起釘錨結界',
        factSummary: '荊棘迴廊魔能達到峰值，外溢藤魔襲擾商道，銀月與公會懸賞高漲、法材行情上揚。',
        articleBody:
          '游移地城的空間擾動來到頂點，荊棘迴廊核心門戶在無月之夜轟然洞開，噴吐出大量攜帶古精靈符文的秘寶與暴躁藤魔。為防整座迷宮徹底擠破林界吞沒農田，精靈大法師正於外圍豎起十二根月銀錨柱。\n\n銀月城與河谷鎮公會同步發布高階鎮壓懸賞，城中收購火焰法術卷軸與精鍛伐木斧的喊價節節走高。',
        modifiers: [
          {
            id: 'thorn_dungeon_2',
            kind: 'dungeon_state',
            scope: 'location',
            targetId: 'thorn_corridor',
            subKey: 'surge',
            value: 1.5,
            badgeText: '荊棘迴廊深門洞開・戰利品 +50%',
          },
          {
            id: 'thorn_quest_2',
            kind: 'quest_reward_mult',
            scope: 'location',
            targetId: 'silvermoon',
            value: 1.35,
            badgeText: '銀月城鎮壓懸賞 +35%',
          },
          {
            id: 'thorn_magic_2',
            kind: 'price_mult',
            scope: 'region',
            targetId: 'forest',
            subKey: 'magic',
            value: 1.28,
            badgeText: '古樹森林魔法物品 +28%',
          },
          {
            id: 'thorn_danger_2',
            kind: 'travel_danger',
            scope: 'route',
            targetId: 'rhineburg|windspeak',
            value: 2,
            badgeText: '林緣商道荊棘蔓生・危險 +2',
          },
        ],
        rumorBubbles: {
          general: ['荊棘迴廊的大門全開了，寶貝和怪物一起冒！', '精靈正在林外插月銀柱壓地城呢'],
          chat: ['這可是十年難遇的豐厚地城潮，就是沒火屬性法術別硬衝。', '河谷鎮北坡的農夫們天天拿鐮刀砍自己長出來的古藤。'],
        },
      },
      3: {
        title: '月相回歸正軌，荊棘迴廊緩緩退回森林深處',
        factSummary: '月銀錨柱奏效，荊棘迴廊縮回古樹森林深谷，殘留的月光古藤成為工匠搶手材料。',
        articleBody:
          '在滿月清輝與月銀錨陣的牽引下，肆意伸展的荊棘門戶終於如同退潮般緩緩縮回古樹森林腹地。平原邊緣留下的枯萎魔藤竟蘊含溫潤木魔力，被當地工匠與藥師爭相採集，林緣官道亦重歸平穩。',
        modifiers: [
          {
            id: 'thorn_wood_3',
            kind: 'price_mult',
            scope: 'region',
            targetId: 'forest',
            subKey: 'wood',
            value: 0.85,
            badgeText: '古樹林古藤木料充裕 -15%',
          },
        ],
        rumorBubbles: {
          general: ['荊棘迴廊退回深林裡去囉', '撿到枯萎月藤的農夫小賺了一筆'],
          chat: ['那座迷宮總算安分了，這兩個月進林可刺激得很。', '精靈法師們這下可以好好睡一覺了。'],
        },
      },
    },
    resolutions: {
      player: '你深入荊棘迴廊協助穩住空間裂隙，讓這場游移異變成為大陸傳頌的冒險佳話。',
      npc_heroes: '數隊精銳冒險者聯手斬斷迴廊外溢主藤，配合月銀錨陣將迷宮推回深林。',
      faction: '精靈王庭星輝議會圓滿完成月相牽引術，重新鎖定了荊棘迴廊的軌跡。',
      natural: '月相週期自然更替後，迴廊伴隨一陣空間震顫自行遁隱，外緣丘陵留下數處荒藤殘跡。',
    },
    npcSurvivorLine: '在{place}外圍險些被荊棘迴廊突然張開的藤門捲進去，幸虧揮刀斬斷纏腳藤蔓及時躍出，還順手帶回一朵發光花苞。',
    tradeHookHint: '荊棘迴廊掉落大增，銀月城魔植素材走低而魔法物品看漲。',
  },

  {
    id: 'evt_north_mercenary_missing',
    tier: 'unexpected',
    category: 'adventurer',
    stress: 2,
    weight: 8,
    regionId: 'north',
    locationIds: ['greyrock', 'giants_spine', 'snowridge'],
    routeKeys: ['greyrock|giants_spine', 'ironforge|greyrock'],
    factionIds: ['dwarf_clans', 'guild'],
    constraints: {
      seasons: ['autumn', 'winter', 'spring'],
      minMonth: 1,
      mutexGroup: 'north_crisis',
      negative: true,
      cooldownMonths: 8,
    },
    stages: {
      1: {
        title: '傳奇傭兵團「霜鐵之牙」遠征巨人之嵴失聯',
        factSummary: '名震北境的霜鐵之牙傭兵團深入巨人之嵴逾旬未歸，灰岩堡壘重賞招募雪原搜救與斥候。',
        articleBody:
          '由老牌金級戰士率領、成名十餘年的傳奇傭兵團「霜鐵之牙」，上月尾承接勘測古泰坦遺骨之託深入巨人之嵴，不料突逢北境暴風雪後全隊音訊全無。唯有一隻負傷信鷹掙扎飛回灰岩堡壘，腳筒裡僅夾著半截寫有「冰縫甦醒」的染血羊皮紙。\n\n消息震動北境公會與矮人守軍，灰岩堡壘與雪嵴哨站立刻開出高價搜救榜，城中禦寒毛皮、火油與療傷藥水需求大增。',
        modifiers: [
          {
            id: 'merc_quest_1',
            kind: 'quest_reward_mult',
            scope: 'region',
            targetId: 'north',
            value: 1.3,
            badgeText: '北境公會搜救懸賞 +30%',
          },
          {
            id: 'merc_lea_1',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'greyrock',
            subKey: 'leather',
            value: 1.3,
            badgeText: '灰岩堡壘禦寒皮毛 +30%',
          },
          {
            id: 'merc_dungeon_1',
            kind: 'dungeon_state',
            scope: 'location',
            targetId: 'giants_spine',
            subKey: 'anomaly',
            value: 1.35,
            badgeText: '巨人之嵴冰縫異動・戰利品 +35%',
          },
        ],
        rumorBubbles: {
          general: ['霜鐵之牙整團在巨人之嵴失聯了！', '灰岩堡壘公會開出天價找人去北境搜救'],
          chat: ['連霜鐵之牙都栽在裡面，巨人之嵴肯定出了不得了的東西。', '現在運毛皮跟烈酒上灰岩堡壘，準能賺一大筆。'],
        },
      },
      2: {
        title: '巨人之嵴冰縫傳出號角求援，極寒魔物群起攔路',
        factSummary: '前鋒斥候在巨人之嵴發現霜鐵之牙求生烽煙，惟冰原魔獸暴走阻道，北境防線告急。',
        articleBody:
          '第一批冒雪探路的矮人與冒險者斥候終於在巨人之嵴北側絕壁望見求生紅煙，證實「霜鐵之牙」仍有成員據守古遺跡洞窟苦撐！然而裂冰湧出的霜巨魔與雪原狼群正團團圍困山道，單靠零星小隊難以殺出重圍。\n\n灰岩堡壘堡主親自加碼賞銀，並徵集高階鍛造武器與抗寒藥水供應援軍；通往巨人之嵴的荒野雪道危機四伏。',
        modifiers: [
          {
            id: 'merc_quest_2',
            kind: 'quest_reward_mult',
            scope: 'region',
            targetId: 'north',
            value: 1.4,
            badgeText: '北境援軍重賞 +40%',
          },
          {
            id: 'merc_danger_2',
            kind: 'travel_danger',
            scope: 'route',
            targetId: 'greyrock|giants_spine',
            value: 3,
            badgeText: '巨人之嵴雪道暴風・危險 +3',
          },
          {
            id: 'merc_enc_2',
            kind: 'encounter_rate',
            scope: 'route',
            targetId: 'greyrock|giants_spine',
            value: 1.5,
            badgeText: '雪原魔群阻道・遇敵 +50%',
          },
          {
            id: 'merc_herb_2',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'greyrock',
            subKey: 'herb',
            value: 1.34,
            badgeText: '灰岩堡壘抗寒藥劑 +34%',
          },
          {
            id: 'merc_dungeon_2',
            kind: 'dungeon_state',
            scope: 'location',
            targetId: 'giants_spine',
            subKey: 'surge',
            value: 1.45,
            badgeText: '巨人之嵴古遺址敞開・掉落 +45%',
          },
        ],
        rumorBubbles: {
          general: ['巨人之嵴升起紅煙了，霜鐵之牙還活著！', '北境公會賞金開到今年最高啦'],
          chat: ['聽說他們在冰縫裡發現了古巨人的鍛造遺物才被魔物圍住。', '要上山救人得備足皮大衣和烈酒，凍死比砍死還快。'],
        },
      },
      3: {
        title: '霜鐵之牙殘部凱旋返堡，帶回古巨人冰封秘藏',
        factSummary: '遠征團生還者平安退回灰岩堡壘，隨行帶回的稀有魔物素材與古遺物令北境市場火熱。',
        articleBody:
          '在援軍裡應外合的血戰之下，「霜鐵之牙」的生還成員終於背著凍傷戰友與滿箱古遺物撤回灰岩堡壘。堡內酒館連開三夜免費熱麥酒，敬這群從冰原死神手裡搶回性命的硬漢。\n\n隨著大批戰利品交由商行寄售，北境怪物素材價格微降，雪原商道亦漸次恢復常態。',
        modifiers: [
          {
            id: 'merc_monster_3',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'greyrock',
            subKey: 'monster',
            value: 0.85,
            badgeText: '灰岩堡壘北境素材回落 -15%',
          },
        ],
        rumorBubbles: {
          general: ['霜鐵之牙活著走回灰岩堡壘啦！', '酒館裡全在傳他們在冰縫見著的古巨人'],
          chat: ['真不愧是傳奇傭兵團，凍成冰棍都能帶著寶藏爬回來。', '北境這場搜救讓好幾支新人小隊一戰成名呢。'],
        },
      },
    },
    resolutions: {
      player: '你冒雪馳援打開突圍缺口，霜鐵之牙團長當眾舉杯敬你為生死之交。',
      npc_heroes: '多支自發集結的北境冒險隊在雪暴間隙殺穿狼群，護送霜鐵之牙平安返堡。',
      faction: '矮人氏族聯盟出動重甲破冰營強攻山脊，將受困傭兵全數接應下山。',
      natural: '霜鐵之牙憑藉驚人意志鑿穿側壁雪洞自行脫險，雖折損不少輜重卻保住骨幹性命。',
    },
    npcSurvivorLine: '隨搜救志願隊在{place}外圍遭遇雪原狼群圍堵，苦戰一場雖凍傷了手指，卻平安帶著隊友撤回爐火旁。',
    tradeHookHint: '北境灰岩堡壘高價收購禦寒毛皮與藥水，且全區公會報酬大增。',
  },

  {
    id: 'evt_holy_ring_inquisition',
    tier: 'unexpected',
    category: 'politics',
    stress: 2,
    weight: 8,
    regionId: 'central',
    locationIds: ['soriel', 'whisper_crypt'],
    routeKeys: ['soriel|rhineburg', 'soriel|dawnlight'],
    factionIds: ['holy_ring'],
    constraints: {
      minMonth: 1,
      mutexGroup: 'central_politics',
      negative: true,
      cooldownMonths: 8,
    },
    stages: {
      1: {
        title: '聖環教廷啟動「淨燭異端審訊」，索里耶爾城門嚴查',
        factSummary: '低語墓穴傳出禁忌死靈祭壇流言，聖環教廷於索里耶爾加強城門審檢，神聖藥劑與卷軸大漲。',
        articleBody:
          '因有人在低語墓穴外圍拾獲刻有禁咒的焦黑骨牌，聖環教廷審判廳於本月初宣布啟動「淨燭異端審訊」。白袍聖騎士團接管索里耶爾四座主城門，對攜帶來歷不明魔導器與暗系素材的旅人逐一查驗。\n\n審訊風聲一出，索里耶爾城內聖水、淨化藥草與正統法術卷軸銷路猛增，而酒館客流略顯拘謹，街頭巷尾人人都放低了嗓門。',
        modifiers: [
          {
            id: 'inq_alert_1',
            kind: 'alert_mod',
            scope: 'location',
            targetId: 'soriel',
            value: 2,
            badgeText: '索里耶爾淨燭審檢・警戒 +2',
          },
          {
            id: 'inq_magic_1',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'soriel',
            subKey: 'magic',
            value: 1.28,
            badgeText: '索里耶爾淨化卷軸 +28%',
          },
          {
            id: 'inq_liq_1',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'soriel',
            subKey: 'liquor',
            value: 1.2,
            badgeText: '索里耶爾宵禁管控・酒水 +20%',
          },
        ],
        rumorBubbles: {
          general: ['教廷開了淨燭審訊，進索里耶爾查得超嚴', '別在聖城亂提死靈法術，會被請去喝茶'],
          chat: ['聽說是低語墓穴冒出邪教祭壇，審判廳才大動干戈。', '身上有灰產貨的商人最近都不敢往索里耶爾跑。'],
        },
      },
      2: {
        title: '審訊風波鎖定古墓邪教分壇，教廷與公會聯手清剿',
        factSummary: '聖環教廷查實低語墓穴潛藏死靈教徒，轉而高價徵募外援協同清剿，聖城戒備仍嚴。',
        articleBody:
          '經過近月清查，審判廳總算不再盲目盤查普通商旅，而是將矛頭精準指向潛伏在低語墓穴深處的「灰骨教派」殘黨。聖騎士團長與公會分部長聯名發出清剿懸賞，凡交付邪教憑證或淨化墓穴者皆可得豐厚聖殿賞金。\n\n低語墓穴受邪祭魔力擾動，怨靈異常活躍，惟戰利品亦隨之豐富；索里耶爾城內則依舊維持高強度盤查。',
        modifiers: [
          {
            id: 'inq_alert_2',
            kind: 'alert_mod',
            scope: 'location',
            targetId: 'soriel',
            value: 2,
            badgeText: '索里耶爾高階戒備 +2',
          },
          {
            id: 'inq_dungeon_2',
            kind: 'dungeon_state',
            scope: 'location',
            targetId: 'whisper_crypt',
            subKey: 'anomaly',
            value: 1.4,
            badgeText: '低語墓穴邪祭異變・掉落 +40%',
          },
          {
            id: 'inq_quest_2',
            kind: 'quest_reward_mult',
            scope: 'location',
            targetId: 'soriel',
            value: 1.32,
            badgeText: '索里耶爾教廷協查懸賞 +32%',
          },
          {
            id: 'inq_herb_2',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'soriel',
            subKey: 'herb',
            value: 1.25,
            badgeText: '索里耶爾淨化草藥 +25%',
          },
        ],
        rumorBubbles: {
          general: ['查清楚了，是灰骨邪教躲在低語墓穴！', '教廷跟公會一起發了高價清剿令'],
          chat: ['總算不是亂抓商販了，現在找真兇才是正經事。', '進低語墓穴記得帶光耀或火焰手段，裡頭怨靈多了好多。'],
        },
      },
      3: {
        title: '淨燭審訊宣告結案，聖城鐘聲響徹四河',
        factSummary: '灰骨分壇被徹底搗毀，聖環教廷解除特別審檢，索里耶爾恢復熱絡的朝聖商貿氣息。',
        articleBody:
          '隨著低語墓穴內的邪祭骨壇在聖火中化為飛灰，大主教親自在白石大教堂敲響淨化鐘聲，宣布「淨燭審訊」圓滿落幕。城門特別查驗點於當日撤除，暫避風頭的各地商隊與朝聖客再度湧入索里耶爾。',
        modifiers: [
          {
            id: 'inq_magic_3',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'soriel',
            subKey: 'magic',
            value: 0.9,
            badgeText: '索里耶爾法材回穩 -10%',
          },
        ],
        rumorBubbles: {
          general: ['淨燭審訊結束囉，聖城門鬆開了', '低語墓穴的邪教據點被一鍋端了'],
          chat: ['憋了兩個月，索里耶爾的酒館今晚總算能大聲唱歌啦。', '教廷這回效率挺高，沒讓邪教在平原鬧大。'],
        },
      },
    },
    resolutions: {
      player: '你協助揪出藏身墓穴的真兇，令審判廳提前撤銷擾民盤查，聖城商民交口稱讚。',
      npc_heroes: '幾名聖職冒險者與獵魔人聯手突襲低語墓穴，斬斷灰骨邪教祭壇。',
      faction: '聖環教廷聖騎士團長親率精銳完成清剿，並公開致歉安撫城中商旅。',
      natural: '灰骨殘黨在審檢壓力下棄壇潛逃，審判廳雖未抓獲主謀，仍於月尾宣布結束戒嚴。',
    },
    npcSurvivorLine: '在{place}被聖環審判廳攔下查驗了整整兩個時辰的隨身包裹，好在身家清白，反倒從衛兵口中套出不少墓穴情報。',
    tradeHookHint: '索里耶爾審訊期間魔法卷軸與淨化藥草溢價，協查懸賞頗豐。',
  },

  // =========================================================================
  // 三、原創黑天鵝池（3 則，tier: 'black_swan', stress: 4，無視季節、絕不卡死主線）
  // =========================================================================
  {
    id: 'evt_bs_acheron_ember_surge',
    tier: 'black_swan',
    category: 'mana_anomaly',
    stress: 4,
    weight: 10,
    regionId: 'south',
    locationIds: ['ember_rift', 'bloodplume', 'bone_hills', 'soriel'],
    routeKeys: ['soriel|bone_hills', 'bone_hills|bloodplume'],
    factionIds: ['demon_council', 'human_alliance', 'holy_ring'],
    constraints: {
      minMonth: 2,
      mutexGroup: 'black_swan_major',
      negative: true,
      cooldownMonths: 18,
      unique: true,
    },
    stages: {
      1: {
        title: '【黑天鵝】阿契隆深淵餘燼北侵！赤紅魔潮湧過荒原',
        factSummary: '南境餘燼裂隙深淵地脈噴湧，火系魔潮外溢荒原與中央平原，耐火藥劑兵器暴漲、遠古火晶裸露。',
        articleBody:
          '埃隆迪亞大陸南境忽現驚世異象！血羽城堡地底的「餘燼裂隙」深處傳出猶如遠古巨獸甦醒般的低鳴，磅礴的阿契隆深淵餘燼衝破岩蓋直貫雲霄，將枯萎荒原夜空映照得宛如白晝。\n\n伴隨赤紅火系魔潮向北外溢，獸骨荒丘與中央平原南緣氣溫驟升、炎魔與火元素頻頻出沒。然而危中藏機——高溫地脈震裂亦令深埋千年的遠古火晶礦脈在南境大面積裸露！眼下大陸各地耐火藥水、兵器與防具價格暴漲，冒險者公會已發布跨國緊急動員令。',
        modifiers: [
          {
            id: 'bs_ember_herb_1',
            kind: 'price_mult',
            scope: 'global',
            subKey: 'herb',
            value: 1.38,
            badgeText: '全大陸耐火與治療藥劑 +38%',
          },
          {
            id: 'bs_ember_wpn_1',
            kind: 'price_mult',
            scope: 'region',
            targetId: 'central',
            subKey: 'weapon',
            value: 1.32,
            badgeText: '中央平原兵器急購 +32%',
          },
          {
            id: 'bs_ember_metal_1',
            kind: 'price_mult',
            scope: 'region',
            targetId: 'south',
            subKey: 'metal',
            value: 0.68,
            badgeText: '南境遠古火晶礦裸露・礦石 -32%',
          },
          {
            id: 'bs_ember_dungeon_1',
            kind: 'dungeon_state',
            scope: 'location',
            targetId: 'ember_rift',
            subKey: 'surge',
            value: 1.6,
            badgeText: '餘燼裂隙深淵魔潮・戰利品 +60%',
          },
          {
            id: 'bs_ember_enc_1',
            kind: 'encounter_rate',
            scope: 'region',
            targetId: 'south',
            value: 1.6,
            badgeText: '南境火系魔潮・遇敵 +60%',
          },
          {
            id: 'bs_ember_danger_1',
            kind: 'travel_danger',
            scope: 'route',
            targetId: 'soriel|bone_hills',
            value: 3,
            badgeText: '南北大道熱浪魔潮・危險 +3',
          },
        ],
        rumorBubbles: {
          general: ['南邊天空燒得通紅，阿契隆餘燼北侵啦！', '藥鋪的耐火藥水一天翻了快半倍！'],
          chat: ['血羽地底的餘燼裂隙噴了，連魔族自己都在聯手壓火潮。', '敢衝去南境挖裸露火晶的冒險者，回來都發大財了。'],
        },
      },
      2: {
        title: '【黑天鵝高潮】赤紅魔潮逼近獸骨防線，多族聯手鑄起冰霜壁壘',
        factSummary: '深淵餘燼熱浪觸及中央南緣，人族與魔族罕見停嫌共築防線，懸賞、兵器與藥水俱登巔峰。',
        articleBody:
          '深淵餘燼北侵邁入最險峻的高潮。失控的火元素群越過獸骨荒丘，一度逼近聖河最南端渡口，令索里耶爾與河谷鎮入夜皆能望見天邊赤光。面對席捲生靈的共同天災，魔族領主議會、聖環教廷與人類諸國罕見擱置前嫌，聯合在荒丘北嶺立起冰霜結界碑。\n\n冒險者公會全面調高中央與南境委託報酬四成五，高價收購火晶核與耐火裝備。雖然前線險象環生，各國主幹道與城鎮仍保持通暢，等待無畏英傑助陣逆轉局勢。',
        modifiers: [
          {
            id: 'bs_ember_herb_2',
            kind: 'price_mult',
            scope: 'global',
            subKey: 'herb',
            value: 1.48,
            badgeText: '全大陸耐火藥劑巔峰 +48%',
          },
          {
            id: 'bs_ember_arm_2',
            kind: 'price_mult',
            scope: 'region',
            targetId: 'central',
            subKey: 'armor',
            value: 1.38,
            badgeText: '中央平原抗火防具 +38%',
          },
          {
            id: 'bs_ember_quest_2',
            kind: 'quest_reward_mult',
            scope: 'region',
            targetId: 'central',
            value: 1.45,
            badgeText: '中央抗潮緊急懸賞 +45%',
          },
          {
            id: 'bs_ember_quest_2s',
            kind: 'quest_reward_mult',
            scope: 'region',
            targetId: 'south',
            value: 1.5,
            badgeText: '南境裂隙重金懸賞 +50%',
          },
          {
            id: 'bs_ember_dungeon_2',
            kind: 'dungeon_state',
            scope: 'location',
            targetId: 'ember_rift',
            subKey: 'surge',
            value: 1.75,
            badgeText: '餘燼裂隙峰值異變・掉落 +75%',
          },
          {
            id: 'bs_ember_enc_2',
            kind: 'encounter_rate',
            scope: 'region',
            targetId: 'central',
            value: 1.3,
            badgeText: '中央平原火魔外溢・遇敵 +30%',
          },
        ],
        rumorBubbles: {
          general: ['人族跟魔族竟然聯手在荒丘抗火潮！', '公會賞金開到史無前例的高度啦'],
          chat: ['晚上往南看整片雲都是紅的，真像末日降臨。', '好在主力結界扛住了，城裡日子照常過，就是藥水貴死人。'],
        },
      },
      3: {
        title: '【黑天鵝餘波】深淵餘燼歸寂，新露火晶礦開啟鍛造熱潮',
        factSummary: '阿契隆餘燼噴湧平息，南北聯軍收兵清點，南境新露火晶帶動金屬與鍛造市場繁榮。',
        articleBody:
          '歷經兩個月驚心動魄的抗潮鏖戰，餘燼裂隙深處的赤紅地脈終於緩緩沉降回寂。外溢的火元素魔群隨熱浪散失而迅速潰滅，中央平原重見清朗夜空。\n\n災後清查顯示，南境新裸露的遠古火晶礦脈儲量驚人，矮人與魔族鍛匠已派出聯合勘探隊前去開採，大陸藥水與兵甲市價亦自高點徐徐回落。',
        modifiers: [
          {
            id: 'bs_ember_metal_3',
            kind: 'price_mult',
            scope: 'global',
            subKey: 'metal',
            value: 0.86,
            badgeText: '災後火晶礦開採・金屬 -14%',
          },
          {
            id: 'bs_ember_quest_3',
            kind: 'quest_reward_mult',
            scope: 'region',
            targetId: 'south',
            value: 1.15,
            badgeText: '南境善後清剿 +15%',
          },
        ],
        rumorBubbles: {
          general: ['阿契隆餘燼退回地底了，總算熬過去啦', '災後露出的遠古火晶讓鍛匠們笑開了花'],
          chat: ['這場赤紅魔潮夠寫進大陸編年史裡頭了。', '難得見人族跟魔族並肩作戰，世道真是奇妙。'],
        },
      },
    },
    resolutions: {
      player: '你在餘燼北侵最危急的時刻挺身入陣，協助封印外溢地脈，事蹟載入大陸編年史。',
      npc_heroes: '跨種族傳奇小隊深入餘燼裂隙底部釘下寒霜古楔，硬生生截斷了赤紅魔潮。',
      faction: '魔族領主議會與聖環教廷聯手引導聖河分水入陣，成功冷卻並封住北侵裂口。',
      natural: '深淵地脈在劇烈釋能後自行回落沉睡，南北聯軍雖慘勝負傷，終究守住了平原家園。',
    },
    npcSurvivorLine: '在{place}親歷阿契隆深淵餘燼北侵的漫天火雨，拚著燒焦披風護住幾名路人撤進石窖，劫後餘生更加珍惜眼前太平。',
    tradeHookHint: '全大陸耐火草藥與中央兵器暴漲，南境裸露火晶礦石則大幅降價！',
  },

  {
    id: 'evt_bs_seven_tides_maelstrom',
    tier: 'black_swan',
    category: 'disaster',
    stress: 4,
    weight: 10,
    regionId: 'east_sea',
    locationIds: ['tidehaven', 'canglue', 'coral_bay', 'quanzhou', 'coast_ferry'],
    routeKeys: ['tidehaven|quanzhou', 'coast_ferry|tidehaven', 'tidehaven|canglue', 'tidehaven|coral_bay'],
    factionIds: ['seven_tides', 'four_seasons', 'yanye_court'],
    constraints: {
      minMonth: 2,
      mutexGroup: 'black_swan_major',
      negative: true,
      cooldownMonths: 18,
      unique: true,
    },
    stages: {
      1: {
        title: '【黑天鵝】七潮大漩渦浮現東海，滄月結界劇烈震盪！',
        factSummary: '東海深海浮現巨型魔力漩渦，沿海航線高危延誤、港口物價劇烈震盪，玉璘四時殿發出跨族求援。',
        articleBody:
          '東海群島傳來駭人海訊！風痕島東南海域毫無徵兆地湧現直徑數里的「七潮大漩渦」，翻捲起十丈黑藍巨浪，連沉在海底的海都滄月闕亦傳出結界嗡鳴震盪。\n\n受大漩渦吸力與亂流影響，潮汐港往返瑔州港、沿海渡口與珊瑚灣的所有航線均面臨高危延誤，船資暴漲；各港口奢侈品、布料與糧食價格劇烈震盪。玉璘四時殿罕見向陸地諸國發出「海螺求援信」，重金徵召勇士共穩海界並清理異變的潮隕洞窟。',
        modifiers: [
          {
            id: 'bs_tide_days_1',
            kind: 'route_days_delta',
            scope: 'route',
            targetId: 'tidehaven|quanzhou',
            value: 2,
            badgeText: '東海遠洋大漩渦延誤 +2 天',
          },
          {
            id: 'bs_tide_days_1b',
            kind: 'route_days_delta',
            scope: 'route',
            targetId: 'coast_ferry|tidehaven',
            value: 1,
            badgeText: '沿海渡口—潮汐港延誤 +1 天',
          },
          {
            id: 'bs_tide_fare_1',
            kind: 'route_fare_mult',
            scope: 'region',
            targetId: 'east_sea',
            value: 1.45,
            badgeText: '東海各線船資 +45%',
          },
          {
            id: 'bs_tide_danger_1',
            kind: 'travel_danger',
            scope: 'region',
            targetId: 'east_sea',
            value: 3,
            badgeText: '東海航線巨渦高危 +3',
          },
          {
            id: 'bs_tide_lux_1',
            kind: 'price_mult',
            scope: 'region',
            targetId: 'east_sea',
            subKey: 'luxury',
            value: 1.42,
            badgeText: '東海港口奢侈品震盪 +42%',
          },
          {
            id: 'bs_tide_quest_1',
            kind: 'quest_reward_mult',
            scope: 'region',
            targetId: 'east_sea',
            value: 1.45,
            badgeText: '海族跨族求援懸賞 +45%',
          },
        ],
        rumorBubbles: {
          general: ['東海冒出吞船的大漩渦，滄月結界都在抖！', '玉璘族發出跨種族求援海螺信啦'],
          chat: ['潮汐港跟瑔州港的物價全亂套了，船票貴得嚇人。', '聽說大漩渦把海底幾百年的沉船珍寶都捲上淺灘了！'],
        },
      },
      2: {
        title: '【黑天鵝高潮】深淵海獸趁潮迫近滄月闕，萬舟聯軍赴海護陣',
        factSummary: '七潮大漩渦吸出遠古深海魔獸，潮隕洞窟能量暴走，七潮議會與大燁水師聯合懸賞破渦。',
        articleBody:
          '大漩渦的渦眼愈發深邃，數頭沉眠海溝的巨型深淵海獸順著亂流迫近滄月闕外環結界，潮隕洞窟亦因海壓倒灌而湧出大量異化海魔與深海珍珠。雖然各港客船仍在玉璘引水師護送下維持基本通航，但海運成本與物價波動已達至極值。\n\n七潮議會、玉璘四時殿與大燁水師破天荒結成「東溟護陣聯軍」，將東海一帶冒險委託報酬提升至平日一點五倍，號召各方強者下潛穩陣或獵殺深海巨獸。',
        modifiers: [
          {
            id: 'bs_tide_fare_2',
            kind: 'route_fare_mult',
            scope: 'region',
            targetId: 'east_sea',
            value: 1.55,
            badgeText: '東海危航船資 +55%',
          },
          {
            id: 'bs_tide_danger_2',
            kind: 'travel_danger',
            scope: 'region',
            targetId: 'east_sea',
            value: 4,
            badgeText: '東海深海魔潮・危險 +4',
          },
          {
            id: 'bs_tide_cloth_2',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'tidehaven',
            subKey: 'cloth',
            value: 1.45,
            badgeText: '潮汐港布匹奇貨可居 +45%',
          },
          {
            id: 'bs_tide_grain_2',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'quanzhou',
            subKey: 'luxury',
            value: 0.72,
            badgeText: '瑔州港遠洋珍寶滯銷 -28%',
          },
          {
            id: 'bs_tide_dungeon_2',
            kind: 'dungeon_state',
            scope: 'location',
            targetId: 'tidefall_cave',
            subKey: 'anomaly',
            value: 1.7,
            badgeText: '潮隕洞窟深海倒灌・戰利品 +70%',
          },
          {
            id: 'bs_tide_quest_2',
            kind: 'quest_reward_mult',
            scope: 'region',
            targetId: 'east_sea',
            value: 1.5,
            badgeText: '東海護陣重金懸賞 +50%',
          },
        ],
        rumorBubbles: {
          general: ['大燁水師跟玉璘族聯手對抗深海巨獸！', '潮隕洞窟湧出好多深海珍珠跟怪獸'],
          chat: ['現在敢跑東海航線的不是瘋子就是絕世高手。', '瑔州港奢侈品跌得慘，潮汐港卻搶破頭，價差大得嚇人。'],
        },
      },
      3: {
        title: '【黑天鵝餘波】大漩渦平息成碧海，沉船珍寶引發淘金潮',
        factSummary: '滄月結界重歸穩固，七潮大漩渦消散後留下大批沖上岸的古沉船財寶，東海航運漸復繁華。',
        articleBody:
          '隨著海底四時靈樞重新歸位，肆虐東海兩個月的七潮大漩渦於黎明潮退時化作萬頃平波。滄月闕結界金藍光芒穩定如初，七潮議會與大燁商船鳴笛互賀。\n\n令人意外的是，巨渦捲出的數座古商隊沉船寶箱正散落在珊瑚灣與潮汐港周邊海灘，令港口奢侈品與海產一時豐沛平價，掀起了歡騰的戰後淘寶熱。',
        modifiers: [
          {
            id: 'bs_tide_lux_3',
            kind: 'price_mult',
            scope: 'region',
            targetId: 'east_sea',
            subKey: 'luxury',
            value: 0.82,
            badgeText: '東海沉船珍寶上市・奢侈品 -18%',
          },
          {
            id: 'bs_tide_fare_3',
            kind: 'route_fare_mult',
            scope: 'region',
            targetId: 'east_sea',
            value: 0.9,
            badgeText: '東海復航優惠 -10%',
          },
        ],
        rumorBubbles: {
          general: ['七潮大漩渦消失了，滄月闕保住了！', '珊瑚灣海灘沖上來好多古沉船寶箱'],
          chat: ['海族這回真對陸地冒險者刮目相看，賞金給得毫不含糊。', '東海通航了，這幾天船票還打折慶祝呢。'],
        },
      },
    },
    resolutions: {
      player: '你響應海螺求援信馳赴東海，協助穩住滄月結界，海陸諸港共頌你的威名。',
      npc_heroes: '多路頂尖海獵手與玉璘祭司齊心斬殺深淵海獸，一舉平息七潮大漩渦。',
      faction: '七潮議會、玉璘四時殿與大燁水師聯手啟用古潮汐柱，將巨渦導入外海深溝消弭。',
      natural: '大漩渦在海底地殼回穩後自行潰散，雖有多座棧橋受損，滄月闕終究安然挺過浩劫。',
    },
    npcSurvivorLine: '在{place}目睹七潮大漩渦掀起的十丈驚濤，緊抓船舷繩索熬過狂浪才被玉璘舟拉上岸，撿回一條命還撈著枚發光海珠。',
    tradeHookHint: '東海船資飆升而潮汐港與瑔州港價差極大，海族求援懸賞高達 +50%。',
  },

  {
    id: 'evt_bs_north_starfall_meteor',
    tier: 'black_swan',
    category: 'mana_anomaly',
    stress: 4,
    weight: 10,
    regionId: 'north',
    locationIds: ['ironforge', 'greyrock', 'echo_rift', 'snowridge'],
    routeKeys: ['snowridge|ironforge', 'ironforge|greyrock', 'ironforge|echo_rift'],
    factionIds: ['dwarf_clans', 'guild', 'dawn_kingdom'],
    constraints: {
      minMonth: 2,
      mutexGroup: 'black_swan_major',
      negative: true,
      cooldownMonths: 18,
      unique: true,
    },
    stages: {
      1: {
        title: '【黑天鵝】紫金星隕撕裂夜空！遠古隕星墜落北境冰原',
        factSummary: '巨型紫金流星劃過全大陸墜入北境回聲裂谷，鍛匠法師瘋搶隕鐵星塵，魔物受星輝異化、魔導價翻湧。',
        articleBody:
          '昨夜子時，埃隆迪亞大陸上空的星河驟然被一道熾烈紫金長虹撕裂！這顆宛若小山的遠古隕星拖曳璀璨尾焰掠過中央平原與古樹森林，最終伴隨震動山脈的巨響墜落在北境「回聲裂谷」冰原。\n\n黎明未至，鐵爐堡大鍛師與晨光城魔導士便已火速啟程北上，瘋搶散落冰面的星隕鐵與星塵結晶。與此同時，受濃烈紫金星輝浸染的北境魔物出現明顯異化，全大陸的魔法物品、稀有金屬與怪物素材價格應聲劇烈翻湧！',
        modifiers: [
          {
            id: 'bs_star_magic_1',
            kind: 'price_mult',
            scope: 'global',
            subKey: 'magic',
            value: 1.42,
            badgeText: '全大陸魔法物品因星隕暴漲 +42%',
          },
          {
            id: 'bs_star_metal_1',
            kind: 'price_mult',
            scope: 'global',
            subKey: 'metal',
            value: 1.28,
            badgeText: '全大陸鍛造金屬看漲 +28%',
          },
          {
            id: 'bs_star_dungeon_1',
            kind: 'dungeon_state',
            scope: 'location',
            targetId: 'echo_rift',
            subKey: 'anomaly',
            value: 1.65,
            badgeText: '回聲裂谷星隕墜落・戰利品 +65%',
          },
          {
            id: 'bs_star_enc_1',
            kind: 'encounter_rate',
            scope: 'region',
            targetId: 'north',
            value: 1.5,
            badgeText: '北境星輝異化魔物 +50%',
          },
          {
            id: 'bs_star_quest_1',
            kind: 'quest_reward_mult',
            scope: 'region',
            targetId: 'north',
            value: 1.4,
            badgeText: '北境星塵勘採懸賞 +40%',
          },
        ],
        rumorBubbles: {
          general: ['昨晚那道紫金大流星你看見沒？掉北境啦！', '全大陸的法師跟鐵匠都在瘋搶隕鐵星塵'],
          chat: ['回聲裂谷現在整片冰原都在發紫光，怪物也跟著變異了。', '聽說一克星塵就能換一整袋白鸛，北境客棧全住滿了！'],
        },
      },
      2: {
        title: '【黑天鵝高潮】星輝魔潮席捲回聲裂谷，萬名尋星客雲集鐵爐堡',
        factSummary: '隕星核心迸發星輝脈衝令北境魔潮湧動，鍛造與法術市場達到沸點，鐵爐堡高價收購星化素材。',
        articleBody:
          '墜落月餘的遠古隕星非但未冷卻，反而於核心綻放出脈動般的紫金星輝，令回聲裂谷與周邊雪山成為全大陸最炙手可熱、也最兇險的尋寶聖地。無數受星輝異化的晶背魔狼與星芒石像鬼四處遊蕩，令北境山道險情頻傳。\n\n鐵爐堡與灰岩堡壘一時萬商雲集，矮人長老院、精靈學者與萊茵帝國軍工使節競相開出天價收購星化怪物素材與法材，冒險者公會懸賞更是節節突破天際。',
        modifiers: [
          {
            id: 'bs_star_magic_2',
            kind: 'price_mult',
            scope: 'global',
            subKey: 'magic',
            value: 1.5,
            badgeText: '全大陸魔法物品巔峰 +50%',
          },
          {
            id: 'bs_star_monster_2',
            kind: 'price_mult',
            scope: 'region',
            targetId: 'north',
            subKey: 'monster',
            value: 1.45,
            badgeText: '北境星化怪物素材 +45%',
          },
          {
            id: 'bs_star_dungeon_2',
            kind: 'dungeon_state',
            scope: 'location',
            targetId: 'echo_rift',
            subKey: 'anomaly',
            value: 1.8,
            badgeText: '回聲裂谷星核脈動・掉落 +80%',
          },
          {
            id: 'bs_star_danger_2',
            kind: 'travel_danger',
            scope: 'region',
            targetId: 'north',
            value: 3,
            badgeText: '北境星輝魔潮・行旅危險 +3',
          },
          {
            id: 'bs_star_quest_2',
            kind: 'quest_reward_mult',
            scope: 'region',
            targetId: 'north',
            value: 1.5,
            badgeText: '北境護衛與星隕懸賞 +50%',
          },
        ],
        rumorBubbles: {
          general: ['回聲裂谷的星隕核還在發光，寶貝多得是！', '全大陸的法杖跟卷軸價錢都翻湧起來了'],
          chat: ['鐵爐堡那邊為了爭一塊拳頭大的隕鐵，差點打起來。', '北境異化魔物雖然難纏，但打下來的素材能賣出天價！'],
        },
      },
      3: {
        title: '【黑天鵝餘波】遠古隕星歸於冷卻，星鍛新紀元揭開序幕',
        factSummary: '星輝脈衝漸止，矮人與法師聯手收存主星核，大批星鍛裝備與平價魔材流入大陸市場。',
        articleBody:
          '在矮人鍛造大師與諸國魔導師聯手築起吸能導流陣後，回聲裂谷中的遠古隕星終於褪去狂暴星芒，化作一塊溫潤深邃的星銀巨岩。異化魔物隨魔潮退去被逐一清點。\n\n受益於這場天降橫財，一批融合星塵打造的嶄新兵甲與法術器物正源源不斷投入市集，鐵爐堡鍛造名望再攀高峰，魔法物品行情亦隨供應充裕而溫和回落。',
        modifiers: [
          {
            id: 'bs_star_wpn_3',
            kind: 'price_mult',
            scope: 'location',
            targetId: 'ironforge',
            subKey: 'weapon',
            value: 0.85,
            badgeText: '鐵爐堡星鍛新兵問世 -15%',
          },
          {
            id: 'bs_star_magic_3',
            kind: 'price_mult',
            scope: 'global',
            subKey: 'magic',
            value: 0.9,
            badgeText: '星塵入市・全大陸魔法物品 -10%',
          },
        ],
        rumorBubbles: {
          general: ['那顆紫金大隕星冷卻下來了，被矮人封進寶庫', '聽說鐵爐堡用星塵打出好幾把神兵！'],
          chat: ['經歷過星隕之夜的人，這輩子都忘不了那片紫金天空。', '法材價錢總算回落了，趁現在補些卷軸正合適。'],
        },
      },
    },
    resolutions: {
      player: '你在星輝異化最猛烈之際闖入回聲裂谷協助穩定星核，榮登大陸星隕紀事首頁。',
      npc_heroes: '來自諸國的數支王牌冒險團聯手清退星輝魔群，護送學者團成功收束星核能量。',
      faction: '矮人氏族聯盟與晨曦魔導院簽署星核共研約，聯手築陣將狂暴星輝轉為鍛造之火。',
      natural: '隕星核心在劇烈放光兩月後自然冷卻成岩，雖令北境數處哨站受創，卻留下豐厚星塵礦床。',
    },
    npcSurvivorLine: '在{place}仰望紫金星隕劃破長空後趕去湊熱鬧，險些被星輝異化冰狼撲倒，幸好借地形甩開追兵並拾得一小撮亮閃閃的星塵。',
    tradeHookHint: '全大陸魔法物品與金屬價格翻湧，北境星化素材與公會懸賞極高！',
  },
] as const

export const MONTHLY_EVENT_BY_ID: Readonly<Record<string, WorldEventTemplate>> = Object.fromEntries(
  MONTHLY_EVENT_TEMPLATES.map((tpl) => [tpl.id, tpl]),
)

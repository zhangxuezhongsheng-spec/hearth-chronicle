// 3D 世界輿圖資料與城邦微縮沙盤風貌檔案（與 data/world/geography.json 及世界書 elondia.worldbook.json 嚴格同步）
import overview from '../../../assets/map/world-overview.json'
import { geography, type Location } from '@/engine/data'
import { sampleCoastSignedDistance, WORLD_H, WORLD_SCALE, WORLD_W } from './proceduralTerrain'

export const MAP_IMG_W = overview.width // 1536
export const MAP_IMG_H = overview.height // 1024
/** 3D 地形平面的標準世界寬高（1536:1024 = 3:2，等比擴大 3.2 倍至 480×320，城市保持原人文尺寸！） */
export { WORLD_H, WORLD_SCALE, WORLD_W }

export type CityLayoutKind =
  | 'river_bank'
  | 'river_cut'      // 河流穿城＋跨河石橋（萊茵堡、河谷鎮）
  | 'white_citadel'  // 白石橢圓城牆＋日輪廣場＋晨曦聖殿（晨光城）
  | 'holy_rings'     // 四條聖河環繞＋聖環圓城（索里耶爾）
  | 'hill_terrace'   // 丘陵梯田不規則城郭（阿爾貝納）
  | 'mountain_keep'  // 北境雪山鑿山階梯石堡＋心火熔源（鐵爐堡、灰岩堡壘、雪嵴哨站）
  | 'volcanic_spire' // 南境黑曜石稜堡尖塔＋熔岩護城河（血羽城堡、熔火堡壘、陰影之谷）
  | 'forest_canopy'  // 精靈古樹冠層與銀白月塔（銀月城、苔語村、風語崗哨、青丘屯）
  | 'harbor_bay'     // 半月海灣碼頭＋長木棧橋＋白帆商船（潮汐港、瑔州港、沿海渡口、灰港鎮、珊瑚灣鎮）
  | 'undersea_dome'  // 淺海琉璃結界穹頂＋玉色亭台（滄月闕）
  | 'canal_capital'  // 炎華南域方正城郭＋運河水網＋朱牆飛簷御街（龍安府、萍江府）
  | 'steppe_orda'    // 炎華北原草原金帳斡魯朵＋環形氈帳＋那達慕場（金帳王庭、鷹河榷場）
  | 'desert_oasis'   // 西部荒野沙堡／綠洲／帳環市集（沙堡營地、烈日草原、靜潮綠洲）
  | 'dungeon_site'   // 專屬地下城遺跡／墓穴／洞窟／熔岩裂隙（完全無民房與農田！）

/** 城邦外輪廓幾何與地牢類型（徹底告別清一色圓形！） */
export type FootprintShape =
  | 'square'        // 規整方形／矩形宮牆與堡壘
  | 'star_fort'     // 六角／八角星形軍事稜堡
  | 'irregular'     // 有機不規則多邊形山城／丘陵城
  | 'crescent'      // 半月彎弧海灣港城（一面向海敞開）
  | 'oval'          // 優雅橢圓環城
  | 'circle'        // 聖環圓城／海底穹頂／草原帳環
  | 'open'          // 無城牆開放式城鎮／村落
  | 'dungeon_crypt' // 墓穴／陵墓斷柱拱門＋幽火符文陣＋墓碑群
  | 'dungeon_cave'  // 洞窟／裂谷巨岩洞口＋發光晶石
  | 'dungeon_ruin'  // 古遺跡／修道院／聖殿半塌殘垣斷壁＋祭壇
  | 'dungeon_lava'  // 熔岩裂口／地獄火山口＋黑曜石刺

export type ArchStyle = 'medieval' | 'eastern' | 'dwarf' | 'demon' | 'elf' | 'steppe' | 'desert' | 'undersea'

export type PlaceCategory = 'capital' | 'city' | 'town' | 'port' | 'village' | 'fort' | 'dungeon'

export interface CityProfile {
  layout: CityLayoutKind
  footprint: FootprintShape
  archStyle: ArchStyle
  /** 是否有大型石砌城牆（首都／城市／要塞有，小鎮與村落一律無大城牆！） */
  walled: boolean
  /** 城邦一句話風貌（同步自世界書） */
  lore: string
  /** 城內代表性地標名 */
  landmarks: string[]
  /** 規模係數（首都大、城市中、小鎮精巧、村落小巧） */
  scale: number
  /** 建築屋頂色盤 */
  roofColors: string[]
  /** 城牆／石材色 */
  wallColor: string
  /** 地表主色（農田／雪地／荒原／草地） */
  groundColors: [string, string, string]
  /** 水體／熔岩色 */
  waterColor: string
  /** 是否發光水體（如熔岩河／海底琉璃光） */
  waterGlow?: boolean
}

export interface WorldNode {
  id: string
  name: string
  region: string
  regionName: string
  faction?: string | null
  category: PlaceCategory
  rawType: Location['type']
  px: number
  py: number
  wx: number
  wz: number
  seed: number
  profile: CityProfile
}

export interface WorldRoute3D {
  id: string
  a: WorldNode
  b: WorldNode
  days: [number, number]
  mode: 'road' | 'trail' | 'wild' | 'sea' | 'dive' | 'underground'
  note?: string
}

export function pxToWorld(px: number, py: number): { wx: number; wz: number } {
  return {
    wx: (px / MAP_IMG_W - 0.5) * WORLD_W,
    wz: (py / MAP_IMG_H - 0.5) * WORLD_H,
  }
}

export function hashId(str: string): number {
  let h = 2166136261 >>> 0
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

const REGION_DEFAULTS: Record<string, Omit<CityProfile, 'lore' | 'landmarks' | 'scale' | 'walled' | 'footprint'>> = {
  central: {
    layout: 'river_cut',
    archStyle: 'medieval',
    roofColors: ['#a94a36', '#c57a3c', '#4a6b8e', '#8c623d'],
    wallColor: '#d4cab7',
    groundColors: ['#5f7e47', '#869754', '#b8a96b'],
    waterColor: '#296b88',
  },
  north: {
    layout: 'mountain_keep',
    archStyle: 'dwarf',
    roofColors: ['#55606b', '#7b553b', '#444e5a', '#8c7456'],
    wallColor: '#98a1aa',
    groundColors: ['#cad5dc', '#92a2aa', '#5c7075'],
    waterColor: '#366f90',
  },
  south: {
    layout: 'volcanic_spire',
    archStyle: 'demon',
    roofColors: ['#4c2028', '#782622', '#332227', '#923b24'],
    wallColor: '#3c3135',
    groundColors: ['#55392c', '#3d2822', '#70442c'],
    waterColor: '#ff5d22',
    waterGlow: true,
  },
  forest: {
    layout: 'forest_canopy',
    archStyle: 'elf',
    roofColors: ['#477a54', '#dcd3bc', '#538674', '#86ad6e'],
    wallColor: '#ddd6c6',
    groundColors: ['#345e35', '#4b7a42', '#284a2b'],
    waterColor: '#358494',
  },
  east_sea: {
    layout: 'harbor_bay',
    archStyle: 'medieval',
    roofColors: ['#b9573b', '#3b6d8f', '#c9974c', '#7a5a44'],
    wallColor: '#cec2a4',
    groundColors: ['#6f8c54', '#c5b07e', '#4e7246'],
    waterColor: '#1d5d84',
  },
  west: {
    layout: 'desert_oasis',
    archStyle: 'desert',
    roofColors: ['#c4884d', '#a65d37', '#d6b67d', '#8c6943'],
    wallColor: '#cbb082',
    groundColors: ['#b5945d', '#9b7b4b', '#7b8a4d'],
    waterColor: '#378b8c',
  },
  yanhua_south: {
    layout: 'canal_capital',
    archStyle: 'eastern',
    roofColors: ['#9e3428', '#334854', '#c08b38', '#5b4636'],
    wallColor: '#cfc7b8',
    groundColors: ['#5f854d', '#7da05a', '#b6a869'],
    waterColor: '#2a7082',
  },
  yanhua_north: {
    layout: 'steppe_orda',
    archStyle: 'steppe',
    roofColors: ['#ece4d0', '#dab654', '#be9848', '#8f6b3e'],
    wallColor: '#baa076',
    groundColors: ['#8c9852', '#a89f5c', '#6e7e44'],
    waterColor: '#3a7a90',
  },
}

const CITY_OVERRIDES: Record<string, Partial<CityProfile>> = {
  dawnlight: {
    layout: 'white_citadel',
    footprint: 'oval',
    walled: true,
    lore: '晨曦王國王都，白石橢圓環牆反射日光宛如發光，花園、神殿與日輪廣場環繞晨曦聖殿。',
    landmarks: ['晨曦聖殿', '日輪廣場', '治癒者學院', '南門繁華商街'],
    roofColors: ['#b44935', '#426b96', '#d6a44b', '#8d5b3e'],
    wallColor: '#eae4d7',
    scale: 1.42,
  },
  rhineburg: {
    layout: 'river_bank',
    footprint: 'star_fort',
    walled: true,
    lore: '萊茵帝國王都，六角星形石造稜堡雄踞丘陵，沿河高地上的學院俯瞰萊茵河碼頭。',
    landmarks: ['騎士學院', '帝國軍械院', '萊茵石岸', '帝國議會廳'],
    roofColors: ['#9f4432', '#5b6878', '#b77f3c', '#7c4c38'],
    wallColor: '#c4bdb0',
    scale: 1.46,
  },
  soriel: {
    layout: 'holy_rings',
    footprint: 'circle',
    walled: true,
    lore: '平原正中心的聖環教廷聖都，四條聖河繞過白石圓城，外環為朝聖者區，內環為神殿群，是全大陸路程基準點。',
    landmarks: ['聖環主殿', '教廷聖塔', '審判迴廊', '朝聖大道'],
    roofColors: ['#34546a', '#577683', '#79868a', '#ae8151'],
    wallColor: '#ede6d6',
    scale: 1.44,
  },
  albena: {
    layout: 'hill_terrace',
    footprint: 'irregular',
    walled: true,
    lore: '奧德聯邦依山而建的不規則丘陵階梯城，街道隨坡蜿蜒高低起伏，七議席議會坐鎮山巔。',
    landmarks: ['七議席議會廳', '梯田酒坊街', '商業鐘樓'],
    scale: 1.2,
  },
  rivervale: {
    layout: 'river_cut',
    footprint: 'open',
    walled: false,
    lore: '中央平原北緣的開放式河谷商鎮，沒有高聳城牆，跨河石橋與穀倉市集沿兩岸舒展。',
    landmarks: ['河谷石橋', '中立會館', '穀倉市集'],
    scale: 0.86,
  },
  silverkeep: {
    layout: 'white_citadel',
    footprint: 'star_fort',
    walled: true,
    lore: '晨曦王國北方的銀白石砌要塞，距離河谷鎮不遠，高聳白塔與星形城垣俯瞰北疆官道；也是魯恩與主角臨別相約的神秘之地。',
    landmarks: ['銀輝主塔', '白銀騎士校場', '北疆瞭望台'],
    roofColors: ['#4a6b8e', '#c8cfd6', '#3d5878', '#d4b46a'],
    wallColor: '#e4e8ee',
    scale: 1.06,
  },
  coast_ferry: {
    layout: 'harbor_bay',
    footprint: 'crescent',
    walled: false,
    lore: '晨曦王國面向東海群島的開闊渡口小鎮，棧橋與燈塔日夜接駁往來潮汐港的帆船。',
    landmarks: ['晨曦燈塔', '海渡棧橋'],
    scale: 0.82,
  },
  ironforge: {
    layout: 'mountain_keep',
    footprint: 'irregular',
    walled: true,
    lore: '北境群山核心的矮人王都，不規則巨岩堡壘鑿入雪峰山體，層疊中央長燃「心火熔源」。',
    landmarks: ['心火熔源', '矮人大鍛廳', '山心升降井'],
    waterColor: '#ff7028',
    waterGlow: true,
    scale: 1.4,
  },
  greyrock: {
    layout: 'mountain_keep',
    footprint: 'square',
    walled: true,
    lore: '北境西緣花崗岩方形山口要塞，厚重垛牆與箭塔扼守通往矮人王國的險道。',
    landmarks: ['花崗岩外堡', '山口關門'],
    scale: 0.96,
  },
  snowridge: {
    layout: 'mountain_keep',
    footprint: 'square',
    walled: true,
    lore: '橫跨南北雪山隘口的矩形石砌關牆與烽火哨站，高處長明烽火終年為商隊指路。',
    landmarks: ['長明烽火台', '暖爐商驛'],
    scale: 0.84,
  },
  windhammer: {
    layout: 'mountain_keep',
    footprint: 'open',
    walled: false,
    lore: '北境高山牧地上的無牆山民村落，原木長屋與牧柵散落於松林與雪坡之間。',
    landmarks: ['風錘長屋', '高山牧柵'],
    scale: 0.66,
  },
  bloodplume: {
    layout: 'volcanic_spire',
    footprint: 'star_fort',
    walled: true,
    lore: '矗立在南境火山口上的星芒黑曜石王都，血晶尖塔環繞赤焰王座廳，熔岩河奔流城下。',
    landmarks: ['赤焰王座廳', '血誓碑谷', '魔能尖塔'],
    scale: 1.42,
  },
  moltenhold: {
    layout: 'volcanic_spire',
    footprint: 'star_fort',
    walled: true,
    lore: '西方火山群核心的鋼鐵星形稜堡，岩漿河流貫穿千爐工坊，火光映紅夜空。',
    landmarks: ['千爐工坊', '黑鐵熔橋'],
    scale: 1.08,
  },
  shadow_vale: {
    layout: 'volcanic_spire',
    footprint: 'irregular',
    walled: true,
    lore: '藏於裂谷暗影中的不規則峽谷魔城，高聳尖塔林立於灰燼峭壁之間。',
    landmarks: ['暗影尖塔', '幽谷市集'],
    scale: 1.12,
  },
  silent_tomb: {
    layout: 'volcanic_spire',
    footprint: 'irregular',
    walled: true,
    lore: '荒原極南的古墓與聖堂之城，黑石列柱與祭壇順著焦岩地形盤踞。',
    landmarks: ['寂墓大聖堂', '枯骨迴廊'],
    scale: 1.05,
  },
  bone_hills: {
    layout: 'volcanic_spire',
    footprint: 'square',
    walled: true,
    lore: '魔族與中央平原交界的前線方形荒丘哨堡，獸骨旗幟與黑石壘牆戒備森嚴。',
    landmarks: ['獸骨瞭望塔', '前線兵營'],
    scale: 0.86,
  },
  rotmarsh: {
    layout: 'volcanic_spire',
    footprint: 'open',
    walled: false,
    lore: '荒原東南沼澤低地裡的小型無牆村落，吊腳木屋沿濕地棧道零星分布。',
    landmarks: ['腐沼木棧', '採藥茅棚'],
    scale: 0.64,
  },
  ashport: {
    layout: 'harbor_bay',
    footprint: 'crescent',
    walled: false,
    lore: '南境枯萎荒原東南端的中立半月海港，黑岩海堤庇護著荒原唯一穩定的海上商路。',
    landmarks: ['灰岩海堤', '黑帆商埠'],
    groundColors: ['#5b463a', '#46362e', '#6f5a4b'],
    waterColor: '#28495c',
    scale: 0.92,
  },
  silvermoon: {
    layout: 'forest_canopy',
    footprint: 'irregular',
    walled: false,
    lore: '古樹森林深處的精靈王都，沒有厚重石牆，以月影聖樹與銀白尖塔交織成天然林冠之都。',
    landmarks: ['月影聖樹', '銀月王庭高塔', '星泉花園'],
    scale: 1.36,
  },
  mosswhisper: {
    layout: 'forest_canopy',
    footprint: 'open',
    walled: false,
    lore: '古樹森林西緣的無牆林間小村，幾十座苔蘚木屋掩映在古木濃蔭之下。',
    landmarks: ['苔語藥坊', '林緣老樹'],
    scale: 0.66,
  },
  windspeak: {
    layout: 'forest_canopy',
    footprint: 'square',
    walled: true,
    lore: '外來旅人踏入古樹森林的方形木石邊境哨堡，樹冠箭塔俯瞰林道。',
    landmarks: ['風語樹哨', '林境石門'],
    scale: 0.84,
  },
  tidehaven: {
    layout: 'harbor_bay',
    footprint: 'crescent',
    walled: true,
    lore: '七潮議會坐鎮的東海半月形巨港，內灣棧橋停滿遠洋商船，是前往炎華之地的起航樞紐。',
    landmarks: ['七潮議事廳', '遠洋巨泊碼頭', '潮汐大燈塔'],
    scale: 1.32,
  },
  coral_bay: {
    layout: 'harbor_bay',
    footprint: 'crescent',
    walled: false,
    lore: '東海群島南側無牆的珊瑚淺灣小鎮，潛海採珠者與海底渡船雲集。',
    landmarks: ['珊瑚淺灣棧橋', '潛海鐘樓'],
    scale: 0.86,
  },
  canglue: {
    layout: 'holy_rings',
    footprint: 'circle',
    walled: true,
    archStyle: 'undersea',
    lore: '玉璘族坐落於東海靈嶼之上的玉闕仙都，環島碧水與白玉迴廊間亭台水榭終年宴樂不絕。',
    landmarks: ['玉璘四時殿', '滄月白玉闕', '潮音水榭'],
    roofColors: ['#3ca196', '#d8b464', '#5ec0c8', '#b85c6b'],
    wallColor: '#d7ebe8',
    groundColors: ['#3b5e54', '#486e60', '#2d4d48'],
    waterColor: '#369ea8',
    waterGlow: true,
    scale: 0.84,
  },
  sandcastle: {
    layout: 'desert_oasis',
    footprint: 'open',
    walled: false,
    lore: '西部荒野的無牆開放營鎮，中央矗立駝骨風鈴沙堡，外圍鋪開帳環市集。',
    landmarks: ['駝骨風鈴沙堡', '帳環市集'],
    scale: 0.88,
  },
  sunscorch: {
    layout: 'desert_oasis',
    footprint: 'open',
    walled: false,
    lore: '西部荒野炙熱草原上的無牆赤鬃部族小營地，獸骨硬皮帳群散落草坡。',
    landmarks: ['赤鬃大帳', '部族角鬥場'],
    scale: 0.68,
  },
  stilltide_oasis: {
    layout: 'desert_oasis',
    footprint: 'open',
    walled: false,
    lore: '大漠深處碧水環繞的無牆綠洲小村，棕櫚樹蔭庇護著商隊與月尾、沙痕部族。',
    landmarks: ['靜潮甘泉', '綠洲商驛'],
    scale: 0.68,
  },
  longan: {
    layout: 'river_bank',
    footprint: 'square',
    walled: true,
    lore: '東大陸大燁朝廷方正王都，運河沿皇城外側流淌，皇城御街、太學貢院與瓦舍勾欄鼎盛繁華。',
    landmarks: ['大燁皇城御街', '太學貢院', '瓦舍勾欄', '龍安運河'],
    scale: 1.46,
  },
  pingjiang: {
    layout: 'river_bank',
    footprint: 'square',
    walled: true,
    lore: '炎華南域方正水鄉名城，臨河石岸與市街相連，絲織、刺繡與瓷器工坊沿河林立。',
    landmarks: ['織工行會', '萍江碼頭', '十里瓷坊'],
    scale: 1.18,
  },
  quanzhou: {
    layout: 'harbor_bay',
    footprint: 'crescent',
    walled: true,
    archStyle: 'eastern',
    lore: '大燁面向東海的半月形海貿大港，蕃坊、市舶司與火藥坊並立，十日遠洋航線直抵潮汐港。',
    landmarks: ['市舶司巨港', '蕃坊商街', '火藥工坊'],
    roofColors: ['#9f3628', '#3c5460', '#c7923c', '#5e4635'],
    scale: 1.24,
  },
  qingqiu: {
    layout: 'forest_canopy',
    footprint: 'open',
    walled: false,
    archStyle: 'eastern',
    lore: '大燁西北白樺山林間無牆的靈狐族村落，紅楓古祠與飛簷木樓掩映山谷。',
    landmarks: ['青丘仙祠', '白樺山谷村社'],
    roofColors: ['#a6402e', '#6f4f38', '#c9883c', '#4b5d44'],
    scale: 0.7,
  },
  jinzhang: {
    layout: 'steppe_orda',
    footprint: 'circle',
    walled: false,
    lore: '人馬族媞丹汗國草原王都，無固定石牆，天可汗斡魯朵大金帳居中、圓帳如星並設那達慕大場。',
    landmarks: ['天可汗金帳（斡魯朵）', '那達慕大場', '南北兩院大帳'],
    scale: 1.34,
  },
  yinghe: {
    layout: 'steppe_orda',
    footprint: 'open',
    walled: false,
    lore: '鷹河畔的無牆茶馬互市鎮，大燁商旅與媞丹牧民在木橋邊的寬闊市集交易茶絲戰馬。',
    landmarks: ['茶馬互市廣場', '鷹河木橋', '海東鷹房'],
    scale: 0.88,
  },
}

/** 根據地下城名稱與地區決定專屬地牢遺跡風格（徹底告別城鎮模型！） */
function classifyDungeonFootprint(loc: Location): { footprint: FootprintShape; lore: string; landmarks: string[] } {
  const n = loc.name
  if (n.includes('墓') || n.includes('陵')) {
    return {
      footprint: 'dungeon_crypt',
      lore: `${n}：陰鬱幽暗的古老地下墓室與石碑廢墟，斷裂拱門下盤踞著亡靈與低語詛咒。`,
      landmarks: ['古墓石拱入口', '殘破墓碑群', '幽火符文陣'],
    }
  }
  if (n.includes('裂隙') || n.includes('地獄') || n.includes('熔') || loc.region === 'south') {
    return {
      footprint: 'dungeon_lava',
      lore: `${n}：灼熱魔氣翻湧的焦岩火山裂口，黑曜石刺與發光熔岩池環繞地底深淵。`,
      landmarks: ['焦岩火山裂口', '黑曜石尖刺', '熔岩深淵'],
    }
  }
  if (n.includes('洞') || n.includes('窟') || n.includes('穴') || n.includes('谷') || n.includes('嵴') || n.includes('根')) {
    return {
      footprint: 'dungeon_cave',
      lore: `${n}：嶙峋險峻的天然岩窟與幽深裂谷，發光晶簇與魔物巢穴隱藏於峭壁之間。`,
      landmarks: ['險峻巨岩洞口', '幽光晶石簇', '崎嶇山道'],
    }
  }
  return {
    footprint: 'dungeon_ruin',
    lore: `${n}：被歲月與戰火侵蝕的古代遺址，半塌石柱、殘垣斷壁與失落祭壇靜候探索。`,
    landmarks: ['半塌古殿殘垣', '倒塌石柱群', '失落祭壇'],
  }
}

const SHAPE_MAP: Record<string, PlaceCategory> = {
  capital: 'capital',
  city: 'city',
  town: 'town',
  port: 'port',
  village: 'village',
  fortress: 'fort',
  outpost: 'fort',
  dungeon: 'dungeon',
}

const SCALE_BY_CAT: Record<PlaceCategory, number> = {
  capital: 1.4,
  city: 1.15,
  town: 0.86,
  port: 0.94,
  village: 0.66,
  fort: 0.9,
  dungeon: 0.88,
}

const DEFAULT_FOOTPRINT_BY_CAT: Record<PlaceCategory, { footprint: FootprintShape; walled: boolean }> = {
  capital: { footprint: 'star_fort', walled: true },
  city: { footprint: 'irregular', walled: true },
  town: { footprint: 'open', walled: false },
  port: { footprint: 'crescent', walled: false },
  village: { footprint: 'open', walled: false },
  fort: { footprint: 'square', walled: true },
  dungeon: { footprint: 'dungeon_ruin', walled: false },
}

export const LEGEND_ITEMS: { cat: PlaceCategory; name: string; color: string }[] = [
  { cat: 'capital', name: '首都 / 王都', color: '#e04a3a' },
  { cat: 'city', name: '城市', color: '#d46b3b' },
  { cat: 'town', name: '城鎮', color: '#d99a2e' },
  { cat: 'port', name: '港口', color: '#3986cc' },
  { cat: 'village', name: '村落', color: '#4ea352' },
  { cat: 'fort', name: '要塞 / 哨站', color: '#8f725c' },
  { cat: 'dungeon', name: '地下城 / 遺址', color: '#a567d4' },
]

export const REGION_LABELS: { id: string; name: string; px: number; py: number }[] = [
  { id: 'central', name: '中央平原與丘陵地帶', px: 500, py: 465 },
  { id: 'north', name: '北境群山', px: 380, py: 90 },
  { id: 'south', name: '南境枯萎荒原', px: 340, py: 825 },
  { id: 'forest', name: '古樹森林', px: 190, py: 485 },
  { id: 'west', name: '西部荒野', px: 82, py: 445 },
  { id: 'east_sea', name: '東海群島', px: 965, py: 500 },
  { id: 'yanhua_south', name: '炎華南域', px: 1385, py: 760 },
  { id: 'yanhua_north', name: '炎華北原', px: 1395, py: 245 },
]

let cachedWorldGraphKey = ''
let cachedWorldGraph: { nodes: WorldNode[]; routes: WorldRoute3D[]; nodeMap: Map<string, WorldNode> } | null = null

/** 構建完整的 3D 世界節點清單（含 32 座聚落與所有掛接於路線上的地下城；按路線與地點簽章快取復用） */
export function buildWorldGraph(): { nodes: WorldNode[]; routes: WorldRoute3D[]; nodeMap: Map<string, WorldNode> } {
  const locs = geography.locations
  const rts = geography.routes
  const lastLocId = locs.length > 0 ? locs[locs.length - 1]!.id : ''
  const lastRoute = rts.length > 0 ? rts[rts.length - 1]! : null
  const graphKey = `${locs.length}|${rts.length}|${geography.regions.length}|${lastLocId}|${lastRoute ? `${lastRoute.a}>${lastRoute.b}` : ''}`
  if (cachedWorldGraph && cachedWorldGraphKey === graphKey) {
    return cachedWorldGraph
  }

  // Atlas-only coordinates. Routes, labels and attached locations use the same bank anchor.
  const places:Record<string,number[]> = {...overview.places,
    rhineburg:[427,323], dawnlight:[672,422], albena:[494,560], silvermoon:[207,422],
    longan:[1442,528], pingjiang:[1315,675], yinghe:[1323,275],
    coast_ferry:[736,471], quanzhou:[1252,478], ashport:[545,860],
    tidehaven:[925,418], coral_bay:[1100,486]
  }
  const regionNameOf = (rid: string) => geography.regions.find((r) => r.id === rid)?.name ?? rid
  const nodeMap = new Map<string, WorldNode>()
  const nodes: WorldNode[] = []

  // 1. 先建有明確座標的聚落
  for (const loc of geography.locations) {
    const coord = places[loc.id]
    if (!coord) continue
    const [px = 0, py = 0] = coord
    const cat = SHAPE_MAP[loc.type] ?? 'town'
    const base = REGION_DEFAULTS[loc.region] ?? REGION_DEFAULTS.central!
    const catDef = DEFAULT_FOOTPRINT_BY_CAT[cat]
    const ov = CITY_OVERRIDES[loc.id] ?? {}
    const { wx, wz } = pxToWorld(px, py)
    const node: WorldNode = {
      id: loc.id,
      name: loc.name,
      region: loc.region,
      regionName: regionNameOf(loc.region),
      faction: loc.faction,
      category: cat,
      rawType: loc.type,
      px,
      py,
      wx,
      wz,
      seed: hashId(loc.id),
      profile: {
        ...base,
        footprint: catDef.footprint,
        walled: catDef.walled,
        lore: loc.note || `${regionNameOf(loc.region)}的重要聚落。`,
        landmarks: [loc.name],
        scale: SCALE_BY_CAT[cat],
        ...ov,
      },
    }
    nodeMap.set(node.id, node)
    nodes.push(node)
  }

  // 2. 地下城依精確地理錨點或穩定方位角定位（確保東海島嶼獨立分離、沿海遺跡不落入海峽）
  const DUNGEON_FIXED_COORDS: Record<string, [number, number]> = {
    skull_isle: [996, 248],       // 骷髏潮島：東海北部獨立險惡孤島，與潮汐港、珊瑚灣隔海相望
    tidefall_cave: [1072, 536],   // 潮隕洞窟：與珊瑚灣鎮(1102,486)共處同一座雙灣珊瑚島西南岬
    gunpowder_ruins: [1284, 454], // 火藥坊遺址：瑔州港東北內陸山麓，不伸入東海海峽
    redemption_pit: [452, 132],   // 深贖之穴：鐵爐堡東南麓深谷山腹，與矮人王都保持充裕野外間距
    giants_spine: [176, 148],     // 巨人之嵴：灰岩壁壘西南高脊
    echo_canyon: [62, 492],       // 回音峽谷：沙堡鎮北側內陸岩峽
  }
  const anchorCount = new Map<string, number>()
  for (const loc of geography.locations) {
    if (loc.type !== 'dungeon' || nodeMap.has(loc.id)) continue
    const edge = geography.routes.find((r) => (r.a === loc.id && nodeMap.has(r.b)) || (r.b === loc.id && nodeMap.has(r.a)))
    if (!edge) continue
    const anchorId = edge.a === loc.id ? edge.b : edge.a
    const anchor = nodeMap.get(anchorId)!
    const idx = anchorCount.get(anchorId) ?? 0
    anchorCount.set(anchorId, idx + 1)
    const fixed = DUNGEON_FIXED_COORDS[loc.id]
    const baseAngle = ((hashId(loc.id) % 360) * Math.PI) / 180 + idx * 1.45
    const distPx = 50 + Math.min(28, (edge.days?.[0] ?? 1) * 10)
    let px = anchor.px + Math.cos(baseAngle) * distPx
    let py = anchor.py + Math.sin(baseAngle) * distPx
    if (fixed) {
      px = fixed[0]
      py = fixed[1]
    } else {
      // 在 16 個候選方位中挑選既處於乾燥內陸山野、又與所有聚落保持充裕郊野距離的最佳位置
      let bestScore = -Infinity
      for (let step = 0; step < 16; step++) {
        const candAng = baseAngle + (step * Math.PI * 2) / 16
        const cx = Math.max(36, Math.min(MAP_IMG_W - 36, anchor.px + Math.cos(candAng) * distPx))
        const cy = Math.max(36, Math.min(MAP_IMG_H - 36, anchor.py + Math.sin(candAng) * distPx))
        const coast = sampleCoastSignedDistance(cx / MAP_IMG_W, cy / MAP_IMG_H)
        let minNodeDist = Infinity
        for (const existing of nodes) {
          const d = Math.hypot(existing.px - cx, existing.py - cy)
          if (d < minNodeDist) minNodeDist = d
        }
        const landBonus = coast > 0.016 ? 200 : coast > 0.004 ? 60 : -500
        const spacingScore = Math.min(minNodeDist, 72) * 2.2 - step * 1.5
        const total = landBonus + spacingScore
        if (total > bestScore) {
          bestScore = total
          px = cx
          py = cy
        }
      }
    }
    const base = REGION_DEFAULTS[loc.region] ?? REGION_DEFAULTS.central!
    const dClass = classifyDungeonFootprint(loc)
    const { wx, wz } = pxToWorld(px, py)
    const node: WorldNode = {
      id: loc.id,
      name: loc.name,
      region: loc.region,
      regionName: regionNameOf(loc.region),
      faction: null,
      category: 'dungeon',
      rawType: 'dungeon',
      px,
      py,
      wx,
      wz,
      seed: hashId(loc.id),
      profile: {
        ...base,
        layout: 'dungeon_site',
        footprint: dClass.footprint,
        walled: false,
        lore: loc.note || dClass.lore,
        landmarks: dClass.landmarks,
        scale: SCALE_BY_CAT.dungeon,
      },
    }
    nodeMap.set(node.id, node)
    nodes.push(node)
  }

  // 3. 路線
  const routes: WorldRoute3D[] = []
  for (let i = 0; i < geography.routes.length; i++) {
    const r = geography.routes[i]!
    const a = nodeMap.get(r.a)
    const b = nodeMap.get(r.b)
    if (!a || !b || !r.days) continue
    routes.push({
      id: `${r.a}-${r.b}-${i}`,
      a,
      b,
      days: r.days as [number, number],
      mode: r.mode as WorldRoute3D['mode'],
      note: r.note,
    })
  }

  cachedWorldGraphKey = graphKey
  cachedWorldGraph = { nodes, routes, nodeMap }
  return cachedWorldGraph
}

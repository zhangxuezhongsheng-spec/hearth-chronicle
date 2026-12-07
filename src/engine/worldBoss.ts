// 世界 Boss 系統（涵蓋全大陸 32 座聚落近郊與 32 張專屬大型預製地圖）。
// - 每隻世界 Boss 綁定一張大型預製固定地圖（special_maps.json）與所屬城鎮的公會委託欄。
// - 擊敗後永久記錄擊殺旗標、必定掉落固定專屬裝備／物品／信物，且世界 Boss 永不再刷新。
// - 所屬城鎮公會委託欄必定發布「取回世界 Boss 信物」委託，不受公會階級門檻與換日刷新撤下影響，
//   即使玩家先打倒世界 Boss 再回城接取委託，也可直接交出信物領取賞金。

import type { BattleTheme } from './combatGrid'
import type { EncounterGroup } from './data'
import { registerGear } from './gear'
import { itemLabel } from './itemKey'
import type { GameState, GearSpec, GuildRank, ItemDelta, Quest } from './types'

export interface WorldBossFixedGear {
  name: string
  desc: string
  spec: GearSpec
}

export interface WorldBossDef {
  /** 與 enemies.json 對應的世界 Boss 怪物 id */
  id: string
  /** 地圖與戰場顯示稱號 */
  name: string
  /** 所屬大型預製特殊地圖 id（special_maps.json） */
  specialMapId: string
  /** 專屬戰鬥與大世界地貌主題 */
  biome: BattleTheme
  /** 給介面顯示的地貌標籤 */
  biomeLabel: string
  /** Boss 在特殊地圖中的固定座標 */
  at: { x: number; y: number }
  /** 歸屬城鎮（公會委託欄必刷討伐委託的城市） */
  townId: string
  /** 開戰編組（世界 Boss 本體 + 護衛） */
  group: EncounterGroup
  /** 擊敗後必掉的討伐信物（用於交付城鎮委託欄） */
  tokenItem: string
  /** 擊敗後必掉的固定物品／珍稀材料 */
  fixedItems: { item: string; qty: number }[]
  /** 擊敗後必掉的固定專屬裝備 */
  fixedGear: WorldBossFixedGear[]
  /** 擊敗後額外固定金幣賞金 */
  bonusMoneyCc: number
  /** 擊敗後額外公會功績 */
  bonusMerit: number
  /** 歸屬城鎮公會委託欄必刷的信物交付委託 */
  quest: {
    id: string
    rank: GuildRank
    title: string
    reward_cc: number
  }
}

export const WORLD_BOSSES: WorldBossDef[] = [
  {
    id: 'wb_dawnlight_forest_king',
    name: '古森朽王・莫爾甘',
    specialMapId: 'sm_dawnlight_forest',
    biome: 'forest',
    biomeLabel: '古林密境',
    at: { x: 17, y: 3 },
    townId: 'dawnlight',
    group: [
      ['wb_dawnlight_forest_king', 1],
      ['corrupted_treant', 1],
      ['thornvine', 2],
    ],
    tokenItem: '朽王的枯榮鹿冠',
    fixedItems: [
      { item: '翡翠古樹心髓', qty: 3 },
    ],
    fixedGear: [
      {
        name: '晨林破曉巨劍',
        desc: '討伐晨光森林世界 Boss「古森朽王・莫爾甘」所獲的傳說巨劍，星隕鐵刃鋒纏繞驅散腐朽的破曉光輝。',
        spec: {
          base: 'greatsword',
          material: 'star_iron',
          rarity: 'legendary',
          enchants: {
            mods: { hit: 2, damage: 4, crit: 1 },
            offense: { radiant: 0.25 },
          },
          attrs: { str: 2 },
          triggers: ['hit_radiant_smite'],
          setId: 'set_dawn_vanguard',
        },
      },
      {
        name: '古樹之心護符',
        desc: '以莫爾甘胸膛核心凝鍊而成的星辰石護符，蘊含千年森靈生機，能大幅抵禦劇毒與死靈侵蝕。',
        spec: {
          base: 'amulet_ward',
          material: 'starstone',
          rarity: 'legendary',
          enchants: {
            mods: { dr: 2, evade: 1, save: 2 },
            resist: { poison: -0.5, necrotic: -0.25 },
          },
          attrs: { fai: 2, str: 1 },
          triggers: ['turn_regen_shield'],
          setId: 'set_dawn_vanguard',
        },
      },
    ],
    bonusMoneyCc: 1500,
    bonusMerit: 20,
    quest: {
      id: 'wb_quest_dawnlight_forest_king',
      rank: 'A',
      title: '討伐晨光森林的「古森朽王・莫爾甘」（取回朽王的枯榮鹿冠）',
      reward_cc: 2400,
    },
  },
  {
    id: "wb_soriel_star_paladin",
    name: "墜星聖裁騎士・奧瑞利安",
    specialMapId: "sm_soriel_cathedral",
    biome: "castle",
    biomeLabel: "古堡城塞",
    at: { x: 17, y: 3 },
    townId: "soriel",
    group: [["wb_soriel_star_paladin", 1], ["blood_oath_paladin", 1], ["imperial_knight", 2]],
    tokenItem: "墜星騎士的裂光聖印",
    fixedItems: [{ item: "星隕聖金殘片", qty: 3 }],
    fixedGear: [
      {
        name: "墜星審判長劍",
        desc: "討伐沉沒聖堂世界 Boss「墜星聖裁騎士・奧瑞利安」所獲的傳說長劍，劍身流轉星塵光輝。",
        spec: {"base": "longsword", "material": "star_iron", "rarity": "legendary", "enchants": {"mods": {"hit": 2, "damage": 4, "crit": 1}, "offense": {"radiant": 0.3}}, "attrs": {"str": 2, "fai": 1}, "triggers": ["hit_radiant_smite"], "setId": "set_dawn_vanguard"},
      },
      {
        name: "聖堂裂星胸鎧",
        desc: "以聖堂星輝鑄就的傳說板甲，對神聖與暗影侵蝕皆有卓越抗性。",
        spec: {"base": "plate", "material": "star_iron", "rarity": "legendary", "enchants": {"mods": {"dr": 3, "save": 2}, "resist": {"radiant": -0.4, "shadow": -0.25}}, "attrs": {"str": 2}, "triggers": ["low_hp_bastion"], "setId": "set_dawn_vanguard"},
      }
    ],
    bonusMoneyCc: 1900,
    bonusMerit: 24,
    quest: {
      id: "wb_quest_soriel_star_paladin",
      rank: "S",
      title: "討伐沉沒聖堂古堡的「墜星聖裁騎士・奧瑞利安」（取回墜星騎士的裂光聖印）",
      reward_cc: 3000,
    },
  },
  {
    id: "wb_rhineburg_iron_colossus",
    name: "千爐黑鐵巨像・瓦爾坎",
    specialMapId: "sm_rhineburg_deepforge",
    biome: "dungeon",
    biomeLabel: "地牢秘庫",
    at: { x: 17, y: 3 },
    townId: "rhineburg",
    group: [["wb_rhineburg_iron_colossus", 1], ["blackiron_overseer", 1], ["ember_titan", 1]],
    tokenItem: "瓦爾坎的熔鐵爐心印",
    fixedItems: [{ item: "帝國秘鍛精鋼", qty: 3 }],
    fixedGear: [
      {
        name: "千爐轟雷戰錘",
        desc: "從黑鐵巨像瓦爾坎臂甲中鍛拆出的傳說戰錘，揮擊時迸發熾熱熔渣與震盪波。",
        spec: {"base": "warhammer", "material": "adamantine", "rarity": "legendary", "enchants": {"mods": {"hit": 2, "damage": 5}, "offense": {"fire": 0.3}}, "attrs": {"str": 3}},
      },
      {
        name: "黑鐵鍛爐塔盾",
        desc: "厚重無比的精金塔盾，能抵禦烈焰焚燒與正面的重擊衝撞。",
        spec: {"base": "tower_shield", "material": "adamantine", "rarity": "legendary", "enchants": {"mods": {"dr": 3, "evade": 1}, "resist": {"fire": -0.5, "bludgeoning": -0.25}}, "attrs": {"str": 2}},
      }
    ],
    bonusMoneyCc: 1950,
    bonusMerit: 24,
    quest: {
      id: "wb_quest_rhineburg_iron_colossus",
      rank: "S",
      title: "討伐帝國深鑄古地牢的「千爐黑鐵巨像・瓦爾坎」（取回瓦爾坎的熔鐵爐心印）",
      reward_cc: 3100,
    },
  },
  {
    id: "wb_albena_crimson_lord",
    name: "猩紅酒爵・德拉庫爾",
    specialMapId: "sm_albena_vampire_keep",
    biome: "castle",
    biomeLabel: "古堡城塞",
    at: { x: 17, y: 3 },
    townId: "albena",
    group: [["wb_albena_crimson_lord", 1], ["blood_knight", 1], ["blood_priest", 2]],
    tokenItem: "猩紅酒爵的血晶聖杯",
    fixedItems: [{ item: "永夜血釀精粹", qty: 3 }],
    fixedGear: [
      {
        name: "血月細劍・緋刺",
        desc: "猩紅酒爵德拉庫爾的隨身佩劍，劍刃如血晶般細利，斬擊時能汲取生機。",
        spec: {"base": "rapier", "material": "riftsteel", "rarity": "legendary", "enchants": {"mods": {"hit": 3, "damage": 3, "crit": 2}, "offense": {"necrotic": 0.25}}, "attrs": {"dex": 2, "cha": 1}},
      },
      {
        name: "夜爵絲絨禮袍",
        desc: "古堡秘織的暗紅魔紋長袍，賦予穿戴者鬼魅般的閃避與暗影抗性。",
        spec: {"base": "robe", "material": "starweave", "rarity": "legendary", "enchants": {"mods": {"evade": 3, "save": 2}, "resist": {"necrotic": -0.45, "shadow": -0.35}}, "attrs": {"cha": 2, "dex": 1}},
      }
    ],
    bonusMoneyCc: 1550,
    bonusMerit: 20,
    quest: {
      id: "wb_quest_albena_crimson_lord",
      rank: "A",
      title: "討伐霧嶺古爵城堡的「猩紅酒爵・德拉庫爾」（取回猩紅酒爵的血晶聖杯）",
      reward_cc: 2500,
    },
  },
  {
    id: "wb_rivervale_warlord",
    name: "斷旗亡靈督軍・凱薩爾",
    specialMapId: "sm_rivervale_graveyard",
    biome: "graveyard",
    biomeLabel: "古墓陵原",
    at: { x: 17, y: 3 },
    townId: "rivervale",
    group: [["wb_rivervale_warlord", 1], ["skeleton_knight", 2], ["crypt_necromancer", 1]],
    tokenItem: "凱薩爾的斷裂帝國軍旗",
    fixedItems: [{ item: "英靈魂鋼碎片", qty: 3 }],
    fixedGear: [
      {
        name: "斷旗霸王長戟",
        desc: "亡靈督軍凱薩爾昔年橫掃河谷的戰戟，沉重鋒銳，揮舞時隱聞戰鼓轟鳴。",
        spec: {"base": "halberd", "material": "star_iron", "rarity": "legendary", "enchants": {"mods": {"hit": 2, "damage": 4, "crit": 1}, "offense": {"slashing": 0.2}}, "attrs": {"str": 3}},
      },
      {
        name: "河床督軍戰盔",
        desc: "歷經百年戰火不毀的古戰場統帥頭盔，能穩固心智並抵禦死靈威壓。",
        spec: {"base": "helm", "material": "mithril", "rarity": "legendary", "enchants": {"mods": {"dr": 2, "save": 2}, "resist": {"necrotic": -0.4, "psychic": -0.3}}, "attrs": {"str": 1, "cha": 2}},
      }
    ],
    bonusMoneyCc: 1400,
    bonusMerit: 18,
    quest: {
      id: "wb_quest_rivervale_warlord",
      rank: "A",
      title: "討伐古戰河床英靈墓地的「斷旗亡靈督軍・凱薩爾」（取回凱薩爾的斷裂帝國軍旗）",
      reward_cc: 2200,
    },
  },
  {
    id: "wb_coast_ferry_captain",
    name: "潮蝕骸船長・布萊克韋爾",
    specialMapId: "sm_coast_ferry_shipwreck",
    biome: "water",
    biomeLabel: "海域礁窟",
    at: { x: 17, y: 3 },
    townId: "coast_ferry",
    group: [["wb_coast_ferry_captain", 1], ["drowned_wrath", 2], ["salt_golem", 1]],
    tokenItem: "布萊克韋爾的羅盤黑印",
    fixedItems: [{ item: "深海幽魂龍骨木", qty: 3 }],
    fixedGear: [
      {
        name: "黑帆浪潮彎刀",
        desc: "附著海潮靈力的骸骨船長彎刀，出招迅捷且附帶冰寒浪蝕傷害。",
        spec: {"base": "scimitar", "material": "mithril", "rarity": "legendary", "enchants": {"mods": {"hit": 2, "damage": 3, "crit": 2}, "offense": {"cold": 0.25}}, "attrs": {"dex": 3}},
      },
      {
        name: "船長防潮星絨靴",
        desc: "浸過秘法鯨油的海盜王皮靴，踏水無礙並大幅提升身法靈動。",
        spec: {"base": "boots", "material": "dragonhide", "rarity": "legendary", "enchants": {"mods": {"evade": 3, "save": 1}, "resist": {"cold": -0.4, "lightning": -0.2}}, "attrs": {"dex": 2}},
      }
    ],
    bonusMoneyCc: 1250,
    bonusMerit: 16,
    quest: {
      id: "wb_quest_coast_ferry_captain",
      rank: "B",
      title: "討伐沉船迷霧海窟的「潮蝕骸船長・布萊克韋爾」（取回布萊克韋爾的羅盤黑印）",
      reward_cc: 2000,
    },
  },
  {
    id: "wb_ironforge_rune_titan",
    name: "失控符文泰坦・巴爾格林",
    specialMapId: "sm_ironforge_runevault",
    biome: "dungeon",
    biomeLabel: "地牢秘庫",
    at: { x: 17, y: 3 },
    townId: "ironforge",
    group: [["wb_ironforge_rune_titan", 1], ["rune_circuit", 2], ["resonance_golem", 1]],
    tokenItem: "巴爾格林的先祖符文核",
    fixedItems: [{ item: "矮人星輝符鐵", qty: 3 }],
    fixedGear: [
      {
        name: "符文泰坦巨斧",
        desc: "刻滿鐵爐先祖雷電符文的雙手巨斧，每一擊皆引動奧術電弧。",
        spec: {"base": "greataxe", "material": "star_iron", "rarity": "legendary", "enchants": {"mods": {"hit": 2, "damage": 5}, "offense": {"lightning": 0.3}}, "attrs": {"str": 3}},
      },
      {
        name: "符文迴路護臂",
        desc: "精雕秘銀符文的鍛造臂甲，極大強化力量與雷電防禦。",
        spec: {"base": "vambraces", "material": "mithril", "rarity": "legendary", "enchants": {"mods": {"dr": 2, "hit": 2}, "resist": {"lightning": -0.5, "arcane": -0.3}}, "attrs": {"str": 2, "int": 1}},
      }
    ],
    bonusMoneyCc: 1900,
    bonusMerit: 24,
    quest: {
      id: "wb_quest_ironforge_rune_titan",
      rank: "S",
      title: "討伐黑曜符文秘庫地牢的「失控符文泰坦・巴爾格林」（取回巴爾格林的先祖符文核）",
      reward_cc: 3000,
    },
  },
  {
    id: "wb_greyrock_gargoyle",
    name: "霜牙石像鬼王・格拉茲",
    specialMapId: "sm_greyrock_frostkeep",
    biome: "castle",
    biomeLabel: "古堡城塞",
    at: { x: 17, y: 3 },
    townId: "greyrock",
    group: [["wb_greyrock_gargoyle", 1], ["storm_gargoyle", 2], ["frost_wyvern", 1]],
    tokenItem: "格拉茲的霜牙石王冠",
    fixedItems: [{ item: "永凍花崗魔石", qty: 3 }],
    fixedGear: [
      {
        name: "霜牙碎岩重矛",
        desc: "以石像鬼王寒晶獠牙打造的長矛，刺擊附帶凍結敵軍的霜寒之力。",
        spec: {"base": "spear", "material": "star_iron", "rarity": "legendary", "enchants": {"mods": {"hit": 3, "damage": 4}, "offense": {"cold": 0.28}}, "attrs": {"str": 2, "dex": 1}},
      },
      {
        name: "凍崖石翼護腿",
        desc: "兼具花崗岩般堅硬與飛翼般輕盈的傳說脛甲。",
        spec: {"base": "greaves", "material": "adamantine", "rarity": "legendary", "enchants": {"mods": {"dr": 3, "evade": 1}, "resist": {"cold": -0.5}}, "attrs": {"str": 2}},
      }
    ],
    bonusMoneyCc: 1750,
    bonusMerit: 22,
    quest: {
      id: "wb_quest_greyrock_gargoyle",
      rank: "A",
      title: "討伐凍崖古王堡壘的「霜牙石像鬼王・格拉茲」（取回格拉茲的霜牙石王冠）",
      reward_cc: 2750,
    },
  },
  {
    id: "wb_windhammer_fenrir",
    name: "暴雪巨狼王・芬里厄",
    specialMapId: "sm_windhammer_snowpine",
    biome: "snow",
    biomeLabel: "永冬冰原",
    at: { x: 17, y: 3 },
    townId: "windhammer",
    group: [["wb_windhammer_fenrir", 1], ["snow_wolf", 3], ["frost_bear", 1]],
    tokenItem: "芬里厄的極光冰牙",
    fixedItems: [{ item: "暴雪銀狼王皮", qty: 3 }],
    fixedGear: [
      {
        name: "極光霜牙長弓",
        desc: "以巨狼王冰晶肋骨與寒松彎製的傳說長弓，箭矢自帶凜冽凍氣。",
        spec: {"base": "longbow", "material": "worldtree", "rarity": "legendary", "enchants": {"mods": {"hit": 3, "damage": 4, "crit": 2}, "offense": {"cold": 0.28}}, "attrs": {"dex": 3}},
      },
      {
        name: "暴雪狼王皮鎧",
        desc: "取自芬里厄脊背的傳說冰原皮甲，輕盈保暖且大幅提升靈巧與閃避。",
        spec: {"base": "leather_armor", "material": "elder_dragonhide", "rarity": "legendary", "enchants": {"mods": {"evade": 3, "dr": 2}, "resist": {"cold": -0.6}}, "attrs": {"dex": 2, "str": 1}},
      }
    ],
    bonusMoneyCc: 1450,
    bonusMerit: 18,
    quest: {
      id: "wb_quest_windhammer_fenrir",
      rank: "A",
      title: "討伐永冬白杉冰原的「暴雪巨狼王・芬里厄」（取回芬里厄的極光冰牙）",
      reward_cc: 2300,
    },
  },
  {
    id: "wb_snowridge_lich",
    name: "霜冠巫妖・赫爾加",
    specialMapId: "sm_snowridge_frosttomb",
    biome: "graveyard",
    biomeLabel: "古墓陵原",
    at: { x: 17, y: 3 },
    townId: "snowridge",
    group: [["wb_snowridge_lich", 1], ["crypt_lich", 1], ["skeleton_knight", 2]],
    tokenItem: "赫爾加的永凍冰冠",
    fixedItems: [{ item: "萬年冰魂命匣碎片", qty: 3 }],
    fixedGear: [
      {
        name: "霜冠冰晶法杖",
        desc: "霜冠巫妖赫爾加生前執掌的極寒權杖，極幅增幅奧術與冰霜法術威力。",
        spec: {"base": "spellstaff", "material": "divine_wood", "rarity": "legendary", "enchants": {"mods": {"hit": 3, "damage": 4, "save": 2}, "offense": {"cold": 0.35}}, "attrs": {"int": 3}},
      },
      {
        name: "永凍冰魂墜飾",
        desc: "封存著北境極寒魂火的星辰石墜飾，令佩戴者無懼寒霜與死靈魔咒。",
        spec: {"base": "pendant_cold", "material": "starstone", "rarity": "legendary", "enchants": {"mods": {"save": 3, "dr": 1}, "resist": {"cold": -0.6, "necrotic": -0.35}}, "attrs": {"int": 2, "fai": 1}},
      }
    ],
    bonusMoneyCc: 1800,
    bonusMerit: 22,
    quest: {
      id: "wb_quest_snowridge_lich",
      rank: "S",
      title: "討伐萬年冰封古墓的「霜冠巫妖・赫爾加」（取回赫爾加的永凍冰冠）",
      reward_cc: 2850,
    },
  },
  {
    id: "wb_bloodplume_archdemon",
    name: "熾翼血魔大公・卡爾維斯",
    specialMapId: "sm_bloodplume_citadel",
    biome: "castle",
    biomeLabel: "古堡城塞",
    at: { x: 17, y: 3 },
    townId: "bloodplume",
    group: [["wb_bloodplume_archdemon", 1], ["primordial_balor", 1], ["blood_oath_paladin", 1], ["blood_knight", 1]],
    tokenItem: "卡爾維斯的熾翼魔角",
    fixedItems: [{ item: "大公血炎晶核", qty: 3 }],
    fixedGear: [
      {
        name: "熾翼大公裂界刃",
        desc: "血魔大公卡爾維斯所持的傳說裂界巨劍，揮斬間燃起焚城血焰。",
        spec: {"base": "rift_blade", "material": "chronicle_steel", "rarity": "legendary", "enchants": {"mods": {"hit": 3, "damage": 5, "crit": 2}, "offense": {"fire": 0.35, "shadow": 0.2}}, "attrs": {"str": 3, "cha": 1}},
      },
      {
        name: "深紅王座魔龍鎧",
        desc: "以深紅大公鱗甲重鍛的傳說重鎧，賦予穿戴者近乎無敵的火焰與暗影防護。",
        spec: {"base": "plate", "material": "chronicle_steel", "rarity": "legendary", "enchants": {"mods": {"dr": 4, "save": 2}, "resist": {"fire": -0.6, "shadow": -0.4}}, "attrs": {"str": 2, "fai": 1}},
      }
    ],
    bonusMoneyCc: 2400,
    bonusMerit: 30,
    quest: {
      id: "wb_quest_bloodplume_archdemon",
      rank: "S",
      title: "討伐深紅王座黑城堡的「熾翼血魔大公・卡爾維斯」（取回卡爾維斯的熾翼魔角）",
      reward_cc: 3800,
    },
  },
  {
    id: "wb_moltenhold_wyrm",
    name: "熔核炎龍・伊格尼亞斯",
    specialMapId: "sm_moltenhold_caldera",
    biome: "lava",
    biomeLabel: "火山熔域",
    at: { x: 17, y: 3 },
    townId: "moltenhold",
    group: [["wb_moltenhold_wyrm", 1], ["ember_titan", 1], ["magma_wyrmling", 2]],
    tokenItem: "伊格尼亞斯的熔核龍心",
    fixedItems: [{ item: "地心龍鱗黑曜晶", qty: 3 }],
    fixedGear: [
      {
        name: "炎龍熔核巨劍",
        desc: "取自熔核炎龍逆鱗與星鐵鑄造的傳說巨劍，斬落時引爆地心火柱。",
        spec: {"base": "greatsword", "material": "star_iron", "rarity": "legendary", "enchants": {"mods": {"hit": 2, "damage": 6, "crit": 1}, "offense": {"fire": 0.4}}, "attrs": {"str": 3}},
      },
      {
        name: "龍心抗火秘飾",
        desc: "鑲嵌熔核炎龍赤瞳的傳說護符，令穿戴者在熔岩煉獄中如履平地。",
        spec: {"base": "pendant_fire", "material": "dragon_eye", "rarity": "legendary", "enchants": {"mods": {"dr": 2, "save": 2}, "resist": {"fire": -0.75}}, "attrs": {"str": 2, "int": 1}},
      }
    ],
    bonusMoneyCc: 2200,
    bonusMerit: 28,
    quest: {
      id: "wb_quest_moltenhold_wyrm",
      rank: "S",
      title: "討伐地心炎脈煉獄的「熔核炎龍・伊格尼亞斯」（取回伊格尼亞斯的熔核龍心）",
      reward_cc: 3400,
    },
  },
  {
    id: "wb_shadow_vale_shade",
    name: "無面影魔領主・諾克圖斯",
    specialMapId: "sm_shadow_vale_prison",
    biome: "dungeon",
    biomeLabel: "地牢秘庫",
    at: { x: 17, y: 3 },
    townId: "shadow_vale",
    group: [["wb_shadow_vale_shade", 1], ["shadow_stalker", 2], ["echo_wraith", 2]],
    tokenItem: "諾克圖斯的無面銀面具",
    fixedItems: [{ item: "永夜虛空影綢", qty: 3 }],
    fixedGear: [
      {
        name: "無面裂影短劍",
        desc: "以虛空影鋼鍛成的傳說短劍，出刃無聲且致命一擊率極高。",
        spec: {"base": "dagger", "material": "riftsteel", "rarity": "legendary", "enchants": {"mods": {"hit": 3, "damage": 4, "crit": 3}, "offense": {"shadow": 0.35}}, "attrs": {"dex": 3}},
      },
      {
        name: "噬魂暗影披風",
        desc: "融入永夜影魔殘霧的傳說護符與帷幕，極大提升閃避與暗影抗性。",
        spec: {"base": "pendant_shadow", "material": "chrono_crystal", "rarity": "legendary", "enchants": {"mods": {"evade": 3, "save": 2}, "resist": {"shadow": -0.65, "psychic": -0.35}}, "attrs": {"dex": 2, "int": 1}},
      }
    ],
    bonusMoneyCc: 1950,
    bonusMerit: 24,
    quest: {
      id: "wb_quest_shadow_vale_shade",
      rank: "S",
      title: "討伐永夜噬魂地牢的「無面影魔領主・諾克圖斯」（取回諾克圖斯的無面銀面具）",
      reward_cc: 3100,
    },
  },
  {
    id: "wb_bone_hills_behemoth",
    name: "骸骨巨獸王・貝希摩斯",
    specialMapId: "sm_bone_hills_boneyard",
    biome: "graveyard",
    biomeLabel: "古墓陵原",
    at: { x: 17, y: 3 },
    townId: "bone_hills",
    group: [["wb_bone_hills_behemoth", 1], ["giant_skeleton", 2], ["corpse_mound", 1]],
    tokenItem: "貝希摩斯的太古巨獠牙",
    fixedItems: [{ item: "太古巨獸白骨髓", qty: 3 }],
    fixedGear: [
      {
        name: "骸骨巨獸碎山錘",
        desc: "以貝希摩斯象牙巨角與精金綑紮而成的重錘，勢大力沉、無堅不摧。",
        spec: {"base": "mace", "material": "adamantine", "rarity": "legendary", "enchants": {"mods": {"hit": 2, "damage": 5}, "offense": {"bludgeoning": 0.3}}, "attrs": {"str": 3}},
      },
      {
        name: "巨獸骨甲腰帶",
        desc: "嵌滿太古龍骨的傳說重腰帶，大幅強化體魄防禦與抗擊退能力。",
        spec: {"base": "girdle", "material": "elder_dragonhide", "rarity": "legendary", "enchants": {"mods": {"dr": 3, "save": 2}, "resist": {"necrotic": -0.4, "piercing": -0.25}}, "attrs": {"str": 3}},
      }
    ],
    bonusMoneyCc: 1750,
    bonusMerit: 22,
    quest: {
      id: "wb_quest_bone_hills_behemoth",
      rank: "A",
      title: "討伐巨獸骸骨荒塚的「骸骨巨獸王・貝希摩斯」（取回貝希摩斯的太古巨獠牙）",
      reward_cc: 2750,
    },
  },
  {
    id: "wb_silent_tomb_reaper",
    name: "冥鐘死神・莫提斯",
    specialMapId: "sm_silent_tomb_necropolis",
    biome: "graveyard",
    biomeLabel: "古墓陵原",
    at: { x: 17, y: 3 },
    townId: "silent_tomb",
    group: [["wb_silent_tomb_reaper", 1], ["crypt_lich", 1], ["crypt_general", 1], ["echo_wraith", 1]],
    tokenItem: "莫提斯的青銅冥鐘",
    fixedItems: [{ item: "寂滅魂火銀鏈", qty: 3 }],
    fixedGear: [
      {
        name: "冥鐘收魂戰鐮",
        desc: "由死神莫提斯鐵鐮重鑄的傳說長戟，每一揮擊皆伴隨奪命鐘響。",
        spec: {"base": "halberd", "material": "chronicle_steel", "rarity": "legendary", "enchants": {"mods": {"hit": 3, "damage": 5, "crit": 2}, "offense": {"necrotic": 0.35}}, "attrs": {"dex": 2, "fai": 2}},
      },
      {
        name: "寂滅守墓聖袍",
        desc: "綴滿銀質鎮魂鏈的祭司法袍，大幅增強豁免與死靈抗性。",
        spec: {"base": "robe", "material": "afterglow_weave", "rarity": "legendary", "enchants": {"mods": {"evade": 2, "save": 3, "dr": 1}, "resist": {"necrotic": -0.65, "cold": -0.3}}, "attrs": {"fai": 2, "int": 2}},
      }
    ],
    bonusMoneyCc: 2200,
    bonusMerit: 28,
    quest: {
      id: "wb_quest_silent_tomb_reaper",
      rank: "S",
      title: "討伐千棺寂滅陵墓的「冥鐘死神・莫提斯」（取回莫提斯的青銅冥鐘）",
      reward_cc: 3450,
    },
  },
  {
    id: "wb_rotmarsh_hydra",
    name: "瘟疫九頭沼蛇・維德拉",
    specialMapId: "sm_rotmarsh_plaguebog",
    biome: "swamp",
    biomeLabel: "瘴毒幽沼",
    at: { x: 17, y: 3 },
    townId: "rotmarsh",
    group: [["wb_rotmarsh_hydra", 1], ["mire_wyrm", 1], ["serpent_matriarch", 2]],
    tokenItem: "維德拉的九頭劇毒冠牙",
    fixedItems: [{ item: "瘟疫九頭蛇膽囊", qty: 3 }],
    fixedGear: [
      {
        name: "九頭毒牙戰鞭",
        desc: "以沼蛇王毒牙與韌筋編織的傳說長鞭，抽擊能令敵人劇毒蝕骨。",
        spec: {"base": "whip", "material": "white_serpent_hide", "rarity": "legendary", "enchants": {"mods": {"hit": 3, "damage": 4}, "offense": {"poison": 0.35, "acid": 0.2}}, "attrs": {"dex": 3}},
      },
      {
        name: "千毒不侵護符",
        desc: "以維德拉抗毒腺體精煉的星辰墜飾，幾乎完全免疫劇毒與酸蝕。",
        spec: {"base": "pendant_poison", "material": "starstone", "rarity": "legendary", "enchants": {"mods": {"save": 3, "dr": 1}, "resist": {"poison": -0.8, "acid": -0.45}}, "attrs": {"fai": 2, "str": 1}},
      }
    ],
    bonusMoneyCc: 1600,
    bonusMerit: 20,
    quest: {
      id: "wb_quest_rotmarsh_hydra",
      rank: "A",
      title: "討伐千毒腐骨大沼澤的「瘟疫九頭沼蛇・維德拉」（取回維德拉的九頭劇毒冠牙）",
      reward_cc: 2550,
    },
  },
  {
    id: "wb_ashport_kraken",
    name: "灰燼海怪・克萊肯",
    specialMapId: "sm_ashport_ashenreef",
    biome: "water",
    biomeLabel: "海域礁窟",
    at: { x: 17, y: 3 },
    townId: "ashport",
    group: [["wb_ashport_kraken", 1], ["abyssal_tentacle", 2], ["lava_crab", 2]],
    tokenItem: "克萊肯的焦炎巨喙",
    fixedItems: [{ item: "灰燼海怪吸盤筋", qty: 3 }],
    fixedGear: [
      {
        name: "覆海觸腕重弩",
        desc: "以灰燼海怪筋腱張弦的傳說重弩，穿透力與爆發傷皆冠絕諸港。",
        spec: {"base": "crossbow", "material": "elderwood", "rarity": "legendary", "enchants": {"mods": {"hit": 3, "damage": 5, "crit": 1}, "offense": {"fire": 0.25}}, "attrs": {"dex": 2, "str": 1}},
      },
      {
        name: "黑礁鱗甲護胸",
        desc: "鑲嵌焦鹽海怪甲殼的傳說鱗甲，兼具耐火與抗潮之效。",
        spec: {"base": "scale_mail", "material": "dragonhide", "rarity": "legendary", "enchants": {"mods": {"dr": 3, "evade": 1}, "resist": {"fire": -0.4, "cold": -0.35}}, "attrs": {"str": 2}},
      }
    ],
    bonusMoneyCc: 1750,
    bonusMerit: 22,
    quest: {
      id: "wb_quest_ashport_kraken",
      rank: "A",
      title: "討伐焦鹽鬼船礁塢的「灰燼海怪・克萊肯」（取回克萊肯的焦炎巨喙）",
      reward_cc: 2750,
    },
  },
  {
    id: "wb_silvermoon_feyking",
    name: "墮月星靈王・西爾維安",
    specialMapId: "sm_silvermoon_starspire",
    biome: "castle",
    biomeLabel: "古堡城塞",
    at: { x: 17, y: 3 },
    townId: "silvermoon",
    group: [["wb_silvermoon_feyking", 1], ["nature_trial", 1], ["shard_golem", 2]],
    tokenItem: "西爾維安的碎月星環",
    fixedItems: [{ item: "星輝月絲精魄", qty: 3 }],
    fixedGear: [
      {
        name: "星輝墮月魔典",
        desc: "記載精靈上古觀星秘術的傳說法典，讓奧術與星辰法術威力倍增。",
        spec: {"base": "grimoire", "material": "starweave", "rarity": "legendary", "enchants": {"mods": {"hit": 3, "damage": 4, "save": 2}, "offense": {"arcane": 0.35}}, "attrs": {"int": 3, "cha": 1}},
      },
      {
        name: "月影星織戰袍",
        desc: "以失落星堡月絲織就的傳說長袍，流光閃動間化解大量法術衝擊。",
        spec: {"base": "robe", "material": "moonsilk", "rarity": "legendary", "enchants": {"mods": {"evade": 3, "save": 3}, "resist": {"arcane": -0.55, "radiant": -0.35}}, "attrs": {"int": 2, "dex": 1}},
      }
    ],
    bonusMoneyCc: 1950,
    bonusMerit: 24,
    quest: {
      id: "wb_quest_silvermoon_feyking",
      rank: "S",
      title: "討伐失落星輝古精靈堡的「墮月星靈王・西爾維安」（取回西爾維安的碎月星環）",
      reward_cc: 3100,
    },
  },
  {
    id: "wb_mosswhisper_mycelia",
    name: "萬孢古蕈母・米塞莉亞",
    specialMapId: "sm_mosswhisper_sporebog",
    biome: "swamp",
    biomeLabel: "瘴毒幽沼",
    at: { x: 17, y: 3 },
    townId: "mosswhisper",
    group: [["wb_mosswhisper_mycelia", 1], ["pollen_moth", 2], ["thorn_dryad", 1]],
    tokenItem: "米塞莉亞的螢光母孢核",
    fixedItems: [{ item: "萬年螢光菌絲", qty: 3 }],
    fixedGear: [
      {
        name: "翠孢生命法杖",
        desc: "以巨蕈母傘核心雕琢的傳說長杖，自然治癒與毒孢法術皆得加成。",
        spec: {"base": "quarterstaff", "material": "worldtree", "rarity": "legendary", "enchants": {"mods": {"hit": 2, "damage": 4, "save": 2}, "offense": {"poison": 0.3}}, "attrs": {"fai": 3}},
      },
      {
        name: "菌母心靈庇護冠",
        desc: "散發柔和螢光的古蕈頭冠，可穩定心智並大幅減輕毒氣傷害。",
        spec: {"base": "hood", "material": "spellweave", "rarity": "legendary", "enchants": {"mods": {"evade": 2, "save": 3}, "resist": {"poison": -0.6, "psychic": -0.4}}, "attrs": {"fai": 2, "int": 1}},
      }
    ],
    bonusMoneyCc: 1450,
    bonusMerit: 18,
    quest: {
      id: "wb_quest_mosswhisper_mycelia",
      rank: "A",
      title: "討伐迷霧巨蕈幽沼的「萬孢古蕈母・米塞莉亞」（取回米塞莉亞的螢光母孢核）",
      reward_cc: 2300,
    },
  },
  {
    id: "wb_windspeak_griffin",
    name: "嵐翼獅鷲王・澤菲爾",
    specialMapId: "sm_windspeak_galeforest",
    biome: "forest",
    biomeLabel: "古林密境",
    at: { x: 17, y: 3 },
    townId: "windspeak",
    group: [["wb_windspeak_griffin", 1], ["totem_beast", 1], ["canopy_spider", 2]],
    tokenItem: "澤菲爾的嵐金王羽",
    fixedItems: [{ item: "疾風獅鷲主翎", qty: 3 }],
    fixedGear: [
      {
        name: "嵐翼追風獵弓",
        desc: "以嵐翼獅鷲王羽筋與古木合製的傳說神弓，百步穿楊、附帶雷風之力。",
        spec: {"base": "glance_bow", "material": "worldtree", "rarity": "legendary", "enchants": {"mods": {"hit": 3, "damage": 4, "crit": 2}, "offense": {"lightning": 0.25}}, "attrs": {"dex": 3}},
      },
      {
        name: "疾風行者足環",
        desc: "綴著獅鷲金羽的傳說足環，令穿戴者疾如嵐風、閃避驟增。",
        spec: {"base": "anklet_wind", "material": "mithril_jewel", "rarity": "legendary", "enchants": {"mods": {"evade": 3, "hit": 2}, "resist": {"lightning": -0.45}}, "attrs": {"dex": 3}},
      }
    ],
    bonusMoneyCc: 1550,
    bonusMerit: 20,
    quest: {
      id: "wb_quest_windspeak_griffin",
      rank: "A",
      title: "討伐翠風嵐谷密林的「嵐翼獅鷲王・澤菲爾」（取回澤菲爾的嵐金王羽）",
      reward_cc: 2500,
    },
  },
  {
    id: "wb_tidehaven_leviathan",
    name: "暴風海皇・利維坦之裔",
    specialMapId: "sm_tidehaven_seafort",
    biome: "castle",
    biomeLabel: "古堡城塞",
    at: { x: 17, y: 3 },
    townId: "tidehaven",
    group: [["wb_tidehaven_leviathan", 1], ["tide_guardian", 1], ["storm_elemental", 2]],
    tokenItem: "暴風海皇的深藍潮冠",
    fixedItems: [{ item: "利維坦風暴鱗晶", qty: 3 }],
    fixedGear: [
      {
        name: "海皇破浪三叉戟",
        desc: "蘊含暴風與海嘯之力的傳說戰矛，出招帶動雷霆與凍潮。",
        spec: {"base": "banner_spear", "material": "star_iron", "rarity": "legendary", "enchants": {"mods": {"hit": 3, "damage": 4, "crit": 1}, "offense": {"lightning": 0.25, "cold": 0.25}}, "attrs": {"str": 2, "int": 2}},
      },
      {
        name: "潮汐風暴護符",
        desc: "凝結東海風暴眼靈力的星辰護符，提供強大雷電與冰霜抗性。",
        spec: {"base": "pendant_lightning", "material": "starstone", "rarity": "legendary", "enchants": {"mods": {"save": 3, "evade": 2}, "resist": {"lightning": -0.6, "cold": -0.4}}, "attrs": {"int": 2, "dex": 1}},
      }
    ],
    bonusMoneyCc: 1950,
    bonusMerit: 24,
    quest: {
      id: "wb_quest_tidehaven_leviathan",
      rank: "S",
      title: "討伐海盜王沉沒堡壘的「暴風海皇・利維坦之裔」（取回暴風海皇的深藍潮冠）",
      reward_cc: 3100,
    },
  },
  {
    id: "wb_coral_bay_crabking",
    name: "千甲巨蟹王・卡爾基諾",
    specialMapId: "sm_coral_bay_grotto",
    biome: "water",
    biomeLabel: "海域礁窟",
    at: { x: 17, y: 3 },
    townId: "coral_bay",
    group: [["wb_coral_bay_crabking", 1], ["giant_crab", 2], ["coral_imp", 2]],
    tokenItem: "卡爾基諾的赤珊瑚王螯",
    fixedItems: [{ item: "千甲巨蟹寶石甲", qty: 3 }],
    fixedGear: [
      {
        name: "珊瑚巨螯圓盾",
        desc: "以巨蟹王最堅硬的彩礁背甲打磨而成的傳說盾牌，刀槍難入。",
        spec: {"base": "shield", "material": "adamantine", "rarity": "legendary", "enchants": {"mods": {"dr": 4, "evade": 1}, "resist": {"slashing": -0.35, "cold": -0.35}}, "attrs": {"str": 2}},
      },
      {
        name: "彩礁碎甲戰斧",
        desc: "巨蟹王巨螯鍛成的重斧，一擊足以夾碎敵人的鋼鐵防具。",
        spec: {"base": "greataxe", "material": "mithril", "rarity": "legendary", "enchants": {"mods": {"hit": 2, "damage": 4, "crit": 1}, "offense": {"bludgeoning": 0.25}}, "attrs": {"str": 3}},
      }
    ],
    bonusMoneyCc: 1400,
    bonusMerit: 18,
    quest: {
      id: "wb_quest_coral_bay_crabking",
      rank: "A",
      title: "討伐深藍珊瑚秘窟的「千甲巨蟹王・卡爾基諾」（取回卡爾基諾的赤珊瑚王螯）",
      reward_cc: 2250,
    },
  },
  {
    id: "wb_canglue_leviathan_spirit",
    name: "滄瀾龍鯨王・玄溟",
    specialMapId: "sm_canglue_abysspalace",
    biome: "dungeon",
    biomeLabel: "地牢秘庫",
    at: { x: 17, y: 3 },
    townId: "canglue",
    group: [["wb_canglue_leviathan_spirit", 1], ["tide_guardian", 2], ["storm_elemental", 1]],
    tokenItem: "玄溟的滄瀾海神龍珠",
    fixedItems: [{ item: "滄淵龍鯨靈玉", qty: 3 }],
    fixedGear: [
      {
        name: "滄瀾龍珠星杖",
        desc: "嵌有玄溟海神龍珠的傳說神杖，令冰霜與奧術法術如潮汐奔湧。",
        spec: {"base": "spellstaff", "material": "divine_wood", "rarity": "legendary", "enchants": {"mods": {"hit": 3, "damage": 5, "save": 2}, "offense": {"cold": 0.35, "arcane": 0.25}}, "attrs": {"int": 3, "fai": 1}},
      },
      {
        name: "玄溟碧鱗寶鎧",
        desc: "以龍鯨神靈凝鍊的碧玉鱗甲，輕柔若水卻堅韌如星鐵。",
        spec: {"base": "scale_mail", "material": "chronicle_steel", "rarity": "legendary", "enchants": {"mods": {"dr": 3, "evade": 2, "save": 2}, "resist": {"cold": -0.65, "arcane": -0.35}}, "attrs": {"int": 2, "fai": 2}},
      }
    ],
    bonusMoneyCc: 2200,
    bonusMerit: 28,
    quest: {
      id: "wb_quest_canglue_leviathan_spirit",
      rank: "S",
      title: "討伐深淵海神舊宮地牢的「滄瀾龍鯨王・玄溟」（取回玄溟的滄瀾海神龍珠）",
      reward_cc: 3450,
    },
  },
  {
    id: "wb_sandcastle_pharaoh",
    name: "太陽沙王・拉姆塞斯",
    specialMapId: "sm_sandcastle_pharaoh",
    biome: "desert",
    biomeLabel: "荒漠峽谷",
    at: { x: 17, y: 3 },
    townId: "sandcastle",
    group: [["wb_sandcastle_pharaoh", 1], ["sphinx_guardian", 1], ["sundial_golem", 2]],
    tokenItem: "拉姆塞斯的黃金太陽權杖",
    fixedItems: [{ item: "古法老流沙金磚", qty: 3 }],
    fixedGear: [
      {
        name: "太陽王黃金日輪杖",
        desc: "法老拉姆塞斯掌管烈日的黃金權杖，凝聚日晷光束與熾熱聖輝。",
        spec: {"base": "mace", "material": "glimmer_gold", "rarity": "legendary", "enchants": {"mods": {"hit": 3, "damage": 4, "save": 2}, "offense": {"radiant": 0.35}}, "attrs": {"fai": 3}},
      },
      {
        name: "法老永恆金戒",
        desc: "刻滿太陽聖書的古王戒指，大幅提升意志豁免與抗咒能力。",
        spec: {"base": "ring_guard", "material": "gold", "rarity": "legendary", "enchants": {"mods": {"dr": 2, "save": 3}, "resist": {"fire": -0.4, "necrotic": -0.4}}, "attrs": {"fai": 2, "cha": 1}},
      }
    ],
    bonusMoneyCc: 1850,
    bonusMerit: 22,
    quest: {
      id: "wb_quest_sandcastle_pharaoh",
      rank: "S",
      title: "討伐黃金法老流沙大墓的「太陽沙王・拉姆塞斯」（取回拉姆塞斯的黃金太陽權杖）",
      reward_cc: 2900,
    },
  },
  {
    id: "wb_sunscorch_sunlion",
    name: "赤鬃烈陽獅王・索拉爾",
    specialMapId: "sm_sunscorch_canyon",
    biome: "desert",
    biomeLabel: "荒漠峽谷",
    at: { x: 17, y: 3 },
    townId: "sunscorch",
    group: [["wb_sunscorch_sunlion", 1], ["scorch_wisp", 2], ["dune_jackal", 3]],
    tokenItem: "索拉爾的赤焰獅王鬃",
    fixedItems: [{ item: "烈陽赤獅精魄牙", qty: 3 }],
    fixedGear: [
      {
        name: "赤鬃烈陽大刀",
        desc: "以赤岩精鋼與獅王炎牙鑄就的傳說樸刀，劈斬附帶熾陽熱浪。",
        spec: {"base": "podao", "material": "star_iron", "rarity": "legendary", "enchants": {"mods": {"hit": 2, "damage": 5, "crit": 2}, "offense": {"fire": 0.3}}, "attrs": {"str": 3}},
      },
      {
        name: "太陽獅王皮護腕",
        desc: "赤鬃獅王皮革製成的傳說護腕，大幅提升力量與近戰命中。",
        spec: {"base": "bracers", "material": "elder_dragonhide", "rarity": "legendary", "enchants": {"mods": {"hit": 2, "damage": 2, "dr": 1}, "resist": {"fire": -0.5}}, "attrs": {"str": 2, "dex": 1}},
      }
    ],
    bonusMoneyCc: 1600,
    bonusMerit: 20,
    quest: {
      id: "wb_quest_sunscorch_sunlion",
      rank: "A",
      title: "討伐炎陽赤岩大峽谷的「赤鬃烈陽獅王・索拉爾」（取回索拉爾的赤焰獅王鬃）",
      reward_cc: 2550,
    },
  },
  {
    id: "wb_stilltide_scorpion",
    name: "沙暴巨蠍女皇・塞爾凱特",
    specialMapId: "sm_stilltide_mirage",
    biome: "desert",
    biomeLabel: "荒漠峽谷",
    at: { x: 17, y: 3 },
    townId: "stilltide_oasis",
    group: [["wb_stilltide_scorpion", 1], ["sand_scorpion", 3], ["sphinx_guardian", 1]],
    tokenItem: "塞爾凱特的紫晶毒尾鉤",
    fixedItems: [{ item: "巨蠍女皇琥珀甲", qty: 3 }],
    fixedGear: [
      {
        name: "蠍后毒針刺劍",
        desc: "以塞爾凱特尾鉤打磨的傳說刺劍，突刺輕盈卻攜帶致命劇毒。",
        spec: {"base": "parrying_dagger", "material": "riftsteel", "rarity": "legendary", "enchants": {"mods": {"hit": 3, "damage": 4, "crit": 2}, "offense": {"poison": 0.35}}, "attrs": {"dex": 3}},
      },
      {
        name: "蜃樓琥珀護心甲",
        desc: "以巨蠍琥珀甲殼與柔革縫製的輕甲，兼具高閃避與劇毒免疫。",
        spec: {"base": "leather_armor", "material": "dragonhide", "rarity": "legendary", "enchants": {"mods": {"evade": 3, "dr": 2}, "resist": {"poison": -0.65, "fire": -0.3}}, "attrs": {"dex": 2, "str": 1}},
      }
    ],
    bonusMoneyCc: 1750,
    bonusMerit: 22,
    quest: {
      id: "wb_quest_stilltide_scorpion",
      rank: "A",
      title: "討伐蜃樓流沙古城的「沙暴巨蠍女皇・塞爾凱特」（取回塞爾凱特的紫晶毒尾鉤）",
      reward_cc: 2750,
    },
  },
  {
    id: "wb_longan_stone_dragon",
    name: "玄甲鎮陵石龍・應龍殘影",
    specialMapId: "sm_longan_dragoncrypt",
    biome: "dungeon",
    biomeLabel: "地牢秘庫",
    at: { x: 17, y: 3 },
    townId: "longan",
    group: [["wb_longan_stone_dragon", 1], ["resonance_golem", 1], ["storm_colossus", 1]],
    tokenItem: "應龍殘影的玄玉鎮龍璽",
    fixedItems: [{ item: "前朝青玉龍紋石", qty: 3 }],
    fixedGear: [
      {
        name: "鎮龍玄鐵寶刀",
        desc: "承載炎華前朝龍脈威壓的傳說戰刀，刀鳴如雷、破甲如紙。",
        spec: {"base": "podao", "material": "chronicle_steel", "rarity": "legendary", "enchants": {"mods": {"hit": 3, "damage": 5, "crit": 2}, "offense": {"lightning": 0.3}}, "attrs": {"str": 3, "cha": 1}},
      },
      {
        name: "玄甲護國步人甲",
        desc: "仿前朝鎮陵玄甲打造的傳說重甲，防禦冠絕炎華諸府。",
        spec: {"base": "bushen_armor", "material": "chronicle_steel", "rarity": "legendary", "enchants": {"mods": {"dr": 4, "save": 2}, "resist": {"lightning": -0.5, "slashing": -0.3}}, "attrs": {"str": 2, "fai": 1}},
      }
    ],
    bonusMoneyCc: 2250,
    bonusMerit: 28,
    quest: {
      id: "wb_quest_longan_stone_dragon",
      rank: "S",
      title: "討伐前朝鎮龍地宮的「玄甲鎮陵石龍・應龍殘影」（取回應龍殘影的玄玉鎮龍璽）",
      reward_cc: 3500,
    },
  },
  {
    id: "wb_pingjiang_waterfey",
    name: "紅蓮水妖后・蘇煙蘿",
    specialMapId: "sm_pingjiang_lotusbog",
    biome: "swamp",
    biomeLabel: "瘴毒幽沼",
    at: { x: 17, y: 3 },
    townId: "pingjiang",
    group: [["wb_pingjiang_waterfey", 1], ["lp_boss_lotus", 1], ["carp_spirit", 2]],
    tokenItem: "蘇煙蘿的紅蓮玉簪",
    fixedItems: [{ item: "煙雨紅蓮千年藕", qty: 3 }],
    fixedGear: [
      {
        name: "紅蓮煙水羅衣",
        desc: "以萍江千年靈蓮絲織就的傳說褙子，翩若驚鴻、水火難侵。",
        spec: {"base": "beizi", "material": "starweave", "rarity": "legendary", "enchants": {"mods": {"evade": 3, "save": 3}, "resist": {"psychic": -0.5, "cold": -0.4}}, "attrs": {"cha": 3}},
      },
      {
        name: "迷魂蓮華玉戒",
        desc: "蘊藏江南水妖靈韻的寶玉戒，令法術與心靈魅惑更加銳利。",
        spec: {"base": "ring_fortune", "material": "starstone", "rarity": "legendary", "enchants": {"mods": {"hit": 2, "crit": 2, "save": 2}, "offense": {"psychic": 0.25}}, "attrs": {"cha": 2, "int": 1}},
      }
    ],
    bonusMoneyCc: 1550,
    bonusMerit: 20,
    quest: {
      id: "wb_quest_pingjiang_waterfey",
      rank: "A",
      title: "討伐煙水畫舫鬼澤的「紅蓮水妖后・蘇煙蘿」（取回蘇煙蘿的紅蓮玉簪）",
      reward_cc: 2500,
    },
  },
  {
    id: "wb_quanzhou_red_wyrm",
    name: "覆海赤蛟王・敖焰",
    specialMapId: "sm_quanzhou_reefstronghold",
    biome: "water",
    biomeLabel: "海域礁窟",
    at: { x: 17, y: 3 },
    townId: "quanzhou",
    group: [["wb_quanzhou_red_wyrm", 1], ["magma_serpent", 1], ["serpent_guard", 2]],
    tokenItem: "敖焰的覆海赤蛟逆鱗",
    fixedItems: [{ item: "赤蛟焚海珠", qty: 3 }],
    fixedGear: [
      {
        name: "覆海赤蛟龍槍",
        desc: "以赤蛟王脊骨與星鐵合鍛的傳說長槍，刺出如赤龍出海。",
        spec: {"base": "spear", "material": "star_iron", "rarity": "legendary", "enchants": {"mods": {"hit": 3, "damage": 5, "crit": 1}, "offense": {"fire": 0.3}}, "attrs": {"str": 2, "dex": 2}},
      },
      {
        name: "怒濤赤鱗護肩",
        desc: "赤蛟逆鱗鑲成的傳說重鎧護具，無懼海浪與烈焰侵蝕。",
        spec: {"base": "scale_mail", "material": "elder_dragonhide", "rarity": "legendary", "enchants": {"mods": {"dr": 3, "save": 2}, "resist": {"fire": -0.55, "cold": -0.3}}, "attrs": {"str": 2}},
      }
    ],
    bonusMoneyCc: 1800,
    bonusMerit: 22,
    quest: {
      id: "wb_quest_quanzhou_red_wyrm",
      rank: "A",
      title: "討伐黑礁怒濤海寨的「覆海赤蛟王・敖焰」（取回敖焰的覆海赤蛟逆鱗）",
      reward_cc: 2800,
    },
  },
  {
    id: "wb_qingqiu_ninetail",
    name: "九尾天狐祖靈・白昭",
    specialMapId: "sm_qingqiu_snowbamboo",
    biome: "snow",
    biomeLabel: "永冬冰原",
    at: { x: 17, y: 3 },
    townId: "qingqiu",
    group: [["wb_qingqiu_ninetail", 1], ["yh_old_weasel", 2], ["white_deer_spirit", 1]],
    tokenItem: "白昭的九尾雪狐靈玉",
    fixedItems: [{ item: "青丘天狐雪尾毫", qty: 3 }],
    fixedGear: [
      {
        name: "九尾天狐法扇・靈策",
        desc: "以青丘天狐雪尾毫製成的傳說法器，大幅增強魅力、奧術與冰霜法力。",
        spec: {"base": "focus", "material": "starstone", "rarity": "legendary", "enchants": {"mods": {"hit": 3, "damage": 4, "crit": 2}, "offense": {"cold": 0.3, "psychic": 0.25}}, "attrs": {"cha": 3, "int": 1}},
      },
      {
        name: "雪竹狐靈白紗袍",
        desc: "織入千年青丘狐火的絕美法袍，令身形如幻影般飄忽難測。",
        spec: {"base": "robe", "material": "moonsilk", "rarity": "legendary", "enchants": {"mods": {"evade": 4, "save": 2}, "resist": {"cold": -0.55, "psychic": -0.45}}, "attrs": {"cha": 2, "dex": 2}},
      }
    ],
    bonusMoneyCc: 1800,
    bonusMerit: 22,
    quest: {
      id: "wb_quest_qingqiu_ninetail",
      rank: "S",
      title: "討伐千年靈霧雪竹林的「九尾天狐祖靈・白昭」（取回白昭的九尾雪狐靈玉）",
      reward_cc: 2850,
    },
  },
  {
    id: "wb_jinzhang_khan",
    name: "蒼狼鐵騎可汗之魂・鐵木爾",
    specialMapId: "sm_jinzhang_khanfort",
    biome: "castle",
    biomeLabel: "古堡城塞",
    at: { x: 17, y: 3 },
    townId: "jinzhang",
    group: [["wb_jinzhang_khan", 1], ["skeleton_knight", 2], ["horse_bandit", 2]],
    tokenItem: "鐵木爾的天狼金馬牌",
    fixedItems: [{ item: "大汗蒼狼鐵騎鋼", qty: 3 }],
    fixedGear: [
      {
        name: "天狼可汗角弓",
        desc: "北疆初代大汗彎弓的傳說遺物，拉滿如滿月、箭出破重甲。",
        spec: {"base": "horn_bow", "material": "divine_wood", "rarity": "legendary", "enchants": {"mods": {"hit": 3, "damage": 5, "crit": 2}, "offense": {"piercing": 0.3}}, "attrs": {"dex": 3, "str": 1}},
      },
      {
        name: "蒼狼王庭重戰靴",
        desc: "大汗戰馬鐙靴，踏步如鐵騎衝陣，強化力量與豁免。",
        spec: {"base": "sabatons", "material": "star_iron", "rarity": "legendary", "enchants": {"mods": {"dr": 3, "evade": 2, "save": 2}, "resist": {"cold": -0.4, "necrotic": -0.3}}, "attrs": {"str": 2, "dex": 1}},
      }
    ],
    bonusMoneyCc: 1950,
    bonusMerit: 24,
    quest: {
      id: "wb_quest_jinzhang_khan",
      rank: "S",
      title: "討伐天狼古汗石堡的「蒼狼鐵騎可汗之魂・鐵木爾」（取回鐵木爾的天狼金馬牌）",
      reward_cc: 3100,
    },
  },
  {
    id: "wb_yinghe_roceagle",
    name: "霜羽巨鵬王・海東青皇",
    specialMapId: "sm_yinghe_frostmound",
    biome: "graveyard",
    biomeLabel: "古墓陵原",
    at: { x: 17, y: 3 },
    townId: "yinghe",
    group: [["wb_yinghe_roceagle", 1], ["steppe_vulture", 2], ["snow_leopard", 2]],
    tokenItem: "海東青皇的霜雷王冠羽",
    fixedItems: [{ item: "霜羽巨鵬神翎", qty: 3 }],
    fixedGear: [
      {
        name: "海東青皇霜雷刀",
        desc: "嵌有巨鵬王雷羽的傳說彎刀，出手如鷹隼俯衝、雷霜並至。",
        spec: {"base": "scimitar", "material": "star_iron", "rarity": "legendary", "enchants": {"mods": {"hit": 3, "damage": 4, "crit": 2}, "offense": {"cold": 0.25, "lightning": 0.2}}, "attrs": {"dex": 3}},
      },
      {
        name: "霜崖鷹眼耳墜",
        desc: "北疆獵王至寶，大幅提升遠程與近戰命中及致命一擊。",
        spec: {"base": "earring_hawk", "material": "starstone", "rarity": "legendary", "enchants": {"mods": {"hit": 3, "crit": 2, "evade": 2}, "resist": {"cold": -0.45}}, "attrs": {"dex": 2, "fai": 1}},
      }
    ],
    bonusMoneyCc: 1600,
    bonusMerit: 20,
    quest: {
      id: "wb_quest_yinghe_roceagle",
      rank: "A",
      title: "討伐白雕霜崖古墳的「霜羽巨鵬王・海東青皇」（取回海東青皇的霜雷王冠羽）",
      reward_cc: 2550,
    },
  },
]

/** Phase 5：Lv.22–30 五大神話終局世界首領階梯（各自攜帶專屬多階段相位護盾、神話套裝與觸發詞條） */
export const MYTHIC_WORLD_BOSSES: WorldBossDef[] = [
  {
    id: 'wb_mythic_ashen_sovereign',
    name: '灰燼皇冠・索拉里斯',
    specialMapId: 'sm_mythic_ashen_throne',
    biome: 'lava',
    biomeLabel: '焦土太陽王座',
    at: { x: 17, y: 3 },
    townId: 'soriel',
    group: [
      ['wb_mythic_ashen_sovereign', 1],
      ['mythic_ash_seraph', 1],
      ['mythic_starborn_knight', 1],
    ],
    tokenItem: '日蝕灰燼王冠殘片',
    fixedItems: [{ item: '太陽王座餘燼核', qty: 3 }],
    fixedGear: [
      {
        name: '日蝕焚世巨劍',
        desc: '討伐 Lv.22 神話首領「灰燼皇冠・索拉里斯」所獲的神話聖遺物巨劍，刃鋒纏繞不熄的黑金日蝕聖焰。',
        spec: {
          base: 'greatsword',
          material: 'chronicle_steel',
          rarity: 'legendary',
          enchants: { mods: { hit: 3, damage: 5, crit: 2 }, offense: { fire: 0.35, radiant: 0.25 } },
          attrs: { str: 3, fai: 1 },
          triggers: ['hit_radiant_smite', 'kill_frenzy'],
          setId: 'set_ashen_crown',
        },
      },
      {
        name: '灰燼王座日輪胸鎧',
        desc: '由太陽王座黑曜金甲重鑄的神話重鎧，賦予穿戴者極高火聖抗性與絕境護壁。',
        spec: {
          base: 'plate',
          material: 'chronicle_steel',
          rarity: 'legendary',
          enchants: { mods: { dr: 4, save: 2 }, resist: { fire: -0.5, radiant: -0.4 } },
          attrs: { str: 2, fai: 2 },
          triggers: ['low_hp_bastion'],
          setId: 'set_ashen_crown',
        },
      },
    ],
    bonusMoneyCc: 4200,
    bonusMerit: 35,
    quest: {
      id: 'wb_quest_mythic_ashen_sovereign',
      rank: 'S',
      title: '【神話討伐】斬落焦土太陽王座的「灰燼皇冠・索拉里斯」',
      reward_cc: 6500,
    },
  },
  {
    id: 'wb_mythic_abyssal_leviathan',
    name: '深海歸墟・利維坦',
    specialMapId: 'sm_mythic_abyssal_trench',
    biome: 'water',
    biomeLabel: '無底海淵歸墟',
    at: { x: 17, y: 3 },
    townId: 'coast_ferry',
    group: [
      ['wb_mythic_abyssal_leviathan', 1],
      ['mythic_frost_leviathan_spawn', 2],
    ],
    tokenItem: '歸墟利維坦逆鱗',
    fixedItems: [{ item: '萬年玄冰淵核', qty: 3 }],
    fixedGear: [
      {
        name: '淵冰雷霆三叉戟',
        desc: '以利維坦脊骨與龍瞳石鍛造的神話戰戟，每一次刺擊皆伴隨海淵霜潮與暴雷。',
        spec: {
          base: 'halberd',
          material: 'chronicle_steel',
          rarity: 'legendary',
          enchants: { mods: { hit: 3, damage: 5, crit: 1 }, offense: { cold: 0.35, lightning: 0.25 } },
          attrs: { str: 3, dex: 1 },
          triggers: ['hit_frost_nova', 'crit_lightning'],
          setId: 'set_abyssal_tide',
        },
      },
      {
        name: '歸墟逆鱗護心甲',
        desc: '覆滿藍輝逆鱗的神話龍鱗甲，受擊時反震刺骨海淵霜潮。',
        spec: {
          base: 'scale_mail',
          material: 'chronicle_steel',
          rarity: 'legendary',
          enchants: { mods: { dr: 4, evade: 2 }, resist: { cold: -0.5, lightning: -0.4 } },
          attrs: { str: 2, fai: 2 },
          triggers: ['damaged_thorns'],
          setId: 'set_abyssal_tide',
        },
      },
    ],
    bonusMoneyCc: 5200,
    bonusMerit: 42,
    quest: {
      id: 'wb_quest_mythic_abyssal_leviathan',
      rank: 'S',
      title: '【神話討伐】鎮壓東海無底海淵的「深海歸墟・利維坦」',
      reward_cc: 8000,
    },
  },
  {
    id: 'wb_mythic_chronos_wyrm',
    name: '蝕時古龍・克羅諾瓦',
    specialMapId: 'sm_mythic_chronos_rift',
    biome: 'dungeon',
    biomeLabel: '歷史裂隙盡頭',
    at: { x: 17, y: 3 },
    townId: 'rhineburg',
    group: [
      ['wb_mythic_chronos_wyrm', 1],
      ['mythic_chronos_sentinel', 1],
      ['mythic_void_weaver', 1],
    ],
    tokenItem: '蝕時古龍星盤心核',
    fixedItems: [{ item: '凝時龍鱗碎片', qty: 3 }],
    fixedGear: [
      {
        name: '編年星盤秘法杖',
        desc: '鑲嵌蝕時古龍凝時核心的神話法杖，施法可構築奧術壁壘並觸發時序回溯。',
        spec: {
          base: 'spellstaff',
          material: 'stilltime_wood',
          rarity: 'legendary',
          enchants: { mods: { hit: 3, damage: 4, save: 3 }, offense: { force: 0.35, psychic: 0.25 } },
          attrs: { int: 3, fai: 2 },
          triggers: ['cast_arcane_shield', 'crit_ap_surge'],
          setId: 'set_chronos_echo',
        },
      },
      {
        name: '時之沙漏星輪戒',
        desc: '流轉著微縮黃金沙漏的龍瞳石神話戒指，大幅加速行動節奏。',
        spec: {
          base: 'ring_swift',
          material: 'dragon_eye',
          rarity: 'legendary',
          enchants: { mods: { ap_regen: 1, evade: 2, save: 2 }, resist: { force: -0.4, psychic: -0.4 } },
          attrs: { int: 2, dex: 2 },
          triggers: ['turn_regen_shield'],
          setId: 'set_chronos_echo',
        },
      },
    ],
    bonusMoneyCc: 6500,
    bonusMerit: 50,
    quest: {
      id: 'wb_quest_mythic_chronos_wyrm',
      rank: 'S',
      title: '【神話討伐】終結歷史裂隙盡頭的「蝕時古龍・克羅諾瓦」',
      reward_cc: 9800,
    },
  },
  {
    id: 'wb_mythic_crimson_empress',
    name: '永夜血后・卡米拉',
    specialMapId: 'sm_mythic_crimson_altar',
    biome: 'graveyard',
    biomeLabel: '猩紅月蝕祭壇',
    at: { x: 17, y: 3 },
    townId: 'albena',
    group: [
      ['wb_mythic_crimson_empress', 1],
      ['mythic_bloodmoon_archon', 2],
    ],
    tokenItem: '血后永夜月蝕冠',
    fixedItems: [{ item: '猩紅不朽真血', qty: 3 }],
    fixedGear: [
      {
        name: '永夜血月細劍',
        desc: '永夜血后隨身佩劍，每一道暴擊都伴隨著貪婪的鮮血收割與破綻撕裂。',
        spec: {
          base: 'rapier',
          material: 'chronicle_steel',
          rarity: 'legendary',
          enchants: { mods: { hit: 4, damage: 5, crit: 3 }, offense: { necrotic: 0.35, piercing: 0.2 } },
          attrs: { dex: 3, cha: 2 },
          triggers: ['crit_lifesteal', 'crit_ap_surge'],
          setId: 'set_crimson_eclipse',
        },
      },
      {
        name: '猩紅月蝕夜禮披風',
        desc: '以殘光織與血鑽綴飾的神話披風，使穿戴者於影霧中如鬼魅般難以鎖定。',
        spec: {
          base: 'robe',
          material: 'afterglow_weave',
          rarity: 'legendary',
          enchants: { mods: { evade: 4, crit: 2, save: 2 }, resist: { necrotic: -0.5, psychic: -0.35 } },
          attrs: { dex: 2, cha: 2 },
          triggers: ['hit_sunder'],
          setId: 'set_crimson_eclipse',
        },
      },
    ],
    bonusMoneyCc: 7800,
    bonusMerit: 60,
    quest: {
      id: 'wb_quest_mythic_crimson_empress',
      rank: 'S',
      title: '【神話討伐】破除猩紅月蝕祭壇的「永夜血后・卡米拉」',
      reward_cc: 12000,
    },
  },
  {
    id: 'wb_mythic_astral_architect',
    name: '星界織夢者・阿斯特瑞亞',
    specialMapId: 'sm_mythic_astral_terminus',
    biome: 'arena',
    biomeLabel: '穹頂星海終端',
    at: { x: 17, y: 3 },
    townId: 'soriel',
    group: [
      ['wb_mythic_astral_architect', 1],
      ['mythic_astral_sovereign_guard', 1],
      ['mythic_abyss_behemoth', 1],
    ],
    tokenItem: '星界織夢神諭冕',
    fixedItems: [{ item: '穹頂星海奇點晶', qty: 4 }],
    fixedGear: [
      {
        name: '萬象星穹聖典護符',
        desc: '討伐 Lv.30 至高神話首領「星界織夢者・阿斯特瑞亞」所獲的終極聖遺物，蘊含重寫星軌的無上神輝。',
        spec: {
          base: 'amulet_ward',
          material: 'dragon_eye',
          rarity: 'legendary',
          enchants: { mods: { hit: 3, damage: 4, save: 3, crit: 2 }, offense: { force: 0.3, radiant: 0.25 } },
          attrs: { int: 3, fai: 3 },
          triggers: ['turn_regen_shield', 'heal_cleanse_ward'],
          setId: 'set_astral_architect',
        },
      },
      {
        name: '穹頂織夢星辰法袍',
        desc: '以純粹星海微光編織的終局神話聖袍，提供全方位抗性與開戰巨額星界護盾。',
        spec: {
          base: 'robe',
          material: 'afterglow_weave',
          rarity: 'legendary',
          enchants: { mods: { dr: 4, evade: 3, save: 3 }, resist: { force: -0.45, radiant: -0.45, necrotic: -0.35 } },
          attrs: { str: 2, dex: 2, cha: 2 },
          triggers: ['cast_arcane_shield', 'low_hp_bastion'],
          setId: 'set_astral_architect',
        },
      },
    ],
    bonusMoneyCc: 10000,
    bonusMerit: 80,
    quest: {
      id: 'wb_quest_mythic_astral_architect',
      rank: 'S',
      title: '【終局神話試煉】直面穹頂星海終端的「星界織夢者・阿斯特瑞亞」',
      reward_cc: 16000,
    },
  },
]

export const ALL_WORLD_BOSSES: WorldBossDef[] = [...WORLD_BOSSES, ...MYTHIC_WORLD_BOSSES]

export function worldBossFlag(bossId: string): string {
  return `world_boss_defeated:${bossId}`
}

export function worldBossById(bossId: string | undefined): WorldBossDef | undefined {
  return bossId ? ALL_WORLD_BOSSES.find((b) => b.id === bossId) : undefined
}

export function isWorldBossEnemy(enemyId: string | undefined): boolean {
  return !!worldBossById(enemyId)
}

export function worldBossByMap(specialMapId: string | undefined): WorldBossDef | undefined {
  return specialMapId ? ALL_WORLD_BOSSES.find((b) => b.specialMapId === specialMapId) : undefined
}

export function worldBossAt(areaKey: string | undefined, x: number, y: number): WorldBossDef | undefined {
  if (!areaKey?.startsWith('sm/')) return undefined
  const mapId = areaKey.slice(3)
  return ALL_WORLD_BOSSES.find((b) => b.specialMapId === mapId && b.at.x === x && b.at.y === y)
}

export function worldBossesForTown(townId: string): WorldBossDef[] {
  return WORLD_BOSSES.filter((b) => b.townId === townId)
}

export function isWorldBossDefeated(state: Pick<GameState, 'flags'>, bossId: string): boolean {
  return !!state.flags?.[worldBossFlag(bossId)]
}

export function isWorldBossQuest(q: Pick<Quest, 'flags'> | undefined): boolean {
  return !!q?.flags?.worldBoss
}

/** 標記世界 Boss 已永久擊敗，同步鎖定地圖格使其永不再刷新 */
export function markWorldBossDefeated(state: GameState, boss: WorldBossDef) {
  state.flags[worldBossFlag(boss.id)] = true
  const area = state.areas?.[`sm/${boss.specialMapId}`]
  if (area) {
    const idx = boss.at.y * area.width + boss.at.x
    const cell = area.cells[idx]
    if (cell) cell.done = true
  }
}

/** 確保歸屬該城鎮的世界 Boss 信物委託必定出現在公會委託欄（除非已完成交付） */
export function ensureWorldBossQuests(state: GameState, townId = state.location): Quest[] {
  const added: Quest[] = []
  for (const boss of worldBossesForTown(townId)) {
    const existing = state.quests.find((q) => q.id === boss.quest.id)
    if (existing) continue
    const q: Quest = {
      id: boss.quest.id,
      title: boss.quest.title,
      rank: boss.quest.rank,
      kind: 'drop_boss',
      area: 'outskirts',
      giver: boss.townId,
      target: boss.townId,
      item: boss.tokenItem,
      monster: boss.id,
      goal: 1,
      max: 1,
      progress: 0,
      reward_cc: boss.quest.reward_cc,
      status: 'available',
      flags: { worldBoss: boss.id, noDeadline: true },
    }
    state.quests.push(q)
    added.push(q)
  }
  return added
}

/** 擊敗世界 Boss 後發放固定信物、固定物品、固定專屬裝備，並保證不重複堆疊同一份信物 */
export function grantWorldBossLoot(
  state: GameState,
  boss: WorldBossDef,
  items: ItemDelta[],
): { gearNames: string[]; tokenName: string; money: number; merit: number } {
  const ensureAtLeast = (name: string, qty: number) => {
    const existing = items.find((i) => i.name === name)
    if (existing) existing.qty = Math.max(existing.qty, qty)
    else items.push({ name, qty, owner: 'pc' })
  }
  ensureAtLeast(boss.tokenItem, 1)
  for (const fi of boss.fixedItems) {
    ensureAtLeast(fi.item, fi.qty)
  }
  const gearNames: string[] = []
  for (const g of boss.fixedGear) {
    const registered = registerGear(state, g.spec, g.name, g.desc)
    ensureAtLeast(registered, 1)
    gearNames.push(itemLabel(registered))
  }
  return {
    gearNames,
    tokenName: boss.tokenItem,
    money: boss.bonusMoneyCc,
    merit: boss.bonusMerit,
  }
}

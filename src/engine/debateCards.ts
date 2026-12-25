// 嘴炮系統 2.0（爐火舌戰・萬象話術構築）完整卡池、8 大流派體系與外圍論點庫：
// - 四大色系 × 八大深度構築體系（Build Archetypes）：
//   1. clue_chain（🔎 卷宗證據鏈｜邏輯）：疊加【證據】減費與無視冷靜護盾穿甲終審
//   2. trap_detonate（💣 設套釣魚流｜邏輯）：塞入破綻陷阱並一鍵連環引爆回費抽牌
//   3. momentum_crush（🔥 霸王破膽流｜威懾）：氣勢翻倍、碎盾轉直傷、打斷敵方蓄力大招
//   4. blood_grit（🩸 孤注狂飆流｜威懾）：燃燒定力、背水吸血、焚毀廢牌化作重砲
//   5. velvet_allure（💖 迷情攻心流｜魅惑）：疊加【迷情】持續攻心、繳械失神轉化心防
//   6. mirror_taichi（🌹 太極捧殺流｜魅惑×通用）：跨回合留盾、借力反震、高帽捧殺反轉敵盾
//   7. guild_gambit（🪙 銀鱗商道流｜通用）：積攢【籌碼】、連珠回費、袖裡檢索與雙倍複誦
//   8. carrot_stick（👑 恩威並施流｜跨系雙修）：紅粉／藍紅／三系同回合共鳴，無懼流派禁手
// - 與大世界內容深度連動：13 職業、9 大種族、王國爵位、貴族莊園、9 項生活專精、陣營聲望、屠魔名聲、緋夢風月與親密羈絆皆有專屬卡牌！

export type DebateStyle = 'logic' | 'intimidate' | 'charm' | 'neutral'
export type DebateAttackStyle = 'logic' | 'intimidate' | 'charm'
export type DebateCardRarity = 'common' | 'uncommon' | 'rare' | 'epic'
export type DebateTargetMode = 'enemy_or_arg' | 'enemy_body' | 'enemy_arg' | 'self_or_arg' | 'self'

export type DebateBuildArchetype =
  | 'clue_chain'
  | 'trap_detonate'
  | 'momentum_crush'
  | 'blood_grit'
  | 'velvet_allure'
  | 'mirror_taichi'
  | 'guild_gambit'
  | 'carrot_stick'

export type DebatePresetId = 'balanced' | 'logic' | 'intimidate' | 'charm' | DebateBuildArchetype

export interface DebateBuildMeta {
  id: DebateBuildArchetype
  name: string
  short: string
  icon: string
  primaryStyle: DebateStyle
  summary: string
}

export const DEBATE_BUILD_META: Record<DebateBuildArchetype, DebateBuildMeta> = {
  clue_chain: {
    id: 'clue_chain',
    name: '卷宗證據鏈',
    short: '證據鏈',
    icon: '🔎',
    primaryStyle: 'logic',
    summary: '累積【證據】實現 0 費出牌，終局消耗全部證據打出無視護盾的穿甲邏輯審判。',
  },
  trap_detonate: {
    id: 'trap_detonate',
    name: '設套釣魚流',
    short: '設套流',
    icon: '💣',
    primaryStyle: 'logic',
    summary: '不斷往對手場上塞入帳目虧空、言多必失與禁忌把柄，一鍵連環引爆破綻回費過牌。',
  },
  momentum_crush: {
    id: 'momentum_crush',
    name: '霸王破膽流',
    short: '破膽流',
    icon: '🔥',
    primaryStyle: 'intimidate',
    summary: '疊高並翻倍【氣勢】，將擊碎敵方冷靜護盾的數值轉為直傷，正面喝斷敵方蓄力大招。',
  },
  blood_grit: {
    id: 'blood_grit',
    name: '孤注狂飆流',
    short: '孤注流',
    icon: '🩸',
    primaryStyle: 'intimidate',
    summary: '燃燒少量定力換取超模重擊，定力 ≤65% 觸發【背水】吸血回費，焚毀干擾廢牌化作怒火。',
  },
  velvet_allure: {
    id: 'velvet_allure',
    name: '迷情攻心流',
    short: '迷情流',
    icon: '💖',
    primaryStyle: 'charm',
    summary: '疊加【迷情】每回合持續軟化心防，大幅降敵攻使其繳械失神並將降攻值轉為心防暴擊。',
  },
  mirror_taichi: {
    id: 'mirror_taichi',
    name: '太極捧殺流',
    short: '捧殺流',
    icon: '🌹',
    primaryStyle: 'charm',
    summary: '跨回合保留冷靜並疊【反震】借力打力，甚至先給對手戴高帽加冷靜再一舉反轉成心防。',
  },
  guild_gambit: {
    id: 'guild_gambit',
    name: '銀鱗商道流',
    short: '商道流',
    icon: '🪙',
    primaryStyle: 'neutral',
    summary: '積攢【籌碼】兌換費用與增幅，配合袖裡檢索減費、3 卡連珠與下一張牌雙倍觸發。',
  },
  carrot_stick: {
    id: 'carrot_stick',
    name: '恩威並施流',
    short: '恩威流',
    icon: '👑',
    primaryStyle: 'neutral',
    summary: '同回合打出紅粉／藍紅／三系不同流派觸發雙修共鳴，多線施壓且完全無懼單系禁手。',
  },
}

export type DebateArgCategory =
  | 'shield'      // 🛡️ 護主／擋槍／抗性
  | 'pressure'    // ⚔️ 持續壓迫（每回合扣血）
  | 'disrupt'     // 🧪 干擾／控制（塞廢牌／加費／減抽）
  | 'sustain'     // 🔄 成長／回復
  | 'flaw'        // 💣 破綻／陷阱（擊碎觸發額外爆發）
  | 'stance'      // ✨ 我方立論／增益

export interface DebateArgumentDef {
  id: string
  name: string
  category: DebateArgCategory
  icon: string
  side: 'player' | 'enemy' | 'both'
  baseHp: number
  desc: string
  bodyDmgMult?: number
  charmGainMult?: number
  onTurnStart?: {
    damageOpponentCore?: number
    damageEnemyLogic?: number
    damageEnemyIntimidate?: number
    addEnemyCharm?: number
    gainComposure?: number
    selfCoreDmg?: number
    gainClues?: number
    gainChips?: number
    gainAllure?: number
  }
  onTurnEnd?: {
    damageOpponentCore?: number
    damageEnemyLogic?: number
    damageEnemyIntimidate?: number
    addEnemyCharm?: number
    gainComposure?: number
    healEnemyLogic?: number
    healEnemyIntimidate?: number
    reduceEnemyCharm?: number
    enemyAtkPermUp?: number
    injectJunk?: number
    selfCoreDmg?: number
    gainClues?: number
    gainChips?: number
    gainAllure?: number
  }
  onBreak?: {
    damageEnemyLogic?: number
    damageEnemyIntimidate?: number
    addEnemyCharm?: number
    drawCards?: number
    gainAp?: number
    gainClues?: number
    gainChips?: number
  }
  aura?: {
    firstCardCostPlus?: number
    drawDelta?: number
    enemyAtkDelta?: number
    punishRedCardSelfDmg?: number
    onBreakEnemyArgDraw?: number
    onBreakEnemyArgComposure?: number
    onBreakEnemyArgClues?: number
    onPlayCharmReduceEnemyAtk?: number
    onPlayLogicBonusArgDmg?: number
    onPlayDualStyleComposure?: number
    retainComposureAura?: boolean
  }
}

export interface DebateContentUnlockRule {
  kind: 'nobility' | 'manor' | 'life_skill' | 'fame' | 'faction_rep' | 'bond' | 'park'
  key?: string
  min?: number
}

export interface DebateCardEffect {
  logicDmg?: number
  intimidateDmg?: number
  charmGain?: number
  argDmg?: number
  shatterShield?: boolean
  dominanceScale?: number
  gainDominance?: number
  reduceEnemyAtk?: number
  composure?: number
  healSelf?: number
  draw?: number
  gainAp?: number
  spawnPlayerArg?: string
  spawnEnemyArg?: string
  onKillArgGainAp?: number
  onKillArgDraw?: number
  charmBonusIfWavering?: number
  cleanseSelfDebuff?: boolean
  exhaust?: boolean

  // ---- 2.0 八大構築體系進階機制 ----
  // 1) 🔎 卷宗證據鏈
  gainClues?: number
  perClueLogicDmg?: number
  consumeCluesPiercingLogic?: number
  freeIfCluesAtLeast?: number
  // 2) 💣 設套釣魚流
  detonateAllFlaws?: boolean
  detonateFlawBonusDmg?: number
  bonusDmgPerEnemyArg?: number
  // 3) 🔥 霸王破膽流
  multiplyDominance?: number
  shieldBreakToIntimidate?: boolean
  interruptEnemyUlt?: boolean
  // 4) 🩸 孤注狂飆流
  selfResolveCost?: number
  gritThresholdPct?: number
  gritBonusIntimidate?: number
  gritHealSelf?: number
  gritGainAp?: number
  burnJunkForIntimidate?: number
  perExhaustIntimidateDmg?: number
  // 5) 💖 迷情攻心流
  gainAllure?: number
  perAllureCharmBonus?: number
  bonusCharmIfDisarmed?: number
  convertAtkDropToCharm?: number
  // 6) 🌹 太極捧殺流
  gainRetort?: number
  retainComposure?: boolean
  composureToCharmRatio?: number
  composureToLogicRatio?: number
  grantEnemyComposure?: number
  invertEnemyComposureToCharm?: boolean
  // 7) 🪙 銀鱗商道流
  gainChips?: number
  consumeChipsForAp?: boolean
  perChipBonusDmg?: number
  echoNext?: number
  tutorStyle?: DebateStyle | 'any'
  discountTutored?: number
  comboMinCards?: number
  comboBonusDraw?: number
  comboBonusAp?: number
  comboBonusDmg?: number
  // 8) 👑 恩威並施流
  dualStyleReq?: DebateAttackStyle | 'any_other'
  dualStyleLogicDmg?: number
  dualStyleIntimidateDmg?: number
  dualStyleCharmGain?: number
  dualStyleGainAp?: number
  triStyleBonusDraw?: number
}

export interface DebateCardDef {
  id: string
  name: string
  style: DebateStyle
  buildTag?: DebateBuildArchetype
  rarity: DebateCardRarity
  cost: number
  target: DebateTargetMode
  /** 專屬卡面插畫檔名（位於 public/assets/debate/cards/ 下） */
  art?: string
  desc: string
  quote: string
  effect: DebateCardEffect
  upgradeDelta?: {
    costDelta?: number
    logicDmg?: number
    intimidateDmg?: number
    charmGain?: number
    argDmg?: number
    composure?: number
    reduceEnemyAtk?: number
    gainDominance?: number
    draw?: number
  }
  source: 'starter' | 'class' | 'heritage' | 'content' | 'pool' | 'temp' | 'junk'
  classes?: string[]
  races?: string[]
  contentUnlock?: DebateContentUnlockRule
  unlockHint?: string
  archetypes?: string[]
  minSocialLv?: number
}

export const DEBATE_ARGUMENTS: Record<string, DebateArgumentDef> = {
  "family_prestige": {
    "id": "family_prestige",
    "name": "搬出家世",
    "category": "shield",
    "icon": "👑",
    "side": "enemy",
    "baseHp": 6,
    "desc": "存在時，敵方主體受到的邏輯與威懾傷害 -35%。",
    "bodyDmgMult": 0.65
  },
  "law_backing": {
    "id": "law_backing",
    "name": "王法在側",
    "category": "shield",
    "icon": "⚖️",
    "side": "enemy",
    "baseHp": 6,
    "desc": "存在時，敵方主體受到的邏輯與威懾傷害 -30%，回合結束敵方獲得 2 點冷靜。",
    "bodyDmgMult": 0.7,
    "onTurnEnd": {
      "gainComposure": 2
    }
  },
  "official_aura": {
    "id": "official_aura",
    "name": "官威壓人",
    "category": "shield",
    "icon": "🛡️",
    "side": "enemy",
    "baseHp": 5,
    "desc": "每回合結束，為敵方主體提供 4 點冷靜護盾。",
    "onTurnEnd": {
      "gainComposure": 4
    }
  },
  "pure_mind": {
    "id": "pure_mind",
    "name": "清心戒備",
    "category": "shield",
    "icon": "✝️",
    "side": "enemy",
    "baseHp": 5,
    "desc": "存在時，敵方心防條（魅惑）漲幅 -40%。",
    "charmGainMult": 0.6
  },
  "iron_lips": {
    "id": "iron_lips",
    "name": "口風如鐵",
    "category": "shield",
    "icon": "🔒",
    "side": "enemy",
    "baseHp": 6,
    "desc": "每回合結束敵方獲得 3 點冷靜，且心防漲幅 -25%。",
    "charmGainMult": 0.75,
    "onTurnEnd": {
      "gainComposure": 3
    }
  },
  "noble_rank_t2": {
    "id": "noble_rank_t2",
    "name": "地方爵威",
    "category": "shield",
    "icon": "⚜️",
    "side": "enemy",
    "baseHp": 6,
    "desc": "男爵／騎士威儀：敵方主體受邏輯／威懾傷 -25%，每回合獲得 2 點冷靜。",
    "bodyDmgMult": 0.75,
    "onTurnEnd": {
      "gainComposure": 2
    }
  },
  "noble_rank_t3": {
    "id": "noble_rank_t3",
    "name": "宮廷威儀",
    "category": "shield",
    "icon": "🏰",
    "side": "enemy",
    "baseHp": 7,
    "desc": "子爵／伯爵威壓：每回合獲得 3 點冷靜，且我方每回合首張牌費用 +1。",
    "onTurnEnd": {
      "gainComposure": 3
    },
    "aura": {
      "firstCardCostPlus": 1
    }
  },
  "noble_rank_t4": {
    "id": "noble_rank_t4",
    "name": "權傾朝野",
    "category": "shield",
    "icon": "👑",
    "side": "enemy",
    "baseHp": 8,
    "desc": "侯爵／公爵／王族氣場：敵方主體減傷 30%，每回合壓迫我方 2 點定力並獲 3 冷靜。",
    "bodyDmgMult": 0.7,
    "onTurnEnd": {
      "damageOpponentCore": 2,
      "gainComposure": 3
    }
  },
  "overbearing": {
    "id": "overbearing",
    "name": "盛氣凌人",
    "category": "pressure",
    "icon": "💢",
    "side": "enemy",
    "baseHp": 4,
    "desc": "每回合結束，對我方定力造成 3 點壓迫傷害。",
    "onTurnEnd": {
      "damageOpponentCore": 3
    }
  },
  "rapid_scold": {
    "id": "rapid_scold",
    "name": "連珠炮轟",
    "category": "pressure",
    "icon": "🗣️",
    "side": "enemy",
    "baseHp": 5,
    "desc": "每回合結束，連續對我方定力造成 4 點傷害。",
    "onTurnEnd": {
      "damageOpponentCore": 4
    }
  },
  "moral_shackle": {
    "id": "moral_shackle",
    "name": "道德綁架",
    "category": "pressure",
    "icon": "📜",
    "side": "enemy",
    "baseHp": 5,
    "desc": "每回合結束對我方造成 2 傷；我方每打 1 張威懾紅卡自損 2 點定力。",
    "onTurnEnd": {
      "damageOpponentCore": 2
    },
    "aura": {
      "punishRedCardSelfDmg": 2
    }
  },
  "nitpick": {
    "id": "nitpick",
    "name": "挑刺打斷",
    "category": "disrupt",
    "icon": "✋",
    "side": "enemy",
    "baseHp": 4,
    "desc": "存在時，我方每回合打出的第 1 張牌費用 +1。",
    "aura": {
      "firstCardCostPlus": 1
    }
  },
  "muddy_water": {
    "id": "muddy_water",
    "name": "胡攪蠻纏",
    "category": "disrupt",
    "icon": "🌀",
    "side": "enemy",
    "baseHp": 4,
    "desc": "每回合結束，往我方棄牌堆塞入 1 張 1 費廢牌「聽不清」。",
    "onTurnEnd": {
      "injectJunk": 1
    }
  },
  "humble_origin_debuff": {
    "id": "humble_origin_debuff",
    "name": "人微言輕",
    "category": "disrupt",
    "icon": "⬇️",
    "side": "player",
    "baseHp": 4,
    "desc": "開局大劣勢：每回合抽牌 -1，且每回合結束自損 2 點定力（可被淨化牌移除）。",
    "aura": {
      "drawDelta": -1
    },
    "onTurnEnd": {
      "selfCoreDmg": 2
    }
  },
  "weak_footing_debuff": {
    "id": "weak_footing_debuff",
    "name": "底氣不足",
    "category": "disrupt",
    "icon": "↘️",
    "side": "player",
    "baseHp": 3,
    "desc": "開局小劣勢：存在時每回合結束自損 1 點定力（可被淨化牌移除）。",
    "onTurnEnd": {
      "selfCoreDmg": 1
    }
  },
  "rising_temper": {
    "id": "rising_temper",
    "name": "越辯越勇",
    "category": "sustain",
    "icon": "🔥",
    "side": "enemy",
    "baseHp": 5,
    "desc": "每回合結束，敵方所有攻擊行動永久 +1 傷害。",
    "onTurnEnd": {
      "enemyAtkPermUp": 1
    }
  },
  "regroup_poise": {
    "id": "regroup_poise",
    "name": "重整旗鼓",
    "category": "sustain",
    "icon": "💚",
    "side": "enemy",
    "baseHp": 5,
    "desc": "每回合結束，回復敵方邏輯 2 點與威懾 2 點。",
    "onTurnEnd": {
      "healEnemyLogic": 2,
      "healEnemyIntimidate": 2
    }
  },
  "feign_calm": {
    "id": "feign_calm",
    "name": "故作鎮定",
    "category": "sustain",
    "icon": "🧊",
    "side": "enemy",
    "baseHp": 4,
    "desc": "每回合結束，壓低敵方心防（魅惑）進度 3 點。",
    "onTurnEnd": {
      "reduceEnemyCharm": 3
    }
  },
  "logic_flaw": {
    "id": "logic_flaw",
    "name": "邏輯漏洞",
    "category": "flaw",
    "icon": "🕳️",
    "side": "enemy",
    "baseHp": 3,
    "desc": "破綻論點：被擊碎時直接對敵方邏輯條造成 5 點穿甲傷並抽 1 張牌！",
    "onBreak": {
      "damageEnemyLogic": 5,
      "drawCards": 1
    }
  },
  "bluster_flaw": {
    "id": "bluster_flaw",
    "name": "虛張聲勢",
    "category": "flaw",
    "icon": "💥",
    "side": "enemy",
    "baseHp": 4,
    "desc": "破綻論點：被擊碎時直接對敵方威懾條造成 5 點傷害！",
    "onBreak": {
      "damageEnemyIntimidate": 5
    }
  },
  "guilty_conscience": {
    "id": "guilty_conscience",
    "name": "心虛理虧",
    "category": "flaw",
    "icon": "💦",
    "side": "enemy",
    "baseHp": 5,
    "desc": "弱點論點：存在時敵方攻擊 -2，且每回合結束自損 2 點威懾。",
    "aura": {
      "enemyAtkDelta": -2
    },
    "onTurnEnd": {
      "damageEnemyIntimidate": 2
    }
  },
  "vanity_flaw": {
    "id": "vanity_flaw",
    "name": "虛榮愛聽好話",
    "category": "flaw",
    "icon": "✨",
    "side": "enemy",
    "baseHp": 6,
    "desc": "貴族破綻：存在時敵方心防（魅惑）漲幅 +30%！",
    "charmGainMult": 1.3
  },
  "iron_proof": {
    "id": "iron_proof",
    "name": "鐵證如山",
    "category": "stance",
    "icon": "📘",
    "side": "player",
    "baseHp": 5,
    "desc": "我方邏輯論點：每回合結束對敵方邏輯條造成 3 點持續傷害。",
    "onTurnEnd": {
      "damageEnemyLogic": 3
    }
  },
  "relentless_logic": {
    "id": "relentless_logic",
    "name": "步步緊逼",
    "category": "stance",
    "icon": "🔎",
    "side": "player",
    "baseHp": 5,
    "desc": "我方邏輯論點：每當我方擊碎 1 個敵方論點，抽 1 張牌並獲得 2 點冷靜。",
    "aura": {
      "onBreakEnemyArgDraw": 1,
      "onBreakEnemyArgComposure": 2
    }
  },
  "sharp_rebuttal": {
    "id": "sharp_rebuttal",
    "name": "字字珠璣",
    "category": "stance",
    "icon": "✒️",
    "side": "player",
    "baseHp": 4,
    "desc": "我方邏輯論點：所有邏輯牌對外圍論點傷害 +2，回合結束扣敵邏輯 2 點。",
    "aura": {
      "onPlayLogicBonusArgDmg": 2
    },
    "onTurnEnd": {
      "damageEnemyLogic": 2
    }
  },
  "lingering_charm": {
    "id": "lingering_charm",
    "name": "牽腸掛肚",
    "category": "stance",
    "icon": "💖",
    "side": "player",
    "baseHp": 5,
    "desc": "我方魅惑論點：每回合開始使敵方心防條 +3。",
    "onTurnStart": {
      "addEnemyCharm": 3
    }
  },
  "sweet_whisper_aura": {
    "id": "sweet_whisper_aura",
    "name": "柔情蜜意",
    "category": "stance",
    "icon": "🌹",
    "side": "player",
    "baseHp": 5,
    "desc": "我方魅惑論點：我方每打 1 張魅惑粉卡，額外降低敵方本回合攻擊力 1 點，回合末心防 +2。",
    "aura": {
      "onPlayCharmReduceEnemyAtk": 1
    },
    "onTurnEnd": {
      "addEnemyCharm": 2
    }
  },
  "dazzling_smile": {
    "id": "dazzling_smile",
    "name": "顧盼生姿",
    "category": "stance",
    "icon": "🌸",
    "side": "player",
    "baseHp": 4,
    "desc": "我方魅惑論點：存在時敵方攻擊 -2，每回合開始我方獲得 2 點冷靜。",
    "aura": {
      "enemyAtkDelta": -2
    },
    "onTurnStart": {
      "gainComposure": 2
    }
  },
  "righteous_edge": {
    "id": "righteous_edge",
    "name": "占理三分",
    "category": "stance",
    "icon": "⬆️",
    "side": "player",
    "baseHp": 5,
    "desc": "開局優勢：每回合抽牌 +1，每回合開始獲得 2 點冷靜。",
    "aura": {
      "drawDelta": 1
    },
    "onTurnStart": {
      "gainComposure": 2
    }
  },
  "ally_backup": {
    "id": "ally_backup",
    "name": "同伴幫腔",
    "category": "stance",
    "icon": "🤝",
    "side": "player",
    "baseHp": 5,
    "desc": "隨行夥伴在旁助陣：每回合開始為我方提供 3 點冷靜並對敵方施加 1 點邏輯壓力。",
    "onTurnStart": {
      "gainComposure": 3,
      "damageEnemyLogic": 1
    }
  },
  "archive_array": {
    "id": "archive_array",
    "name": "卷宗歸檔",
    "category": "stance",
    "icon": "🗂️",
    "side": "player",
    "baseHp": 5,
    "desc": "我方邏輯論點：每擊碎 1 個敵方論點自動獲得 1 層【證據】，回合結束扣敵邏輯 2 點。",
    "aura": {
      "onBreakEnemyArgClues": 1
    },
    "onTurnEnd": {
      "damageEnemyLogic": 2
    }
  },
  "ledger_hole": {
    "id": "ledger_hole",
    "name": "帳目虧空",
    "category": "flaw",
    "icon": "📉",
    "side": "enemy",
    "baseHp": 3,
    "desc": "破綻陷阱：被擊碎時對敵方邏輯條造成 4 點穿甲傷，並獲得 1 枚【籌碼】與 1 層【證據】！",
    "onBreak": {
      "damageEnemyLogic": 4,
      "gainChips": 1,
      "gainClues": 1
    }
  },
  "slip_of_tongue": {
    "id": "slip_of_tongue",
    "name": "言多必失",
    "category": "flaw",
    "icon": "👅",
    "side": "enemy",
    "baseHp": 3,
    "desc": "破綻陷阱：被擊碎時對敵方邏輯條造成 5 點穿甲傷，並返還 1 點行動力！",
    "onBreak": {
      "damageEnemyLogic": 5,
      "gainAp": 1
    }
  },
  "taboo_secret": {
    "id": "taboo_secret",
    "name": "禁忌隱私",
    "category": "flaw",
    "icon": "🗝️",
    "side": "enemy",
    "baseHp": 4,
    "desc": "致命把柄破綻：存在時敵方攻擊 -2；被擊碎時對敵邏輯與威懾各造成 4 點穿甲傷並抽 1 牌！",
    "aura": {
      "enemyAtkDelta": -2
    },
    "onBreak": {
      "damageEnemyLogic": 4,
      "damageEnemyIntimidate": 4,
      "drawCards": 1
    }
  },
  "warlord_banner": {
    "id": "warlord_banner",
    "name": "霸王氣場",
    "category": "stance",
    "icon": "🚩",
    "side": "player",
    "baseHp": 5,
    "desc": "我方威懾立論：每回合開始對敵方威懾條造成 3 點壓迫並獲得 2 點冷靜。",
    "onTurnStart": {
      "damageEnemyIntimidate": 3,
      "gainComposure": 2
    }
  },
  "blood_oath_stance": {
    "id": "blood_oath_stance",
    "name": "喋血狂瀾",
    "category": "stance",
    "icon": "🩸",
    "side": "player",
    "baseHp": 5,
    "desc": "孤注立論：每回合結束自損 1 點定力，但對敵方威懾條造成 5 點猛烈重創。",
    "onTurnEnd": {
      "selfCoreDmg": 1,
      "damageEnemyIntimidate": 5
    }
  },
  "shaken_nerve": {
    "id": "shaken_nerve",
    "name": "膽寒失措",
    "category": "flaw",
    "icon": "😨",
    "side": "enemy",
    "baseHp": 4,
    "desc": "破膽破綻：存在時敵方攻擊 -2；被擊碎時直接對敵方威懾條造成 6 點穿甲重創！",
    "aura": {
      "enemyAtkDelta": -2
    },
    "onBreak": {
      "damageEnemyIntimidate": 6
    }
  },
  "cracked_mask": {
    "id": "cracked_mask",
    "name": "強撐假面",
    "category": "flaw",
    "icon": "🎭",
    "side": "enemy",
    "baseHp": 3,
    "desc": "破綻論點：被擊碎時對敵方威懾條造成 4 點穿甲傷並抽 1 張牌！",
    "onBreak": {
      "damageEnemyIntimidate": 4,
      "drawCards": 1
    }
  },
  "intoxicating_scent": {
    "id": "intoxicating_scent",
    "name": "微醺餘香",
    "category": "stance",
    "icon": "🍷",
    "side": "player",
    "baseHp": 5,
    "desc": "我方迷情立論：每回合開始為敵方疊加 1 層【迷情】，並使敵方心防 +2。",
    "onTurnStart": {
      "gainAllure": 1,
      "addEnemyCharm": 2
    }
  },
  "lotus_mirror": {
    "id": "lotus_mirror",
    "name": "靜水蓮心",
    "category": "stance",
    "icon": "🪷",
    "side": "player",
    "baseHp": 5,
    "desc": "我方太極立論：存在時我方冷靜護盾跨回合保留一半，且每回合開始獲得 2 點冷靜。",
    "aura": {
      "retainComposureAura": true
    },
    "onTurnStart": {
      "gainComposure": 2
    }
  },
  "sugar_pedestal": {
    "id": "sugar_pedestal",
    "name": "高帽捧殺",
    "category": "flaw",
    "icon": "🎩",
    "side": "enemy",
    "baseHp": 4,
    "desc": "捧殺破綻：存在時敵方心防漲幅 +35%；被擊碎時使敵方心防直接 +5！",
    "charmGainMult": 1.35,
    "onBreak": {
      "addEnemyCharm": 5
    }
  },
  "bribe_bait": {
    "id": "bribe_bait",
    "name": "貪念上鉤",
    "category": "flaw",
    "icon": "💎",
    "side": "enemy",
    "baseHp": 4,
    "desc": "利誘破綻：存在時敵方攻擊 -2；被擊碎時敵心防 +4 並為我方提供 1 枚【籌碼】！",
    "aura": {
      "enemyAtkDelta": -2
    },
    "onBreak": {
      "addEnemyCharm": 4,
      "gainChips": 1
    }
  },
  "silver_abacus_stance": {
    "id": "silver_abacus_stance",
    "name": "銀鱗算陣",
    "category": "stance",
    "icon": "🪙",
    "side": "player",
    "baseHp": 5,
    "desc": "商道立論：每回合開始獲得 1 枚【籌碼】與 2 點冷靜。",
    "onTurnStart": {
      "gainChips": 1,
      "gainComposure": 2
    }
  },
  "grand_salon_stance": {
    "id": "grand_salon_stance",
    "name": "莊園議席",
    "category": "stance",
    "icon": "🏰",
    "side": "player",
    "baseHp": 6,
    "desc": "領主排場：每回合抽牌 +1，且每回合開始獲得 1 枚【籌碼】與 2 點冷靜。",
    "aura": {
      "drawDelta": 1
    },
    "onTurnStart": {
      "gainChips": 1,
      "gainComposure": 2
    }
  },
  "velvet_gauntlet_stance": {
    "id": "velvet_gauntlet_stance",
    "name": "恩威大勢",
    "category": "stance",
    "icon": "⚖️",
    "side": "player",
    "baseHp": 5,
    "desc": "縱橫立論：單回合打出第 2 種流派時獲 2 點冷靜；回合末使敵心防 +2 並扣敵威懾 2 點。",
    "aura": {
      "onPlayDualStyleComposure": 2
    },
    "onTurnEnd": {
      "addEnemyCharm": 2,
      "damageEnemyIntimidate": 2
    }
  },
  "yanhua_axis": {
    "id": "yanhua_axis",
    "name": "縱橫連橫",
    "category": "stance",
    "icon": "☯️",
    "side": "player",
    "baseHp": 5,
    "desc": "東方策士立論：每回合開始扣敵邏輯 2 點、扣敵威懾 2 點。",
    "onTurnStart": {
      "damageEnemyLogic": 2,
      "damageEnemyIntimidate": 2
    }
  }
}

export const DEBATE_CARDS: Record<string, DebateCardDef> = {
  "lg_reason": {
    "id": "lg_reason",
    "name": "據理力爭",
    "style": "logic",
    "rarity": "common",
    "cost": 1,
    "target": "enemy_or_arg",
    "desc": "造成 3 點邏輯傷害；若目標是外圍論點，額外造成 2 點論點破壞。",
    "quote": "「凡事得講個道理，這筆帳咱們一條條算清楚！」",
    "effect": {
      "logicDmg": 3,
      "argDmg": 2
    },
    "upgradeDelta": {
      "logicDmg": 1,
      "argDmg": 1
    },
    "source": "starter",
    "buildTag": "clue_chain",
    "art": "card_logic.jpg"
  },
  "lg_nitpick_break": {
    "id": "lg_nitpick_break",
    "name": "一針見血",
    "style": "logic",
    "rarity": "common",
    "cost": 0,
    "target": "enemy_or_arg",
    "desc": "0 費低消耗：造成 2 點邏輯傷害，對外圍論點額外造成 2 點破壞。",
    "quote": "「你方才那句話，自己就先把前提推翻了。」",
    "effect": {
      "logicDmg": 2,
      "argDmg": 2
    },
    "upgradeDelta": {
      "logicDmg": 1,
      "argDmg": 1
    },
    "source": "starter",
    "buildTag": "clue_chain",
    "art": "art_clue_timeline_threads.webp"
  },
  "lg_iron_proof": {
    "id": "lg_iron_proof",
    "name": "擺出鐵證",
    "style": "logic",
    "rarity": "common",
    "cost": 1,
    "target": "self",
    "desc": "立起我方論點【鐵證如山】（每回合結束扣敵邏輯 3 點），並獲 2 點冷靜。",
    "quote": "「空口無憑？那請看清這些時間地點與人證！」",
    "effect": {
      "spawnPlayerArg": "iron_proof",
      "composure": 2
    },
    "upgradeDelta": {
      "composure": 2
    },
    "source": "starter",
    "buildTag": "clue_chain",
    "art": "art_clue_scroll_archive.webp"
  },
  "lg_dissect": {
    "id": "lg_dissect",
    "name": "抽絲剝繭",
    "style": "logic",
    "rarity": "uncommon",
    "cost": 1,
    "target": "enemy_or_arg",
    "desc": "造成 3 點邏輯傷害、對論點額外 +3 破壞；若擊碎論點則抽 1 張牌。",
    "quote": "「層層剝開你的藉口，裡面什麼也不剩。」",
    "effect": {
      "logicDmg": 3,
      "argDmg": 3,
      "onKillArgDraw": 1
    },
    "upgradeDelta": {
      "logicDmg": 1,
      "argDmg": 1
    },
    "source": "pool",
    "archetypes": [
      "merchant",
      "noble",
      "cleric",
      "keeper"
    ],
    "buildTag": "clue_chain",
    "art": "art_clue_wizard_prism.webp",
    "unlockHint": "舌戰戰後頓悟收錄"
  },
  "lg_find_flaw": {
    "id": "lg_find_flaw",
    "name": "指出破綻",
    "style": "logic",
    "rarity": "uncommon",
    "cost": 1,
    "target": "enemy_body",
    "desc": "給敵方塞入破綻【邏輯漏洞】（擊碎爆 5 點穿甲邏輯傷並抽 1 牌），並抽 1 牌。",
    "quote": "「等等——你前後的說法可對不上號啊！」",
    "effect": {
      "spawnEnemyArg": "logic_flaw",
      "draw": 1
    },
    "upgradeDelta": {
      "composure": 2
    },
    "source": "pool",
    "archetypes": [
      "merchant",
      "noble",
      "guard",
      "keeper"
    ],
    "buildTag": "trap_detonate",
    "art": "art_trap_verbal_noose.webp",
    "unlockHint": "舌戰戰後頓悟收錄"
  },
  "lg_press_forward": {
    "id": "lg_press_forward",
    "name": "步步緊逼",
    "style": "logic",
    "rarity": "uncommon",
    "cost": 1,
    "target": "self",
    "desc": "立起我方論點【步步緊逼】（每擊碎 1 個敵論點抽 1 牌並獲 2 冷靜）。",
    "quote": "「別急著岔開話題，我們先把這個破綻說透。」",
    "effect": {
      "spawnPlayerArg": "relentless_logic",
      "composure": 2
    },
    "upgradeDelta": {
      "composure": 2
    },
    "source": "pool",
    "archetypes": [
      "guard",
      "cleric",
      "noble"
    ],
    "buildTag": "trap_detonate",
    "art": "art_trap_ranger_snare.webp",
    "unlockHint": "舌戰戰後頓悟收錄"
  },
  "lg_quick_refute": {
    "id": "lg_quick_refute",
    "name": "反唇相譏",
    "style": "logic",
    "rarity": "common",
    "cost": 0,
    "target": "enemy_arg",
    "desc": "0 費專拆論點：對敵方外圍論點造成 4 點破壞；擊碎返還 1 費。",
    "quote": "「這種站不住腳的藉口，就別拿出來丟人了。」",
    "effect": {
      "logicDmg": 1,
      "argDmg": 3,
      "onKillArgGainAp": 1
    },
    "upgradeDelta": {
      "argDmg": 2
    },
    "source": "pool",
    "archetypes": [
      "thug",
      "merchant",
      "noble"
    ],
    "buildTag": "trap_detonate",
    "art": "art_trap_rogue_wire.webp",
    "unlockHint": "舌戰戰後頓悟收錄"
  },
  "lg_eloquence": {
    "id": "lg_eloquence",
    "name": "字字珠璣",
    "style": "logic",
    "rarity": "rare",
    "cost": 1,
    "target": "self",
    "desc": "立起我方論點【字字珠璣】（邏輯牌拆論點 +2，每回合末扣敵邏輯 2 點）。",
    "quote": "「每一句話都像楔子，釘進你的論述縫隙裡。」",
    "effect": {
      "spawnPlayerArg": "sharp_rebuttal"
    },
    "upgradeDelta": {
      "composure": 3
    },
    "source": "pool",
    "archetypes": [
      "cleric",
      "noble",
      "keeper"
    ],
    "minSocialLv": 30,
    "buildTag": "clue_chain",
    "art": "art_clue_steward_abacus.webp",
    "unlockHint": "舌戰頓悟收錄（社交熟練 ≥30）"
  },
  "lg_cite_law": {
    "id": "lg_cite_law",
    "name": "引經據典",
    "style": "logic",
    "rarity": "uncommon",
    "cost": 1,
    "target": "enemy_or_arg",
    "desc": "造成 4 點邏輯傷害並獲得 4 點冷靜。",
    "quote": "「依大陸律例與古訓，此事孰是孰非一目瞭然。」",
    "effect": {
      "logicDmg": 4,
      "composure": 4
    },
    "upgradeDelta": {
      "logicDmg": 1,
      "composure": 1
    },
    "source": "class",
    "classes": [
      "cleric",
      "wizard",
      "paladin"
    ],
    "buildTag": "clue_chain",
    "art": "art_clue_alliance_codex.webp",
    "unlockHint": "職業專屬：牧師／法師／聖騎士"
  },
  "lg_cross_examine": {
    "id": "lg_cross_examine",
    "name": "連環盤問",
    "style": "logic",
    "rarity": "rare",
    "cost": 1,
    "target": "enemy_or_arg",
    "desc": "造成 4 點邏輯傷害、對論點額外 +2 破壞，抽 1 張牌。",
    "quote": "「第一，當時你在哪？第二，誰能作證？第三……」",
    "effect": {
      "logicDmg": 4,
      "argDmg": 2,
      "draw": 1
    },
    "upgradeDelta": {
      "logicDmg": 1,
      "argDmg": 1
    },
    "source": "pool",
    "archetypes": [
      "guard",
      "cleric",
      "keeper"
    ],
    "minSocialLv": 40,
    "buildTag": "clue_chain",
    "art": "art_trap_taboo_dossier.webp",
    "unlockHint": "舌戰頓悟收錄（社交熟練 ≥40）"
  },
  "lg_undermine": {
    "id": "lg_undermine",
    "name": "釜底抽薪",
    "style": "logic",
    "rarity": "epic",
    "cost": 2,
    "target": "enemy_or_arg",
    "desc": "造成 6 點邏輯傷害、對論點額外 +5 破壞；擊碎論點時返還 1 費並抽 1 牌。",
    "quote": "「只要抽掉最底下的基石，你整套說辭都會瞬間崩塌。」",
    "effect": {
      "logicDmg": 6,
      "argDmg": 5,
      "onKillArgGainAp": 1,
      "onKillArgDraw": 1
    },
    "upgradeDelta": {
      "logicDmg": 2,
      "argDmg": 1
    },
    "source": "pool",
    "archetypes": [
      "noble",
      "cleric",
      "keeper"
    ],
    "minSocialLv": 80,
    "buildTag": "trap_detonate",
    "art": "art_trap_undermine_pillar.webp",
    "unlockHint": "舌戰頓悟收錄（社交熟練 ≥80）"
  },
  "lg_cool_deduction": {
    "id": "lg_cool_deduction",
    "name": "冷靜推演",
    "style": "logic",
    "rarity": "common",
    "cost": 1,
    "target": "self_or_arg",
    "desc": "為目標提供 5 點冷靜，並抽 1 張牌。",
    "quote": "「慌亂解決不了問題，讓我先理順整個脈絡。」",
    "effect": {
      "composure": 5,
      "draw": 1
    },
    "upgradeDelta": {
      "composure": 2
    },
    "source": "pool",
    "archetypes": [
      "cleric",
      "keeper",
      "merchant"
    ],
    "buildTag": "mirror_taichi",
    "art": "art_clue_elf_memory_mirror.webp",
    "unlockHint": "舌戰戰後頓悟收錄"
  },
  "in_glare": {
    "id": "in_glare",
    "name": "冷眼逼視",
    "style": "intimidate",
    "rarity": "common",
    "cost": 1,
    "target": "enemy_body",
    "desc": "直接對敵方威懾條造成 5 點傷害。",
    "quote": "「你確定要拿自己的運氣，來賭我今天的耐心？」",
    "effect": {
      "intimidateDmg": 5,
      "dominanceScale": 1
    },
    "upgradeDelta": {
      "intimidateDmg": 2
    },
    "source": "starter",
    "buildTag": "momentum_crush",
    "art": "art_mom_dragon_glare.webp"
  },
  "in_slam_table": {
    "id": "in_slam_table",
    "name": "拍案而起",
    "style": "intimidate",
    "rarity": "common",
    "cost": 1,
    "target": "enemy_body",
    "desc": "獲得 1 層【氣勢】（所有威懾牌傷害 +1），對威懾條造成 4 點傷害。",
    "quote": "「夠了！別跟我繞彎子，現在就給個痛快話！」",
    "effect": {
      "gainDominance": 1,
      "intimidateDmg": 4,
      "dominanceScale": 1
    },
    "upgradeDelta": {
      "intimidateDmg": 1,
      "gainDominance": 1
    },
    "source": "starter",
    "buildTag": "momentum_crush",
    "art": "card_intimidate.jpg"
  },
  "in_hand_on_hilt": {
    "id": "in_hand_on_hilt",
    "name": "按劍冷笑",
    "style": "intimidate",
    "rarity": "uncommon",
    "cost": 2,
    "target": "enemy_body",
    "desc": "直接擊碎敵方全部冷靜護盾，並對威懾條造成 7 點傷害（吃 1.5 倍氣勢）。",
    "quote": "「要是不想好好談，我手裡的傢伙倒是很樂意代勞。」",
    "effect": {
      "shatterShield": true,
      "intimidateDmg": 7,
      "dominanceScale": 1.5
    },
    "upgradeDelta": {
      "intimidateDmg": 2
    },
    "source": "class",
    "classes": [
      "fighter",
      "barbarian",
      "paladin",
      "ranger"
    ],
    "buildTag": "momentum_crush",
    "art": "art_mom_fighter_gauntlet.webp",
    "unlockHint": "職業專屬：戰士／野蠻人／聖騎士／遊俠"
  },
  "in_bark_order": {
    "id": "in_bark_order",
    "name": "厲聲喝止",
    "style": "intimidate",
    "rarity": "common",
    "cost": 1,
    "target": "enemy_body",
    "desc": "對威懾條造成 5 點傷害，並使敵方本回合攻擊 -2。",
    "quote": "「閉嘴！現在輪到我問，輪到你答！」",
    "effect": {
      "intimidateDmg": 5,
      "reduceEnemyAtk": 2,
      "dominanceScale": 1
    },
    "upgradeDelta": {
      "intimidateDmg": 1,
      "reduceEnemyAtk": 1
    },
    "source": "pool",
    "archetypes": [
      "guard",
      "thug",
      "noble"
    ],
    "buildTag": "momentum_crush",
    "art": "art_mom_interrupt_roar.webp",
    "unlockHint": "舌戰戰後頓悟收錄"
  },
  "in_threaten": {
    "id": "in_threaten",
    "name": "步步壓迫",
    "style": "intimidate",
    "rarity": "uncommon",
    "cost": 1,
    "target": "enemy_body",
    "desc": "獲得 2 層【氣勢】，對威懾條造成 3 點傷害。",
    "quote": "「我數到三，你最好想清楚後果。」",
    "effect": {
      "gainDominance": 2,
      "intimidateDmg": 3,
      "dominanceScale": 1
    },
    "upgradeDelta": {
      "intimidateDmg": 2
    },
    "source": "pool",
    "archetypes": [
      "thug",
      "guard",
      "merchant"
    ],
    "buildTag": "momentum_crush",
    "art": "art_mom_duke_seal.webp",
    "unlockHint": "舌戰戰後頓悟收錄"
  },
  "in_expose_coward": {
    "id": "in_expose_coward",
    "name": "色厲內荏",
    "style": "intimidate",
    "rarity": "uncommon",
    "cost": 1,
    "target": "enemy_body",
    "desc": "對威懾條造成 4 點傷害，並給敵方塞入破綻【虛張聲勢】。",
    "quote": "「手都在抖了，還在這兒裝腔作勢？」",
    "effect": {
      "intimidateDmg": 4,
      "spawnEnemyArg": "bluster_flaw",
      "dominanceScale": 1
    },
    "upgradeDelta": {
      "intimidateDmg": 2
    },
    "source": "pool",
    "archetypes": [
      "merchant",
      "thug",
      "noble"
    ],
    "buildTag": "trap_detonate",
    "art": "art_mom_slayer_trophy.webp",
    "unlockHint": "舌戰戰後頓悟收錄"
  },
  "in_crush_morale": {
    "id": "in_crush_morale",
    "name": "氣場碾壓",
    "style": "intimidate",
    "rarity": "rare",
    "cost": 2,
    "target": "enemy_body",
    "desc": "對威懾條造成 9 點重創（吃 2 倍【氣勢】加成）！",
    "quote": "「抬起頭看清楚——站在你面前的究竟是誰！」",
    "effect": {
      "intimidateDmg": 9,
      "dominanceScale": 2
    },
    "upgradeDelta": {
      "intimidateDmg": 2
    },
    "source": "pool",
    "archetypes": [
      "guard",
      "noble",
      "thug"
    ],
    "minSocialLv": 40,
    "buildTag": "momentum_crush",
    "art": "art_mom_shatter_overwhelm.webp",
    "unlockHint": "舌戰頓悟收錄（社交熟練 ≥40）"
  },
  "in_reckless_roar": {
    "id": "in_reckless_roar",
    "name": "先聲奪人",
    "style": "intimidate",
    "rarity": "uncommon",
    "cost": 0,
    "target": "enemy_body",
    "desc": "0 費速推：對威懾條造成 3 點傷害並獲得 1 層【氣勢】（本局消耗）。",
    "quote": "「少廢話，今天這事由不得你做主！」",
    "effect": {
      "intimidateDmg": 3,
      "gainDominance": 1,
      "dominanceScale": 1,
      "exhaust": true
    },
    "upgradeDelta": {
      "intimidateDmg": 2
    },
    "source": "pool",
    "archetypes": [
      "thug",
      "guard",
      "merchant"
    ],
    "buildTag": "blood_grit",
    "art": "art_grit_barbarian_blood.webp",
    "unlockHint": "舌戰戰後頓悟收錄"
  },
  "in_ultimatum": {
    "id": "in_ultimatum",
    "name": "最後通牒",
    "style": "intimidate",
    "rarity": "epic",
    "cost": 2,
    "target": "enemy_body",
    "desc": "擊碎敵方全部護盾，對威懾條造成 10 點傷害並降低敵攻 3 點（吃 2 倍氣勢）。",
    "quote": "「這是最後一次機會——答應，或者承受代價。」",
    "effect": {
      "shatterShield": true,
      "intimidateDmg": 10,
      "reduceEnemyAtk": 3,
      "dominanceScale": 2
    },
    "upgradeDelta": {
      "intimidateDmg": 2
    },
    "source": "pool",
    "archetypes": [
      "guard",
      "noble",
      "keeper"
    ],
    "minSocialLv": 80,
    "buildTag": "momentum_crush",
    "art": "art_mom_ultimatum_blade.webp",
    "unlockHint": "舌戰頓悟收錄（社交熟練 ≥80）"
  },
  "in_stone_face": {
    "id": "in_stone_face",
    "name": "巋然不動",
    "style": "intimidate",
    "rarity": "common",
    "cost": 1,
    "target": "self",
    "desc": "獲得 5 點冷靜與 1 層【氣勢】。",
    "quote": "「就憑這點伎倆，還動搖不了我分毫。」",
    "effect": {
      "composure": 5,
      "gainDominance": 1
    },
    "upgradeDelta": {
      "composure": 2
    },
    "source": "pool",
    "archetypes": [
      "guard",
      "thug",
      "keeper"
    ],
    "buildTag": "blood_grit",
    "art": "art_grit_dwarf_anvil.webp",
    "unlockHint": "舌戰戰後頓悟收錄"
  },
  "ch_warm_smile": {
    "id": "ch_warm_smile",
    "name": "含笑凝視",
    "style": "charm",
    "rarity": "common",
    "cost": 1,
    "target": "enemy_body",
    "desc": "使敵方心防條 +4，並降低敵方本回合攻擊力 2 點。",
    "quote": "「何必這麼嚴肅呢？先聽我把話說完嘛。」",
    "effect": {
      "charmGain": 4,
      "reduceEnemyAtk": 2
    },
    "upgradeDelta": {
      "charmGain": 1,
      "reduceEnemyAtk": 1
    },
    "source": "starter",
    "buildTag": "velvet_allure",
    "art": "card_charm.jpg"
  },
  "ch_soft_tone": {
    "id": "ch_soft_tone",
    "name": "輕言細語",
    "style": "charm",
    "rarity": "common",
    "cost": 1,
    "target": "self",
    "desc": "立起我方論點【牽腸掛肚】（每回合開始使敵方心防 +3），並降低敵攻 1 點。",
    "quote": "「我懂你的難處……換作是我，也會這麼小心翼翼。」",
    "effect": {
      "spawnPlayerArg": "lingering_charm",
      "reduceEnemyAtk": 1
    },
    "upgradeDelta": {
      "charmGain": 2,
      "reduceEnemyAtk": 1
    },
    "source": "starter",
    "buildTag": "velvet_allure",
    "art": "art_allure_campfire_song.webp"
  },
  "ch_flatter": {
    "id": "ch_flatter",
    "name": "恰到好處的誇讚",
    "style": "charm",
    "rarity": "common",
    "cost": 1,
    "target": "enemy_body",
    "desc": "敵方心防條 +5，若心防已過半（≥50%）再額外 +2。",
    "quote": "「早就聽說您眼光獨到，今日一見果然名不虛傳。」",
    "effect": {
      "charmGain": 5,
      "charmBonusIfWavering": 2
    },
    "upgradeDelta": {
      "charmGain": 2
    },
    "source": "class",
    "classes": [
      "bard",
      "rogue"
    ],
    "buildTag": "mirror_taichi",
    "art": "art_taichi_flattery_crown.webp",
    "unlockHint": "職業專屬：吟遊詩人／遊蕩者"
  },
  "ch_sweet_aura": {
    "id": "ch_sweet_aura",
    "name": "柔情蜜意",
    "style": "charm",
    "rarity": "uncommon",
    "cost": 1,
    "target": "self",
    "desc": "立起我方論點【柔情蜜意】（每打 1 張粉卡敵本回合攻 -1，回合末心防 +2）。",
    "quote": "「別拒人於千里之外呀，我們明明可以成為最好的朋友。」",
    "effect": {
      "spawnPlayerArg": "sweet_whisper_aura",
      "composure": 2
    },
    "upgradeDelta": {
      "composure": 2
    },
    "source": "pool",
    "archetypes": [
      "noble",
      "merchant",
      "keeper"
    ],
    "buildTag": "velvet_allure",
    "art": "art_allure_alchemy_wine.webp",
    "unlockHint": "舌戰戰後頓悟收錄"
  },
  "ch_dazzling": {
    "id": "ch_dazzling",
    "name": "顧盼生姿",
    "style": "charm",
    "rarity": "uncommon",
    "cost": 1,
    "target": "self",
    "desc": "立起我方論點【顧盼生姿】（敵方攻擊 -2，每回合初我方獲 2 冷靜）。",
    "quote": "「你這樣盯著我看，我都要不好意思了。」",
    "effect": {
      "spawnPlayerArg": "dazzling_smile",
      "charmGain": 2
    },
    "upgradeDelta": {
      "charmGain": 2
    },
    "source": "pool",
    "archetypes": [
      "noble",
      "guard",
      "keeper"
    ],
    "buildTag": "mirror_taichi",
    "art": "art_taichi_couture_gown.webp",
    "unlockHint": "舌戰戰後頓悟收錄"
  },
  "ch_disarm_smile": {
    "id": "ch_disarm_smile",
    "name": "以柔克剛",
    "style": "charm",
    "rarity": "common",
    "cost": 1,
    "target": "enemy_body",
    "desc": "降低敵方本回合攻擊力 4 點，並使敵方心防條 +3。",
    "quote": "「火氣別這麼大，傷了和氣可不划算呢。」",
    "effect": {
      "reduceEnemyAtk": 4,
      "charmGain": 3
    },
    "upgradeDelta": {
      "reduceEnemyAtk": 1,
      "charmGain": 1
    },
    "source": "pool",
    "archetypes": [
      "guard",
      "thug",
      "cleric"
    ],
    "buildTag": "velvet_allure",
    "art": "art_allure_disarm_heart.webp",
    "unlockHint": "舌戰戰後頓悟收錄"
  },
  "ch_play_hard": {
    "id": "ch_play_hard",
    "name": "欲擒故縱",
    "style": "charm",
    "rarity": "uncommon",
    "cost": 0,
    "target": "enemy_body",
    "desc": "0 費撩撥：敵方心防條 +2，抽 1 張牌。",
    "quote": "「算啦，既然你這麼為難，那我找別人去好了……」",
    "effect": {
      "charmGain": 2,
      "draw": 1
    },
    "upgradeDelta": {
      "charmGain": 2
    },
    "source": "pool",
    "archetypes": [
      "noble",
      "merchant",
      "keeper"
    ],
    "buildTag": "mirror_taichi",
    "art": "art_allure_pleasure_fan.webp",
    "unlockHint": "舌戰戰後頓悟收錄"
  },
  "ch_ear_whisper": {
    "id": "ch_ear_whisper",
    "name": "貼耳輕語",
    "style": "charm",
    "rarity": "rare",
    "cost": 2,
    "target": "enemy_body",
    "desc": "敵方心防條 +6；若敵心防已過半（≥50%），額外 +4 並獲得 4 點冷靜！",
    "quote": "「幫我這一次……就當是我們兩個人之間的小秘密。」",
    "effect": {
      "charmGain": 6,
      "charmBonusIfWavering": 4,
      "composure": 4
    },
    "upgradeDelta": {
      "charmGain": 2,
      "composure": 1
    },
    "source": "pool",
    "archetypes": [
      "noble",
      "guard",
      "keeper"
    ],
    "minSocialLv": 40,
    "buildTag": "velvet_allure",
    "art": "art_allure_lover_locket.webp",
    "unlockHint": "舌戰頓悟收錄（社交熟練 ≥40）"
  },
  "ch_empathy": {
    "id": "ch_empathy",
    "name": "感同身受",
    "style": "charm",
    "rarity": "uncommon",
    "cost": 1,
    "target": "self_or_arg",
    "desc": "為目標提供 4 點冷靜，敵方心防條 +3，敵本回合攻 -1。",
    "quote": "「其實你心裡也很累吧？不用在我面前一直硬撐著。」",
    "effect": {
      "composure": 4,
      "charmGain": 3,
      "reduceEnemyAtk": 1
    },
    "upgradeDelta": {
      "composure": 1,
      "charmGain": 1
    },
    "source": "pool",
    "archetypes": [
      "cleric",
      "keeper",
      "merchant"
    ],
    "buildTag": "mirror_taichi",
    "art": "art_taichi_druid_vine.webp",
    "unlockHint": "舌戰戰後頓悟收錄"
  },
  "ch_melt_heart": {
    "id": "ch_melt_heart",
    "name": "傾城一笑",
    "style": "charm",
    "rarity": "epic",
    "cost": 2,
    "target": "enemy_body",
    "desc": "敵方心防條 +8（過半再 +4），敵方本回合攻擊 -4，抽 1 張牌！",
    "quote": "「答應我吧——難道你真的忍心看我空手而歸嗎？」",
    "effect": {
      "charmGain": 8,
      "charmBonusIfWavering": 4,
      "reduceEnemyAtk": 4,
      "draw": 1
    },
    "upgradeDelta": {
      "charmGain": 2,
      "reduceEnemyAtk": 1
    },
    "source": "pool",
    "archetypes": [
      "noble",
      "guard",
      "keeper"
    ],
    "minSocialLv": 80,
    "buildTag": "velvet_allure",
    "art": "art_allure_melt_crown.webp",
    "unlockHint": "舌戰頓悟收錄（社交熟練 ≥80）"
  },
  "nt_breathe": {
    "id": "nt_breathe",
    "name": "沉心靜氣",
    "style": "neutral",
    "rarity": "common",
    "cost": 1,
    "target": "self_or_arg",
    "desc": "為自己或指定我方論點提供 6 點冷靜護盾。",
    "quote": "「深吸一口氣……節奏還在我的掌控之中。」",
    "effect": {
      "composure": 6
    },
    "upgradeDelta": {
      "composure": 2
    },
    "source": "starter",
    "buildTag": "mirror_taichi",
    "art": "card_neutral.jpg"
  },
  "nt_deflect": {
    "id": "nt_deflect",
    "name": "四兩撥千斤",
    "style": "neutral",
    "rarity": "common",
    "cost": 1,
    "target": "self_or_arg",
    "desc": "提供 4 點冷靜護盾，並抽 1 張牌。",
    "quote": "「這話說得巧，不過可別忘了另一面。」",
    "effect": {
      "composure": 4,
      "draw": 1
    },
    "upgradeDelta": {
      "composure": 2
    },
    "source": "starter",
    "buildTag": "mirror_taichi",
    "art": "art_taichi_monk_lotus.webp"
  },
  "nt_pivot": {
    "id": "nt_pivot",
    "name": "順水推舟",
    "style": "neutral",
    "rarity": "common",
    "cost": 0,
    "target": "self",
    "desc": "0 費過牌：抽 2 張牌（本局消耗）。",
    "quote": "「既然你提到了這件事，那剛好順著往下說！」",
    "effect": {
      "draw": 2,
      "exhaust": true
    },
    "upgradeDelta": {
      "composure": 2
    },
    "source": "starter",
    "buildTag": "guild_gambit",
    "art": "art_gambit_combo_hourglass.webp"
  },
  "nt_cleanse": {
    "id": "nt_cleanse",
    "name": "穩住心神",
    "style": "neutral",
    "rarity": "uncommon",
    "cost": 1,
    "target": "self",
    "desc": "清除我方 1 個負面論點（如人微言輕／底氣不足），獲得 4 點冷靜並回 2 定力。",
    "quote": "「別被對方的節奏帶偏了，穩住自己。」",
    "effect": {
      "cleanseSelfDebuff": true,
      "composure": 4,
      "healSelf": 2
    },
    "upgradeDelta": {
      "composure": 2
    },
    "source": "pool",
    "archetypes": [
      "noble",
      "cleric",
      "guard",
      "keeper"
    ],
    "buildTag": "mirror_taichi",
    "art": "art_taichi_etiquette_tea.webp",
    "unlockHint": "舌戰戰後頓悟收錄"
  },
  "nt_second_wind": {
    "id": "nt_second_wind",
    "name": "靈光一閃",
    "style": "neutral",
    "rarity": "rare",
    "cost": 0,
    "target": "self",
    "desc": "獲得 1 點行動力並抽 1 張牌（本局消耗）。",
    "quote": "「等等——我剛想到一個絕妙的切入點！」",
    "effect": {
      "gainAp": 1,
      "draw": 1,
      "exhaust": true
    },
    "upgradeDelta": {
      "composure": 2
    },
    "source": "pool",
    "archetypes": [
      "merchant",
      "noble",
      "keeper"
    ],
    "minSocialLv": 30,
    "buildTag": "guild_gambit",
    "art": "art_gambit_second_wind.webp",
    "unlockHint": "舌戰頓悟收錄（社交熟練 ≥30）"
  },
  "nt_read_room": {
    "id": "nt_read_room",
    "name": "察言觀色",
    "style": "neutral",
    "rarity": "uncommon",
    "cost": 1,
    "target": "self",
    "desc": "獲得 4 點冷靜，降低敵方本回合攻擊力 2 點，抽 1 張牌。",
    "quote": "「眼神飄忽了一瞬——果然被我說中要害了。」",
    "effect": {
      "composure": 4,
      "reduceEnemyAtk": 2,
      "draw": 1
    },
    "upgradeDelta": {
      "composure": 1,
      "reduceEnemyAtk": 1
    },
    "source": "pool",
    "archetypes": [
      "merchant",
      "keeper",
      "noble"
    ],
    "buildTag": "carrot_stick",
    "art": "art_gambit_tutor_compass.webp",
    "unlockHint": "舌戰戰後頓悟收錄"
  },
  "tmp_ally_assist": {
    "id": "tmp_ally_assist",
    "name": "同伴幫腔",
    "style": "neutral",
    "rarity": "rare",
    "cost": 0,
    "target": "self",
    "desc": "0 費隨行隊友助陣：立起【同伴幫腔】論點並獲得 3 點冷靜（本局消耗）。",
    "quote": "「我們同行一路，這件事我也可以作證！」",
    "effect": {
      "spawnPlayerArg": "ally_backup",
      "composure": 3,
      "exhaust": true
    },
    "source": "temp",
    "buildTag": "guild_gambit",
    "art": "art_tmp_ally_toast.webp"
  },
  "tmp_leverage": {
    "id": "tmp_leverage",
    "name": "亮出把柄",
    "style": "logic",
    "rarity": "epic",
    "cost": 0,
    "target": "enemy_or_arg",
    "desc": "0 費情報壓制：造成 5 點邏輯傷、5 點論點破壞，並給敵方掛【心虛理虧】（本局消耗）。",
    "quote": "「別裝了，我手裡正好握著你最不想外傳的東西。」",
    "effect": {
      "logicDmg": 5,
      "argDmg": 5,
      "spawnEnemyArg": "guilty_conscience",
      "exhaust": true
    },
    "source": "temp",
    "buildTag": "trap_detonate",
    "art": "art_tmp_blackmail_seal.webp"
  },
  "junk_noise": {
    "id": "junk_noise",
    "name": "聽不清你在說什麼",
    "style": "neutral",
    "rarity": "common",
    "cost": 1,
    "target": "self",
    "desc": "敵方干擾廢牌：沒有正面效果，花 1 費打出可將其移除（本局消耗）。",
    "quote": "「……（對方不停打岔，思路稍微一亂）」",
    "effect": {
      "exhaust": true
    },
    "source": "junk",
    "art": "card_junk.jpg"
  },
  "lg_archive_scroll": {
    "id": "lg_archive_scroll",
    "name": "翻閱卷宗",
    "style": "logic",
    "buildTag": "clue_chain",
    "rarity": "common",
    "cost": 1,
    "target": "self",
    "art": "art_clue_scroll_archive.webp",
    "desc": "立起【卷宗歸檔】（擊碎敵論點獲 1 證據，回合末扣敵邏輯 2），並獲得 1 層【證據】。",
    "quote": "「白紙黑字都在檔冊裡封著，容不得你賴掉半分。」",
    "source": "pool",
    "unlockHint": "舌戰頓悟收錄",
    "archetypes": [
      "cleric",
      "noble",
      "keeper",
      "merchant"
    ],
    "minSocialLv": 0,
    "effect": {
      "spawnPlayerArg": "archive_array",
      "gainClues": 1
    },
    "upgradeDelta": {
      "composure": 2
    }
  },
  "lg_timeline_check": {
    "id": "lg_timeline_check",
    "name": "核對時序",
    "style": "logic",
    "buildTag": "clue_chain",
    "rarity": "common",
    "cost": 0,
    "target": "enemy_or_arg",
    "art": "art_clue_timeline_threads.webp",
    "desc": "0 費查證：造成 2 點邏輯傷害、對論點額外 +1 破壞，並獲得 1 層【證據】。",
    "quote": "「亥時你還在城南酒館，怎可能親眼見過北門的動靜？」",
    "source": "pool",
    "unlockHint": "舌戰頓悟收錄",
    "archetypes": [
      "guard",
      "merchant",
      "keeper"
    ],
    "minSocialLv": 0,
    "effect": {
      "logicDmg": 2,
      "argDmg": 1,
      "gainClues": 1
    },
    "upgradeDelta": {
      "logicDmg": 1,
      "argDmg": 1
    }
  },
  "lg_xianshi_divination": {
    "id": "lg_xianshi_divination",
    "name": "奇門推演",
    "style": "logic",
    "buildTag": "clue_chain",
    "rarity": "rare",
    "cost": 1,
    "target": "self",
    "art": "art_clue_xianshi_compass.webp",
    "desc": "奇門推演天機：獲得 2 層【證據】、3 點冷靜，並抽 1 張牌。",
    "quote": "「羅盤既定，天機自顯——你的來龍去脈早已算在卦中。」",
    "source": "class",
    "classes": [
      "xianshi"
    ],
    "unlockHint": "職業專屬：東方仙術師",
    "effect": {
      "gainClues": 2,
      "composure": 3,
      "draw": 1
    },
    "upgradeDelta": {
      "composure": 2
    }
  },
  "lg_elf_ancient_memory": {
    "id": "lg_elf_ancient_memory",
    "name": "水鏡溯古",
    "style": "logic",
    "buildTag": "clue_chain",
    "rarity": "uncommon",
    "cost": 1,
    "target": "enemy_or_arg",
    "art": "art_clue_elf_memory_mirror.webp",
    "desc": "引百年前古史佐證：造成 3 點邏輯傷害，獲得 2 層【證據】與 2 點冷靜。",
    "quote": "「短壽種或許早已遺忘，但星泉記得百年前的每一紙盟約。」",
    "source": "heritage",
    "races": [
      "elf"
    ],
    "unlockHint": "種族底蘊：精靈族（主角或隨行夥伴）",
    "effect": {
      "logicDmg": 3,
      "gainClues": 2,
      "composure": 2
    },
    "upgradeDelta": {
      "logicDmg": 1,
      "composure": 1
    }
  },
  "lg_wizard_axiom": {
    "id": "lg_wizard_axiom",
    "name": "奧術公理",
    "style": "logic",
    "buildTag": "clue_chain",
    "rarity": "rare",
    "cost": 1,
    "target": "enemy_or_arg",
    "art": "art_clue_wizard_prism.webp",
    "desc": "造成 3 點邏輯傷害；每擁有 1 層【證據】，額外 +2 邏輯傷害。",
    "quote": "「如同稜鏡折光，在嚴密的公理推導下，一切謬誤都無所遁形。」",
    "source": "class",
    "classes": [
      "wizard"
    ],
    "unlockHint": "職業專屬：法師",
    "effect": {
      "logicDmg": 3,
      "perClueLogicDmg": 2
    },
    "upgradeDelta": {
      "logicDmg": 2
    }
  },
  "lg_steward_audit": {
    "id": "lg_steward_audit",
    "name": "清查帳冊",
    "style": "logic",
    "buildTag": "clue_chain",
    "rarity": "uncommon",
    "cost": 1,
    "target": "enemy_or_arg",
    "art": "art_clue_steward_abacus.webp",
    "desc": "造成 3 點邏輯傷害，給敵方塞入破綻【帳目虧空】並獲得 1 層【證據】。",
    "quote": "「進項七成、開支九成——這憑空多出的兩成銀子去哪了？」",
    "source": "content",
    "contentUnlock": {
      "kind": "life_skill",
      "key": "stewardship",
      "min": 40
    },
    "unlockHint": "生活專精：治家熟練度達 40 或擁有莊園",
    "effect": {
      "logicDmg": 3,
      "spawnEnemyArg": "ledger_hole",
      "gainClues": 1
    },
    "upgradeDelta": {
      "logicDmg": 2
    }
  },
  "lg_alliance_codex": {
    "id": "lg_alliance_codex",
    "name": "聯邦法典",
    "style": "logic",
    "buildTag": "clue_chain",
    "rarity": "rare",
    "cost": 2,
    "target": "enemy_or_arg",
    "art": "art_clue_alliance_codex.webp",
    "desc": "若【證據】≥3 則本牌 0 費！造成 6 點邏輯傷害並獲得 4 點冷靜。",
    "quote": "「諸國盟約第三卷第七條寫得清清楚楚，誰也大不過聯邦鐵律！」",
    "source": "content",
    "contentUnlock": {
      "kind": "faction_rep",
      "key": "human_alliance",
      "min": 25
    },
    "unlockHint": "陣營聲望：人類諸國聯邦聲望達 25",
    "effect": {
      "logicDmg": 6,
      "composure": 4,
      "freeIfCluesAtLeast": 3
    },
    "upgradeDelta": {
      "logicDmg": 2,
      "composure": 1
    }
  },
  "lg_final_verdict": {
    "id": "lg_final_verdict",
    "name": "一槌定音",
    "style": "logic",
    "buildTag": "clue_chain",
    "rarity": "epic",
    "cost": 2,
    "target": "enemy_body",
    "art": "art_clue_final_verdict.webp",
    "desc": "造成 5 點邏輯傷，並消耗全部【證據】，每層額外造成 3 點無視護盾的穿甲邏輯傷！",
    "quote": "「人證物證俱全，鐵案如山——你還有半句狡辯的餘地嗎！」",
    "source": "pool",
    "unlockHint": "舌戰頓悟收錄（社交 Lv.60）",
    "archetypes": [
      "noble",
      "cleric",
      "guard",
      "keeper"
    ],
    "minSocialLv": 60,
    "effect": {
      "logicDmg": 5,
      "consumeCluesPiercingLogic": 3
    },
    "upgradeDelta": {
      "logicDmg": 2
    }
  },
  "lg_rogue_bait": {
    "id": "lg_rogue_bait",
    "name": "順話下套",
    "style": "logic",
    "buildTag": "trap_detonate",
    "rarity": "uncommon",
    "cost": 0,
    "target": "enemy_body",
    "art": "art_trap_rogue_wire.webp",
    "desc": "0 費下套：給敵方塞入破綻【言多必失】（碎時爆 5 穿甲傷並回 1 費），獲 1 枚【籌碼】。",
    "quote": "「哦？你剛才可不是這麼說的——來，繼續往下編，我在聽。」",
    "source": "class",
    "classes": [
      "rogue"
    ],
    "unlockHint": "職業專屬：遊蕩者",
    "effect": {
      "spawnEnemyArg": "slip_of_tongue",
      "gainChips": 1
    },
    "upgradeDelta": {
      "composure": 2
    }
  },
  "lg_ranger_track": {
    "id": "lg_ranger_track",
    "name": "蛛絲馬跡",
    "style": "logic",
    "buildTag": "trap_detonate",
    "rarity": "uncommon",
    "cost": 1,
    "target": "enemy_or_arg",
    "art": "art_trap_ranger_snare.webp",
    "desc": "勘破蹤跡：給敵方塞入破綻【邏輯漏洞】，並對目標外圍論點造成 4 點破壞。",
    "quote": "「靴底沾著北郊濕泥，袖口卻蹭了碼頭桐油——你的行蹤早露餡了。」",
    "source": "class",
    "classes": [
      "ranger"
    ],
    "unlockHint": "職業專屬：遊俠",
    "effect": {
      "spawnEnemyArg": "logic_flaw",
      "argDmg": 4
    },
    "upgradeDelta": {
      "argDmg": 2
    }
  },
  "lg_expose_ledger": {
    "id": "lg_expose_ledger",
    "name": "揭穿假帳",
    "style": "logic",
    "buildTag": "trap_detonate",
    "rarity": "common",
    "cost": 1,
    "target": "enemy_or_arg",
    "art": "art_trap_ledger_hole.webp",
    "desc": "造成 3 點邏輯傷害，並給敵方塞入破綻【帳目虧空】（碎時 4 穿甲傷＋1 籌碼＋1 證據）。",
    "quote": "「箱底這層夾板做得挺精巧啊，可惜假銀幣一燒就露了銅色！」",
    "source": "pool",
    "unlockHint": "舌戰頓悟收錄",
    "archetypes": [
      "merchant",
      "noble",
      "thug",
      "keeper"
    ],
    "minSocialLv": 0,
    "effect": {
      "logicDmg": 3,
      "spawnEnemyArg": "ledger_hole"
    },
    "upgradeDelta": {
      "logicDmg": 2
    }
  },
  "lg_street_cipher": {
    "id": "lg_street_cipher",
    "name": "暗樁密報",
    "style": "logic",
    "buildTag": "trap_detonate",
    "rarity": "uncommon",
    "cost": 1,
    "target": "enemy_body",
    "art": "art_trap_blackmarket_cipher.webp",
    "desc": "暗巷密報：給敵方塞入破綻【禁忌隱私】（敵攻 -2，碎時雙傷＋抽牌），抽 1 牌（消耗）。",
    "quote": "「夜鴉酒館的弟兄替你問好——昨晚你在暗巷見了誰，需要我唸出來嗎？」",
    "source": "content",
    "contentUnlock": {
      "kind": "life_skill",
      "key": "social_street",
      "min": 40
    },
    "unlockHint": "生活專精：市井世故熟練度達 40",
    "effect": {
      "spawnEnemyArg": "taboo_secret",
      "draw": 1,
      "exhaust": true
    },
    "upgradeDelta": {
      "composure": 3
    }
  },
  "lg_slip_trap": {
    "id": "lg_slip_trap",
    "name": "請君入甕",
    "style": "logic",
    "buildTag": "trap_detonate",
    "rarity": "uncommon",
    "cost": 1,
    "target": "enemy_or_arg",
    "art": "art_trap_verbal_noose.webp",
    "desc": "給敵方塞入破綻【言多必失】；敵方場上每有 1 個論點，額外造成 2 點邏輯傷害。",
    "quote": "「謊言編得越多，套在脖子上的繩結就勒得越緊。」",
    "source": "pool",
    "unlockHint": "舌戰頓悟收錄",
    "archetypes": [
      "thug",
      "merchant",
      "noble",
      "guard"
    ],
    "minSocialLv": 25,
    "effect": {
      "spawnEnemyArg": "slip_of_tongue",
      "bonusDmgPerEnemyArg": 2
    },
    "upgradeDelta": {
      "logicDmg": 2
    }
  },
  "lg_taboo_dossier": {
    "id": "lg_taboo_dossier",
    "name": "黑料密檔",
    "style": "logic",
    "buildTag": "trap_detonate",
    "rarity": "rare",
    "cost": 2,
    "target": "enemy_or_arg",
    "art": "art_trap_taboo_dossier.webp",
    "desc": "攤開黑料：造成 5 點邏輯傷害、對論點額外 +4 破壞，並給敵方塞入破綻【禁忌隱私】。",
    "quote": "「這卷紅漆封口的密檔一旦公開，只怕你連明天的體面都保不住。」",
    "source": "pool",
    "unlockHint": "舌戰頓悟收錄（社交 Lv.40）",
    "archetypes": [
      "noble",
      "merchant",
      "thug",
      "keeper"
    ],
    "minSocialLv": 40,
    "effect": {
      "logicDmg": 5,
      "argDmg": 4,
      "spawnEnemyArg": "taboo_secret"
    },
    "upgradeDelta": {
      "logicDmg": 2,
      "argDmg": 1
    }
  },
  "lg_net_closing": {
    "id": "lg_net_closing",
    "name": "連環收網",
    "style": "logic",
    "buildTag": "trap_detonate",
    "rarity": "epic",
    "cost": 2,
    "target": "enemy_body",
    "art": "art_trap_chain_detonate.webp",
    "desc": "立即引爆並粉碎敵方所有「破綻」論點（每個額外 +2 邏輯傷），並抽 1 張牌！",
    "quote": "「前前後後五處破綻全對上了——收網！看你還往哪裡逃！」",
    "source": "pool",
    "unlockHint": "舌戰頓悟收錄（社交 Lv.60）",
    "archetypes": [
      "noble",
      "guard",
      "thug",
      "keeper"
    ],
    "minSocialLv": 60,
    "effect": {
      "detonateAllFlaws": true,
      "detonateFlawBonusDmg": 2,
      "draw": 1
    },
    "upgradeDelta": {
      "logicDmg": 2
    }
  },
  "lg_crowd_witness": {
    "id": "lg_crowd_witness",
    "name": "當眾對質",
    "style": "logic",
    "buildTag": "trap_detonate",
    "rarity": "common",
    "cost": 1,
    "target": "enemy_or_arg",
    "art": "art_clue_timeline_threads.webp",
    "desc": "造成 3 點邏輯傷害，敵方每有 1 個論點額外 +2 邏輯傷；若擊碎論點返還 1 費。",
    "quote": "「滿堂賓客都聽得真真切切，你編的藉口越多，破綻就越扎眼！」",
    "source": "pool",
    "unlockHint": "舌戰頓悟收錄",
    "archetypes": [
      "merchant",
      "guard",
      "thug",
      "keeper"
    ],
    "minSocialLv": 0,
    "effect": {
      "logicDmg": 3,
      "bonusDmgPerEnemyArg": 2,
      "onKillArgGainAp": 1
    },
    "upgradeDelta": {
      "logicDmg": 1,
      "argDmg": 1
    }
  },
  "in_fighter_stand": {
    "id": "in_fighter_stand",
    "name": "鐵腕鎮場",
    "style": "intimidate",
    "buildTag": "momentum_crush",
    "rarity": "uncommon",
    "cost": 1,
    "target": "self",
    "art": "art_mom_fighter_gauntlet.webp",
    "desc": "立起【霸王氣場】（回合初扣敵威懾 3、獲 2 冷靜），並獲 1 層【氣勢】與 3 冷靜。",
    "quote": "「把無謂的爭執省省吧——我的鐵手套可沒那麼多耐性聽廢話。」",
    "source": "class",
    "classes": [
      "fighter"
    ],
    "unlockHint": "職業專屬：戰士",
    "effect": {
      "spawnPlayerArg": "warlord_banner",
      "gainDominance": 1,
      "composure": 3
    },
    "upgradeDelta": {
      "composure": 2
    }
  },
  "in_paladin_censure": {
    "id": "in_paladin_censure",
    "name": "聖光斥責",
    "style": "intimidate",
    "buildTag": "momentum_crush",
    "rarity": "rare",
    "cost": 2,
    "target": "enemy_body",
    "art": "art_mom_paladin_edict.webp",
    "desc": "擊碎敵方全部冷靜護盾，對威懾條造成 7 點傷害並使敵攻 -2（吃 1.5 倍氣勢）。",
    "quote": "「在誓言與聖光審視之下，你那些苟且的擋箭牌不堪一擊！」",
    "source": "class",
    "classes": [
      "paladin"
    ],
    "unlockHint": "職業專屬：聖騎士",
    "effect": {
      "shatterShield": true,
      "intimidateDmg": 7,
      "reduceEnemyAtk": 2,
      "dominanceScale": 1.5
    },
    "upgradeDelta": {
      "intimidateDmg": 2
    }
  },
  "in_hualong_majesty": {
    "id": "in_hualong_majesty",
    "name": "皇脈龍威",
    "style": "intimidate",
    "buildTag": "momentum_crush",
    "rarity": "rare",
    "cost": 1,
    "target": "enemy_body",
    "art": "art_mom_dragon_glare.webp",
    "desc": "獲得 2 層【氣勢】，對威懾條造成 4 點傷害，並給敵方塞入破綻【膽寒失措】。",
    "quote": "「杯中酒都在顫了……凡骨之軀，也敢直視真龍血裔的雙眸？」",
    "source": "heritage",
    "races": [
      "hualong"
    ],
    "unlockHint": "種族底蘊：化龍族（主角或隨行夥伴）",
    "effect": {
      "gainDominance": 2,
      "intimidateDmg": 4,
      "spawnEnemyArg": "shaken_nerve",
      "dominanceScale": 1
    },
    "upgradeDelta": {
      "intimidateDmg": 2
    }
  },
  "in_centaur_thunder": {
    "id": "in_centaur_thunder",
    "name": "鐵蹄踏陣",
    "style": "intimidate",
    "buildTag": "momentum_crush",
    "rarity": "uncommon",
    "cost": 1,
    "target": "enemy_body",
    "art": "art_mom_centaur_charge.webp",
    "desc": "對威懾條造成 5 點傷害（吃 1.5 倍【氣勢】加成），並獲得 2 點冷靜。",
    "quote": "「聽見這陣雷鳴了嗎？在草原鐵蹄踏碎桌案前，把實話交出來！」",
    "source": "heritage",
    "races": [
      "centaur"
    ],
    "unlockHint": "種族底蘊：人馬族（主角或隨行夥伴）",
    "effect": {
      "intimidateDmg": 5,
      "dominanceScale": 1.5,
      "composure": 2
    },
    "upgradeDelta": {
      "intimidateDmg": 1,
      "composure": 1
    }
  },
  "in_slayer_medal": {
    "id": "in_slayer_medal",
    "name": "拍出屠魔勳章",
    "style": "intimidate",
    "buildTag": "momentum_crush",
    "rarity": "rare",
    "cost": 1,
    "target": "enemy_body",
    "art": "art_mom_slayer_trophy.webp",
    "desc": "使當前【氣勢】翻倍，並對威懾條造成 4 點傷害（本局消耗）。",
    "quote": "「連深淵巨魔的斷角都在我囊中——你覺得你的脖子比它更硬？」",
    "source": "content",
    "contentUnlock": {
      "kind": "fame",
      "min": 35
    },
    "unlockHint": "傳奇事蹟：世界名聲達 35 或討伐過首領",
    "effect": {
      "multiplyDominance": 2,
      "intimidateDmg": 4,
      "dominanceScale": 1,
      "exhaust": true
    },
    "upgradeDelta": {
      "intimidateDmg": 2
    }
  },
  "in_duke_decree": {
    "id": "in_duke_decree",
    "name": "以爵壓人",
    "style": "intimidate",
    "buildTag": "momentum_crush",
    "rarity": "rare",
    "cost": 2,
    "target": "enemy_body",
    "art": "art_mom_duke_seal.webp",
    "desc": "對威懾條造成 8 點重創（吃 2 倍【氣勢】加成），並獲得 4 點冷靜。",
    "quote": "「看清楚這枚火漆獅子紋章！在王國封號面前，還輪不到你放肆！」",
    "source": "content",
    "contentUnlock": {
      "kind": "nobility",
      "key": "knight",
      "min": 1
    },
    "unlockHint": "王國封爵：受封騎士及以上爵位解鎖",
    "effect": {
      "intimidateDmg": 8,
      "dominanceScale": 2,
      "composure": 4
    },
    "upgradeDelta": {
      "intimidateDmg": 2,
      "composure": 1
    }
  },
  "in_thunder_rebuke": {
    "id": "in_thunder_rebuke",
    "name": "當頭怒喝",
    "style": "intimidate",
    "buildTag": "momentum_crush",
    "rarity": "uncommon",
    "cost": 1,
    "target": "enemy_body",
    "art": "art_mom_interrupt_roar.webp",
    "desc": "造成 5 點威懾傷；若敵方正蓄力大招，直接打斷並給其塞入【虛張聲勢】！",
    "quote": "「還想憋什麼大招？在我面前吞吞吐吐，給我把話嚥回去！」",
    "source": "pool",
    "unlockHint": "舌戰頓悟收錄",
    "archetypes": [
      "guard",
      "thug",
      "noble"
    ],
    "minSocialLv": 0,
    "effect": {
      "intimidateDmg": 5,
      "dominanceScale": 1,
      "interruptEnemyUlt": true
    },
    "upgradeDelta": {
      "intimidateDmg": 2
    }
  },
  "in_overwhelm_shield": {
    "id": "in_overwhelm_shield",
    "name": "破膽碎盾",
    "style": "intimidate",
    "buildTag": "momentum_crush",
    "rarity": "epic",
    "cost": 2,
    "target": "enemy_body",
    "art": "art_mom_shatter_overwhelm.webp",
    "desc": "擊碎敵方全部護盾並轉為等量威懾傷，再造成 7 點威懾傷（吃 1.5 倍氣勢）！",
    "quote": "「躲在龜殼後面有用嗎？連盾帶人，今天一併給你劈開！」",
    "source": "pool",
    "unlockHint": "舌戰頓悟收錄",
    "archetypes": [
      "guard",
      "noble",
      "thug"
    ],
    "minSocialLv": 50,
    "effect": {
      "shatterShield": true,
      "shieldBreakToIntimidate": true,
      "intimidateDmg": 7,
      "dominanceScale": 1.5
    },
    "upgradeDelta": {
      "intimidateDmg": 2
    }
  },
  "in_barbarian_roar": {
    "id": "in_barbarian_roar",
    "name": "狂血戰吼",
    "style": "intimidate",
    "buildTag": "blood_grit",
    "rarity": "uncommon",
    "cost": 1,
    "target": "enemy_body",
    "art": "art_grit_barbarian_blood.webp",
    "desc": "自損 2 點定力，獲得 2 層【氣勢】，並對威懾條造成 7 點狂暴重創！",
    "quote": "「道理？荒原上的規矩只有一條——誰吼得更響，誰就說了算！」",
    "source": "class",
    "classes": [
      "barbarian"
    ],
    "unlockHint": "職業專屬：野蠻人",
    "effect": {
      "selfResolveCost": 2,
      "gainDominance": 2,
      "intimidateDmg": 7,
      "dominanceScale": 1
    },
    "upgradeDelta": {
      "intimidateDmg": 2
    }
  },
  "in_wufu_qi_burst": {
    "id": "in_wufu_qi_burst",
    "name": "氣血震山河",
    "style": "intimidate",
    "buildTag": "blood_grit",
    "rarity": "rare",
    "cost": 1,
    "target": "enemy_body",
    "art": "art_grit_wufu_fist.webp",
    "desc": "對威懾條造成 5 點傷害；【背水】（定力≤65%）時額外 +4 威懾傷並回復 3 定力！",
    "quote": "「武夫一口真氣不散，越是見血，這拳頭上的道理便越重三分！」",
    "source": "class",
    "classes": [
      "wufu"
    ],
    "unlockHint": "職業專屬：東方武夫",
    "effect": {
      "intimidateDmg": 5,
      "dominanceScale": 1,
      "gritThresholdPct": 65,
      "gritBonusIntimidate": 4,
      "gritHealSelf": 3
    },
    "upgradeDelta": {
      "intimidateDmg": 2
    }
  },
  "in_demon_blood_oath": {
    "id": "in_demon_blood_oath",
    "name": "深淵血契",
    "style": "intimidate",
    "buildTag": "blood_grit",
    "rarity": "rare",
    "cost": 0,
    "target": "self",
    "art": "art_grit_demon_pact.webp",
    "desc": "0 費燃血：自損 3 點定力，獲得 1 點行動力、1 層【氣勢】並抽 1 張牌（本局消耗）。",
    "quote": "「以滾燙心血簽下契印——這點代價，換你滿盤皆輸很划算吧？」",
    "source": "heritage",
    "races": [
      "demon"
    ],
    "unlockHint": "種族底蘊：魔族（主角或隨行夥伴）",
    "effect": {
      "selfResolveCost": 3,
      "gainAp": 1,
      "gainDominance": 1,
      "draw": 1,
      "exhaust": true
    },
    "upgradeDelta": {
      "composure": 2
    }
  },
  "in_dwarf_iron_oath": {
    "id": "in_dwarf_iron_oath",
    "name": "鐵砧死誓",
    "style": "intimidate",
    "buildTag": "blood_grit",
    "rarity": "uncommon",
    "cost": 1,
    "target": "enemy_body",
    "art": "art_grit_dwarf_anvil.webp",
    "desc": "獲得 5 點冷靜、1 層【氣勢】與 4 點威懾傷；【背水】（定力≤65%）額外 +3 傷。",
    "quote": "「矮人的誓言就像燒紅的鐵砧——就算砸斷骨頭，也休想叫我退後半步！」",
    "source": "heritage",
    "races": [
      "dwarf"
    ],
    "unlockHint": "種族底蘊：矮人族（主角或隨行夥伴）",
    "effect": {
      "composure": 5,
      "gainDominance": 1,
      "intimidateDmg": 4,
      "dominanceScale": 1,
      "gritThresholdPct": 65,
      "gritBonusIntimidate": 3
    },
    "upgradeDelta": {
      "composure": 1,
      "intimidateDmg": 1
    }
  },
  "in_flip_table_burn": {
    "id": "in_flip_table_burn",
    "name": "借題掀桌",
    "style": "intimidate",
    "buildTag": "blood_grit",
    "rarity": "uncommon",
    "cost": 1,
    "target": "enemy_body",
    "art": "art_grit_burn_junk.webp",
    "desc": "對威懾條造成 5 點傷害；焚毀手牌與棄牌堆所有廢牌，每張再追加 4 點威懾傷！",
    "quote": "「拿這些雞毛蒜皮來糊弄我？今天連桌帶廢紙，全給你掀進火裡！」",
    "source": "pool",
    "unlockHint": "舌戰頓悟收錄",
    "archetypes": [
      "thug",
      "guard",
      "merchant"
    ],
    "minSocialLv": 0,
    "effect": {
      "intimidateDmg": 5,
      "burnJunkForIntimidate": 4,
      "dominanceScale": 1
    },
    "upgradeDelta": {
      "intimidateDmg": 2
    }
  },
  "in_desperate_stake": {
    "id": "in_desperate_stake",
    "name": "孤注一擲",
    "style": "intimidate",
    "buildTag": "blood_grit",
    "rarity": "common",
    "cost": 1,
    "target": "self",
    "art": "art_grit_desperate_gamble.webp",
    "desc": "立起【喋血狂瀾】（每回合末自損 1 定力換 5 點敵威懾傷），並造成 3 點威懾傷。",
    "quote": "「把籌碼和膽識都押上桌吧——看看今天究竟誰先眨眼！」",
    "source": "pool",
    "unlockHint": "舌戰頓悟收錄",
    "archetypes": [
      "thug",
      "merchant",
      "guard"
    ],
    "minSocialLv": 0,
    "effect": {
      "spawnPlayerArg": "blood_oath_stance",
      "intimidateDmg": 3,
      "dominanceScale": 1
    },
    "upgradeDelta": {
      "intimidateDmg": 2
    }
  },
  "in_forge_temper": {
    "id": "in_forge_temper",
    "name": "百煉成鋼",
    "style": "intimidate",
    "buildTag": "blood_grit",
    "rarity": "uncommon",
    "cost": 1,
    "target": "enemy_body",
    "art": "art_grit_forge_temper.webp",
    "desc": "自損 2 點定力，對威懾條造成 6 點傷害並獲得 5 點冷靜。",
    "quote": "「好鋼要在烈火與寒油裡千錘百煉——這點痛楚，只會讓我的鋒芒更盛！」",
    "source": "content",
    "contentUnlock": {
      "kind": "life_skill",
      "key": "forging",
      "min": 40
    },
    "unlockHint": "生活專精：鍛造熟練度達 40",
    "effect": {
      "selfResolveCost": 2,
      "intimidateDmg": 6,
      "composure": 5,
      "dominanceScale": 1
    },
    "upgradeDelta": {
      "intimidateDmg": 1,
      "composure": 2
    }
  },
  "in_cornered_beast": {
    "id": "in_cornered_beast",
    "name": "困獸逆鱗",
    "style": "intimidate",
    "buildTag": "blood_grit",
    "rarity": "epic",
    "cost": 2,
    "target": "enemy_body",
    "art": "art_grit_last_breath.webp",
    "desc": "造成 8 點威懾傷，消耗堆每張牌 +2 傷；【背水】（定力≤65%）返 1 費、回 3 定力！",
    "quote": "「把我逼到絕境？很好——現在輪到你嚐嚐鎖鏈崩斷的滋味了！」",
    "source": "pool",
    "unlockHint": "舌戰頓悟收錄",
    "archetypes": [
      "thug",
      "guard",
      "noble"
    ],
    "minSocialLv": 60,
    "effect": {
      "intimidateDmg": 8,
      "dominanceScale": 1,
      "perExhaustIntimidateDmg": 2,
      "gritThresholdPct": 65,
      "gritGainAp": 1,
      "gritHealSelf": 3
    },
    "upgradeDelta": {
      "intimidateDmg": 2
    }
  },
  "ch_bard_serenade": {
    "id": "ch_bard_serenade",
    "name": "撥弦夜曲",
    "style": "charm",
    "buildTag": "velvet_allure",
    "rarity": "rare",
    "cost": 1,
    "target": "enemy_body",
    "art": "art_allure_bard_lute.webp",
    "desc": "使敵方心防 +4，疊加 2 層【迷情】，並使敵方本回合攻擊 -2。",
    "quote": "「夜風微涼，不如聽完這首曲子，再談那些傷神的事吧。」",
    "source": "class",
    "classes": [
      "bard"
    ],
    "unlockHint": "職業專屬：吟遊詩人",
    "effect": {
      "charmGain": 4,
      "gainAllure": 2,
      "reduceEnemyAtk": 2
    },
    "upgradeDelta": {
      "charmGain": 1,
      "reduceEnemyAtk": 1
    }
  },
  "ch_catfolk_tease": {
    "id": "ch_catfolk_tease",
    "name": "軟語撩心",
    "style": "charm",
    "buildTag": "velvet_allure",
    "rarity": "uncommon",
    "cost": 0,
    "target": "enemy_body",
    "art": "art_allure_catfolk_purr.webp",
    "desc": "0 費撩撥：疊加 2 層【迷情】，使敵方心防 +2，敵本回合攻擊 -1。",
    "quote": "「生這麼大的氣做什麼呀？來，順順毛就不氣囉～」",
    "source": "heritage",
    "races": [
      "catfolk"
    ],
    "unlockHint": "種族底蘊：貓魅族（主角或隨行夥伴）",
    "effect": {
      "gainAllure": 2,
      "charmGain": 2,
      "reduceEnemyAtk": 1
    },
    "upgradeDelta": {
      "charmGain": 1,
      "reduceEnemyAtk": 1
    }
  },
  "ch_linghu_foxfire": {
    "id": "ch_linghu_foxfire",
    "name": "幻尾狐香",
    "style": "charm",
    "buildTag": "velvet_allure",
    "rarity": "rare",
    "cost": 1,
    "target": "enemy_body",
    "art": "art_allure_linghu_foxfire.webp",
    "desc": "使敵方心防 +4 並疊加 2 層【迷情】；若敵心防已過半（≥50%），額外 +3。",
    "quote": "「燈火迷離處，你確定自己心跳加速……只是因為緊張嗎？」",
    "source": "heritage",
    "races": [
      "linghu"
    ],
    "unlockHint": "種族底蘊：靈狐族（主角或隨行夥伴）",
    "effect": {
      "charmGain": 4,
      "gainAllure": 2,
      "charmBonusIfWavering": 3
    },
    "upgradeDelta": {
      "charmGain": 2
    }
  },
  "ch_yulin_siren": {
    "id": "ch_yulin_siren",
    "name": "滄海潮音",
    "style": "charm",
    "buildTag": "velvet_allure",
    "rarity": "rare",
    "cost": 1,
    "target": "enemy_body",
    "art": "art_allure_yulin_pearl.webp",
    "desc": "降低敵本回合攻擊 4 點並疊 2 層【迷情】；若敵已失神（攻≤0），心防額外 +5！",
    "quote": "「聽，潮汐退去之後，連握劍的力氣也會一併融進海風裡。」",
    "source": "heritage",
    "races": [
      "yulin"
    ],
    "unlockHint": "種族底蘊：玉璘族（主角或隨行夥伴）",
    "effect": {
      "reduceEnemyAtk": 4,
      "gainAllure": 2,
      "bonusCharmIfDisarmed": 5
    },
    "upgradeDelta": {
      "reduceEnemyAtk": 1,
      "charmGain": 1
    }
  },
  "ch_spiced_nectar": {
    "id": "ch_spiced_nectar",
    "name": "微醺敬盞",
    "style": "charm",
    "buildTag": "velvet_allure",
    "rarity": "uncommon",
    "cost": 1,
    "target": "self",
    "art": "art_allure_alchemy_wine.webp",
    "desc": "立起【微醺餘香】（每回合初疊 1 迷情、敵心防 +2），並立即疊加 2 層【迷情】。",
    "quote": "「這杯蜜釀只敬知己——抿一口，今夜的鋒芒便都化作酒香吧。」",
    "source": "content",
    "contentUnlock": {
      "kind": "life_skill",
      "key": "alchemy_brewing",
      "min": 40
    },
    "unlockHint": "生活專精：煉金佳釀熟練度達 40",
    "effect": {
      "spawnPlayerArg": "intoxicating_scent",
      "gainAllure": 2
    },
    "upgradeDelta": {
      "charmGain": 2
    }
  },
  "ch_minstrel_ballad": {
    "id": "ch_minstrel_ballad",
    "name": "晚風柔歌",
    "style": "charm",
    "buildTag": "velvet_allure",
    "rarity": "uncommon",
    "cost": 1,
    "target": "enemy_body",
    "art": "art_allure_campfire_song.webp",
    "desc": "降低敵方本回合攻擊力 3 點，使敵方心防 +3，並獲得 2 點冷靜。",
    "quote": "「營火正暖，星河正長，誰忍心在這樣的歌聲裡拔劍相向？」",
    "source": "content",
    "contentUnlock": {
      "kind": "life_skill",
      "key": "camp_minstrel",
      "min": 35
    },
    "unlockHint": "生活專精：營火吟唱熟練度達 35",
    "effect": {
      "reduceEnemyAtk": 3,
      "charmGain": 3,
      "composure": 2
    },
    "upgradeDelta": {
      "charmGain": 1,
      "composure": 1
    }
  },
  "ch_park_veil": {
    "id": "ch_park_veil",
    "name": "半掩羽扇",
    "style": "charm",
    "buildTag": "velvet_allure",
    "rarity": "rare",
    "cost": 2,
    "target": "enemy_body",
    "art": "art_allure_pleasure_fan.webp",
    "desc": "使敵方心防 +5；敵方每有 1 層【迷情】，額外使心防 +2！",
    "quote": "「扇底藏著三分笑意，剩下七分……你猜是真心還是陷阱？」",
    "source": "content",
    "contentUnlock": {
      "kind": "park",
      "min": 1
    },
    "unlockHint": "風月見聞：探索緋夢樂園或禮儀魅惑達 80",
    "effect": {
      "charmGain": 5,
      "perAllureCharmBonus": 2
    },
    "upgradeDelta": {
      "charmGain": 2
    }
  },
  "ch_melt_armor": {
    "id": "ch_melt_armor",
    "name": "乘虛入心",
    "style": "charm",
    "buildTag": "velvet_allure",
    "rarity": "epic",
    "cost": 2,
    "target": "enemy_body",
    "art": "art_allure_disarm_heart.webp",
    "desc": "降低敵本回合攻 3 點、心防 +5，並將敵本回合被降攻擊總值 1:1 轉為額外心防！",
    "quote": "「當你放下戒備與鋒芒的那一刻，這顆心就已經歸我了。」",
    "source": "pool",
    "archetypes": [
      "noble",
      "guard",
      "keeper"
    ],
    "minSocialLv": 55,
    "unlockHint": "舌戰頓悟收錄（社交 Lv.55）",
    "effect": {
      "reduceEnemyAtk": 3,
      "charmGain": 5,
      "convertAtkDropToCharm": 1
    },
    "upgradeDelta": {
      "charmGain": 2,
      "reduceEnemyAtk": 1
    }
  },
  "ch_intimate_vow": {
    "id": "ch_intimate_vow",
    "name": "情深一諾",
    "style": "charm",
    "buildTag": "velvet_allure",
    "rarity": "rare",
    "cost": 1,
    "target": "enemy_body",
    "art": "art_allure_lover_locket.webp",
    "desc": "使敵方心防 +5，疊加 2 層【迷情】，並回復我方 2 點定力。",
    "quote": "「心有所屬之人，眼神裡的溫柔比任何刀劍都更能融化堅冰。」",
    "source": "content",
    "contentUnlock": {
      "kind": "bond",
      "min": 1
    },
    "unlockHint": "羈絆解鎖：擁有摯友、戀人或配偶關係",
    "effect": {
      "charmGain": 5,
      "gainAllure": 2,
      "healSelf": 2
    },
    "upgradeDelta": {
      "charmGain": 2
    }
  },
  "nt_monk_stillwater": {
    "id": "nt_monk_stillwater",
    "name": "禪心止水",
    "style": "neutral",
    "buildTag": "mirror_taichi",
    "rarity": "rare",
    "cost": 1,
    "target": "self",
    "art": "art_taichi_monk_lotus.webp",
    "desc": "立起【靜水蓮心】（冷靜跨回合保留一半），獲得 4 點冷靜與 2 層【反震】。",
    "quote": "「心如止水映清蓮，你來勢再急，也不過是水面一圈漣漪。」",
    "source": "class",
    "classes": [
      "monk"
    ],
    "unlockHint": "職業專屬：武僧",
    "effect": {
      "spawnPlayerArg": "lotus_mirror",
      "composure": 4,
      "gainRetort": 2
    },
    "upgradeDelta": {
      "composure": 2
    }
  },
  "ch_druid_blossom": {
    "id": "ch_druid_blossom",
    "name": "春風化雨",
    "style": "charm",
    "buildTag": "mirror_taichi",
    "rarity": "uncommon",
    "cost": 1,
    "target": "enemy_body",
    "art": "art_taichi_druid_vine.webp",
    "desc": "獲得 5 點冷靜，回復我方 2 點定力，並使敵方心防 +3。",
    "quote": "「再堅硬的凍土，逢著一場春雨，總會悄悄抽出新芽。」",
    "source": "class",
    "classes": [
      "druid"
    ],
    "unlockHint": "職業專屬：德魯伊",
    "effect": {
      "composure": 5,
      "healSelf": 2,
      "charmGain": 3
    },
    "upgradeDelta": {
      "composure": 1,
      "charmGain": 1
    }
  },
  "ch_jewel_glamour": {
    "id": "ch_jewel_glamour",
    "name": "霓裳奪目",
    "style": "charm",
    "buildTag": "mirror_taichi",
    "rarity": "rare",
    "cost": 1,
    "target": "enemy_body",
    "art": "art_taichi_couture_gown.webp",
    "desc": "獲得 5 點冷靜，並按我方當前冷靜值的 50% 推進敵方心防！",
    "quote": "「從容本身就是最耀眼的華服——看呆了嗎？」",
    "source": "content",
    "contentUnlock": {
      "kind": "life_skill",
      "key": "tailoring_jewel",
      "min": 40
    },
    "unlockHint": "生活專精：織造與珠寶熟練度達 40",
    "effect": {
      "composure": 5,
      "composureToCharmRatio": 0.5
    },
    "upgradeDelta": {
      "composure": 2
    }
  },
  "ch_warm_banquet": {
    "id": "ch_warm_banquet",
    "name": "珍饈暖心",
    "style": "charm",
    "buildTag": "mirror_taichi",
    "rarity": "uncommon",
    "cost": 1,
    "target": "enemy_body",
    "art": "art_taichi_feast_dish.webp",
    "desc": "回復我方 3 點定力，降低敵本回合攻 2 點並使敵心防 +4（本局消耗）。",
    "quote": "「有什麼恩怨不能在熱湯與香氣裡先放一放呢？嚐一口吧。」",
    "source": "content",
    "contentUnlock": {
      "kind": "life_skill",
      "key": "cooking",
      "min": 40
    },
    "unlockHint": "生活專精：烹飪熟練度達 40",
    "effect": {
      "healSelf": 3,
      "reduceEnemyAtk": 2,
      "charmGain": 4,
      "exhaust": true
    },
    "upgradeDelta": {
      "charmGain": 2,
      "reduceEnemyAtk": 1
    }
  },
  "ch_gilded_pedestal": {
    "id": "ch_gilded_pedestal",
    "name": "戴上高帽",
    "style": "charm",
    "buildTag": "mirror_taichi",
    "rarity": "common",
    "cost": 1,
    "target": "enemy_body",
    "art": "art_taichi_flattery_crown.webp",
    "desc": "賦予敵方 4 點冷靜，塞入【高帽捧殺】（心防漲幅 +35%），敵心防 +4 並抽 1 牌！",
    "quote": "「像您這樣胸襟廣闊的大人物，想必絕不會同晚輩計較這些小事吧？」",
    "source": "pool",
    "archetypes": [
      "noble",
      "merchant",
      "guard"
    ],
    "minSocialLv": 0,
    "unlockHint": "舌戰頓悟收錄",
    "effect": {
      "grantEnemyComposure": 4,
      "spawnEnemyArg": "sugar_pedestal",
      "charmGain": 4,
      "draw": 1
    },
    "upgradeDelta": {
      "charmGain": 2
    }
  },
  "ch_mirror_sigh": {
    "id": "ch_mirror_sigh",
    "name": "楚楚借力",
    "style": "charm",
    "buildTag": "mirror_taichi",
    "rarity": "uncommon",
    "cost": 1,
    "target": "self",
    "art": "art_taichi_mirror_fan.webp",
    "desc": "獲得 5 點冷靜與 3 層【反震】（敵攻被冷靜擋下時反推其心防與邏輯）！",
    "quote": "「你越是咄咄逼人，旁人看了……便越覺得該疼惜我幾分呢。」",
    "source": "pool",
    "archetypes": [
      "noble",
      "keeper",
      "cleric"
    ],
    "minSocialLv": 25,
    "unlockHint": "舌戰頓悟收錄",
    "effect": {
      "composure": 5,
      "gainRetort": 3
    },
    "upgradeDelta": {
      "composure": 2
    }
  },
  "nt_court_tea": {
    "id": "nt_court_tea",
    "name": "奉茶定心",
    "style": "neutral",
    "buildTag": "mirror_taichi",
    "rarity": "uncommon",
    "cost": 1,
    "target": "self",
    "art": "art_taichi_etiquette_tea.webp",
    "desc": "獲得 6 點冷靜，本回合剩餘冷靜全額保留至下回合，並抽 1 張牌。",
    "quote": "「茶湯未涼，禮數未缺——請慢用，我們有的是時間細談。」",
    "source": "content",
    "contentUnlock": {
      "kind": "life_skill",
      "key": "etiquette_allure",
      "min": 40
    },
    "unlockHint": "生活專精：禮儀與魅惑熟練度達 40",
    "effect": {
      "composure": 6,
      "retainComposure": true,
      "draw": 1
    },
    "upgradeDelta": {
      "composure": 2
    }
  },
  "ch_turn_heart": {
    "id": "ch_turn_heart",
    "name": "捧殺卸甲",
    "style": "charm",
    "buildTag": "mirror_taichi",
    "rarity": "epic",
    "cost": 2,
    "target": "enemy_body",
    "art": "art_taichi_invert_shield.webp",
    "desc": "使敵方心防 +5，並將敵方當前的全部冷靜護盾 100% 反轉為額外心防進度！",
    "quote": "「你引以為傲的矜持與體面，恰恰是讓你無法拒絕我的枷鎖。」",
    "source": "pool",
    "archetypes": [
      "noble",
      "merchant",
      "keeper"
    ],
    "minSocialLv": 60,
    "unlockHint": "舌戰頓悟收錄（社交 Lv.60）",
    "effect": {
      "charmGain": 5,
      "invertEnemyComposureToCharm": true
    },
    "upgradeDelta": {
      "charmGain": 3
    }
  },
  "nt_street_network": {
    "id": "nt_street_network",
    "name": "街坊人脈",
    "style": "neutral",
    "buildTag": "guild_gambit",
    "rarity": "uncommon",
    "cost": 0,
    "target": "self",
    "art": "art_gambit_commoner_gossip.webp",
    "desc": "0 費市井消息網：獲得 2 枚【籌碼】，並抽 1 張牌。",
    "quote": "「這條街上誰家進了幾桶酒、誰欠了誰的帳，問問街坊便一清二楚。」",
    "source": "class",
    "classes": [
      "noncombatant"
    ],
    "unlockHint": "職業專屬：市井布衣（或市井世故 Lv.25）",
    "effect": {
      "gainChips": 2,
      "draw": 1
    },
    "upgradeDelta": {
      "composure": 2
    }
  },
  "nt_silver_abacus": {
    "id": "nt_silver_abacus",
    "name": "銀鱗珠算",
    "style": "neutral",
    "buildTag": "guild_gambit",
    "rarity": "rare",
    "cost": 1,
    "target": "self",
    "art": "art_gambit_gold_abacus.webp",
    "desc": "立起【銀鱗算陣】（每回合初獲 1【籌碼】與 2 冷靜），並立即獲 2 枚【籌碼】。",
    "quote": "「算盤珠子一響，誰賺誰賠、誰急誰穩，帳面上早就寫得明明白白。」",
    "source": "content",
    "contentUnlock": {
      "kind": "life_skill",
      "key": "trading",
      "min": 40
    },
    "unlockHint": "生活專精：經商熟練度達 40",
    "effect": {
      "spawnPlayerArg": "silver_abacus_stance",
      "gainChips": 2
    },
    "upgradeDelta": {
      "composure": 2
    }
  },
  "nt_manor_invitation": {
    "id": "nt_manor_invitation",
    "name": "莊園請柬",
    "style": "neutral",
    "buildTag": "guild_gambit",
    "rarity": "epic",
    "cost": 1,
    "target": "self",
    "art": "art_gambit_manor_key.webp",
    "desc": "立起【莊園議席】（抽牌+1、每輪獲 1 籌碼與 2 冷靜），並獲 3 點冷靜（本局消耗）。",
    "quote": "「這裡太吵雜了——不如移步寒舍的花廳，喝杯莊園新茗再慢慢細談？」",
    "source": "content",
    "contentUnlock": {
      "kind": "manor",
      "min": 1
    },
    "unlockHint": "領主特權：購置任意城市貴族莊園解鎖",
    "effect": {
      "spawnPlayerArg": "grand_salon_stance",
      "composure": 3,
      "exhaust": true
    },
    "upgradeDelta": {
      "composure": 2
    }
  },
  "nt_guild_backing": {
    "id": "nt_guild_backing",
    "name": "公會背書",
    "style": "neutral",
    "buildTag": "guild_gambit",
    "rarity": "uncommon",
    "cost": 1,
    "target": "self",
    "art": "art_gambit_guild_crest.webp",
    "desc": "亮出公會徽記：獲得 4 點冷靜、1 枚【籌碼】，並抽 1 張牌。",
    "quote": "「秘銀徽章在此，冒險者公會擔保的信譽，總比空口白牙更有份量吧？」",
    "source": "content",
    "contentUnlock": {
      "kind": "faction_rep",
      "key": "guild",
      "min": 25
    },
    "unlockHint": "公會資歷：冒險者公會聲望／功績達 25",
    "effect": {
      "composure": 4,
      "gainChips": 1,
      "draw": 1
    },
    "upgradeDelta": {
      "composure": 2
    }
  },
  "nt_ace_up_sleeve": {
    "id": "nt_ace_up_sleeve",
    "name": "袖裡乾坤",
    "style": "neutral",
    "buildTag": "guild_gambit",
    "rarity": "uncommon",
    "cost": 1,
    "target": "self",
    "art": "art_gambit_tutor_compass.webp",
    "desc": "從抽牌堆檢索 1 張攻勢牌入手且本回合費用 -1，並獲得 1 枚【籌碼】。",
    "quote": "「別急著下定論，我袖子裡還藏著一張專門為你準備的王牌呢。」",
    "source": "pool",
    "unlockHint": "舌戰頓悟收錄",
    "archetypes": [
      "merchant",
      "keeper",
      "noble"
    ],
    "minSocialLv": 25,
    "effect": {
      "tutorStyle": "any",
      "discountTutored": 1,
      "gainChips": 1
    },
    "upgradeDelta": {
      "composure": 2
    }
  },
  "nt_rapid_cadence": {
    "id": "nt_rapid_cadence",
    "name": "連珠妙語",
    "style": "neutral",
    "buildTag": "guild_gambit",
    "rarity": "common",
    "cost": 0,
    "target": "self",
    "art": "art_gambit_combo_hourglass.webp",
    "desc": "獲 1 枚【籌碼】；【連珠】（本回合已出≥3牌）額外抽 1 牌並獲 1 費（本局消耗）。",
    "quote": "「話匣子一旦打開，節奏可就全歸我說了算——接著聽下一句！」",
    "source": "pool",
    "unlockHint": "舌戰頓悟收錄",
    "archetypes": [
      "merchant",
      "keeper",
      "thug"
    ],
    "minSocialLv": 0,
    "effect": {
      "gainChips": 1,
      "comboMinCards": 3,
      "comboBonusDraw": 1,
      "comboBonusAp": 1,
      "exhaust": true
    },
    "upgradeDelta": {
      "composure": 2
    }
  },
  "nt_double_echo": {
    "id": "nt_double_echo",
    "name": "一唱一和",
    "style": "neutral",
    "buildTag": "guild_gambit",
    "rarity": "rare",
    "cost": 1,
    "target": "self",
    "art": "art_gambit_echo_bell.webp",
    "desc": "獲得 2 點冷靜，使本回合打出的下一張非消耗牌雙倍觸發（本局消耗）。",
    "quote": "「好話不妨說兩遍，前一句敲醒你的耳朵，後一句敲進你的心坎裡！」",
    "source": "pool",
    "unlockHint": "舌戰頓悟收錄",
    "archetypes": [
      "merchant",
      "noble",
      "keeper"
    ],
    "minSocialLv": 45,
    "effect": {
      "composure": 2,
      "echoNext": 1,
      "exhaust": true
    },
    "upgradeDelta": {
      "composure": 2
    }
  },
  "nt_all_in_chips": {
    "id": "nt_all_in_chips",
    "name": "籌碼買通",
    "style": "neutral",
    "buildTag": "guild_gambit",
    "rarity": "epic",
    "cost": 1,
    "target": "enemy_body",
    "art": "art_gambit_wager_chest.webp",
    "desc": "消耗全部【籌碼】：每 2 枚獲 1 費，每枚使敵心防 +2 或邏輯 -2，並抽 1 牌。",
    "quote": "「價碼我全推到桌心了——這世上沒有談不攏的買賣，只有不夠厚的籌碼！」",
    "source": "pool",
    "unlockHint": "舌戰頓悟收錄",
    "archetypes": [
      "merchant",
      "noble",
      "keeper"
    ],
    "minSocialLv": 60,
    "effect": {
      "consumeChipsForAp": true,
      "perChipBonusDmg": 2,
      "draw": 1
    },
    "upgradeDelta": {
      "composure": 2
    }
  },
  "lg_cleric_judgment": {
    "id": "lg_cleric_judgment",
    "name": "慈悲與戒律",
    "style": "logic",
    "buildTag": "carrot_stick",
    "rarity": "rare",
    "cost": 1,
    "target": "enemy_or_arg",
    "art": "art_cs_cleric_scales.webp",
    "desc": "造成 3 點邏輯傷、使敵心防 +3 並獲 3 冷靜；本回合若出過他系牌，敵心防再 +3。",
    "quote": "「聖典左手捧著寬恕的白百合，右手握著懲戒的烈焰——你要選哪一邊？」",
    "source": "class",
    "classes": [
      "cleric"
    ],
    "unlockHint": "職業專屬：牧師",
    "effect": {
      "logicDmg": 3,
      "charmGain": 3,
      "composure": 3,
      "dualStyleReq": "any_other",
      "dualStyleCharmGain": 3
    },
    "upgradeDelta": {
      "logicDmg": 1,
      "charmGain": 1
    }
  },
  "nt_human_statecraft": {
    "id": "nt_human_statecraft",
    "name": "縱橫折衝",
    "style": "neutral",
    "buildTag": "carrot_stick",
    "rarity": "uncommon",
    "cost": 1,
    "target": "self",
    "art": "art_cs_human_diplomat.webp",
    "desc": "立起【恩威大勢】（雙系出牌獲 2 冷靜，回合末敵心防 +2、威懾 -2），並獲 3 點冷靜。",
    "quote": "「橄欖枝與短劍同置於案，這便是人類諸國屹立千年的折衝之道。」",
    "source": "heritage",
    "races": [
      "human"
    ],
    "unlockHint": "種族底蘊：人類（主角或隨行夥伴）",
    "effect": {
      "spawnPlayerArg": "velvet_gauntlet_stance",
      "composure": 3
    },
    "upgradeDelta": {
      "composure": 2
    }
  },
  "lg_yanhua_stratagem": {
    "id": "lg_yanhua_stratagem",
    "name": "合縱連橫策",
    "style": "logic",
    "buildTag": "carrot_stick",
    "rarity": "rare",
    "cost": 1,
    "target": "self",
    "art": "art_cs_yanhua_scroll.webp",
    "desc": "立起【縱橫連橫】（每回合開始扣敵邏輯 2 點、威懾 2 點），並抽 1 張牌。",
    "quote": "「遠交近攻，一縱一橫——待大勢織就，你連退路都無處可尋。」",
    "source": "content",
    "contentUnlock": {
      "kind": "faction_rep",
      "key": "yanhua",
      "min": 15
    },
    "unlockHint": "東方見聞：燕華地區聲望達 15 或造訪燕華",
    "effect": {
      "spawnPlayerArg": "yanhua_axis",
      "draw": 1
    },
    "upgradeDelta": {
      "composure": 2
    }
  },
  "in_velvet_iron_fist": {
    "id": "in_velvet_iron_fist",
    "name": "絲絨鐵腕",
    "style": "intimidate",
    "buildTag": "carrot_stick",
    "rarity": "rare",
    "cost": 1,
    "target": "enemy_body",
    "art": "art_cs_baron_glove.webp",
    "desc": "對威懾造成 5 點傷害；若本回合已打過魅惑牌，額外使敵心防 +5 並返還 1 費。",
    "quote": "「絲絨手套是給懂禮數的朋友握的；至於裡頭的鐵爪，希望你用不著領教。」",
    "source": "content",
    "contentUnlock": {
      "kind": "nobility",
      "key": "baron",
      "min": 2
    },
    "unlockHint": "王國封爵：受封男爵及以上爵位解鎖",
    "effect": {
      "intimidateDmg": 5,
      "dominanceScale": 1,
      "dualStyleReq": "charm",
      "dualStyleCharmGain": 5,
      "dualStyleGainAp": 1
    },
    "upgradeDelta": {
      "intimidateDmg": 2
    }
  },
  "ch_poison_or_wine": {
    "id": "ch_poison_or_wine",
    "name": "敬酒與罰酒",
    "style": "charm",
    "buildTag": "carrot_stick",
    "rarity": "rare",
    "cost": 1,
    "target": "enemy_body",
    "art": "art_cs_viscount_toast.webp",
    "desc": "使敵心防 +4、敵攻 -2 並抽 1 牌；若本回合已出過威懾牌，額外扣敵威懾 5 點。",
    "quote": "「面前這兩杯，一杯是交朋友的琥珀佳釀，另一杯嘛……勸你別好奇它的滋味。」",
    "source": "content",
    "contentUnlock": {
      "kind": "nobility",
      "key": "viscount",
      "min": 3
    },
    "unlockHint": "王國封爵：受封子爵及以上爵位解鎖",
    "effect": {
      "charmGain": 4,
      "reduceEnemyAtk": 2,
      "draw": 1,
      "dualStyleReq": "intimidate",
      "dualStyleIntimidateDmg": 5
    },
    "upgradeDelta": {
      "charmGain": 1,
      "reduceEnemyAtk": 1
    }
  },
  "lg_righteous_wrath": {
    "id": "lg_righteous_wrath",
    "name": "理直氣壯",
    "style": "logic",
    "buildTag": "carrot_stick",
    "rarity": "uncommon",
    "cost": 1,
    "target": "enemy_or_arg",
    "art": "art_cs_logic_fury.webp",
    "desc": "造成 4 點邏輯傷（對論點 +3 破壞）；若本回合已出過威懾牌，額外扣敵威懾 4 點。",
    "quote": "「理字站在我這邊，嗓門自然比你響亮——你心虛什麼！」",
    "source": "pool",
    "unlockHint": "舌戰頓悟收錄",
    "archetypes": [
      "guard",
      "cleric",
      "noble"
    ],
    "minSocialLv": 25,
    "effect": {
      "logicDmg": 4,
      "argDmg": 3,
      "dualStyleReq": "intimidate",
      "dualStyleIntimidateDmg": 4
    },
    "upgradeDelta": {
      "logicDmg": 1,
      "argDmg": 1
    }
  },
  "nt_grand_checkmate": {
    "id": "nt_grand_checkmate",
    "name": "王庭死局",
    "style": "neutral",
    "buildTag": "carrot_stick",
    "rarity": "epic",
    "cost": 2,
    "target": "enemy_body",
    "art": "art_cs_earl_chess.webp",
    "desc": "無懼禁手：對敵邏輯與威懾各造成 5 點傷害、使心防 +5，並獲得 4 點冷靜。",
    "quote": "「法理、威權、人情三路皆已封死——棋盤之上，閣下已經無子可落了。」",
    "source": "content",
    "contentUnlock": {
      "kind": "nobility",
      "key": "earl",
      "min": 4
    },
    "unlockHint": "王國封爵：受封伯爵／公爵解鎖",
    "effect": {
      "logicDmg": 5,
      "intimidateDmg": 5,
      "charmGain": 5,
      "composure": 4
    },
    "upgradeDelta": {
      "logicDmg": 1,
      "intimidateDmg": 1,
      "charmGain": 1,
      "composure": 1
    }
  },
  "nt_tri_harmony": {
    "id": "nt_tri_harmony",
    "name": "縱橫捭闔",
    "style": "neutral",
    "buildTag": "carrot_stick",
    "rarity": "epic",
    "cost": 1,
    "target": "enemy_body",
    "art": "art_cs_tri_symphony.webp",
    "desc": "抽 1 牌並獲 3 冷靜；本回合若出過他系牌，返還 1 費且敵邏輯/威懾 -4、心防 +4。",
    "quote": "「剛柔相濟，奇正相生——三寸舌鋒所向，天下大勢皆在掌中流轉！」",
    "source": "pool",
    "unlockHint": "舌戰頓悟收錄",
    "archetypes": [
      "noble",
      "cleric",
      "keeper"
    ],
    "minSocialLv": 65,
    "effect": {
      "draw": 1,
      "composure": 3,
      "dualStyleReq": "any_other",
      "dualStyleLogicDmg": 4,
      "dualStyleIntimidateDmg": 4,
      "dualStyleCharmGain": 4,
      "dualStyleGainAp": 1
    },
    "upgradeDelta": {
      "composure": 2
    }
  },
  "tmp_sweet_vow": {
    "id": "tmp_sweet_vow",
    "name": "靈犀幫腔",
    "style": "charm",
    "buildTag": "velvet_allure",
    "rarity": "rare",
    "cost": 0,
    "target": "enemy_body",
    "art": "art_tmp_lover_rose.webp",
    "desc": "0 費知己助陣：使敵心防 +4、疊加 2 層【迷情】，並降低敵攻 2 點（本局消耗）。",
    "quote": "「有我在身旁，誰也別想為難你——這位朋友，不妨賣我們一個面子如何？」",
    "source": "temp",
    "unlockHint": "局內動態：摯友／戀人／配偶同行時自動洗入牌庫",
    "effect": {
      "charmGain": 4,
      "gainAllure": 2,
      "reduceEnemyAtk": 2,
      "exhaust": true
    }
  },
  "tmp_manor_deed": {
    "id": "tmp_manor_deed",
    "name": "莊園地契",
    "style": "neutral",
    "buildTag": "guild_gambit",
    "rarity": "epic",
    "cost": 0,
    "target": "self",
    "art": "art_tmp_manor_banner.webp",
    "desc": "0 費莊園主排場：獲得 2 枚【籌碼】、4 點冷靜，並抽 1 張牌（本局消耗）。",
    "quote": "「在本城的地界上談事，我這座莊園的名號，多少還是有幾分薄面的。」",
    "source": "temp",
    "unlockHint": "局內動態：在本城擁有貴族莊園時自動洗入牌庫",
    "effect": {
      "gainChips": 2,
      "composure": 4,
      "draw": 1,
      "exhaust": true
    }
  }
}

/** 依升階等級（0 | 1 | 2）計算卡牌最終實際數值（保守克制成長） */
export function resolveCardStats(cardId: string, upgradeLevel = 0): {
  def: DebateCardDef
  level: number
  displayName: string
  cost: number
  effect: DebateCardEffect
} {
  const def = DEBATE_CARDS[cardId] ?? DEBATE_CARDS.lg_reason!
  const lv = Math.max(0, Math.min(2, Math.floor(upgradeLevel)))
  const d = def.upgradeDelta
  const effect: DebateCardEffect = { ...def.effect }
  let cost = def.cost
  if (lv > 0 && d) {
    if (d.costDelta) cost = Math.max(0, cost + d.costDelta * lv)
    if (d.logicDmg) effect.logicDmg = (effect.logicDmg ?? 0) + d.logicDmg * lv
    if (d.intimidateDmg) effect.intimidateDmg = (effect.intimidateDmg ?? 0) + d.intimidateDmg * lv
    if (d.charmGain) effect.charmGain = (effect.charmGain ?? 0) + d.charmGain * lv
    if (d.argDmg) effect.argDmg = (effect.argDmg ?? 0) + d.argDmg * lv
    if (d.composure) effect.composure = (effect.composure ?? 0) + d.composure * lv
    if (d.reduceEnemyAtk) effect.reduceEnemyAtk = (effect.reduceEnemyAtk ?? 0) + d.reduceEnemyAtk * lv
    if (d.gainDominance) effect.gainDominance = (effect.gainDominance ?? 0) + d.gainDominance * lv
    if (d.draw) effect.draw = (effect.draw ?? 0) + d.draw * lv
  }
  const suffix = lv === 2 ? '++' : lv === 1 ? '+' : ''
  return {
    def,
    level: lv,
    displayName: `${def.name}${suffix}`,
    cost,
    effect,
  }
}

/** 開局通用初始底牌（確保 1 級即可完整體驗三系與防禦，共 12 張精煉起手牌組） */
export const STARTER_DEBATE_DECK: string[] = [
  'lg_reason',
  'lg_reason',
  'lg_nitpick_break',
  'lg_iron_proof',
  'in_glare',
  'in_glare',
  'in_slam_table',
  'ch_warm_smile',
  'ch_soft_tone',
  'nt_breathe',
  'nt_deflect',
  'nt_pivot',
]

/** 依卡牌效果產出《殺戮尖塔》風格的卡面類別（攻勢／立論／技藝／干擾）與卡面大圖徽 */
export function debateCardMeta(def: DebateCardDef): {
  icon: string
  typeLabel: '攻勢' | '技藝' | '立論' | '干擾'
  buildLabel?: string
} {
  const bMeta = def.buildTag ? DEBATE_BUILD_META[def.buildTag] : undefined
  const buildLabel = bMeta ? `${bMeta.icon}${bMeta.short}` : undefined
  if (def.source === 'junk') return { icon: '🌫️', typeLabel: '干擾', buildLabel }
  if (def.effect.spawnPlayerArg) {
    if (def.style === 'logic') return { icon: bMeta?.icon ?? '📜', typeLabel: '立論', buildLabel }
    if (def.style === 'intimidate') return { icon: bMeta?.icon ?? '🚩', typeLabel: '立論', buildLabel }
    if (def.style === 'charm') return { icon: bMeta?.icon ?? '🌹', typeLabel: '立論', buildLabel }
    return { icon: bMeta?.icon ?? '🏛️', typeLabel: '立論', buildLabel }
  }
  const hasOffense = Boolean(
    def.effect.logicDmg || def.effect.intimidateDmg || def.effect.charmGain || def.effect.argDmg
      || def.effect.spawnEnemyArg || def.effect.detonateAllFlaws || def.effect.consumeCluesPiercingLogic
      || def.effect.invertEnemyComposureToCharm || def.effect.perChipBonusDmg || def.effect.dualStyleLogicDmg
      || def.effect.dualStyleIntimidateDmg || def.effect.dualStyleCharmGain,
  )
  if (hasOffense) {
    if (def.style === 'logic') return { icon: def.effect.detonateAllFlaws ? '💣' : (def.effect.gainClues || def.effect.consumeCluesPiercingLogic ? '🔎' : '📘'), typeLabel: '攻勢', buildLabel }
    if (def.style === 'intimidate') return { icon: def.effect.selfResolveCost || def.effect.gritThresholdPct ? '🩸' : (def.effect.shatterShield ? '💥' : '🔥'), typeLabel: '攻勢', buildLabel }
    if (def.style === 'charm') return { icon: def.effect.invertEnemyComposureToCharm ? '🌹' : '💖', typeLabel: '攻勢', buildLabel }
    return { icon: bMeta?.icon ?? '⚡', typeLabel: '攻勢', buildLabel }
  }
  if (def.effect.gainRetort || def.effect.composure) return { icon: def.effect.gainRetort ? '🌹' : '🛡️', typeLabel: '技藝', buildLabel }
  if (def.effect.echoNext || def.effect.gainChips || def.effect.draw || def.effect.gainAp) return { icon: bMeta?.icon ?? '✨', typeLabel: '技藝', buildLabel }
  if (def.effect.healSelf) return { icon: '🌿', typeLabel: '技藝', buildLabel }
  return { icon: '⚖️', typeLabel: '技藝', buildLabel }
}

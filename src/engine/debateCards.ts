// 嘴炮系統（爐火舌戰）基礎卡池與外圍論點庫：
// - 三系定位鮮明且數值保守克制：
//   1. 邏輯（logic / 藍）：低費高頻、破壞敵方論點、給自身疊論點與持續傷害 → 打空敵方邏輯條
//   2. 威懾（intimidate / 紅）：高直傷、疊氣勢、暴力碎盾 → 速推打空敵方威懾條
//   3. 魅惑（charm / 粉）：不拆敵方論點，靠降敵攻＋自掛論點穩健蓄滿敵方心防條 → 打滿心防條
//   4. 通用（neutral / 灰）：冷靜護盾、過牌回費、保護論點與淨化
// - 所有永久卡牌最高升至 +2 階（upgradeLevel: 0 | 1 | 2），每階克制增強不膨脹。

export type DebateStyle = 'logic' | 'intimidate' | 'charm' | 'neutral'
export type DebateAttackStyle = 'logic' | 'intimidate' | 'charm'
export type DebateCardRarity = 'common' | 'uncommon' | 'rare' | 'epic'
export type DebateTargetMode = 'enemy_or_arg' | 'enemy_body' | 'enemy_arg' | 'self_or_arg' | 'self'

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
  /** 存在時：敵方主體受邏輯／威懾傷倍率（如 0.6 表示減傷 40%） */
  bodyDmgMult?: number
  /** 存在時：敵方心防漲幅倍率（如 0.6 表示抗魅惑 40%；1.3 表示虛榮心易魅惑） */
  charmGainMult?: number
  /** 回合開始觸發 */
  onTurnStart?: {
    damageOpponentCore?: number
    damageEnemyLogic?: number
    damageEnemyIntimidate?: number
    addEnemyCharm?: number
    gainComposure?: number
    selfCoreDmg?: number
  }
  /** 回合結束觸發 */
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
  }
  /** 被擊碎時觸發（破綻／陷阱論點核心） */
  onBreak?: {
    damageEnemyLogic?: number
    damageEnemyIntimidate?: number
    addEnemyCharm?: number
    drawCards?: number
    gainAp?: number
  }
  /** 持續光環修正 */
  aura?: {
    firstCardCostPlus?: number
    drawDelta?: number
    enemyAtkDelta?: number
    punishRedCardSelfDmg?: number
    onBreakEnemyArgDraw?: number
    onBreakEnemyArgComposure?: number
    onPlayCharmReduceEnemyAtk?: number
    onPlayLogicBonusArgDmg?: number
  }
}

export interface DebateCardEffect {
  /** 對敵方邏輯條直接傷害（邏輯系／破甲） */
  logicDmg?: number
  /** 對敵方威懾條直接傷害（威懾系速推） */
  intimidateDmg?: number
  /** 增加敵方心防／魅惑條進度（打滿制勝） */
  charmGain?: number
  /** 額外對外圍論點的破壞傷害（邏輯系低費拆場核心） */
  argDmg?: number
  /** 是否額外擊碎敵方全部冷靜護盾 */
  shatterShield?: boolean
  /** 威懾【氣勢】加成倍率（預設威懾牌為 1，核心大招可 1.5~2） */
  dominanceScale?: number
  /** 獲得【氣勢】層數 */
  gainDominance?: number
  /** 降低敵方本回合攻擊力（魅惑流核心防禦） */
  reduceEnemyAtk?: number
  /** 為目標（我方主體或指定論點）增加冷靜護盾 */
  composure?: number
  /** 回復我方少量定力（嚴格保守，通常 2~3） */
  healSelf?: number
  /** 抽牌張數 */
  draw?: number
  /** 獲得行動力（費用） */
  gainAp?: number
  /** 我方場上立起一個論點 */
  spawnPlayerArg?: string
  /** 給敵方場上塞入一個破綻／負面論點 */
  spawnEnemyArg?: string
  /** 若擊碎敵方論點，額外返還行動力或抽牌 */
  onKillArgGainAp?: number
  onKillArgDraw?: number
  /** 心防 ≥50% 時額外追加的魅惑漲幅 */
  charmBonusIfWavering?: number
  /** 清除我方 1 個負面論點 */
  cleanseSelfDebuff?: boolean
  /** 若為一次性／消耗牌（如廢牌、把柄牌、幫腔牌），打出後本局移除 */
  exhaust?: boolean
}

export interface DebateCardDef {
  id: string
  name: string
  style: DebateStyle
  rarity: DebateCardRarity
  cost: number
  target: DebateTargetMode
  desc: string
  quote: string
  effect: DebateCardEffect
  /** 每升 1 階（最高 +2 階）的保守增量 */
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
  /** 可從哪些渠道獲得（starter=開局通用、class=職業、pool=戰後頓悟/商店、temp=局內臨時） */
  source: 'starter' | 'class' | 'pool' | 'temp' | 'junk'
  /** 若 source === 'class'，限定職業列表 */
  classes?: string[]
  /** 若 source === 'pool'，推薦出現於哪些對手原型或生活技能 */
  archetypes?: string[]
  /** 最低社交／交易熟練度建議門檻（0 表示初階即可頓悟） */
  minSocialLv?: number
}

/** 22 種差異化外圍論點庫（配合雙方各 5 槽位，覆蓋 6 大類） */
export const DEBATE_ARGUMENTS: Record<string, DebateArgumentDef> = {
  // ---- 1. 護主／擋槍／抗性 ----
  family_prestige: {
    id: 'family_prestige', name: '搬出家世', category: 'shield', icon: '👑', side: 'enemy', baseHp: 6,
    desc: '存在時，敵方主體受到的邏輯與威懾傷害 -35%。',
    bodyDmgMult: 0.65,
  },
  law_backing: {
    id: 'law_backing', name: '王法在側', category: 'shield', icon: '⚖️', side: 'enemy', baseHp: 6,
    desc: '存在時，敵方主體受到的邏輯與威懾傷害 -30%，回合結束敵方獲得 2 點冷靜。',
    bodyDmgMult: 0.7,
    onTurnEnd: { gainComposure: 2 },
  },
  official_aura: {
    id: 'official_aura', name: '官威壓人', category: 'shield', icon: '🛡️', side: 'enemy', baseHp: 5,
    desc: '每回合結束，為敵方主體提供 4 點冷靜護盾。',
    onTurnEnd: { gainComposure: 4 },
  },
  pure_mind: {
    id: 'pure_mind', name: '清心戒備', category: 'shield', icon: '✝️', side: 'enemy', baseHp: 5,
    desc: '存在時，敵方心防條（魅惑）漲幅 -40%。',
    charmGainMult: 0.6,
  },
  iron_lips: {
    id: 'iron_lips', name: '口風如鐵', category: 'shield', icon: '🔒', side: 'enemy', baseHp: 6,
    desc: '每回合結束敵方獲得 3 點冷靜，且心防漲幅 -25%。',
    charmGainMult: 0.75,
    onTurnEnd: { gainComposure: 3 },
  },
  noble_rank_t2: {
    id: 'noble_rank_t2', name: '地方爵威', category: 'shield', icon: '⚜️', side: 'enemy', baseHp: 6,
    desc: '男爵／騎士威儀：敵方主體受邏輯／威懾傷 -25%，每回合獲得 2 點冷靜。',
    bodyDmgMult: 0.75,
    onTurnEnd: { gainComposure: 2 },
  },
  noble_rank_t3: {
    id: 'noble_rank_t3', name: '宮廷威儀', category: 'shield', icon: '🏰', side: 'enemy', baseHp: 7,
    desc: '子爵／伯爵威壓：每回合獲得 3 點冷靜，且我方每回合首張牌費用 +1。',
    onTurnEnd: { gainComposure: 3 },
    aura: { firstCardCostPlus: 1 },
  },
  noble_rank_t4: {
    id: 'noble_rank_t4', name: '權傾朝野', category: 'shield', icon: '👑', side: 'enemy', baseHp: 8,
    desc: '侯爵／公爵／王族氣場：敵方主體減傷 30%，每回合壓迫我方 2 點定力並獲 3 冷靜。',
    bodyDmgMult: 0.7,
    onTurnEnd: { damageOpponentCore: 2, gainComposure: 3 },
  },

  // ---- 2. 持續壓迫 ----
  overbearing: {
    id: 'overbearing', name: '盛氣凌人', category: 'pressure', icon: '💢', side: 'enemy', baseHp: 4,
    desc: '每回合結束，對我方定力造成 3 點壓迫傷害。',
    onTurnEnd: { damageOpponentCore: 3 },
  },
  rapid_scold: {
    id: 'rapid_scold', name: '連珠炮轟', category: 'pressure', icon: '🗣️', side: 'enemy', baseHp: 5,
    desc: '每回合結束，連續對我方定力造成 4 點傷害。',
    onTurnEnd: { damageOpponentCore: 4 },
  },
  moral_shackle: {
    id: 'moral_shackle', name: '道德綁架', category: 'pressure', icon: '📜', side: 'enemy', baseHp: 5,
    desc: '每回合結束對我方造成 2 傷；我方每打 1 張威懾紅卡自損 2 點定力。',
    onTurnEnd: { damageOpponentCore: 2 },
    aura: { punishRedCardSelfDmg: 2 },
  },

  // ---- 3. 干擾／控制 ----
  nitpick: {
    id: 'nitpick', name: '挑刺打斷', category: 'disrupt', icon: '✋', side: 'enemy', baseHp: 4,
    desc: '存在時，我方每回合打出的第 1 張牌費用 +1。',
    aura: { firstCardCostPlus: 1 },
  },
  muddy_water: {
    id: 'muddy_water', name: '胡攪蠻纏', category: 'disrupt', icon: '🌀', side: 'enemy', baseHp: 4,
    desc: '每回合結束，往我方棄牌堆塞入 1 張 1 費廢牌「聽不清」。',
    onTurnEnd: { injectJunk: 1 },
  },
  humble_origin_debuff: {
    id: 'humble_origin_debuff', name: '人微言輕', category: 'disrupt', icon: '⬇️', side: 'player', baseHp: 4,
    desc: '開局大劣勢：每回合抽牌 -1，且每回合結束自損 2 點定力（可被淨化牌移除）。',
    aura: { drawDelta: -1 },
    onTurnEnd: { selfCoreDmg: 2 },
  },
  weak_footing_debuff: {
    id: 'weak_footing_debuff', name: '底氣不足', category: 'disrupt', icon: '↘️', side: 'player', baseHp: 3,
    desc: '開局小劣勢：存在時每回合結束自損 1 點定力（可被淨化牌移除）。',
    onTurnEnd: { selfCoreDmg: 1 },
  },

  // ---- 4. 成長／回復 ----
  rising_temper: {
    id: 'rising_temper', name: '越辯越勇', category: 'sustain', icon: '🔥', side: 'enemy', baseHp: 5,
    desc: '每回合結束，敵方所有攻擊行動永久 +1 傷害。',
    onTurnEnd: { enemyAtkPermUp: 1 },
  },
  regroup_poise: {
    id: 'regroup_poise', name: '重整旗鼓', category: 'sustain', icon: '💚', side: 'enemy', baseHp: 5,
    desc: '每回合結束，回復敵方邏輯 2 點與威懾 2 點。',
    onTurnEnd: { healEnemyLogic: 2, healEnemyIntimidate: 2 },
  },
  feign_calm: {
    id: 'feign_calm', name: '故作鎮定', category: 'sustain', icon: '🧊', side: 'enemy', baseHp: 4,
    desc: '每回合結束，壓低敵方心防（魅惑）進度 3 點。',
    onTurnEnd: { reduceEnemyCharm: 3 },
  },

  // ---- 5. 破綻／陷阱 ----
  logic_flaw: {
    id: 'logic_flaw', name: '邏輯漏洞', category: 'flaw', icon: '🕳️', side: 'enemy', baseHp: 3,
    desc: '破綻論點：被擊碎時直接對敵方邏輯條造成 5 點穿甲傷並抽 1 張牌！',
    onBreak: { damageEnemyLogic: 5, drawCards: 1 },
  },
  bluster_flaw: {
    id: 'bluster_flaw', name: '虛張聲勢', category: 'flaw', icon: '💥', side: 'enemy', baseHp: 4,
    desc: '破綻論點：被擊碎時直接對敵方威懾條造成 5 點傷害！',
    onBreak: { damageEnemyIntimidate: 5 },
  },
  guilty_conscience: {
    id: 'guilty_conscience', name: '心虛理虧', category: 'flaw', icon: '💦', side: 'enemy', baseHp: 5,
    desc: '弱點論點：存在時敵方攻擊 -2，且每回合結束自損 2 點威懾。',
    aura: { enemyAtkDelta: -2 },
    onTurnEnd: { damageEnemyIntimidate: 2 },
  },
  vanity_flaw: {
    id: 'vanity_flaw', name: '虛榮愛聽好話', category: 'flaw', icon: '✨', side: 'enemy', baseHp: 6,
    desc: '貴族破綻：存在時敵方心防（魅惑）漲幅 +30%！',
    charmGainMult: 1.3,
  },

  // ---- 6. 我方立論／增益（邏輯＆魅惑核心鋪場） ----
  iron_proof: {
    id: 'iron_proof', name: '鐵證如山', category: 'stance', icon: '📘', side: 'player', baseHp: 5,
    desc: '我方邏輯論點：每回合結束對敵方邏輯條造成 3 點持續傷害。',
    onTurnEnd: { damageEnemyLogic: 3 },
  },
  relentless_logic: {
    id: 'relentless_logic', name: '步步緊逼', category: 'stance', icon: '🔎', side: 'player', baseHp: 5,
    desc: '我方邏輯論點：每當我方擊碎 1 個敵方論點，抽 1 張牌並獲得 2 點冷靜。',
    aura: { onBreakEnemyArgDraw: 1, onBreakEnemyArgComposure: 2 },
  },
  sharp_rebuttal: {
    id: 'sharp_rebuttal', name: '字字珠璣', category: 'stance', icon: '✒️', side: 'player', baseHp: 4,
    desc: '我方邏輯論點：所有邏輯牌對外圍論點傷害 +2，回合結束扣敵邏輯 2 點。',
    aura: { onPlayLogicBonusArgDmg: 2 },
    onTurnEnd: { damageEnemyLogic: 2 },
  },
  lingering_charm: {
    id: 'lingering_charm', name: '牽腸掛肚', category: 'stance', icon: '💖', side: 'player', baseHp: 5,
    desc: '我方魅惑論點：每回合開始使敵方心防條 +3。',
    onTurnStart: { addEnemyCharm: 3 },
  },
  sweet_whisper_aura: {
    id: 'sweet_whisper_aura', name: '柔情蜜意', category: 'stance', icon: '🌹', side: 'player', baseHp: 5,
    desc: '我方魅惑論點：我方每打 1 張魅惑粉卡，額外降低敵方本回合攻擊力 1 點，回合末心防 +2。',
    aura: { onPlayCharmReduceEnemyAtk: 1 },
    onTurnEnd: { addEnemyCharm: 2 },
  },
  dazzling_smile: {
    id: 'dazzling_smile', name: '顧盼生姿', category: 'stance', icon: '🌸', side: 'player', baseHp: 4,
    desc: '我方魅惑論點：存在時敵方攻擊 -2，每回合開始我方獲得 2 點冷靜。',
    aura: { enemyAtkDelta: -2 },
    onTurnStart: { gainComposure: 2 },
  },
  righteous_edge: {
    id: 'righteous_edge', name: '占理三分', category: 'stance', icon: '⬆️', side: 'player', baseHp: 5,
    desc: '開局優勢：每回合抽牌 +1，每回合開始獲得 2 點冷靜。',
    aura: { drawDelta: 1 },
    onTurnStart: { gainComposure: 2 },
  },
  ally_backup: {
    id: 'ally_backup', name: '同伴幫腔', category: 'stance', icon: '🤝', side: 'player', baseHp: 5,
    desc: '隨行夥伴在旁助陣：每回合開始為我方提供 3 點冷靜並對敵方施加 1 點邏輯壓力。',
    onTurnStart: { gainComposure: 3, damageEnemyLogic: 1 },
  },
}

/** 48 張保守克制數值基礎與進階卡池（最高可升至 +2 階） */
export const DEBATE_CARDS: Record<string, DebateCardDef> = {
  // ==================== 📘 邏輯系（低費拆論點 ＋ 自疊論點 ＋ 持續傷害） ====================
  lg_reason: {
    id: 'lg_reason', name: '據理力爭', style: 'logic', rarity: 'common', cost: 1, target: 'enemy_or_arg',
    desc: '造成 3 點邏輯傷害；若目標是外圍論點，額外造成 2 點論點破壞。',
    quote: '「凡事得講個道理，這筆帳咱們一條條算清楚！」',
    effect: { logicDmg: 3, argDmg: 2 },
    upgradeDelta: { logicDmg: 1, argDmg: 1 },
    source: 'starter',
  },
  lg_nitpick_break: {
    id: 'lg_nitpick_break', name: '一針見血', style: 'logic', rarity: 'common', cost: 0, target: 'enemy_or_arg',
    desc: '0 費低消耗：造成 2 點邏輯傷害，對外圍論點額外造成 2 點破壞。',
    quote: '「你方才那句話，自己就先把前提推翻了。」',
    effect: { logicDmg: 2, argDmg: 2 },
    upgradeDelta: { logicDmg: 1, argDmg: 1 },
    source: 'starter',
  },
  lg_iron_proof: {
    id: 'lg_iron_proof', name: '擺出鐵證', style: 'logic', rarity: 'common', cost: 1, target: 'self',
    desc: '立起我方論點【鐵證如山】（每回合結束扣敵邏輯 3 點），並獲 2 點冷靜。',
    quote: '「空口無憑？那請看清這些時間地點與人證！」',
    effect: { spawnPlayerArg: 'iron_proof', composure: 2 },
    upgradeDelta: { composure: 2 },
    source: 'starter',
  },
  lg_dissect: {
    id: 'lg_dissect', name: '抽絲剝繭', style: 'logic', rarity: 'uncommon', cost: 1, target: 'enemy_or_arg',
    desc: '造成 3 點邏輯傷害、對論點額外 +3 破壞；若擊碎論點則抽 1 張牌。',
    quote: '「層層剝開你的藉口，裡面什麼也不剩。」',
    effect: { logicDmg: 3, argDmg: 3, onKillArgDraw: 1 },
    upgradeDelta: { logicDmg: 1, argDmg: 1 },
    source: 'pool', archetypes: ['merchant', 'noble', 'cleric', 'keeper'],
  },
  lg_find_flaw: {
    id: 'lg_find_flaw', name: '指出破綻', style: 'logic', rarity: 'uncommon', cost: 1, target: 'enemy_body',
    desc: '給敵方塞入破綻【邏輯漏洞】（擊碎爆 5 點穿甲邏輯傷並抽 1 牌），並抽 1 牌。',
    quote: '「等等——你前後的說法可對不上號啊！」',
    effect: { spawnEnemyArg: 'logic_flaw', draw: 1 },
    upgradeDelta: { composure: 2 },
    source: 'pool', archetypes: ['merchant', 'noble', 'guard', 'keeper'],
  },
  lg_press_forward: {
    id: 'lg_press_forward', name: '步步緊逼', style: 'logic', rarity: 'uncommon', cost: 1, target: 'self',
    desc: '立起我方論點【步步緊逼】（每擊碎 1 個敵論點抽 1 牌並獲 2 冷靜）。',
    quote: '「別急著岔開話題，我們先把這個破綻說透。」',
    effect: { spawnPlayerArg: 'relentless_logic', composure: 2 },
    upgradeDelta: { composure: 2 },
    source: 'pool', archetypes: ['guard', 'cleric', 'noble'],
  },
  lg_quick_refute: {
    id: 'lg_quick_refute', name: '反唇相譏', style: 'logic', rarity: 'common', cost: 0, target: 'enemy_arg',
    desc: '0 費專拆論點：對敵方外圍論點造成 4 點破壞；擊碎返還 1 費。',
    quote: '「這種站不住腳的藉口，就別拿出來丟人了。」',
    effect: { logicDmg: 1, argDmg: 3, onKillArgGainAp: 1 },
    upgradeDelta: { argDmg: 2 },
    source: 'pool', archetypes: ['thug', 'merchant', 'noble'],
  },
  lg_eloquence: {
    id: 'lg_eloquence', name: '字字珠璣', style: 'logic', rarity: 'rare', cost: 1, target: 'self',
    desc: '立起我方論點【字字珠璣】（邏輯牌拆論點 +2，每回合末扣敵邏輯 2 點）。',
    quote: '「每一句話都像楔子，釘進你的論述縫隙裡。」',
    effect: { spawnPlayerArg: 'sharp_rebuttal' },
    upgradeDelta: { composure: 3 },
    source: 'pool', archetypes: ['cleric', 'noble', 'keeper'], minSocialLv: 30,
  },
  lg_cite_law: {
    id: 'lg_cite_law', name: '引經據典', style: 'logic', rarity: 'uncommon', cost: 1, target: 'enemy_or_arg',
    desc: '造成 4 點邏輯傷害並獲得 4 點冷靜。',
    quote: '「依大陸律例與古訓，此事孰是孰非一目瞭然。」',
    effect: { logicDmg: 4, composure: 4 },
    upgradeDelta: { logicDmg: 1, composure: 1 },
    source: 'class', classes: ['cleric', 'wizard', 'paladin'],
  },
  lg_cross_examine: {
    id: 'lg_cross_examine', name: '連環盤問', style: 'logic', rarity: 'rare', cost: 1, target: 'enemy_or_arg',
    desc: '造成 4 點邏輯傷害、對論點額外 +2 破壞，抽 1 張牌。',
    quote: '「第一，當時你在哪？第二，誰能作證？第三……」',
    effect: { logicDmg: 4, argDmg: 2, draw: 1 },
    upgradeDelta: { logicDmg: 1, argDmg: 1 },
    source: 'pool', archetypes: ['guard', 'cleric', 'keeper'], minSocialLv: 40,
  },
  lg_undermine: {
    id: 'lg_undermine', name: '釜底抽薪', style: 'logic', rarity: 'epic', cost: 2, target: 'enemy_or_arg',
    desc: '造成 6 點邏輯傷害、對論點額外 +5 破壞；擊碎論點時返還 1 費並抽 1 牌。',
    quote: '「只要抽掉最底下的基石，你整套說辭都會瞬間崩塌。」',
    effect: { logicDmg: 6, argDmg: 5, onKillArgGainAp: 1, onKillArgDraw: 1 },
    upgradeDelta: { logicDmg: 2, argDmg: 1 },
    source: 'pool', archetypes: ['noble', 'cleric', 'keeper'], minSocialLv: 80,
  },
  lg_cool_deduction: {
    id: 'lg_cool_deduction', name: '冷靜推演', style: 'logic', rarity: 'common', cost: 1, target: 'self_or_arg',
    desc: '為目標提供 5 點冷靜，並抽 1 張牌。',
    quote: '「慌亂解決不了問題，讓我先理順整個脈絡。」',
    effect: { composure: 5, draw: 1 },
    upgradeDelta: { composure: 2 },
    source: 'pool', archetypes: ['cleric', 'keeper', 'merchant'],
  },

  // ==================== 🔥 威懾系（直接打威懾條 ＋ 疊氣勢 ＋ 速推流） ====================
  in_glare: {
    id: 'in_glare', name: '冷眼逼視', style: 'intimidate', rarity: 'common', cost: 1, target: 'enemy_body',
    desc: '直接對敵方威懾條造成 5 點傷害。',
    quote: '「你確定要拿自己的運氣，來賭我今天的耐心？」',
    effect: { intimidateDmg: 5, dominanceScale: 1 },
    upgradeDelta: { intimidateDmg: 2 },
    source: 'starter',
  },
  in_slam_table: {
    id: 'in_slam_table', name: '拍案而起', style: 'intimidate', rarity: 'common', cost: 1, target: 'enemy_body',
    desc: '獲得 1 層【氣勢】（所有威懾牌傷害 +1），對威懾條造成 4 點傷害。',
    quote: '「夠了！別跟我繞彎子，現在就給個痛快話！」',
    effect: { gainDominance: 1, intimidateDmg: 4, dominanceScale: 1 },
    upgradeDelta: { intimidateDmg: 1, gainDominance: 1 },
    source: 'starter',
  },
  in_hand_on_hilt: {
    id: 'in_hand_on_hilt', name: '按劍冷笑', style: 'intimidate', rarity: 'uncommon', cost: 2, target: 'enemy_body',
    desc: '直接擊碎敵方全部冷靜護盾，並對威懾條造成 7 點傷害（吃 1.5 倍氣勢）。',
    quote: '「要是不想好好談，我手裡的傢伙倒是很樂意代勞。」',
    effect: { shatterShield: true, intimidateDmg: 7, dominanceScale: 1.5 },
    upgradeDelta: { intimidateDmg: 2 },
    source: 'class', classes: ['fighter', 'barbarian', 'paladin', 'ranger'],
  },
  in_bark_order: {
    id: 'in_bark_order', name: '厲聲喝止', style: 'intimidate', rarity: 'common', cost: 1, target: 'enemy_body',
    desc: '對威懾條造成 5 點傷害，並使敵方本回合攻擊 -2。',
    quote: '「閉嘴！現在輪到我問，輪到你答！」',
    effect: { intimidateDmg: 5, reduceEnemyAtk: 2, dominanceScale: 1 },
    upgradeDelta: { intimidateDmg: 1, reduceEnemyAtk: 1 },
    source: 'pool', archetypes: ['guard', 'thug', 'noble'],
  },
  in_threaten: {
    id: 'in_threaten', name: '步步壓迫', style: 'intimidate', rarity: 'uncommon', cost: 1, target: 'enemy_body',
    desc: '獲得 2 層【氣勢】，對威懾條造成 3 點傷害。',
    quote: '「我數到三，你最好想清楚後果。」',
    effect: { gainDominance: 2, intimidateDmg: 3, dominanceScale: 1 },
    upgradeDelta: { intimidateDmg: 2 },
    source: 'pool', archetypes: ['thug', 'guard', 'merchant'],
  },
  in_expose_coward: {
    id: 'in_expose_coward', name: '色厲內荏', style: 'intimidate', rarity: 'uncommon', cost: 1, target: 'enemy_body',
    desc: '對威懾條造成 4 點傷害，並給敵方塞入破綻【虛張聲勢】。',
    quote: '「手都在抖了，還在這兒裝腔作勢？」',
    effect: { intimidateDmg: 4, spawnEnemyArg: 'bluster_flaw', dominanceScale: 1 },
    upgradeDelta: { intimidateDmg: 2 },
    source: 'pool', archetypes: ['merchant', 'thug', 'noble'],
  },
  in_crush_morale: {
    id: 'in_crush_morale', name: '氣場碾壓', style: 'intimidate', rarity: 'rare', cost: 2, target: 'enemy_body',
    desc: '對威懾條造成 9 點重創（吃 2 倍【氣勢】加成）！',
    quote: '「抬起頭看清楚——站在你面前的究竟是誰！」',
    effect: { intimidateDmg: 9, dominanceScale: 2 },
    upgradeDelta: { intimidateDmg: 2 },
    source: 'pool', archetypes: ['guard', 'noble', 'thug'], minSocialLv: 40,
  },
  in_reckless_roar: {
    id: 'in_reckless_roar', name: '先聲奪人', style: 'intimidate', rarity: 'uncommon', cost: 0, target: 'enemy_body',
    desc: '0 費速推：對威懾條造成 3 點傷害並獲得 1 層【氣勢】（本局消耗）。',
    quote: '「少廢話，今天這事由不得你做主！」',
    effect: { intimidateDmg: 3, gainDominance: 1, dominanceScale: 1, exhaust: true },
    upgradeDelta: { intimidateDmg: 2 },
    source: 'pool', archetypes: ['thug', 'guard', 'merchant'],
  },
  in_ultimatum: {
    id: 'in_ultimatum', name: '最後通牒', style: 'intimidate', rarity: 'epic', cost: 2, target: 'enemy_body',
    desc: '擊碎敵方全部護盾，對威懾條造成 10 點傷害並降低敵攻 3 點（吃 2 倍氣勢）。',
    quote: '「這是最後一次機會——答應，或者承受代價。」',
    effect: { shatterShield: true, intimidateDmg: 10, reduceEnemyAtk: 3, dominanceScale: 2 },
    upgradeDelta: { intimidateDmg: 2 },
    source: 'pool', archetypes: ['guard', 'noble', 'keeper'], minSocialLv: 80,
  },
  in_stone_face: {
    id: 'in_stone_face', name: '巋然不動', style: 'intimidate', rarity: 'common', cost: 1, target: 'self',
    desc: '獲得 5 點冷靜與 1 層【氣勢】。',
    quote: '「就憑這點伎倆，還動搖不了我分毫。」',
    effect: { composure: 5, gainDominance: 1 },
    upgradeDelta: { composure: 2 },
    source: 'pool', archetypes: ['guard', 'thug', 'keeper'],
  },

  // ==================== 💖 魅惑系（不拆敵論點，降敵攻 ＋ 自掛論點 → 打滿心防條） ====================
  ch_warm_smile: {
    id: 'ch_warm_smile', name: '含笑凝視', style: 'charm', rarity: 'common', cost: 1, target: 'enemy_body',
    desc: '使敵方心防條 +4，並降低敵方本回合攻擊力 2 點。',
    quote: '「何必這麼嚴肅呢？先聽我把話說完嘛。」',
    effect: { charmGain: 4, reduceEnemyAtk: 2 },
    upgradeDelta: { charmGain: 1, reduceEnemyAtk: 1 },
    source: 'starter',
  },
  ch_soft_tone: {
    id: 'ch_soft_tone', name: '輕言細語', style: 'charm', rarity: 'common', cost: 1, target: 'self',
    desc: '立起我方論點【牽腸掛肚】（每回合開始使敵方心防 +3），並降低敵攻 1 點。',
    quote: '「我懂你的難處……換作是我，也會這麼小心翼翼。」',
    effect: { spawnPlayerArg: 'lingering_charm', reduceEnemyAtk: 1 },
    upgradeDelta: { charmGain: 2, reduceEnemyAtk: 1 },
    source: 'starter',
  },
  ch_flatter: {
    id: 'ch_flatter', name: '恰到好處的誇讚', style: 'charm', rarity: 'common', cost: 1, target: 'enemy_body',
    desc: '敵方心防條 +5，若心防已過半（≥50%）再額外 +2。',
    quote: '「早就聽說您眼光獨到，今日一見果然名不虛傳。」',
    effect: { charmGain: 5, charmBonusIfWavering: 2 },
    upgradeDelta: { charmGain: 2 },
    source: 'class', classes: ['bard', 'rogue'],
  },
  ch_sweet_aura: {
    id: 'ch_sweet_aura', name: '柔情蜜意', style: 'charm', rarity: 'uncommon', cost: 1, target: 'self',
    desc: '立起我方論點【柔情蜜意】（每打 1 張粉卡敵本回合攻 -1，回合末心防 +2）。',
    quote: '「別拒人於千里之外呀，我們明明可以成為最好的朋友。」',
    effect: { spawnPlayerArg: 'sweet_whisper_aura', composure: 2 },
    upgradeDelta: { composure: 2 },
    source: 'pool', archetypes: ['noble', 'merchant', 'keeper'],
  },
  ch_dazzling: {
    id: 'ch_dazzling', name: '顧盼生姿', style: 'charm', rarity: 'uncommon', cost: 1, target: 'self',
    desc: '立起我方論點【顧盼生姿】（敵方攻擊 -2，每回合初我方獲 2 冷靜）。',
    quote: '「你這樣盯著我看，我都要不好意思了。」',
    effect: { spawnPlayerArg: 'dazzling_smile', charmGain: 2 },
    upgradeDelta: { charmGain: 2 },
    source: 'pool', archetypes: ['noble', 'guard', 'keeper'],
  },
  ch_disarm_smile: {
    id: 'ch_disarm_smile', name: '以柔克剛', style: 'charm', rarity: 'common', cost: 1, target: 'enemy_body',
    desc: '降低敵方本回合攻擊力 4 點，並使敵方心防條 +3。',
    quote: '「火氣別這麼大，傷了和氣可不划算呢。」',
    effect: { reduceEnemyAtk: 4, charmGain: 3 },
    upgradeDelta: { reduceEnemyAtk: 1, charmGain: 1 },
    source: 'pool', archetypes: ['guard', 'thug', 'cleric'],
  },
  ch_play_hard: {
    id: 'ch_play_hard', name: '欲擒故縱', style: 'charm', rarity: 'uncommon', cost: 0, target: 'enemy_body',
    desc: '0 費撩撥：敵方心防條 +2，抽 1 張牌。',
    quote: '「算啦，既然你這麼為難，那我找別人去好了……」',
    effect: { charmGain: 2, draw: 1 },
    upgradeDelta: { charmGain: 2 },
    source: 'pool', archetypes: ['noble', 'merchant', 'keeper'],
  },
  ch_ear_whisper: {
    id: 'ch_ear_whisper', name: '貼耳輕語', style: 'charm', rarity: 'rare', cost: 2, target: 'enemy_body',
    desc: '敵方心防條 +6；若敵心防已過半（≥50%），額外 +4 並獲得 4 點冷靜！',
    quote: '「幫我這一次……就當是我們兩個人之間的小秘密。」',
    effect: { charmGain: 6, charmBonusIfWavering: 4, composure: 4 },
    upgradeDelta: { charmGain: 2, composure: 1 },
    source: 'pool', archetypes: ['noble', 'guard', 'keeper'], minSocialLv: 40,
  },
  ch_empathy: {
    id: 'ch_empathy', name: '感同身受', style: 'charm', rarity: 'uncommon', cost: 1, target: 'self_or_arg',
    desc: '為目標提供 4 點冷靜，敵方心防條 +3，敵本回合攻 -1。',
    quote: '「其實你心裡也很累吧？不用在我面前一直硬撐著。」',
    effect: { composure: 4, charmGain: 3, reduceEnemyAtk: 1 },
    upgradeDelta: { composure: 1, charmGain: 1 },
    source: 'pool', archetypes: ['cleric', 'keeper', 'merchant'],
  },
  ch_melt_heart: {
    id: 'ch_melt_heart', name: '傾城一笑', style: 'charm', rarity: 'epic', cost: 2, target: 'enemy_body',
    desc: '敵方心防條 +8（過半再 +4），敵方本回合攻擊 -4，抽 1 張牌！',
    quote: '「答應我吧——難道你真的忍心看我空手而歸嗎？」',
    effect: { charmGain: 8, charmBonusIfWavering: 4, reduceEnemyAtk: 4, draw: 1 },
    upgradeDelta: { charmGain: 2, reduceEnemyAtk: 1 },
    source: 'pool', archetypes: ['noble', 'guard', 'keeper'], minSocialLv: 80,
  },

  // ==================== ⚪ 通用牌（冷靜防禦 ／ 過牌 ／ 回費 ／ 淨化） ====================
  nt_breathe: {
    id: 'nt_breathe', name: '沉心靜氣', style: 'neutral', rarity: 'common', cost: 1, target: 'self_or_arg',
    desc: '為自己或指定我方論點提供 6 點冷靜護盾。',
    quote: '「深吸一口氣……節奏還在我的掌控之中。」',
    effect: { composure: 6 },
    upgradeDelta: { composure: 2 },
    source: 'starter',
  },
  nt_deflect: {
    id: 'nt_deflect', name: '四兩撥千斤', style: 'neutral', rarity: 'common', cost: 1, target: 'self_or_arg',
    desc: '提供 4 點冷靜護盾，並抽 1 張牌。',
    quote: '「這話說得巧，不過可別忘了另一面。」',
    effect: { composure: 4, draw: 1 },
    upgradeDelta: { composure: 2 },
    source: 'starter',
  },
  nt_pivot: {
    id: 'nt_pivot', name: '順水推舟', style: 'neutral', rarity: 'common', cost: 0, target: 'self',
    desc: '0 費過牌：抽 2 張牌（本局消耗）。',
    quote: '「既然你提到了這件事，那剛好順著往下說！」',
    effect: { draw: 2, exhaust: true },
    upgradeDelta: { composure: 2 },
    source: 'starter',
  },
  nt_cleanse: {
    id: 'nt_cleanse', name: '穩住心神', style: 'neutral', rarity: 'uncommon', cost: 1, target: 'self',
    desc: '清除我方 1 個負面論點（如人微言輕／底氣不足），獲得 4 點冷靜並回 2 定力。',
    quote: '「別被對方的節奏帶偏了，穩住自己。」',
    effect: { cleanseSelfDebuff: true, composure: 4, healSelf: 2 },
    upgradeDelta: { composure: 2 },
    source: 'pool', archetypes: ['noble', 'cleric', 'guard', 'keeper'],
  },
  nt_second_wind: {
    id: 'nt_second_wind', name: '靈光一閃', style: 'neutral', rarity: 'rare', cost: 0, target: 'self',
    desc: '獲得 1 點行動力並抽 1 張牌（本局消耗）。',
    quote: '「等等——我剛想到一個絕妙的切入點！」',
    effect: { gainAp: 1, draw: 1, exhaust: true },
    upgradeDelta: { composure: 2 },
    source: 'pool', archetypes: ['merchant', 'noble', 'keeper'], minSocialLv: 30,
  },
  nt_read_room: {
    id: 'nt_read_room', name: '察言觀色', style: 'neutral', rarity: 'uncommon', cost: 1, target: 'self',
    desc: '獲得 4 點冷靜，降低敵方本回合攻擊力 2 點，抽 1 張牌。',
    quote: '「眼神飄忽了一瞬——果然被我說中要害了。」',
    effect: { composure: 4, reduceEnemyAtk: 2, draw: 1 },
    upgradeDelta: { composure: 1, reduceEnemyAtk: 1 },
    source: 'pool', archetypes: ['merchant', 'keeper', 'noble'],
  },

  // ==================== 🎭 局內動態臨時卡（同伴幫腔 ／ 劇情把柄 ／ 敵方廢牌） ====================
  tmp_ally_assist: {
    id: 'tmp_ally_assist', name: '同伴幫腔', style: 'neutral', rarity: 'rare', cost: 0, target: 'self',
    desc: '0 費隨行隊友助陣：立起【同伴幫腔】論點並獲得 3 點冷靜（本局消耗）。',
    quote: '「我們同行一路，這件事我也可以作證！」',
    effect: { spawnPlayerArg: 'ally_backup', composure: 3, exhaust: true },
    source: 'temp',
  },
  tmp_leverage: {
    id: 'tmp_leverage', name: '亮出把柄', style: 'logic', rarity: 'epic', cost: 0, target: 'enemy_or_arg',
    desc: '0 費情報壓制：造成 5 點邏輯傷、5 點論點破壞，並給敵方掛【心虛理虧】（本局消耗）。',
    quote: '「別裝了，我手裡正好握著你最不想外傳的東西。」',
    effect: { logicDmg: 5, argDmg: 5, spawnEnemyArg: 'guilty_conscience', exhaust: true },
    source: 'temp',
  },
  junk_noise: {
    id: 'junk_noise', name: '聽不清你在說什麼', style: 'neutral', rarity: 'common', cost: 1, target: 'self',
    desc: '敵方干擾廢牌：沒有正面效果，花 1 費打出可將其移除（本局消耗）。',
    quote: '「……（對方不停打岔，思路稍微一亂）」',
    effect: { exhaust: true },
    source: 'junk',
  },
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
} {
  if (def.source === 'junk') return { icon: '🌫️', typeLabel: '干擾' }
  if (def.effect.spawnPlayerArg) {
    if (def.style === 'logic') return { icon: '📜', typeLabel: '立論' }
    if (def.style === 'intimidate') return { icon: '🚩', typeLabel: '立論' }
    if (def.style === 'charm') return { icon: '🌹', typeLabel: '立論' }
    return { icon: '🏛️', typeLabel: '立論' }
  }
  const hasOffense = Boolean(
    def.effect.logicDmg || def.effect.intimidateDmg || def.effect.charmGain || def.effect.argDmg || def.effect.spawnEnemyArg,
  )
  if (hasOffense) {
    if (def.style === 'logic') return { icon: def.effect.argDmg && def.effect.argDmg >= 3 ? '🔍' : '📘', typeLabel: '攻勢' }
    if (def.style === 'intimidate') return { icon: def.effect.shatterShield ? '💥' : '🔥', typeLabel: '攻勢' }
    if (def.style === 'charm') return { icon: '💖', typeLabel: '攻勢' }
    return { icon: '⚡', typeLabel: '攻勢' }
  }
  if (def.effect.composure) return { icon: '🛡️', typeLabel: '技藝' }
  if (def.effect.draw || def.effect.gainAp) return { icon: '✨', typeLabel: '技藝' }
  if (def.effect.healSelf) return { icon: '🌿', typeLabel: '技藝' }
  return { icon: '⚖️', typeLabel: '技藝' }
}

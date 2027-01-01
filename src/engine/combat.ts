// 逐回合戰鬥。規則說明見 docs/COMBAT_SYSTEM.md，數值在 data/rules/。
//
// - 每位角色有行動點（AP）。輪到自己時可以連續行動直到 AP 用完或選擇結束回合；剩下的 AP 累積到下回合。
// - 武器攻擊與技能花 AP；法術花 AP 與一個法術環；戲法不花 AP 但每回合限一次。
// - 命中：命中骰（1d20 + 熟練 + 屬性）對上目標的迴避骰（1d20，靈巧提高下限）。
// - 幸運一擊：命中骰的自然骰 ≥ 閾值（靈巧、魅力越高越低）時必中且傷害骰加倍。
// - 傷害 = 擲骰 × 攻擊加成 × 受傷倍率（各屬性以 1 為基礎值），物理傷害再扣防具減傷。
//
// 戰鬥狀態存在 GameState.combat，可隨存檔保存；結束後由 finishCombat 產生戰報。

import { settleImplants } from './brood'
import { carriedChildrenOf, isCarryingChild } from './children'
import { lactationAbilities } from './lactation'
import { postpartumMaxHp, pregnancyTwoFace } from './pregCombat'
import { noteFight } from './bestiary'
import { fusedWeapon } from './fusion'
import { settleArena } from './arena'
import { checkBonus, perkModifiers } from './perks'
import {
  apMaxFor, apRegenFor, attrOf, attrsOf, carriedAbilities, castingAttr, combatBonuses, dexEvadeBonus, evadeFloor, gearAffinities, loadoutCapsOf, luckyThreshold, mod, proficiency, slotMaxFor, slotsLeft, snapshot, weaponFor,
  type BonusKey, type BonusPart, type LoadoutArg,
} from './character'
import {
  abilities, abilityDef, armorDef, ATTR_IDS, attrName, PARK_STAMP_PREFIX, townQuestTemplates, classDef, combatRules, companionRules, contractDef, damageType, damageTypeName, damageTypes, dungeonEncounters, DUNGEON_LAYER_IDS, enemies, isLayerBoss, itemDef,
  geography, lewdRules, locationById, monsterTraits, outskirtsDef, population, regionById, specialMapOfKey, statusDef, statuses, wildEncounters, type EnemyDef,
  type AbilityDef, type AffinityMap, type ApplyDef, type AttrId, type Attrs, type DamagePart, type DungeonLayerId, type EncounterGroup,
  type ItemDef, type LockGrade, type LuckRoll, type Mods, type MonsterAi, type SummonDef, type WeaponDef,
  itemRules, mulResist,
} from './data'
import { rollCombatCantripTome } from './skillTracks'
import { awardSkillMastery, isEvolvableAbility, resolveEvolvedAbility } from './skillEvolution'
import { skillTrackRules } from './data'
import {
  applyXianshiShift, bloodRageDamageReduction, bloodRageOffenseBonus, consumeArcaneBurst, consumeTriumph,
  grantBonusAp, grantTempShield, isWufuPoiseTriggered, recordWufuAction, rogueCritBonus, syncBloodRage,
  triggerCombatStart, triggerOnApplyStatus, triggerOnCastSpell, triggerOnDamaged, triggerOnHeal, triggerOnHit,
  triggerOnKill, triggerTurnEnd, triggerTurnStart, tryBardFateRescue,
  type CombatPassiveState, type TriggerHost,
} from './combatTriggers'
import {
  hasEvocationPotentCantrip, hasEvocationSculptSpells, isMeleeAbility, isSubclassImmuneToKnockback,
  isSubclassImmuneToStatus, subclassAbilityApDiscount, subclassActionComplete, subclassAllyDamaged,
  subclassAttackAttr, subclassBeforeAttack, subclassBeforeDamage, subclassConditionalOffenseAdjust,
  subclassHealModify, subclassIncomingDamage, subclassMiss, subclassModifyCritThreshold,
  subclassRollFailed, subclassSaveDcBonus, subclassShield, subclassStaticMods,
  subclassWeaponAttackApDiscount, tryConsumeEvocationOverchannel, tryConsumeLifeSupremeHealing,
  type SubclassBeforeAttackCtx, type SubclassBeforeDamageCtx, type SubclassCritThresholdCtx,
  type SubclassHealModifyCtx, type SubclassIncomingDamageCtx, type SubclassRollFailedCtx,
} from './subclassTriggers'
import {
  bossBrokenDamageMult, bossDirectionalDamageMult, checkBossPhaseTransition, clampBossPhaseHpLoss,
  dungeonBossProfileFor, tickBossTurnStart, trackBossShieldAbsorption, type CombatBossState,
} from './bossMechanics'
import { collectEquippedTriggersAndSets } from './gearTriggers'
import { characterFor, npcRecord, registerNpc, weightedPick } from './npcs'
import { classWeaponBlock, gearBonuses, gearRules, randomGear, registerGear } from './gear'
import { blueprintName, blueprintRules, grantBlueprint, randomBlueprint } from './blueprints'
import { rollDefeatEvent } from './defeat'
import { inPark, parkDefeat, parkStamps, parkLust, saveParkLust } from './park'
import { charmRutMult } from './charm'
import { upcastAbility, upcastLevels, upcastStatusDice } from './upcast'
import { parasiteAbilities, parasiteStartLust, parasiteTwoFace } from './parasites'
import { addAffinity, addCondition, isNoncombatant, pcOf } from './party'
import { ensureRelationship } from './social'
import { contractTerms, spellCapFor } from './slavery'
import { changeStamina, currentStamina, maxStamina, staminaCheckBonus, type StaminaChange } from './stamina'
import { advanceBossHunts, clearCounts, LAYER_IDS } from './materialQuests'
import { bossMerit } from './guild'
import { lightingRules } from './light'
import { defeatLoss } from './expedition'
import { formatMoney } from './money'
import { applyStoryCombat, failStoriesOnDeath, refreshStoryMarkers } from './story'
import { finishIntel, intelBounty, intelById } from './intel'
import { applyEffects } from './effects'
import { Rng, roll, withBonus } from './rng'
import { addHours, commitReport, newReportId, player, withRng } from './state'
import type {
  ActorState, Character, Difficulty, Effect, GameState, GameTime, GearSlot, ItemDelta, NpcRecord, Report, RollPart, RollResult, TimelineEntry,
} from './types'
import { contractOf, tattooLust } from './tattoos'
import { tagsAllowed } from './content'
import { flagKey, hasFlag } from './storyFlags'
import { bindsOf, hostMods, lockedBound, lustTotals, outfitCombat, schoolAbilities, twoFaceCombat, type TwoFace } from './schools'
import { addLewd, exposureAt, exposureLevel, growLewd, lewdPowerOf } from './lewd'
import { DIFFICULTY_DEFS, difficultyFor, difficultyOf, difficultyRule, gameRule, rewardMoney, type DifficultyDef } from './gameRules'
import { grantWorldBossLoot, isWorldBossEnemy, markWorldBossDefeated, worldBossAt, worldBossById, worldBossFlag } from './worldBoss'
import { rollBossPermanentElixir } from './elixirs'
import { flushCombatPerkMastery, grantWorldBossSlayerPerk } from './perkMastery'
import { invalidateWorldBossFlow } from './population'
import { rollBreakdown, sumParts } from './rollParts'
import { chooseTacticalAction, runTacticalTurn, type CombatAiHost } from './combatAi'
import {
  abilityNeedsTile, abilityRangeFor, aoeCells, assignInitialPositions, BATTLE_H, BATTLE_W, battleThemeFor,
  canMeleeAcrossElevation, canOccupyFootprint, canStepBetween, chargeDestination, chargeLinePath, chargeReachableLineCells, DEPLOY_MAX_X,
  ELEVATION_TIER_NAME, elevationAt, elevationCombatMod, elevationDiff, elevationTier, elevationTierName,
  FACING_NAME, facingFromDelta, findBestApproachPath, FLANK_MULT, flankRelation, footprintCells, generateBattleGrid, gridDist, hasCover, hasLineOfSight,
  inferEnemyWeaponRange, inGrid, isPassableTile, isSlopeTile, isVoidTile, moveRangeFor, normalizeBattleTheme, posKey, pullDestination, pushDestination,
  rampDirAt, reachableTiles, retreatDestination, tileAt, unitGridDist,
  type BattleGrid, type BattlePos, type BattleTerrainHint, type ElevationCombatMod, type ElevationTier, type Facing, type FlankKind, type ReachableCell, type UnitFootprint,
} from './combatGrid'

export { footprintCells, unitGridDist }
export { passiveBadgesOf, hasClassPassive, activeCombatPassives } from './combatTriggers'
export type { CombatPassiveState, PassiveBadge } from './combatTriggers'
export type { BattleGrid, BattlePos, ElevationCombatMod, ElevationTier, Facing, FlankKind, ReachableCell, UnitFootprint }
export {
  BATTLE_W, BATTLE_H, DEPLOY_MAX_X, ELEVATION_TIER_NAME, FACING_NAME, FLANK_MULT, moveRangeFor, abilityNeedsTile,
  gridDist, tileAt, isPassableTile, isSlopeTile, isVoidTile, elevationAt, elevationDiff, elevationTier, elevationTierName, elevationCombatMod,
  canMeleeAcrossElevation, rampDirAt, canStepBetween,
  facingFromDelta, flankRelation, chargeLinePath, chargeReachableLineCells,
}

/** 正常我方參戰上限：主角 + 最多 3 名隊友 = 4 人（合戰綠框友軍可突破此上限） */
export const MAX_PARTY_COMBATANTS = 4
/** 單場戰鬥敵方最多同時上場人數 */
export const MAX_ENEMY_COMBATANTS = 10
/** 我方平均等級高於敵人達此級差時，可選擇跳過戰鬥直接領取獎勵 */
export const OVERLEVEL_SKIP_DIFF = 5

export interface StatusInstance {
  id: string
  /** 剩餘回合，在擁有者回合開始時 -1 */
  turns: number
  charges?: number
  /** 狀態的數值（例如偏轉可減去的傷害） */
  value?: number
  /** 施加者 */
  source: string
  /** 專注法術的標記：`${施法者}:${能力}` */
  conc?: string
  /** 升環施放時，持續傷害、每回合攻擊每次多擲的骰子（upcast.ts） */
  dice?: string
}

export interface Combatant {
  id: string
  name: string
  side: 'party' | 'enemy'
  lust?: number
  lustMax?: number
  climaxes?: number
  lustDefeated?: boolean
  lustTouched?: boolean
  releaseQueued?: number
  exposureGain?: number
  lustMods?: { bonus?: number; floor?: number; taken?: number; self?: number; decay?: number; calm?: number; burst?: number; convert?: number; relief?: number; critConvert?: number; regen?: number; climaxHeal?: number; wounded?: Mods; pc?: boolean; affinity?: number; allyDown?: Mods }
  /** 懷孕後期（lustMods.allyDown）：有同隊的人倒下時才套用；每回合開始時重算 */
  allyDown?: boolean
  /** 主職業 id（驅動主職業本命核心被動） */
  classId?: string
  /** 5E 衍生子職業 id（驅動 24 子職業里程碑特性） */
  subclass?: string
  /** 戰鬥內核心機制被動的動態層數與回合限次狀態 */
  passiveState?: CombatPassiveState
  /** 自定義進化技能的戰鬥即時覆寫定義（不污染全域 abilities） */
  abilityOverrides?: Record<string, AbilityDef>
  /** 本場戰鬥中各項基礎技能累計的實戰熟練度增量（戰後寫回 Character.skillMastery） */
  skillMasteryGain?: Record<string, number>
  /** 本場戰鬥中各項行為特質累計的熟練度增量（戰後寫回 Character.perkMastery） */
  perkMasteryGain?: Record<string, number>
  /** 不在隊伍裡、這場戰鬥站在隊伍這邊的固定 NPC（特殊任務的友方或合戰友軍） */
  ally?: boolean
  /** 合戰不可控制綠框友軍：由友軍 AI 自動走位作戰，我方人數超過 4 人的唯一例外 */
  autoAlly?: boolean
  level: number
  attrs: Attrs
  prof: number
  hp: number
  maxHp: number
  /** 当前战斗快照的体力情境修正；旧存档缺少时按 0 兼容。 */
  staminaMod?: number
  tempHp: number
  ap: number
  apMax: number
  apRegen: number
  /** 剩餘法術環（索引 0 = 1 環） */
  slots: number[]
  /** 法術環上限 */
  slotMax: number[]
  abilities: string[]
  weapon: WeaponDef
  armorEvade: number
  armorDr: number
  /** 護甲靈巧上限（重甲 0 不吃靈巧、中甲 1、輕甲與布甲不設限） */
  armorDexCap?: number
  resist: AffinityMap
  offense: AffinityMap
  baseMods: Mods
  castingAttr: AttrId
  statuses: StatusInstance[]
  initiative: number
  /** 開戰擲出的基礎先攻（狀態加減套在上面，即時重排行動順序） */
  baseInitiative?: number
  /** 特質帶來的各屬性豁免加值 */
  saveBonus?: Partial<Record<AttrId, number>>
  usedTurn: Record<string, number>
  usedCombat: Record<string, number>
  usedRest: Record<string, number>
  /** 本回合透過技能或觸發器額外獲得的行動點累計（受單回合上限約束，杜絕無限連擊） */
  apGainedTurn?: number
  /** 正在維持專注的能力 */
  concentration?: string
  fled?: boolean
  /** 敵人的資料 id */
  defId?: string
  /** 戰棋多格占位（例如黑翼災龍為 3×2 共 6 格；未設定則為 1×1） */
  footprint?: UnitFootprint
  /** 生命降到這個百分比以下才能用的技能（怪物資料的 ability_hp_below） */
  hpGates?: Record<string, number>
  /** 層主：不逃跑，控制效果最多 1 回合，被控制後免疫控制一回合（combat.json 的 boss） */
  boss?: boolean
  /** 以 BOSS 出場：在 BOSS 格（層主格、特殊地圖的 BOSS 格）的第一組怪物；戰鬥畫面加金框 */
  headliner?: boolean
  /** Phase 5：首領多階段與相位護盾／破防震盪狀態 */
  bossState?: CombatBossState
  /** Phase 5：身上裝備激活的戰鬥觸發詞條 id */
  gearTriggers?: string[]
  /** Phase 5：身上裝備激活的 2 件套套裝 id */
  gearSets?: string[]
  /** 層主的控制保護：還剩幾個自己的回合不能再被控制 */
  controlGuard?: number
  /** 層主的軟控保護（倒地／繳械／致盲／束縛／恐懼）：每個狀態各自追蹤鎖定剩餘回合，防永控 */
  softCcGuard?: Record<string, number>
  /** 敵對的 NPC（冒險者）的 id */
  npcId?: string
  /** 仇恨值：越高越容易被敵人選為目標（見 combat.json 的 threat） */
  threat: number
  /** 仇恨累積倍率的固定部分：職業 × (1 + 防具 + 武器)；天賦與狀態的 mods.threat 在累積時另外算 */
  threatMult: number
  /** 怪物的特徵與狀態（monster_traits.json） */
  traits?: string[]
  /** 戰鬥行為（特徵合成） */
  ai?: MonsterAi
  /** 經驗倍率（特徵） */
  xpMult?: number
  /** 難度（存檔規則）：造成的傷害乘上這個係數；普通難度沒有這個欄位 */
  dmgMult?: number
  /** 額外難度係數（僅在非普通難度時用於戰報標註） */
  diffDmgMult?: number
  /** 開戰時套用的全局命中加值（方便戰鬥中調整遊戲規則時即時重算差值） */
  gcHitApplied?: number
  /** 是否為強敵／精英遭遇的強化單位 */
  elite?: boolean
  /** 戰鬥內生死階段：undefined = 正常作戰；'dying' = 瀕死（保留負數 HP）；'downed' = 倒地（非死亡，戰後附帶重傷） */
  vitalState?: 'dying' | 'downed'
  /** 本場戰鬥曾力竭倒地：結算時賦予「重傷（全檢定 -2，長休移除）」 */
  grievousWound?: boolean
  /** 免疫的狀態 */
  immune?: string[]
  /** 身上有「束縛雙手」的拘束具：掙脫戰鬥中的拘束比較難（lewd.json 的 unbind.combat.hands） */
  handsBound?: boolean
  /** 存檔規則「職業武器限制」：主手沒拿職業能用的武器時，用到武器傷害的技能不能用（原因） */
  weaponBlock?: string
  /** 身上有奴隸印記 */
  slave?: boolean
  /** 武器傷害倍率 */
  weaponMult?: number
  /** 被植入的苗床（能力的 brood）：苗床 → 每一層的機率與植入的怪物；戰鬥結束時擲（brood.ts 的 settleImplants） */
  implants?: Record<string, { chance: number; monster?: string }[]>
  // ---- 戰棋網格狀態 ----
  /** 在 7×12 戰鬥地圖上的座標 */
  pos?: BattlePos
  /** 每回合靈巧決定的基礎移動力（格數） */
  moveMax?: number
  /** 本回合剩餘移動力 */
  moveLeft?: number
  /** 本回合是否已疾跑（每回合限一次） */
  dashed?: boolean
  /** 本回合是否已脫離（免疫借機攻擊） */
  disengaged?: boolean
  /** 本輪是否已觸發借機攻擊反應 */
  reactionUsed?: boolean
  /** 戰棋作戰朝向（N/S/E/W），決定側襲 +30% 與背襲 +50% 判定 */
  facing?: Facing
  /** 額外每回合移動力加成（高速首領／飛行怪物專用） */
  moveBonus?: number
  /** 怪物／首領戰術 AI 風格傾向 */
  aiStyle?: EnemyDef['ai_style']
  /** 戰鬥中動態召喚出來的增援單位（不重複計算戰後經驗與金幣掉落） */
  summoned?: boolean
  /** 召喚者的參戰 ID */
  summonedBy?: string
}

export type CombatAction =
  | { type: 'attack'; target: string }
  /** circle：法術用幾環的法術環施放（升環）；tile：地格 AOE／瞬移／跳躍指定的目標格 */
  | { type: 'ability'; ability: string; target?: string; tile?: BattlePos; circle?: number }
  /** 戰棋走格子（不花 AP，消耗本回合移動力） */
  | { type: 'move'; x: number; y: number }
  /** 免費調整目前行動者的朝向（不花 AP） */
  | { type: 'face'; dir: Facing }
  /** 我方平均等級大幅領先敵人（≥10 級）時直接碾壓跳過戰鬥並拿獎勵 */
  | { type: 'skip_overlevel' }
  /** 疾跑（1 AP）：本回合追加一輪靈巧移動力 */
  | { type: 'dash' }
  /** 脫離（1 AP）：本回合移動不觸發敵人借機攻擊 */
  | { type: 'disengage' }
  /** 推擠（1 AP）：將相鄰 1 格的敵人推開 1 格，撞牆造成額外撞擊傷 */
  | { type: 'shove'; target: string }
  /** 戰前部署：將我方角色移至前三列 (x = 0..2) 格子（若已有隊友則互換） */
  | { type: 'deploy_move'; id: string; x: number; y: number }
  /** 確認戰前陣型，正式按先攻開戰 */
  | { type: 'deploy_confirm' }
  /** 自動戰鬥：由 AI 接管部署開戰或當前可控隊員的整個回合 */
  | { type: 'auto_turn' }
  | { type: 'defend' }
  /** 掙脫（目標是自己）或撕開（目標是隊友）戰鬥中的拘束（狀態有 struggle） */
  | { type: 'struggle'; target: string }
  | { type: 'flee' }
  /** 自願戰敗：willing＝主角主動認輸，否則是不幸落敗。規則和一般戰敗一樣，只影響交給 AI 的文字 */
  | { type: 'surrender'; willing: boolean }
  | { type: 'end_turn' }
  /** 使用行囊裡的道具（藥劑等），目標是隊友（可以救起倒下的隊友） */
  | { type: 'item'; item: string; target: string }

export interface CombatState {
  lustOnly?: boolean
  lustMult?: number
  climaxHp?: { party: number; minion: number; boss: number }
  /** 玩家按了「戰敗」：willing＝主角主動認輸，unlucky＝不幸落敗（只影響文字） */
  surrender?: 'willing' | 'unlucky'
  /** 淫鬥場的比賽（arena.ts） */
  arena?: ArenaMatch
  /** 存檔規則：隊伍撤退的 DC 加減（開戰時記下） */
  fleeDcMod?: number
  /** 存檔規則：難度（開戰時記下；普通難度不記，舊存檔沒有也算普通） */
  difficulty?: Difficulty
  id: string
  location: string
  startTime: Required<GameTime>
  round: number
  order: string[]
  turn: number
  /** 本回合已經行動結束的角色 id（供動態先攻重排與滾動行動條使用） */
  actedThisRound?: string[]
  combatants: Combatant[]
  timeline: TimelineEntry[]
  status: 'ongoing' | 'victory' | 'defeat' | 'fled'
  /** 戰棋 7×12 地圖（障礙物、半掩體、困難地形、主題） */
  grid?: BattleGrid
  /** 戰鬥階段：deploy＝戰前前三列部署；active＝激戰中（舊存檔無此欄視為 active） */
  phase?: 'deploy' | 'active'
  startHp: Record<string, number>
  /** 開戰前每位隊員的體力（用於戰報前後快照） */
  startStamina?: Record<string, number>
  /** 戰敗扣體力是否已經套用並寫入戰鬥紀錄 */
  defeatStaminaApplied?: boolean
  /** 本場戰鬥產生的個人體力變化（可选，以兼容旧存档战斗快照）。 */
  staminaChanges?: { actor: string; before: number; after: number; max: number; reason: string }[]
  /** 這場戰鬥的親密度：delta 是加總，loss 是其中扣的部分（上限只套在加的部分） */
  affinity: Record<string, { delta: number; loss?: number; reasons: string[] }>
  /** 戰鬥中用掉的道具：戰鬥結束時從行囊扣除（報告的 items_lost） */
  itemsUsed?: Record<string, number>
  intent?: string
  /** 由委託觸發的戰鬥；獲勝時推進這個委託 */
  questId?: string
  /** 特殊任務的戰鬥任務點（或選項／失敗觸發的戰鬥）：結束時依勝負套用結果（story.ts） */
  story?: { id: string; node: string; option?: number; failCombat?: boolean }
  /** 劇情必敗戰鬥：敵方不可被擊殺，且撐過指定回合後自動觸發壓倒性終結（不扣金幣、不觸發成人戰敗） */
  scriptedDefeat?: boolean
  /** 劇情戰打贏時，倒下的具名 NPC 改為被制伏進入戰後處置（可綁走／放過／收為奴隸／處決等） */
  subdueFoes?: boolean
  /** 劇情戰落敗時不觸發重傷／成人戰敗／送回城鎮，保留安全血量並依 onLose 推進後續撤離劇情 */
  safeDefeat?: boolean
  /** 要活捉的戰鬥（抓扒手這類委託）：打贏時倒下的敵人是被制伏，不是死亡 */
  capture?: boolean
  /** 細部場景，例如「索里耶爾近郊的農田」 */
  scene?: string
  /** 由格子觸發的戰鬥：獲勝時清除這一格 */
  cell?: { area: string; x: number; y: number }
  /** 正面開戰拉入周邊怪物時一併清除的額外格子 */
  extraCells?: { area: string; x: number; y: number }[]
  /** 在黑暗中又沒有光 */
  dark?: boolean
  /** 和冒險者的戰鬥是誰先動手（戰後處置被制伏的人時決定後果） */
  aggressor?: 'party' | 'npc'
  /** 主角偷襲時沒有人看到（戰後處置不加警戒） */
  unseen?: boolean
  /** 是否因等級領先 ≥ 10 級而直接碾壓跳過戰鬥 */
  skipped?: boolean
  /** 合戰模式：nearby＝周圍 1 格冒險者主動加入；support＝支援野外／地下城激戰中的冒險者 */
  jointBattle?: 'nearby' | 'support'
  /** 支援合戰勝利後的額外謝禮金幣 */
  supportRewardCc?: number
}

/** 淫鬥場的一場比賽 */
export interface ArenaMatch {
  ring: string
  tier: number
  fee: number
  wager?: boolean
  /** 拘束戰鬥場：上場前戴上的拘束具與欄位 */
  restraint?: { name: string; slot: GearSlot }
}

export interface CombatOptions {
  lustOnly?: boolean
  intent?: string
  questId?: string
  story?: CombatState['story']
  /** 劇情必敗戰鬥（如序章黑龍戰） */
  scriptedDefeat?: boolean
  /** 劇情戰打贏時倒下的具名 NPC 進入戰後處置（可綁走等） */
  subdueFoes?: boolean
  /** 劇情戰落敗時改走撤離劇情，不觸發重傷／成人戰敗／踢回城鎮 */
  safeDefeat?: boolean
  /** 要活捉的戰鬥：打贏時倒下的敵人是被制伏 */
  capture?: boolean
  /** 特殊任務的戰鬥：「只在野外發情」（rut: field）的怪物也可以擲到發情（任務點寫了 rut） */
  fieldRut?: boolean
  scene?: string
  cell?: CombatState['cell']
  extraCells?: CombatState['extraCells']
  /** 和 NPC（冒險者）戰鬥：他們的 id */
  npcs?: string[]
  /** 站在隊伍這邊的 NPC（特殊任務在場的友方，不在隊伍裡） */
  allies?: string[]
  /** 先手：party = 主角偷襲成功，enemy = 對方先手 */
  surprise?: 'party' | 'enemy'
  /** 在黑暗中又沒有光：隊伍命中降低（maps.json 的 lighting.dark.hit） */
  dark?: boolean
  /** 和冒險者的戰鬥是誰先動手：party = 主角偷襲，npc = 對方攔路 */
  aggressor?: 'party' | 'npc'
  /** 主角偷襲時沒有人看到 */
  unseen?: boolean
  /** 淫鬥場的比賽（arena.ts） */
  arena?: ArenaMatch
  /** 開啟戰棋前排／後排標準間距與戰前前三列部署（被敵人偷襲時自動跳過部署直接開打） */
  deploy?: boolean
  /** 強制使用標準 7×12 戰棋間距但不停在部署階段 */
  tactical?: boolean
  /** 合戰不可控制綠框友軍的 NPC id 清單（唯一可讓我方人數超過 4 人的情況） */
  jointAllies?: string[]
  /** 合戰類型（周邊 1 格增援／主動支援激戰） */
  jointBattle?: 'nearby' | 'support'
  /** 支援合戰獲勝後額外頒發的金幣謝禮 */
  supportRewardCc?: number
}

const COMBAT_MINUTES_PER_ROUND = 1
const CANTRIP_KEY = '__cantrip'

export function lustMaxFor(level: number): number {
  return (combatRules.lust?.max_base ?? 30) + (combatRules.lust?.max_per_level ?? 3) * level
}
export function effectiveLustMax(c: Combatant): number {
  return Math.max(1, Math.round((c.lustMax ?? lustMaxFor(c.level)) * Math.max(0, 1 + c.statuses.reduce((n, s) => n + (statusDef(s.id).lust_max ?? 0), 0))))
}
export function lustFloor(c: Combatant): number {
  return Math.round(effectiveLustMax(c) * (c.lustMods?.floor ?? 0))
}
/**
 * 兩人在慾望分擔時的親密度：隊友對主角的那個值；兩位隊友之間取比較低的（lewdRules.combat 的 bond_*）。
 * 主角自己沒有 affinity，所以「主角 ↔ 隊友」一律看隊友那一邊。
 */
function bondBetween(a: Combatant, b: Combatant): number {
  const aPc = !!a.lustMods?.pc
  const bPc = !!b.lustMods?.pc
  const aAff = a.lustMods?.affinity ?? 0
  const bAff = b.lustMods?.affinity ?? 0
  if (aPc && bPc) return 0
  if (aPc) return bAff
  if (bPc) return aAff
  return Math.min(aAff, bAff)
}
/** 親密度每 bond_step 點，分過去的慾望少 bond_share（最多 bond_max） */
export function bondShare(a: Combatant, b: Combatant): number {
  const rules = lewdRules.combat
  const step = rules.bond_step || 25
  const share = rules.bond_share ?? 0.1
  const cap = rules.bond_max ?? 0.4
  return Math.min(cap, Math.floor(bondBetween(a, b) / step) * share)
}
export function purityPotency(c: Combatant, a: AbilityDef): number {
  if (!a.purity) return 1
  const threshold = effectiveLustMax(c) * a.purity.max
  // 原版：效力四捨五入到小數兩位
  const ratio = threshold > 0 ? Math.min(1, Math.max(0, 1 - (c.lust ?? 0) / threshold)) : 0
  return Math.round((1 + (a.purity.bonus ?? 1) * ratio) * 100) / 100
}
/** 頭目（原版 Bj/zj）：敵方的主角級（headliner）、層主、有低血大招（ability_hp_below）的怪。慾望上限與高潮扣血都用這個判斷 */
function isLustBossDef(id: string): boolean {
  return isLayerBoss(id) || Object.keys(enemies[id]?.ability_hp_below ?? {}).length > 0
}
function isLustBoss(c: Combatant): boolean {
  return c.side === 'enemy' && (!!c.headliner || (!!c.defId && isLustBossDef(c.defId)))
}
/** 同等級一般怪物的參考生命（原版 Gj）：遭遇表裡的非頭目怪物，取最接近等級的那一批的中位數生命，再按等級比例換算 */
function typicalHpAtLevel(level: number): number {
  const ids = new Set<string>()
  for (const region of geography.regions) for (const group of wildEncounters(region.id)) for (const [id] of group) ids.add(id)
  for (const table of Object.values(dungeonEncounters)) for (const layer of DUNGEON_LAYER_IDS) for (const group of table[layer] ?? []) for (const [id] of group) ids.add(id)
  const ordinary = [...ids].map((id) => enemies[id]).filter((e): e is EnemyDef => !!e && !isLustBossDef(e.id))
  const nearest = ordinary.reduce((lv, e) => (Math.abs(e.level - level) < Math.abs(lv - level) ? e.level : lv), ordinary[0]?.level ?? level)
  const peers = ordinary.filter((e) => e.level === nearest).map((e) => e.hp).sort((x, y) => x - y)
  return Math.max(1, Math.round((peers[Math.floor(peers.length / 2)] ?? 1) * Math.max(1, level) / Math.max(1, nearest)))
}
function isLustAbility(a: AbilityDef | undefined): boolean {
  // 原版 Kj：色情技能（慾望戰鬥關閉時不能用，敵人也拿掉）
  return !!a && (a.classes.includes('lewd') || !!a.burst || !!a.lust_gain || !!a.lust_relief || !!a.lust_cost || !!a.lust_transfer || !!a.requires_lust || !!a.purity || !!a.damage?.some((d) => d.type === 'lust') || !!a.apply?.some((s) => {
    if (!s?.status) return false
    const st = statusDef(s.status)
    return st.dot?.type === 'lust' || (st.lust_mult ?? 0) > 0
  }))
}
export function gainLust(combat: CombatState, rng: Rng, target: Combatant, amount: number, effects: Effect[], external = true): number {
  if (target.lustMax === undefined || amount <= 0) return 0
  let value = amount * (external ? (combat.lustMult ?? 1) * Math.max(0, target.lustMods?.taken ?? 1) : 1)
  if (external) value *= Math.max(0, 1 + target.statuses.reduce((n, s) => n + (statusDef(s.id).lust_mult ?? 0), 0))
  value = Math.max(0, Math.round(value))
  if (!value) return 0
  const max = effectiveLustMax(target)
  const before = target.lust ?? 0
  target.lust = Math.min(max, before + value)
  target.lustTouched = true
  effects.push({ type: 'lust', target: target.id, amount: target.lust - before })
  if (target.lust < max || target.statuses.some((s) => statusDef(s.id).no_climax)) return value
  target.lust = Math.max(0, lustFloor(target))
  target.climaxes = (target.climaxes ?? 0) + 1
  if ((target.side === 'party' || combat.lustOnly) && target.statuses.some((s) => statusDef(s.id).on_release)) target.releaseQueued = (target.releaseQueued ?? 0) + 1
  if (combat.lustOnly) {
    if (target.climaxes >= (combatRules.lust?.down_after ?? 3)) {
      target.hp = 0
      if (target.side === 'enemy') target.lustDefeated = true
      else markDowned(combat, target, effects)
    } else {
      addStatus(target, { id: 'climax', turns: 1, source: target.id })
      addStatus(target, { id: 'afterglow_combat', turns: 2, source: target.id })
    }
    return value
  }
  const ratio = target.side === 'party' ? combat.climaxHp?.party ?? 0.33 : target.boss || target.headliner ? combat.climaxHp?.boss ?? 0.33 : combat.climaxHp?.minion ?? 0.33
  const loss = Math.round(target.maxHp * ratio)
  if (target.side === 'party') {
    // 第 down_after 次高潮直接倒下；原版在這之前不消耗精力藥
    const down = target.climaxes >= (combatRules.lust?.down_after ?? 3)
    // 精力藥（vigor_draught 的 climax_guard）：下一次高潮不扣生命，用掉這個狀態
    const guard = down ? undefined : target.statuses.find((s) => statusDef(s.id).climax_guard)
    if (guard) {
      target.statuses = target.statuses.filter((s) => s !== guard)
      effects.push({ type: 'status_remove', target: target.id, status: statusDef(guard.id).name, text: '高潮沒有扣生命' })
    }
    const actual = guard ? 0 : Math.min(Math.max(0, target.hp - 1), loss)
    target.hp = Math.max(1, target.hp - actual)
    if (actual) effects.push({ type: 'damage', target: target.id, amount: actual, text: '高潮' })
    // 餘韻記憶（climax_heal）：高潮後回復一部分生命（倒下時不回）
    if (!down && target.lustMods?.climaxHeal) applyHeal(combat, rng, null, target, Math.round(target.maxHp * target.lustMods.climaxHeal), effects)
    addStatus(target, { id: 'climax', turns: 1, source: target.id })
    addStatus(target, { id: 'afterglow_combat', turns: 2, source: target.id })
    if (down) { target.hp = 0; markDowned(combat, target, effects) }
  } else {
    const actual = Math.min(target.hp, loss)
    target.hp -= actual
    if (loss) effects.push({ type: 'damage', target: target.id, amount: actual, text: '高潮' })
    if (target.hp <= 0) target.lustDefeated = true
  }
  return value
}

/** 戰鬥全局平衡倍率與瀕死規則（預設全 1.0× / +0 所見即所得，允許存檔「遊戲規則」覆寫） */
export function glassCannonRules(state?: Pick<GameState, 'options'> | null) {
  const base = combatRules.glass_cannon ?? {
    party_damage_mult: 1,
    party_hit_bonus: 0,
    enemy_damage_mult: 1,
    enemy_hit_bonus: 0,
    elite_damage_mult: 1,
    elite_hit_bonus: 0,
    boss_damage_mult: 1,
    boss_hit_bonus: 0,
    dying_save_dc: 9,
    dying_save_attr: 'str' as AttrId,
  }
  if (!state?.options) return base
  const enemyHit = gameRule(state, 'enemyHitBonus')
  const eliteHitDelta = Math.max(0, base.elite_hit_bonus - base.enemy_hit_bonus)
  const bossHitDelta = Math.max(0, base.boss_hit_bonus - base.enemy_hit_bonus)
  return {
    ...base,
    party_damage_mult: gameRule(state, 'partyDmgMult'),
    enemy_damage_mult: gameRule(state, 'enemyDmgMult'),
    elite_damage_mult: gameRule(state, 'eliteDmgMult'),
    boss_damage_mult: gameRule(state, 'bossDmgMult'),
    party_hit_bonus: gameRule(state, 'partyHitBonus'),
    enemy_hit_bonus: enemyHit,
    elite_hit_bonus: enemyHit === 0 ? 0 : enemyHit + eliteHitDelta,
    boss_hit_bonus: enemyHit === 0 ? 0 : enemyHit + bossHitDelta,
  }
}

/** 在戰鬥進行中修改「遊戲規則」的倍率或全局命中時，即時同步場上所有參戰者的數值 */
export function syncCombatBalanceRules(state: GameState) {
  const combat = state.combat
  if (!combat || combat.status !== 'ongoing') return
  const defGc = glassCannonRules()
  const nextGc = glassCannonRules(state)
  for (const c of combat.combatants) {
    if (c.side === 'party') {
      const prevHit = c.gcHitApplied ?? defGc.party_hit_bonus
      const nextHit = nextGc.party_hit_bonus
      if (nextHit !== prevHit) {
        c.baseMods.hit = (c.baseMods.hit ?? 0) - prevHit + nextHit
      }
      c.gcHitApplied = nextHit
      if (Math.abs(nextGc.party_damage_mult - 1) > 0.001) c.dmgMult = nextGc.party_damage_mult
      else delete c.dmgMult
    } else {
      const prevHit = c.gcHitApplied ?? (c.boss ? defGc.boss_hit_bonus : c.elite ? defGc.elite_hit_bonus : defGc.enemy_hit_bonus)
      const nextHit = c.boss ? nextGc.boss_hit_bonus : c.elite ? nextGc.elite_hit_bonus : nextGc.enemy_hit_bonus
      if (nextHit !== prevHit) {
        c.baseMods.hit = (c.baseMods.hit ?? 0) - prevHit + nextHit
      }
      c.gcHitApplied = nextHit
      const gcDmg = c.boss ? nextGc.boss_damage_mult : c.elite ? nextGc.elite_damage_mult : nextGc.enemy_damage_mult
      const totalDmg = (c.diffDmgMult ?? 1) * gcDmg
      if (Math.abs(totalDmg - 1) > 0.001) c.dmgMult = totalDmg
      else delete c.dmgMult
    }
  }
}

export const DYING_SAVE_DC = glassCannonRules().dying_save_dc

// ---- 開始戰鬥 ----

/** 冒險區域某一層的遭遇組合；沒有分層資料時退回荒野遭遇表。 */
export function encounterFor(locationId: string, rng: Rng, layer: DungeonLayerId = 'shallow'): EncounterGroup {
  const table = dungeonEncounters[locationId]?.[layer]
  if (table?.length) return rng.pick(table)
  return rng.pick(wildEncounters(locationById(locationId).region))
}

function applyPartyStaminaCost(state: GameState, combatants: Combatant[], amount: number, reason: string): NonNullable<CombatState['staminaChanges']> {
  const changes: NonNullable<CombatState['staminaChanges']> = []
  for (const member of state.party) {
    const change: StaminaChange = changeStamina(member, -amount)
    if (change.before !== change.after) changes.push({ actor: member.id, ...change, reason })
    const fighter = combatants.find((c) => c.id === member.id)
    if (!fighter) continue
    const nextMod = staminaCheckBonus(member)
    const delta = nextMod - (fighter.staminaMod ?? 0)
    fighter.staminaMod = nextMod
    if (delta) {
      fighter.baseMods.hit = (fighter.baseMods.hit ?? 0) + delta
      fighter.baseMods.save = (fighter.baseMods.save ?? 0) + delta
      fighter.initiative += delta
      if (fighter.baseInitiative !== undefined) fighter.baseInitiative += delta
    }
  }
  return changes
}

function pushStaminaLog(combat: CombatState, action: string, changes: NonNullable<CombatState['staminaChanges']>, party: Character[]) {
  const effects: Effect[] = changes.length
    ? changes.map(({ actor, before, after }) => ({
        type: 'note',
        target: actor,
        text: `體力 -${before - after}（${before} → ${after}）`,
      }))
    : party.map((member) => ({
        type: 'note',
        target: member.id,
        text: `體力已耗盡（0/${maxStamina(member)}）`,
      }))
  push(combat, { actor: '隊伍', action, result: 'none', effects, staminaLog: true })
}

function applyDefeatStamina(state: GameState, combat: CombatState) {
  if (combat.status !== 'defeat' || combat.defeatStaminaApplied) return
  combat.defeatStaminaApplied = true
  const changes = applyPartyStaminaCost(state, combat.combatants, 10, '戰鬥戰敗')
  if (changes.length) (combat.staminaChanges ??= []).push(...changes)
  pushStaminaLog(combat, '戰敗消耗體力', changes, state.party)
}

export function startCombat(state: GameState, group?: EncounterGroup, opts: CombatOptions = {}): CombatState {
  if (state.combat) throw new Error('戰鬥進行中')
  return withRng(state, (rng) => {
    const npcs = (opts.npcs ?? []).map((id) => npcRecord(state, id)).filter((r): r is NpcRecord => !!r)
    // 玩家刪掉的自建怪物（舊地圖上可能還有）略過
    const enemyGroup = (group ?? (npcs.length ? [] : encounterFor(state.location, rng))).filter(([id]) => !!enemies[id])
    // 無法戰鬥的隊員（普通人）與懷抱嬰兒的隊員不上場；正常情況我方參戰上限為 4 人（主角 + 最多 3 名隊友），合戰綠框友軍為唯一例外
    const aliveCombatants = state.party.filter((c) => c.hp > 0 && !isNoncombatant(c))
    const babyCarriers = aliveCombatants.filter((c) => isCarryingChild(state, c.id))
    const nonCarriers = aliveCombatants.filter((c) => !isCarryingChild(state, c.id))
    // 懷抱嬰兒者預設無法參戰；僅當全隊無人可戰（例如獨自抱著寶寶遇敵）時才被迫單手護娃應急迎戰，避免卡死
    const emergencyCarrierFight = nonCarriers.length === 0 && babyCarriers.length > 0
    const eligibleParty = emergencyCarrierFight ? aliveCombatants : nonCarriers
    const sortedParty = [
      ...eligibleParty.filter((c) => c.isPlayer),
      ...eligibleParty.filter((c) => !c.isPlayer),
    ].slice(0, MAX_PARTY_COMBATANTS)
    const fighters: Combatant[] = sortedParty.map((c) => fromCharacter(c, rng, loadoutCapsOf(c, state), spellCapFor(state, c), state))
    if (fighters.length === 0) throw new Error('隊伍沒有能戰鬥的成員')
    if (emergencyCarrierFight) {
      for (const f of fighters) {
        if (isCarryingChild(state, f.id)) {
          f.baseMods.hit = (f.baseMods.hit ?? 0) - 3
          f.baseMods.evade = (f.baseMods.evade ?? 0) - 3
        }
      }
    }
    // 淫器：戰鬥時展開成合煉的武器（穿夠天數才行；docs/LEWD_STATS.md 第 22 節）
    for (const f of fighters) {
      const member = state.party.find((m) => m.id === f.id)!
      const fw = fusedWeapon(state, member)
      if (fw) {
        f.weapon = { ...fw.weapon, name: fw.weapon.name || fw.name }
        f.weaponMult = fw.mult
      }
      // 存檔規則「職業武器限制」：沒拿職業能用的武器（空手、或是規則打開前就拿著的）時，武器技能不能用
      const need = state.options?.classWeapons ? gearRules.classes[member.class]?.weapons : undefined
      const main = member.gear?.main_hand
      if (need?.length && !fw && (!main || classWeaponBlock(member.class, main.spec))) f.weaponBlock = `要拿${need.join('、')}類的武器`
    }
    const counts: Record<string, number> = {}
    for (const [id, n] of enemyGroup) counts[id] = (counts[id] ?? 0) + n
    const seen: Record<string, number> = {}
    const bonus = traitBonus(state, opts)
    // 難度（存檔規則）：怪物的生命與輸出的係數，普通是 1
    const diff = difficultyRule(state)
    // BOSS 格：第一組是 BOSS（層主，或特殊地圖 BOSS 格指定的第一種怪物），其他是護衛
    const headliner = bossCellOf(state, opts) ? enemyGroup[0]?.[0] : undefined
    const isEliteFight = eliteCellOf(state, opts)
    let idx = 1
    let enemyAdded = 0
    enemyGroup.forEach(([defId, n], g) => {
      for (let i = 0; i < n; i++) {
        if (enemyAdded >= MAX_ENEMY_COMBATANTS) break
        seen[defId] = (seen[defId] ?? 0) + 1
        const suffix = counts[defId]! > 1 ? ` ${String.fromCharCode(64 + seen[defId]!)}` : ''
        // 淫鬥場的對手不會是年幼的；「只在野外發情」的怪物在淫鬥場、特殊任務的戰鬥（任務沒寫 rut 時）不擲發情
        const fieldRut = enemies[defId]?.rut === 'field' && (!!opts.arena || (!!opts.story && !opts.fieldRut))
        const f = fromEnemy(`e${idx++}`, defId, suffix, rng, bonus, diff, charmRutMult(state.location), [...(opts.arena ? ['young'] : []), ...(fieldRut ? ['rut'] : [])], isEliteFight, state)
        if (g === 0 && defId === headliner) f.headliner = true
        fighters.push(f)
        enemyAdded += 1
      }
    })
    for (const rec of npcs) {
      if (enemyAdded >= MAX_ENEMY_COMBATANTS) break
      const ch = characterFor(state, rec)
      const gc = glassCannonRules(state)
      const npcUnit = fromCharacter(ch, rng, loadoutCapsOf(ch, state), spellCapFor(state, ch), state)
      npcUnit.side = 'enemy'
      npcUnit.npcId = rec.id
      const npcDmg = isEliteFight ? gc.elite_damage_mult : gc.enemy_damage_mult
      if (Math.abs(npcDmg - 1) > 0.001) npcUnit.dmgMult = npcDmg
      else delete npcUnit.dmgMult
      const npcHit = isEliteFight ? gc.elite_hit_bonus : gc.enemy_hit_bonus
      npcUnit.baseMods.hit = (npcUnit.baseMods.hit ?? 0) - gc.party_hit_bonus + npcHit
      npcUnit.gcHitApplied = npcHit
      if (isEliteFight) npcUnit.elite = true
      fighters.push(npcUnit)
      enemyAdded += 1
    }
    // 在場的固定友方（特殊任務友方）：不在隊伍裡，戰後不留下狀態
    const existingIds = new Set(fighters.map((f) => f.id))
    for (const id of opts.allies ?? []) {
      const rec = npcRecord(state, id)
      if (!rec || rec.dead || state.party.some((m) => m.id === id) || existingIds.has(rec.id)) continue
      const ch = characterFor(state, rec)
      fighters.push({ ...fromCharacter(ch, rng, loadoutCapsOf(ch, state), spellCapFor(state, ch), state), side: 'party', npcId: rec.id, ally: true })
      existingIds.add(rec.id)
    }
    // 合戰不可控制綠框友軍（周邊 1 格主動參戰或支援激戰的冒險者）：唯一可讓我方人數超過 4 人的情況！
    const joinedAllies: Combatant[] = []
    for (const id of opts.jointAllies ?? []) {
      const rec = npcRecord(state, id)
      if (!rec || rec.dead || state.party.some((m) => m.id === id) || existingIds.has(rec.id)) continue
      const ch = characterFor(state, rec)
      const allyUnit: Combatant = {
        ...fromCharacter(ch, rng, loadoutCapsOf(ch, state), spellCapFor(state, ch), state),
        side: 'party',
        npcId: rec.id,
        ally: true,
        autoAlly: true,
      }
      fighters.push(allyUnit)
      joinedAllies.push(allyUnit)
      existingIds.add(rec.id)
    }
    // 黑暗中又沒有光：隊伍這邊看不清楚，命中降低（怪物習慣黑暗）
    if (opts.dark) for (const f of fighters) if (f.side === 'party') f.baseMods.hit = (f.baseMods.hit ?? 0) + lightingRules.dark.hit
    // 先手：被偷襲的一方排在最後
    if (opts.surprise) for (const f of fighters) if (f.side !== opts.surprise) f.initiative -= 100
    // 進入戰鬥時全隊各自消耗 5 點，並以扣費後體力重算參戰者修正。
    const startStamina = Object.fromEntries(state.party.map((m) => [m.id, currentStamina(m)]))
    const staminaChanges = applyPartyStaminaCost(state, fighters, 5, '戰鬥開始')
    for (const f of fighters) {
      f.baseInitiative = f.initiative
      f.initiative = f.baseInitiative + modsOf(f).initiative
    }
    const order = [...fighters]
      .sort((a, b) => b.initiative - a.initiative || (a.side === 'party' ? -1 : 1))
      .map((f) => f.id)

    // 7×12 戰棋地圖與初始站位：依當前所在格地貌、周圍地形與世界 Boss 屬性程式化隨機生成戰場！
    const compact = !opts.deploy && !opts.tactical
    const curArea = state.position ? state.areas?.[state.position.area] : undefined
    const areaKey = curArea?.key ?? state.position?.area
    const areaKind = curArea?.kind
    const terrainHint: BattleTerrainHint = {}
    if (curArea && state.position) {
      const { x: px, y: py } = state.position
      const hereCell = curArea.cells[py * curArea.width + px]
      if (hereCell) terrainHint.cellKind = hereCell.kind
      const nearbyKinds: string[] = []
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue
          const nx = px + dx
          const ny = py + dy
          if (nx < 0 || ny < 0 || nx >= curArea.width || ny >= curArea.height) continue
          const nc = curArea.cells[ny * curArea.width + nx]
          if (nc) nearbyKinds.push(nc.kind)
        }
      }
      terrainHint.nearbyKinds = nearbyKinds
    }
    const smDef = areaKey ? specialMapOfKey(areaKey) : undefined
    if (areaKey === 'sm/sm_deprived_dungeon' || areaKey === 'sm/sm_deprived_cave') {
      terrainHint.biome = 'dungeon'
    } else if (areaKey === 'sm/sm_deprived_keep') {
      terrainHint.biome = 'castle'
    } else if (smDef?.biome) {
      terrainHint.biome = normalizeBattleTheme(smDef.biome)
    } else if (curArea?.kind === 'wild') {
      const outDef = outskirtsDef(curArea.location)
      if (outDef?.biome) terrainHint.biome = normalizeBattleTheme(outDef.biome)
    }
    // 若參戰敵人含世界 Boss，優先套用該世界 Boss 的專屬地貌（檢閱聖域也能精準還原各 Boss 地形！）
    const wbEnemy = fighters.find((f) => f.side === 'enemy' && f.defId && worldBossById(f.defId))
    const wbDef = wbEnemy ? worldBossById(wbEnemy.defId) : undefined
    if (wbDef?.biome) terrainHint.biome = wbDef.biome

    const theme = battleThemeFor(state.location, opts.scene, !!opts.arena, areaKind, terrainHint)
    const hasGiant = fighters.some((f) => (f.footprint?.w ?? 1) > 1 || (f.footprint?.h ?? 1) > 1)
    // 實戰中混入即時隨機熵，保證每次開戰（含讀檔重開）地形輪廓、高低差與樓梯位置皆真隨機不重複；單元測試保留確定性 RNG
    const isTestEnv = typeof process !== 'undefined' && !!process.env?.VITEST
    const baseTerrainSeed = rng.int(1, 0x7fffffff)
    const liveEntropy = isTestEnv ? 0 : (((Date.now() & 0x7fffffff) ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0)
    const terrainRng = new Rng(((baseTerrainSeed ^ liveEntropy ^ (state.nextReportNo * 2654435761)) >>> 0) || 1)
    const grid = generateBattleGrid(terrainRng, theme, compact, terrainHint, {
      participantCount: fighters.length,
      hasGiant,
    })
    const initPos = assignInitialPositions(
      grid,
      fighters.map((f) => ({
        id: f.id,
        side: f.side,
        weaponRange: weaponRangeOf(f),
        hasSpells: f.slotMax.some((x) => x > 0),
        autoAlly: f.autoAlly,
        footprint: f.footprint,
      })),
      compact,
    )
    for (const f of fighters) {
      f.pos = initPos.get(f.id) ?? { x: f.side === 'party' ? 1 : grid.width - 2, y: 3 }
      f.facing = f.side === 'party' ? 'E' : 'W'
      const mr = moveRangeFor(f.attrs.dex) + (f.moveBonus ?? 0)
      f.moveMax = mr
      f.moveLeft = mr
    }
    const phase: 'deploy' | 'active' = opts.deploy && opts.surprise !== 'enemy' ? 'deploy' : 'active'

    const combat: CombatState = {
      id: `c-${state.nextReportNo}`,
      ...(gameRule(state, 'escapeDc') ? { fleeDcMod: gameRule(state, 'escapeDc') } : {}),
      ...(difficultyOf(state) !== 'normal' ? { difficulty: difficultyOf(state) } : {}),
      location: state.location,
      startTime: { ...state.time },
      round: 1,
      order,
      turn: 0,
      combatants: fighters,
      timeline: [],
      status: 'ongoing',
      ...(opts.lustOnly ? { lustOnly: true } : {}),
      grid,
      phase,
      startHp: Object.fromEntries(fighters.map((f) => [f.id, f.hp])),
      startStamina,
      ...(staminaChanges.length ? { staminaChanges } : {}),
      affinity: {},
      ...(opts.intent ? { intent: opts.intent } : {}),
      ...(opts.questId ? { questId: opts.questId } : {}),
      ...(opts.story ? { story: opts.story } : {}),
      ...(opts.scriptedDefeat ? { scriptedDefeat: true } : {}),
      ...(opts.subdueFoes ? { subdueFoes: true } : {}),
      ...(opts.safeDefeat ? { safeDefeat: true } : {}),
      ...(opts.capture ? { capture: true } : {}),
      ...(opts.scene ? { scene: opts.scene } : {}),
      ...(opts.cell ? { cell: opts.cell } : {}),
      ...(opts.extraCells?.length ? { extraCells: opts.extraCells } : {}),
      ...(opts.dark ? { dark: true } : {}),
      ...(opts.aggressor ? { aggressor: opts.aggressor } : {}),
      ...(opts.unseen ? { unseen: true } : {}),
      ...(opts.arena ? { arena: opts.arena } : {}),
      ...(joinedAllies.length ? { jointBattle: opts.jointBattle ?? 'nearby' } : {}),
      ...(opts.supportRewardCc ? { supportRewardCc: opts.supportRewardCc } : {}),
    }
    pushStaminaLog(combat, '進入戰鬥消耗體力', staminaChanges, state.party)
    if (babyCarriers.length > 0) {
      for (const carrier of babyCarriers) {
        const babyNames = carriedChildrenOf(state, carrier.id).map((k) => k.name).join('、') || '寶寶'
        push(combat, {
          actor: carrier.id,
          action: emergencyCarrierFight
            ? `${carrier.name}懷抱著${babyNames}且身邊無人可替代，只得單手護著寶寶勉強迎戰（命中 -3、迴避 -3）！`
            : `${carrier.name}正懷抱著${babyNames}，退至後方守護寶寶，無法參與本次戰鬥。`,
          result: 'none',
        })
      }
    }
    // 合戰增援寫入戰鬥紀錄（明確列出誰加入了戰鬥！）
    for (const ally of joinedAllies) {
      push(combat, {
        actor: ally.id,
        action: opts.jointBattle === 'support'
          ? '正在此地激戰，你趕來支援並肩作戰！'
          : '在附近聽見交鋒聲，主動加入了戰鬥！（友軍）',
        result: 'none',
        joinAlly: true,
      })
    }
    const lustMult = gameRule(state, 'lustMult')
    combat.lustMult = lustMult
    const climaxHp = { party: gameRule(state, 'climaxHpParty') / 100, minion: gameRule(state, 'climaxHpMinion') / 100, boss: gameRule(state, 'climaxHpBoss') / 100 }
    if (Object.values(climaxHp).some((v) => v !== 0.33)) combat.climaxHp = climaxHp
    if (lustMult > 0) {
      for (const f of fighters) {
        const member = state.party.find((m) => m.id === f.id) ?? (f.npcId ? characterFor(state, npcRecord(state, f.npcId)!) : undefined)
        const stats = member ? lewdPowerOf(member) : undefined
        const schools = member ? lustTotals(member) : undefined
        const lc = lewdRules.combat
        // 順從每 submission_per 點，傷害轉成慾望的比例 + submission_convert（只在有轉換的狀態時才吃到）
        const submissionConvert = Math.floor((stats?.submission ?? 0) / (lc.submission_per || 20)) * (lc.submission_convert ?? 0)
        // 造成的慾望：曝露名聲、衣物曝露度、敏感、流派特質，加上淫服、淫紋與寄生物的雙面效應（和原版 state-D72YlfcK.js 一致）
        const baseExpBonus = member ? Math.floor(exposureAt(state, member.id, locationById(state.location).region) / (lc.exposure_per || 25)) : 0
        const lustBonus = baseExpBonus + Math.floor(baseExpBonus * (schools?.exposure ?? 0)) + Math.floor((member ? exposureLevel(member) : 0) * (schools?.exposure_level ?? 0)) + Math.floor((stats?.sensitivity ?? 0) / 25) * Math.floor(schools?.sensitivity_bonus ?? 0) + (member ? outfitCombat(member).lustBonus + tattooLust(member).bonus + parasiteTwoFace(member).lustBonus : 0)
        f.lustMods = { floor: schools?.floor ?? 0, taken: (stats ? (lc.sensitivity_base ?? 0.75) + stats.sensitivity / (lc.sensitivity_div || 200) : 1) * Math.max(0, 1 + (schools?.taken ?? 0)), self: ((stats?.lewdness ?? 0) >= (lc.self_gain_lewd ?? 60) ? 1 + (lc.self_gain_bonus ?? 0.25) : 1) + (schools?.self ?? 0), decay: Math.max(0, 1 - (stats?.lewdness ?? 0) / (lc.lewd_decay_div || 200)), calm: schools?.calm ?? 0, burst: schools?.burst ?? 0, convert: (schools?.convert ?? 0) + submissionConvert, relief: schools?.relief ?? 0, bonus: lustBonus, critConvert: schools?.crit_convert ?? 0, regen: schools?.regen ?? 0, climaxHeal: schools?.climax_heal ?? 0, wounded: schools?.wounded, pc: member?.isPlayer, affinity: member?.affinity }
        // 奴之誓：主人在同一個戰場上（同陣營、不是自己）才把流派的 master 修正加進戰鬥數值
        const masterId = member ? contractOf(member)?.master : undefined
        const masterHere = !!masterId && fighters.some((x) => x.side === f.side && x !== f && (x.id === masterId || x.npcId === masterId))
        // 戰鬥加值的六大來源（原版 Jj）：流派（奴之誓、有上鎖的拘束具）、宿主、雙面效應、淫服、懷孕、寄生物。
        // 拘束具要上了鎖、又修了流派才有增益（原版開戰時 Jj 併流的 bound），少了這一項開戰就少一截
        const twoFace = member ? twoFaceCombat(member, state) : codeTwoFaceNone
        for (const { mods: m } of combatModSources(member, masterHere, twoFace)) {
          for (const [k, v] of Object.entries(m) as [keyof Mods, number][]) if (v) f.baseMods[k] = (f.baseMods[k] ?? 0) + v
        }
        // 雙面效應的先攻與免疫（原版同一個 g：initiative 加上去、immune 直接蓋掉）
        f.initiative += twoFace.initiative
        if (twoFace.immune.length) f.immune = [...new Set([...(f.immune ?? []), ...twoFace.immune])]
        // 懷孕後期的雙面效應：有隊友倒下時才生效的那一組（pregCombat.ts）
        const pregnant = member ? pregnancyTwoFace(member) : { allyDown: undefined }
        if (pregnant.allyDown) f.lustMods.allyDown = pregnant.allyDown
        let max = lustMaxFor(f.level) + Math.floor((stats?.endurance ?? 0) / (lewdRules.combat.endurance_max_div || 2))
        if (f.side === 'enemy' && (f.boss || f.headliner)) {
          const encounterIds = new Set<string>()
          for (const region of geography.regions) for (const group of wildEncounters(region.id)) for (const [id] of group) encounterIds.add(id)
          for (const table of Object.values(dungeonEncounters)) for (const layer of DUNGEON_LAYER_IDS) for (const group of table[layer] ?? []) for (const [id] of group) encounterIds.add(id)
          const ordinary = [...encounterIds].map((id) => enemies[id]).filter((e): e is EnemyDef => !!e && !isLayerBoss(e.id) && !isWorldBossEnemy(e.id))
          const nearest = ordinary.reduce((level, e) => Math.abs(e.level - f.level) < Math.abs(level - f.level) ? e.level : level, ordinary[0]?.level ?? f.level)
          const peers = ordinary.filter((e) => e.level === nearest).map((e) => e.hp).sort((a, b) => a - b)
          const typical = Math.max(1, Math.round((peers[Math.floor(peers.length / 2)] ?? 1) * Math.max(1, f.level) / Math.max(1, nearest)))
          max = Math.round(max * Math.max(1, Math.sqrt(f.maxHp / typical)) * gameRule(state, 'bossLustPct') / 100)
        }
        if (f.defId && !f.boss && !f.headliner) max = Math.round(max * (difficultyFor(diff, f.defId).lust ?? 1))
        // 壯陽燉肉等狀態（combat_lust_max）：本場戰鬥的慾望上限乘算（原版順序：耐力之後、流派之前）
        const conditionMax = member ? member.status.reduce((sum, id) => sum + (companionRules.conditions[id]?.combat_lust_max ?? 0), 0) : 0
        if (conditionMax) max = Math.round(max * (1 + conditionMax))
        // 流派的慾望上限加成（加算，和原版一樣單獨四捨五入）
        max += Math.round((schools?.max ?? 0) + Math.floor((stats?.endurance ?? 0) / 20) * (schools?.endurance_max ?? 0) + (member && lockedBound(member) ? schools?.bound_max ?? 0 : 0))
        // 淫紋：獨立的慾望上限倍率（原版 Di(s).max，乘在流派之後）
        const tattoo = member ? tattooLust(member) : { max: 0, bonus: 0 }
        if (tattoo.max) max = Math.round(max * (1 + tattoo.max))
        f.lustMax = Math.max(1, max)
        // 淫亂每 lewd_start_per 點，開戰帶上限 lewd_start_ratio 的慾望
        const lewdStart = Math.round(f.lustMax * Math.floor((stats?.lewdness ?? 0) / (lc.lewd_start_per || 20)) * (lc.lewd_start_ratio ?? 0.05))
        f.lust = Math.max(lustFloor(f), lewdStart, member?.status.includes('aroused') ? Math.round(f.lustMax * (combatRules.lust?.aroused_start ?? 0.2)) : f.traits?.includes('rut') ? Math.round(f.lustMax * (combatRules.lust?.rut_start ?? 0.3)) : 0)
        // 失控：還沒馴服的寄生物在高的階段，開戰時帶著慾望（原版 xK(s)）
        const startLust = member ? parasiteStartLust(member) : 0
        if (startLust) f.lust = Math.max(f.lust, Math.round(f.lustMax * startLust))
        if (member && inPark(state)) f.lust = Math.max(f.lust, Math.round(f.lustMax * parkLust(state, member.id)))
        f.climaxes = 0
      }
    }
    for (const f of fighters) {
      if (f.defId && f.resist.lust === undefined) f.resist.lust = combatRules.lust?.kind_resist[enemies[f.defId]?.kind ?? ''] ?? 0
      if (f.traits?.includes('young')) f.resist.lust = -1
      if (f.side === 'enemy' && (lustMult === 0 || f.traits?.includes('young') || !tagsAllowed(['pc_unwilling']))) f.abilities = f.abilities.filter((id) => !isLustAbility(abilities[id]))
    }
    // 開戰前清掉任何殘留的全屏過場動畫（例如序章天降龍焰過場），避免遮蓋整個戰鬥介面
    if (state.pendingCutscene) delete state.pendingCutscene
    state.combat = combat
    if (phase === 'active') {
      triggerCombatStart(combat, triggerHost, rng)
      if (!beginTurn(combat, rng)) nextTurn(combat, rng)
      runEnemyTurns(combat, rng)
      // 園區的魅氣是下限：開場的回合消退不該把帶進來的魅氣吃掉
      if (inPark(state)) {
        for (const c of combat.combatants) {
          if (c.side !== 'party' || !c.lustMax) continue
          const m = state.party.find((p) => p.id === c.id)
          if (m) c.lust = Math.max(c.lust ?? 0, Math.round(c.lustMax * parkLust(state, m.id)))
        }
      }
      applyDefeatStamina(state, combat)
    }
    return combat
  })
}

/** 沒有角色資料（怪物、現場生成的敵人）時的空雙面效應 */
const codeTwoFaceNone: TwoFace = { mods: {}, initiative: 0, immune: [], active: [], raw: {}, rawInitiative: 0, caps: { stat: 0, ap: 0, init: 0 }, keyCaps: {} }

/**
 * 戰鬥加值的來源（原版 Jj）：流派（奴之誓、有上鎖的拘束具）、宿主、雙面效應、淫服、懷孕、寄生物。
 * 開戰時逐項加進 baseMods，角色卡也列一樣的來源；慾望戰鬥關著時呼叫端不會用。
 */
function combatModSources(c: Character | undefined, masterPresent: boolean, twoFace: TwoFace = codeTwoFaceNone): { src: string; mods: Mods }[] {
  if (!c) return []
  const totals = lustTotals(c)
  const school: Mods = {}
  for (const m of [masterPresent ? totals.master : {}, lockedBound(c) ? totals.bound : {}]) {
    for (const [k, v] of Object.entries(m) as [keyof Mods, number][]) if (v) school[k] = (school[k] ?? 0) + v
  }
  return [
    { src: '流派', mods: school },
    { src: '宿主', mods: hostMods(c) },
    { src: '雙面效應', mods: twoFace.mods },
    { src: '淫服', mods: outfitCombat(c).mods },
    { src: '懷孕', mods: pregnancyTwoFace(c).mods },
    { src: '寄生物', mods: parasiteTwoFace(c).mods },
  ]
}

/**
 * 角色卡、角色詳情、酒館招募預覽的戰鬥加值：和開戰時一樣，除了裝備、特質與狀態，
 * 再加上精力、玻璃大砲，以及流派、宿主、雙面效應、淫服、懷孕、寄生物（原版 Yj）。
 */
export function fieldCombatBonuses(state: GameState | null | undefined, c: Character): ReturnType<typeof combatBonuses> {
  const base = combatBonuses(c)
  const extras: { src: string; mods: Mods }[] = []
  const stamina = staminaCheckBonus(c)
  if (stamina) extras.push({ src: '精力', mods: { hit: stamina, save: stamina } })
  const gc = glassCannonRules(state)
  if (gc.party_hit_bonus) extras.push({ src: '玻璃大砲', mods: { hit: gc.party_hit_bonus } })
  if (state && gameRule(state, 'lustMult') > 0) {
    // 奴之誓：主人在隊伍裡（還站著、不是隨行者）才算
    const master = contractOf(c)?.master
    const masterHere = !!master && state.party.some((m) => m.id === master && m.hp > 0 && !isNoncombatant(m))
    extras.push(...combatModSources(c, masterHere, twoFaceCombat(c, state)))
  }
  const out = {} as Record<BonusKey, { total: number; parts: BonusPart[] }>
  for (const k of Object.keys(base) as BonusKey[]) {
    const parts = [...base[k].parts, ...extras.map(({ src, mods }) => ({ src, v: mods[k] ?? 0 })).filter((p) => p.v)]
    const total = parts.reduce((sum, p) => sum + p.v, 0)
    out[k] = {
      parts,
      total: k === 'ap_regen'
        ? Math.min(combatRules.ap.total_regen_cap ?? 6, Math.max(0, total))
        : total,
    }
  }
  return out
}

/** circles：魔力封印下最多能施放幾環（slavery.ts 的 spellCapFor，和主人越親近越鬆） */
function fromCharacter(c: Character, rng: Rng, loadoutCap: LoadoutArg, circles = 9, state?: Pick<GameState, 'options'> | null): Combatant {
  const gear = gearAffinities(c)
  const armor = armorDef(c.armor)
  const apMax = apMaxFor(c.level, attrsOf(c))
  const cls = classDef(c.class).threat ?? { start: 0, mult: 1 }
  // 防具與武器的類型、其他裝備（盾牌等）的仇恨加減
  const worn = gearBonuses(c)
  const threatMult = cls.mult * (1 + (armor.threat ?? 0) + (weaponFor(c).threat ?? 0) + worn.threat)
  // 裝備（盾、部位防具、飾品、材料與附魔）的減傷和身體防具一樣只擋物理；特質與狀態的減傷擋所有傷害
  const gearDr = worn.mods.dr ?? 0
  // 非戰鬥狀態（用餐、喝酒、磨利武器……）帶進戰鬥的加減與暫時生命
  const mods: Mods = { ...gear.mods }
  if (gearDr) mods.dr = (mods.dr ?? 0) - gearDr
  if (mods.dr === 0) delete mods.dr
  let tempHp = 0
  for (const s of c.status) {
    const def = companionRules.conditions[s]
    if (!def) continue
    for (const [k, v] of Object.entries(def.combat_mods ?? {})) mods[k as keyof Mods] = (mods[k as keyof Mods] ?? 0) + (v ?? 0)
    tempHp = Math.max(tempHp, def.combat_temp_hp ?? 0)
  }
  // 戰鬥外施放的護盾（fieldCast.ts）
  tempHp = Math.max(tempHp, c.tempHp ?? 0)
  const staminaMod = staminaCheckBonus(c)
  if (staminaMod) {
    mods.hit = (mods.hit ?? 0) + staminaMod
    mods.save = (mods.save ?? 0) + staminaMod
  }
  const gc = glassCannonRules(state)
  if (gc.party_hit_bonus) mods.hit = (mods.hit ?? 0) + gc.party_hit_bonus
  // 懷孕的雙面效應改由 combatModSources 併入（原版 Jj 的「懷孕」一項），這裡不能重複算
  const abilityOverrides: Record<string, AbilityDef> = {}
  if (c.evolvedSkills) {
    for (const [abId, evo] of Object.entries(c.evolvedSkills)) {
      const baseAb = abilities[abId]
      if (baseAb) abilityOverrides[abId] = resolveEvolvedAbility(baseAb, evo)
    }
  }
  const { triggers: gearTriggers, activeSets } = collectEquippedTriggersAndSets(c)
  const gearSets = activeSets.map((s) => s.id)
  return {
    threat: Math.round(cls.start * threatMult * (1 + (gear.mods.threat ?? 0))), threatMult,
    id: c.id, name: c.name, side: 'party', classId: c.class,
    ...(c.subclass ? { subclass: c.subclass } : {}),
    ...(Object.keys(abilityOverrides).length ? { abilityOverrides } : {}),
    ...(gearTriggers.length ? { gearTriggers } : {}),
    ...(gearSets.length ? { gearSets } : {}),
    level: c.level, attrs: attrsOf(c), prof: proficiency(c.level),
    // 產後虛弱：戰鬥中生命上限變低（docs/FAMILY.md 第 6 節）
    hp: Math.min(c.hp, Math.round(c.maxHp * postpartumMaxHp(c))), maxHp: Math.round(c.maxHp * postpartumMaxHp(c)), staminaMod, tempHp,
    ap: apMax, apMax, apRegen: apRegenFor(c.level),
    // 魔導束縛契約：只能施放封印允許的環數以下的法術
    slots: slotsLeft(c).slice(0, circles),
    slotMax: slotMaxFor(c.class, c.level, attrsOf(c), c.subclass).slice(0, circles),
    // 技能攜帶上限：只帶攜帶中的技能與法術（戲法全帶）
    abilities: [...new Set([...carriedAbilities(c, loadoutCap), ...parasiteAbilities(c), ...lactationAbilities(c), ...(state && gameRule(state, 'lustMult') > 0 ? schoolAbilities(c) : [])])],
    weapon: weaponFor(c), armorEvade: armor.evade, armorDr: armor.dr + gearDr,
    ...(armor.dex_cap !== undefined ? { armorDexCap: armor.dex_cap } : {}),
    resist: gear.resist, offense: gear.offense, baseMods: mods,
    castingAttr: castingAttr(c.class, c.subclass),
    statuses: [],
    // 特質：先攻與各屬性豁免的加值
    initiative: roll(rng, '1d20').total + mod(attrOf(c, 'dex')) + checkBonus(c, { context: 'initiative', attr: 'dex' }),
    saveBonus: Object.fromEntries(ATTR_IDS.map((a) => [a, perkModifiers(c, { context: 'save', attr: a }).reduce((s, x) => s + x.value, 0)])) as Partial<Record<AttrId, number>>,
    usedTurn: {}, usedCombat: {}, usedRest: { ...c.usesPerRest },
    gcHitApplied: gc.party_hit_bonus,
    ...(Math.abs(gc.party_damage_mult - 1) > 0.001 ? { dmgMult: gc.party_damage_mult } : {}),
    ...(bindsOf(c).some((b) => b.kind === 'hands') ? { handsBound: true } : {}),
    ...(contractOf(c) ? { slave: true } : {}),
  }
}

/**
 * 一隻怪物上場。難度係數（diff）乘在最大生命與造成的傷害上（普通難度是 1，和沒有這個規則時一樣；頭目與各區域的小怪各有一組，見 difficultyFor）；
 * 生命先乘難度再套特徵，兩邊的倍率因此是相乘的。敵對的 NPC（冒險者）不受難度影響——他們的生命是自己的角色資料。
 */
function fromEnemy(id: string, defId: string, suffix: string, rng: Rng, bonus = 0, diff: DifficultyDef = DIFFICULTY_DEFS.normal, rutMult = 1, exclude: string[] = [], isElite = false, state?: Pick<GameState, 'options'> | null): Combatant {
  const def = enemies[defId]
  if (!def) throw new Error(`unknown enemy: ${defId}`)
  const coef = difficultyFor(diff, defId)
  const gc = glassCannonRules(state)
  const isSpecialBoss = defId === 'cave_bonebreaker_troll'
  const isBoss = isLayerBoss(defId) || isWorldBossEnemy(defId) || isSpecialBoss
  const isEliteUnit = isElite && !isBoss
  // 精英格怪物不再靠隱藏傷害倍率拉高，直接反映在真實生命、護甲、命中與基礎傷害上
  const hp = Math.max(1, Math.round(def.hp * coef.hp * (isEliteUnit ? 1.75 : 1)))
  const gcDmg = isBoss ? gc.boss_damage_mult : isEliteUnit ? gc.elite_damage_mult : gc.enemy_damage_mult
  const gcHit = isBoss ? gc.boss_hit_bonus : isEliteUnit ? gc.elite_hit_bonus : gc.enemy_hit_bonus
  const totalDmgMult = coef.damage * gcDmg
  const enemyOffense: AffinityMap = { ...(def.offense ?? {}) }
  const eliteMods: Partial<Mods> = isEliteUnit
    ? { hit: 1, damage: Math.max(2, Math.round(def.level * 0.7)) }
    : {}
  const baseMods: Partial<Mods> = {
    ...(eliteMods.damage ? { damage: eliteMods.damage } : {}),
    ...((gcHit + (eliteMods.hit ?? 0)) ? { hit: gcHit + (eliteMods.hit ?? 0) } : {}),
  }
  const isWorldBoss = isWorldBossEnemy(defId)
  const defaultApRegen = isWorldBoss
    ? Math.min(6, Math.max(3, 2 + Math.floor(def.level / 6)))
    : (def.level >= 16 ? 4 : def.level >= 8 ? 3 : combatRules.ap.regen)
  const initAi: MonsterAi | undefined = (def.ignore_threat || def.ai_prefer || def.ai_style === 'backline_hunter')
    ? {
        ...(def.ignore_threat || def.ai_style === 'backline_hunter' ? { ignore_threat: true, focus: 0 } : {}),
        ...(def.ai_prefer ? { prefer: def.ai_prefer } : def.ai_style === 'backline_hunter' ? { prefer: 'backline' } : {}),
      }
    : undefined
  const c: Combatant = {
    id, name: def.name + suffix, side: 'enemy', level: def.level, attrs: { ...def.attrs }, prof: proficiency(def.level),
    hp, maxHp: hp, tempHp: 0,
    ap: def.ap, apMax: def.ap, apRegen: def.ap_regen ?? defaultApRegen,
    slots: [], slotMax: [], abilities: [...(def.abilities ?? [])],
    weapon: { name: '攻擊', ...def.weapon, range: def.weapon.range ?? inferEnemyWeaponRange(defId, def.name, def.weapon.type, def.weapon.attr) }, armorEvade: def.evade, armorDr: def.dr + (isEliteUnit ? 1 : 0),
    resist: { ...(def.resist ?? {}) }, offense: enemyOffense, baseMods,
    castingAttr: 'fai',
    statuses: [],
    initiative: roll(rng, '1d20').total + mod(def.attrs.dex) + (def.init_bonus ?? 0),
    usedTurn: {}, usedCombat: {}, usedRest: {},
    defId, threat: 0, threatMult: 1,
    ...(initAi ? { ai: initAi } : {}),
    ...(def.move_bonus ? { moveBonus: def.move_bonus } : {}),
    ...(def.ai_style ? { aiStyle: def.ai_style } : {}),
    ...(def.footprint ? { footprint: { ...def.footprint } } : {}),
    ...(def.ability_hp_below && Object.keys(def.ability_hp_below).length ? { hpGates: { ...def.ability_hp_below } } : {}),
    ...(isBoss ? { boss: true } : {}),
    ...(isEliteUnit ? { elite: true } : {}),
    ...(isWorldBoss ? { headliner: true } : {}),
    gcHitApplied: gcHit,
    ...(Math.abs(totalDmgMult - 1) > 0.001 ? { dmgMult: totalDmgMult } : {}),
    ...(coef.damage !== 1 ? { diffDmgMult: coef.damage } : {}),
  }
  // 緋夢樂園與底下兩座遺跡的怪（lp_、禁果庭園 fg_、歡愉秘宮 pp_）與魔族不會是年幼的（和淫鬥場的對手一樣）
  const noYoung = /^(lp|fg|pp)_/.test(defId) || def.kind === 'demon'
  // 層主與世界 Boss 只會生成正面強化詞條（如巨大、硬殼、暴怒、敏捷等），絕不生成受傷、年幼、年老、怯懦等負面詞條！
  // 序章洞窟支線 Boss 走精調固定數值、絕不逃跑，避免隨機詞條導致怯懦逃跑或數值暴走破壞 1人/2人/3人 平衡曲線
  if (isSpecialBoss) {
    c.ai = { ...(c.ai ?? {}), never_flee: true }
  } else {
    const isBossUnit = !!c.boss || isWorldBossEnemy(defId)
    const bossExclude = isBossUnit ? ['wounded', 'young', 'old', 'timid', 'rut'] : []
    const finalExclude = [...new Set([...exclude, ...(noYoung ? ['young'] : []), ...bossExclude])]
    applyTraits(c, rollTraits(rng, def, bonus, rutMult, finalExclude))
  }
  return c
}

// ---- 怪物的特徵與狀態 ----

/** 這場戰鬥是不是在 BOSS 格（層主格、特殊地圖的 BOSS 格）開打的 */
function bossCellOf(state: GameState, opts: CombatOptions): boolean {
  const area = opts.cell ? state.areas?.[opts.cell.area] : undefined
  return !!area && area.cells[opts.cell!.y * area.width + opts.cell!.x]?.kind === 'boss'
}

/** 這場戰鬥是不是在強敵／精英格（elite）開打的 */
function eliteCellOf(state: GameState, opts: CombatOptions): boolean {
  const area = opts.cell ? state.areas?.[opts.cell.area] : undefined
  return !!area && area.cells[opts.cell!.y * area.width + opts.cell!.x]?.kind === 'elite'
}

/** 開戰的位置讓特徵比較容易出現：冒險區域越深越容易，層主最容易 */
function traitBonus(state: GameState, opts: CombatOptions): number {
  const b = monsterTraits.roll.bonus
  const p = state.position
  const area = p ? state.areas?.[p.area] : undefined
  if (!area) return b.wild ?? 0
  const cell = opts.cell ? area.cells[opts.cell.y * area.width + opts.cell.x] : undefined
  if (cell?.kind === 'boss') return b.boss ?? 0
  if (area.kind === 'dungeon') return b[DUNGEON_LAYER_IDS[area.layer ?? 0] ?? 'deep'] ?? b.deep ?? 0
  return b.wild ?? 0
}

/**
 * 擲出怪物的特徵：資料上固定的特徵，加上 0～max 個隨機特徵（互斥的不會同時出現；發情要怪物有 rut 旗標）。
 * rutMult：「發情」的權重倍率（魅氣濃度，charm.ts）
 */
export function rollTraits(rng: Rng, def: Pick<EnemyDef, 'traits' | 'rut'>, bonus = 0, rutMult = 1, exclude: string[] = []): string[] {
  const r = monsterTraits.roll
  const out = [...(def.traits ?? [])]
  for (let i = 0; i < r.max; i++) {
    if (!rng.chance(r.chance + bonus)) break
    const pool = Object.entries(monsterTraits.traits).filter(([id, t]) =>
      !out.includes(id) && !exclude.includes(id)
      && !(t.excludes ?? []).some((x) => out.includes(x))
      && !out.some((o) => monsterTraits.traits[o]?.excludes?.includes(id))
      && (!t.requires || !!def[t.requires]))
    if (!pool.length) break
    out.push(weightedPick(rng, Object.fromEntries(pool.map(([id, t]) => [id, id === 'rut' ? t.weight * rutMult : t.weight]))))
  }
  return out
}

/** 把特徵套到戰鬥中的怪物上：能力值、行為與名稱 */
export function applyTraits(c: Combatant, traits: string[]) {
  if (!traits.length) return
  const ai: MonsterAi = { ...(c.ai ?? {}) }
  let hpRatio = 1
  for (const id of traits) {
    const t = monsterTraits.traits[id]
    if (!t) continue
    if (t.hp_mult) c.maxHp = Math.max(1, Math.round(c.maxHp * t.hp_mult))
    if (t.hp_ratio) hpRatio = Math.min(hpRatio, t.hp_ratio)
    for (const [k, v] of Object.entries(t.mods ?? {})) c.baseMods[k as keyof Mods] = (c.baseMods[k as keyof Mods] ?? 0) + (v ?? 0)
    if (t.ap) {
      c.apMax += t.ap
      c.ap += t.ap
    }
    if (t.initiative) c.initiative += t.initiative
    mulResist(c.resist, t.resist)
    for (const [k, v] of Object.entries(t.offense ?? {})) c.offense[k] = (c.offense[k] ?? 0) + (v ?? 0)
    if (t.xp_mult) c.xpMult = (c.xpMult ?? 1) * t.xp_mult
    if (t.ai?.focus !== undefined && !ai.ignore_threat) ai.focus = (ai.focus ?? 1) * t.ai.focus
    if (t.ai?.prefer && !ai.prefer) ai.prefer = t.ai.prefer
    if (t.ai?.flee_below) ai.flee_below = Math.max(ai.flee_below ?? 0, t.ai.flee_below)
    if (t.ai?.never_flee) ai.never_flee = true
    if (t.ai?.lust) ai.lust = (ai.lust ?? 1) * t.ai.lust
    for (const id of t.abilities ?? []) if (abilities[id] && !c.abilities.includes(id)) c.abilities.push(id)
  }
  if (ai.never_flee) delete ai.flee_below
  c.hp = Math.max(1, Math.round(c.maxHp * hpRatio))
  c.ai = ai
  c.traits = traits
  c.name = `${traits.map((id) => monsterTraits.traits[id]?.name ?? id).join('・')}的${c.name}`
}

// ---- 查詢 ----

export function combatant(combat: CombatState, id: string): Combatant {
  const c = combat.combatants.find((x) => x.id === id)
  if (!c) throw new Error(`unknown combatant: ${id}`)
  return c
}

/** 我方是否處於「瀕死」狀態（生命值 < 1，可為負數，可被隊友治療救起或遭敵人補刀倒地） */
export function isDying(c: Combatant): boolean {
  return c.side === 'party' && c.vitalState === 'dying' && !c.fled
}

/** 是否已徹底倒地／陣亡（不能再行動，一般治療無法直接喚醒） */
export function isDowned(c: Combatant): boolean {
  return c.vitalState === 'downed' || (c.hp <= 0 && !isDying(c))
}

/** 是否仍站立並可正常行動（不含瀕死與倒地） */
export function isActive(c: Combatant): boolean {
  return c.hp > 0 && !c.fled && !c.vitalState
}

export function currentActor(combat: CombatState): Combatant | null {
  if (combat.status !== 'ongoing') return null
  const id = combat.order[combat.turn]
  return id ? combatant(combat, id) : null
}

function foesOf(combat: CombatState, c: Combatant) {
  return combat.combatants.filter((x) => x.side !== c.side && (isActive(x) || (c.side === 'enemy' && isDying(x))))
}

function alliesOf(combat: CombatState, c: Combatant) {
  return combat.combatants.filter((x) => x.side === c.side && isActive(x))
}

function healableAlliesOf(combat: CombatState, c: Combatant) {
  return combat.combatants.filter((x) => x.side === c.side && (isActive(x) || isDying(x)))
}

export function weaponAttackApCost(actor?: Combatant, consumeDiscount = false): number {
  const base = combatRules.action_costs.weapon_attack
  if (!actor || base <= 1) return base
  const discount = subclassWeaponAttackApDiscount(actor, consumeDiscount)
  return discount > 0 ? Math.max(1, base - discount) : base
}

export function abilityApCost(a: AbilityDef, actor?: Combatant, consumeDiscount = false): number {
  let base: number
  if (a.ap !== undefined) base = a.ap
  else if (a.type === 'cantrip') base = 0
  else if (a.type === 'spell') base = combatRules.action_costs.spell_by_circle[(a.circle ?? 1) - 1] ?? 3
  else base = combatRules.action_costs.weapon_attack
  if (actor && base > 1) {
    const discount = subclassAbilityApDiscount(actor, a, consumeDiscount)
    if (discount > 0) base = Math.max(1, base - discount)
  }
  return base
}

// ---- 戰棋網格查詢輔助 ----

export function weaponRangeOf(actor: Combatant): number {
  return Math.max(1, actor.weapon.range ?? 1)
}

export function abilityRangeOf(actor: Combatant, a: AbilityDef): number {
  return abilityRangeFor(a, weaponRangeOf(actor))
}

/** 該角色是否被束縛／暈眩而無法移動（倒地僅扣半移動力，不等同束縛） */
export function isRooted(actor: Combatant): boolean {
  for (const s of actor.statuses) {
    const def = statusDef(s.id)
    if (def.control === 'stun') return true
    if (s.id === 'restrained' || s.id === 'entangled' || s.id === 'pinned' || s.id === 'grappled') return true
    if (def.struggle) return true
  }
  return false
}

function occupiedSets(combat: CombatState, actor: Combatant): { all: Set<string>; allies: Set<string> } {
  const all = new Set<string>()
  const allies = new Set<string>()
  for (const c of combat.combatants) {
    if ((!isActive(c) && !isDying(c)) || !c.pos || c.id === actor.id) continue
    for (const cell of footprintCells(c.pos, c.footprint)) {
      const k = posKey(cell.x, cell.y)
      all.add(k)
      if (c.side === actor.side) allies.add(k)
    }
  }
  return { all, allies }
}

/** 兼容舊存檔：若進行中的戰鬥尚未有 grid，即席補建一份 */
export function ensureCombatGrid(combat: CombatState): BattleGrid {
  if (combat.grid) {
    // 兼容舊存檔：若先前在灰石堡洞窟等特殊地圖存下非法主題（如 cave），自動修復為合法主題以免 3D 高低差崩潰
    combat.grid.theme = normalizeBattleTheme(combat.grid.theme)
    for (const c of combat.combatants) {
      if (!c.pos) c.pos = { x: c.side === 'party' ? 2 : 8, y: 3 }
      if (c.moveMax === undefined) c.moveMax = moveRangeFor(c.attrs.dex) + (c.moveBonus ?? 0)
      if (c.moveLeft === undefined) c.moveLeft = c.moveMax
    }
    return combat.grid
  }
  const theme = battleThemeFor(combat.location, combat.scene, !!combat.arena)
  const fallbackRng = new Rng(combat.id.split('').reduce((a, ch) => ((a * 31 + ch.charCodeAt(0)) >>> 0), 1337) || 1)
  const grid = generateBattleGrid(fallbackRng, theme, false, undefined, {
    participantCount: combat.combatants.length,
    hasGiant: combat.combatants.some((f) => (f.footprint?.w ?? 1) > 1 || (f.footprint?.h ?? 1) > 1),
  })
  const pos = assignInitialPositions(
    grid,
    combat.combatants.map((f) => ({
      id: f.id, side: f.side, weaponRange: weaponRangeOf(f),
      hasSpells: f.slotMax.some((x) => x > 0), footprint: f.footprint,
    })),
    false,
  )
  for (const c of combat.combatants) {
    c.pos = pos.get(c.id) ?? { x: c.side === 'party' ? 5 : 6, y: 3 }
    c.moveMax = moveRangeFor(c.attrs.dex)
    c.moveLeft = c.moveMax
  }
  combat.grid = grid
  return grid
}

/** 判斷該能力是否為近戰範圍攻擊（例如橫掃、旋風斬等周身武器斬擊，禁止跨高度命中） */
export function isMeleeAoeAbility(a: AbilityDef): boolean {
  if (!a.aoe || a.aoe.shape !== 'self_area') return false
  if (a.target === 'all_allies' || a.target === 'self') return false
  if (a.damage?.some((d) => d.weapon)) return true
  return a.type === 'skill' && a.aoe.radius <= 1 && !!a.damage?.length
}

/** 檢查目標是否在射程內、符合高度規則（近戰不可跨高度攻擊）且具視線 */
export function isInRange(
  combat: CombatState,
  actor: Combatant,
  target: Combatant,
  range: number,
  ignoreLos = false,
  blockCrossElevation?: boolean,
): boolean {
  if (!combat.grid || !actor.pos || !target.pos) return true
  if (range <= 0) return actor.id === target.id
  if (unitGridDist(actor.pos, actor.footprint, target.pos, target.footprint) > range) return false
  // 近戰攻擊／近戰技能（射程 ≤ 2 對敵攻擊）無法跨高度攻擊（低打高、高打低皆不行）
  const restrictElev = blockCrossElevation ?? (range >= 1 && range <= 2 && actor.side !== target.side)
  if (restrictElev && !canMeleeAcrossElevation(combat.grid, actor.pos, target.pos, actor.footprint, target.footprint, range)) {
    return false
  }
  if (!ignoreLos && range >= 3) {
    const aCells = footprintCells(actor.pos, actor.footprint)
    const tCells = footprintCells(target.pos, target.footprint)
    const hasLos = aCells.some((ac) => tCells.some((tc) => hasLineOfSight(combat.grid!, ac, tc)))
    if (!hasLos) return false
  }
  return true
}

/** BG3 受威脅狀態（Threatened）：同高度 1 格內有仍站立且未暈眩的敵方近戰單位（瀕死／倒地不構成威脅） */
export function isThreatened(combat: CombatState, actor: Combatant): boolean {
  if (!combat.grid || !actor.pos) return false
  return foesOf(combat, actor).some((f) =>
    isActive(f)
    && f.pos
    && unitGridDist(actor.pos!, actor.footprint, f.pos, f.footprint) <= 1
    && canMeleeAcrossElevation(combat.grid!, actor.pos!, f.pos, actor.footprint, f.footprint, 1)
    && !controls(f).has('stun'),
  )
}

/** 取得目前角色本回合移動力內可達的所有格子 */
export function actorReachable(combat: CombatState, actor: Combatant): Map<string, ReachableCell> {
  if (!combat.grid || !actor.pos || !isActive(actor) || isRooted(actor)) return new Map()
  const left = actor.moveLeft ?? moveRangeFor(actor.attrs.dex)
  if (left <= 0) return new Map()
  const { all, allies } = occupiedSets(combat, actor)
  return reachableTiles(combat.grid, actor.pos, left, all, allies, actor.footprint)
}

/** 檢查沿 path 移動時，會觸發哪些敵人的借機攻擊（瀕死／倒地／無反應／已暈眩／純遠程／不同高度皆不觸發） */
export function moveProvokesOpportunity(combat: CombatState, actor: Combatant, path: BattlePos[]): Combatant[] {
  if (!combat.grid || !actor.pos || actor.disengaged || path.length === 0) return []
  const threatenedBy = foesOf(combat, actor).filter((f) =>
    isActive(f) && f.pos && !f.reactionUsed && !controls(f).has('stun') && weaponRangeOf(f) <= 2,
  )
  const triggered: Combatant[] = []
  const seen = new Set<string>()
  let prev = actor.pos
  for (const step of path) {
    for (const foe of threatenedBy) {
      if (seen.has(foe.id) || !foe.pos) continue
      const wasInMelee = unitGridDist(prev, actor.footprint, foe.pos, foe.footprint) <= 1 && canMeleeAcrossElevation(combat.grid, prev, foe.pos, actor.footprint, foe.footprint, 1)
      const nowInMelee = unitGridDist(step, actor.footprint, foe.pos, foe.footprint) <= 1 && canMeleeAcrossElevation(combat.grid, step, foe.pos, actor.footprint, foe.footprint, 1)
      if (wasInMelee && !nowInMelee) {
        seen.add(foe.id)
        triggered.push(foe)
      }
    }
    prev = step
  }
  return triggered
}

/** 推擠目標：同高度相鄰 1 格內的活躍敵人 */
export function shoveTargets(combat: CombatState, actor: Combatant): Combatant[] {
  if (!combat.grid || !actor.pos) return foesOf(combat, actor).filter(isActive)
  return foesOf(combat, actor).filter((f) =>
    isActive(f) && f.pos && unitGridDist(actor.pos!, actor.footprint, f.pos, f.footprint) <= 1 && canMeleeAcrossElevation(combat.grid!, actor.pos!, f.pos, actor.footprint, f.footprint, 1),
  )
}

/** 取得地格類能力（區域 AOE / 瞬移 / 跳躍）可選的合法格子 */
export function validCastTiles(combat: CombatState, actor: Combatant, a: AbilityDef): BattlePos[] {
  const grid = combat.grid
  if (!grid || !actor.pos) return []
  const range = abilityRangeOf(actor, a)
  const { all } = occupiedSets(combat, actor)
  const out: BattlePos[] = []
  const isTeleport = a.move?.kind === 'teleport' || a.move?.kind === 'leap'
  for (let y = 0; y < grid.height; y++) {
    for (let x = 0; x < grid.width; x++) {
      const p = { x, y }
      const d = gridDist(actor.pos, p)
      if (isTeleport) {
        if (d < 1 || d > (a.move?.dist ?? range)) continue
        if (!canOccupyFootprint(grid, p, actor.footprint, all)) continue
        out.push(p)
      } else if (a.aoe) {
        if (a.aoe.shape === 'line' || a.aoe.shape === 'cone') {
          if (d < 1 || d > Math.max(1, a.aoe.radius)) continue
          const t = tileAt(grid, x, y)
          if (t === 'obstacle' || t === 'void') continue
          out.push(p)
        } else {
          if (d > range) continue
          const t = tileAt(grid, x, y)
          if (t === 'obstacle' || t === 'void') continue
          if (!a.ignore_los && range >= 3 && !hasLineOfSight(grid, actor.pos, p)) continue
          out.push(p)
        }
      }
    }
  }
  return out
}

/** 該能力是否屬於可能造成友方傷害的範圍傷害技能（若 aoe.friendly_fire === false 或施法者為塑能學派 Lv.3+，絕不誤傷隊友） */
export function isFriendlyFireAoe(a: AbilityDef, actor?: Combatant): boolean {
  if (!a.aoe || a.target === 'all_allies' || a.target === 'self' || !a.damage?.length) return false
  if (actor && hasEvocationSculptSpells(actor)) return false
  return a.aoe.friendly_fire !== false
}

/** 預覽某格釋放 AOE 能力時的覆蓋格子與將受影響的角色（僅會誤傷友軍的範圍技才包含範圍內隊友） */
export function previewAoeCells(combat: CombatState, actor: Combatant, a: AbilityDef, center: BattlePos): { cells: BattlePos[]; targets: Combatant[] } {
  if (!combat.grid || !actor.pos || !a.aoe) return { cells: [], targets: [] }
  const origin = a.move?.kind === 'leap' ? center : actor.pos
  const rawCells = aoeCells(combat.grid, origin, center, a.aoe)
  // 近戰周身範圍技能（橫掃／旋風斬等）不可跨高度命中，預覽與結算皆過濾異高度格
  const cells = isMeleeAoeAbility(a)
    ? rawCells.filter((p) => canMeleeAcrossElevation(combat.grid!, origin, p))
    : rawCells
  const set = new Set(cells.map((p) => posKey(p.x, p.y)))
  const sculpted = hasEvocationSculptSpells(actor)
  const pool = a.target === 'all_allies'
    ? (a.revive ? combat.combatants.filter((x) => x.side === actor.side && !x.fled) : a.heal ? healableAlliesOf(combat, actor) : alliesOf(combat, actor))
    : a.aoe.friendly_fire === true && !sculpted
      ? combat.combatants.filter((x) => isActive(x) || isDying(x))
      : isFriendlyFireAoe(a, actor)
        ? combat.combatants.filter((x) => (isActive(x) || isDying(x)) && (x.side !== actor.side || x.id !== actor.id))
        : foesOf(combat, actor)
  // 敵人優先排前、被波及的友軍排在後面，檢定順序更直觀
  const targets = pool
    .filter((c) => c.pos && footprintCells(c.pos, c.footprint).some((cell) => set.has(posKey(cell.x, cell.y))))
    .sort((x, y) => Number(x.side === actor.side) - Number(y.side === actor.side))
  return { cells, targets }
}

export function validTargets(combat: CombatState, actorId: string, a?: AbilityDef): Combatant[] {
  const actor = combatant(combat, actorId)
  const range = a ? abilityRangeOf(actor, a) : weaponRangeOf(actor)
  const ignoreLos = !!a?.ignore_los
  const filterByRange = (list: Combatant[]) => {
    if (!combat.grid || !actor.pos) return list
    if (a?.move?.kind === 'charge') {
      const { all, allies } = occupiedSets(combat, actor)
      return list.filter((t) => t.pos && gridDist(actor.pos!, t.pos) <= a.move!.dist && !!chargeDestination(combat.grid!, actor.pos!, t.pos, a.move!.dist, all, allies, actor.footprint, t.footprint))
    }
    return list.filter((t) => isInRange(combat, actor, t, range, ignoreLos))
  }
  switch (a?.target ?? 'enemy') {
    case 'enemy': return filterByRange(foesOf(combat, actor))
    case 'ally': return filterByRange(a?.heal ? healableAlliesOf(combat, actor) : alliesOf(combat, actor))
    case 'ally_or_downed': return filterByRange(combat.combatants.filter((x) => x.side === actor.side && !x.fled))
    default: return []
  }
}

/** 取得參戰者某項能力的實際定義（優先使用玩家自定義進化後的覆寫版本） */
export function combatAbilityDef(actor: Combatant | undefined, id: string): AbilityDef {
  return actor?.abilityOverrides?.[id] ?? abilityDef(id)
}

/** 能力無法使用的原因；可以使用時回傳 null。 */
export function unusableReason(combat: CombatState, actor: Combatant, abilityId: string, circle?: number): string | null {
  const a = combatAbilityDef(actor, abilityId)
  if (!actor.abilities.includes(a.id)) return '尚未學會'
  if ((combat.lustMult ?? 1) === 0 && isLustAbility(a)) return '慾望戰鬥已關閉'
  if (a.lust_cost && a.lust_cost > (actor.lust ?? 0)) return '慾望不足'
  const required = a.requires_lust ?? a.burst?.min_ratio ?? (a.burst ? 0.3 : 0)
  if (required > 0 && required * effectiveLustMax(actor) > (actor.lust ?? 0)) return '慾望不足'
  if (a.purity && (actor.lust ?? 0) > effectiveLustMax(actor) * a.purity.max) {
    return `慾望太高（要在 ${Math.round(a.purity.max * 100)}% 以下）`
  }
  const gate = actor.hpGates?.[a.id]
  if (gate !== undefined && actor.hp * 100 > actor.maxHp * gate) return `生命降到 ${gate}% 以下才能用`
  const control = controls(actor)
  if ((a.type === 'spell' || a.type === 'cantrip') && (control.has('silence') || control.has('no_cast'))) return '無法施法'
  if (a.type === 'cantrip' && actor.usedTurn[CANTRIP_KEY]) return '本回合已用過戲法'
  if (a.uses?.per_turn !== undefined && (actor.usedTurn[a.id] ?? 0) >= a.uses.per_turn) return '本回合已使用'
  if (a.uses?.per_combat !== undefined && (actor.usedCombat[a.id] ?? 0) >= a.uses.per_combat) return '本場戰鬥已使用'
  if (a.uses?.per_rest !== undefined && (actor.usedRest[a.id] ?? 0) >= a.uses.per_rest) return '需要休息'
  if (actor.weaponBlock && a.damage?.some((d) => d.weapon)) return actor.weaponBlock
  if (abilityApCost(a, actor) > actor.ap) return '行動點不足'
  if (a.type === 'spell' && castCircle(actor, a, circle) === null) return circle !== undefined && circle > (a.circle ?? 1) ? `沒有 ${circle} 環的法術環` : '沒有法術環'
  if (a.recover_slot && recoverableSlot(actor) === null) return '沒有可回復的法術環'
  if (a.summon) {
    const isPureSummon = !a.damage?.length && !a.heal && !a.apply?.length && !a.shield
    if (isPureSummon && availableSummonSlots(combat, actor, a.summon) <= 0) return '召喚數量已達上限'
  }
  if ((a.target === 'enemy' || a.target === 'all_enemies' || a.target === 'random_enemies') && foesOf(combat, actor).length === 0) return '沒有目標'
  // 戰棋射程檢查
  if (combat.grid && actor.pos) {
    if (a.move?.kind === 'teleport' || a.move?.kind === 'leap') {
      if (isRooted(actor) && a.move.kind === 'leap') return '無法移動'
      const tiles = validCastTiles(combat, actor, a)
      if (tiles.length === 0) return '範圍內沒有空地'
      if (a.target === 'enemy') {
        const atkRange = Math.max(1, abilityRangeOf(actor, a))
        const foes = foesOf(combat, actor)
        const canHitFromAny = tiles.some((p) =>
          foes.some((f) => {
            if (!f.pos) return false
            if (unitGridDist(p, actor.footprint, f.pos, f.footprint) > atkRange) return false
            if (atkRange <= 2 && !canMeleeAcrossElevation(combat.grid!, p, f.pos, actor.footprint, f.footprint, atkRange)) return false
            if (!a.ignore_los && atkRange >= 3 && !hasLineOfSight(combat.grid!, p, f.pos)) return false
            return true
          }),
        )
        if (!canHitFromAny) return '瞬移後仍無法觸及敵人'
      }
    } else if (a.target === 'enemy' || a.target === 'ally' || a.target === 'ally_or_downed') {
      if (validTargets(combat, actor.id, a).length === 0) {
        const range = abilityRangeOf(actor, a)
        if (a.target === 'enemy' && range >= 1 && range <= 2) {
          const hasCloseDiffElev = foesOf(combat, actor).some((f) =>
            f.pos
            && unitGridDist(actor.pos!, actor.footprint, f.pos, f.footprint) <= range
            && !canMeleeAcrossElevation(combat.grid!, actor.pos!, f.pos, actor.footprint, f.footprint, range),
          )
          if (hasCloseDiffElev) return '高低差阻隔（近戰無法跨高度攻擊）'
        }
        return '超出射程或視線被擋'
      }
    } else if (a.target === 'all_enemies' && a.aoe?.shape === 'self_area') {
      if (!previewAoeCells(combat, actor, a, actor.pos).targets.some((t) => t.side !== actor.side)) {
        return isMeleeAoeAbility(a) ? '同高度周圍沒有敵人' : '周圍範圍內沒有敵人'
      }
    } else if (a.target === 'random_enemies') {
      const r = abilityRangeOf(actor, a)
      if (!foesOf(combat, actor).some((f) => isInRange(combat, actor, f, r, !!a.ignore_los))) return '敵人全在射程之外'
    }
  }
  return null
}

export function usableAbilities(combat: CombatState, actorId: string): AbilityDef[] {
  const actor = combatant(combat, actorId)
  return actor.abilities.filter((id) => !!abilities[id]).map((id) => combatAbilityDef(actor, id)).filter((a) => unusableReason(combat, actor, a.id) === null)
}

function hasAnyAction(combat: CombatState, actor: Combatant): boolean {
  if (actor.ap >= combatRules.action_costs.defend) return true
  if (actor.ap >= lewdRules.unbind.combat.ap && struggleTargets(combat, actor).length) return true
  return usableAbilities(combat, actor.id).length > 0
}

/** 可用的最低法術環（≥ 指定環數）；沒有時回傳 null。 */
function slotFor(actor: Combatant, circle: number): number | null {
  for (let c = circle; c <= actor.slots.length; c++) if ((actor.slots[c - 1] ?? 0) > 0) return c
  return null
}

/**
 * 法術實際用幾環施放：wanted 比法術本身高（升環）時一定用那一環，那一環用完了回傳 null；
 * 沒指定或不比法術本身高時，用最低可用的（低環用完時自動用高環，也算升環）。
 */
export function castCircle(actor: Combatant, a: AbilityDef, wanted?: number): number | null {
  const base = a.circle ?? 1
  if (wanted !== undefined && wanted > base) return (actor.slots[wanted - 1] ?? 0) > 0 ? wanted : null
  return slotFor(actor, base)
}

// ---- 狀態與修正 ----

function controls(c: Combatant): Set<string> {
  return new Set(c.statuses.map((s) => statusDef(s.id).control).filter((x): x is NonNullable<typeof x> => !!x))
}

function hasSpecial(c: Combatant, special: string) {
  return c.statuses.find((s) => statusDef(s.id).special === special)
}

export function modsOf(c: Combatant, combat?: CombatState): Required<Mods> {
  const total: Required<Mods> = { hit: 0, evade: 0, save: 0, damage: 0, dr: 0, ap_regen: 0, crit: 0, threat: 0, initiative: 0 }
  const add = (m?: Mods) => {
    for (const [k, v] of Object.entries(m ?? {})) total[k as keyof Mods] += v ?? 0
  }
  add(c.baseMods)
  add(subclassStaticMods(combat, c).mods)
  for (const s of c.statuses) {
    const def = statusDef(s.id)
    add(def.mods)
    if (def.lust_scale && c.lust !== undefined) {
      const steps = Math.floor(((c.lust ?? 0) / effectiveLustMax(c)) * 10)
      total[def.lust_scale.stat] += Math.min(def.lust_scale.max, steps * def.lust_scale.per)
    }
  }
  // 流派特質的受傷時加值（疼痛快感：生命低於一半）
  if (c.lustMods?.wounded && c.hp / c.maxHp < 0.5) add(c.lustMods.wounded)
  if (c.allyDown && c.lustMods?.allyDown) add(c.lustMods.allyDown)
  return total
}

/** 依即時先攻（開戰基礎先攻 + 狀態先攻加減）動態重排行動順序：不打斷目前行動者，但本回合尚未行動者與下回合順位都會即時插隊！ */
export function syncInitiativeOrder(combat: CombatState) {
  const byId = new Map(combat.combatants.map((c) => [c.id, c]))
  for (const c of combat.combatants) {
    if (c.baseInitiative === undefined) c.baseInitiative = c.initiative
    c.initiative = c.baseInitiative + modsOf(c).initiative
  }
  const cmp = (aId: string, bId: string) => {
    const a = byId.get(aId)
    const b = byId.get(bId)
    if (!a || !b) return 0
    return b.initiative - a.initiative || (a.side === 'party' ? -1 : 1) || a.id.localeCompare(b.id)
  }
  const curId = combat.phase === 'deploy' ? undefined : combat.order[combat.turn]
  const actedSet = new Set(combat.actedThisRound ?? [])
  const acted = combat.order.filter((id) => actedSet.has(id) && id !== curId).sort(cmp)
  const remaining = combat.order.filter((id) => !actedSet.has(id) && id !== curId).sort(cmp)
  if (curId && byId.has(curId)) {
    combat.order = [...acted, curId, ...remaining]
    combat.turn = acted.length
  } else {
    combat.order = [...combat.order].sort(cmp)
    combat.turn = 0
  }
}

export type TurnTrackItem =
  | { kind: 'unit'; key: string; unit: Combatant; current: boolean; nextRound: boolean; initDelta: number }
  | { kind: 'round'; key: string; round: number }

/**
 * 動態滾動行動條資料：
 * [當前行動者] → [本回合尚未行動者（即時先攻降序）] → [第 N+1 回合 提示牌] → [本回合已行動過者（下回合先攻降序）]
 * 每個存活角色用唯一 key = unit.id，當甲動完或被上先攻 Buff 時，Vue TransitionGroup 會自動播流暢 FLIP 滑動插隊動畫！
 */
export function turnTrackItems(combat: CombatState): TurnTrackItem[] {
  const byId = new Map(combat.combatants.map((c) => [c.id, c]))
  const alive = (id: string) => {
    const c = byId.get(id)
    return !!c && (isActive(c) || isDying(c))
  }
  const makeItem = (c: Combatant, current: boolean, nextRound: boolean): TurnTrackItem => ({
    kind: 'unit',
    key: c.id,
    unit: c,
    current,
    nextRound,
    initDelta: c.baseInitiative !== undefined ? c.initiative - c.baseInitiative : 0,
  })

  if (combat.phase === 'deploy') {
    const sorted = [...combat.combatants].filter(isActive).sort((a, b) => b.initiative - a.initiative || (a.side === 'party' ? -1 : 1))
    return [
      ...sorted.map((u) => makeItem(u, false, false)),
      { kind: 'round', key: 'round-divider', round: combat.round + 1 },
    ]
  }

  const curId = combat.order[combat.turn]
  const actedSet = new Set(combat.actedThisRound ?? [])
  const currentList: Combatant[] = []
  const upcomingList: Combatant[] = []
  const nextRoundList: Combatant[] = []

  for (let i = 0; i < combat.order.length; i++) {
    const id = combat.order[i]!
    if (!alive(id)) continue
    const c = byId.get(id)!
    if (id === curId) currentList.push(c)
    else if (actedSet.has(id) || i < combat.turn) nextRoundList.push(c)
    else upcomingList.push(c)
  }

  // 下回合已行動者依最新即時先攻排序（上先攻 Buff 時會立刻滑到下回合隊列前面！）
  nextRoundList.sort((a, b) => b.initiative - a.initiative || (a.side === 'party' ? -1 : 1))

  return [
    ...currentList.map((u) => makeItem(u, true, false)),
    ...upcomingList.map((u) => makeItem(u, false, false)),
    { kind: 'round', key: 'round-divider', round: combat.round + 1 },
    ...nextRoundList.map((u) => makeItem(u, false, true)),
  ]
}

/** 擲骰的優勢、劣勢與幸運骰；回傳會被消耗的狀態，擲完後再扣次數。 */
function rollFactors(c: Combatant, kind: LuckRoll) {
  let adv = 0
  let dis = 0
  /** 幸運骰：骰子與給它的狀態名字（加值拆解用） */
  const luck: { dice: string; name: string }[] = []
  const used: StatusInstance[] = []
  for (const s of c.statuses) {
    const def = statusDef(s.id)
    let touched = false
    if (def.advantage?.includes(kind)) { adv++; touched = true }
    if (def.disadvantage?.includes(kind)) { dis++; touched = true }
    if (def.luck && def.luck_on?.includes(kind)) { luck.push({ dice: def.luck, name: def.name }); touched = true }
    if (touched && def.charges !== undefined) used.push(s)
  }
  return { adv, dis, luck, used }
}

function consume(c: Combatant, used: StatusInstance[]) {
  for (const s of used) {
    if (s.charges === undefined) continue
    s.charges -= 1
    if (s.charges <= 0) c.statuses = c.statuses.filter((x) => x !== s)
  }
}

/** 擲幸運骰：總和與每個狀態各自擲出的值（加值拆解寫狀態名字，例如「祝福 +3」） */
function rollLuck(rng: Rng, luck: { dice: string; name: string }[]): { total: number; parts: RollPart[] } {
  const parts = luck.map((l) => {
    const negative = l.dice.startsWith('-')
    const value = roll(rng, negative ? l.dice.slice(1) : l.dice).total
    return { label: l.name, value: negative ? -value : value }
  })
  return { total: sumParts(parts), parts }
}

/** 擲 1d20：adv > 0 取高、< 0 取低；naturals 是擲兩次時的兩個骰面（加值拆解用） */
function d20Roll(rng: Rng, adv: number): { natural: number; naturals?: number[] } {
  const a = rng.int(1, 20)
  if (adv === 0) return { natural: a }
  const b = rng.int(1, 20)
  return { natural: adv > 0 ? Math.max(a, b) : Math.min(a, b), naturals: [a, b] }
}

function d20(rng: Rng, adv: number): number {
  return d20Roll(rng, adv).natural
}

/** 加成與抗性要看的鍵：屬性本身、所屬群組、全部（魅惑自成一組，不受「全部」影響） */
function affinityKeys(type: string): string[] {
  const group = damageType(type).group
  return [...new Set([type, group, ...(group === 'lust' ? [] : ['all'])])]
}

function affinity(map: AffinityMap, statusMaps: (AffinityMap | undefined)[], type: string): number {
  const keys = affinityKeys(type)
  let sum = 0
  for (const m of [map, ...statusMaps]) {
    if (!m) continue
    for (const k of keys) sum += m[k] ?? 0
  }
  return sum
}

export function offenseMult(c: Combatant, type: string, extraAdditive = 0): number {
  const bloodBonus = damageType(type).group === 'lust' ? 0 : bloodRageOffenseBonus(c)
  const subCondAdj = subclassConditionalOffenseAdjust(c, type)
  const raw = Math.max(0, 1 + affinity(c.offense, c.statuses.map((s) => statusDef(s.id).offense), type) + bloodBonus + subCondAdj + extraAdditive)
  // 防超模護欄：所有增傷加算入池，1.85 以上線性衰減 50%，絕對硬上限 2.10
  const capped = raw <= 1.85 ? raw : Math.min(2.1, 1.85 + (raw - 1.85) * 0.5)
  return Math.round(capped * 10000) / 10000
}

/** 受到的傷害倍率：抗性是乘算，屬性本身、所屬群組、全部，以及每個狀態與動態子職業抗性各乘一次；非絕對免疫下限 0.25（最高 75% 減傷） */
export function defenseMult(c: Combatant, type: string, combat?: CombatState): number {
  const keys = affinityKeys(type)
  const subRes = subclassStaticMods(combat, c).resist
  let m = 1
  let explicitImmune = false
  for (const map of [c.resist, subRes, ...c.statuses.map((s) => statusDef(s.id).resist)]) {
    if (!map) continue
    for (const k of keys) {
      const val = map[k] ?? 0
      if (val <= -1) explicitImmune = true
      m *= Math.max(0, 1 + val)
    }
  }
  if (damageType(type).group !== 'lust') {
    const drPct = bloodRageDamageReduction(c)
    if (drPct > 0) m *= Math.max(0, 1 - drPct)
  }
  if (!explicitImmune && m > 0) {
    m = Math.max(0.25, m)
  }
  return Math.round(m * 10000) / 10000
}

export function multLabel(m: number): string {
  return damageTypes.labels.find((l) => m <= l.max)?.name ?? ''
}

/** 首領軟控防永控名單（倒地／繳械／致盲／束縛／恐懼）：最多 1 回合且到期後 1 回合免疫同類軟控 */
const BOSS_SOFT_CC_STATUSES = new Set(['prone', 'disarmed', 'blinded', 'restrained', 'frightened'])

/** 加上狀態；層主抵抗了硬控／同類軟控或目標免疫時回傳 false（不加） */
function addStatus(c: Combatant, inst: StatusInstance, combat?: CombatState): boolean {
  if (!inst?.id) return false
  if (c.immune?.includes(inst.id) || isSubclassImmuneToStatus(combat, c, inst.id)) return false
  const def = statusDef(inst.id)
  if (inst.charges === undefined && def.charges !== undefined) {
    inst = { ...inst, charges: def.charges }
  }
  // 自己造成的（引爆後的脫力）不受層主的控制保護影響
  if (c.boss && def.kind === 'debuff' && inst.source !== c.id) {
    if (def.control) {
      // 層主：硬控最多 1 回合，被控制後到下一個自己的回合結束前都免疫控制
      if ((c.controlGuard ?? 0) > 0) return false
      inst = { ...inst, turns: Math.min(inst.turns, combatRules.boss.control_turns) }
      c.controlGuard = combatRules.boss.control_turns + combatRules.boss.immune_turns
    } else if (BOSS_SOFT_CC_STATUSES.has(inst.id)) {
      // 層主軟控防線（bossSoftCcGuard）：同類軟控最多 1 回合，結束後 1 回合鎖定防永控
      if ((c.softCcGuard?.[inst.id] ?? 0) > 0) return false
      inst = { ...inst, turns: Math.min(inst.turns, 1) }
      ;(c.softCcGuard ??= {})[inst.id] = 2
    }
  }
  const existing = c.statuses.find((s) => s.id === inst.id)
  if (existing) {
    existing.turns = Math.max(existing.turns, inst.turns)
    if (inst.charges !== undefined) existing.charges = inst.charges
    if (inst.value !== undefined) existing.value = inst.value
    if (inst.dice) existing.dice = inst.dice
    else delete existing.dice
    existing.source = inst.source
    if (inst.conc) existing.conc = inst.conc
    else delete existing.conc
  } else {
    c.statuses.push(inst)
  }
  return true
}

/** 對目標加狀態並記到戰報；層主抵抗控制時記一筆說明；可選觸發 onApplyStatus 鉤子 */
function inflict(
  target: Combatant,
  inst: StatusInstance,
  effects: Effect[],
  ctx?: { combat: CombatState; rng: Rng; source: Combatant | null; ability?: AbilityDef; skipTriggers?: boolean },
): boolean {
  if (!inst?.id) return false
  if (addStatus(target, inst, ctx?.combat)) {
    effects.push({ type: 'status_add', target: target.id, status: statusDef(inst.id).name })
    if (ctx && !ctx.skipTriggers) {
      triggerOnApplyStatus(ctx.combat, ctx.rng, ctx.source, target, inst.id, effects, triggerHost, ctx.ability)
    }
    return true
  }
  const immuneBySelf = target.immune?.includes(inst.id) || isSubclassImmuneToStatus(ctx?.combat, target, inst.id)
  effects.push({ type: 'note', target: target.id, text: `${statusDef(inst.id).name}：${immuneBySelf ? '免疫' : '層主抵抗了控制'}` })
  return false
}

function dropConcentration(combat: CombatState, caster: Combatant, effects?: Effect[]) {
  if (!caster.concentration) return
  const tag = `${caster.id}:${caster.concentration}`
  for (const c of combat.combatants) {
    const before = c.statuses.length
    c.statuses = c.statuses.filter((s) => s.conc !== tag)
    if (effects && c.statuses.length < before) effects.push({ type: 'status_remove', target: c.id, text: '專注中斷' })
  }
  delete caster.concentration
}

// ---- 行動 ----

/** 判斷是否符合「我方最高等級高於敵方最高等級 5 級以上（Boss 除外），可直接碾壓領取獎勵」 */
export function overlevelSkipInfo(combat: CombatState): {
  canSkip: boolean
  partyMax: number
  enemyMax: number
  partyAvg: number
  enemyAvg: number
  diff: number
  isBoss: boolean
} {
  const partyUnits = combat.combatants.filter((c) => c.side === 'party' && !c.autoAlly && !c.ally)
  const foeUnits = combat.combatants.filter((c) => c.side === 'enemy' && isActive(c))
  if (!partyUnits.length || !foeUnits.length) {
    return { canSkip: false, partyMax: 0, enemyMax: 0, partyAvg: 0, enemyAvg: 0, diff: 0, isBoss: false }
  }
  const partyMax = Math.max(...partyUnits.map((c) => c.level))
  const enemyMax = Math.max(...foeUnits.map((c) => c.level))
  const partyAvg = partyUnits.reduce((sum, c) => sum + c.level, 0) / partyUnits.length
  const enemyAvg = foeUnits.reduce((sum, c) => sum + c.level, 0) / foeUnits.length
  const isBoss = foeUnits.some((c) => !!c.boss || !!c.headliner)
  const diff = partyMax - enemyMax
  const canSkip = combat.status === 'ongoing' && !combat.story && !combat.arena && !isBoss && diff >= OVERLEVEL_SKIP_DIFF
  return {
    canSkip,
    partyMax,
    enemyMax,
    partyAvg: Math.round(partyAvg * 10) / 10,
    enemyAvg: Math.round(enemyAvg * 10) / 10,
    diff,
    isBoss,
  }
}

export type AttackDieCategory = 'weapon' | 'ability' | 'bonus'
export type AttackDieStyle = 'crimson' | 'obsidian' | 'ivory'

export const ATTACK_DIE_STYLE_BY_CATEGORY: Record<AttackDieCategory, AttackDieStyle> = {
  weapon: 'crimson',
  ability: 'obsidian',
  bonus: 'ivory',
}

export interface AttackDieSpec {
  /** 骰子面數：4 | 6 | 8 | 10 | 12 | 20 */
  sides: number
  /** 傷害屬性 */
  element: string
  /** 來源標籤（武器名／技能名／附傷名） */
  label: string
  /** 是否為幸運一擊翻倍骰 */
  crit: boolean
  /** 傷害來源分類：weapon=武器攻擊(紅) / ability=技能與法術(黑曜金) / bonus=附加屬性(聖白) */
  category: AttackDieCategory
  /** 三大材質外觀：緋紅鎏金(武器) / 黑曜石燙金(技能與法術) / 聖白霜金(附加屬性) */
  style: AttackDieStyle
}

export interface AttackDicePercentMod {
  label: string
  /** 百分比顯示文字，例如 "+50%"、"-25%"、"-50%" */
  text: string
  mult: number
  positive: boolean
}

export interface AttackDiceDamageSummary {
  /** 3D 實體骰子落地點數總和 */
  diceTotal: number
  /** 平直加減值（力量／靈巧調整值、裝備傷害、骰式常數等） */
  flatMods: { label: string; value: number }[]
  /** 骰點 + 平直加值合計 */
  baseTotal: number
  /** 生效的百分比修正（背襲 +50%、側襲 +30%、弱點 +50%、抗性 -25%、技能倍率、破防 +25%、五行相生 +20%、豁免 -50% 等） */
  percentMods: AttackDicePercentMod[]
  /** 護甲、偏轉、狀態等固定減傷扣除 */
  cutParts: { label: string; value: number }[]
  /** 本次對主目標最終實際造成的真實傷害（與跳字完全一致） */
  finalDamage: number
  /** 命中敵方目標數（單體為 1，範圍技可為多名） */
  targetCount: number
  /** 全場全部命中目標的總真實傷害 */
  totalAllTargetsDamage: number
  primaryTargetName?: string
}

export interface PlayerAttackProbe {
  /** 是否有需要投擲的 3D 桌面攻擊骰（未命中或純輔助技能為 false） */
  hasAttackDice: boolean
  /** 若需先播原版命中／豁免 D20 動畫，提供其檢定資訊；必中法術為 null */
  hitRoll: {
    actorName: string
    actorSide: 'party' | 'enemy'
    actionName: string
    natural: number
    total: number
    dc?: number
    dcName: string
    evadeNatural?: number
    evadeStunned?: boolean
    result: RollResult
    save?: boolean
    friendlyFire?: boolean
    targetName?: string
  } | null
  /** 命中後需全顆落桌滾動的物理攻擊骰清單 */
  diceSpecs: AttackDieSpec[]
  /** 骰式文字摘要，例如 "1d6 + 1d20" 或 "8d6" */
  formulaText: string
  actorName: string
  actionName: string
  crit: boolean
}

type AttackDiceContext =
  | {
      mode: 'probe'
      specs: AttackDieSpec[]
      aoeShared: boolean
      aoeFirstCaptured: boolean
      crit: boolean
    }
  | {
      mode: 'apply'
      values: number[]
      cursor: number
      aoeShared: boolean
      aoeCursor: number
      usedThisHit: number[]
      sidesThisHit: number[]
    }

let attackDiceCtx: AttackDiceContext | null = null

export function formatAttackDiceFormula(sidesList: readonly number[]): string {
  if (!sidesList.length) return ''
  const groups: { sides: number; count: number }[] = []
  for (const s of sidesList) {
    const last = groups[groups.length - 1]
    if (last && last.sides === s) last.count++
    else groups.push({ sides: s, count: 1 })
  }
  return groups.map((g) => `${g.count}d${g.sides}`).join(' + ')
}

/**
 * 兩階段玩家攻擊探測（僅限我方主動攻擊／技能，絕不修改真實 GameState，亦不先算真實傷害）：
 * 在克隆快照上以相同 RNG 步進先行判定命中／豁免並拆出本次需要滾動的全部攻擊骰清單；
 * 若命中且有傷害骰，前端先播原版命中 D20，再將所有攻擊骰從天而降投到 3D 桌面上真物理滾停讀面，
 * 讀出真實點數後再呼叫 `act(state, action, { attackDiceRolls })` 現場結算傷害。
 */
export function probePlayerAttack(state: GameState, action: CombatAction): PlayerAttackProbe | null {
  if (action.type !== 'attack' && action.type !== 'ability') return null
  const combat = state.combat
  if (!combat || combat.status !== 'ongoing' || combat.phase === 'deploy') return null
  const actor = currentActor(combat)
  if (!actor || actor.side !== 'party' || actor.autoAlly || !isActive(actor)) return null

  // GameState 在瀏覽器中可能是 Vue Reactive Proxy，須先序列化還原為純物件再做無副作用探測
  const clone = JSON.parse(JSON.stringify(state)) as GameState
  const cloneCombat = clone.combat!
  const cloneActor = currentActor(cloneCombat)!
  const prevLen = cloneCombat.timeline.length
  const ctx: AttackDiceContext = {
    mode: 'probe',
    specs: [],
    aoeShared: false,
    aoeFirstCaptured: false,
    crit: false,
  }
  attackDiceCtx = ctx
  try {
    withRng(clone, (rng) => {
      perform(cloneCombat, cloneActor, action, rng, clone)
    })
  } catch {
    return null
  } finally {
    attackDiceCtx = null
  }

  const added = cloneCombat.timeline.slice(prevLen)
  const namesById = new Map(cloneCombat.combatants.map((c) => [c.id, c.name]))
  const firstRollEntry = added.find((e) => e.roll?.natural !== undefined)
  const firstRoll = firstRollEntry?.roll
  const firstDcName = firstRoll?.dc_name ?? (firstRoll?.save ? '豁免 DC' : '迴避')
  const firstEvadeNat = !firstRoll?.save && firstDcName === '迴避'
    ? (firstRoll?.dc_natural ?? (firstRoll?.dc_parts?.[0]?.label.startsWith('迴避骰') ? firstRoll.dc_parts[0].value : undefined))
    : undefined
  const firstEvadeStunned = !firstRoll?.save && firstDcName === '迴避' && firstRoll?.dc === 0 && firstEvadeNat === undefined
  const hitRoll = firstRollEntry?.roll?.natural !== undefined
    ? {
        actorName: namesById.get(firstRollEntry.actor) ?? firstRollEntry.actor,
        actorSide: (cloneCombat.combatants.find((c) => c.id === firstRollEntry.actor)?.side ?? 'party') as 'party' | 'enemy',
        actionName: firstRollEntry.action,
        natural: firstRollEntry.roll.natural,
        total: firstRollEntry.roll.value ?? firstRollEntry.roll.natural,
        dc: firstRollEntry.roll.dc,
        dcName: firstDcName,
        ...(firstEvadeNat !== undefined ? { evadeNatural: firstEvadeNat } : {}),
        ...(firstEvadeStunned ? { evadeStunned: true } : {}),
        result: firstRollEntry.result,
        save: firstRollEntry.roll.save,
        friendlyFire: !!firstRollEntry.friendlyFire,
        targetName: firstRollEntry.target ? (namesById.get(firstRollEntry.target) ?? firstRollEntry.target) : undefined,
      }
    : null

  const actionName = added.find((e) => e.action)?.action
    ?? (action.type === 'attack' ? (actor.weapon.name || '攻擊') : combatAbilityDef(actor, action.ability).name)

  return {
    hasAttackDice: ctx.specs.length > 0,
    hitRoll,
    diceSpecs: ctx.specs,
    formulaText: formatAttackDiceFormula(ctx.specs.map((d) => d.sides)),
    actorName: actor.name,
    actionName,
    crit: ctx.crit || added.some((e) => e.result === 'critical'),
  }
}

function formatPercentModText(mult: number): string {
  const pct = Math.round((mult - 1) * 100)
  if (pct > 0) return `+${pct}%`
  if (pct < 0) return `${pct}%`
  return `×${Math.round(mult * 100) / 100}`
}

/**
 * 3D 實體攻擊骰停穩讀出點數後，在克隆快照上以相同 RNG 零副作用推演本次行動的精確最終傷害與百分比修正明細，
 * 供 3D 骰子羊皮紙標籤即時顯示「所見即所得」真實傷害（含背襲／側襲／弱點／抗性／技能倍率／護甲減傷等）。
 */
export function evaluateAttackDiceOutcome(
  state: GameState,
  action: CombatAction,
  attackDiceRolls: readonly number[],
): AttackDiceDamageSummary | null {
  if ((action.type !== 'attack' && action.type !== 'ability') || !attackDiceRolls.length) return null
  const combat = state.combat
  if (!combat || combat.status !== 'ongoing' || combat.phase === 'deploy') return null
  const actor = currentActor(combat)
  if (!actor || actor.side !== 'party' || actor.autoAlly || !isActive(actor)) return null

  const clone = JSON.parse(JSON.stringify(state)) as GameState
  const cloneCombat = clone.combat!
  const cloneActor = currentActor(cloneCombat)!
  const prevLen = cloneCombat.timeline.length
  attackDiceCtx = {
    mode: 'apply',
    values: [...attackDiceRolls],
    cursor: 0,
    aoeShared: false,
    aoeCursor: 0,
    usedThisHit: [],
    sidesThisHit: [],
  }
  try {
    withRng(clone, (rng) => {
      perform(cloneCombat, cloneActor, action, rng, clone)
    })
  } catch {
    return null
  } finally {
    attackDiceCtx = null
  }

  const added = cloneCombat.timeline.slice(prevLen).filter((e) => e.actor === actor.id)
  const dmgEffects = added
    .flatMap((e) => e.effects ?? [])
    .filter((ef) => ef.type === 'damage' && ef.damageBreakdown)
  if (!dmgEffects.length) return null

  const namesById = new Map(cloneCombat.combatants.map((c) => [c.id, c.name]))
  const byTarget = new Map<string, Effect[]>()
  for (const ef of dmgEffects) {
    const tid = ef.target ?? '_unknown'
    const list = byTarget.get(tid) ?? []
    list.push(ef)
    byTarget.set(tid, list)
  }

  const preferredTarget = action.target && byTarget.has(action.target) ? action.target : byTarget.keys().next().value!
  const primaryEffects = byTarget.get(preferredTarget) ?? dmgEffects
  const diceTotal = attackDiceRolls.reduce((s, v) => s + v, 0)

  const flatMap = new Map<string, number>()
  const cutMap = new Map<string, number>()
  const percentSeen = new Set<string>()
  const percentMods: AttackDicePercentMod[] = []
  let baseTotal = 0
  let finalDamage = 0

  for (const ef of primaryEffects) {
    const bd = ef.damageBreakdown!
    baseTotal += bd.baseTotal
    finalDamage += bd.finalAmount
    if (bd.diceFlat) {
      flatMap.set('基礎', (flatMap.get('基礎') ?? 0) + bd.diceFlat)
    }
    for (const ap of bd.addParts) {
      if (!ap.value) continue
      flatMap.set(ap.label, (flatMap.get(ap.label) ?? 0) + ap.value)
    }
    for (const mp of bd.multParts) {
      if (Math.abs(mp.mult - 1) <= 0.001) continue
      const key = `${mp.label}:${mp.mult}`
      if (percentSeen.has(key)) continue
      percentSeen.add(key)
      percentMods.push({
        label: mp.label,
        text: formatPercentModText(mp.mult),
        mult: mp.mult,
        positive: mp.mult > 1,
      })
    }
    for (const cp of bd.cutParts) {
      if (!cp.value) continue
      cutMap.set(cp.label, (cutMap.get(cp.label) ?? 0) + cp.value)
    }
  }

  const flatMods = [...flatMap.entries()]
    .filter(([, v]) => v !== 0)
    .map(([label, value]) => ({ label, value }))
  const cutParts = [...cutMap.entries()]
    .filter(([, v]) => v !== 0)
    .map(([label, value]) => ({ label, value }))
  const totalAllTargetsDamage = dmgEffects.reduce((s, ef) => s + (ef.damageBreakdown?.finalAmount ?? ef.amount ?? 0), 0)

  return {
    diceTotal,
    flatMods,
    baseTotal,
    percentMods,
    cutParts,
    finalDamage,
    targetCount: byTarget.size,
    totalAllTargetsDamage,
    primaryTargetName: namesById.get(preferredTarget),
  }
}

/** 玩家為目前行動的隊員選擇行動。行動後若沒有可做的事會自動結束回合，並進行敵人與綠框友軍回合。 */
export function act(state: GameState, action: CombatAction, opts?: { attackDiceRolls?: number[] }): CombatState {
  const combat = state.combat
  if (!combat || combat.status !== 'ongoing') throw new Error('目前沒有進行中的戰鬥')

  // 等級碾壓跳過戰鬥：直接宣告勝利並發放完整獎勵（主要供戰前碾壓彈窗呼叫）
  if (action.type === 'skip_overlevel') {
    const info = overlevelSkipInfo(combat)
    if (!info.canSkip) throw new Error(info.isBoss ? 'Boss 戰無法直接碾壓跳過' : `需我方最高等級高於敵方最高等級至少 ${OVERLEVEL_SKIP_DIFF} 級才可直接碾壓`)
    for (const f of combat.combatants) {
      if (f.side === 'enemy' && isActive(f)) f.hp = 0
    }
    combat.phase = 'active'
    combat.status = 'victory'
    combat.skipped = true
    const lead = combat.combatants.find((c) => c.side === 'party' && !c.ally)?.id ?? 'pc'
    push(combat, {
      actor: lead,
      action: `等級碾壓直接獲勝（我方最高 Lv.${info.partyMax} vs 敵方最高 Lv.${info.enemyMax}）`,
      result: 'success',
      effects: [{ type: 'note', target: lead, text: '直接贏得勝利並領取全部獎勵' }],
    })
    return combat
  }

  // 自動戰鬥：由 AI 接管部署開戰或當前可控隊員的整個回合
  if (action.type === 'auto_turn') {
    if (combat.phase === 'deploy') {
      combat.phase = 'active'
      withRng(state, (rng) => {
        triggerCombatStart(combat, triggerHost, rng)
        if (!beginTurn(combat, rng)) nextTurn(combat, rng)
        runEnemyTurns(combat, rng)
        applyDefeatStamina(state, combat)
      })
      return combat
    }
    const autoActor = currentActor(combat)
    if (!autoActor || autoActor.side !== 'party' || autoActor.autoAlly) return combat
    withRng(state, (rng) => {
      if (isActive(autoActor)) {
        enemyTurn(combat, autoActor, rng)
      }
      if (combat.status === 'ongoing') {
        endTurn(combat, rng)
        runEnemyTurns(combat, rng)
      }
      applyDefeatStamina(state, combat)
    })
    return combat
  }

  // 戰前部署階段：允許調整我方前三列站位或確認開戰（不可拖動綠框自動友軍）
  if (action.type === 'deploy_move') {
    if (combat.phase !== 'deploy') throw new Error('目前不是戰前部署階段')
    const grid = ensureCombatGrid(combat)
    const unit = combat.combatants.find((c) => c.id === action.id && c.side === 'party' && !c.autoAlly)
    if (!unit) throw new Error('找不到這名可調整的隊員')
    if (!inGrid(grid, action.x, action.y) || action.x >= grid.deployCols) throw new Error('只能部署在前三列')
    if (!isPassableTile(tileAt(grid, action.x, action.y))) throw new Error('該格有障礙物，無法部署')
    const occupant = combat.combatants.find((c) => c.id !== unit.id && c.pos && footprintCells(c.pos, c.footprint).some((cell) => cell.x === action.x && cell.y === action.y))
    if (occupant) {
      if (occupant.side !== 'party' || occupant.autoAlly) throw new Error('該格已被佔據')
      const prev = unit.pos ? { ...unit.pos } : { x: 0, y: 0 }
      unit.pos = { x: action.x, y: action.y }
      occupant.pos = prev
    } else {
      unit.pos = { x: action.x, y: action.y }
    }
    return combat
  }
  if (action.type === 'deploy_confirm') {
    if (combat.phase !== 'deploy') return combat
    combat.phase = 'active'
    withRng(state, (rng) => {
      triggerCombatStart(combat, triggerHost, rng)
      if (!beginTurn(combat, rng)) nextTurn(combat, rng)
      runEnemyTurns(combat, rng)
      applyDefeatStamina(state, combat)
    })
    return combat
  }

  if (combat.phase === 'deploy') throw new Error('請先完成戰前部署並點擊「開始戰鬥」')
  const actor = currentActor(combat)
  if (!actor || actor.side !== 'party' || actor.autoAlly) throw new Error('現在不是可控隊員的回合')
  // 瀕死／倒地／撤離狀態下嚴禁進行任何主動行動（僅允許跳過殘留回合或主動戰敗）
  if (!isActive(actor) && action.type !== 'end_turn' && action.type !== 'surrender') {
    throw new Error(isDying(actor) ? '瀕死狀態下無法進行行動，需由隊友治療至 1 HP 以上' : '目前無法進行行動')
  }
  if (action.type === 'face') {
    actor.facing = action.dir
    return combat
  }
  if (action.type === 'item' && combatItems(state).every((i) => i.name !== action.item)) throw new Error(`沒有${action.item}了`)
  withRng(state, (rng) => {
    if (action.type === 'end_turn') {
      endTurn(combat, rng)
    } else {
      const prevTimelineLen = combat.timeline.length
      if (action.type === 'item') {
        useItem(combat, rng, actor, action.item, action.target)
      } else if (opts?.attackDiceRolls && opts.attackDiceRolls.length > 0 && (action.type === 'attack' || action.type === 'ability')) {
        const applyCtx: AttackDiceContext = {
          mode: 'apply',
          values: opts.attackDiceRolls.slice(),
          cursor: 0,
          aoeShared: false,
          aoeCursor: 0,
          usedThisHit: [],
          sidesThisHit: [],
        }
        attackDiceCtx = applyCtx
        try {
          perform(combat, actor, action, rng, state)
        } finally {
          attackDiceCtx = null
        }
        // 將真實滾出的攻擊骰點數記錄到本行動產生的首條傷害時間軸中，便於戰報核對
        const dmgEntry = combat.timeline.slice(prevTimelineLen).find((e) => e.effects?.some((ef) => ef.type === 'damage'))
        if (dmgEntry && applyCtx.usedThisHit.length > 0) {
          const rolls = applyCtx.usedThisHit
          const formula = formatAttackDiceFormula(applyCtx.sidesThisHit)
          dmgEntry.damageDice = { formula, rolls, total: rolls.reduce((a, b) => a + b, 0) }
        }
      } else {
        perform(combat, actor, action, rng, state)
      }
      flushReleases(combat, rng)
      checkEnd(combat)
      // 單純移動／疾跑／脫離後若還有 AP 或移動力不強制自動結束（但若被借機擊倒或暈眩或無任何事可做則結束）
      const keepTurn = (action.type === 'move' || action.type === 'dash' || action.type === 'disengage')
        && isActive(actor) && !controls(actor).has('stun')
        && ((actor.moveLeft ?? 0) > 0 || hasAnyAction(combat, actor))
      if (combat.status === 'ongoing' && !keepTurn && (!isActive(actor) || !hasAnyAction(combat, actor) || action.type === 'flee' || controls(actor).has('stun'))) {
        endTurn(combat, rng)
      }
    }
    runEnemyTurns(combat, rng)
    applyDefeatStamina(state, combat)
  })
  return combat
}

/** 執行戰棋移動（含路徑借機攻擊判定） */
function moveCombatant(combat: CombatState, actor: Combatant, x: number, y: number, rng: Rng) {
  ensureCombatGrid(combat)
  if (isRooted(actor)) throw new Error('目前被束縛，無法移動')
  const reach = actorReachable(combat, actor)
  const dest = reach.get(posKey(x, y))
  if (!dest) throw new Error('移動力不足或該格無法抵達')

  // 檢查並觸發敵方借機攻擊（BG3 機制）
  const provokers = moveProvokesOpportunity(combat, actor, dest.path)
  let stoppedPos: BattlePos | null = null
  for (const foe of provokers) {
    if (!isActive(actor) || !isActive(foe) || combat.status !== 'ongoing') break
    foe.reactionUsed = true
    weaponAttack(combat, rng, foe, actor, '借機攻擊', true)
    checkEnd(combat)
    if (!isActive(actor) || controls(actor).has('stun')) {
      stoppedPos = actor.pos ? { ...actor.pos } : { x, y }
      break
    }
  }
  const origin = actor.pos ? { ...actor.pos } : null
  actor.moveLeft = Math.max(0, (actor.moveLeft ?? 0) - dest.cost)
  if (!stoppedPos && isActive(actor)) {
    const grid = combat.grid!
    const postOcc = occupiedSets(combat, actor).all
    let finalDest: BattlePos | null = { x, y }
    let finalPath = dest.path
    if (!canOccupyFootprint(grid, finalDest, actor.footprint, postOcc)) {
      finalDest = null
      for (let i = dest.path.length - 2; i >= 0; i--) {
        const cand = dest.path[i]!
        if (canOccupyFootprint(grid, cand, actor.footprint, postOcc)) {
          finalDest = cand
          finalPath = dest.path.slice(0, i + 1)
          break
        }
      }
    }
    if (finalDest) {
      const movePath = origin ? [origin, ...finalPath.map((p) => ({ ...p }))] : finalPath.map((p) => ({ ...p }))
      if (movePath.length >= 2) {
        const prevStep = movePath[movePath.length - 2]!
        actor.facing = facingFromDelta(finalDest.x - prevStep.x, finalDest.y - prevStep.y, actor.facing ?? (actor.side === 'party' ? 'E' : 'W'))
      }
      actor.pos = { x: finalDest.x, y: finalDest.y }
      push(combat, {
        actor: actor.id,
        action: `移動至 (${finalDest.x + 1}, ${finalDest.y + 1})`,
        result: 'none',
        movePath,
        moves: [{ id: actor.id, path: movePath }],
      })
    }
  }
}

function perform(combat: CombatState, actor: Combatant, action: CombatAction, rng: Rng, state?: GameState) {
  const costs = combatRules.action_costs
  switch (action.type) {
    case 'move': {
      moveCombatant(combat, actor, action.x, action.y, rng)
      recordWufuAction(actor, 'non_attack')
      return
    }
    case 'dash': {
      if (actor.ap < 1) throw new Error('行動點不足')
      if (actor.dashed) throw new Error('本回合已經疾跑過了')
      if (isRooted(actor)) throw new Error('目前被束縛，無法疾跑')
      actor.ap -= 1
      actor.dashed = true
      const gain = actor.moveMax ?? moveRangeFor(actor.attrs.dex)
      actor.moveLeft = (actor.moveLeft ?? 0) + gain
      recordWufuAction(actor, 'non_attack')
      push(combat, { actor: actor.id, action: `疾跑（移動力 +${gain}）`, result: 'none' })
      return
    }
    case 'disengage': {
      if (actor.ap < 1) throw new Error('行動點不足')
      if (actor.disengaged) throw new Error('本回合已經脫離')
      actor.ap -= 1
      actor.disengaged = true
      recordWufuAction(actor, 'non_attack')
      push(combat, { actor: actor.id, action: '脫離（本回合移動不觸發借機攻擊）', result: 'none' })
      return
    }
    case 'shove': {
      if (actor.ap < 1) throw new Error('行動點不足')
      const grid = ensureCombatGrid(combat)
      const target = combatant(combat, action.target)
      if (!isActive(target) || target.side === actor.side) throw new Error('無效的推擠目標')
      if (actor.pos && target.pos && unitGridDist(actor.pos, actor.footprint, target.pos, target.footprint) > 1) throw new Error('目標不在相鄰 1 格內')
      actor.ap -= 1
      const actorMod = Math.max(mod(actor.attrs.str), mod(actor.attrs.dex))
      const targetMod = Math.max(mod(target.attrs.str), mod(target.attrs.dex))
      const parts = [{ label: '熟練', value: actor.prof }, { label: mod(actor.attrs.str) >= mod(actor.attrs.dex) ? '力量' : '靈巧', value: actorMod }]
      const dc = 10 + targetMod
      const dice = withBonus('1d20', sumParts(parts))
      const r = roll(rng, dice)
      const ok = r.total >= dc
      const effects: Effect[] = []
      const shoveMoves: { id: string; path: BattlePos[] }[] = []
      if (ok && actor.pos && target.pos) {
        const oldTargetPos = { ...target.pos }
        const occ = occupiedSets(combat, target).all
        const res = pushDestination(grid, actor.pos, target.pos, 1, occ, target.footprint)
        if (res.moved > 0) {
          target.pos = res.pos
          shoveMoves.push({ id: target.id, path: [oldTargetPos, { ...res.pos }] })
          effects.push({ type: 'move', target: target.id, text: `被推退 ${res.moved} 格` })
        }
        if (res.collided) {
          const dmg = rollDice(rng, '1d4', 1)
          dealDamage(combat, rng, actor, target, [{ amount: dmg, type: 'bludgeoning', weapon: false }], effects)
          effects.push({ type: 'note', target: target.id, text: '撞上障礙物' })
        }
      }
      push(combat, {
        actor: actor.id, action: '推擠', target: target.id,
        roll: { dice, value: r.total, dc, ...rollBreakdown(r.rolls[0]!, parts) },
        result: ok ? 'success' : 'fail', effects,
        ...(shoveMoves.length ? { moves: shoveMoves } : {}),
      })
      return
    }
    case 'attack': {
      const atkCost = weaponAttackApCost(actor)
      if (actor.ap < atkCost) throw new Error('行動點不足')
      const target = combatant(combat, action.target)
      if (combat.grid && !isInRange(combat, actor, target, weaponRangeOf(actor))) throw new Error('目標超出武器射程或視線受阻')
      actor.ap -= weaponAttackApCost(actor, true)
      weaponAttack(combat, rng, actor, target, actor.weapon.name || '攻擊')
      return
    }
    case 'defend': {
      if (actor.ap < costs.defend) throw new Error('行動點不足')
      actor.ap -= costs.defend
      addStatus(actor, { id: 'defending', turns: 1, source: actor.id })
      recordWufuAction(actor, 'non_attack')
      push(combat, { actor: actor.id, action: '防禦', result: 'none', effects: [{ type: 'status_add', target: actor.id, status: '防禦' }] })
      return
    }
    case 'struggle': {
      struggle(combat, rng, actor, action.target)
      return
    }
    case 'flee': {
      if (actor.ap < costs.flee) throw new Error('行動點不足')
      actor.ap -= costs.flee
      let fleeStaminaChanges: NonNullable<CombatState['staminaChanges']> = []
      if (actor.side === 'party' && state) {
        fleeStaminaChanges = applyPartyStaminaCost(state, combat.combatants, 5, '撤退')
        if (fleeStaminaChanges.length) (combat.staminaChanges ??= []).push(...fleeStaminaChanges)
      }
      const parts = [{ label: '熟練', value: proficiency(actor.level) }, { label: '靈巧', value: mod(actor.attrs.dex) }, { label: '體力', value: actor.staminaMod ?? 0 }]
      const dice = withBonus('1d20', sumParts(parts))
      const r = roll(rng, dice)
      const fleeMod = actor.side === 'party' ? combat.fleeDcMod ?? 0 : 0
      const fleeDc = combatRules.flee_dc + fleeMod
      const ok = r.total >= fleeDc
      push(combat, {
        actor: actor.id, action: '撤退',
        roll: { dice, value: r.total, dc: fleeDc, ...rollBreakdown(r.rolls[0]!, parts, { dcParts: [{ label: '基礎', value: combatRules.flee_dc }, { label: '這場戰鬥', value: fleeMod }] }) },
        result: ok ? 'success' : 'fail',
        effects: ok ? [{ type: 'move', target: actor.id, text: actor.side === 'party' ? '全隊脫離戰鬥' : '逃離戰場' }] : [],
      })
      if (actor.side === 'party' && state) {
        pushStaminaLog(combat, ok ? '撤退消耗體力' : '撤退失敗消耗體力', fleeStaminaChanges, state.party)
      }
      if (ok) {
        if (actor.side === 'party') combat.status = 'fled'
        else actor.fled = true
      }
      return
    }
    case 'surrender': {
      // 玩家自願戰敗：上場的隊員全部倒下，之後和一般戰敗一樣（損失、救兵、戰敗事件）
      combat.surrender = action.willing ? 'willing' : 'unlucky'
      const down = combat.combatants.filter((c) => c.side === 'party' && !c.ally && (c.hp > 0 || isDying(c)))
      for (const c of down) {
        c.hp = Math.min(0, c.hp)
        c.vitalState = 'downed'
        if (!action.willing) c.grievousWound = true
      }
      push(combat, {
        actor: actor.id,
        action: action.willing ? '主動認輸：放下武器，不再抵抗' : '不幸落敗：再也撐不下去，倒在敵人面前',
        result: 'none',
        effects: down.map((c) => ({ type: 'note' as const, target: c.id, text: action.willing ? '放棄抵抗' : '倒地' })),
      })
      combat.status = 'defeat'
      return
    }
    case 'ability': {
      const reason = unusableReason(combat, actor, action.ability, action.circle)
      if (reason) throw new Error(reason)
      useAbility(combat, rng, actor, combatAbilityDef(actor, action.ability), action.target, action.circle, action.tile)
      return
    }
  }
}

// ---- 掙脫與撕開（docs/LEWD_STATS.md 第 16 節） ----

/** 身上第一個可以掙脫的拘束（狀態有 struggle） */
function restraintOn(c: Combatant): StatusInstance | undefined {
  return c.statuses.find((s) => statusDef(s.id).struggle !== undefined)
}

/** 這個人可以掙脫或撕開的對象：自己，或同一邊還站著的隊友（被膠膜黏住、被吞進去的人自己動不了，要靠隊友） */
export function struggleTargets(combat: CombatState, actor: Combatant): Combatant[] {
  if (!isActive(actor)) return []
  return combat.combatants.filter((c) => c.side === actor.side && isActive(c) && !!restraintOn(c))
}

/** 掙脫的 DC：base + 施加者等級 × per_level + 狀態的 struggle；自己雙手被綁再加 hands */
export function struggleDc(combat: CombatState, actor: Combatant, target: Combatant): number {
  const r = lewdRules.unbind.combat
  const inst = restraintOn(target)
  if (!inst) return 0
  const source = combat.combatants.find((c) => c.id === inst.source)
  return r.base + Math.floor((source?.level ?? target.level) * r.per_level) + (statusDef(inst.id).struggle ?? 0) + (actor === target && actor.handsBound ? r.hands : 0)
}

function struggle(combat: CombatState, rng: Rng, actor: Combatant, targetId: string) {
  const r = lewdRules.unbind.combat
  if (actor.ap < r.ap) throw new Error('行動點不足')
  const target = struggleTargets(combat, actor).find((c) => c.id === targetId)
  const inst = target && restraintOn(target)
  if (!target || !inst) throw new Error('沒有可以掙脫的拘束')
  actor.ap -= r.ap
  const dc = struggleDc(combat, actor, target)
  const useStr = mod(actor.attrs.str) >= mod(actor.attrs.dex)
  const parts = [{ label: '熟練', value: proficiency(actor.level) }, { label: useStr ? '力量' : '靈巧', value: useStr ? mod(actor.attrs.str) : mod(actor.attrs.dex) }, { label: '體力', value: actor.staminaMod ?? 0 }]
  const dice = withBonus('1d20', sumParts(parts))
  const rolled = roll(rng, dice)
  const total = rolled.total
  const ok = total >= dc
  const name = statusDef(inst.id).name
  if (ok) target.statuses = target.statuses.filter((s) => s !== inst)
  push(combat, {
    actor: actor.id, action: target === actor ? '掙脫' : '撕開', target: target.id, roll: { dice, value: total, dc, ...rollBreakdown(rolled.rolls[0]!, parts) },
    result: ok ? 'success' : 'fail',
    effects: ok ? [{ type: 'status_remove', target: target.id, text: name }] : [{ type: 'note', target: target.id, text: `${name}紋絲不動` }],
  })
}

/** 擊敗人形的敵人時搜到的鑰匙：依敵人等級（lewd.json 的 unbind.keys） */
export function keyForLevel(level: number): string | undefined {
  let grade: LockGrade | undefined
  for (const [min, g] of lewdRules.unbind.keys.levels) if (level >= min) grade = g
  return grade ? itemRules.items.find((i) => i.key === grade)?.name : undefined
}

// ---- 道具 ----

/** 戰鬥中有效果的用途（useItem 處理的）：吃喝、讀書學技能或特質、冥想用的香與經、乳汁、引子這些不算 */
const COMBAT_USES = ['heal', 'slot', 'cleanse', 'status', 'temp_hp', 'ap', 'revive', 'damage', 'apply', 'save', 'escape', 'lust'] as const

/** 戰鬥中可以用的道具（行囊數量扣掉這場已用掉的） */
export function combatItems(state: GameState): { name: string; qty: number; def: ItemDef }[] {
  const used = state.combat?.itemsUsed ?? {}
  return state.inventory
    .map((i) => ({ name: i.name, qty: i.qty - (used[i.name] ?? 0), def: itemDef(i.name)! }))
    .filter((i) => i.qty > 0 && !!i.def?.use && COMBAT_USES.some((k) => i.def.use![k] !== undefined))
}

/** 戰鬥道具的分類（戰鬥選單分組用）：回復、攻擊、增益・解除、慾望、逃脫（原版白名單 WM / 分組 KM 的順序） */
export type CombatItemKind = 'attack' | 'heal' | 'buff' | 'lust' | 'escape'
export const COMBAT_ITEM_KINDS: { id: CombatItemKind; name: string }[] = [
  { id: 'heal', name: '回復' }, { id: 'attack', name: '攻擊' }, { id: 'buff', name: '增益・解除' }, { id: 'lust', name: '慾望' }, { id: 'escape', name: '逃脫' },
]
export function combatItemKind(use: ItemDef['use']): CombatItemKind {
  if (use?.escape) return 'escape'
  if (itemHitsEnemies(use)) return 'attack'
  if (use?.heal || use?.revive || use?.slot || use?.temp_hp) return 'heal'
  if (use?.lust || lustStatusItem(use)) return 'lust'
  return 'buff'
}

/** 自己用、狀態跟慾望有關的道具算慾望（原版 JM：媚香精油、冷靜劑、精力藥） */
function lustStatusItem(use: ItemDef['use']): boolean {
  const id = use?.status?.id
  const def = id ? statuses[id] : undefined
  if (!def) return false
  return !!(def.lust_tick || def.lust_max || def.lust_mult || def.lust_hold || def.lust_dump || def.climax_guard || def.no_climax || def.resist?.lust || def.lust_scale || def.convert)
}

/** 道具是對敵人用的（投擲傷害或施加負面狀態） */
export function itemHitsEnemies(use: ItemDef['use']): boolean {
  return !!use?.damage || !!use?.apply
}

/**
 * 道具的目標：治療類可以給倒下的隊友，回復法術環的要有用掉的法術環，復甦只能給倒下的隊友，
 * 解除狀態要身上有那些狀態；投擲類以敵人為目標（範圍為全體時選任何一個敵人都會波及全部）。
 */
export function itemTargets(combat: CombatState, name: string): Combatant[] {
  const use = itemDef(name)?.use
  if (!use) return []
  if (use.escape) return combat.combatants.filter((c) => c.side === 'party' && isActive(c))
  if (itemHitsEnemies(use)) return combat.combatants.filter((c) => c.side === 'enemy' && isActive(c))
  const allies = combat.combatants.filter((c) => c.side === 'party' && !c.fled)
  if (use.revive) return allies.filter((c) => isDowned(c) || isDying(c))
  if (use.heal) return allies.filter((c) => !isDowned(c) && c.hp < c.maxHp)
  if (use.slot) return allies.filter((c) => isActive(c) && restorableCircle(c, use.slot!) !== null)
  if (use.cleanse && !use.status && !use.temp_hp && !use.ap && !use.lust) return allies.filter((c) => isActive(c) && c.statuses.some((x) => use.cleanse!.includes(x.id)))
  if (use.status || use.temp_hp || use.ap || use.cleanse || use.lust) return allies.filter(isActive)
  return []
}

function restorableCircle(c: Combatant, maxCircle: number): number | null {
  for (let i = Math.min(maxCircle, c.slotMax.length) - 1; i >= 0; i--) if ((c.slots[i] ?? 0) < (c.slotMax[i] ?? 0)) return i
  return null
}

function useItem(combat: CombatState, rng: Rng, actor: Combatant, name: string, targetId: string) {
  const cost = combatRules.action_costs.item
  if (actor.ap < cost) throw new Error('行動點不足')
  const use = itemDef(name)?.use
  const target = itemTargets(combat, name).find((t) => t.id === targetId)
  if (!use || !target) throw new Error('不能對這個目標使用')
  if (use.ap && (actor.usedTurn['__item_ap__'] ?? 0) >= 1) {
    throw new Error('本回合已使用過回復行動點的藥劑')
  }
  actor.ap -= cost
  if (use.ap) actor.usedTurn['__item_ap__'] = (actor.usedTurn['__item_ap__'] ?? 0) + 1
  const effects: Effect[] = []
  if (use.escape) {
    combat.status = 'fled'
    effects.push({ type: 'move', target: actor.id, text: '全隊被傳送出戰場' })
  } else if (itemHitsEnemies(use)) {
    // 投擲：傷害與狀態；範圍為全體時波及所有敵人。傷害骰只擲一次
    const hit = use.area === 'all' ? combat.combatants.filter((c) => c.side === 'enemy' && isActive(c)) : [target]
    const dmg = use.damage ? rollDice(rng, use.damage.dice, 1) : 0
    for (const t of hit) {
      let saved = false
      const save = use.save ?? (use.apply?.save && use.apply.dc ? { attr: use.apply.save, dc: use.apply.dc } : undefined)
      if (save) saved = savingThrow(rng, t, save.attr, save.dc, combat, effects).success
      if (use.damage) dealDamage(combat, rng, null, t, [{ amount: dmg, type: use.damage.type, weapon: false }], effects, { half: saved })
      if (use.apply && !saved && isActive(t)) {
        inflict(t, { id: use.apply.status, turns: use.apply.turns, source: actor.id }, effects, { combat, rng, source: actor })
      } else if (saved) {
        effects.push({ type: 'note', target: t.id, text: '豁免成功' })
      }
    }
  } else {
    if (use.revive && (isDowned(target) || isDying(target))) {
      const targetHp = Math.max(1, Math.round(target.maxHp * use.revive))
      applyHeal(combat, rng, actor, target, targetHp - Math.min(0, target.hp), effects)
    }
    if (use.heal) applyHeal(combat, rng, actor, target, roll(rng, use.heal).total, effects)
    if (use.slot) {
      const i = restorableCircle(target, use.slot)!
      target.slots[i] = (target.slots[i] ?? 0) + 1
      effects.push({ type: 'note', target: target.id, text: `回復一個 ${i + 1} 環法術環` })
    }
    if (use.cleanse) {
      const removed = target.statuses.filter((x) => use.cleanse!.includes(x.id))
      target.statuses = target.statuses.filter((x) => !use.cleanse!.includes(x.id))
      for (const x of removed) effects.push({ type: 'status_remove', target: target.id, status: statusDef(x.id).name })
    }
    if (use.status) {
      inflict(target, { id: use.status.id, turns: use.status.turns, source: actor.id }, effects, { combat, rng, source: actor })
    }
    if (use.temp_hp) {
      target.tempHp = Math.max(target.tempHp, use.temp_hp)
      effects.push({ type: 'note', target: target.id, text: `暫時生命 ${use.temp_hp}` })
    }
    if (use.ap) {
      const before = target.ap
      target.ap = Math.min(target.apMax, target.ap + use.ap)
      effects.push({ type: 'note', target: target.id, text: `行動點 +${target.ap - before}` })
    }
    // 慾望增減（原版：只有慾望戰鬥開啟、目標有慾望上限時才生效；負數消退到下限為止，正數算自己增加的慾望）
    if (use.lust && target.lustMax !== undefined && (combat.lustMult ?? 0) > 0) {
      if (use.lust < 0) {
        const room = Math.min((target.lust ?? 0) - lustFloor(target), Math.max(0, Math.round(-use.lust)))
        if (room > 0) {
          target.lust = (target.lust ?? 0) - room
          effects.push({ type: 'lust', target: target.id, amount: -room })
        }
      } else {
        gainLust(combat, rng, target, use.lust * (combat.lustMult ?? 1) * (target.lustMods?.self ?? 1), effects, false)
      }
    }
  }
  combat.itemsUsed = { ...combat.itemsUsed, [name]: (combat.itemsUsed?.[name] ?? 0) + 1 }
  // 全體範圍的投擲沒有單一目標
  const all = !use.escape && itemHitsEnemies(use) && use.area === 'all'
  push(combat, { actor: actor.id, action: `使用${name}`, ...(all ? {} : { target: target.id }), result: 'success', effects })
}

/** 這個道具要不要讓玩家選目標：全體範圍的投擲和逃脫道具不用（介面直接用第一個合法目標送出） */
export function itemNeedsTarget(name: string): boolean {
  const use = itemDef(name)?.use
  if (!use) return true
  if (use.escape) return false
  return !(itemHitsEnemies(use) && use.area === 'all')
}

function push(combat: CombatState, entry: Omit<TimelineEntry, 'seq' | 'round'>) {
  combat.timeline.push({ seq: combat.timeline.length + 1, round: combat.round, ...entry })
  accrueThreat(combat, entry)
}

// ---- 仇恨值 ----

/** 這位角色的仇恨累積倍率：職業與裝備的固定部分，乘上天賦與狀態的加減 */
export function threatMultOf(c: Combatant): number {
  return Math.max(0, (c.threatMult ?? 1) * (1 + modsOf(c).threat))
}

/** 加減仇恨值：增加時乘上倍率，減少（隱匿等）直接扣，最低 0 */
export function addThreat(c: Combatant, amount: number) {
  c.threat = Math.max(0, (c.threat ?? 0) + (amount > 0 ? amount * threatMultOf(c) : amount))
}

/** 每筆行動依效果累積仇恨：對敵人的傷害、治療隊友、對別人施加狀態、防禦、沒命中、用道具 */
function accrueThreat(combat: CombatState, entry: Omit<TimelineEntry, 'seq' | 'round'>) {
  const actor = combat.combatants.find((c) => c.id === entry.actor)
  if (!actor) return
  const g = combatRules.threat.gains
  const sideOf = (id?: string) => combat.combatants.find((c) => c.id === id)?.side
  let gain = 0
  for (const e of entry.effects ?? []) {
    if (e.type === 'damage' && sideOf(e.target) && sideOf(e.target) !== actor.side) gain += (e.amount ?? 0) * g.damage
    if (e.type === 'heal' && e.target !== actor.id && sideOf(e.target) === actor.side) gain += (e.amount ?? 0) * g.heal
    if (e.type === 'status_add' && e.target !== actor.id && e.status !== '倒下') gain += g.status
  }
  if (entry.action === '防禦') gain += g.defend
  if (entry.result === 'fail' && entry.roll && !entry.effects?.some((e) => e.type === 'damage')) gain += g.miss
  if (entry.action.startsWith('使用')) gain += g.item
  if (gain > 0) addThreat(actor, gain)
}

/** 每回合結束，仇恨逐漸淡去 */
function decayThreat(combat: CombatState) {
  for (const c of combat.combatants) c.threat = Math.round((c.threat ?? 0) * combatRules.threat.decay * 10) / 10
}

/**
 * 某個敵人眼中，這個目標的權重：floor + 仇恨 × 對仇恨的在意程度（特徵的 focus），
 * 再依偏好調整（飢餓、嗜血挑虛弱的；狡猾挑施法者）。
 */
export function targetWeightFor(actor: Combatant | undefined, c: Combatant): number {
  const ai = actor?.ai
  const ignoreThreat = !!ai?.ignore_threat || actor?.aiStyle === 'backline_hunter'
  let w = ignoreThreat
    ? combatRules.threat.floor
    : combatRules.threat.floor + (c.threat ?? 0) * (ai?.focus ?? 1)
  if (ai?.prefer === 'weakest') w *= 1 + 2 * (1 - Math.max(0, c.hp) / Math.max(1, c.maxHp))
  if (ai?.prefer === 'caster' && c.slotMax.length > 0) w *= 2.4
  if (ai?.prefer === 'healer' && (c.classId === 'cleric' || c.classId === 'bard' || c.classId === 'druid')) w *= 2.8
  if (ai?.prefer === 'backline' || ignoreThreat) {
    const isSquishy = c.armorDr <= 2 || c.slotMax.length > 0 || c.classId === 'cleric' || c.classId === 'wizard' || c.classId === 'xianshi' || c.classId === 'ranger' || c.classId === 'bard'
    if (isSquishy) w *= 2.8
    if (c.classId === 'cleric' || c.classId === 'wizard' || c.classId === 'xianshi') w *= 1.4
  }
  // 瀕死中的隊友權重較低，讓敵人優先處理仍站立的威脅，但若無人攔截或嗜血敵人仍有機會補刀！
  if (isDying(c)) w *= ai?.prefer === 'weakest' ? 0.55 : 0.28
  return Math.max(0.1, w)
}

/** 依仇恨值（與攻擊者的偏好）加權抽一個目標 */
export function pickByThreat(rng: Rng, foes: Combatant[], actor?: Combatant): Combatant {
  const total = foes.reduce((s, f) => s + targetWeightFor(actor, f), 0)
  let r = rng.next() * total
  for (const f of foes) {
    r -= targetWeightFor(actor, f)
    if (r < 0) return f
  }
  return foes[foes.length - 1]!
}

/**
 * 每位隊員被敵人選為目標的機率（給畫面顯示）：和實際選目標一樣——被嘲諷的敵人只打嘲諷者，
 * 其他依 targetWeightFor（特徵的 focus、偏好虛弱者、偏好施法者）加權；對每個還能行動的敵人各算一次，取平均。
 */
export function threatShares(combat: CombatState): Record<string, number> {
  const party = combat.combatants.filter((c) => c.side === 'party' && isActive(c))
  const enemies = combat.combatants.filter((c) => c.side === 'enemy' && isActive(c))
  const out: Record<string, number> = Object.fromEntries(party.map((c) => [c.id, 0]))
  if (!party.length) return out
  const viewers = enemies.length ? enemies : [undefined]
  for (const actor of viewers) {
    const foes = actor ? foesOf(combat, actor) : party
    const taunt = actor?.statuses.find((s) => statusDef(s.id).control === 'taunt')
    const taunter = taunt && foes.find((f) => f.id === taunt.source)
    if (taunter) {
      out[taunter.id] = (out[taunter.id] ?? 0) + 1
      continue
    }
    const total = foes.reduce((s, f) => s + targetWeightFor(actor, f), 0)
    for (const f of foes) if (f.id in out) out[f.id] = out[f.id]! + (total ? targetWeightFor(actor, f) / total : 0)
  }
  for (const id of Object.keys(out)) out[id] = out[id]! / viewers.length
  return out
}

const HEALED = '主角在戰鬥中為其治療'

function noteAffinity(combat: CombatState, id: string, delta: number, reason: string) {
  if (id === 'pc') return
  const a = (combat.affinity[id] ??= { delta: 0, reasons: [] })
  a.delta += delta
  if (delta < 0) a.loss = (a.loss ?? 0) + delta
  if (!a.reasons.includes(reason)) a.reasons.push(reason)
}

// ---- 傷害 ----

interface DamageRoll {
  amount: number
  type: string
  weapon: boolean
  pierce?: boolean
  /** 供戰鬥紀錄「傷害構成」展示的基礎階段明細 */
  detail?: {
    source: string
    category?: AttackDieCategory
    crit?: boolean
    diceFormula?: string
    diceRolls?: number[]
    diceFlat?: number
    diceTotal: number
    addParts: RollPart[]
    baseTotal: number
    preMultParts?: { label: string; mult: number }[]
  }
}

interface DiceRollDetail {
  total: number
  formula: string
  rolls: number[]
  flat: number
}

function parseDice(dice: string) {
  const m = /^(\d*)d(\d+)([+-]\d+)?$/.exec(dice.replace(/\s+/g, ''))
  if (!m) throw new Error(`bad dice: ${dice}`)
  return { count: Number(m[1]) || 1, sides: Number(m[2]), flat: Number(m[3] ?? 0) }
}

function rollDice(rng: Rng, dice: string, multiplier: number): number {
  const { count, sides, flat } = parseDice(dice)
  let total = flat
  for (let i = 0; i < count * multiplier; i++) total += rng.int(1, sides)
  return total
}

/** 傷害骰專用入口（回傳完整每顆點數與總和）：probe 階段收集同步落桌骰；apply 階段嚴格讀取 3D 桌面點數 */
function rollDamageDiceDetail(
  rng: Rng,
  dice: string,
  multiplier: number,
  meta: { element: string; label: string; crit: boolean; category: AttackDieCategory },
): DiceRollDetail {
  const { count, sides, flat } = parseDice(dice)
  const n = Math.max(0, count * multiplier)
  let total = flat
  const rolls: number[] = []
  const ctx = attackDiceCtx
  const style = ATTACK_DIE_STYLE_BY_CATEGORY[meta.category]
  for (let i = 0; i < n; i++) {
    // 始終消耗一次 RNG 步進，確保多目標／多段攻擊在探測與提交階段的命中與豁免序列 100% 一致
    const fallback = rng.int(1, sides)
    if (!ctx) {
      rolls.push(fallback)
      total += fallback
      continue
    }
    if (ctx.mode === 'probe') {
      if (meta.crit) ctx.crit = true
      if (!ctx.aoeShared || !ctx.aoeFirstCaptured) {
        ctx.specs.push({
          sides,
          element: meta.element,
          label: meta.label,
          crit: meta.crit,
          category: meta.category,
          style,
        })
      }
      rolls.push(fallback)
      total += fallback
    } else {
      const raw = ctx.aoeShared
        ? ctx.values[ctx.aoeCursor++]
        : ctx.values[ctx.cursor++]
      const rolled = typeof raw === 'number' && Number.isFinite(raw)
        ? Math.max(1, Math.min(sides, Math.round(raw)))
        : fallback
      if (!ctx.aoeShared || ctx.usedThisHit.length < ctx.values.length) {
        ctx.usedThisHit.push(rolled)
        ctx.sidesThisHit.push(sides)
      }
      rolls.push(rolled)
      total += rolled
    }
  }
  const flatStr = flat > 0 ? `+${flat}` : flat < 0 ? `${flat}` : ''
  return { total, formula: `${n}d${sides}${flatStr}`, rolls, flat }
}

function rollDamageDice(
  rng: Rng,
  dice: string,
  multiplier: number,
  meta: { element: string; label: string; crit: boolean; category: AttackDieCategory },
): number {
  return rollDamageDiceDetail(rng, dice, multiplier, meta).total
}

function cantripTier(level: number): number {
  return 1 + combatRules.cantrip.scale_levels.filter((l) => level >= l).length
}

function attrFor(actor: Combatant, a?: AbilityDef): AttrId {
  if (!a?.attr) {
    return subclassAttackAttr(actor, a) ?? actor.weapon.attr
  }
  if (a.attr === 'casting') return actor.castingAttr
  const isOffensiveMeleeSkill = a.type === 'skill' && (a.resolve === 'attack' || !!a.damage?.length || a.target === 'enemy' || a.target === 'all_enemies')
  const subAttr = isOffensiveMeleeSkill ? subclassAttackAttr(actor, a) : null
  return subAttr ?? a.attr
}

/** 計算骰子表達式的最大值（供生命領域 Lv.15 至高療癒與塑能學派 Lv.15 法術過載使用） */
function maxDiceValue(dice: string, mult = 1): number {
  const { count, sides, flat } = parseDice(dice)
  return Math.max(0, count * mult * sides + flat)
}

function rollParts(
  rng: Rng,
  actor: Combatant,
  a: AbilityDef | undefined,
  parts: DamagePart[],
  lucky: boolean,
  opts: { maximize?: boolean } = {},
): DamageRoll[] {
  const diceMult = (lucky ? 2 : 1) * (a?.type === 'cantrip' ? cantripTier(actor.level) : 1)
  const abilityAttr = attrFor(actor, a)
  const attrMod = mod(actor.attrs[abilityAttr])
  const flatDamage = modsOf(actor).damage
  const label = a?.name ?? actor.weapon.name ?? '攻擊'
  const hasWeaponPart = parts.some((p) => p.weapon)
  return parts.map((p, partIdx) => {
    if (p.weapon) {
      const wAttr = subclassAttackAttr(actor, a) ?? actor.weapon.attr
      const weaponAttrMod = mod(actor.attrs[wAttr])
      const weaponLabel = actor.weapon.name || label
      const rolled = opts.maximize
        ? (() => {
            const parsed = parseDice(actor.weapon.dice)
            const n = parsed.count * diceMult
            const rolls = Array.from({ length: n }, () => parsed.sides)
            return { total: n * parsed.sides + parsed.flat, formula: `${n}d${parsed.sides}${parsed.flat > 0 ? `+${parsed.flat}` : parsed.flat < 0 ? `${parsed.flat}` : ''}`, rolls, flat: parsed.flat }
          })()
        : rollDamageDiceDetail(rng, actor.weapon.dice, diceMult, {
            element: actor.weapon.type,
            label: weaponLabel,
            crit: lucky,
            category: 'weapon',
          })
      const addParts: RollPart[] = [
        ...(weaponAttrMod !== 0 ? [{ label: attrName(wAttr), value: weaponAttrMod }] : []),
        ...(flatDamage !== 0 ? [{ label: '固定傷害', value: flatDamage }] : []),
      ]
      const preTotal = rolled.total + weaponAttrMod + flatDamage
      const wMult = actor.weaponMult ?? 1
      const amount = Math.floor(preTotal * wMult)
      return {
        amount,
        type: actor.weapon.type,
        weapon: true,
        detail: {
          source: weaponLabel,
          category: 'weapon',
          crit: lucky,
          diceFormula: rolled.formula,
          diceRolls: rolled.rolls,
          ...(rolled.flat !== 0 ? { diceFlat: rolled.flat } : {}),
          diceTotal: rolled.total,
          addParts,
          baseTotal: preTotal,
          ...(Math.abs(wMult - 1) > 0.001 ? { preMultParts: [{ label: '武器倍率', mult: Math.round(wMult * 100) / 100 }] } : {}),
        },
      }
    }
    const elem = p.type ?? actor.weapon.type
    // 區分「技能／法術主體骰（黑曜金）」與「附加屬性骰（聖白）」：
    // 1) 武器技能中額外附加的特定屬性傷害段（如至聖斬光耀、靈能打擊靈能、神怒神聖）→ 附加屬性骰
    // 2) 多段法術／技能的第 2 段起帶明確屬性的追傷段（如冰刃的 2d6 寒冰）→ 附加屬性骰
    // 3) 純技能／法術主體傷害段（如火球術 8d6、重擊加骰 1d8、偷襲加骰）→ 技能／法術骰
    const category: AttackDieCategory = p.type && (hasWeaponPart || partIdx > 0) ? 'bonus' : 'ability'
    const baseDice = opts.maximize
      ? (() => {
          const parsed = parseDice(p.dice ?? '1d4')
          const n = parsed.count * diceMult
          const rolls = Array.from({ length: n }, () => parsed.sides)
          return { total: n * parsed.sides + parsed.flat, formula: `${n}d${parsed.sides}${parsed.flat > 0 ? `+${parsed.flat}` : parsed.flat < 0 ? `${parsed.flat}` : ''}`, rolls, flat: parsed.flat }
        })()
      : rollDamageDiceDetail(rng, p.dice ?? '1d4', diceMult, { element: elem, label, crit: lucky, category })
    let diceTotal = baseDice.total
    const allRolls = [...baseDice.rolls]
    const formulas = [baseDice.formula]
    let totalFlat = baseDice.flat
    if (p.scale) {
      const extra = Math.floor((actor.level - 1) / p.scale.per)
      for (let i = 0; i < extra; i++) {
        const sd = opts.maximize
          ? (() => {
              const parsed = parseDice(p.scale!.dice)
              const n = parsed.count * (lucky ? 2 : 1)
              const rolls = Array.from({ length: n }, () => parsed.sides)
              return { total: n * parsed.sides + parsed.flat, formula: `${n}d${parsed.sides}`, rolls, flat: parsed.flat }
            })()
          : rollDamageDiceDetail(rng, p.scale.dice, lucky ? 2 : 1, { element: elem, label, crit: lucky, category })
        diceTotal += sd.total
        allRolls.push(...sd.rolls)
        formulas.push(sd.formula)
        totalFlat += sd.flat
      }
    }
    const addParts: RollPart[] = []
    let amount = diceTotal
    if (p.mod && attrMod !== 0) {
      amount += attrMod
      addParts.push({ label: attrName(abilityAttr), value: attrMod })
    }
    const mergedFormula = formulas.length === 1 ? formulas[0]! : formatAttackDiceFormula(
      allRolls.map((_, idx) => {
        // 簡潔呈現實際骰總式：同面數合併，否則以 + 連接
        const f = idx < baseDice.rolls.length ? parseDice(p.dice ?? '1d4').sides : parseDice(p.scale!.dice).sides
        return f
      }),
    ) + (totalFlat > 0 ? `+${totalFlat}` : totalFlat < 0 ? `${totalFlat}` : '')
    return {
      amount,
      type: elem,
      weapon: false,
      ...(p.pierce ? { pierce: true } : {}),
      detail: {
        source: label,
        category,
        crit: lucky,
        diceFormula: mergedFormula,
        diceRolls: allRolls,
        ...(totalFlat !== 0 ? { diceFlat: totalFlat } : {}),
        diceTotal,
        addParts,
        baseTotal: amount,
      },
    }
  })
}

/**
 * 套用加成、減傷與特殊狀態後扣血。回傳實際造成的傷害（魅惑屬性造成的慾望也算在內）。
 * mult 為技能倍率，half 為豁免成功減半。
 * 慾望戰鬥：魅惑屬性不扣生命，改成增加慾望；被侍奉的人受到的攻擊由侍奉者代為承受；
 * 痛即是悅之類的狀態把受到的生命傷害一部分改成慾望。
 */
function flushReleases(combat: CombatState, rng: Rng) {
  for (const actor of combat.combatants) {
    const queued = actor.releaseQueued ?? 0
    delete actor.releaseQueued
    const status = actor.statuses.map((s) => statusDef(s.id)).find((s) => s.on_release)
    if (!status?.on_release) continue
    for (let i = 0; i < queued; i++) {
      const effects: Effect[] = []
      const amount = status.on_release.amount + (status.on_release.level ? actor.level : 0)
      for (const foe of foesOf(combat, actor)) dealDamage(combat, rng, actor, foe, [{ amount, type: status.on_release.type, weapon: false }], effects, { skipTriggers: true, noFlank: true })
      if (effects.length) push(combat, { actor: actor.id, action: status.name, result: 'success', effects })
    }
  }
}

function computeFlankFor(combat: CombatState, attacker: Combatant | null, target: Combatant, dot?: boolean, noFlank?: boolean): FlankKind {
  if (dot || noFlank || !combat.grid || !attacker?.pos || !target.pos || !target.facing) return 'front'
  if (attacker.id === target.id || attacker.side === target.side) return 'front'
  return flankRelation(attacker.pos, target.pos, target.facing)
}

/** 防止首領轉階段衝擊波反彈傷害導致重複進入 checkBossPhaseTransition 的防重入鎖 */
const phaseTransitionGuard = new Set<string>()

function dealDamage(
  combat: CombatState, rng: Rng, attacker: Combatant | null, target: Combatant, rolls: DamageRoll[],
  effects: Effect[], opts: {
    mult?: number
    half?: boolean
    dot?: boolean
    crit?: boolean
    aoe?: boolean
    noFlank?: boolean
    ignorePhysicalDr?: boolean
    skipTriggers?: boolean
    ability?: AbilityDef
    poiseActive?: boolean
    isEcho?: boolean
    isMelee?: boolean
    onXianshiShifted?: (shifted: boolean) => void
  } = {},
): number {
  let guardConvert = 0
  if (!opts.dot && (!attacker || attacker.side !== target.side)) {
    const guard = target.statuses.find((s) => (statusDef(s.id).guard ?? 0) > 0)
    const protector = guard && combat.combatants.find((c) => c.id === guard.source && c.id !== target.id && isActive(c))
    if (guard && protector) {
      guardConvert = statusDef(guard.id).guard ?? 0
      effects.push({ type: 'note', target: target.id, text: `${protector.name}代為承受` })
      consume(target, [guard])
      target = protector
    }
  }
  // 性戰場：非魅惑的傷害先改成 lust_convert 比例的慾望，再走魅惑傷害的結算（抗性、倍率、加值照舊）
  if (combat.lustOnly) {
    const convert = lewdRules.arena.lust_convert
    rolls = rolls.map((r) => (r.type === 'lust' ? r : { ...r, type: 'lust', amount: Math.floor(r.amount * convert) }))
  }
  let physical = 0
  let other = 0
  let lustTotal = 0
  const parts: { effect: Effect; physical: boolean }[] = []
  let flank = computeFlankFor(combat, attacker, target, opts.dot, opts.noFlank)
  const inferredMelee = opts.isMelee ?? (!!attacker && isMeleeAbility(attacker, opts.ability))

  // 5E 衍生子職業傷害前鉤子（塑能免友傷、強效塑能／聖焰固定傷、霸刀／劍修加算增傷、散打／戰鬥大師／月亮德破甲、暗影切背、符籙貫穿元素抗性）
  const beforeCtx: SubclassBeforeDamageCtx = {
    ability: opts.ability,
    damageTypes: rolls.map((r) => r.type),
    flank,
    poiseActive: !!opts.poiseActive,
    crit: !!opts.crit,
    isEcho: !!opts.isEcho,
    isAoe: !!opts.aoe,
    isMelee: inferredMelee,
    cancelFriendlyFire: false,
    extraOffense: 0,
    flatBonusDamage: 0,
    ignorePhysicalDr: !!opts.ignorePhysicalDr,
    ignorePhysicalDrRatio: 0,
    ignoreElementalResistRatio: 0,
    maximizeDamageDice: false,
    notes: [],
  }
  if (!opts.skipTriggers && !opts.dot && attacker) {
    subclassBeforeDamage(combat, attacker, target, beforeCtx, rng, effects, triggerHost)
    if (beforeCtx.cancelFriendlyFire) {
      effects.push({ type: 'note', target: target.id, text: '【法術塑形】友軍完全免疫範圍法術誤傷' })
      return 0
    }
    if (beforeCtx.minFlank === 'back') flank = 'back'
    else if (beforeCtx.minFlank === 'side' && flank === 'front') flank = 'side'
    if (beforeCtx.flatBonusDamage > 0 && rolls.length > 0) {
      rolls = rolls.map((r, idx) => idx === 0 ? { ...r, amount: r.amount + beforeCtx.flatBonusDamage } : r)
    }
  }
  const effectiveIgnorePhysicalDr = !!opts.ignorePhysicalDr || beforeCtx.ignorePhysicalDr

  // 仙術師【五行相生】：主動傷害屬性與上次不同時 +20% 傷害（五行符籙宗改為加算 +25%）並凝 1 道御劍劍意
  const xianshiShift = !opts.dot && !opts.skipTriggers && attacker && rolls.length
    ? applyXianshiShift(attacker, rolls[0]!.type, effects)
    : { mult: 1, additiveBonus: 0, shifted: false }
  opts.onXianshiShifted?.(xianshiShift.shifted)
  const xianshiMult = xianshiShift.mult
  const totalExtraOffense = beforeCtx.extraOffense + xianshiShift.additiveBonus

  // 玻璃大炮與難度係數：總倍率存於 dmgMult；僅在非普通難度時額外於戰報標註難度倍率
  const dmgMult = attacker?.dmgMult ?? 1
  const diffLabel = attacker?.diffDmgMult ?? 1
  const flankMult = FLANK_MULT[flank]
  const wasActive = isActive(target)
  for (const r of rolls) {
    const off = attacker ? offenseMult(attacker, r.type, totalExtraOffense) : 1
    let def = defenseMult(target, r.type, combat)
    if (beforeCtx.ignoreElementalResistRatio > 0 && damageType(r.type).group === 'elemental' && def > 0 && def < 1) {
      def = Math.round((def + (1 - def) * beforeCtx.ignoreElementalResistRatio) * 10000) / 10000
    }
    if (r.type === 'lust') {
      const bonus = attacker?.lustMods?.bonus ?? 0
      const scaledBonus = Math.floor(bonus * (opts.aoe || opts.dot ? (combatRules.lust?.aoe_bonus ?? 0.5) : 1))
      const resist = r.pierce ? Math.max(0.5, def) : def
      const amount = Math.max(0, Math.floor((r.amount * off + scaledBonus * Math.min(1, off)) * (opts.mult ?? 1) * resist * dmgMult * (opts.half ? 0.5 : 1)))
      lustTotal += gainLust(combat, rng, target, amount, effects)
      continue
    }
    const brokenMult = bossBrokenDamageMult(target)
    const dirGuard = bossDirectionalDamageMult(combat, attacker, target, r.type, flank, !!(opts.dot || opts.skipTriggers))
    let amount = Math.max(0, Math.floor(r.amount * off * (opts.mult ?? 1) * xianshiMult * flankMult * def * dmgMult * brokenMult * dirGuard.mult))
    if (opts.half) amount = Math.floor(amount / 2)
    // 攻擊加成與目標的受傷倍率分開寫，標籤才不會把攻擊方的倍率說成目標的抵抗
    const round2 = (x: number) => Math.round(x * 100) / 100
    const notes = [
      ...(flank === 'back' ? ['背襲 +50%'] : flank === 'side' ? ['側襲 +30%'] : []),
      ...(xianshiMult > 1 ? ['五行相生 +20%'] : []),
      ...(brokenMult > 1 ? ['破防震盪 +25%'] : []),
      ...(dirGuard.mult < 1 && dirGuard.label ? [`${dirGuard.label} ×${round2(dirGuard.mult)}`] : []),
      ...(effectiveIgnorePhysicalDr && damageType(r.type).group === 'physical' ? ['無視物理減傷'] : []),
      ...beforeCtx.notes,
      ...(Math.abs(off - 1) > 0.001 ? [`${off > 1 ? '攻擊加成' : '攻擊削弱'} ×${round2(off)}`] : []),
      ...(Math.abs(diffLabel - 1) > 0.001 ? [`難度 ×${round2(diffLabel)}`] : []),
      ...(Math.abs(def - 1) > 0.001 ? [`${multLabel(def)} ×${round2(def)}`] : []),
    ]
    const isPhysical = damageType(r.type).group === 'physical'
    if (isPhysical) physical += amount
    else other += amount
    const multParts: { label: string; mult: number }[] = [
      ...(r.detail?.preMultParts ?? []),
      ...(Math.abs(off - 1) > 0.001 ? [{ label: off > 1 ? '攻擊增傷' : '攻擊削弱', mult: round2(off) }] : []),
      ...(Math.abs((opts.mult ?? 1) - 1) > 0.001 ? [{ label: '技能倍率', mult: round2(opts.mult!) }] : []),
      ...(xianshiMult > 1 ? [{ label: '五行相生', mult: round2(xianshiMult) }] : []),
      ...(flank === 'back' ? [{ label: '背襲', mult: round2(flankMult) }] : flank === 'side' ? [{ label: '側襲', mult: round2(flankMult) }] : []),
      ...(Math.abs(def - 1) > 0.001 ? [{ label: multLabel(def) || (def > 1 ? '弱點' : '抗性'), mult: round2(def) }] : []),
      ...(Math.abs(dmgMult - 1) > 0.001 ? [{ label: Math.abs(diffLabel - 1) > 0.001 ? '難度與規則倍率' : '戰鬥規則倍率', mult: round2(dmgMult) }] : []),
      ...(brokenMult > 1 ? [{ label: '破防震盪', mult: round2(brokenMult) }] : []),
      ...(dirGuard.mult < 1 && dirGuard.label ? [{ label: dirGuard.label, mult: round2(dirGuard.mult) }] : []),
      ...(opts.half ? [{ label: '豁免減半', mult: 0.5 }] : []),
    ]
    const elemName = damageTypeName(r.type)
    const effect: Effect = {
      type: 'damage',
      target: target.id,
      amount,
      element: elemName,
      ...(notes.length ? { text: notes.join('，') } : {}),
      damageBreakdown: {
        source: r.detail?.source ?? elemName,
        ...(r.detail?.category ? { category: r.detail.category } : {}),
        element: elemName,
        ...(r.detail?.crit ?? opts.crit ? { crit: true } : {}),
        ...(r.detail?.diceFormula ? { diceFormula: r.detail.diceFormula } : {}),
        ...(r.detail?.diceRolls ? { diceRolls: r.detail.diceRolls } : {}),
        ...(r.detail?.diceFlat ? { diceFlat: r.detail.diceFlat } : {}),
        diceTotal: r.detail?.diceTotal ?? r.amount,
        addParts: r.detail?.addParts ? [...r.detail.addParts] : [],
        baseTotal: r.detail?.baseTotal ?? r.amount,
        multParts,
        afterMult: amount,
        cutParts: [],
        ...(effectiveIgnorePhysicalDr && isPhysical ? { ignoredPhysicalDr: true } : {}),
        finalAmount: amount,
      },
    }
    effects.push(effect)
    parts.push({ effect, physical: isPhysical })
  }
  let total = 0
  if (parts.length) {
    // 戰報的每一筆傷害照實際扣掉的寫：各種減免依序扣，說明寫在扣到的那一筆
    const deflect = hasSpecial(target, 'reduce_next')
    let deflected = 0
    if (deflect && physical > 0) {
      deflected = Math.min(physical, deflect.value ?? 0)
      physical -= deflected
      consume(target, [deflect])
    }
    const effectiveArmorDr = effectiveIgnorePhysicalDr
      ? 0
      : Math.floor(target.armorDr * (1 - beforeCtx.ignorePhysicalDrRatio))
    const armorCut = Math.min(physical, effectiveArmorDr)
    physical -= armorCut
    const sum = physical + other
    // 5E 衍生子職業受擊前減傷與隊友攔截（幽域閃避、氣脈借力、獵人多目標 DR、圖騰分擔、奉獻免死代承、防護投射結界、逸聞犀利削語）
    const inCtx: SubclassIncomingDamageCtx = {
      ability: opts.ability,
      damageTypes: rolls.map((r) => r.type),
      isAoe: !!opts.aoe,
      isDot: !!opts.dot,
      isMelee: inferredMelee,
      mult: 1,
      extraDr: 0,
      flatReduce: 0,
      extraResistMult: 1,
      notes: [],
    }
    if (!opts.skipTriggers && sum > 0) {
      subclassIncomingDamage(combat, attacker, target, inCtx, rng, effects, triggerHost)
      if (!opts.dot) {
        subclassAllyDamaged(combat, target, attacker, Math.max(0, sum - modsOf(target, combat).dr - inCtx.extraDr), {
          isAoe: !!opts.aoe,
          preIntercept: true,
          incomingCtx: inCtx,
        }, rng, effects, triggerHost)
      }
    }
    const totalDr = modsOf(target, combat).dr + inCtx.extraDr
    total = Math.max(0, sum - totalDr)
    const statusCut = sum - total
    let subReduced = 0
    if (total > 0 && (inCtx.mult < 1 || inCtx.flatReduce > 0)) {
      const afterMult = Math.max(0, Math.floor(total * Math.max(0.25, inCtx.mult)))
      const afterFlat = Math.max(0, afterMult - inCtx.flatReduce)
      subReduced = total - afterFlat
      total = afterFlat
    }
    const uncanny = hasSpecial(target, 'halve_next')
    let halved = 0
    if (uncanny && total > 0) {
      halved = total - Math.floor(total / 2)
      total -= halved
      consume(target, [uncanny])
      effects.push({ type: 'note', target: target.id, text: '閃避本能：傷害減半' })
    }
    const baseConvert = guardConvert + (opts.crit ? target.lustMods?.critConvert ?? 0 : 0) + target.statuses.reduce((n, s) => n + (statusDef(s.id).convert ?? 0) + (target.hp / target.maxHp < (statusDef(s.id).convert_low?.below ?? 0) ? statusDef(s.id).convert_low?.ratio ?? 0 : 0), 0)
    const convert = baseConvert > 0 ? Math.min(combatRules.lust?.convert_cap ?? 1, baseConvert + (target.lustMods?.convert ?? 0)) : 0
    const room = target.statuses.some((s) => statusDef(s.id).no_climax) ? Math.max(0, effectiveLustMax(target) - (target.lust ?? 0)) : Infinity
    const converted = target.lustMax === undefined ? 0 : Math.min(room, Math.floor(total * Math.max(0, convert)))
    if (converted) total -= converted
    settleDamageParts(parts, [
      { amount: converted, physical: false, label: '轉成慾望' },
      { amount: deflected, physical: true, label: '偏轉', bdLabel: '偏轉' },
      { amount: armorCut, physical: true, label: '減傷', bdLabel: '防具減傷' },
      { amount: statusCut, physical: false, label: '減傷', bdLabel: '狀態減傷' },
      ...(subReduced > 0 ? [{ amount: subReduced, physical: false, label: '流派減傷', bdLabel: '流派減傷' }] : []),
      { amount: halved, physical: false, label: '減半', bdLabel: '閃避本能' },
    ])
    const wardAbsorbed = Math.min(target.tempHp, total)
    applyHpLoss(combat, rng, target, total, effects)
    if (converted) gainLust(combat, rng, target, converted, effects, false)
    if (total > 0) {
      syncBloodRage(target, effects)
      if (target.side === 'enemy' && (target.boss || target.headliner) && isActive(target) && !phaseTransitionGuard.has(target.id)) {
        phaseTransitionGuard.add(target.id)
        try {
          checkBossPhaseTransition(combat, rng, target, effects, triggerHost)
        } finally {
          phaseTransitionGuard.delete(target.id)
        }
      }
      if (!opts.skipTriggers) {
        if (attacker && attacker.id !== target.id) {
          triggerOnDamaged(combat, rng, attacker, target, effects, triggerHost, {
            damageTypes: rolls.map((x) => x.type),
            flank,
            dmg: total,
            isMelee: inferredMelee,
            isAoe: !!opts.aoe,
            wardAbsorbed,
          })
        }
      }
      if (target.side === 'party' && !target.ally) {
        const pm = (target.perkMasteryGain ??= {})
        pm.thick_skin = (pm.thick_skin ?? 0) + 6
        for (const r of rolls) {
          if (r.type === 'fire') pm.fire_born = (pm.fire_born ?? 0) + 20
          else if (r.type === 'cold') pm.cold_blooded = (pm.cold_blooded ?? 0) + 20
          else if (r.type === 'poison') pm.poison_tolerance = (pm.poison_tolerance ?? 0) + 20
        }
      }
    }
    if (wasActive && !isActive(target)) {
      triggerOnKill(combat, attacker, target, effects, rng, triggerHost)
    }
  }
  return total + lustTotal
}

/**
 * 戰報記實際扣掉的傷害：依序套用各種減免（physical 的只扣物理那幾筆，其他的先扣物理再扣其他屬性），
 * 扣掉的部分寫在那一筆的說明裡。負的減傷（受到的傷害變多）加在第一筆有傷害的上。
 */
function settleDamageParts(
  parts: { effect: Effect; physical: boolean }[],
  cuts: { amount: number; physical: boolean; label: string; bdLabel?: string }[],
) {
  for (const c of cuts) {
    if (c.amount < 0) {
      const p = parts.find((x) => (x.effect.amount ?? 0) > 0) ?? parts[0]
      if (p) {
        p.effect.amount = (p.effect.amount ?? 0) - c.amount
        if (p.effect.damageBreakdown) {
          p.effect.damageBreakdown.cutParts.push({ label: '易傷加深', value: -c.amount })
          p.effect.damageBreakdown.finalAmount = p.effect.amount ?? 0
        }
      }
      continue
    }
    let left = c.amount
    const order = c.physical ? parts.filter((x) => x.physical) : [...parts.filter((x) => x.physical), ...parts.filter((x) => !x.physical)]
    for (const p of order) {
      if (left <= 0) break
      const cut = Math.min(left, p.effect.amount ?? 0)
      if (cut <= 0) continue
      p.effect.amount = (p.effect.amount ?? 0) - cut
      p.effect.text = [p.effect.text, `${c.label} -${cut}`].filter(Boolean).join('，')
      if (p.effect.damageBreakdown) {
        p.effect.damageBreakdown.cutParts.push({ label: c.bdLabel ?? c.label, value: -cut })
        p.effect.damageBreakdown.finalAmount = p.effect.amount ?? 0
      }
      left -= cut
    }
  }
}

function markDowned(combat: CombatState, target: Combatant, effects: Effect[], reason?: string) {
  const wasDying = target.vitalState === 'dying'
  target.vitalState = 'downed'
  target.moveLeft = 0
  target.reactionUsed = true
  if (target.side === 'party') target.grievousWound = true
  if (wasDying) effects.push({ type: 'status_remove', target: target.id, status: '瀕死' })
  effects.push({ type: 'status_add', target: target.id, status: target.side === 'enemy' ? '死亡' : '倒地' })
  if (reason) effects.push({ type: 'note', target: target.id, text: reason })
  dropConcentration(combat, target, effects)
  if (target.side === 'party') noteAffinity(combat, target.id, -1, '在戰鬥中倒下')
}

function applyHpLoss(combat: CombatState, rng: Rng, target: Combatant, amount: number, effects: Effect[]) {
  if (amount <= 0) return
  const absorbed = Math.min(target.tempHp, amount)
  target.tempHp -= absorbed
  if (absorbed > 0 && target.side === 'enemy' && target.bossState) {
    trackBossShieldAbsorption(target, absorbed, effects, combat.round)
  }
  const netLoss = Math.max(0, amount - absorbed)

  if (target.side === 'party') {
    if (target.vitalState === 'downed') return
    if (target.vitalState === 'dying') {
      target.hp -= netLoss
      markDowned(combat, target, effects, '瀕死狀態下再次受擊，直接倒地！（非死亡，下次長休前附帶重傷）')
      return
    }
    const nextHp = target.hp - netLoss
    if (nextHp < 1) {
      const undying = hasSpecial(target, 'undying')
      if (undying) {
        target.hp = 1
        consume(target, [undying])
        effects.push({ type: 'note', target: target.id, text: '不倒：保留 1 HP' })
      } else {
        // 保留負數 HP 並進入瀕死狀態（例如 1 HP 受 10 點傷害 → -9 HP，需治療至少 +10 HP 回到 ≥ 1 HP 才能重新作戰）
        target.hp = nextHp
        target.vitalState = 'dying'
        target.moveLeft = 0
        target.reactionUsed = true
        effects.push({ type: 'status_add', target: target.id, status: '瀕死' })
        effects.push({ type: 'note', target: target.id, text: `生命值降至 ${target.hp}，陷入瀕死！（需治療至少 ${1 - target.hp} HP 回到安全生命值）` })
        dropConcentration(combat, target, effects)
        return
      }
    } else {
      target.hp = nextHp
    }
  } else {
    const rawNext = combat.scriptedDefeat ? Math.max(1, target.hp - netLoss) : Math.max(0, target.hp - netLoss)
    target.hp = clampBossPhaseHpLoss(target, rawNext)
    if (target.hp === 0) {
      const undying = hasSpecial(target, 'undying')
      if (undying) {
        target.hp = 1
        consume(target, [undying])
        effects.push({ type: 'note', target: target.id, text: '不倒：保留 1 HP' })
      } else {
        target.vitalState = 'downed'
        effects.push({ type: 'status_add', target: target.id, status: '死亡' })
        dropConcentration(combat, target, effects)
        return
      }
    }
  }
  if (target.concentration) {
    const dc = Math.max(combatRules.concentration.min_dc, Math.floor(amount / 2))
    const save = d20(rng, 0) + mod(target.attrs[combatRules.concentration.attr]) + (target.saveBonus?.[combatRules.concentration.attr] ?? 0)
    if (save < dc) dropConcentration(combat, target, effects)
  }
}

function heal(target: Combatant, amount: number, effects: Effect[]): number {
  const before = target.hp
  const wasDying = target.vitalState === 'dying'
  const wasDowned = target.vitalState === 'downed'
  const raw = Math.max(0, amount)
  target.hp = Math.min(target.maxHp, target.hp + raw)
  const gained = target.hp - before
  effects.push({ type: 'heal', target: target.id, amount: gained })
  if (wasDying) {
    if (target.hp >= 1) {
      delete target.vitalState
      effects.push({ type: 'status_remove', target: target.id, status: '瀕死' })
      effects.push({ type: 'note', target: target.id, text: `脫離瀕死（HP 回復至 ${target.hp}），重新投入戰鬥！` })
    } else {
      effects.push({ type: 'note', target: target.id, text: `仍處於瀕死（HP ${target.hp}，還需回復 ${1 - target.hp} HP 才可重新戰鬥）` })
    }
  } else if ((wasDowned || before <= 0) && target.hp >= 1) {
    delete target.vitalState
    effects.push({ type: 'status_remove', target: target.id, status: '倒地' })
  }
  return raw
}

/** 確保重返戰場（復活／離地）或受擠單位不與其他存活單位重疊；若當前位置被佔則移至最近可站空格 */
function relocateIfOverlapping(combat: CombatState, unit: Combatant) {
  const grid = combat.grid
  if (!grid || !unit.pos) return
  const occ = occupiedSets(combat, unit).all
  if (canOccupyFootprint(grid, unit.pos, unit.footprint, occ)) return
  let best: BattlePos | null = null
  let bestDist = Infinity
  for (let y = 0; y < grid.height; y++) {
    for (let x = 0; x < grid.width; x++) {
      const p = { x, y }
      if (!canOccupyFootprint(grid, p, unit.footprint, occ)) continue
      const d = gridDist(unit.pos, p)
      if (d < bestDist) {
        bestDist = d
        best = p
      }
    }
  }
  if (best) unit.pos = best
}

function applyHeal(
  combat: CombatState,
  rng: Rng,
  healer: Combatant | null,
  target: Combatant,
  amount: number,
  effects: Effect[],
  opts: { isTriggered?: boolean } = {},
): number {
  const wasDowned = target.vitalState === 'downed'
  const beforeHp = target.hp
  const raw = heal(target, amount, effects)
  const gained = Math.max(0, target.hp - beforeHp)
  const overflow = Math.max(0, raw - gained)
  if (wasDowned && isActive(target)) relocateIfOverlapping(combat, target)
  triggerOnHeal(combat, rng, healer, target, raw, effects, triggerHost, !!opts.isTriggered, overflow)
  return raw
}

const triggerHost: TriggerHost = {
  isActive,
  isDying,
  controls,
  alliesOf: (combat, c) => alliesOf(combat, c),
  foesOf: (combat, c) => foesOf(combat, c),
  rollDice: (rng, dice, mult = 1) => rollDice(rng, dice, mult),
  rollBonusDamageDice: (rng, dice, mult = 1, meta) =>
    attackDiceCtx?.aoeShared
      ? rollDice(rng, dice, mult)
      : rollDamageDice(rng, dice, mult, { element: meta.element, label: meta.label, crit: false, category: 'bonus' }),
  savingThrow: (rng, target, attr, dc, combat, effects) => savingThrow(rng, target, attr, dc, combat, effects),
  pushTarget: (combat, actor, target, dist, effects, rng) => {
    if (!combat.grid || !actor.pos || !target.pos || isSubclassImmuneToKnockback(combat, target)) return
    if (target.boss && dist <= 1) return
    const occ = occupiedSets(combat, target).all
    const res = pushDestination(combat.grid, actor.pos, target.pos, dist, occ, target.footprint)
    if (res.moved > 0) {
      target.pos = res.pos
      effects.push({ type: 'move', target: target.id, text: `被擊退 ${res.moved} 格` })
    }
    if (res.collided) {
      const dmg = rollDice(rng, '1d4', 1)
      dealDamage(combat, rng, actor, target, [{ amount: dmg, type: 'bludgeoning', weapon: false }], effects, { skipTriggers: true, noFlank: true })
      effects.push({ type: 'note', target: target.id, text: '撞上障礙物' })
    }
  },
  retreatSelf: (combat, actor, from, dist, effects) => {
    if (!combat.grid || !actor.pos || !from.pos) return
    const occ = occupiedSets(combat, actor).all
    const back = retreatDestination(combat.grid, actor.pos, from.pos, dist, occ, actor.footprint)
    if (back.x !== actor.pos.x || back.y !== actor.pos.y) {
      actor.pos = back
      effects.push({ type: 'move', target: actor.id, text: `幽影後撤至 (${back.x + 1}, ${back.y + 1})` })
    }
  },
  freeFollowUpAttack: (combat, rng, actor, target, mult, effects) => {
    if (!isActive(actor) || !isActive(target)) return
    const r = attackRoll(rng, actor, target, undefined, combat, { effects })
    if (r.hit) {
      const rolls = rollParts(rng, actor, undefined, [{ weapon: true }], r.lucky)
      dealDamage(combat, rng, actor, target, rolls, effects, { mult, crit: r.lucky, noFlank: true, skipTriggers: true })
    } else {
      effects.push({ type: 'note', target: target.id, text: '跟進補射未命中' })
    }
  },
  addThreat: (c, amount) => addThreat(c, amount),
  inflict: (target, inst, effects, ctx) => inflict(target, inst, effects, ctx),
  dealDamage: (combat, rng, attacker, target, rolls, effects, opts) => dealDamage(combat, rng, attacker, target, rolls, effects, opts),
  heal: (combat, rng, healer, target, amount, effects, opts) => applyHeal(combat, rng, healer, target, amount, effects, opts),
  pushLog: (combat, actorId, action, effects, targetId) => push(combat, { actor: actorId, action, ...(targetId ? { target: targetId } : {}), result: 'none', effects }),
  summon: (combat, rng, caster, spec, effects, actionLabel) => summonCombatants(combat, rng, caster, spec, effects, actionLabel),
}

/** 計算同一召喚者目前還可召喚幾個活躍增援單位 */
export function availableSummonSlots(combat: CombatState, caster: Combatant, spec: SummonDef): number {
  if (!enemies[spec.enemy]) return 0
  const maxActive = Math.max(1, spec.max_active ?? 2)
  const ownActive = combat.combatants.filter((c) => c.summonedBy === caster.id && isActive(c)).length
  const sideActive = combat.combatants.filter((c) => c.side === caster.side && isActive(c)).length
  const sideCap = caster.side === 'enemy' ? MAX_ENEMY_COMBATANTS : MAX_PARTY_COMBATANTS + 4
  return Math.max(0, Math.min(spec.count, maxActive - ownActive, sideCap - sideActive))
}

/** 在施法者周圍尋找最適合召喚物落腳的空格（優先鄰近且同高度） */
function findSummonPositions(combat: CombatState, caster: Combatant, count: number, fp?: UnitFootprint): BattlePos[] {
  const grid = combat.grid
  if (!grid || count <= 0) return []
  const occ = new Set<string>()
  for (const c of combat.combatants) {
    if ((!isActive(c) && !isDying(c)) || !c.pos) continue
    for (const cell of footprintCells(c.pos, c.footprint)) occ.add(posKey(cell.x, cell.y))
  }
  const anchor = caster.pos ?? { x: Math.floor(grid.width / 2), y: Math.floor(grid.height / 2) }
  const anchorElev = elevationAt(grid, anchor.x, anchor.y)
  const candidates: { pos: BattlePos; score: number }[] = []
  for (let y = 0; y < grid.height; y++) {
    for (let x = 0; x < grid.width; x++) {
      const p = { x, y }
      if (!canOccupyFootprint(grid, p, fp, occ)) continue
      const d = unitGridDist(anchor, caster.footprint, p, fp)
      const elevDiff = Math.abs(elevationAt(grid, x, y) - anchorElev)
      // 偏好距離施法者 1~3 格且與施法者相近高度的空地
      const score = d + elevDiff * 2.5 + (d === 0 ? 10 : 0)
      candidates.push({ pos: p, score })
    }
  }
  candidates.sort((a, b) => a.score - b.score)
  const chosen: BattlePos[] = []
  for (const cand of candidates) {
    if (chosen.length >= count) break
    if (!canOccupyFootprint(grid, cand.pos, fp, occ)) continue
    chosen.push(cand.pos)
    for (const cell of footprintCells(cand.pos, fp)) occ.add(posKey(cell.x, cell.y))
  }
  return chosen
}

/** 戰鬥中動態召喚戰場增援（受每名召喚者存活上限與戰場敵人總數雙重約束） */
export function summonCombatants(
  combat: CombatState,
  rng: Rng,
  caster: Combatant,
  spec: SummonDef,
  effects: Effect[],
  actionLabel?: string,
): Combatant[] {
  const def = enemies[spec.enemy]
  if (!def) return []
  const slots = availableSummonSlots(combat, caster, spec)
  if (slots <= 0) return []
  const positions = combat.grid ? findSummonPositions(combat, caster, slots, def.footprint) : Array.from({ length: slots }, () => undefined)
  const actualCount = combat.grid ? positions.length : slots
  if (actualCount <= 0) return []

  const diff = DIFFICULTY_DEFS[combat.difficulty ?? 'normal'] ?? DIFFICULTY_DEFS.normal
  const spawned: Combatant[] = []
  const summonsMeta: { id: string; pos: BattlePos }[] = []
  const hpMult = spec.hp_mult ?? 0.85

  for (let i = 0; i < actualCount; i++) {
    let seq = combat.combatants.length + 1
    while (combat.combatants.some((c) => c.id === `s${seq}`)) seq++
    const uid = `s${seq}`
    const existingSame = combat.combatants.filter((c) => c.defId === spec.enemy).length
    const suffix = actualCount > 1 || existingSame > 0 ? ` ${String.fromCharCode(65 + (existingSame % 26))}` : ''
    const unit = fromEnemy(uid, spec.enemy, suffix, rng, 0, diff, 1, ['wounded', 'young', 'old', 'timid', 'rut'])
    unit.side = caster.side
    unit.summoned = true
    unit.summonedBy = caster.id
    unit.boss = false
    unit.headliner = false
    unit.maxHp = Math.max(12, Math.round(unit.maxHp * hpMult))
    unit.hp = unit.maxHp
    const pos = positions[i]
    if (pos) {
      unit.pos = { x: pos.x, y: pos.y }
      summonsMeta.push({ id: unit.id, pos: { x: pos.x, y: pos.y } })
    }
    unit.facing = caster.facing ?? (unit.side === 'party' ? 'E' : 'W')
    const mr = moveRangeFor(unit.attrs.dex) + (unit.moveBonus ?? 0)
    unit.moveMax = mr
    unit.moveLeft = mr
    unit.baseInitiative = unit.initiative

    combat.combatants.push(unit)
    combat.order.push(unit.id)
    combat.startHp[unit.id] = unit.hp
    if (!spec.act_immediately) {
      const acted = (combat.actedThisRound ??= [])
      if (!acted.includes(unit.id)) acted.push(unit.id)
    }
    spawned.push(unit)
  }

  if (spawned.length > 0) {
    syncInitiativeOrder(combat)
    const names = spawned.map((u) => u.name).join('、')
    const summonText = `召喚了 ${spec.label ? `${spec.label}（${names}）` : names} 加入戰場！`
    effects.push({ type: 'note', target: caster.id, text: `🌀 ${summonText}` })
    push(combat, {
      actor: caster.id,
      action: actionLabel ?? `召喚・${spec.label ?? def.name}`,
      result: 'success',
      effects: [{ type: 'note', target: caster.id, text: `🌀 ${summonText}` }],
      ...(summonsMeta.length ? { summons: summonsMeta } : {}),
    })
  }
  return spawned
}

// ---- 命中與豁免 ----

interface AttackResult { hit: boolean; lucky: boolean; result: RollResult; roll: TimelineEntry['roll'] }

function attackRoll(
  rng: Rng,
  actor: Combatant,
  target: Combatant,
  a?: AbilityDef,
  combat?: CombatState,
  opts: { hitBonus?: number; hitLabel?: string; forceCrit?: boolean; flank?: FlankKind; effects?: Effect[] } = {},
): AttackResult {
  const atk = rollFactors(actor, 'attack')
  const tgt = target.statuses.map((s) => ({ s, def: statusDef(s.id) }))
  const flank = opts.flank ?? (combat ? computeFlankFor(combat, actor, target) : 'front')
  const beforeAtk: SubclassBeforeAttackCtx = {
    ability: a,
    flank,
    adv: 0,
    hitBonus: 0,
    forceCrit: false,
    ignoreHalfCover: false,
    evadeBonusForTarget: 0,
    notes: [],
  }
  subclassBeforeAttack(combat, actor, target, beforeAtk)

  let adv = atk.adv - atk.dis + (a?.adv ? 1 : 0) + (isDying(target) ? 1 : 0) + beforeAtk.adv
  // BG3 貼臉遠程受干擾：射程 ≥ 3 的攻擊在敵人貼身 1 格內發動時受劣勢
  const atkRange = a ? abilityRangeOf(actor, a) : weaponRangeOf(actor)
  const rangedThreat = !!combat?.grid && atkRange >= 3 && isThreatened(combat, actor)
  if (rangedThreat) adv -= 1
  const consumedOnTarget: StatusInstance[] = []
  for (const { s, def } of tgt) {
    if (def.attacked_advantage) { adv += 1; if (def.charges !== undefined) consumedOnTarget.push(s) }
    if (def.attacked_disadvantage) adv -= 1
  }
  // 高低差優劣勢與命中檢定加值：
  // 1) 高打低優勢（2d20 取高）：高地→平地／平地→低地命中 +1，高地→低地命中 +2
  // 2) 低打高劣勢（2d20 取低）
  const elevMod = combat?.grid && actor.pos && target.pos ? elevationCombatMod(combat.grid, actor.pos, target.pos) : null
  if (elevMod && elevMod.adv !== 0) adv += elevMod.adv
  let { natural, naturals } = d20Roll(rng, Math.sign(adv))
  const mods = modsOf(actor, combat)
  const stamina = actor.staminaMod ?? 0
  const atkAttr = attrFor(actor, a)
  const extraHit = (opts.hitBonus ?? 0) + beforeAtk.hitBonus
  const highGroundHit = elevMod?.hitBonus ?? 0
  const bonus = actor.prof + mod(actor.attrs[atkAttr]) + mods.hit + (a?.hit ?? 0) + extraHit + highGroundHit
  const luck = rollLuck(rng, atk.luck)
  let total = natural + bonus + luck.total
  const parts: RollPart[] = [
    { label: '熟練', value: actor.prof }, { label: attrName(atkAttr), value: mod(actor.attrs[atkAttr]) },
    { label: '命中加成', value: mods.hit - stamina }, { label: '體力', value: stamina },
    ...(a ? [{ label: a.name, value: a.hit ?? 0 }] : []),
    ...(opts.hitBonus ? [{ label: opts.hitLabel ?? '被動加成', value: opts.hitBonus }] : []),
    ...(beforeAtk.hitBonus ? [{ label: beforeAtk.notes[0] ?? '流派加成', value: beforeAtk.hitBonus }] : []),
    ...(highGroundHit && elevMod ? [{ label: elevMod.label, value: highGroundHit }] : []),
    ...luck.parts,
  ]
  consume(actor, atk.used)
  consume(target, consumedOnTarget)

  const rogueCrit = rogueCritBonus(combat, actor, target, flank, controls(target))
  const subCrit: SubclassCritThresholdCtx = {
    ability: a,
    flank,
    rogueSituational: rogueCrit.situational,
    bonus: 0,
    passiveBonus: 0,
  }
  subclassModifyCritThreshold(combat, actor, target, subCrit)
  // 防超模護欄：常態暴擊閾值硬地板 >= 15（單次爆發暗殺技允許下探至 14），職業＋子職業被動暴擊減免合計 <= 3
  const cappedPassiveCrit = Math.min(3, rogueCrit.bonus + subCrit.bonus)
  const isSingleHitBurst = !!a && ((a.crit ?? 0) >= 3 || a.id === 'assassinate' || a.id.startsWith('sc_assn_'))
  const critFloor = isSingleHitBurst ? 14 : 15
  const effCritThreshold = Math.max(critFloor, luckyThreshold(actor.attrs, mods.crit + (a?.crit ?? 0) + cappedPassiveCrit))
  let lucky = !!opts.forceCrit || beforeAtk.forceCrit || natural >= effCritThreshold
  let evade: number
  let evadeNatural: number | undefined
  let evadeParts: RollPart[] = []
  if (controls(target).has('stun')) {
    evade = 0
  } else {
    const ev = rollFactors(target, 'evade')
    const evRoll = d20Roll(rng, Math.sign(ev.adv - ev.dis))
    const dexEvade = dexEvadeBonus(target.attrs, target.armorDexCap)
    const floor = evadeFloor(target.attrs, target.armorDexCap)
    const evNatural = Math.max(floor, evRoll.natural)
    evadeNatural = evNatural
    const evLuck = rollLuck(rng, ev.luck)
    const coverBonus = !beforeAtk.ignoreHalfCover && combat?.grid && actor.pos && target.pos && atkRange >= 3 && !a?.ignore_los && hasCover(combat.grid, actor.pos, target.pos) ? 2 : 0
    // 迴避骰擲兩次（優勢、劣勢）或被下限墊高時，寫在標籤裡
    const evNote = [
      ...(evRoll.naturals ? [`${evRoll.naturals.join('、')} 取 ${evRoll.natural}`] : []),
      ...(evNatural > evRoll.natural ? [`下限 ${floor}`] : []),
    ]
    const armorLabel = target.armorDexCap === 0 ? '重甲防禦' : target.armorDexCap !== undefined ? '中甲防禦' : '防具'
    const dexLabel = target.armorDexCap !== undefined ? `靈巧 ÷ 2（上限 +${target.armorDexCap}）` : '靈巧 ÷ 2'
    evadeParts = [
      { label: evNote.length ? `迴避骰（${evNote.join('，')}）` : '迴避骰', value: evNatural },
      ...(target.armorDexCap === 0 ? [] : [{ label: dexLabel, value: dexEvade }]),
      { label: armorLabel, value: target.armorEvade }, { label: '迴避加成', value: modsOf(target, combat).evade },
      ...(beforeAtk.evadeBonusForTarget ? [{ label: '多目標防禦', value: beforeAtk.evadeBonusForTarget }] : []),
      ...(coverBonus ? [{ label: '半掩體', value: coverBonus }] : []),
      ...evLuck.parts,
    ]
    evade = sumParts(evadeParts)
    consume(target, ev.used)
  }
  let hit = lucky || (natural !== 1 && total >= evade)
  // 吟遊詩人【命運協奏】：隊友主動回合低骰（2–6，大失敗無效）空刀時消耗 1 枚音符補 +1d6，翻盤成功回 1 AP
  if (!hit && !lucky && natural >= 2 && natural <= 6) {
    const rescue = tryBardFateRescue(combat, rng, actor, natural, total, evade, triggerHost, opts.effects)
    if (rescue.triggered) {
      total += rescue.bonus
      parts.push({ label: '命運協奏', value: rescue.bonus })
      if (rescue.rescued) {
        hit = true
        opts.effects?.push({ type: 'note', target: actor.id, text: `【命運協奏】消耗 1 枚命運音符追加 +${rescue.bonus} 翻盤命中！${rescue.bardName ?? ''}回復 1 AP` })
      } else {
        opts.effects?.push({ type: 'note', target: actor.id, text: `【命運協奏】消耗 1 枚命運音符追加 +${rescue.bonus}（仍未達迴避）` })
      }
    }
  }
  // 5E 衍生子職業檢定失敗救援（瀟灑劍客 Lv.15 優勢重骰、逸聞學院 Lv.15 無雙技藝 +1d8）
  if (!hit && !lucky && natural !== 1) {
    const rfCtx: SubclassRollFailedCtx = {
      kind: 'attack',
      ability: a,
      isMelee: isMeleeAbility(actor, a),
      natural,
      total,
      dc: evade,
      bonusAdded: 0,
      rerollWithAdv: false,
      notes: [],
    }
    subclassRollFailed(combat, actor, rfCtx, rng, opts.effects ?? [], triggerHost)
    if (rfCtx.rerollWithAdv) {
      const reroll = d20Roll(rng, 1)
      natural = reroll.natural
      naturals = reroll.naturals
      total = natural + bonus + luck.total
      lucky = natural >= effCritThreshold
      hit = lucky || (natural !== 1 && total >= evade)
      opts.effects?.push({ type: 'note', target: actor.id, text: `【絕世決鬥者】近戰失手觸發優勢重骰（自然骰 ${natural}）` })
    } else if (rfCtx.bonusAdded > 0) {
      total += rfCtx.bonusAdded
      parts.push({ label: rfCtx.notes[0] ?? '流派補正', value: rfCtx.bonusAdded })
      if (total >= evade) hit = true
    }
  }
  // 重甲高護甲防把原本能命中的攻擊擋下來時，補一條「鐵甲彈開攻擊」的戰報回饋
  if (!hit && natural !== 1 && target.armorDexCap === 0 && target.armorEvade > 0 && total >= evade - target.armorEvade) {
    opts.effects?.push({ type: 'note', target: target.id, text: '鐵甲彈開攻擊！' })
  }
  const result: RollResult = lucky ? 'critical' : natural === 1 ? 'fumble' : hit ? 'success' : 'fail'
  // Phase 4 行為熟練度：命中（打架好手）、暴擊（眼明手快）、成功閃避（身手矯健）
  if (hit && actor.side === 'party' && !actor.ally && target.side !== actor.side) {
    const pm = (actor.perkMasteryGain ??= {})
    pm.brawler = (pm.brawler ?? 0) + 4
    if (lucky) pm.keen_eye = (pm.keen_eye ?? 0) + 20
  } else if (!hit && target.side === 'party' && !target.ally && actor.side !== target.side) {
    const pm = (target.perkMasteryGain ??= {})
    pm.nimble = (pm.nimble ?? 0) + 10
  }
  return {
    hit,
    lucky,
    result,
    roll: {
      dice: withBonus('1d20', bonus),
      value: total,
      dc: evade,
      ...(evadeNatural !== undefined ? { dc_natural: evadeNatural } : {}),
      ...rollBreakdown(natural, parts, { ...(naturals ? { naturals } : {}), dcParts: evadeParts, dcName: '迴避' }),
    },
  }
}

function saveDc(actor: Combatant, a: AbilityDef, target?: Combatant): number {
  return combatRules.save.dc_base + actor.prof + mod(actor.attrs[attrFor(actor, a)]) + (actor.staminaMod ?? 0) + subclassSaveDcBonus(actor, target)
}

function savingThrow(rng: Rng, target: Combatant, attr: AttrId, dc: number, combat?: CombatState, effects?: Effect[]) {
  const f = rollFactors(target, 'save')
  const { natural, naturals } = d20Roll(rng, Math.sign(f.adv - f.dis))
  const stamina = target.staminaMod ?? 0
  const saveMod = modsOf(target, combat).save
  const bonus = mod(target.attrs[attr]) + saveMod + (target.saveBonus?.[attr] ?? 0)
  const luck = rollLuck(rng, f.luck)
  let total = natural + bonus + luck.total
  consume(target, f.used)
  const parts: RollPart[] = [{ label: attrName(attr), value: mod(target.attrs[attr]) }, { label: '豁免加成', value: saveMod - stamina + (target.saveBonus?.[attr] ?? 0) }, { label: '體力', value: stamina }, ...luck.parts]
  let success = total >= dc
  if (!success && natural >= 2 && natural <= 6) {
    const rescue = tryBardFateRescue(combat, rng, target, natural, total, dc, triggerHost, effects)
    if (rescue.triggered) {
      total += rescue.bonus
      parts.push({ label: '命運協奏', value: rescue.bonus })
      if (rescue.rescued) {
        success = true
        effects?.push({ type: 'note', target: target.id, text: `【命運協奏】消耗 1 枚命運音符追加 +${rescue.bonus} 翻盤豁免！${rescue.bardName ?? ''}回復 1 AP` })
      } else {
        effects?.push({ type: 'note', target: target.id, text: `【命運協奏】消耗 1 枚命運音符追加 +${rescue.bonus}（仍未達豁免 DC）` })
      }
    }
  }
  if (!success && natural !== 1) {
    const rfCtx: SubclassRollFailedCtx = {
      kind: 'save',
      isMelee: false,
      natural,
      total,
      dc,
      bonusAdded: 0,
      rerollWithAdv: false,
      notes: [],
    }
    subclassRollFailed(combat, target, rfCtx, rng, effects ?? [], triggerHost)
    if (rfCtx.bonusAdded > 0) {
      total += rfCtx.bonusAdded
      parts.push({ label: rfCtx.notes[0] ?? '流派補正', value: rfCtx.bonusAdded })
      if (total >= dc) success = true
    }
  }
  if (success && target.side === 'party' && !target.ally) {
    const pm = (target.perkMasteryGain ??= {})
    pm.iron_will = (pm.iron_will ?? 0) + 20
  }
  return { success, roll: { dice: withBonus('1d20', bonus), value: total, dc, save: true, ...rollBreakdown(natural, parts, naturals ? { naturals } : {}) } }
}

// ---- 武器攻擊與能力 ----

/** 攻擊方狀態的命中附加效果（毒刃、聖戰斗篷等），回傳額外傷害。 */
function onHitExtras(combat: CombatState, actor: Combatant, target: Combatant, rng: Rng, effects: Effect[]): DamageRoll[] {
  const extra: DamageRoll[] = []
  const used: StatusInstance[] = []
  for (const s of actor.statuses) {
    const hit = statusDef(s.id).on_hit
    if (!hit) continue
    if (hit.dice && hit.type) {
      const statusName = statusDef(s.id).name
      const rolled = rollDamageDiceDetail(rng, hit.dice, 1, { element: hit.type, label: statusName, crit: false, category: 'bonus' })
      extra.push({
        amount: rolled.total,
        type: hit.type,
        weapon: false,
        detail: {
          source: statusName,
          category: 'bonus',
          diceFormula: rolled.formula,
          diceRolls: rolled.rolls,
          ...(rolled.flat !== 0 ? { diceFlat: rolled.flat } : {}),
          diceTotal: rolled.total,
          addParts: [],
          baseTotal: rolled.total,
        },
      })
    }
    if (hit.status) {
      inflict(target, { id: hit.status, turns: hit.turns ?? 1, source: actor.id }, effects, { combat, rng, source: actor })
    }
    if (statusDef(s.id).charges !== undefined) used.push(s)
  }
  consume(actor, used)
  return extra
}

function weaponAttack(combat: CombatState, rng: Rng, actor: Combatant, target: Combatant, action: string, isReaction = false) {
  if (actor.pos && target.pos && actor.id !== target.id) {
    actor.facing = facingFromDelta(target.pos.x - actor.pos.x, target.pos.y - actor.pos.y, actor.facing ?? (actor.side === 'party' ? 'E' : 'W'))
  }
  const flank = computeFlankFor(combat, actor, target)
  const effects: Effect[] = []
  const triumph = target.side !== actor.side ? consumeTriumph(actor, effects) : null
  const poise = !isReaction && target.side !== actor.side && isWufuPoiseTriggered(actor, 'attack')
  const r = attackRoll(rng, actor, target, undefined, combat, {
    ...(triumph ? { hitBonus: triumph.hitBonus, hitLabel: '乘勝' } : {}),
    flank,
    effects,
  })
  const wMelee = (actor.weapon.range ?? 1) <= 2
  if (r.hit) {
    const wasDying = isDying(target)
    const rolls = rollParts(rng, actor, undefined, [{ weapon: true }], r.lucky)
    rolls.push(...onHitExtras(combat, actor, target, rng, effects))
    let xianshiShifted = false
    const dealtDmg = dealDamage(combat, rng, actor, target, rolls, effects, {
      mult: triumph?.dmgMult ?? 1,
      crit: r.lucky,
      ignorePhysicalDr: poise,
      poiseActive: poise,
      isMelee: wMelee,
      onXianshiShifted: (s) => { xianshiShifted = s },
    })
    if (wasDying && isDying(target)) {
      markDowned(combat, target, effects, '瀕死狀態下再次被命中，直接倒地！（非死亡，下次長休前附帶重傷）')
    }
    if (!isReaction) {
      triggerOnHit(combat, rng, actor, target, {
        crit: r.lucky,
        poiseActive: poise,
        dealtDamage: dealtDmg,
        effects,
        damageTypes: rolls.map((x) => x.type),
        flank,
        isAoe: false,
        xianshiShifted,
      }, triggerHost)
    }
  } else if (!isReaction) {
    subclassMiss(combat, actor, target, { isMelee: wMelee, isRanged: !wMelee }, rng, effects, triggerHost)
  }
  if (!isReaction) recordWufuAction(actor, 'attack')
  push(combat, {
    actor: actor.id, action, target: target.id, roll: r.roll, result: r.result, effects,
    ...(r.hit && flank !== 'front' ? { flank } : {}),
  })
}

/** 挑出地格 AOE 的預設中心格（優先涵蓋最多敵人，並迴避誤傷自己同伴！） */
function defaultAoeTile(combat: CombatState, actor: Combatant, a: AbilityDef, targetId?: string): BattlePos | undefined {
  if (!combat.grid || !actor.pos) return undefined
  if (a.aoe?.shape === 'self_area') return actor.pos
  if (targetId && !isFriendlyFireAoe(a, actor)) {
    const t = combat.combatants.find((c) => c.id === targetId && c.pos)
    if (t?.pos) return t.pos
  }
  const candidates = validCastTiles(combat, actor, a)
  if (!candidates.length) return undefined
  let best = candidates[0]!
  let bestScore = -Infinity
  for (const p of candidates) {
    const hits = previewAoeCells(combat, actor, a, p).targets
    const foeHits = hits.filter((u) => u.side !== actor.side).length
    const allyHits = hits.filter((u) => u.side === actor.side && u.id !== actor.id).length
    const score = a.target === 'all_allies' ? hits.length : foeHits * 2 - allyHits * 3
    if (score > bestScore) {
      bestScore = score
      best = p
    }
  }
  return best
}

function pickTargets(combat: CombatState, rng: Rng, actor: Combatant, a: AbilityDef, targetId?: string, tile?: BattlePos): Combatant[] {
  if (combat.grid && actor.pos && a.aoe) {
    const center = tile ?? defaultAoeTile(combat, actor, a, targetId)
    if (center) {
      const hit = previewAoeCells(combat, actor, a, center).targets
      if (hit.length > 0 || a.move?.kind === 'leap' || a.aoe.shape === 'square' || a.aoe.shape === 'line' || a.aoe.shape === 'cone') {
        return hit
      }
    }
  }
  switch (a.target) {
    case 'self': return [actor]
    case 'all_enemies': return foesOf(combat, actor)
    // 復活：倒下的友軍也算；全體治療：瀕死的友軍也算
    case 'all_allies': return a.revive ? combat.combatants.filter((x) => x.side === actor.side && !x.fled) : a.heal ? healableAlliesOf(combat, actor) : alliesOf(combat, actor)
    case 'random_enemies': {
      const r = abilityRangeOf(actor, a)
      const inR = combat.grid && actor.pos ? foesOf(combat, actor).filter((f) => isInRange(combat, actor, f, r, !!a.ignore_los)) : foesOf(combat, actor)
      const foes = inR.length ? inR : foesOf(combat, actor)
      return Array.from({ length: a.count ?? 1 }, () => rng.pick(foes))
    }
    default: {
      const valid = validTargets(combat, actor.id, a)
      const target = targetId ? valid.find((t) => t.id === targetId) : valid[0]
      if (!target) throw new Error('無效的目標或超出射程')
      return [target]
    }
  }
}

function applyValue(rng: Rng, actor: Combatant, a: AbilityDef, v?: ApplyDef['value']): number | undefined {
  if (!v) return undefined
  return (v.flat ?? 0) + (v.dice ? rollDice(rng, v.dice, 1) : 0) + (v.mod ? mod(actor.attrs[attrFor(actor, a)]) : 0) + (v.level ? actor.level : 0)
}

function applyStatuses(
  combat: CombatState, rng: Rng, actor: Combatant, a: AbilityDef, target: Combatant | null,
  when: 'hit' | 'fail' | 'always', effects: Effect[], dice?: string, once?: Set<string>,
) {
  const defaultOn = a.resolve === 'attack' ? 'hit' : a.resolve === 'save' ? 'fail' : 'always'
  for (const ap of a.apply ?? []) {
    if (!ap?.status) continue
    const on = ap.on ?? defaultOn
    if (on !== 'always' && on !== when) continue
    const to = ap.to ?? 'target'
    const recipients =
      to === 'self' ? [actor]
      : to === 'allies' ? alliesOf(combat, actor)
      : to === 'enemies' ? foesOf(combat, actor)
      : target && isActive(target) ? [target] : []
    // 對全隊或全體敵人的狀態，在多目標能力中只套用一次
    // （once：這次施放已經套用過的，多目標能力每個目標的紀錄是分開的，只看 effects 會每個目標都再套一次全隊）
    if (to === 'allies' || to === 'enemies' || to === 'self') {
      const key = `${to}:${ap.status}`
      if (once?.has(key) || effects.some((e) => e.status === statusDef(ap.status).name && e.type === 'status_add')) continue
      once?.add(key)
    }
    for (const r of recipients) {
      if (a.hp_limit !== undefined && r.hp > a.hp_limit) {
        effects.push({ type: 'note', target: r.id, text: '生命值過高，無效' })
        continue
      }
      if (ap.if_slave && !r.slave) continue
      if (ap.if_lust !== undefined) {
        if (r.lustMax === undefined || r.lust === undefined) continue
        const lMax = effectiveLustMax(r)
        if (lMax <= 0 || r.lust / lMax < ap.if_lust) continue
      }
      if (ap.if_weaker && r.level >= actor.level) {
        effects.push({ type: 'note', target: r.id, text: `${statusDef(ap.status).name}：等級不比對方低，無效` })
        continue
      }
      if (ap.save) {
        const s = savingThrow(rng, r, ap.save, saveDc(actor, a), combat, effects)
        if (s.success) {
          effects.push({ type: 'note', target: r.id, text: `${statusDef(ap.status).name}：豁免成功` })
          continue
        }
      }
      const def = statusDef(ap.status)
      inflict(r, {
        id: ap.status, turns: ap.turns, source: actor.id,
        ...(def.charges !== undefined ? { charges: def.charges } : {}),
        ...(ap.value ? { value: applyValue(rng, actor, a, ap.value) } : {}),
        ...(a.concentration ? { conc: `${actor.id}:${a.id}` } : {}),
        ...(dice && (def.dot || def.pulse) ? { dice } : {}),
      }, effects, { combat, rng, source: actor, ability: a })
    }
  }
}

/** 能力對身上有奴隸印記的人的傷害倍率 */
function slaveMult(a: AbilityDef, target: Combatant): number {
  return a.vs_slave && target.slave ? a.vs_slave : 1
}

/** 能力的 brood：怪物命中隊伍這邊的人時記一層植入（戰鬥結束時只有主角的會擲，brood.ts 的 settleImplants） */
function implantBrood(actor: Combatant, a: AbilityDef, target: Combatant, effects: Effect[]) {
  if (!a.brood || actor.side !== 'enemy' || target.side !== 'party' || target.ally || !tagsAllowed(['monster_brood', 'pc_unwilling'])) return
  const id = a.brood.parasite ?? (actor.defId ? enemies[actor.defId]?.brood : undefined)
  if (!id) return
  ;((target.implants ??= {})[id] ??= []).push({ chance: a.brood.chance, ...(actor.defId ? { monster: actor.defId } : {}) })
  effects.push({ type: 'note', target: target.id, text: '被植入了什麼東西' })
}

function useAbility(
  combat: CombatState,
  rng: Rng,
  actor: Combatant,
  base: AbilityDef,
  targetId?: string,
  wantedCircle?: number,
  tile?: BattlePos,
  opts: { isEcho?: boolean } = {},
) {
  const isEcho = !!opts.isEcho
  // 支付代價（升環不多花行動點；奧術回響免費釋放不扣 AP、環位與限次；防護學派 Lv.11 每回合首次防護技 AP -1）
  if (!isEcho) actor.ap -= abilityApCost(base, actor, true)
  let a = base
  let label = isEcho ? `${a.name}・奧術回響` : a.name
  let statusDice: string | undefined
  let usedCircle: number | undefined = wantedCircle
  if (a.type === 'spell') {
    const circle = isEcho ? (wantedCircle ?? a.circle ?? 1) : castCircle(actor, a, wantedCircle)!
    usedCircle = circle
    if (!isEcho) actor.slots[circle - 1]! -= 1
    const up = upcastLevels(a, circle)
    a = upcastAbility(base, up)
    statusDice = upcastStatusDice(base, up)
    label = `${a.name}（${circle} 環${up > 0 && base.upcast ? '・升環' : ''}${isEcho ? '・奧術回響' : ''}）`
  }
  if (!isEcho) {
    if (a.type === 'cantrip') actor.usedTurn[CANTRIP_KEY] = 1
    if (a.uses?.per_turn !== undefined) actor.usedTurn[a.id] = (actor.usedTurn[a.id] ?? 0) + 1
    if (a.uses?.per_combat !== undefined) actor.usedCombat[a.id] = (actor.usedCombat[a.id] ?? 0) + 1
    if (a.uses?.per_rest !== undefined) actor.usedRest[a.id] = (actor.usedRest[a.id] ?? 0) + 1
  }
  if (a.concentration) dropConcentration(combat, actor)

  // 塑能學派 Lv.15 法術過載：每戰 1 次 1–5 環範圍傷害法術滿骰（不與奧術爆發必暴疊加翻倍爆表）
  const overchannel = tryConsumeEvocationOverchannel(actor, base, usedCircle ?? base.circle ?? 1, isEcho)
  // 生命領域 Lv.15 至高療癒：整次治療施放（含群體治療全體目標）共享每回合 1 次滿骰
  const supremeHealing = !isEcho && tryConsumeLifeSupremeHealing(actor, a)
  // 法師【奧術回響】：奧術爆發（9 層消耗）使本次耗環法術必定幸運一擊
  const arcaneBurst = !overchannel && consumeArcaneBurst(actor, base, isEcho)
  const isOffensiveAbility = a.resolve === 'attack' || !!a.damage?.length || a.target === 'enemy' || a.target === 'all_enemies' || a.target === 'random_enemies'
  const poise = !isEcho && isOffensiveAbility && isWufuPoiseTriggered(actor, 'skill')
  let poiseConsumed = false
  const triumphCastEffects: Effect[] = []
  let triumphForCast = !isEcho && a.resolve === 'attack' && isOffensiveAbility ? consumeTriumph(actor, triumphCastEffects) : null

  // 前置位移（瞬移 teleport / 跳躍 leap / 衝鋒 charge）
  if (combat.grid && actor.pos && a.move) {
    if (a.move.kind === 'teleport' || a.move.kind === 'leap') {
      const valid = validCastTiles(combat, actor, a)
      let dest = (tile && valid.some((p) => p.x === tile.x && p.y === tile.y)) ? tile : undefined
      if (!dest && a.target === 'enemy' && valid.length > 0) {
        const wanted = targetId
          ? combat.combatants.find((c) => c.id === targetId && isActive(c) && c.pos)
          : foesOf(combat, actor).find((c) => c.pos)
        const atkRange = Math.max(1, abilityRangeOf(actor, a))
        if (wanted?.pos) {
          const candidates = valid.filter((p) => {
            if (unitGridDist(p, actor.footprint, wanted.pos!, wanted.footprint) > atkRange) return false
            if (atkRange <= 2 && !canMeleeAcrossElevation(combat.grid!, p, wanted.pos!, actor.footprint, wanted.footprint, atkRange)) return false
            if (!a.ignore_los && atkRange >= 3 && !hasLineOfSight(combat.grid!, p, wanted.pos!)) return false
            return true
          })
          if (candidates.length > 0) {
            const rank = (p: BattlePos) => {
              const fl = wanted.facing ? flankRelation(p, wanted.pos!, wanted.facing) : 'front'
              return (fl === 'back' ? 100 : fl === 'side' ? 50 : 0) - unitGridDist(p, actor.footprint, wanted.pos!, wanted.footprint) * 2
            }
            candidates.sort((p, q) => rank(q) - rank(p))
            dest = candidates[0]
          }
        }
      }
      if (!dest) dest = valid[0]
      if (dest) {
        const fromPos = { ...actor.pos }
        actor.facing = facingFromDelta(dest.x - fromPos.x, dest.y - fromPos.y, actor.facing ?? (actor.side === 'party' ? 'E' : 'W'))
        actor.pos = { x: dest.x, y: dest.y }
        const mvPath = [fromPos, { x: dest.x, y: dest.y }]
        push(combat, {
          actor: actor.id,
          action: `${label}（${a.move.kind === 'teleport' ? '瞬移' : '飛躍'}至 (${dest.x + 1}, ${dest.y + 1})）`,
          result: 'success',
          effects: [{ type: 'move', target: actor.id, text: `移至 (${dest.x + 1}, ${dest.y + 1})` }],
          moves: [{ id: actor.id, path: mvPath, ...(a.move.kind === 'teleport' ? { teleport: true } : {}) }],
          ...(a.move.kind === 'leap' ? { movePath: mvPath } : {}),
        })
      }
    } else if (a.move.kind === 'charge') {
      const chargeTarget = targetId
        ? combat.combatants.find((c) => c.id === targetId && isActive(c))
        : validTargets(combat, actor.id, a)[0]
      if (chargeTarget?.pos) {
        const { all } = occupiedSets(combat, actor)
        const linePath = chargeLinePath(combat.grid, actor.pos, chargeTarget.pos, a.move.dist, all, actor.footprint, chargeTarget.footprint)
        const dest = linePath ? linePath[linePath.length - 1]! : null
        if (linePath && dest && linePath.length >= 2) {
          actor.facing = facingFromDelta(chargeTarget.pos.x - actor.pos.x, chargeTarget.pos.y - actor.pos.y, actor.facing ?? (actor.side === 'party' ? 'E' : 'W'))
          actor.pos = dest
          push(combat, {
            actor: actor.id,
            action: `${label}・直線衝鋒至 (${dest.x + 1}, ${dest.y + 1})`,
            result: 'none',
            effects: [{ type: 'move', target: actor.id, text: `衝鋒至 (${dest.x + 1}, ${dest.y + 1})` }],
            movePath: linePath,
            moves: [{ id: actor.id, path: linePath }],
          })
        }
      }
    }
  }

  const burstValue = a.burst ? Math.min(Math.max(0, actor.lust ?? 0), Math.round(lustMaxFor(actor.level) * (combatRules.lust?.burst_cap ?? 1.5))) : 0
  const potency = purityPotency(actor, a)
  if (a.lust_cost) actor.lust = Math.max(lustFloor(actor), (actor.lust ?? 0) - a.lust_cost)
  if (a.burst) actor.lust = lustFloor(actor)
  if (a.exposure) actor.exposureGain = (actor.exposureGain ?? 0) + a.exposure
  const targets = pickTargets(combat, rng, actor, a, targetId, tile)
  if (a.concentration) actor.concentration = a.id
  let anyHit = false
  let anyCritOrKill = false
  let dealt = 0
  const aliveTargetsBefore = new Set(targets.filter((t) => t.side !== actor.side && isActive(t)).map((t) => t.id))
  // 給全隊、全體敵人、自己的狀態：整次施放只套一次（不是每個目標各套一次）
  const appliedOnce = new Set<string>()
  const primaryFoePos = targets.find((t) => t.side !== actor.side && t.pos)?.pos

  if (targets.length === 0 && a.aoe) {
    push(combat, { actor: actor.id, action: `${label}（範圍內沒有目標）`, result: 'none' })
  }

  // 範圍傷害技能（如火球術 8d6）：全場共用一把實體攻擊骰（符合桌遊規則，不因敵人數倍增）
  const isSharedAoeDice = !!a.aoe && targets.length > 1 && (a.hits ?? 1) === 1
  if (attackDiceCtx && isSharedAoeDice) {
    attackDiceCtx.aoeShared = true
  }

  for (const target of targets) {
    if (attackDiceCtx && attackDiceCtx.mode === 'apply' && isSharedAoeDice) {
      attackDiceCtx.aoeCursor = 0
    }
    if (actor.pos && target.pos && actor.id !== target.id) {
      actor.facing = facingFromDelta(target.pos.x - actor.pos.x, target.pos.y - actor.pos.y, actor.facing ?? (actor.side === 'party' ? 'E' : 'W'))
    }
    const isFriendly = target.side === actor.side && target.id !== actor.id && isFriendlyFireAoe(a, actor)
    const flank = isFriendly ? 'front' : computeFlankFor(combat, actor, target)
    for (let h = 0; h < (a.hits ?? 1); h++) {
      if (!isActive(target) && !isDying(target) && a.target !== 'ally_or_downed' && !a.revive) break
      const effects: Effect[] = []
      if (triumphCastEffects.length) {
        effects.push(...triumphCastEffects.splice(0, triumphCastEffects.length))
      }
      if (overchannel && h === 0 && target === targets[0]) {
        effects.push({ type: 'note', target: actor.id, text: '【法術過載】本次範圍法術全部傷害骰取最大值！' })
      }
      let rollInfo: TimelineEntry['roll']
      let result: RollResult = 'success'
      let landed = false
      const isSkillMelee = a.type !== 'spell' && a.type !== 'cantrip'
        && (abilityRangeOf(actor, a) <= 2 || a.move?.kind === 'charge' || a.move?.kind === 'leap' || (a.move?.kind === 'teleport' && a.target === 'enemy'))
      const isAoeAbility = !!a.aoe || a.target === 'all_enemies' || a.target === 'random_enemies'

      if (isFriendly) {
        // 友方傷害判定：同陣營隊友落入範圍傷害技能內時，進行檢定（投 D20）；未通過則受到友方傷害，通過則驚險閃避！
        if (a.resolve === 'attack') {
          const r = attackRoll(rng, actor, target, a, combat)
          rollInfo = r.roll
          result = r.result
          if (r.hit) {
            landed = true
            const wasDying = isDying(target)
            if (a.damage?.length) {
              const rolls = rollParts(rng, actor, a, a.damage, r.lucky, { maximize: overchannel })
              dealt += dealDamage(combat, rng, actor, target, rolls, effects, {
                mult: (a.mult ?? 1) * potency,
                crit: r.lucky,
                aoe: isAoeAbility,
                ability: a,
                isEcho,
                isMelee: isSkillMelee,
              })
            }
            if (wasDying && isDying(target)) {
              markDowned(combat, target, effects, '瀕死狀態下再次被命中，直接倒地！（非死亡，下次長休前附帶重傷）')
            }
            applyStatuses(combat, rng, actor, a, target, 'hit', effects, statusDice, appliedOnce)
            effects.push({ type: 'note', target: target.id, text: '友方傷害' })
          } else {
            effects.push({ type: 'note', target: target.id, text: '閃避友方誤傷' })
          }
        } else {
          const s = savingThrow(rng, target, a.save ?? 'dex', saveDc(actor, a, target), combat, effects)
          rollInfo = s.roll
          result = s.success ? 'fail' : 'success'
          if (!s.success) {
            landed = true
            if (a.damage?.length) {
              const rolls = rollParts(rng, actor, a, a.damage, false, { maximize: overchannel })
              dealt += dealDamage(combat, rng, actor, target, rolls, effects, {
                mult: (a.mult ?? 1) * potency,
                aoe: isAoeAbility,
                ability: a,
                isEcho,
                isMelee: isSkillMelee,
              })
            }
            applyStatuses(combat, rng, actor, a, target, 'fail', effects, statusDice, appliedOnce)
            effects.push({ type: 'note', target: target.id, text: '友方傷害' })
          } else {
            effects.push({ type: 'note', target: target.id, text: '閃避友方誤傷' })
          }
        }
      } else if (a.resolve === 'attack') {
        const hitTriumph = triumphForCast
        triumphForCast = null
        const hitPoise = poise && !poiseConsumed
        const r = attackRoll(rng, actor, target, a, combat, {
          ...(hitTriumph ? { hitBonus: hitTriumph.hitBonus, hitLabel: '乘勝' } : {}),
          ...(arcaneBurst ? { forceCrit: true } : {}),
          flank,
          effects,
        })
        if (arcaneBurst) effects.push({ type: 'note', target: actor.id, text: '【奧術爆發】本次耗環法術必定觸發幸運一擊！' })
        rollInfo = r.roll
        result = r.result
        if (r.hit) {
          anyHit = true
          landed = true
          const wasDying = isDying(target)
          let xianshiShifted = false
          let hitDmgTypes: string[] = []
          if (a.damage?.length) {
            const rolls = rollParts(rng, actor, a, a.damage, r.lucky, { maximize: overchannel })
            if (a.damage.some((p) => p.weapon)) rolls.push(...onHitExtras(combat, actor, target, rng, effects))
            hitDmgTypes = rolls.map((x) => x.type)
            dealt += dealDamage(combat, rng, actor, target, rolls, effects, {
              mult: (a.mult ?? 1) * potency * slaveMult(a, target) * (hitTriumph?.dmgMult ?? 1),
              crit: r.lucky,
              aoe: isAoeAbility,
              ignorePhysicalDr: hitPoise,
              ability: a,
              poiseActive: hitPoise,
              isEcho,
              isMelee: isSkillMelee,
              onXianshiShifted: (s) => { xianshiShifted = s },
            })
          }
          if (wasDying && isDying(target)) {
            markDowned(combat, target, effects, '瀕死狀態下再次被命中，直接倒地！（非死亡，下次長休前附帶重傷）')
          }
          applyStatuses(combat, rng, actor, a, target, 'hit', effects, statusDice, appliedOnce)
          implantBrood(actor, a, target, effects)
          if (hitPoise) poiseConsumed = true
          triggerOnHit(combat, rng, actor, target, {
            crit: r.lucky,
            poiseActive: hitPoise,
            dealtDamage: dealt,
            effects,
            ability: a,
            damageTypes: hitDmgTypes,
            flank,
            isAoe: isAoeAbility,
            xianshiShifted,
          }, triggerHost)
        } else {
          subclassMiss(combat, actor, target, { ability: a, isMelee: isSkillMelee, isRanged: !isSkillMelee }, rng, effects, triggerHost)
        }
      } else if (a.resolve === 'save') {
        const s = savingThrow(rng, target, a.save ?? 'dex', saveDc(actor, a, target), combat, effects)
        rollInfo = s.roll
        result = arcaneBurst ? 'critical' : s.success ? 'fail' : 'success'
        if (!s.success) landed = true
        if (arcaneBurst) effects.push({ type: 'note', target: actor.id, text: '【奧術爆發】本次耗環法術觸發幸運一擊（傷害骰翻倍）！' })
        const potentCantripHalf = s.success && a.type === 'cantrip' && a.on_save === 'none' && hasEvocationPotentCantrip(actor)
        if (a.damage?.length && (!(s.success && a.on_save === 'none') || potentCantripHalf)) {
          if (potentCantripHalf) effects.push({ type: 'note', target: target.id, text: '【強效戲法】豁免成功仍承受半額戲法傷害' })
          const hitPoise = poise && !poiseConsumed
          const rolls = rollParts(rng, actor, a, a.damage, arcaneBurst, { maximize: overchannel })
          let xianshiShifted = false
          dealt += dealDamage(combat, rng, actor, target, rolls, effects, {
            mult: (a.mult ?? 1) * potency * slaveMult(a, target),
            half: s.success,
            crit: arcaneBurst,
            aoe: isAoeAbility,
            ignorePhysicalDr: hitPoise,
            ability: a,
            poiseActive: hitPoise,
            isEcho,
            isMelee: isSkillMelee,
            onXianshiShifted: (sh) => { xianshiShifted = sh },
          })
          if (hitPoise) poiseConsumed = true
          if (target.side !== actor.side) {
            triggerOnHit(combat, rng, actor, target, {
              crit: arcaneBurst,
              poiseActive: hitPoise,
              dealtDamage: dealt,
              effects,
              ability: a,
              damageTypes: rolls.map((x) => x.type),
              flank,
              isAoe: isAoeAbility,
              xianshiShifted,
            }, triggerHost)
          }
        }
        if (!s.success) applyStatuses(combat, rng, actor, a, target, 'fail', effects, statusDice, appliedOnce)
      } else {
        landed = true
        if (arcaneBurst && a.damage?.length) {
          result = 'critical'
          effects.push({ type: 'note', target: actor.id, text: '【奧術爆發】本次耗環法術觸發幸運一擊（傷害骰翻倍）！' })
        }
        const hitPoise = poise && !poiseConsumed && !!a.damage?.length
        let xianshiShifted = false
        resolveAuto(combat, rng, actor, a, target, effects, {
          forceCrit: arcaneBurst,
          ignorePhysicalDr: hitPoise,
          potency,
          circle: usedCircle,
          isEcho,
          maximizeDamage: overchannel,
          maximizeHeal: supremeHealing,
          onXianshiShifted: (sh) => { xianshiShifted = sh },
        })
        const dmgThis = effects.filter((e) => e.type === 'damage').reduce((sum, e) => sum + (e.amount ?? 0), 0)
        dealt += dmgThis
        applyStatuses(combat, rng, actor, a, target, 'always', effects, statusDice, appliedOnce)
        if (dmgThis > 0 && target.side !== actor.side) {
          if (hitPoise) poiseConsumed = true
          triggerOnHit(combat, rng, actor, target, {
            crit: arcaneBurst,
            poiseActive: hitPoise,
            dealtDamage: dmgThis,
            effects,
            ability: a,
            damageTypes: (a.damage ?? []).map((p) => p.type ?? actor.weapon.type),
            flank,
            isAoe: isAoeAbility,
            xianshiShifted,
          }, triggerHost)
        }
      }

      if (landed) {
        if (a.lust_gain) gainLust(combat, rng, target, a.lust_gain.flat * (target.id === actor.id ? (combat.lustMult ?? 1) * (target.lustMods?.self ?? 1) : 1), effects, target.id !== actor.id)
        if (a.lust_relief && target.lust !== undefined) {
          const old = target.lust
          target.lust = Math.max(lustFloor(target), target.lust - Math.max(0, Math.round(a.lust_relief * potency * (1 + (target.lustMods?.relief ?? 0)))))
          effects.push({ type: 'lust', target: target.id, amount: target.lust - old })
        }
        if (a.burst && burstValue > 0) {
          const amount = Math.max(0, Math.floor(burstValue * a.burst.mult * (1 + (actor.lustMods?.burst ?? 0))) + mod(actor.attrs[attrFor(actor, a)]))
          if (a.burst.heal) applyHeal(combat, rng, actor, target, amount, effects)
          else dealDamage(combat, rng, actor, target, [{ amount, type: a.burst.type ?? 'fire', weapon: false }], effects)
        }
      }
      // 命中／豁免失敗後的目標擊退（knockback）或拉近（pull）；層主穩如磐石，免疫 1 格小擊退
      const hitMoves: { id: string; path: BattlePos[] }[] = []
      if (landed && h === 0 && combat.grid && actor.pos && target.pos && target.id !== actor.id && isActive(target) && a.move) {
        if (a.move.kind === 'knockback' && !(target.boss && a.move.dist <= 1) && !isSubclassImmuneToKnockback(combat, target)) {
          const oldPos = { ...target.pos }
          const occ = occupiedSets(combat, target).all
          const res = pushDestination(combat.grid, actor.pos, target.pos, a.move.dist, occ, target.footprint)
          if (res.moved > 0) {
            target.pos = res.pos
            hitMoves.push({ id: target.id, path: [oldPos, { ...res.pos }] })
            effects.push({ type: 'move', target: target.id, text: `被擊退 ${res.moved} 格` })
          }
          if (res.collided) {
            const dmg = rollDice(rng, '1d4', 1)
            dealt += dealDamage(combat, rng, actor, target, [{ amount: dmg, type: 'bludgeoning', weapon: false }], effects)
            effects.push({ type: 'note', target: target.id, text: '撞上障礙物' })
          }
        } else if (a.move.kind === 'pull') {
          const oldPos = { ...target.pos }
          const occ = occupiedSets(combat, target).all
          const res = pullDestination(combat.grid, actor.pos, target.pos, a.move.dist, occ, target.footprint)
          if (res.moved > 0) {
            target.pos = res.pos
            hitMoves.push({ id: target.id, path: [oldPos, { ...res.pos }] })
            effects.push({ type: 'move', target: target.id, text: `被拉近 ${res.moved} 格` })
          }
        }
      }

      // 不論命中與否都套用的狀態（on: always）：給自己、全隊、全體敵人的（例如魯莽猛擊的破綻）在第一個目標結算時套用一次；
      // 給目標的每個目標各套用一次
      if (a.resolve !== 'auto' && h === 0) {
        const always = (a.apply ?? []).filter((x) => x.on === 'always')
        const once = always.filter((x) => (x.to ?? 'target') !== 'target')
        const each = always.filter((x) => (x.to ?? 'target') === 'target')
        if (once.length && target === targets[0]) applyStatuses(combat, rng, actor, { ...a, apply: once }, null, 'always', effects, statusDice, appliedOnce)
        if (each.length) applyStatuses(combat, rng, actor, { ...a, apply: each }, target, 'always', effects, statusDice, appliedOnce)
      }
      const dealtInHit = effects.some((e) => e.type === 'damage' && (e.amount ?? 0) > 0)
      if (attackDiceCtx && attackDiceCtx.mode === 'probe' && isSharedAoeDice && attackDiceCtx.specs.length > 0) {
        attackDiceCtx.aoeFirstCaptured = true
      }
      if (result === 'critical') anyCritOrKill = true
      push(combat, {
        actor: actor.id, action: label, target: target.id,
        ...(rollInfo ? { roll: rollInfo } : {}),
        ...(isFriendly ? { friendlyFire: true } : {}),
        ...(dealtInHit && flank !== 'front' ? { flank } : {}),
        ...(hitMoves.length ? { moves: hitMoves } : {}),
        result, effects,
      })
    }
  }

  if (a.lust_transfer && actor.lust !== undefined) {
    const friends = alliesOf(combat, actor).filter((c) => c.id !== actor.id && c.lust !== undefined)
    const effects: Effect[] = []
    // 潮之新娘（dump）：吸來的慾望不會讓自己高潮，下一個自己的回合開始時全部消退
    if (a.lust_transfer.dump) inflict(actor, { id: 'tide_bride', turns: 1, source: actor.id }, effects, { combat, rng, source: actor, ability: a })
    if (a.lust_transfer.mode === 'take') {
      let total = 0
      for (const friend of friends) {
        const taken = Math.min(Math.max(0, friend.lust ?? 0), a.lust_transfer.amount ?? 0)
        friend.lust = (friend.lust ?? 0) - taken
        // 兩人越親密，吸過來的越少（對方吐出去的量不變）
        total += Math.max(0, Math.round(taken * (1 - bondShare(friend, actor))))
      }
      if (total > 0) gainLust(combat, rng, actor, total, effects, false)
      else effects.push({ type: 'note', target: actor.id, text: '沒有慾望可以吸過來' })
    } else if (friends.length) {
      const share = Math.floor(Math.max(0, actor.lust) * (a.lust_transfer.ratio ?? 0) / friends.length)
      actor.lust = Math.max(lustFloor(actor), actor.lust - share * friends.length)
      for (const friend of friends) {
        // 兩人越親密，分過去的越少（自己吐出去的量不變）
        const amount = Math.max(0, Math.round(share * (1 - bondShare(actor, friend))))
        gainLust(combat, rng, friend, amount, effects, false)
        if (a.lust_transfer.shield_per) friend.tempHp = Math.max(friend.tempHp, Math.floor(amount / a.lust_transfer.shield_per))
      }
    }
    if (effects.length) push(combat, { actor: actor.id, action: `${a.name}・慾望轉移`, result: 'none', effects })
  }
  if (a.purity?.backlash) {
    const effects: Effect[] = []
    gainLust(combat, rng, actor, Math.round(effectiveLustMax(actor) * a.purity.backlash), effects, false)
    push(combat, { actor: actor.id, action: `${a.name}・反噬`, result: 'none', effects })
  }
  if (a.burst) {
    if (actor.statuses.some((s) => statusDef(s.id).on_release)) actor.releaseQueued = (actor.releaseQueued ?? 0) + 1
    addStatus(actor, { id: 'spent', turns: 1, source: actor.id })
    push(combat, { actor: actor.id, action: `${a.name}・脫力`, result: 'none' })
  }
  // 後置撤退位移（retreat：後躍射擊、花俏步法，不觸發借機攻擊）
  if (combat.grid && actor.pos && isActive(actor) && a.move?.kind === 'retreat' && primaryFoePos) {
    const occ = occupiedSets(combat, actor).all
    const back = retreatDestination(combat.grid, actor.pos, primaryFoePos, a.move.dist, occ, actor.footprint)
    if (back.x !== actor.pos.x || back.y !== actor.pos.y) {
      const fromPos = { ...actor.pos }
      actor.pos = back
      const mvPath = [fromPos, { ...back }]
      push(combat, {
        actor: actor.id,
        action: `${a.name}・後撤至 (${back.x + 1}, ${back.y + 1})`,
        result: 'none',
        effects: [{ type: 'move', target: actor.id, text: `後撤至 (${back.x + 1}, ${back.y + 1})` }],
        movePath: mvPath,
        moves: [{ id: actor.id, path: mvPath }],
      })
    }
  }

  // 能力本身的仇恨（堅守 +、隱匿 -）
  if (a.threat) addThreat(actor, a.threat)
  if (a.lifesteal && dealt > 0) {
    const effects: Effect[] = []
    applyHeal(combat, rng, actor, actor, Math.floor(dealt * a.lifesteal), effects)
    push(combat, { actor: actor.id, action: `${a.name}・吸取`, result: 'success', effects })
  }
  const rawGain = (a.ap_gain ?? 0) + (anyHit ? (a.ap_gain_on_hit ?? 0) : 0)
  if (rawGain > 0) {
    // 統一經 grantBonusAp 結算（9 環時間暫停保留其單次爆發額度，其餘均嚴格受 ap <= apMax <= 9 與 max_bonus_ap_per_turn <= 4 約束）
    const actualGain = grantBonusAp(actor, rawGain, {
      source: 'skill',
      allowOverMax: a.id === 'time_stop' ? 4 : 2,
      ...(a.id === 'time_stop'
        ? { overrideTurnCap: Math.max(rawGain, combatRules.ap.max_bonus_ap_per_turn ?? 4) }
        : {}),
    })
    if (actualGain > 0) {
      push(combat, { actor: actor.id, action: `${a.name}・行動點 +${actualGain}`, result: 'none' })
    }
  }
  if (a.summon && isActive(actor)) {
    const summonEffects: Effect[] = []
    summonCombatants(combat, rng, actor, a.summon, summonEffects, `${label}・召喚增援`)
  }
  if (!isEcho) {
    // Phase 3：實戰技能熟練度累計（僅我方基礎技能／戲法；觸發暴擊或擊殺額外加熟練）
    if (actor.side === 'party' && !actor.ally && isEvolvableAbility(abilities[base.id])) {
      for (const t of targets) {
        if (aliveTargetsBefore.has(t.id) && !isActive(t)) anyCritOrKill = true
      }
      const cfg = skillTrackRules.evolution
      const delta = cfg.mastery_per_use + (anyCritOrKill ? cfg.mastery_bonus_crit_or_kill : 0)
      const map = (actor.skillMasteryGain ??= {})
      map[base.id] = (map[base.id] ?? 0) + delta
    }
    recordWufuAction(actor, isOffensiveAbility ? 'skill' : 'non_attack')
    const castEffects: Effect[] = []
    subclassActionComplete(combat, actor, base, rng, castEffects, triggerHost)
    const { missileCircle } = triggerOnCastSpell(actor, base, usedCircle ?? base.circle ?? 1, castEffects, isEcho, rng, {
      combat,
      host: triggerHost,
      dealtDamage: dealt > 0,
      target: targets[0] ?? null,
      targets,
    })
    if (castEffects.length) {
      push(combat, { actor: actor.id, action: missileCircle ? '奧術回響・奧術飛彈' : '奧術與流派共鳴', result: 'none', effects: castEffects })
    }
    if (missileCircle && isActive(actor) && abilities.magic_missile) {
      checkEnd(combat)
      if (combat.status === 'ongoing' && foesOf(combat, actor).length > 0) {
        try {
          useAbility(combat, rng, actor, abilities.magic_missile, undefined, missileCircle, undefined, { isEcho: true })
        } catch {
          // 無合法目標時安全略過
        }
      }
    }
  }
  syncInitiativeOrder(combat)
}

function resolveAuto(
  combat: CombatState,
  rng: Rng,
  actor: Combatant,
  a: AbilityDef,
  target: Combatant,
  effects: Effect[],
  opts: {
    forceCrit?: boolean
    ignorePhysicalDr?: boolean
    potency?: number
    circle?: number
    isEcho?: boolean
    maximizeDamage?: boolean
    maximizeHeal?: boolean
    onXianshiShifted?: (shifted: boolean) => void
  } = {},
) {
  const potency = opts.potency ?? purityPotency(actor, a)
  if (a.kill && a.hp_limit !== undefined) {
    if (combat.lustOnly && target.hp <= a.hp_limit) {
      gainLust(combat, rng, target, effectiveLustMax(target) - (target.lust ?? 0), effects, false)
      return
    }
    if (target.hp <= a.hp_limit) applyHpLoss(combat, rng, target, target.hp + target.tempHp, effects)
    else effects.push({ type: 'note', target: target.id, text: '生命值過高，無效' })
    return
  }
  const revived = !!a.revive && target.hp <= 0 && target.side === actor.side
  if (revived) {
    // 清淨倍率照樣放大復活回血（原版：歸魂之禱 30% × 清淨效力）
    const targetHp = Math.max(1, Math.round(target.maxHp * a.revive! * potency))
    applyHeal(combat, rng, actor, target, targetHp - Math.min(0, target.hp), effects)
  }
  if (a.damage?.length) {
    dealDamage(combat, rng, actor, target, rollParts(rng, actor, a, a.damage, !!opts.forceCrit, { maximize: !!opts.maximizeDamage }), effects, {
      mult: (a.mult ?? 1) * potency,
      crit: !!opts.forceCrit,
      aoe: !!a.aoe || a.target === 'all_enemies' || a.target === 'random_enemies',
      ignorePhysicalDr: !!opts.ignorePhysicalDr,
      ability: a,
      isEcho: !!opts.isEcho,
      onXianshiShifted: opts.onXianshiShifted,
    })
  }
  if (a.ap_give && isActive(target)) {
    const gained = grantBonusAp(target, a.ap_give, { source: 'skill' })
    effects.push({ type: 'note', target: target.id, text: `行動點 +${gained}` })
  }
  if (a.heal && !revived) {
    const h = a.heal
    const healCtx: SubclassHealModifyCtx = {
      ability: a,
      circle: opts.circle ?? (a.type === 'spell' ? (a.circle ?? 1) : undefined),
      flatBonus: 0,
      maximizeDice: !!opts.maximizeHeal,
      notes: [],
    }
    subclassHealModify(combat, actor, target, healCtx)
    const diceVal = h.dice ? (healCtx.maximizeDice ? maxDiceValue(h.dice, 1) : rollDice(rng, h.dice, 1)) : 0
    const amount = h.full
      ? target.maxHp
      : Math.round(((h.flat ?? 0) + diceVal + (h.mod ? mod(actor.attrs[attrFor(actor, a)]) : 0) + (h.level ? actor.level : 0) + healCtx.flatBonus) * potency)
    if (healCtx.notes.length) {
      effects.push({ type: 'note', target: target.id, text: `【治療強化】${healCtx.notes.join('、')}` })
    }
    applyHeal(combat, rng, actor, target, amount, effects)
    // 治療每場只算一次（不然補師每回合治療就一路加上去）
    if (actor.id === 'pc' && target.id !== 'pc' && !combat.affinity[target.id]?.reasons.includes(HEALED)) noteAffinity(combat, target.id, 1, HEALED)
  }
  if (a.shield) {
    const amount = Math.round(((a.shield.flat ?? 0) + (a.shield.level ?? 0) * actor.level) * potency)
    if (target.boss) {
      target.tempHp = Math.max(target.tempHp, amount)
      effects.push({ type: 'note', target: target.id, text: `臨時生命值 ${amount}` })
    } else {
      const added = grantTempShield(target, amount, { mode: 'max', ultimate: a.uses?.per_combat === 1 })
      effects.push({ type: 'note', target: target.id, text: `臨時生命值 ${target.tempHp}${added > 0 ? `（+${added}）` : ''}` })
    }
    if (actor.subclass && target.side === actor.side) {
      subclassShield(combat, actor, target, amount, rng, effects, triggerHost)
    }
  }
  if (a.cleanse) {
    const before = target.statuses.length
    target.statuses = target.statuses.filter((s) => statusDef(s.id).kind !== 'debuff' || statusDef(s.id).no_cleanse)
    if (target.statuses.length < before) effects.push({ type: 'status_remove', target: target.id, text: '移除負面狀態' })
  }
  if (a.recover_slot) {
    const circle = recoverableSlot(actor)
    if (circle !== null) {
      actor.slots[circle - 1]! += 1
      effects.push({ type: 'note', target: actor.id, text: `回復一個 ${circle} 環法術環` })
    }
  }
  if (a.gamble) {
    const friends = alliesOf(combat, actor)
    const def = statusDef(a.gamble.status)
    if (rng.chance(0.5)) {
      effects.push({ type: 'note', target: actor.id, text: `擲骰成功！全體友軍獲得「${def.name}」（${a.gamble.turns} 回合）` })
      for (const friend of friends) {
        inflict(friend, {
          id: a.gamble.status,
          turns: a.gamble.turns,
          source: actor.id,
          ...(def.charges !== undefined ? { charges: def.charges } : {}),
        }, effects, { combat, rng, source: actor, ability: a })
      }
    } else {
      effects.push({ type: 'note', target: actor.id, text: `擲骰落空！全體友軍慾望 +${a.gamble.lust}` })
      for (const friend of friends) {
        gainLust(combat, rng, friend, a.gamble.lust, effects, false)
      }
    }
  }
}

/** 可回復的最高法術環：已用掉、且不超過等級一半的環數。 */
function recoverableSlot(actor: Combatant): number | null {
  const limit = Math.ceil(actor.level / 2)
  for (let c = Math.min(limit, actor.slotMax.length); c >= 1; c--) {
    if ((actor.slots[c - 1] ?? 0) < (actor.slotMax[c - 1] ?? 0)) return c
  }
  return null
}

// ---- 回合流程 ----

function checkEnd(combat: CombatState) {
  if (combat.status !== 'ongoing') return
  const alive = (side: Combatant['side']) => combat.combatants.some((c) => c.side === side && isActive(c))
  if (!alive('enemy')) combat.status = 'victory'
  else if (!alive('party')) combat.status = 'defeat'
}

function endTurn(combat: CombatState, rng: Rng) {
  const actor = currentActor(combat)
  if (actor) {
    const turnEndEffects: Effect[] = []
    triggerTurnEnd(actor, combat, rng, turnEndEffects, triggerHost)
    if (turnEndEffects.length) {
      push(combat, { actor: actor.id, action: '回合結束觸發', result: 'none', effects: turnEndEffects })
    }
    actor.ap = Math.min(actor.ap, actor.apMax)
    closeTurn(actor)
    const acted = (combat.actedThisRound ??= [])
    if (!acted.includes(actor.id)) acted.push(actor.id)
    syncInitiativeOrder(combat)
  }
  nextTurn(combat, rng)
}

/** 這位角色的回合結束：到期的控制（撐過了這個回合）拿掉，層主的硬控／軟控保護各少一回合 */
function closeTurn(actor: Combatant) {
  actor.statuses = actor.statuses.filter((s) => s.turns > 0)
  if (actor.controlGuard) actor.controlGuard -= 1
  if (actor.softCcGuard) {
    for (const [k, v] of Object.entries(actor.softCcGuard)) {
      if (v <= 1) delete actor.softCcGuard[k]
      else actor.softCcGuard[k] = v - 1
    }
    if (!Object.keys(actor.softCcGuard).length) delete actor.softCcGuard
  }
}

/** 輪到下一個能行動的角色 */
function nextTurn(combat: CombatState, rng: Rng) {
  if (combat.status !== 'ongoing') return
  const maxSteps = Math.max(combat.order.length * 8, 64)
  for (let guard = 0; guard < maxSteps; guard++) {
    const prevId = combat.order[combat.turn]
    if (prevId) {
      const acted = (combat.actedThisRound ??= [])
      if (!acted.includes(prevId)) acted.push(prevId)
    }
    combat.turn += 1
    if (combat.turn >= combat.order.length) {
      combat.actedThisRound = []
      combat.round += 1
      // 劇情必敗戰鬥：撐到第 3 回合時由頭目直接釋放壓倒性終結技，確保這場戰役必定落敗推進劇情
      if (combat.scriptedDefeat && combat.round >= 3 && combat.status === 'ongoing') {
        const boss = combat.combatants.find((c) => c.side === 'enemy' && isActive(c))
        const partyUnits = combat.combatants.filter((c) => c.side === 'party' && !c.fled && !isDowned(c))
        const effects: Effect[] = []
        for (const u of partyUnits) {
          u.hp = Math.min(0, u.hp - Math.max(20, u.maxHp))
          u.vitalState = 'downed'
          effects.push({ type: 'status_add', target: u.id, status: '倒地' })
          effects.push({ type: 'note', target: u.id, text: '被壓倒性的龍焰衝擊掀翻在地' })
        }
        push(combat, {
          actor: boss?.id ?? '敵人',
          action: '滅世龍息・高塔崩塌',
          result: 'critical',
          effects,
        })
        combat.status = 'defeat'
        return
      }
      decayThreat(combat)
      // 新回合開始：依最新即時先攻排好完整順位，從第一位開始
      const byId = new Map(combat.combatants.map((c) => [c.id, c]))
      for (const c of combat.combatants) {
        if (c.baseInitiative === undefined) c.baseInitiative = c.initiative
        c.initiative = c.baseInitiative + modsOf(c).initiative
      }
      combat.order = [...combat.order].sort((aId, bId) => {
        const a = byId.get(aId)
        const b = byId.get(bId)
        if (!a || !b) return 0
        return b.initiative - a.initiative || (a.side === 'party' ? -1 : 1) || a.id.localeCompare(b.id)
      })
      combat.turn = 0
    }
    if (beginTurn(combat, rng)) return
    if (combat.status !== 'ongoing') return
  }
}

/** 回合開始：瀕死角色先執行瀕死檢定；正常角色回復行動點、處理持續效果與控制；回傳本回合能否行動。 */
function beginTurn(combat: CombatState, rng: Rng): boolean {
  const actor = currentActor(combat)
  if (!actor) return false
  if (isDying(actor)) {
    // 輪到瀕死角色的回合而尚未被隊友治療回安全生命值：自動進行一次瀕死檢定！
    // 成功：繼續維持瀕死等待救援；失敗：直接倒地（非死亡，下次長休前附帶重傷）
    const gc = glassCannonRules()
    const save = savingThrow(rng, actor, gc.dying_save_attr, gc.dying_save_dc, combat)
    const nat = save.roll.natural
    const ok = nat === 20 ? true : nat === 1 ? false : save.success
    if (ok) {
      push(combat, {
        actor: actor.id,
        action: '瀕死檢定',
        roll: save.roll,
        result: nat === 20 ? 'critical' : 'success',
        effects: [{ type: 'note', target: actor.id, text: `檢定成功，撐住意識繼續瀕死（HP ${actor.hp}，需隊友治療至少 ${1 - actor.hp} HP 才可恢復行動）` }],
      })
    } else {
      const effects: Effect[] = []
      markDowned(combat, actor, effects, '瀕死檢定失敗，力竭倒地！（非死亡，下次長休前附帶重傷）')
      push(combat, {
        actor: actor.id,
        action: '瀕死檢定',
        roll: save.roll,
        result: nat === 1 ? 'fumble' : 'fail',
        effects,
      })
      checkEnd(combat)
    }
    closeTurn(actor)
    return false
  }
  if (!isActive(actor)) return false
  const acts = startTurn(combat, rng, actor)
  if (!acts) closeTurn(actor)
  return acts
}

/** 會在自己的回合中才查看的控制（嘲諷、沉默、困惑）：最後一回合到期後還要撐過這個回合 */
const LINGERING_CONTROL = new Set(['taunt', 'silence', 'confuse'])

/** 判斷狀態在回合開始減至 0 時是否應延續至本回合結束（closeTurn）再清除 */
function lingersThroughTurn(actor: Combatant, s: StatusInstance): boolean {
  if (!s?.id) return false
  const def = statusDef(s.id)
  if (LINGERING_CONTROL.has(def.control ?? '')) return true
  if (def.control === 'stun' || def.dot || def.hot || def.lust_tick || def.pulse) return false
  // 他人施加於本單位的 1 回合增益／減益（狼靈獵群、恐懼、妨礙、震盪、倒地、耀目灼傷、破綻、致盲、繳械、束縛、援助等）
  // 必須持續到本單位行動結束（closeTurn）才移除，避免在目標出手前就被提前清除
  return s.source !== actor.id
}

function startTurn(combat: CombatState, rng: Rng, actor: Combatant): boolean {
  actor.usedTurn = {}
  actor.apGainedTurn = 0
  if (actor.lustMods?.allyDown) actor.allyDown = combat.combatants.some((c) => c.side === actor.side && c.id !== actor.id && !c.fled && c.hp <= 0)
  if (actor.lust !== undefined && !actor.statuses.some((s) => statusDef(s.id).lust_hold)) {
    if (actor.statuses.some((s) => statusDef(s.id).lust_dump)) actor.lust = Math.max(0, lustFloor(actor))
    else if (actor.lust > 0) actor.lust = Math.max(0, lustFloor(actor), actor.lust - Math.max(1, Math.round(effectiveLustMax(actor) * ((combatRules.lust?.decay ?? 0.05) * (actor.lustMods?.decay ?? 1) + (actor.lustMods?.calm ?? 0)))))
  }
  const prevAp = actor.ap
  const totalRegenCap = combatRules.ap.total_regen_cap ?? 6
  const rawRegen = Math.max(0, actor.apRegen + modsOf(actor, combat).ap_regen)
  const effectiveRegen = actor.side === 'party' ? Math.min(totalRegenCap, rawRegen) : rawRegen
  actor.ap = Math.min(actor.apMax, actor.ap + effectiveRegen)
  const turnStartEffects: Effect[] = []
  actor.dashed = false
  actor.disengaged = false
  actor.reactionUsed = false
  let canAct = true
  const before = new Set(actor.statuses)
  for (const s of [...actor.statuses]) {
    if (!s?.id) continue
    const def = statusDef(s.id)
    const source = combat.combatants.find((c) => c.id === s.source) ?? null
    if (def.dot) {
      const effects: Effect[] = []
      const amount = rollDice(rng, def.dot.dice, 1) + (s.dice ? rollDice(rng, s.dice, 1) : 0)
      dealDamage(combat, rng, source, actor, [{ amount, type: def.dot.type, weapon: false }], effects, { dot: true })
      push(combat, { actor: actor.id, action: `${def.name}發作`, result: 'none', effects })
    }
    if (def.hot && isActive(actor)) {
      const effects: Effect[] = []
      applyHeal(combat, rng, source, actor, rollDice(rng, def.hot, 1), effects)
      push(combat, { actor: actor.id, action: def.name, result: 'none', effects })
    }
    if (def.lust_tick && isActive(actor)) {
      const effects: Effect[] = []
      dealDamage(combat, rng, source, actor, [{ amount: def.lust_tick, type: 'lust', weapon: false }], effects, { dot: true })
      push(combat, { actor: actor.id, action: `${def.name}發作`, result: 'none', effects })
    }
    if (def.pulse && isActive(actor)) {
      const foes = foesOf(combat, actor)
      if (foes.length > 0) {
        const target = rng.pick(foes)
        const effects: Effect[] = []
        const amount = rollDice(rng, def.pulse.dice, 1) + (s.dice ? rollDice(rng, s.dice, 1) : 0) + (def.pulse.mod ? mod(actor.attrs[actor.castingAttr]) : 0)
        dealDamage(combat, rng, actor, target, [{ amount, type: def.pulse.type, weapon: false }], effects)
        push(combat, { actor: actor.id, action: def.name, target: target.id, result: 'success', effects })
      }
    }
    if (def.control === 'stun' && isActive(actor)) {
      canAct = false
      push(combat, { actor: actor.id, action: `${def.name}・無法行動`, result: 'none' })
    }
    if (s.turns > 0) s.turns -= 1
  }
  if (actor.lustMods?.regen && isActive(actor) && actor.hp < actor.maxHp && (actor.lust ?? 0) >= effectiveLustMax(actor) * 0.5) {
    const effects: Effect[] = []
    applyHeal(combat, rng, null, actor, actor.lustMods.regen, effects)
    push(combat, { actor: actor.id, action: '餘韻記憶', result: 'none', effects })
  }
  for (const s of actor.statuses) {
    if (!s?.id || before.has(s) || statusDef(s.id).control !== 'stun' || !isActive(actor)) continue
    canAct = false
    s.turns -= 1
    push(combat, { actor: actor.id, action: `${statusDef(s.id).name}・無法行動`, result: 'none' })
  }
  actor.statuses = actor.statuses.filter((s) => s.turns > 0 || lingersThroughTurn(actor, s))
  // 基礎 AP 回復與舊狀態遞減清除後，再執行回合開始被動（避免回合初賦予的 deflecting 被當場刪除，且讓首輪額外 AP 不被 apMax 截斷）
  if (isActive(actor)) {
    triggerTurnStart(combat, actor, rng, turnStartEffects, triggerHost, prevAp)
  }
  const subMoveBonus = subclassStaticMods(combat, actor).moveBonus
  actor.moveMax = Math.max(0, moveRangeFor(actor.attrs.dex) + (actor.moveBonus ?? 0) + subMoveBonus)
  if (actor.side === 'enemy' && (actor.bossState || dungeonBossProfileFor(actor))) {
    tickBossTurnStart(combat, actor, turnStartEffects, rng, triggerHost, { stunned: !canAct })
  }
  if (turnStartEffects.length) {
    push(combat, { actor: actor.id, action: '回合觸發', result: 'none', effects: turnStartEffects })
  }
  const baseMove = actor.moveMax ?? moveRangeFor(actor.attrs.dex)
  actor.moveLeft = isRooted(actor) ? 0 : actor.statuses.some((s) => s.id === 'prone') ? Math.floor(baseMove / 2) : baseMove
  checkEnd(combat)
  if (canAct && isActive(actor) && combat.status === 'ongoing' && controls(actor).has('confuse')) {
    // 困惑：隨機攻擊任何一個人，然後結束回合
    const anyone = combat.combatants.filter((c) => isActive(c) && c !== actor)
    if (anyone.length > 0) weaponAttack(combat, rng, actor, rng.pick(anyone), '困惑中胡亂攻擊')
    checkEnd(combat)
    return false
  }
  return canAct && isActive(actor) && combat.status === 'ongoing'
}

function runEnemyTurns(combat: CombatState, rng: Rng) {
  for (let guard = 0; combat.status === 'ongoing' && guard < 200; guard++) {
    const actor = currentActor(combat)
    if (!actor) return
    // 瀕死／倒地／撤離的非活躍單位絕不可停留取得行動權：自動結算並交棒下一位
    if (!isActive(actor)) {
      if (isDying(actor)) {
        beginTurn(combat, rng)
        if (combat.status !== 'ongoing') return
      }
      nextTurn(combat, rng)
      continue
    }
    // 敵方單位與合戰不可控制綠框友軍皆由 AI 自動行動，其餘活躍我方交給玩家操作
    if (actor.side === 'party' && !actor.autoAlly) return
    enemyTurn(combat, actor, rng)
    checkEnd(combat)
    endTurn(combat, rng)
  }
}

const aiHost: CombatAiHost = {
  isActive,
  isDying,
  isRooted,
  controls,
  foesOf,
  alliesOf,
  healableAlliesOf,
  occupiedSets,
  actorReachable,
  moveProvokesOpportunity,
  isThreatened,
  isInRange,
  weaponRangeOf,
  weaponAttackApCost,
  abilityApCost,
  abilityRangeOf,
  combatAbilityDef,
  usableAbilities,
  validTargets,
  validCastTiles,
  previewAoeCells,
  isFriendlyFireAoe,
  defenseMult,
  effectiveLustMax,
  availableSummonSlots,
  shoveTargets,
  pickByThreat,
  wantsToFlee,
  perform,
  moveCombatant,
  useAbility,
  weaponAttack,
  flushReleases,
  checkEnd,
}

function enemyTurn(combat: CombatState, actor: Combatant, rng: Rng) {
  runTacticalTurn(combat, actor, rng, aiHost)
}

export function wantsToFlee(actor: Combatant): boolean {
  if (actor.side === 'party' && !actor.autoAlly) return false
  const below = actor.ai?.flee_below
  // 層主守著自己的層，不逃跑
  return !!below && !actor.boss && !actor.ai?.never_flee && actor.hp / Math.max(1, actor.maxHp) < below
}

/** 替能用的技能打分數，挑一個（或回傳 null 表示用武器攻擊） */
export function chooseAction(combat: CombatState, rng: Rng, actor: Combatant, target: Combatant, taunted: boolean): { ability: AbilityDef; target?: string; tile?: BattlePos } | null {
  return chooseTacticalAction(combat, rng, actor, target, taunted, aiHost)
}

// ---- 結束戰鬥與戰報 ----

/** 戰鬥結束後產生戰報、結算獎勵、把 HP 與法術環寫回角色，並清除戰鬥狀態。 */
export function finishCombat(state: GameState): Report {
  const combat = state.combat
  if (!combat || combat.status === 'ongoing') throw new Error('戰鬥尚未結束')
  const pc = player(state)
  if (inPark(state)) saveParkLust(state, Object.fromEntries(combat.combatants.filter((c) => c.side === 'party' && c.lust !== undefined).map((c) => [c.id, Math.max(0, (c.lust ?? 0) / effectiveLustMax(c))])))
  const loc = locationById(combat.location)
  const foes = combat.combatants.filter((c) => c.side === 'enemy')
  const defeated = foes.filter((f) => f.hp === 0)
  const victory = combat.status === 'victory'
  // 打贏冒險者或標記 subdueFoes 的劇情 NPC 戰：倒下的人被制伏，等主角處置（含綁走等選項）
  const capturing = victory && (!combat.story || !!combat.subdueFoes)
  const noDefeatPenalty = !!combat.scriptedDefeat || !!combat.safeDefeat
  const staminaBeforeDefeat = new Map(state.party.map((member) => [member.id, currentStamina(member)]))
  applyDefeatStamina(state, combat)

  // 戰敗時，無法戰鬥的隊員依親密度檢定：救助（逃開去搬救兵）或逃跑（回到安全的地方等你）；被綁走的俘虜不會去搬救兵
  const nc = companionRules.noncombatant
  const bystanders = combat.status === 'defeat'
    ? state.party.filter((m) => isNoncombatant(m) && !m.nonCombatant && m.bond !== 'captive' && !m.status.includes('away'))
    : []
  const fates = withRng(state, (rng) => bystanders.map((m) => {
    const aff = m.affinity ?? state.relationships?.[m.id]?.affinity ?? 0
    const natural = rng.int(1, 20)
    const total = natural + Math.floor(aff / nc.defeat_check.affinity_step)
    return { id: m.id, name: m.name, natural, total, rescue: total >= nc.defeat_check.dc }
  }))
  const rescued = fates.some((f) => f.rescue)

  const party: ActorState[] = state.party.map((member) => {
    const f = combat.combatants.find((c) => c.id === member.id)
    const before = { ...member, hp: combat.startHp[member.id] ?? member.hp, stamina: combat.startStamina?.[member.id] ?? staminaBeforeDefeat.get(member.id) ?? currentStamina(member) }
    // 倒下的隊員在戰後被救起，以 1 HP 狀態歸隊（戰敗時是被路人所救）；無法戰鬥的隊員以一半生命值歸隊
    const fled = fates.some((x) => x.id === member.id)
    const hp = noDefeatPenalty && combat.status === 'defeat'
      ? Math.min(member.maxHp, Math.max(12, Math.ceil(member.maxHp * 0.65), f?.hp ?? member.hp))
      : fled ? Math.max(1, Math.ceil(member.maxHp * nc.return_hp_ratio)) : Math.max(1, f?.hp ?? member.hp)
    const after = { ...member, hp }
    const snap = snapshot(after, before, pc)
    const vitalTags = f ? (isDowned(f) ? ['倒地'] : isDying(f) ? ['瀕死'] : []) : []
    snap.status = f ? f.statuses.map((s) => statusDef(s.id).name).concat(vitalTags) : []
    return snap
  })
  // 法術環與每次休息的使用次數寫回角色；並結算生效副職業熟練度與技能實戰熟練度
  const newlyEvolvableNotes: string[] = []
  for (const member of state.party) {
    const f = combat.combatants.find((c) => c.id === member.id)
    if (!f) continue
    member.slotsUsed = f.slotMax.map((n, i) => Math.max(0, n - (f.slots[i] ?? 0)))
    member.usesPerRest = { ...f.usedRest }
    if (f.lust !== undefined && f.lust >= effectiveLustMax(f) * (combatRules.lust?.aroused_after ?? 0.5)) addCondition(member, 'aroused')
    if ((f.climaxes ?? 0) > 0) addCondition(member, 'afterglow')
    // 戰鬥外施放的護盾只撐這一場
    delete member.tempHp
    const readyIds = awardSkillMastery(member, f.skillMasteryGain)
    if (readyIds.length) {
      newlyEvolvableNotes.push(`${member.name}的${readyIds.map((id) => `【${abilities[id]?.name ?? id}】`).join('、')}熟練度已滿，可進行自定義進化！`)
    }
  }

  // 在場的友方也記在報告裡（給 AI 寫經過）
  const allies: ActorState[] = combat.combatants.filter((c) => c.ally).map((f) => ({
    id: f.npcId ?? f.id, name: f.name, level: f.level,
    hp: [combat.startHp[f.id] ?? f.maxHp, f.hp, f.maxHp],
    status: ['同行的友方', ...(f.hp === 0 ? ['倒下'] : [])],
  }))
  const others: ActorState[] = [...allies, ...foes.map((f): ActorState => ({
    id: f.id, name: f.name, level: f.level,
    ...(f.defId && !f.npcId ? { monster: f.defId } : {}),
    hp: [combat.startHp[f.id] ?? f.maxHp, f.hp, f.maxHp],
    status: f.hp === 0 ? [downStatus(combat, f, victory, capturing)] : f.fled ? ['逃走'] : f.statuses.map((s) => statusDef(s.id).name),
  }))]
  // 倒下卻沒死的敵人（被制伏、高潮屈服、特殊任務照結果寫的）：戰鬥紀錄的「死亡」改成「倒下」，AI 才不會照紀錄寫成殺死
  const alive = new Set(foes.filter((f) => f.hp === 0 && downStatus(combat, f, victory, capturing) !== '死亡').map((f) => f.id))
  const subdued = foes.filter((f) => f.hp === 0 && downStatus(combat, f, victory, capturing) === '被制伏')

  let money = 0
  const items: ItemDelta[] = []
  /** 從人形的敵人身上搜到的圖紙（R21，docs/CRAFTING.md 2.2 節） */
  const blueprints: string[] = []
  const h = population.hostility
  const xpOf = (f: Combatant) => f.summoned ? 0 : Math.round((f.npcId ? h.xp_per_level * f.level : enemies[f.defId!]?.xp ?? 0) * (f.xpMult ?? 1))
  const xpTotal = victory ? defeated.reduce((sum, f) => sum + xpOf(f), 0) : 0
  const gain = (name: string, qty = 1) => {
    const existing = items.find((i) => i.name === name)
    if (existing) existing.qty += qty
    else items.push({ name, qty, owner: 'pc' })
  }
  const drops = gearRules.drops
  withRng(state, (rng) => {
    if (!victory) return
    for (const f of defeated) {
      if (f.summoned) continue
      if (f.npcId) {
        money += rng.int(h.money_per_level[0], h.money_per_level[1]) * f.level
        // 敵對冒險者：身上的裝備有機會留下來
        const rec = npcRecord(state, f.npcId)
        const worn = rec ? Object.values(characterFor(state, rec).gear ?? {}).filter((g) => !!g) : []
        const key = rng.chance(lewdRules.unbind.keys.chance) ? keyForLevel(f.level) : undefined
        if (key) gain(key)
        let n = 0
        while (worn.length && n < drops.adventurer.max) {
          const g = worn.splice(rng.int(0, worn.length - 1), 1)[0]!
          if (!rng.chance(drops.adventurer.chance)) continue
          gain(registerGear(state, g.spec, itemDef(g.name) ? undefined : g.name))
          n++
        }
        continue
      }
      const def = enemies[f.defId!]
      if (!def) continue
      if (def.money_cc) money += rng.int(def.money_cc[0], def.money_cc[1])
      // 慾望勝利的「征服」掉落：在高潮中屈服的怪物依種類多掉一件材料（lewd.json 的 conquest）
      const conquered = f.lustDefeated && def.kind ? lewdRules.conquest.kinds[def.kind] : undefined
      if (conquered && rng.chance(lewdRules.conquest.chance)) gain(conquered)
      for (const l of def.loot ?? []) {
        if (rng.chance(l.chance)) gain(l.item, l.qty ?? 1)
      }
      // 持有裝備的人形怪物：有機會掉一件依等級生成的裝備
      if (def.armed && rng.chance(Math.min(drops.armed.max_chance, drops.armed.chance + drops.armed.per_level * def.level))) {
        gain(registerGear(state, randomGear(rng, def.level, undefined, geography.locations.find((l) => l.id === combat.location)?.material_series)))
      }
      // 人形的敵人身上可能搜到一張圖紙
      if (def.armed && rng.chance(blueprintRules().armed_drop)) {
        const bp = randomBlueprint(state, rng)
        if (bp && !blueprints.includes(bp)) blueprints.push(bp)
      }
      // 戲法秘籍（Phase 3 軌 3）：人形武裝怪／精英／層主機率掉落戲法秘籍
      const tome = rollCombatCantripTome(state, rng, def, !!f.elite, !!f.boss)
      if (tome) gain(tome)
      // 永久屬性秘藥（Phase 4）：高難層主低機率掉落永久屬性聖藥
      if (f.boss && !isWorldBossEnemy(f.defId)) {
        const layerNum = combat.cell ? (state.areas?.[combat.cell.area]?.layer ?? 0) : 0
        const elixirTier = layerNum >= 3 ? 'abyss_boss' : layerNum >= 2 ? 'mid_boss' : undefined
        const permElixir = elixirTier ? rollBossPermanentElixir(rng, elixirTier) : undefined
        if (permElixir) gain(permElixir)
      }
      // 人形的敵人身上可能搜到鑰匙（lewd.json 的 unbind.keys）
      const key = def.armed && rng.chance(lewdRules.unbind.keys.chance) ? keyForLevel(def.level) : undefined
      if (key) gain(key)
    }
  })
  // 支援合戰勝利謝禮金幣
  const supportCc = victory && combat.supportRewardCc ? combat.supportRewardCc : 0
  if (supportCc > 0) money += supportCc
  // 世界 Boss 勝利結算：必定掉落固定信物、固定珍材、固定專屬傳說裝備與賞金功績，且永久不再刷新
  const defeatedWorldBoss = victory
    ? (foes.map((f) => worldBossById(f.defId)).find((b): b is NonNullable<typeof b> => !!b)
      ?? (combat.cell ? worldBossAt(combat.cell.area, combat.cell.x, combat.cell.y) : undefined))
    : undefined
  const wbLoot = defeatedWorldBoss ? grantWorldBossLoot(state, defeatedWorldBoss, items) : undefined
  if (wbLoot) {
    money += wbLoot.money
    // 世界 Boss 額外低機率掉落永久屬性聖藥（35%）
    const wbElixir = withRng(state, (rng) => rollBossPermanentElixir(rng, 'world_boss'))
    if (wbElixir) gain(wbElixir)
  }
  // 戰利品的錢照存檔規則的倍率
  money = rewardMoney(state, money)
  // 戰敗：損失一成的錢；有人搬來救兵、競技場或劇情必敗時不損失。在地下城裡：這趟撿到的東西依存檔規則失去
  let lost: { items: ItemDelta[]; money: number } = { items: [], money: 0 }
  if (combat.status === 'defeat' && !rescued && !combat.arena && !noDefeatPenalty) {
    money = -Math.floor(state.money_cc * 0.1)
    lost = withRng(state, (rng) => defeatLoss(state, rng, combat.location))
    money += Math.max(lost.money, -(state.money_cc + money))
  }
  settleNpcFoes(state, combat, foes, victory, capturing)

  for (const member of state.party) {
    if (!member.isPlayer && victory && !isNoncombatant(member)) noteAffinity(combat, member.id, 2, '並肩作戰獲勝')
  }
  const affinity = Object.entries(combat.affinity)
    .map(([npc, a]) => {
      const m = state.party.find((p) => p.id === npc)
      if (!m || m.affinity === undefined || (a.delta === 0 && !a.loss)) return null
      // 戰鬥給的親密度最多推到「友好」的上緣，再往上要靠經營關係（companions.json 的 combat_affinity_cap）；
      // 加的與扣的分開算：上限只套在加的部分，扣的照扣（打贏 +2、倒下 −1 時，在上限以上還是 −1）
      const loss = Math.min(0, a.loss ?? Math.min(0, a.delta))
      const gain = Math.max(0, a.delta - loss)
      const raised = Math.min(m.affinity + gain, Math.max(m.affinity, companionRules.combat_affinity_cap)) + loss
      const after = Math.max(-100, Math.min(100, raised))
      return after === m.affinity ? null : { npc, delta: after - m.affinity, after, reason: a.reasons.join('、') }
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)

  // 經驗只分給上場的隊員
  const fighters = state.party.filter((m) => !isNoncombatant(m))
  const share = fighters.length > 0 ? Math.floor(xpTotal / fighters.length) : 0
  const quest = victory ? advanceQuest(state, combat) : undefined
  // 打倒地下城的層主或世界 Boss：公會功績
  const cellHere = combat.cell ? state.areas?.[combat.cell.area]?.cells[combat.cell.y * (state.areas?.[combat.cell.area]?.width ?? 0) + combat.cell.x] : undefined
  const merit = (victory && cellHere?.kind === 'boss' && state.areas?.[combat.cell!.area]?.kind === 'dungeon' ? bossMerit() : 0) + (wbLoot?.merit ?? 0)
  const resultName = { victory: '勝利', defeat: '戰敗', fled: '撤退', ongoing: '' }[combat.status]
  // 頭目戰：戰報獨立成一類（AI 敘事設定裡「BOSS 戰」有單獨開關）
  const bossFight = combat.combatants.some((c) => c.side === 'enemy' && c.boss)
  const end = addHours(combat.startTime, (combat.round * COMBAT_MINUTES_PER_ROUND) / 60 + (rescued ? nc.rescue_hours : 0))
  const scene = combat.scene ?? loc.name

  const report: Report = {
    schema_version: '0.1',
    report_id: newReportId(state),
    kind: 'combat',
    time: { start: combat.startTime, end },
    location: { at: combat.location, region: loc.region, scene },
    party,
    others,
    ...(quest ? { quest } : {}),
    timeline: alive.size ? downNotDead(combat.timeline, alive) : combat.timeline,
    outcome: {
      result: combat.status,
      summary: `在${scene}與${foes.map((f) => f.name).join('、')}交戰，${resultName}（${combat.round} 回合）。${fates.map((x) => x.rescue
        ? `${x.name}先逃開去搬救兵，${nc.rescue_hours} 小時後帶人回來救了你們。`
        : `${x.name}逃到安全的地方等你。`).join('')}${newlyEvolvableNotes.length ? ` ✨ ${newlyEvolvableNotes.join(' ')}` : ''}`,
      tags: [...tagsFor(combat), ...(bossFight ? ['BOSS戰'] : []), ...(defeatedWorldBoss ? ['世界Boss'] : []), ...(rescued ? ['搬救兵'] : []), ...(lost.items.length || lost.money ? ['失去戰利品'] : [])],
    },
    changes: {
      ...(money ? { money_cc: money } : {}),
      ...(share > 0 ? { xp: fighters.map((m) => ({ actor: m.id, amount: share })) } : {}),
      ...(items.length ? { items_gained: items } : {}),
      ...(combat.itemsUsed || lost.items.length ? { items_lost: [...Object.entries(combat.itemsUsed ?? {}).map(([name, qty]) => ({ name, qty })), ...lost.items] } : {}),
      ...(affinity.length ? { affinity } : {}),
      ...(combat.staminaChanges?.length ? { stamina: combat.staminaChanges.map((change) => ({ ...change })) } : {}),
      ...(merit ? { merit } : {}),
      ...((victory && combat.cell) || (defeatedWorldBoss && combat.cell?.area !== 'sm/sm_world_boss_gallery')
        ? {
            flags: {
              ...(victory && combat.cell ? { [`cleared:${combat.cell.area}:${combat.cell.x},${combat.cell.y}`]: true } : {}),
              ...(victory && combat.extraCells?.length
                ? Object.fromEntries(combat.extraCells.map((ec) => [`cleared:${ec.area}:${ec.x},${ec.y}`, true]))
                : {}),
              ...(defeatedWorldBoss && combat.cell?.area !== 'sm/sm_world_boss_gallery' ? { [worldBossFlag(defeatedWorldBoss.id)]: true } : {}),
            },
          }
        : {}),
    },
    narration: {
      pov: 'second_person', length: 'medium',
      ...(combat.combatants.some((c) => c.lustTouched || c.lustDefeated || (c.climaxes ?? 0) > 0) ? (() => {
        const intimate = combat.combatants.some((c) => c.lustDefeated || (c.climaxes ?? 0) > 0)
        const text = intimate ? '戰鬥中有人高潮或在高潮中屈服。' : '戰鬥中有人被挑起了慾望。'
        return { adult_scene: text, ...(!intimate ? { tease: text } : {}) }
      })() : {}),
      ...(combat.intent ? { player_intent: combat.intent } : {}),
      ...(subdued.length ? { focus: [subduedNote(combat, subdued)] } : {}),
    },
    lore_keys: [loc.name, regionById(loc.region).name, ...new Set(foes.map((f) => enemies[f.defId!]?.name ?? f.name))],
  }
  // 慾望指標：在戰鬥中每次高潮，淫亂與敏感成長；寬衣的曝露名聲；淫鬥場獲勝時忍耐成長
  for (const member of state.party) {
    const f = combat.combatants.find((c) => c.id === member.id)
    if (!f) continue
    if ((f.climaxes ?? 0) > 0) growLewd(state, member, 'climax', report, f.climaxes)
    if (f.exposureGain) addLewd(state, member, 'exposure', f.exposureGain, report, loc.region)
  }
  if (victory && combat.lustOnly) growLewd(state, pc, 'climax_won', report)
  // 世界 Boss 擊敗：永久記錄不再刷新並宣告專屬固定戰利品與信物（檢閱聖域試煉場不鎖定大世界 Boss 旗標）
  if (defeatedWorldBoss && wbLoot) {
    const inGallery = combat.cell?.area === 'sm/sm_world_boss_gallery'
    if (!inGallery) {
      markWorldBossDefeated(state, defeatedWorldBoss)
      invalidateWorldBossFlow()
      report.outcome.summary += `成功討伐世界 Boss「${defeatedWorldBoss.name}」（此強敵已永久討伐，不會再刷新）！獲得固定傳說裝備【${wbLoot.gearNames.join('】、【')}】與信物【${wbLoot.tokenName}】，可帶回${locationById(defeatedWorldBoss.townId).name}冒險者公會委託欄交付領取重賞。`
      const slayer = grantWorldBossSlayerPerk(state, defeatedWorldBoss, report)
      if (slayer.note) report.outcome.summary += ` ${slayer.note}`
    } else {
      report.outcome.summary += `在萬象檢閱聖域成功擊敗世界 Boss「${defeatedWorldBoss.name}」！獲得傳說裝備【${wbLoot.gearNames.join('】、【')}】與信物【${wbLoot.tokenName}】。`
    }
  }
  // Phase 4 行為熟練度：結算本場戰鬥全隊累積的實戰行為特質熟練度（滿值自動領悟並附 AI 正文提示）
  const combatPerkGains: Record<string, Record<string, number>> = {}
  for (const f of combat.combatants) {
    if (f.side === 'party' && !f.ally && f.perkMasteryGain) {
      combatPerkGains[f.id] = f.perkMasteryGain
    }
  }
  const combatPerkAwakened = flushCombatPerkMastery(state, combatPerkGains, report)
  if (combatPerkAwakened.length) {
    report.outcome.summary += ` ${combatPerkAwakened.join(' ')}`
  }
  // 合戰綠框友軍獲勝後加好感度（支援激戰 +10、周邊合戰增援 +6）
  const jointAlliesWon = victory ? combat.combatants.filter((c) => c.autoAlly && c.npcId) : []
  if (jointAlliesWon.length) {
    const delta = combat.jointBattle === 'support' ? 10 : 6
    const reason = combat.jointBattle === 'support' ? '及時支援激戰並肩獲勝' : '合戰並肩作戰獲勝'
    for (const a of jointAlliesWon) {
      const rec = npcRecord(state, a.npcId!)
      ensureRelationship(state, rec ?? { id: a.npcId!, name: a.name })
      addAffinity(state, report, a.npcId!, delta, reason)
    }
    report.outcome.summary += `${jointAlliesWon.map((a) => a.name).join('、')}感謝你的並肩支援（好感度 +${delta}${supportCc ? `、謝禮 ${formatMoney(supportCc)}` : ''}）。`
  }
  // 怪物圖鑑：在場的怪物記成遭遇、倒下的記一次擊敗
  const charted = noteFight(state, foes)
  if (charted.length) report.outcome.summary += `圖鑑新增：${charted.join('、')}。`
  const gotBlueprints = blueprints.filter((b) => grantBlueprint(state, b))
  if (gotBlueprints.length) report.outcome.summary += `搜到圖紙：${gotBlueprints.map(blueprintName).join('、')}。`
  // 玩家自願戰敗：規則照一般戰敗，只告訴寫手主角是主動認輸還是不幸落敗
  if (combat.surrender === 'willing') {
    report.outcome.summary += '你主動放下武器認輸。'
    report.outcome.tags = [...(report.outcome.tags ?? []), '主動認輸']
    report.narration!.focus = [...(report.narration!.focus ?? []), '這場戰敗是主角自願的：主角在戰鬥中主動放棄抵抗、向敵人認輸（不是被打倒）。寫出主角放下武器、任由對方處置的動作與心理']
  } else if (combat.surrender === 'unlucky') {
    report.narration!.focus = [...(report.narration!.focus ?? []), '這場戰敗不是主角願意的：照 timeline 的戰況，寫出主角被逼到極限、終於不敵倒下的經過']
  }
  // 城內／近郊委託的戰鬥打贏：委託完成（採集委託順便拿到要交的東西）
  const townQuest = quest && state.quests.find((q) => q.id === quest.id && q.template && q.status === 'ready')
  const townTpl = townQuest ? townQuestTemplates[townQuest.template!] : undefined
  if (townQuest && townTpl) {
    if (townTpl.item) (report.changes.items_gained ??= []).push({ name: townTpl.item, qty: townTpl.qty ?? 1, owner: 'pc' })
    report.outcome.summary += `完成「${townQuest.title}」，可以回公會交付了。`
  }
  if (lost.items.length || lost.money) {
    const what = [...lost.items.map((i) => `${i.name}×${i.qty}`), ...(lost.money ? [formatMoney(-lost.money)] : [])].join('、')
    report.outcome.summary += `被救出去之前，這趟撿到的東西掉了：${what}。`
  }
  // 逃跑的人暫時離隊：回到聚落或安全房時歸隊
  for (const x of fates) {
    const m = state.party.find((p) => p.id === x.id)
    if (m && !x.rescue) addCondition(m, 'away', report)
    report.timeline = [...(report.timeline ?? []), {
      seq: (report.timeline?.length ?? 0) + 1, time: combat.startTime, actor: x.id,
      action: `${x.name}：救助或逃跑（親密度）`,
      roll: { dice: '1d20', value: x.total, dc: nc.defeat_check.dc, ...rollBreakdown(x.natural, [{ label: `親密度 ÷ ${nc.defeat_check.affinity_step}`, value: x.total - x.natural }]) },
      result: x.rescue ? 'success' : 'fail',
    }]
  }
  // 倒地者戰後獲得「重傷」狀態（非死亡）：持續至下次長休，期間所有檢定 -2（劇情必敗序章戰不附帶懲罰）
  const grievousMembers: string[] = []
  if (!noDefeatPenalty) {
    for (const member of state.party) {
      const f = combat.combatants.find((c) => c.id === member.id)
      if (f && (f.grievousWound || (combat.status === 'defeat' && f.vitalState === 'dying'))) {
        addCondition(member, 'grievous_wound', report)
        grievousMembers.push(member.name)
      }
    }
  }
  if (grievousMembers.length) {
    report.outcome.summary += `${grievousMembers.join('、')}在戰鬥中倒地陷入「重傷」（所有檢定 -2，長休後恢復）。`
    report.outcome.tags = [...(report.outcome.tags ?? []), '隊員重傷']
  }
  if (combat.scriptedDefeat) {
    report.outcome.tags = [...new Set([...(report.outcome.tags ?? []), '劇情必敗'])]
  } else if (combat.safeDefeat && combat.status === 'defeat') {
    report.outcome.tags = [...new Set([...(report.outcome.tags ?? []), '劇情撤退'])]
  }
  // 怪物的苗床：戰鬥中被植入的（打贏也算，卵已經在體內了；淫鬥場與劇情必敗／撤退不算）
  if (!combat.arena && !noDefeatPenalty) settleImplants(state, report, combat.combatants.find((c) => c.id === pc.id)?.implants)
  // 成人向的戰敗事件：沒有人搬來救兵時，起意的敵人圍上來（敘事停在動手前，等玩家回應）；園區改成那個園區的專屬戰敗；劇情必敗／撤退／地下城故事模式不觸發待決戰敗事件
  const inDungeonStory = !!state.dungeonStory && state.dungeonStory.id === state.location && !state.road && !state.side && !state.special
  if (combat.arena) settleArena(state, combat, report)
  else if (combat.status === 'defeat' && !rescued && !noDefeatPenalty && !inDungeonStory && !parkDefeat(state, report)) withRng(state, (rng) => rollDefeatEvent(state, rng, report, foes, 0))
  // 園區：打倒最終層主蓋一個章
  if (victory && cellHere?.kind === 'boss' && !cellHere.then && inPark(state) && parkStamps(combat.location)) {
    // 集章旗標是劇情旗標（story: 前綴），特殊任務與入口廣場的鐵柵才讀得到
    const stamp = `${PARK_STAMP_PREFIX}${combat.location}`
    if (!hasFlag(state, stamp)) {
      report.changes.flags = { ...(report.changes.flags ?? {}), [flagKey(stamp)]: true }
      report.outcome.summary = `${report.outcome.summary ?? ''}在集章卡上蓋了${locationById(combat.location).name}的章。`
      report.outcome.tags = [...(report.outcome.tags ?? []), '集章']
    }
  }
  // 特殊任務的戰鬥任務點：依勝負套用結果
  if (combat.story) applyStoryCombat(state, report, combat.story, combat.status)
  // 打死了任務需要的角色：那個任務失敗
  if (foes.some((f) => f.npcId && f.hp === 0)) failStoriesOnDeath(state, report)
  // 情報裡盤踞的強敵：打倒有額外的報酬
  const intelId = victory && combat.cell ? state.areas?.[combat.cell.area]?.cells[combat.cell.y * state.areas[combat.cell.area]!.width + combat.cell.x]?.intel : undefined
  const intel = intelById(state, intelId)
  if (intel?.status === 'active') {
    const notes = applyEffects(state, report, intelBounty(intel))
    finishIntel(state, intel.id)
    report.outcome.summary = `${report.outcome.summary ?? ''}照著情報打倒了盤踞的魔物${notes.length ? `：${notes.join('，')}` : ''}。`
    report.outcome.tags = [...(report.outcome.tags ?? []), '情報']
  }
  // 緊急撤退被追上而打贏：殺出一條路撤回入口，算戰術性撤退（不另外補撤退的時間）
  if (victory && state.retreating) {
    report.outcome.summary = `${report.outcome.summary ?? ''}擊退追兵後，一行人趁勢撤回了入口（戰術性撤退）。`
    report.outcome.tags = [...(report.outcome.tags ?? []), '戰術性撤退']
  }
  delete state.combat
  const committed = commitReport(state, report)
  if (combat.story) refreshStoryMarkers(state)
  return committed
}

/**
 * 和 NPC 戰鬥後：還活著的人敵對。倒下的人：打贏時（特殊任務的戰鬥除外）被制伏，等主角處置（captives.ts）；
 * 其他情況死亡（從名單移除）
 */
function settleNpcFoes(state: GameState, combat: CombatState, foes: Combatant[], victory: boolean, capturing: boolean) {
  const captured: string[] = []
  for (const f of foes) {
    if (!f.npcId) continue
    const rec = npcRecord(state, f.npcId)
    if (!rec) continue
    // 具名 NPC 第一次有變化時複製進存檔
    const stored = state.npcs?.[rec.id] ?? registerNpc(state, { ...rec })
    if (f.hp === 0 && f.lustDefeated && !capturing) continue
    if (f.hp === 0 && capturing) {
      captured.push(rec.id)
      continue
    }
    // 慾望勝利的具名 NPC 不會死（任務戰鬥照任務結果處理，結果的 deaths 才會死）
    if (f.hp === 0) {
      stored.dead = true
      delete stored.at
      for (const r of Object.values(state.rosters ?? {})) r.members = r.members.filter((id) => id !== rec.id)
    } else {
      // 劇情必敗／安全敗北／競技場切磋不應將活著的具名 NPC 永久釘死為敵對
      if (!combat.safeDefeat && !combat.scriptedDefeat && !combat.arena) {
        stored.hostile = true
      }
      // 撤退或戰敗：今天不會馬上又打起來
      if (!victory) (state.avoided ??= {})[rec.id] = state.time.day
    }
  }
  if (captured.length) {
    state.captives = {
      npcs: captured,
      aggressor: combat.aggressor ?? 'npc',
      ...(combat.unseen ? { unseen: true } : {}),
      location: state.location,
      area: state.position?.area ?? '',
      day: state.time.day,
    }
  }
}

/**
 * 倒下的敵人在戰報上的狀態：打贏冒險者是被制伏（等主角處置）、
 * 要活捉的戰鬥是被制伏、特殊任務的怪物是倒下（死活照任務的結果寫），其他是死亡
 */
function downStatus(combat: CombatState, f: Combatant, victory: boolean, capturing: boolean): string {
  if (f.lustDefeated) return f.npcId ? '在高潮中屈服、被制伏' : '在高潮中屈服'
  if (capturing && f.npcId) return '被制伏'
  if (victory && combat.capture) return '被制伏'
  if (combat.story && !f.npcId) return '倒下'
  return '死亡'
}

/** 給寫手：被制伏的人還活著（打贏冒險者時要等主角處置；要活捉的戰鬥是抓到了） */
function subduedNote(combat: CombatState, subdued: Combatant[]): string {
  const names = [...new Set(subdued.map((f) => f.name))].join('、')
  return subdued.some((f) => f.npcId) && !combat.capture
    ? `${names}被打倒、制伏了，但還活著：倒在地上任主角處置，放過、收為奴隸或處決之後由主角另外決定。只寫到制伏為止，不要寫成殺死、死去、被放走或逃走`
    : `這場戰鬥是要活捉${names}：被打倒時沒有死，是被制伏、綁了起來。不要寫成殺死或死去`
}

/** 戰鬥紀錄的副本：這些人的「死亡」改成「倒下」（戰鬥中的動畫照原本的紀錄，不受影響） */
function downNotDead(timeline: TimelineEntry[], ids: Set<string>): TimelineEntry[] {
  return timeline.map((t) => (t.effects?.some((e) => e.type === 'status_add' && e.status === '死亡' && !!e.target && ids.has(e.target))
    ? { ...t, effects: t.effects.map((e) => (e.type === 'status_add' && e.status === '死亡' && !!e.target && ids.has(e.target) ? { ...e, status: '倒下' } : e)) }
    : t))
}

function tagsFor(combat: CombatState): string[] {
  const tags = new Set<string>()
  if (combat.combatants.some((c) => (c.climaxes ?? 0) > 0)) tags.add('高潮')
  if (combat.combatants.some((c) => c.lustDefeated)) tags.add('慾望勝利')
  if (combat.dark) tags.add('黑暗中')
  for (const t of combat.timeline) {
    if (t.result === 'critical') tags.add('幸運一擊')
    if (t.result === 'fumble') tags.add('大失敗')
    if (t.effects?.some((e) => (e.status === '倒下' || e.status === '倒地') && combat.combatants.find((c) => c.id === e.target)?.side === 'party')) tags.add('隊員倒下')
    if (t.effects?.some((e) => e.status === '瀕死' && combat.combatants.find((c) => c.id === e.target)?.side === 'party')) tags.add('隊員瀕死')
    if (t.effects?.some((e) => e.type === 'move' && t.actor.startsWith('e'))) tags.add('敵人逃走')
    if (t.effects?.some((e) => e.text?.startsWith('弱點'))) tags.add('擊中弱點')
    if (t.effects?.some((e) => e.text?.startsWith('免疫'))) tags.add('攻擊被免疫')
  }
  return [...tags]
}

function advanceQuest(state: GameState, combat: CombatState): Report['quest'] | undefined {
  // 討伐層主的委託：打倒的怪物裡有目標就記一次（和清剿委託分開算）
  const defeated = combat.combatants.filter((c) => c.side === 'enemy' && c.hp <= 0 && c.defId).map((c) => c.defId!)
  const hunts = advanceBossHunts(state, combat.location, defeated)
  // 清剿委託：在指定的那一層或更深處獲勝才算
  const area = state.areas?.[combat.cell?.area ?? state.position?.area ?? '']
  const layer = area?.kind === 'dungeon' ? LAYER_IDS[area.layer ?? 0] : undefined
  const quest = combat.questId
    ? state.quests.find((q) => q.id === combat.questId && q.status === 'accepted')
    : state.quests.find((q) => q.status === 'accepted' && q.kind === 'clear_dungeon' && q.target === combat.location && clearCounts(q, layer))
  if (!quest) {
    const h = hunts[0]
    return h ? { id: h.id, title: h.title, rank: h.rank, status: 'progress' } : undefined
  }
  quest.progress += 1
  if (quest.progress >= quest.goal) quest.status = 'ready'
  return { id: quest.id, title: quest.title, rank: quest.rank, status: 'progress' }
}

// 全角色高清像素立繪差分引擎（128×128 無損透明 WebP，與主角藍帽旅人完全同畫風／同基線）
// 涵蓋全部 12 冒險者職業 × 男女（24 套）＋ 6 大核心身分 × 男女（12 套）＝ 36 套完整 21 幀差分，
// 支援地圖四向待機／走路、戰鬥待命／奔跑／攻擊／防禦／受擊、以及 5 種像素表情頭像。

import spriteManifest from '@/data/spritePoolManifest.json'
import { resolveCharVariantId, type CharOutfitContext } from '@/engine/charOutfits'
import { professionSpriteIdFor } from '@/engine/npcProfessions'
import { heroCombatPose4, heroSpriteUrl, type HeroDirection, type HeroPose, HERO_POSES } from './heroSprites'

export type CharGenderCode = 'm' | 'f'

export const ADVENTURER_CLASS_SPRITES = new Set([
  'fighter',
  'barbarian',
  'paladin',
  'ranger',
  'rogue',
  'monk',
  'bard',
  'cleric',
  'druid',
  'wizard',
  'wufu',
  'xianshi',
])

export const IDENTITY_SPRITES = new Set([
  'royal',
  'noble',
  'merchant',
  'priest',
  'commoner',
  'child',
])

const FEMALE_GENDERS = new Set(['female', 'futa', 'ts'])
const MERCHANT_OCC = /(商|店主|老闆|鐵匠|裁縫|珠寶|藥商|酒保|老鴇|掌櫃|賣花|花販)/
const PRIEST_OCC = /(主教|大主教|樞機|神官|修女|修士|祭司|牧師|神殿)/
const CHILD_OCC = /(孩|童|男童|女童|孤兒)/

const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'

const AVAILABLE_SET = new Set<string>(
  Array.isArray((spriteManifest as { sprites?: string[] }).sprites)
    ? (spriteManifest as { sprites: string[] }).sprites
    : [],
)

const EXTRA_POSES_MAP = new Map<string, Set<string>>(
  Object.entries((spriteManifest as { extras?: Record<string, string[]> }).extras ?? {}).map(
    ([id, list]) => [id, new Set(list)],
  ),
)

/** 回傳目前資源池中已入庫的所有角色精靈 ID 列表 */
export function availableCharSpriteIds(): string[] {
  return [...AVAILABLE_SET]
}

/** 檢查某個角色精靈集是否具備指定的專屬擴展動作／表情幀（如 attack_flurry_right、roll_air_right、emote_smirk） */
export function hasCharExtraPose(spriteId: string, pose: string): boolean {
  return EXTRA_POSES_MAP.get(spriteId)?.has(pose) ?? false
}

/** 列出指定角色精靈集的所有專屬擴展幀名稱 */
export function charExtraPosesOf(spriteId: string): string[] {
  return [...(EXTRA_POSES_MAP.get(spriteId) ?? [])]
}

export function resolveGenderCode(gender?: string): CharGenderCode {
  if (!gender) return 'm'
  const g = gender.toLowerCase()
  if (FEMALE_GENDERS.has(g) || /女/.test(gender)) return 'f'
  return 'm'
}

export interface SpriteResolveInput {
  /** 具名特殊角色／NPC 唯一 ID（例如 npc_amber），若資源池存在其專屬精靈集則最高優先命中 */
  id?: string
  /** 'pc' 主角、'party' 隊友、'npc' 地圖／戰鬥 NPC */
  role?: 'pc' | 'party' | 'npc'
  classId?: string
  gender?: string
  kind?: string
  tags?: readonly string[]
  keeper?: string | null
  occupation?: string
  profession?: string
  stallKind?: 'produce' | 'fish_dried' | 'spice_herb'
  nobleRank?: 'knight' | 'baron' | 'viscount' | 'earl' | 'duke'
  stationed?: boolean
  facilityStaff?: boolean
  spot?: string
  staff?: boolean
  hasQuest?: boolean
  /** 多裝束角色的情境資訊（用於城內／郊外自動切換與入隊手動裝束） */
  outfitContext?: CharOutfitContext
}

const RELATED_FALLBACK: Record<string, string[]> = {
  barbarian: ['fighter'],
  paladin: ['fighter', 'cleric'],
  rogue: ['ranger', 'fighter'],
  monk: ['wufu', 'fighter'],
  bard: ['noble', 'ranger'],
  druid: ['cleric', 'ranger'],
  wizard: ['cleric'],
  wufu: ['fighter', 'monk'],
  xianshi: ['wizard', 'cleric'],
  royal: ['noble', 'paladin'],
  noble: ['royal', 'bard'],
  priest: ['cleric'],
  merchant: ['commoner', 'noble'],
  commoner: ['merchant', 'fighter'],
  child: ['commoner'],
}

function pickAvailable(base: string, g: CharGenderCode): string {
  const other: CharGenderCode = g === 'm' ? 'f' : 'm'
  const candidates = [`${base}_${g}`, `${base}_${other}`]
  for (const rel of RELATED_FALLBACK[base] ?? []) {
    candidates.push(`${rel}_${g}`, `${rel}_${other}`)
  }
  candidates.push(`fighter_${g}`, `fighter_${other}`)
  for (const c of candidates) {
    if (AVAILABLE_SET.has(c)) return c
  }
  return 'hero'
}

/** 計算該角色理想的基礎類別（不含性別後綴） */
export function resolveSpriteBaseCategory(input: SpriteResolveInput): string {
  const tags = input.tags ?? []
  const occ = input.occupation ?? ''

  // 1. 孩童一律歸為 child（鐵律：小孩不可擔任商人或冒險者）
  if (tags.includes('child') || (occ && CHILD_OCC.test(occ))) {
    return 'child'
  }

  const cls = input.classId?.toLowerCase()
  const isAdvClass = !!cls && ADVENTURER_CLASS_SPRITES.has(cls)
  // 凡帶有冒險者特徵（kind==='adventurer'、含 adventurer 標籤、或非明確普通人且擁有 12 大戰鬥職業），
  // 一律最高優先採用冒險者職業形象（壓過皇族／貴族／商人／神官／店主等非戰鬥身分），
  // 確保所有可戰鬥角色在大地圖與戰鬥棋盤形象一致且具備完整攻擊動作差分。
  const isAdventurer =
    input.kind === 'adventurer'
    || tags.includes('adventurer')
    || (input.kind !== 'commoner' && isAdvClass)

  // 2. 主角與隊友：優先使用自身戰鬥職業／冒險者立繪差分
  if (input.role === 'pc' || input.role === 'party') {
    if (isAdvClass) return cls!
    if (isAdventurer) return 'fighter'
    if (tags.includes('royal')) return 'royal'
    if (tags.includes('noble')) return 'noble'
    if (tags.includes('merchant')) return 'merchant'
    if (tags.includes('bishop') || tags.includes('priest')) return 'priest'
    return 'hero'
  }

  // 3. NPC 優先順序：冒險者（按 12 職業細分，壓過皇族／貴族／商人／神官）> 皇族 > 貴族 > 商人／店主 > 神官／主教 > 普通人
  if (isAdventurer) {
    return isAdvClass ? cls! : 'fighter'
  }

  if (tags.includes('royal')) return 'royal'
  if (tags.includes('noble')) return 'noble'

  const isMerchant = !!input.keeper
    || !!input.staff
    || tags.includes('merchant')
    || (!!occ && MERCHANT_OCC.test(occ))
  if (isMerchant) return 'merchant'

  if (tags.includes('bishop') || tags.includes('priest') || (occ && PRIEST_OCC.test(occ))) {
    return 'priest'
  }

  return 'commoner'
}

/** 檢查某個角色／人形怪物 ID 是否直接擁有獨立像素精靈集 */
export function hasCustomCharSprite(id?: string): boolean {
  if (!id) return false
  return AVAILABLE_SET.has(id.toLowerCase())
}

const SPRITE_ID_ALIAS: Record<string, string> = {
  npc_keep_guard_b: 'greyrock_soldier',
  npc_keep_guard_c: 'greyrock_soldier',
  npc_keep_guard_d: 'greyrock_soldier',
  npc_keep_guard_e: 'greyrock_soldier',
  npc_keep_guard_f: 'greyrock_soldier',
}

/** 依主角職業與性別解析專屬 24 套統一畫風主角模型 ID（12 職業 × 男女：hero_<class>_<m|f>） */
export function resolveHeroSpriteId(classId?: string, gender?: string): string {
  const g = resolveGenderCode(gender)
  const cls = classId?.toLowerCase()
  if (cls && ADVENTURER_CLASS_SPRITES.has(cls)) {
    const exact = `hero_${cls}_${g}`
    if (AVAILABLE_SET.has(exact)) return exact
    const other: CharGenderCode = g === 'm' ? 'f' : 'm'
    if (AVAILABLE_SET.has(`hero_${cls}_${other}`)) return `hero_${cls}_${other}`
  }
  const fallback = `hero_fighter_${g}`
  if (AVAILABLE_SET.has(fallback)) return fallback
  return 'hero'
}

/** 依角色專屬 ID、職業、身分與性別回傳最匹配的像素差分精靈集 ID（主角依 12 職業 × 男女切換 24 套專屬模型；隊友／NPC 依職業／身分精確匹配） */
export function resolveCharSpriteId(input: SpriteResolveInput): string {
  const uniqueId = resolveCharVariantId(input.id, input.outfitContext)?.toLowerCase()
  if (uniqueId) {
    if (AVAILABLE_SET.has(uniqueId)) return uniqueId
    const aliased = SPRITE_ID_ALIAS[uniqueId]
    if (aliased && AVAILABLE_SET.has(aliased)) return aliased
  }
  if (input.role === 'pc') return resolveHeroSpriteId(input.classId, input.gender)
  // 非冒險者且非孩童 NPC：優先命中 23 套專屬職業像素小人（含漁夫釣魚／鐵匠打鐵／攤主吆喝等 work_1/work_2 差分）
  const tags = input.tags ?? []
  const isChild = tags.includes('child') || (!!input.occupation && CHILD_OCC.test(input.occupation))
  const isAdv = input.kind === 'adventurer' || tags.includes('adventurer') || (input.kind !== 'commoner' && !!input.classId && ADVENTURER_CLASS_SPRITES.has(input.classId.toLowerCase()))
  if (!isChild && !isAdv && (input.profession || input.stallKind || input.stationed || input.facilityStaff || input.keeper || input.nobleRank || input.kind === 'commoner')) {
    const profSprite = professionSpriteIdFor({
      id: input.id ?? 'npc',
      kind: (input.kind as 'commoner' | 'adventurer' | undefined) ?? 'commoner',
      class: input.classId ?? '',
      profession: input.profession,
      tags: [...tags],
      occupation: input.occupation,
      keeper: input.keeper ?? undefined,
      facilityStaff: input.facilityStaff ?? input.staff,
      stationed: input.stationed,
      spot: input.spot,
      stallKind: input.stallKind,
      nobleRank: input.nobleRank,
    })
    if (profSprite && AVAILABLE_SET.has(profSprite)) return profSprite
  }
  const g = resolveGenderCode(input.gender)
  const base = resolveSpriteBaseCategory(input)
  if (base === 'hero') return 'hero'
  return pickAvailable(base, g)
}

/**
 * 判斷該角色是否具備專屬的高清像素立繪差分：
 * - 具名特殊角色（如 npc_amber）：直接命中資源池專屬精靈集
 * - 主角（pc）：永遠具備專屬高清立繪差分
 * - 隊友／人形 NPC：對應「基礎職業／身分＋性別」已入庫於資源池時回傳 true
 */
export function hasDedicatedCharSprite(input: SpriteResolveInput): boolean {
  const uniqueId = resolveCharVariantId(input.id, input.outfitContext)?.toLowerCase()
  if (uniqueId && AVAILABLE_SET.has(uniqueId)) return true
  if (input.role === 'pc') return true
  const g = resolveGenderCode(input.gender)
  const base = resolveSpriteBaseCategory(input)
  if (base === 'hero') return true
  return AVAILABLE_SET.has(`${base}_${g}`)
}

/** 決定戰鬥單位呈現形式：凡非怪物且已採用高清像素立繪差分的角色一律走 character 實戰模式；怪物與無立繪單位維持 card 模式不動 */
export function combatPresentationMode(opts: {
  isMonster?: boolean
  spriteInput?: SpriteResolveInput
  hasPixelSprite?: boolean
}): 'character' | 'card' {
  if (opts.isMonster) return 'card'
  if (opts.hasPixelSprite) return 'character'
  if (!opts.spriteInput) return 'card'
  const resolved = resolveCharSpriteId(opts.spriteInput)
  return resolved === 'hero' || AVAILABLE_SET.has(resolved) ? 'character' : 'card'
}

/** 取得任意角色精靈集指定動作／表情差分的透明 WebP URL（支援基礎 21 幀與專屬擴展幀） */
export function charSpriteUrl(spriteId: string, pose: HeroPose | string = 'idle_down'): string {
  if (!spriteId || spriteId === 'hero' || !AVAILABLE_SET.has(spriteId)) {
    const safePose = (HERO_POSES as readonly string[]).includes(pose) ? (pose as HeroPose) : 'idle_down'
    return heroSpriteUrl(safePose)
  }
  if ((HERO_POSES as readonly string[]).includes(pose) || hasCharExtraPose(spriteId, pose)) {
    return `${BASE}sprites/chars/${spriteId}/${pose}.webp`
  }
  return `${BASE}sprites/chars/${spriteId}/battle_right.webp`
}

/** 依任意動作 key（含 down 倒地與專屬技能動作如 attack_thrust / attack_flurry / skill_stealth / roll_air）與四方向解析最終透明 WebP URL */
export function charCombatActionUrl(
  spriteId: string,
  actionPose: string,
  dir: HeroDirection,
  fallbackSide: 'left' | 'right' = 'right',
): string {
  if (actionPose === 'down') {
    return charSpriteUrl(spriteId, 'down')
  }
  if (actionPose === 'idle' || actionPose === 'walk' || actionPose === 'attack' || actionPose === 'defend' || actionPose === 'hurt') {
    return charSpriteUrl(spriteId, heroCombatPose4(actionPose, dir, fallbackSide))
  }
  const side: 'left' | 'right' = dir === 'left' || dir === 'right' ? dir : fallbackSide
  const directed = `${actionPose}_${side}`
  if (hasCharExtraPose(spriteId, directed)) {
    return charSpriteUrl(spriteId, directed)
  }
  // 沒有該專屬幀時優雅降級回對應基礎戰鬥動作
  if (actionPose.startsWith('roll_')) return charSpriteUrl(spriteId, heroCombatPose4('walk', dir, fallbackSide))
  if (actionPose.startsWith('skill_')) return charSpriteUrl(spriteId, heroCombatPose4('defend', dir, fallbackSide))
  return charSpriteUrl(spriteId, heroCombatPose4('attack', dir, fallbackSide))
}

export interface SkillPoseStep {
  /** 相對觸發時刻的延遲（毫秒，尚未乘以慢速係數） */
  delay: number
  /** 動作 key：基礎 walk/attack/defend/hurt 或專屬 attack_thrust/attack_flurry/skill_stealth/roll_start/roll_air/roll_land */
  pose: string
}

export interface SkillActionPlan {
  steps: SkillPoseStep[]
  endMs: number
  /** 決定位移樣式：'melee' 疾步衝向敵前、'roll_in' 滾翻切入敵前、'roll_evade' 原地／側向翻滾特技、'ranged' 原地前踏施放、'stationary' 原地蓄勢／防禦 */
  motion: 'melee' | 'roll_in' | 'roll_evade' | 'ranged' | 'stationary'
}

const FLURRY_RE = /(連環刺|致命節奏|決鬥大師|靈魂收割|毒刃|靈能刃|連擊|連斬|亂舞)/
const THRUST_RE = /(快刺|偷襲|暗殺|突擊|割腱|陰招|趁亂下手|背刺|突刺|推擠)/
const ROLL_AMBUSH_RE = /(偷襲|暗殺|突擊|影步)/
const ROLL_MOVE_RE = /(脫離|花俏步法|影步|遊擊|後躍射擊|移花接木|翻滾|閃避)/
const STEALTH_RE = /(機巧動作|閃避本能|致盲粉塵|洞悉破綻|死亡印記|戰術指點|挑釁風度|靈能帷幕|潛行|隱匿)/

/** 依角色專屬擴展幀與招式名稱，為不同技能／暴擊／閃避綁定專屬的多段像素動作連招！ */
export function pickSkillActionPlan(
  spriteId: string,
  opts: {
    actionName?: string
    crit?: boolean
    ranged?: boolean
    actionKind: 'attack' | 'defend' | 'buff'
    isDodge?: boolean
  },
): SkillActionPlan {
  const name = opts.actionName ?? ''
  const hasThrust = hasCharExtraPose(spriteId, 'attack_thrust_right')
  const hasFlurry = hasCharExtraPose(spriteId, 'attack_flurry_right')
  const hasStealth = hasCharExtraPose(spriteId, 'skill_stealth_right')
  const hasCast = hasCharExtraPose(spriteId, 'skill_cast_right')
  const hasRoll = hasCharExtraPose(spriteId, 'roll_air_right')
  const hasFullRoll = hasRoll && hasCharExtraPose(spriteId, 'roll_start_right') && hasCharExtraPose(spriteId, 'roll_land_right')

  // 1) 閃避敵方攻擊失手（Miss）：有翻滾幀的角色帥氣演出翻滾閃避！
  if (opts.isDodge && hasRoll) {
    return {
      motion: 'roll_evade',
      steps: hasFullRoll
        ? [{ delay: 0, pose: 'roll_air' }, { delay: 230, pose: 'roll_land' }]
        : [{ delay: 0, pose: 'roll_air' }],
      endMs: 420,
    }
  }

  // 2) 防禦動作：雙匕交叉格擋／舉盾
  if (opts.actionKind === 'defend') {
    return {
      motion: 'stationary',
      steps: [{ delay: 0, pose: 'defend' }],
      endMs: 760,
    }
  }

  // 3) 脫離／位移翻滾類非攻擊技（如脫離、影步、移花接木）
  if (opts.actionKind === 'buff' && ROLL_MOVE_RE.test(name) && hasFullRoll) {
    return {
      motion: 'roll_evade',
      steps: [
        { delay: 0, pose: 'roll_start' },
        { delay: 110, pose: 'roll_air' },
        { delay: 330, pose: 'roll_land' },
      ],
      endMs: 540,
    }
  }

  // 4) 潛行／蓄勢／增益干擾類技能（如機巧動作、閃避本能、致盲粉塵、死亡印記、祈禱、戰吼、施法增益）
  if (opts.actionKind === 'buff') {
    if (hasStealth && (STEALTH_RE.test(name) || !name)) {
      return {
        motion: 'stationary',
        steps: [{ delay: 0, pose: 'skill_stealth' }],
        endMs: 620,
      }
    }
    if (hasCast) {
      return {
        motion: 'stationary',
        steps: [{ delay: 0, pose: 'skill_cast' }],
        endMs: 620,
      }
    }
    return {
      motion: 'stationary',
      steps: [{ delay: 0, pose: hasStealth ? 'skill_stealth' : 'attack' }],
      endMs: 560,
    }
  }

  // 5) 遠程／法術攻擊
  if (opts.ranged) {
    if (hasFlurry && (opts.crit || FLURRY_RE.test(name))) {
      return {
        motion: 'ranged',
        steps: [{ delay: 0, pose: 'attack_flurry' }],
        endMs: 640,
      }
    }
    if (hasStealth && STEALTH_RE.test(name)) {
      return {
        motion: 'ranged',
        steps: [{ delay: 0, pose: 'skill_stealth' }, { delay: 160, pose: 'attack' }],
        endMs: 620,
      }
    }
    if (hasCast) {
      return {
        motion: 'ranged',
        steps: [{ delay: 0, pose: 'skill_cast' }, { delay: 190, pose: 'attack' }],
        endMs: 640,
      }
    }
    return {
      motion: 'ranged',
      steps: [{ delay: 0, pose: 'attack' }],
      endMs: 620,
    }
  }

  // 6) 近戰多段連擊／暴擊終結技（連環刺、毒刃、靈魂收割或任何暴擊）：突進 → 疾刺 → 大弧白斬 → 金星三連刃閃！
  if (hasFlurry && (opts.crit || FLURRY_RE.test(name))) {
    const steps: SkillPoseStep[] = hasThrust
      ? [
          { delay: 0, pose: 'walk' },
          { delay: 110, pose: 'attack_thrust' },
          { delay: 230, pose: 'attack' },
          { delay: 350, pose: 'attack_flurry' },
        ]
      : [
          { delay: 0, pose: 'walk' },
          { delay: 140, pose: 'attack' },
          { delay: 290, pose: 'attack_flurry' },
        ]
    return { motion: 'melee', steps, endMs: 680 }
  }

  // 7) 偷襲／暗殺／突擊／影步伏擊：翻滾切入敵前 → 疾步一刺！
  if (hasRoll && hasThrust && ROLL_AMBUSH_RE.test(name)) {
    return {
      motion: 'roll_in',
      steps: [
        { delay: 0, pose: 'roll_air' },
        { delay: 175, pose: 'attack_thrust' },
      ],
      endMs: 640,
    }
  }

  // 8) 花俏步法／遊擊：疾步大弧斬 → 翻滾收招！
  if (hasRoll && ROLL_MOVE_RE.test(name)) {
    return {
      motion: 'melee',
      steps: [
        { delay: 0, pose: 'walk' },
        { delay: 135, pose: 'attack' },
        { delay: 330, pose: 'roll_air' },
      ],
      endMs: 640,
    }
  }

  // 9) 快刺／割腱／陰招／趁亂下手：疾步突進 → 單匕直刺！
  if (hasThrust && THRUST_RE.test(name)) {
    return {
      motion: 'melee',
      steps: [
        { delay: 0, pose: 'walk' },
        { delay: 135, pose: 'attack_thrust' },
      ],
      endMs: 620,
    }
  }

  // 9b) 具備專屬施法／戰技蓄勢幀（skill_cast）的近戰角色於暴擊時：蓄勢爆發 → 疾步斬擊
  if (!hasFlurry && hasCast && opts.crit) {
    return {
      motion: 'melee',
      steps: [
        { delay: 0, pose: 'skill_cast' },
        { delay: 170, pose: 'walk' },
        { delay: 290, pose: 'attack' },
      ],
      endMs: 680,
    }
  }

  // 10) 一般近戰斬擊（walk → 大弧斬擊）
  return {
    motion: 'melee',
    steps: [
      { delay: 0, pose: 'walk' },
      { delay: 145, pose: 'attack' },
    ],
    endMs: 640,
  }
}

/** 快捷取得指定角色某個姿態的透明像素 URL */
export function resolveCharSpriteUrl(input: SpriteResolveInput, pose: HeroPose = 'idle_down'): string {
  return charSpriteUrl(resolveCharSpriteId(input), pose)
}

const preloadedSets = new Set<string>()
/** 按需預載單一角色精靈集的全部基礎 21 幀與專屬擴展技能幀，確保戰鬥切換動作零閃爍 */
export function preloadCharSpriteSet(spriteId: string): void {
  if (!spriteId || spriteId === 'hero' || !AVAILABLE_SET.has(spriteId) || preloadedSets.has(spriteId)) return
  if (typeof Image === 'undefined') return
  preloadedSets.add(spriteId)
  for (const pose of HERO_POSES) {
    const img = new Image()
    img.src = charSpriteUrl(spriteId, pose)
  }
  for (const extra of EXTRA_POSES_MAP.get(spriteId) ?? []) {
    const img = new Image()
    img.src = charSpriteUrl(spriteId, extra)
  }
}

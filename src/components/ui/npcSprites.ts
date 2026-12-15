import { heroSpriteUrl, type HeroPose } from './heroSprites'
import { charSpriteUrl, resolveCharSpriteId } from './charSprites'
// 地圖人物像素小人引擎：新版支援 128×128 透明 WebP 全職業／全身分立繪差分（21 幀），
// 並保留 32×32 頂視角像素繪製作為尚未入庫角色組別的安全後備。
//
// 分組規則：
// - 性別：男 / 女
// - 年齡：大人 / 小孩（小孩不能擔任商人或冒險者，一律只能是普通人）
// - 職能：特殊人物 / 商人 / 冒險者 / 普通人
// 共 10 種 NPC 分組標籤 + 全 12 職業 × 6 核心身分 × 男女（36 套）高清像素立繪差分。

import { namedNpcById } from '@/engine/data'
import type { CharOutfitContext } from '@/engine/charOutfits'
import { npcKind } from '@/engine/npcs'
import { shopTypeOfNpc } from '@/engine/trade'
import type { NpcRecord } from '@/engine/types'

export type SpriteGender = 'male' | 'female'
export type SpriteAge = 'adult' | 'child'
export type SpriteRole = 'special' | 'merchant' | 'adventurer' | 'commoner'

export type NpcSpriteKey =
  | 'special_male' | 'special_female'
  | 'adult_male_merchant' | 'adult_female_merchant'
  | 'adult_male_adventurer' | 'adult_female_adventurer'
  | 'adult_male_commoner' | 'adult_female_commoner'
  | 'child_boy' | 'child_girl'

export type PcSpriteKey = 'pc_male' | 'pc_female'
export type AnySpriteKey = NpcSpriteKey | PcSpriteKey

export interface NpcSpriteInfo {
  key: NpcSpriteKey
  /** 對應的新版全職業／全身分高清像素精靈集 ID（如 fighter_m、wizard_f、royal_f） */
  spriteId: string
  gender: SpriteGender
  age: SpriteAge
  role: SpriteRole
  /** 中文分組標籤（例如「女・大人・商人」、「男・小孩・普通人」） */
  label: string
  /** 同格有多人時的代表優先級（越高越優先居中顯示） */
  priority: number
}

const FEMALE_GENDERS = new Set(['female', 'futa', 'ts'])
const SPECIAL_TAGS = new Set(['royal', 'noble', 'bishop'])
const MERCHANT_OCC = /(商|店主|老闆|鐵匠|裁縫|珠寶|藥商|酒保|老鴇|掌櫃|賣花|花販)/
const CHILD_OCC = /(孩|童|男童|女童|孤兒)/

export function resolveSpriteGender(gender?: string): SpriteGender {
  if (!gender) return 'male'
  const g = gender.toLowerCase()
  if (FEMALE_GENDERS.has(g) || /女/.test(gender)) return 'female'
  return 'male'
}

export function isChildNpc(rec: Pick<NpcRecord, 'tags' | 'occupation'>): boolean {
  if (rec.tags?.includes('child')) return true
  if (rec.occupation && CHILD_OCC.test(rec.occupation)) return true
  return false
}

/**
 * 將任意 NPC 分類到對應的像素小人組別：
 * - 小孩一律強制為普通人（不能是商人、冒險者或特殊職能）
 * - 大人依序歸類為：特殊人物 > 商人 > 冒險者 > 普通人
 */
export function classifyNpcSprite(
  rec: Pick<NpcRecord, 'id' | 'gender' | 'kind' | 'tags' | 'keeper' | 'occupation' | 'unhireable' | 'profession' | 'stallKind' | 'nobleRank' | 'stationed' | 'facilityStaff' | 'spot'> & {
    class?: string
    character?: { class?: string }
  },
  opts: { staff?: boolean; hasQuest?: boolean; outfitContext?: CharOutfitContext } = {},
): NpcSpriteInfo {
  const gender = resolveSpriteGender(rec.gender)
  const gText = gender === 'female' ? '女' : '男'
  const spriteId = resolveCharSpriteId({
    id: rec.id,
    role: 'npc',
    classId: rec.character?.class ?? rec.class,
    gender: rec.gender,
    kind: npcKind(rec as NpcRecord),
    tags: rec.tags,
    keeper: rec.keeper,
    occupation: rec.occupation,
    profession: rec.profession,
    stallKind: rec.stallKind,
    nobleRank: rec.nobleRank,
    stationed: rec.stationed,
    facilityStaff: rec.facilityStaff,
    spot: rec.spot,
    staff: opts.staff,
    hasQuest: opts.hasQuest,
    outfitContext: opts.outfitContext,
  })

  // 1. 小孩優先判定且強制只能為普通人
  if (isChildNpc(rec)) {
    return {
      key: gender === 'female' ? 'child_girl' : 'child_boy',
      spriteId,
      gender,
      age: 'child',
      role: 'commoner',
      label: `${gText}・小孩・普通人`,
      priority: 1,
    }
  }

  const isMerchant = shopTypeOfNpc(rec) !== null
    || !!rec.keeper
    || !!rec.tags?.includes('merchant')
    || (!!rec.occupation && MERCHANT_OCC.test(rec.occupation))

  // 2. 特殊人物：任務關鍵人物、王族／貴族／大主教，或非普通商販／跑堂的具名特殊 NPC
  const named = namedNpcById(rec.id)
  const isSpecial = !!opts.hasQuest
    || !!rec.tags?.some((t) => SPECIAL_TAGS.has(t))
    || (!!named && !isMerchant && (!!named.mentor?.perks?.length || (!!named.unhireable && !/(跑堂|夥計|女侍|男僕|行商)/.test(rec.occupation ?? ''))))

  if (isSpecial) {
    return {
      key: gender === 'female' ? 'special_female' : 'special_male',
      spriteId,
      gender,
      age: 'adult',
      role: 'special',
      label: `${gText}・大人・特殊人物`,
      priority: 5,
    }
  }

  // 3. 商人（含酒館老闆娘、各店店主與商販）
  if (isMerchant || opts.staff) {
    return {
      key: gender === 'female' ? 'adult_female_merchant' : 'adult_male_merchant',
      spriteId,
      gender,
      age: 'adult',
      role: 'merchant',
      label: `${gText}・大人・商人`,
      priority: 4,
    }
  }

  // 4. 冒險者
  if (npcKind(rec as NpcRecord) === 'adventurer') {
    return {
      key: gender === 'female' ? 'adult_female_adventurer' : 'adult_male_adventurer',
      spriteId,
      gender,
      age: 'adult',
      role: 'adventurer',
      label: `${gText}・大人・冒險者`,
      priority: 3,
    }
  }

  // 5. 普通人
  return {
    key: gender === 'female' ? 'adult_female_commoner' : 'adult_male_commoner',
    spriteId,
    gender,
    age: 'adult',
    role: 'commoner',
    label: `${gText}・大人・普通人`,
    priority: 2,
  }
}

export const SPRITE_LEGEND: { key: NpcSpriteKey; label: string }[] = [
  { key: 'special_male', label: '男・特殊人物' },
  { key: 'special_female', label: '女・特殊人物' },
  { key: 'adult_male_merchant', label: '男・大人・商人' },
  { key: 'adult_female_merchant', label: '女・大人・商人' },
  { key: 'adult_male_adventurer', label: '男・大人・冒險者' },
  { key: 'adult_female_adventurer', label: '女・大人・冒險者' },
  { key: 'adult_male_commoner', label: '男・大人・普通人' },
  { key: 'adult_female_commoner', label: '女・大人・普通人' },
  { key: 'child_boy', label: '男・小孩・普通人' },
  { key: 'child_girl', label: '女・小孩・普通人' },
]

// ---- 32×32 像素小人精靈繪製與快取（統一黑褐描邊＋腳底陰影＋像素格對齊） ----

const SIZE = 32
const spriteCache = new Map<string, string>()

interface Palette {
  skin: string
  skinShade: string
  hair: string
  hairHi: string
  outfit: string
  outfitShade: string
  accent: string
  accentHi: string
  pants: string
  boots: string
}

const PALETTES: Record<AnySpriteKey, Palette> = {
  pc_male: {
    skin: '#f2c8a0', skinShade: '#d8a57a', hair: '#4a3222', hairHi: '#6e4c34',
    outfit: '#b8322c', outfitShade: '#7d1e1a', accent: '#f2c95a', accentHi: '#fff0a8',
    pants: '#3a4254', boots: '#3d281a',
  },
  pc_female: {
    skin: '#f7d2b0', skinShade: '#deb088', hair: '#c98a3c', hairHi: '#e6ae5c',
    outfit: '#c2363c', outfitShade: '#872026', accent: '#f5d061', accentHi: '#fff3b8',
    pants: '#40384e', boots: '#472c1c',
  },
  special_male: {
    skin: '#f3caa6', skinShade: '#d9a980', hair: '#d8dde6', hairHi: '#ffffff',
    outfit: '#6a3894', outfitShade: '#472268', accent: '#f5cb52', accentHi: '#fff3a6',
    pants: '#2c223b', boots: '#3a2418',
  },
  special_female: {
    skin: '#fae0c6', skinShade: '#e3bc98', hair: '#e8c468', hairHi: '#fff0b3',
    outfit: '#9c2d5e', outfitShade: '#691a3e', accent: '#f7d15c', accentHi: '#fff4b8',
    pants: '#701f44', boots: '#4a2634',
  },
  adult_male_merchant: {
    skin: '#ecc198', skinShade: '#cf9f74', hair: '#6b4428', hairHi: '#8a5b38',
    outfit: '#9e682a', outfitShade: '#6e4619', accent: '#f0c448', accentHi: '#fff09e',
    pants: '#4d3a2a', boots: '#332216',
  },
  adult_female_merchant: {
    skin: '#f5ceb0', skinShade: '#dba984', hair: '#8f3d28', hairHi: '#b5563b',
    outfit: '#efe3cc', outfitShade: '#ccbba0', accent: '#b84238', accentHi: '#f0c448',
    pants: '#6b3b24', boots: '#3b2416',
  },
  adult_male_adventurer: {
    skin: '#ecc098', skinShade: '#cc9b70', hair: '#3b2d24', hairHi: '#5e493b',
    outfit: '#4674a8', outfitShade: '#2c4e78', accent: '#c5ccd4', accentHi: '#eef4fa',
    pants: '#3a3d47', boots: '#3d281a',
  },
  adult_female_adventurer: {
    skin: '#f6d2b2', skinShade: '#dcae88', hair: '#3b6a4c', hairHi: '#5a946e',
    outfit: '#387d72', outfitShade: '#22544d', accent: '#d0d7df', accentHi: '#f2f7fc',
    pants: '#35404a', boots: '#452b1b',
  },
  adult_male_commoner: {
    skin: '#ecc29c', skinShade: '#cf9f76', hair: '#5c4330', hairHi: '#7d5e45',
    outfit: '#c9bfa8', outfitShade: '#9e947e', accent: '#755336', accentHi: '#966d48',
    pants: '#574a3c', boots: '#3b2a1d',
  },
  adult_female_commoner: {
    skin: '#f7d5b8', skinShade: '#deb390', hair: '#784e32', hairHi: '#9c6a46',
    outfit: '#6fa088', outfitShade: '#4d7863', accent: '#f2ece0', accentHi: '#ffffff',
    pants: '#547d68', boots: '#452e20',
  },
  child_boy: {
    skin: '#f7d2b0', skinShade: '#deb088', hair: '#6b472b', hairHi: '#8f633e',
    outfit: '#e6b84c', outfitShade: '#bd8f2c', accent: '#4d82bd', accentHi: '#75a8e0',
    pants: '#456a96', boots: '#472e1c',
  },
  child_girl: {
    skin: '#fae0c4', skinShade: '#e3bb94', hair: '#8c4e32', hairHi: '#b36b49',
    outfit: '#e0859c', outfitShade: '#b85c74', accent: '#fff4d6', accentHi: '#ffffff',
    pants: '#d4708a', boots: '#522f26',
  },
}

const OUTLINE = '#1b1410'

function drawSprite(ctx: CanvasRenderingContext2D, key: AnySpriteKey) {
  const p = PALETTES[key]
  const r = (x: number, y: number, w: number, h: number, c: string) => {
    ctx.fillStyle = c
    ctx.fillRect(x, y, w, h)
  }

  // 腳底柔和陰影
  r(9, 28, 14, 3, 'rgba(0,0,0,0.42)')
  r(11, 27, 10, 1, 'rgba(0,0,0,0.28)')

  // 主角與特殊人物的腳下光環
  if (key === 'pc_male' || key === 'pc_female') {
    r(7, 27, 18, 4, 'rgba(245, 208, 97, 0.35)')
    r(9, 29, 14, 2, 'rgba(255, 240, 168, 0.55)')
  } else if (key === 'special_male' || key === 'special_female') {
    r(8, 28, 16, 3, 'rgba(245, 203, 82, 0.32)')
  }

  // ---- 小孩（身形較矮：頭大身小、一眼區分大人與小孩） ----
  if (key === 'child_boy' || key === 'child_girl') {
    const isGirl = key === 'child_girl'
    // 外輪廓
    r(10, 10, 12, 9, OUTLINE) // 頭
    r(10, 19, 12, 7, OUTLINE) // 身體
    r(11, 25, 4, 4, OUTLINE)  // 左腳
    r(17, 25, 4, 4, OUTLINE)  // 右腳

    if (isGirl) {
      // 雙馬尾外框與髮束
      r(7, 13, 3, 6, OUTLINE); r(8, 14, 2, 4, p.hair); r(8, 14, 1, 2, p.hairHi)
      r(22, 13, 3, 6, OUTLINE); r(22, 14, 2, 4, p.hair); r(23, 14, 1, 2, p.hairHi)
      // 粉白蝴蝶結
      r(9, 12, 2, 2, p.accent); r(21, 12, 2, 2, p.accent)
    } else {
      // 男童小布帽
      r(9, 9, 14, 4, OUTLINE)
      r(10, 10, 12, 2, p.accent)
      r(11, 10, 8, 1, p.accentHi)
      r(10, 12, 13, 1, p.pants)
    }

    // 頭髮與臉
    r(11, 11, 10, 7, p.skin)
    r(11, 11, 10, 2, p.hair)
    r(11, 13, 2, 2, p.hair); r(19, 13, 2, 2, p.hair)
    if (isGirl) r(12, 11, 7, 1, p.hairHi)
    // 亮晶晶大眼睛與紅暈
    r(13, 14, 2, 2, '#1e1612'); r(17, 14, 2, 2, '#1e1612')
    r(13, 14, 1, 1, '#ffffff'); r(17, 14, 1, 1, '#ffffff')
    r(12, 16, 1, 1, '#f29b9b'); r(19, 16, 1, 1, '#f29b9b')

    // 小衣服／小裙子
    if (isGirl) {
      r(11, 19, 10, 5, p.outfit)
      r(10, 22, 12, 4, p.outfit)
      r(10, 24, 12, 2, p.outfitShade)
      r(14, 19, 4, 2, p.accent) // 領結
    } else {
      r(11, 19, 10, 4, p.outfit)
      r(11, 22, 10, 3, p.pants) // 短褲
      r(12, 19, 2, 4, p.accent); r(18, 19, 2, 4, p.accent) // 吊帶
    }
    // 小手
    r(9, 20, 2, 3, p.skin); r(21, 20, 2, 3, p.skin)
    // 小靴子
    r(12, 26, 3, 2, p.boots); r(17, 26, 3, 2, p.boots)
    return
  }

  // ---- 大人身形（高大清晰、男女與四種職能造型分明） ----
  const isFemale = key.includes('female')
  const isSpecial = key.startsWith('special')
  const isMerchant = key.includes('merchant')
  const isAdventurer = key.includes('adventurer')
  const isPc = key.startsWith('pc_')

  // 背後披風（主角、冒險者、特殊人物）
  if (isPc || isAdventurer || isSpecial) {
    r(7, 14, 18, 12, OUTLINE)
    r(8, 15, 16, 10, p.outfitShade)
  }

  // 女性長髮後層
  if (isFemale) {
    r(8, 6, 16, 13, OUTLINE)
    r(9, 7, 14, 11, p.hair)
  }

  // 頭部與身體基本外框
  r(10, 4, 12, 10, OUTLINE) // 頭
  r(9, 14, 14, 10, OUTLINE) // 軀幹
  if (isFemale && !isAdventurer && !isPc) {
    r(8, 20, 16, 7, OUTLINE) // 長裙外框
  }
  r(10, 24, 5, 5, OUTLINE) // 左腿靴
  r(17, 24, 5, 5, OUTLINE) // 右腿靴

  // 臉部肌膚
  r(11, 6, 10, 7, p.skin)
  r(11, 12, 10, 1, p.skinShade)

  // 頭髮（男女區分）
  r(11, 5, 10, 3, p.hair)
  r(12, 5, 7, 1, p.hairHi)
  if (isFemale) {
    r(10, 7, 2, 7, p.hair); r(20, 7, 2, 7, p.hair)
    if (isMerchant) {
      // 老闆娘高盤髮髻＋髮簪
      r(12, 2, 8, 3, OUTLINE); r(13, 3, 6, 2, p.hair); r(14, 3, 4, 1, p.hairHi)
      r(11, 3, 2, 1, p.accentHi)
    }
  } else {
    r(11, 7, 1, 2, p.hair); r(20, 7, 1, 2, p.hair)
  }

  // 頭飾：特殊人物金冠 / 男商人羽飾圓帽 / 主角金頭環
  if (isSpecial) {
    r(11, 2, 10, 3, OUTLINE)
    r(12, 3, 8, 2, p.accent)
    r(12, 2, 2, 2, p.accentHi); r(15, 2, 2, 2, p.accentHi); r(18, 2, 2, 2, p.accentHi)
    // 飄浮星芒點綴
    r(5, 6, 2, 2, p.accentHi); r(25, 8, 2, 2, p.accentHi)
  } else if (isMerchant && !isFemale) {
    // 商人寬沿商帽＋羽毛
    r(8, 3, 16, 4, OUTLINE)
    r(9, 4, 14, 2, p.outfit)
    r(11, 3, 10, 2, p.outfitShade)
    r(11, 5, 10, 1, p.accent) // 金帽帶
    r(21, 2, 3, 3, p.accentHi) // 帽羽
  } else if (isPc) {
    r(11, 4, 10, 2, p.accent)
    r(14, 3, 4, 2, p.accentHi)
  }

  // 眼睛（清晰像素雙眼）
  r(13, 9, 2, 2, '#1d1511'); r(17, 9, 2, 2, '#1d1511')
  r(13, 9, 1, 1, '#ffffff'); r(17, 9, 1, 1, '#ffffff')
  if (isFemale) {
    r(12, 11, 1, 1, '#f0a0a0'); r(19, 11, 1, 1, '#f0a0a0')
  }

  // 軀幹服裝
  r(10, 15, 12, 8, p.outfit)
  r(10, 21, 12, 2, p.outfitShade)

  if (isSpecial) {
    // 華貴金邊禮袍與寶石領扣
    r(14, 15, 4, 8, p.accent)
    r(15, 16, 2, 2, '#ffffff')
    if (isFemale) {
      r(9, 20, 14, 6, p.outfit)
      r(14, 20, 4, 6, p.accent)
      r(9, 25, 14, 1, p.accentHi)
    }
  } else if (isMerchant) {
    if (isFemale) {
      // 老闆娘：白襯衫＋酒紅／暖棕圍裙長裙
      r(10, 15, 12, 4, p.outfit)
      r(11, 17, 10, 8, p.accent)
      r(9, 20, 14, 6, p.pants)
      r(12, 20, 8, 6, p.outfit) // 圍裙前幅
      r(11, 19, 10, 1, p.accentHi)
    } else {
      // 男商人：馬甲＋金扣＋腰間錢袋
      r(13, 15, 6, 7, '#f0e4cc')
      r(10, 15, 3, 7, p.outfit); r(19, 15, 3, 7, p.outfit)
      r(15, 16, 2, 1, p.accent); r(15, 19, 2, 1, p.accent)
      r(10, 21, 12, 2, '#3d2514')
    }
  } else if (isAdventurer || isPc) {
    // 胸甲護肩＋腰帶
    r(9, 14, 4, 3, p.accent); r(19, 14, 4, 3, p.accent) // 護肩
    r(12, 15, 8, 6, p.accent)
    r(13, 16, 6, 3, p.accentHi)
    r(10, 20, 12, 2, '#422917'); r(15, 20, 2, 2, '#f0c448')
  } else {
    // 普通人：馬甲或布裙圍裙
    if (isFemale) {
      r(9, 20, 14, 6, p.outfit)
      r(12, 19, 8, 6, p.accent) // 白色小圍裙
      r(10, 19, 12, 1, p.outfitShade)
    } else {
      r(11, 15, 10, 7, p.accent)
      r(14, 15, 4, 6, p.outfit) // 內衫領口
      r(10, 21, 12, 2, '#473120')
    }
  }

  // 雙臂與雙手
  r(8, 16, 2, 6, p.outfit); r(8, 21, 2, 2, p.skin)
  r(22, 16, 2, 6, p.outfit); r(22, 21, 2, 2, p.skin)

  // 腿部與靴子（非長裙）
  if (!(isFemale && !isAdventurer && !isPc)) {
    r(11, 23, 4, 3, p.pants); r(17, 23, 4, 3, p.pants)
  }
  r(11, 26, 4, 2, p.boots); r(17, 26, 4, 2, p.boots)

  // ---- 職能道具（高辨識度一眼識別！） ----
  if (isAdventurer || isPc) {
    // 右手銀亮長劍（向上斜指，極具冒險者氣質）
    r(24, 9, 3, 13, OUTLINE)
    r(25, 10, 1, 10, '#e6eef5')
    r(23, 19, 5, 2, '#d9ab4e') // 護手
    r(25, 21, 1, 2, '#5c381e') // 劍柄
    // 左手小圓盾（男性冒險者與主角）
    if (!isFemale || isPc) {
      r(4, 17, 5, 7, OUTLINE)
      r(5, 18, 3, 5, isPc ? '#c93832' : '#7a8a9e')
      r(6, 19, 1, 3, '#f0d070')
    }
  } else if (isMerchant) {
    // 右手閃亮鼓囊囊的金幣錢袋（商人一眼辨識！）
    r(23, 18, 6, 7, OUTLINE)
    r(24, 19, 4, 5, '#e8b83c')
    r(25, 19, 2, 2, '#fff09c')
    r(24, 20, 4, 1, '#9c6320') // 袋口繩
  } else if (isSpecial && isFemale) {
    // 女特殊人物手持金色星杖
    r(24, 10, 3, 15, OUTLINE)
    r(25, 12, 1, 12, '#d9ab4e')
    r(24, 9, 3, 3, '#fff09c')
  }
}

const LEGEND_KEY_TO_CHAR_ID: Record<AnySpriteKey, string> = {
  pc_male: 'hero',
  pc_female: 'hero',
  special_male: 'royal_m',
  special_female: 'royal_f',
  adult_male_merchant: 'merchant_m',
  adult_female_merchant: 'merchant_f',
  adult_male_adventurer: 'fighter_m',
  adult_female_adventurer: 'fighter_f',
  adult_male_commoner: 'commoner_m',
  adult_female_commoner: 'commoner_f',
  child_boy: 'child_m',
  child_girl: 'child_f',
}

export function npcSpriteUrl(key: AnySpriteKey, pose: HeroPose = 'idle_down'): string {
  const mapped = LEGEND_KEY_TO_CHAR_ID[key]
  if (mapped && mapped !== 'hero') {
    const hd = charSpriteUrl(mapped, pose)
    if (!hd.includes('/sprites/hero/')) return hd
  }
  const hit = spriteCache.get(key)
  if (hit) return hit
  if (typeof document === 'undefined') return ''
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIZE
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''
  drawSprite(ctx, key)
  const url = canvas.toDataURL()
  spriteCache.set(key, url)
  return url
}

/** 取得任意 NPC 對應的新版高清像素差分立繪 URL（精確區分 12 職業 × 6 身分 × 男女 ＋ 23 套職業差分與 work_1/work_2） */
export function npcCharSpriteUrl(
  rec: Pick<NpcRecord, 'id' | 'gender' | 'kind' | 'tags' | 'keeper' | 'occupation' | 'unhireable' | 'profession' | 'stallKind' | 'nobleRank' | 'stationed' | 'facilityStaff' | 'spot'> & {
    class?: string
    character?: { class?: string }
  },
  opts: { staff?: boolean; hasQuest?: boolean; outfitContext?: CharOutfitContext } = {},
  pose: HeroPose | string = 'idle_down',
): string {
  const info = classifyNpcSprite(rec, opts)
  return charSpriteUrl(info.spriteId, pose)
}

export function pcSpriteUrl(gender?: string, pose: HeroPose | string = 'idle_down', classId?: string, tags?: readonly string[]): string {
  if (!classId && !gender && !tags?.length) return heroSpriteUrl((pose as HeroPose) || 'idle_down')
  return charSpriteUrl(resolveCharSpriteId({ role: 'pc', classId, gender, tags }), pose)
}

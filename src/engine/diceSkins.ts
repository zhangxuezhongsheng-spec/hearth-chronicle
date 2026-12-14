/**
 * 3D 骰子外观定义与三槽位自定义配置。
 *
 * 新玩家初始仅拥有「老橡木」一款随身木骰，三槽默认均装备老橡木；
 * 其余 11 款典藏／工艺／经典战骰均通过成就系统逐一解锁（一成就解锁一颗）。
 * 玩家可为「武器攻击 / 技能法术 / 附加属性」三个槽位自由指定任意已解锁的骰子皮肤！
 */

import type { AttackDieStyle } from '@/engine/combat'
import type { DiceSoundMaterial } from '@/fx/combatSfx'

export type DiceSkinId =
  | 'classic_wood'
  | 'classic_crimson'
  | 'classic_obsidian'
  | 'classic_ivory'
  | 'art_plum'
  | 'art_lapis'
  | 'art_drake'
  | 'art_luna'
  | 'art_aegis'
  | 'ach_molten_amber'
  | 'ach_rosegold_enamel'
  | 'ach_prism_crystal'

export type DiceSlotLoadout = Record<AttackDieStyle, DiceSkinId>

export interface DiceSkinDef {
  id: DiceSkinId
  name: string
  subtitle: string
  tier: 'classic' | 'achievement'
  /** 若为成就限定骰子，填写对应的成就 ID */
  achievementId?: string
  description: string
  /** HUD 羊皮纸图例宝石圆点样式 */
  swatchBg: string
  swatchBorder: string
  /** HUD 羊皮纸上的骰点文字主色 */
  hudNumColor: string
  /** 对应的碰撞物理音效档位 */
  soundMaterial: DiceSoundMaterial
  /** 是否为超高清多层 3D 成就工艺 */
  isLuxury3D: boolean
}

export const DEFAULT_DICE_LOADOUT: DiceSlotLoadout = {
  crimson: 'classic_wood',
  obsidian: 'classic_wood',
  ivory: 'classic_wood',
}

export const DICE_SLOT_META: {
  slot: AttackDieStyle
  label: string
  shortLabel: string
  desc: string
  icon: string
}[] = [
  {
    slot: 'crimson',
    label: '武器攻擊骰',
    shortLabel: '武器',
    desc: '普通攻擊、武器主段傷害投擲的骰子',
    icon: '⚔',
  },
  {
    slot: 'obsidian',
    label: '技能／法術骰',
    shortLabel: '技能',
    desc: '主動戰技與法術主段傷害投擲的骰子',
    icon: '✨',
  },
  {
    slot: 'ivory',
    label: '附加屬性骰',
    shortLabel: '附傷',
    desc: '光耀、寒冰、神聖附魔等額外附傷骰子',
    icon: '💎',
  },
]

export const DICE_SKINS: readonly DiceSkinDef[] = [
  {
    id: 'classic_wood',
    name: '老橡木',
    subtitle: '初始默認・原木火烙深刻',
    tier: 'classic',
    description: '未上漆的橡木戰骰，深淺木紋與粗糙棕眼間刻入焦褐色數字，陪伴每位旅人踏出第一步。',
    swatchBg: 'repeating-linear-gradient(75deg,#82461f,#cc874d 4px,#90512d 6px)',
    swatchBorder: '#633616',
    hudNumColor: '#572807',
    soundMaterial: 'wood',
    isLuxury3D: true,
  },
  {
    id: 'classic_ivory',
    name: '月白聖玉',
    subtitle: '成就解鎖・秘銀鎏金玉',
    tier: 'achievement',
    achievementId: 'ach_first_steps',
    description: '純淨珍珠瓷白玉底配冷秘銀青藍雙框與香檳金細線，清貴脫俗。',
    swatchBg: 'radial-gradient(circle at 35% 30%, #ffffff, #d5e0ee 80%)',
    swatchBorder: '#597296',
    hudNumColor: '#294e7a',
    soundMaterial: 'ivory',
    isLuxury3D: false,
  },
  {
    id: 'classic_crimson',
    name: '緋紅鎏金',
    subtitle: '成就解鎖・紅寶石血釉',
    tier: 'achievement',
    achievementId: 'ach_golden_pouch',
    description: '深邃紅寶石血釉基底配雙層暖金戰紋鑲邊與四角金釘，經典沉穩的酒館戰骰。',
    swatchBg: 'radial-gradient(circle at 35% 30%, #e03c46, #7a0f18 75%)',
    swatchBorder: '#d49b3e',
    hudNumColor: '#a61c24',
    soundMaterial: 'crimson',
    isLuxury3D: false,
  },
  {
    id: 'classic_obsidian',
    name: '黑曜鎏金',
    subtitle: '成就解鎖・黑曜石鑲金',
    tier: 'achievement',
    achievementId: 'ach_guild_renown',
    description: '玄黑曜石面精刻十字星芒金紋與古金點數，散發深沉神秘的奧術氣息。',
    swatchBg: 'radial-gradient(circle at 35% 30%, #3a3028, #0c0907 75%)',
    swatchBorder: '#d8a547',
    hudNumColor: '#1f140c',
    soundMaterial: 'obsidian',
    isLuxury3D: false,
  },
  {
    id: 'ach_molten_amber',
    name: '烈焰琥珀',
    subtitle: '成就限定・流金熔焰樹脂',
    tier: 'achievement',
    achievementId: 'ach_first_victory',
    description: '手磨圓潤半透明寶石紅—琥珀橙樹脂，內蘊 3D 立體熔焰流雲與百顆極細金砂微閃，嵌香檳金襯線數字。',
    swatchBg: 'radial-gradient(circle at 32% 28%, #ffcf4d, #e84b0c 52%, #8e1106 90%)',
    swatchBorder: '#f0be64',
    hudNumColor: '#c23108',
    soundMaterial: 'amber_resin',
    isLuxury3D: true,
  },
  {
    id: 'ach_rosegold_enamel',
    name: '玫瑰金寶藍琺瑯',
    subtitle: '成就限定・立體雕花珠寶金屬',
    tier: 'achievement',
    achievementId: 'ach_arcane_weaver',
    description: '真 3D 實體鏡面玫瑰金鏤空雕花骨架、尖角放射肋與圓環徽章，內填克萊因寶藍大理石流雲釉面琺瑯。',
    swatchBg: 'radial-gradient(circle at 35% 30%, #3d74ff, #0b2488 78%)',
    swatchBorder: '#f0a280',
    hudNumColor: '#12369c',
    soundMaterial: 'rosegold_metal',
    isLuxury3D: true,
  },
  {
    id: 'ach_prism_crystal',
    name: '幻彩棱鏡水晶',
    subtitle: '成就限定・實心珠母金刻',
    tier: 'achievement',
    achievementId: 'ach_fate_prism',
    description: '實心珠母白底流轉淡粉與湖青柔光，圓潤磨邊配纖金細框，深刻手繪襯線金字。',
    swatchBg: 'conic-gradient(from 40deg, #b8f6ff, #ffc2ef, #fff3a6, #b7ffd8, #d2bcff, #b8f6ff)',
    swatchBorder: '#d4a346',
    hudNumColor: '#8f5c10',
    soundMaterial: 'prism_crystal',
    isLuxury3D: true,
  },
  {
    id: 'art_plum',
    name: '朱漆寒梅',
    subtitle: '成就限定・朱漆墨枝與白梅嵌花',
    tier: 'achievement',
    achievementId: 'ach_plum_blossom',
    description: '潮汐墨字，白梅綴於黑枝，花心點金。',
    swatchBg: 'radial-gradient(circle at 30% 28%, #e42948, #7d071e 81%)',
    swatchBorder: '#e42948',
    hudNumColor: '#7d071e',
    soundMaterial: 'crimson',
    isLuxury3D: true,
  },
  {
    id: 'art_lapis',
    name: '青金月桂',
    subtitle: '成就限定・天然青金石與黃鐵礦',
    tier: 'achievement',
    achievementId: 'ach_lapis_laurel',
    description: '金砂散落在青金石紋間，月桂環抱晨星。',
    swatchBg: 'radial-gradient(circle at 30% 28%, #2962d4, #0a2163 81%)',
    swatchBorder: '#2962d4',
    hudNumColor: '#0a2163',
    soundMaterial: 'obsidian',
    isLuxury3D: true,
  },
  {
    id: 'art_drake',
    name: '龍焰星河',
    subtitle: '成就限定・靛藍與赤霞星雲',
    tier: 'achievement',
    achievementId: 'ach_drake_starfall',
    description: '赤霞向靛藍過渡，金龍守護荊棘刻字。',
    swatchBg: 'radial-gradient(circle at 30% 28%, #168af0, #cb301f 81%)',
    swatchBorder: '#168af0',
    hudNumColor: '#cb301f',
    soundMaterial: 'prism_crystal',
    isLuxury3D: true,
  },
  {
    id: 'art_luna',
    name: '紫夜月貓',
    subtitle: '成就限定・紫晶銀砂與新月',
    tier: 'achievement',
    achievementId: 'ach_luna_whisper',
    description: '銀色小貓棲於月牙，星芒銀字嵌入紫晶。',
    swatchBg: 'radial-gradient(circle at 30% 28%, #ae89ed, #321d61 81%)',
    swatchBorder: '#ae89ed',
    hudNumColor: '#321d61',
    soundMaterial: 'prism_crystal',
    isLuxury3D: true,
  },
  {
    id: 'art_aegis',
    name: '虹晶守誓',
    subtitle: '成就限定・湖藍晶心與赤翠晶邊',
    tier: 'achievement',
    achievementId: 'ach_aegis_oath',
    description: '金色劍盾印記，湖藍晶心映出赤紅與翠綠。',
    swatchBg: 'radial-gradient(circle at 30% 28%, #02bbff, #bb330a 81%)',
    swatchBorder: '#02bbff',
    hudNumColor: '#bb330a',
    soundMaterial: 'prism_crystal',
    isLuxury3D: true,
  },
]

export const DICE_SKIN_MAP: Record<DiceSkinId, DiceSkinDef> = Object.fromEntries(
  DICE_SKINS.map((s) => [s.id, s]),
) as Record<DiceSkinId, DiceSkinDef>

export function isValidDiceSkinId(v: unknown): v is DiceSkinId {
  return typeof v === 'string' && v in DICE_SKIN_MAP
}

export function getDiceSkinDef(id: DiceSkinId | undefined | null): DiceSkinDef {
  if (id && id in DICE_SKIN_MAP) return DICE_SKIN_MAP[id]
  return DICE_SKIN_MAP.classic_wood
}

/** 将默认经典槽位转为对应的默认初始皮肤 ID（老橡木） */
export function defaultSkinForSlot(slot: AttackDieStyle): DiceSkinId {
  return DEFAULT_DICE_LOADOUT[slot]
}

// 冒險者公會 3D 委託公告欄與爵位聲望聯動的元資料模組：
// - 五大委託獎勵分類與紙張染色／蠟封配色體系（王國聲望、公會功績、重金懸賞、民生補給、秘境懸賞）
// - 七階（F～S）怪物剪影難度圖標系統（SVG Path 與 Canvas 2D 貝茲曲線蓋章雙用）
// - 委託分類推導（相容舊存檔）、國家聲望／重金加碼／功績加成／民生補給獎勵計算與展示晶片彙總

import { canonicalReputationFaction, findLocation, geography, itemDef } from './data'
import { isExam } from './guild'
import { RANK_ORDER } from './materialQuests'
import type { GameState, GuildRank, Quest } from './types'
import { isWorldBossQuest } from './worldBoss'

export type QuestRewardCategory =
  | 'realm_reputation'
  | 'guild_merit'
  | 'bounty_gold'
  | 'supply_craft'
  | 'special_curio'

export interface QuestCategoryStyle {
  id: QuestRewardCategory
  label: string
  shortLabel: string
  icon: string
  paperTint: string
  borderHex: string
  waxHex: string
  inkHex: string
  badgeBg: string
  desc: string
}

export const QUEST_CATEGORY_STYLE: Record<QuestRewardCategory, QuestCategoryStyle> = {
  realm_reputation: {
    id: 'realm_reputation',
    label: '王國聲望',
    shortLabel: '聲望',
    icon: '👑',
    paperTint: '#d8e4f2',
    borderHex: '#1e4b8f',
    waxHex: '#1d4ed8',
    inkHex: '#102447',
    badgeBg: '#1e3a8a',
    desc: '國家與地方勢力嘉獎委託，交付可獲得豐厚國家聲望，乃晉升爵位之核心途徑。',
  },
  guild_merit: {
    id: 'guild_merit',
    label: '公會功績',
    shortLabel: '功績',
    icon: '🏆',
    paperTint: '#f6ddd6',
    borderHex: '#9b2226',
    waxHex: '#b91c1c',
    inkHex: '#3f1111',
    badgeBg: '#991b1b',
    desc: '晉升考核與高危清剿委託，交付額外嘉獎公會功績，助冒險者加速晉階。',
  },
  bounty_gold: {
    id: 'bounty_gold',
    label: '重金懸賞',
    shortLabel: '重金',
    icon: '💰',
    paperTint: '#f5e4bc',
    borderHex: '#a16207',
    waxHex: '#ca8a04',
    inkHex: '#3b2407',
    badgeBg: '#854d0e',
    desc: '商行與豪族重金加碼的緊急懸賞，交付時額外發放 +35% 賞金。',
  },
  supply_craft: {
    id: 'supply_craft',
    label: '民生補給',
    shortLabel: '補給',
    icon: '🌿',
    paperTint: '#dcead7',
    borderHex: '#2f6b3c',
    waxHex: '#15803d',
    inkHex: '#16331c',
    badgeBg: '#166534',
    desc: '採集、物資調度與城鎮民生差事，除常規報酬外另附贈實用行旅補給品。',
  },
  special_curio: {
    id: 'special_curio',
    label: '秘境懸賞',
    shortLabel: '秘境',
    icon: '🌙',
    paperTint: '#e6dbf2',
    borderHex: '#6b21a8',
    waxHex: '#7e22ce',
    inkHex: '#2e104d',
    badgeBg: '#581c87',
    desc: '針對世界 Boss、歷史裂隙與秘境奇物的特級懸賞，交付兼得高額國家聲望與殊榮。',
  },
}

// ---- 七階（F～S）怪物輪廓剪影系統（viewBox="0 0 64 64"）----
// 每個外輪廓順時針繪製，眼部／鏤空細節逆時針繪製，確保 SVG nonzero 與 Canvas evenodd 皆能呈現俐落印章效果。

type PathCmd =
  | ['M', number, number]
  | ['L', number, number]
  | ['Q', number, number, number, number]
  | ['C', number, number, number, number, number, number]
  | ['Z']

function cmdsToSvgPath(cmds: readonly PathCmd[]): string {
  return cmds
    .map((c) => {
      if (c[0] === 'Z') return 'Z'
      if (c[0] === 'M' || c[0] === 'L') return `${c[0]}${c[1]} ${c[2]}`
      if (c[0] === 'Q') return `Q${c[1]} ${c[2]} ${c[3]} ${c[4]}`
      return `C${c[1]} ${c[2]} ${c[3]} ${c[4]} ${c[5]} ${c[6]}`
    })
    .join(' ')
}

function makeCanvasDrawer(cmds: readonly PathCmd[]) {
  return (ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, color: string): void => {
    if (size <= 0) return
    ctx.save()
    ctx.translate(cx - size / 2, cy - size / 2)
    ctx.scale(size / 64, size / 64)
    ctx.fillStyle = color
    ctx.beginPath()
    for (const c of cmds) {
      if (c[0] === 'M') ctx.moveTo(c[1], c[2])
      else if (c[0] === 'L') ctx.lineTo(c[1], c[2])
      else if (c[0] === 'Q') ctx.quadraticCurveTo(c[1], c[2], c[3], c[4])
      else if (c[0] === 'C') ctx.bezierCurveTo(c[1], c[2], c[3], c[4], c[5], c[6])
      else ctx.closePath()
    }
    ctx.fill('evenodd')
    ctx.restore()
  }
}

/** F 階：軟泥史萊姆（飽滿水滴果凍身軀 + 飛濺小滴 + 圓眼與左額反光月牙） */
const SLIME_CMDS: readonly PathCmd[] = [
  // 主體（順時針）
  ['M', 32, 11],
  ['C', 37, 15, 42, 22, 47, 29],
  ['C', 53, 37, 57, 43, 56, 49],
  ['C', 55, 54, 48, 56, 40, 55.5],
  ['C', 35, 55, 29, 55, 24, 55.5],
  ['C', 16, 56, 9, 54, 8, 49],
  ['C', 7, 43, 11, 37, 17, 29],
  ['C', 22, 22, 27, 15, 32, 11],
  ['Z'],
  // 右上飛濺黏液滴（順時針）
  ['M', 51, 14.5],
  ['C', 53.6, 17, 55, 19.6, 54, 22.2],
  ['C', 53, 24.4, 49, 24.4, 48, 22.2],
  ['C', 47, 19.6, 48.4, 17, 51, 14.5],
  ['Z'],
  // 左上飛濺小滴（順時針）
  ['M', 13, 21],
  ['C', 15, 21, 16.2, 22.8, 15.6, 24.6],
  ['C', 15, 26.2, 11, 26.2, 10.4, 24.6],
  ['C', 9.8, 22.8, 11, 21, 13, 21],
  ['Z'],
  // 額際反光月牙鏤空（逆時針）
  ['M', 25.5, 24.5],
  ['C', 21.4, 27.6, 18.6, 31.8, 18, 35.6],
  ['C', 19.8, 35, 21.8, 32, 23.4, 29.4],
  ['C', 24.8, 27.2, 26.2, 25.8, 27.2, 25],
  ['C', 26.6, 24.3, 26, 24.2, 25.5, 24.5],
  ['Z'],
  // 左眼鏤空（逆時針）
  ['M', 24, 37.2],
  ['C', 21.9, 37.2, 20.8, 38.9, 20.8, 41],
  ['C', 20.8, 43.1, 21.9, 44.8, 24, 44.8],
  ['C', 26.1, 44.8, 27.2, 43.1, 27.2, 41],
  ['C', 27.2, 38.9, 26.1, 37.2, 24, 37.2],
  ['Z'],
  // 右眼鏤空（逆時針）
  ['M', 40, 37.2],
  ['C', 37.9, 37.2, 36.8, 38.9, 36.8, 41],
  ['C', 36.8, 43.1, 37.9, 44.8, 40, 44.8],
  ['C', 42.1, 44.8, 43.2, 43.1, 43.2, 41],
  ['C', 43.2, 38.9, 42.1, 37.2, 40, 37.2],
  ['Z'],
]

/** E 階：尖耳哥布林（超長缺口尖耳 + 銳利下巴 + 佝僂領肩 + 斜目與獠牙獰笑） */
const GOBLIN_CMDS: readonly PathCmd[] = [
  // 頭部與長尖耳（順時針）
  ['M', 32, 11],
  ['C', 39, 11, 44, 15, 46, 21],
  ['L', 61, 16.5],
  ['L', 55, 23.5],
  ['L', 59, 26.5],
  ['L', 46, 30.5],
  ['C', 45.2, 37.5, 41, 43.5, 32, 48.5],
  ['C', 23, 43.5, 18.8, 37.5, 18, 30.5],
  ['L', 5, 26.5],
  ['L', 9, 23.5],
  ['L', 3, 16.5],
  ['L', 18, 21],
  ['C', 20, 15, 25, 11, 32, 11],
  ['Z'],
  // 佝僂斗篷領肩（順時針，在下巴下方留出俐落分隔線）
  ['M', 22, 46.5],
  ['C', 26, 49.5, 29, 51, 32, 51.5],
  ['C', 35, 51, 38, 49.5, 42, 46.5],
  ['C', 48, 48.5, 51.5, 52, 53, 57.5],
  ['L', 11, 57.5],
  ['C', 12.5, 52, 16, 48.5, 22, 46.5],
  ['Z'],
  // 左斜眼鏤空（逆時針）
  ['M', 21, 25.5],
  ['L', 22.8, 30.8],
  ['L', 29.5, 32],
  ['L', 28.4, 27.8],
  ['Z'],
  // 右斜眼鏤空（逆時針）
  ['M', 43, 25.5],
  ['L', 35.6, 27.8],
  ['L', 34.5, 32],
  ['L', 41.2, 30.8],
  ['Z'],
  // 獠牙獰笑鏤空（逆時針）
  ['M', 23.5, 37.5],
  ['L', 26.2, 41.8],
  ['L', 28.5, 39.2],
  ['L', 32, 42.2],
  ['L', 35.5, 39.2],
  ['L', 37.8, 41.8],
  ['L', 40.5, 37.5],
  ['L', 35.5, 38.8],
  ['L', 32, 37.8],
  ['L', 28.5, 38.8],
  ['Z'],
]

/** D 階：荒原嚎狼（仰首長嚎側影 + 雙直立狼耳 + 張口獠牙 + 粗獷鬃毛） */
const WOLF_CMDS: readonly PathCmd[] = [
  // 狼頭與頸鬃主體（順時針）
  ['M', 19, 8],
  ['L', 25, 16],
  ['L', 30, 6],
  ['L', 35, 17],
  ['L', 54, 12],
  ['C', 57, 12, 58.2, 15, 55.2, 18],
  ['L', 47, 21],
  ['L', 45.2, 24.2],
  ['L', 43.2, 21.8],
  ['L', 38.5, 24.8],
  ['L', 51.5, 26],
  ['L', 52.5, 28.8],
  ['L', 47.5, 32],
  ['L', 40, 34.2],
  ['L', 44.5, 39],
  ['L', 38.5, 41.5],
  ['L', 45.5, 48],
  ['L', 41.5, 51],
  ['L', 47, 57],
  ['L', 11, 57],
  ['L', 14.5, 50],
  ['L', 9, 47.5],
  ['L', 15, 41],
  ['L', 10, 38],
  ['L', 16, 30],
  ['L', 13, 24],
  ['L', 18, 19.5],
  ['Z'],
  // 銳利狼眼鏤空（逆時針）
  ['M', 34, 18.8],
  ['L', 31.2, 22.8],
  ['L', 38.2, 22.4],
  ['L', 40.2, 19.2],
  ['Z'],
  // 前耳內廓鏤空（逆時針）
  ['M', 29.2, 10.2],
  ['L', 26.8, 15.8],
  ['L', 30.8, 15.8],
  ['Z'],
]

/** C 階：雙斧獸人（魁梧肩甲 + 雙手高舉對稱月牙戰斧 + 獸人獠牙怒吼） */
const ORC_CMDS: readonly PathCmd[] = [
  // 獸人與雙斧完整剪影（順時針）
  ['M', 32, 8.5],
  ['L', 35, 12.5],
  ['C', 39.2, 13.2, 41.2, 16, 41, 20],
  ['L', 40, 25.5],
  ['L', 45.5, 28],
  ['L', 49.5, 25],
  ['L', 49, 17.5],
  ['L', 52.2, 10.5],
  ['L', 56.5, 9.5],
  ['C', 63, 16, 63, 28.5, 55.8, 35],
  ['L', 51, 31],
  ['L', 51, 38.5],
  ['L', 48, 38.5],
  ['L', 48, 31.8],
  ['L', 44.5, 36],
  ['L', 45, 44],
  ['L', 43.5, 57],
  ['L', 35, 57],
  ['L', 32, 52.5],
  ['L', 29, 57],
  ['L', 20.5, 57],
  ['L', 19, 44],
  ['L', 19.5, 36],
  ['L', 16, 31.8],
  ['L', 16, 38.5],
  ['L', 13, 38.5],
  ['L', 13, 31],
  ['L', 8.2, 35],
  ['C', 1, 28.5, 1, 16, 7.5, 9.5],
  ['L', 11.8, 10.5],
  ['L', 15, 17.5],
  ['L', 14.5, 25],
  ['L', 18.5, 28],
  ['L', 24, 25.5],
  ['L', 23, 20],
  ['C', 22.8, 16, 24.8, 13.2, 29, 12.5],
  ['Z'],
  // 左怒眼鏤空（逆時針）
  ['M', 25.2, 18.2],
  ['L', 26, 21.2],
  ['L', 30.2, 21.8],
  ['L', 29.8, 18.8],
  ['Z'],
  // 右怒眼鏤空（逆時針）
  ['M', 38.8, 18.2],
  ['L', 34.2, 18.8],
  ['L', 33.8, 21.8],
  ['L', 38, 21.2],
  ['Z'],
  // 雙獠牙吼口鏤空（逆時針）
  ['M', 26, 24.2],
  ['L', 27.6, 28.2],
  ['L', 29.2, 25.6],
  ['L', 32, 28.6],
  ['L', 34.8, 25.6],
  ['L', 36.4, 28.2],
  ['L', 38, 24.2],
  ['L', 35.2, 25.2],
  ['L', 32, 24.4],
  ['L', 28.8, 25.2],
  ['Z'],
]

/** B 階：翼魔石像鬼（展開巨大蝙蝠翼 + 雙惡魔角 + 蹲踞利爪 + 倒鉤魔尾） */
const GARGOYLE_CMDS: readonly PathCmd[] = [
  // 石像鬼主體與展開蝠翼（順時針）
  ['M', 32, 15],
  ['L', 37.5, 7.5],
  ['L', 38, 16.5],
  ['L', 37, 22],
  ['C', 42, 14.5, 48, 8.5, 53, 6.5],
  ['L', 54, 11],
  ['L', 61.5, 17],
  ['C', 59.5, 24.5, 57, 30.5, 54, 35.5],
  ['Q', 49, 30, 45, 36],
  ['Q', 41, 31, 38, 37.5],
  ['L', 39.2, 43.8],
  // 倒鉤魔尾向右揚起
  ['C', 45.2, 44.8, 50.2, 43.8, 54.2, 39.8],
  ['L', 52.2, 37.8],
  ['L', 59.5, 38.8],
  ['L', 55.2, 45.2],
  ['L', 54.6, 42.6],
  ['C', 50.2, 47.2, 45, 48.2, 40, 47.2],
  ['L', 43, 52.2],
  ['L', 41, 57.2],
  ['L', 34.2, 57.2],
  ['L', 32, 51],
  ['L', 29.8, 57.2],
  ['L', 23, 57.2],
  ['L', 21, 52.2],
  ['L', 24.8, 43.8],
  ['L', 26, 37.5],
  ['Q', 23, 31, 19, 36],
  ['Q', 15, 30, 10, 35.5],
  ['C', 7, 30.5, 4.5, 24.5, 2.5, 17],
  ['L', 10, 11],
  ['L', 11, 6.5],
  ['C', 16, 8.5, 22, 14.5, 27, 22],
  ['L', 26, 16.5],
  ['L', 26.5, 7.5],
  ['Z'],
  // 左目鏤空（逆時針）
  ['M', 27.4, 19],
  ['L', 28.4, 21.8],
  ['L', 31.2, 21.8],
  ['L', 30.8, 19.4],
  ['Z'],
  // 右目鏤空（逆時針）
  ['M', 36.6, 19],
  ['L', 33.2, 19.4],
  ['L', 32.8, 21.8],
  ['L', 35.6, 21.8],
  ['Z'],
]

/** A 階：深淵角魔（沖天彎曲大魔角 + 冠棘 + 額心菱印 + 尖刺魔鎧披肩） */
const ABYSS_DEMON_CMDS: readonly PathCmd[] = [
  // 角魔領主胸像主體（順時針）
  ['M', 32, 9.5],
  ['L', 35.5, 15],
  ['L', 39, 8.5],
  ['L', 41, 16],
  ['C', 46.2, 14, 50.2, 9.8, 50.5, 3.8],
  ['C', 58.2, 9.2, 61.5, 19.2, 55.2, 28],
  ['C', 51.2, 33.2, 46.2, 34, 43, 32],
  ['L', 44.2, 36.2],
  ['L', 40, 42.5],
  ['L', 48, 45.2],
  ['L', 56, 42],
  ['L', 53, 50.2],
  ['L', 57, 57.5],
  ['L', 42, 57.5],
  ['L', 37, 51],
  ['L', 32, 58.2],
  ['L', 27, 51],
  ['L', 22, 57.5],
  ['L', 7, 57.5],
  ['L', 11, 50.2],
  ['L', 8, 42],
  ['L', 16, 45.2],
  ['L', 24, 42.5],
  ['L', 19.8, 36.2],
  ['L', 21, 32],
  ['C', 17.8, 34, 12.8, 33.2, 8.8, 28],
  ['C', 2.5, 19.2, 5.8, 9.2, 13.5, 3.8],
  ['C', 13.8, 9.8, 17.8, 14, 23, 16],
  ['L', 25, 8.5],
  ['L', 28.5, 15],
  ['Z'],
  // 額心深淵第三眼菱印鏤空（逆時針）
  ['M', 32, 18.2],
  ['L', 29.4, 22.8],
  ['L', 32, 27.2],
  ['L', 34.6, 22.8],
  ['Z'],
  // 左目鏤空（逆時針）
  ['M', 22.8, 28],
  ['L', 25, 32.6],
  ['L', 30.6, 33.2],
  ['L', 29.6, 29.6],
  ['Z'],
  // 右目鏤空（逆時針）
  ['M', 41.2, 28],
  ['L', 34.4, 29.6],
  ['L', 33.4, 33.2],
  ['L', 39, 32.6],
  ['Z'],
  // 獠牙裂口鏤空（逆時針）
  ['M', 26.8, 38.4],
  ['L', 29.4, 41.8],
  ['L', 32, 39.6],
  ['L', 34.6, 41.8],
  ['L', 37.2, 38.4],
  ['L', 32, 39.2],
  ['Z'],
]

/** S 階：災厄古龍（展翼遮天古龍紋章 + 雙角咆哮龍首 + 鋸齒巨翼 + 盤捲倒鉤龍尾） */
const ANCIENT_DRAGON_CMDS: readonly PathCmd[] = [
  // 古龍全展翼主體（順時針）
  ['M', 22.5, 5],
  ['L', 28, 10],
  ['L', 27.5, 4],
  ['L', 32.5, 9],
  ['L', 42.5, 10],
  ['L', 41.2, 13.2],
  ['L', 35.5, 14],
  ['L', 41.5, 16.2],
  ['L', 38.2, 18.4],
  ['L', 33.2, 17.4],
  ['C', 33.2, 21, 35.2, 23.2, 38, 25],
  // 右巨翼
  ['C', 42, 19, 47.5, 12, 53.5, 6.8],
  ['L', 54.2, 11.8],
  ['L', 62, 17],
  ['C', 60.5, 25, 58, 32.2, 54, 38.2],
  ['Q', 49, 32.2, 46, 38.2],
  ['Q', 42, 33.2, 38, 38],
  // 右爪與盤捲倒鉤龍尾
  ['C', 39.2, 42, 42, 45.2, 44, 49.2],
  ['L', 41, 51.2],
  ['L', 39, 48.2],
  ['L', 37, 51.2],
  ['L', 35.2, 47.4],
  ['L', 36, 51.2],
  ['C', 42, 54.2, 49, 53.2, 54, 49],
  ['L', 52, 47],
  ['L', 60.2, 47.2],
  ['L', 56.2, 54.2],
  ['L', 55, 51.6],
  ['C', 49, 57.2, 40, 60.2, 31, 58.2],
  ['C', 25, 57, 22, 54, 24.2, 49],
  // 左爪
  ['L', 21.2, 51.2],
  ['L', 19.2, 48.2],
  ['L', 17.2, 51.2],
  ['L', 15.2, 49.2],
  ['C', 17.2, 45.2, 21.2, 42, 24.2, 38],
  // 左巨翼
  ['Q', 20.2, 33.2, 16.2, 38.2],
  ['Q', 13.2, 32.2, 8.2, 38.2],
  ['C', 4.2, 32.2, 2.2, 25, 2, 17],
  ['L', 9.8, 11.8],
  ['L', 10.5, 6.8],
  ['C', 16.5, 12, 22, 19, 26, 25],
  // 背棘 S 頸回龍角
  ['C', 24, 21, 23, 17, 25.2, 14],
  ['L', 22.2, 12],
  ['L', 26, 10.2],
  ['Z'],
  // 龍目鏤空（逆時針）
  ['M', 33, 10.4],
  ['L', 32, 12.5],
  ['L', 35.6, 12.2],
  ['Z'],
  // 左翼骨縫鏤空（逆時針）
  ['M', 14, 15.2],
  ['L', 12, 24.2],
  ['L', 16.2, 22],
  ['Z'],
  // 右翼骨縫鏤空（逆時針）
  ['M', 50, 15.2],
  ['L', 47.8, 22],
  ['L', 52, 24.2],
  ['Z'],
]

export interface MonsterRankMeta {
  rank: GuildRank
  monsterName: string
  stars: number
  dangerLabel: string
  inkColor: string
  svgPath: string
  drawCanvasSilhouette: (
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    size: number,
    color: string,
  ) => void
}

export const MONSTER_RANK_META: Record<GuildRank, MonsterRankMeta> = {
  F: {
    rank: 'F',
    monsterName: '軟泥史萊姆',
    stars: 1,
    dangerLabel: '微危',
    inkColor: '#2d6a4f',
    svgPath: cmdsToSvgPath(SLIME_CMDS),
    drawCanvasSilhouette: makeCanvasDrawer(SLIME_CMDS),
  },
  E: {
    rank: 'E',
    monsterName: '尖耳哥布林',
    stars: 2,
    dangerLabel: '低危',
    inkColor: '#4d6b2a',
    svgPath: cmdsToSvgPath(GOBLIN_CMDS),
    drawCanvasSilhouette: makeCanvasDrawer(GOBLIN_CMDS),
  },
  D: {
    rank: 'D',
    monsterName: '荒原嚎狼',
    stars: 3,
    dangerLabel: '常規',
    inkColor: '#5c4b3b',
    svgPath: cmdsToSvgPath(WOLF_CMDS),
    drawCanvasSilhouette: makeCanvasDrawer(WOLF_CMDS),
  },
  C: {
    rank: 'C',
    monsterName: '雙斧獸人',
    stars: 4,
    dangerLabel: '中危',
    inkColor: '#8c3b1c',
    svgPath: cmdsToSvgPath(ORC_CMDS),
    drawCanvasSilhouette: makeCanvasDrawer(ORC_CMDS),
  },
  B: {
    rank: 'B',
    monsterName: '翼魔石像鬼',
    stars: 5,
    dangerLabel: '高危',
    inkColor: '#4c3a6e',
    svgPath: cmdsToSvgPath(GARGOYLE_CMDS),
    drawCanvasSilhouette: makeCanvasDrawer(GARGOYLE_CMDS),
  },
  A: {
    rank: 'A',
    monsterName: '深淵角魔',
    stars: 6,
    dangerLabel: '極危',
    inkColor: '#9b1c1c',
    svgPath: cmdsToSvgPath(ABYSS_DEMON_CMDS),
    drawCanvasSilhouette: makeCanvasDrawer(ABYSS_DEMON_CMDS),
  },
  S: {
    rank: 'S',
    monsterName: '災厄古龍',
    stars: 7,
    dangerLabel: '傳奇',
    inkColor: '#6b1038',
    svgPath: cmdsToSvgPath(ANCIENT_DRAGON_CMDS),
    drawCanvasSilhouette: makeCanvasDrawer(ANCIENT_DRAGON_CMDS),
  },
}

// ---- 委託分類推導與加成規則 ----

/** 穩定雜湊（FNV-1a 32-bit）：相同委託 id 永遠推導出一致分類，相容舊存檔且不消耗 RNG */
function hashQuestId(id: string): number {
  let h = 2166136261 >>> 0
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  return h
}

function giverFactionId(q: Pick<Quest, 'giver'>): string | null {
  const loc = findLocation(q.giver)
  return loc?.faction || null
}

function isValidCategory(v: unknown): v is QuestRewardCategory {
  return typeof v === 'string' && Object.hasOwn(QUEST_CATEGORY_STYLE, v)
}

function inferQuestCategory(q: Quest): QuestRewardCategory {
  if (isValidCategory(q.rewardCategory)) return q.rewardCategory
  if (isWorldBossQuest(q) || q.target === 'history_rift') return 'special_curio'
  if (isExam(q)) return 'guild_merit'

  const hasFaction = !!giverFactionId(q)
  const bucket = hashQuestId(q.id) % 100

  // 層主討伐／高階層主掉落：以國家聲望、公會功績、秘境懸賞為主
  if (q.kind === 'boss_hunt') {
    if (bucket < 15 && (q.rank === 'A' || q.rank === 'S')) return 'special_curio'
    if (hasFaction && bucket < 52) return 'realm_reputation'
    return 'guild_merit'
  }
  if (q.kind === 'drop_boss') {
    if (bucket < 30) return 'special_curio'
    if (hasFaction && bucket < 65) return 'realm_reputation'
    if (bucket < 85) return 'guild_merit'
    return 'bounty_gold'
  }

  // 清剿與討伐：優先 王國聲望 / 公會功績 / 重金懸賞
  if (q.kind === 'clear_dungeon' || q.kind === 'hunt' || q.kind === 'pest') {
    if (hasFaction) {
      if (bucket < 38) return 'realm_reputation'
      if (bucket < 72) return 'guild_merit'
      return 'bounty_gold'
    }
    return bucket < 55 ? 'guild_merit' : 'bounty_gold'
  }

  // 城鎮與近郊基礎採集：優先 民生補給 / 王國聲望
  if (q.kind === 'gather' || q.kind === 'gather_wild') {
    if (hasFaction && bucket < 30) return 'realm_reputation'
    return 'supply_craft'
  }

  // 其餘材料收集委託（地下城採集、怪物掉落）：優先 民生補給 / 重金懸賞
  if (q.kind === 'gather_dungeon' || q.kind === 'drop_wild' || q.kind === 'drop_dungeon') {
    if (bucket < 42) return 'supply_craft'
    if (bucket < 76) return 'bounty_gold'
    return hasFaction ? 'realm_reputation' : 'guild_merit'
  }

  // 巡邏差事：城鎮治安，優先 王國聲望 / 公會功績 / 民生補給
  if (q.kind === 'patrol') {
    if (hasFaction) {
      if (bucket < 48) return 'realm_reputation'
      if (bucket < 74) return 'guild_merit'
      return 'supply_craft'
    }
    return bucket < 52 ? 'guild_merit' : 'supply_craft'
  }

  // 送貨與尋物差事：民生補給 / 重金懸賞 / 王國聲望
  if (q.kind === 'delivery') {
    if (bucket < 45) return 'supply_craft'
    if (bucket < 80) return 'bounty_gold'
    return hasFaction ? 'realm_reputation' : 'supply_craft'
  }
  // search 等其他類型
  if (hasFaction && bucket < 34) return 'realm_reputation'
  if (bucket < 68) return 'bounty_gold'
  return 'supply_craft'
}

export function resolveQuestCategory(_state: GameState, q: Quest): QuestRewardCategory {
  return inferQuestCategory(q)
}

const REALM_REP_BY_RANK: Record<GuildRank, number> = {
  F: 4,
  E: 6,
  D: 9,
  C: 12,
  B: 16,
  A: 20,
  S: 28,
}

const SPECIAL_REP_BY_RANK: Record<GuildRank, number> = {
  F: 3,
  E: 5,
  D: 8,
  C: 11,
  B: 15,
  A: 19,
  S: 24,
}

export function questRealmReputationBonus(
  state: GameState,
  q: Quest,
): { faction: string; factionName: string; amount: number } | null {
  const faction = giverFactionId(q)
  if (!faction) return null
  const category = resolveQuestCategory(state, q)
  let amount = 0
  if (category === 'realm_reputation') {
    amount = REALM_REP_BY_RANK[q.rank] ?? 4
  } else if (category === 'special_curio') {
    amount = SPECIAL_REP_BY_RANK[q.rank] ?? 3
  } else {
    return null
  }
  const canonFaction = canonicalReputationFaction(faction) ?? faction
  const fName = geography.factions.find((f) => f.id === canonFaction)?.name ?? canonFaction
  return { faction: canonFaction, factionName: fName, amount }
}

export function questExtraGoldBonus(q: Quest, basePay: number): number {
  if (inferQuestCategory(q) !== 'bounty_gold') return 0
  return Math.max(8, Math.round(basePay * 0.35))
}

export function questExtraMeritBonus(q: Quest): number {
  if (inferQuestCategory(q) !== 'guild_merit' || isExam(q)) return 0
  const idx = RANK_ORDER.indexOf(q.rank)
  return Math.max(2, (idx >= 0 ? idx : 0) * 2 + 2)
}

/** 各階民生補給附贈候選清單（全為 data/rules/items.json 真實存在且不與採集原材衝突的實用補給品） */
const SUPPLY_CANDIDATES_BY_RANK: Record<GuildRank, readonly string[]> = {
  F: ['乾糧', '止血繃帶'],
  E: ['止血繃帶', '解毒劑', '乾糧'],
  D: ['微弱治療藥劑', '聖水', '解毒劑'],
  C: ['微弱治療藥劑', '微弱法力恢復藥劑', '護盾藥劑'],
  B: ['治療藥劑', '法力恢復藥劑', '萬用解藥'],
  A: ['治療藥劑', '萬用解藥', '護盾藥劑'],
  S: ['高等治療藥劑', '復甦藥劑', '治療藥劑'],
}

const SUPPLY_FALLBACKS: readonly string[] = ['止血繃帶', '乾糧', '微弱治療藥劑', '治療藥劑']

export function questSupplyBonusItem(
  state: GameState,
  q: Quest,
): { name: string; qty: number } | null {
  if (resolveQuestCategory(state, q) !== 'supply_craft') return null
  const tierList = SUPPLY_CANDIDATES_BY_RANK[q.rank] ?? SUPPLY_CANDIDATES_BY_RANK.F
  const validTier = tierList.filter((name) => name !== q.item && !!itemDef(name))
  if (validTier.length > 0) {
    const picked = validTier[hashQuestId(q.id) % validTier.length]!
    return { name: picked, qty: 1 }
  }
  for (const name of SUPPLY_FALLBACKS) {
    if (name !== q.item && itemDef(name)) return { name, qty: 1 }
  }
  return null
}

export function questBonusSummary(
  state: GameState,
  q: Quest,
): { category: QuestRewardCategory; chips: Array<{ icon: string; text: string; tone: string }> } {
  const category = resolveQuestCategory(state, q)
  const chips: Array<{ icon: string; text: string; tone: string }> = []

  const rep = questRealmReputationBonus(state, q)
  if (rep) {
    chips.push({ icon: '👑', text: `${rep.factionName}聲望 +${rep.amount}`, tone: 'realm' })
  }

  if (category === 'bounty_gold') {
    chips.push({ icon: '💰', text: '懸賞加碼 +35%', tone: 'gold' })
  } else if (category === 'guild_merit') {
    if (isExam(q)) {
      chips.push({ icon: '🎖️', text: `晉升考核・晉級 ${q.rank} 級`, tone: 'merit' })
    } else {
      const extraMerit = questExtraMeritBonus(q)
      if (extraMerit > 0) {
        chips.push({ icon: '🏆', text: `公會功績額外 +${extraMerit}`, tone: 'merit' })
      }
    }
  } else if (category === 'supply_craft') {
    const supply = questSupplyBonusItem(state, q)
    if (supply) {
      chips.push({ icon: '🌿', text: `附贈補給：${supply.name} ×${supply.qty}`, tone: 'supply' })
    }
  } else if (category === 'special_curio') {
    chips.push({
      icon: '🌙',
      text: isWorldBossQuest(q) ? '世界 Boss 討伐懸賞' : '秘境特級懸賞',
      tone: 'curio',
    })
  }

  return { category, chips }
}

/**
 * 公告欄刷新後替當日新刷出的委託標註 rewardCategory：
 * - 不消耗 RNG（純確定性），確保不影響任何既有隨機種子序列；
 * - 有所屬國家／勢力的城鎮必定至少有 2 張藍色「王國聲望」委託（含至少 1 張 F 級城鎮入門委託）；
 * - 確保其餘委託在功績、重金、補給之間錯落分布、色彩豐富。
 */
export function assignBoardCategories(state: GameState, newlyPosted: Quest[]): void {
  if (!newlyPosted.length) return
  for (const q of newlyPosted) {
    q.rewardCategory = resolveQuestCategory(state, q)
  }

  const hasFaction = !!findLocation(state.location)?.faction
  const flexible = newlyPosted.filter(
    (q) => !isExam(q) && !isWorldBossQuest(q) && q.rewardCategory !== 'special_curio',
  )
  if (!flexible.length) return

  const locked = new Set<Quest>()

  // 1) 有所屬勢力的城鎮：必保至少 2 張「王國聲望」委託（優先保底首張 F 級城內非材料委託，讓新手也能立刻衝爵位聲望）
  if (hasFaction) {
    const firstTownF = flexible.find((q) => q.rank === 'F' && q.kind !== 'boss_hunt' && !q.item)
    if (firstTownF) {
      firstTownF.rewardCategory = 'realm_reputation'
      locked.add(firstTownF)
    }

    const realmQuests = () => flexible.filter((q) => q.rewardCategory === 'realm_reputation')
    for (const q of realmQuests()) {
      if (locked.size < 2) locked.add(q)
    }

    if (realmQuests().length < 2) {
      const preferOrder = (q: Quest) => {
        if (q.kind === 'clear_dungeon' || q.kind === 'boss_hunt') return 0
        if (q.kind === 'patrol' || q.kind === 'hunt' || q.kind === 'pest') return 1
        return 2
      }
      const candidates = flexible
        .filter((q) => q.rewardCategory !== 'realm_reputation')
        .sort((a, b) => preferOrder(a) - preferOrder(b))
      for (const q of candidates) {
        if (realmQuests().length >= 2) break
        q.rewardCategory = 'realm_reputation'
        locked.add(q)
      }
    }
  }

  // 2) 色彩錯落補齊：若某核心分類張數為 0 且尚有未鎖定的可調劑委託，挑最貼切者補上
  const ensureColor = (
    cat: QuestRewardCategory,
    score: (q: Quest) => number,
  ) => {
    if (flexible.some((q) => q.rewardCategory === cat)) return
    const countOf = (c: QuestRewardCategory) => flexible.filter((q) => q.rewardCategory === c).length
    const pool = flexible
      .filter((q) => !locked.has(q) && (q.rewardCategory !== 'realm_reputation' || countOf('realm_reputation') > 2))
      .sort((a, b) => score(b) - score(a))
    const pick = pool[0]
    if (pick && score(pick) > 0) {
      pick.rewardCategory = cat
      locked.add(pick)
    }
  }

  ensureColor('guild_merit', (q) => (
    q.kind === 'clear_dungeon' || q.kind === 'boss_hunt' ? 3
      : q.kind === 'hunt' || q.kind === 'pest' || q.kind === 'patrol' ? 2
        : 1
  ))
  ensureColor('bounty_gold', (q) => (
    q.kind === 'clear_dungeon' || q.kind === 'drop_dungeon' || q.kind === 'drop_wild' ? 3
      : q.kind === 'delivery' || q.kind === 'search' ? 2
        : q.kind === 'gather_wild' || q.kind === 'boss_hunt' ? 0
          : 1
  ))
  ensureColor('supply_craft', (q) => (
    q.kind === 'gather_wild' || q.kind === 'gather_dungeon' || q.kind === 'gather' ? 3
      : q.kind === 'delivery' || q.kind === 'drop_wild' || q.kind === 'drop_dungeon' ? 2
        : 1
  ))
}

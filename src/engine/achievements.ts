/**
 * 成就系统核心定义与判定引擎（数据驱动，一成就解锁一颗专属 3D 骰子）。
 *
 * 新玩家初始仅持有「老橡木」随身木骰；其余 11 款骰子（月白圣玉、绯红鎏金、黑曜鎏金、
 * 烈焰琥珀、玫瑰金宝蓝珐琅、幻彩棱镜水晶、朱漆寒梅、青金月桂、龙焰星河、紫夜月猫、虹晶守誓）
 * 各自绑定 1 项独立成就，既支持运行时统计累计，也能自动扫描当前存档状态追溯达成！
 */

import type { GameState } from '@/engine/types'
import type { DiceSkinId } from '@/engine/diceSkins'

export type AchievementCategory = 'dice' | 'combat' | 'journey'

export interface AchievementStats {
  battlesWon: number
  abilitiesCast: number
  diceRollsCount: number
  maxRollHits: number
  critsLanded: number
  maxSingleHit: number
}

export interface AchievementProgress {
  current: number
  target: number
  hint: string
}

export interface AchievementDef {
  id: string
  title: string
  category: AchievementCategory
  icon: string
  desc: string
  /** 完成本成就后解锁的 3D 骰子皮肤 */
  rewardDiceSkin?: DiceSkinId
  /** 根据持久统计与当前存档评估进度（current >= target 即达成） */
  evaluate: (stats: AchievementStats, state: GameState | null) => AchievementProgress
}

export function emptyAchievementStats(): AchievementStats {
  return {
    battlesWon: 0,
    abilitiesCast: 0,
    diceRollsCount: 0,
    maxRollHits: 0,
    critsLanded: 0,
    maxSingleHit: 0,
  }
}

function getHeroLevel(state: GameState | null): number {
  if (!state?.party?.length) return 1
  return Math.max(1, ...state.party.map((m) => m.level ?? 1))
}

function getCompletedQuestCount(state: GameState | null): number {
  if (!state) return 0
  const s = state as unknown as Record<string, unknown>
  let total = 0
  if (Array.isArray(s.completedQuests)) total += s.completedQuests.length
  if (s.storyDone && typeof s.storyDone === 'object') {
    total += Object.keys(s.storyDone as Record<string, unknown>).length
  }
  if (state.stories && typeof state.stories === 'object') {
    total += Object.values(state.stories).filter((st) => st?.status === 'completed').length
  }
  if (Array.isArray(state.quests)) {
    total += state.quests.filter((q) => {
      const st = (q as unknown as { status?: string; done?: boolean })
      return st.status === 'done' || st.status === 'completed' || st.done === true
    }).length
  }
  return total
}

function getMaxReputation(state: GameState | null): number {
  if (!state?.reputation) return 0
  const vals = Object.values(state.reputation).filter((v): v is number => typeof v === 'number')
  return vals.length ? Math.max(0, ...vals) : 0
}

function getExploredTileCount(state: GameState | null): number {
  if (!state) return 0
  let count = 0
  if (state.explored && typeof state.explored === 'object') {
    for (const list of Object.values(state.explored)) {
      if (Array.isArray(list)) count += list.length
    }
  }
  if (state.areas) {
    for (const area of Object.values(state.areas)) {
      const explored = (area as unknown as { explored?: unknown[] | Record<string, unknown> })?.explored
      if (Array.isArray(explored)) count += explored.length
      else if (explored && typeof explored === 'object') count += Object.keys(explored).length
      if (area.kind !== 'settlement' && area.kind !== 'road' && Array.isArray(area.revealed)) {
        count += area.revealed.length
      }
    }
  }
  return count
}

function getRelationshipSummary(state: GameState | null): { maxAffinity: number; knownCount: number } {
  if (!state?.relationships) return { maxAffinity: 0, knownCount: 0 }
  const entries = Object.values(state.relationships)
  let maxAffinity = 0
  let knownCount = 0
  for (const r of entries) {
    if (!r) continue
    knownCount += 1
    if (typeof r.affinity === 'number' && r.affinity > maxAffinity) {
      maxAffinity = r.affinity
    }
  }
  return { maxAffinity, knownCount }
}

function getVisitedTownCount(state: GameState | null): number {
  if (!state) return 0
  const set = new Set<string>(state.visitedTowns ?? [])
  if (state.location) set.add(state.location)
  return set.size
}

function getGuildMerit(state: GameState | null): number {
  return state?.guild?.merit ?? 0
}

function getHomeCount(state: GameState | null): number {
  return state?.homes ? Object.keys(state.homes).length : 0
}

export const ACHIEVEMENTS: readonly AchievementDef[] = [
  // ==================== 11 項成就，嚴格一一解鎖 11 顆 3D 骰子 ====================
  {
    id: 'ach_first_steps',
    title: '初踏埃隆迪亞',
    category: 'journey',
    icon: '🧭',
    desc: '在埃隆迪亞大陸展開冒險，累計探索 5 處野外／地牢迷霧格，或歷經第 2 天。',
    rewardDiceSkin: 'classic_ivory',
    evaluate: (_stats, state) => {
      const day = state?.time?.day ?? 1
      if (day >= 2) return { current: 5, target: 5, hint: `已歷經第 ${day} 天` }
      const tiles = getExploredTileCount(state)
      return { current: Math.min(5, tiles), target: 5, hint: `已探索迷霧格 ${Math.min(5, tiles)} / 5（或歷經第 2 天）` }
    },
  },
  {
    id: 'ach_golden_pouch',
    title: '滿載白鸛',
    category: 'journey',
    icon: '💰',
    desc: '行囊中持有金錢達到 1000 白鸛以上。',
    rewardDiceSkin: 'classic_crimson',
    evaluate: (_stats, state) => {
      const cc = state?.money_cc ?? 0
      return { current: Math.min(1000, cc), target: 1000, hint: `當前持有 ${cc} / 1000 白鸛` }
    },
  },
  {
    id: 'ach_first_victory',
    title: '破陣初鋒',
    category: 'dice',
    icon: '🔥',
    desc: '贏得 1 場戰鬥勝利，或單次攻擊打出 ≥ 25 點傷害，或主角達到 Lv.3。',
    rewardDiceSkin: 'ach_molten_amber',
    evaluate: (stats, state) => {
      if (stats.battlesWon >= 1) return { current: 1, target: 1, hint: '已贏得實戰勝利' }
      if (stats.maxSingleHit >= 25) return { current: 25, target: 25, hint: `最高單擊 ${stats.maxSingleHit} 傷` }
      const lv = getHeroLevel(state)
      if (lv >= 3) return { current: 3, target: 3, hint: `主角已達 Lv.${lv}` }
      if (stats.maxSingleHit > 0) {
        return { current: stats.maxSingleHit, target: 25, hint: `單次最高傷害 ${stats.maxSingleHit} / 25（或贏 1 場戰鬥）` }
      }
      return { current: Math.min(lv, 3), target: 3, hint: `勝場 ${stats.battlesWon}/1 · 主角 Lv.${lv}/3` }
    },
  },
  {
    id: 'ach_arcane_weaver',
    title: '秘法共鳴',
    category: 'dice',
    icon: '👑',
    desc: '在戰鬥中累計施放 3 次技能或法術，或隊伍同行人數達到 2 人及以上。',
    rewardDiceSkin: 'ach_rosegold_enamel',
    evaluate: (stats, state) => {
      const partySize = state?.party?.length ?? 0
      if (stats.abilitiesCast >= 3) return { current: 3, target: 3, hint: `累計施放 ${stats.abilitiesCast} 次技能／法術` }
      if (partySize >= 2) return { current: 2, target: 2, hint: `隊伍已有 ${partySize} 名成員同行` }
      return {
        current: Math.min(3, stats.abilitiesCast),
        target: 3,
        hint: `施放技能／法術 ${stats.abilitiesCast}/3（或招募 1 位夥伴）`,
      }
    },
  },
  {
    id: 'ach_fate_prism',
    title: '命運棱鏡',
    category: 'dice',
    icon: '💎',
    desc: '投骰擲出任意 1 次滿點最大面（如 d6 出 6、d20 出 20），或觸發幸運暴擊，或完成 1 則委託。',
    rewardDiceSkin: 'ach_prism_crystal',
    evaluate: (stats, state) => {
      if (stats.maxRollHits >= 1) return { current: 1, target: 1, hint: `已擲出滿點大成功 ×${stats.maxRollHits}` }
      if (stats.critsLanded >= 1) return { current: 1, target: 1, hint: `已觸發幸運一擊 ×${stats.critsLanded}` }
      const qDone = getCompletedQuestCount(state)
      if (qDone >= 1) return { current: 1, target: 1, hint: `已完成 ${qDone} 則冒險委託` }
      return { current: 0, target: 1, hint: `投出滿點或暴擊 0/1（或完成 1 則委託）` }
    },
  },
  {
    id: 'ach_guild_renown',
    title: '聲名鵲起',
    category: 'combat',
    icon: '🏅',
    desc: '累計贏得 5 場戰鬥，或任一勢力聲望達到 10 點。',
    rewardDiceSkin: 'classic_obsidian',
    evaluate: (stats, state) => {
      const rep = getMaxReputation(state)
      if (rep >= 10) return { current: 10, target: 10, hint: `最高勢力聲望已達 ${rep}` }
      if (stats.battlesWon >= 5) return { current: 5, target: 5, hint: `累計勝場 ${stats.battlesWon} 場` }
      return {
        current: Math.max(stats.battlesWon, Math.floor(rep / 2)),
        target: 5,
        hint: `勝場 ${stats.battlesWon}/5 · 最高聲望 ${rep}/10`,
      }
    },
  },
  {
    id: 'ach_plum_blossom',
    title: '寒梅寄情',
    category: 'journey',
    icon: '🌸',
    desc: '與任一位人物好感度達到 40 以上，或相識錄中累計結識 5 位人物。',
    rewardDiceSkin: 'art_plum',
    evaluate: (_stats, state) => {
      const { maxAffinity, knownCount } = getRelationshipSummary(state)
      if (maxAffinity >= 40) return { current: 40, target: 40, hint: `最高好感度已達 ${maxAffinity}` }
      if (knownCount >= 5) return { current: 5, target: 5, hint: `相識錄已結識 ${knownCount} 位人物` }
      return {
        current: Math.max(knownCount, Math.floor(maxAffinity / 8)),
        target: 5,
        hint: `相識 ${knownCount}/5 位 · 最高好感 ${maxAffinity}/40`,
      }
    },
  },
  {
    id: 'ach_lapis_laurel',
    title: '月桂行者',
    category: 'journey',
    icon: '🌿',
    desc: '足跡踏遍 3 座以上城鎮，或累計完成 3 則委託／特殊任務。',
    rewardDiceSkin: 'art_lapis',
    evaluate: (_stats, state) => {
      const towns = getVisitedTownCount(state)
      const qDone = getCompletedQuestCount(state)
      if (towns >= 3) return { current: 3, target: 3, hint: `已造訪 ${towns} 座城鎮` }
      if (qDone >= 3) return { current: 3, target: 3, hint: `已完成 ${qDone} 則委託／任務` }
      return {
        current: Math.max(Math.max(0, towns - 1), qDone),
        target: 3,
        hint: `造訪城鎮 ${towns}/3 · 完成任務 ${qDone}/3`,
      }
    },
  },
  {
    id: 'ach_drake_starfall',
    title: '龍焰破穹',
    category: 'combat',
    icon: '🐉',
    desc: '單次攻擊打出 ≥ 50 點傷害，或隊伍最高等級達到 Lv.6，或累計贏得 12 場戰鬥。',
    rewardDiceSkin: 'art_drake',
    evaluate: (stats, state) => {
      const lv = getHeroLevel(state)
      if (stats.maxSingleHit >= 50) return { current: 50, target: 50, hint: `最高單擊 ${stats.maxSingleHit} 傷` }
      if (lv >= 6) return { current: 6, target: 6, hint: `隊伍已達 Lv.${lv}` }
      if (stats.battlesWon >= 12) return { current: 12, target: 12, hint: `累計勝場 ${stats.battlesWon} 場` }
      return {
        current: Math.min(12, Math.max(stats.battlesWon, Math.floor((stats.maxSingleHit / 50) * 12), Math.floor((lv / 6) * 12))),
        target: 12,
        hint: `最高單擊 ${stats.maxSingleHit}/50 · Lv.${lv}/6 · 勝場 ${stats.battlesWon}/12`,
      }
    },
  },
  {
    id: 'ach_luna_whisper',
    title: '月下私語',
    category: 'dice',
    icon: '🌙',
    desc: '累計投擲 20 顆戰骰，或累計觸發 3 次滿點／暴擊，或歷經第 7 天。',
    rewardDiceSkin: 'art_luna',
    evaluate: (stats, state) => {
      const day = state?.time?.day ?? 1
      const lucky = stats.maxRollHits + stats.critsLanded
      if (stats.diceRollsCount >= 20) return { current: 20, target: 20, hint: `已投擲 ${stats.diceRollsCount} 顆戰骰` }
      if (lucky >= 3) return { current: 3, target: 3, hint: `已觸發滿點／暴擊 ${lucky} 次` }
      if (day >= 7) return { current: 7, target: 7, hint: `已歷經第 ${day} 天` }
      return {
        current: Math.min(20, Math.max(stats.diceRollsCount, lucky * 6, Math.max(0, day - 1) * 3)),
        target: 20,
        hint: `投骰 ${stats.diceRollsCount}/20 · 滿點暴擊 ${lucky}/3 · 第 ${day}/7 天`,
      }
    },
  },
  {
    id: 'ach_aegis_oath',
    title: '虹晶守誓',
    category: 'combat',
    icon: '🛡️',
    desc: '隊伍滿編 4 人同行，或冒險者公會功績達到 30 點，或購入屬於自己的宅邸。',
    rewardDiceSkin: 'art_aegis',
    evaluate: (_stats, state) => {
      const partySize = state?.party?.length ?? 0
      const merit = getGuildMerit(state)
      const homes = getHomeCount(state)
      if (partySize >= 4) return { current: 4, target: 4, hint: `隊伍已達 ${partySize} 人滿編` }
      if (merit >= 30) return { current: 30, target: 30, hint: `公會功績已達 ${merit}` }
      if (homes >= 1) return { current: 1, target: 1, hint: `已擁有 ${homes} 處宅邸` }
      return {
        current: Math.min(30, Math.max(merit, Math.floor((partySize / 4) * 30))),
        target: 30,
        hint: `隊伍 ${partySize}/4 人 · 公會功績 ${merit}/30（或置辦宅邸）`,
      }
    },
  },
]

export const ACHIEVEMENT_MAP: Record<string, AchievementDef> = Object.fromEntries(
  ACHIEVEMENTS.map((a) => [a.id, a]),
)

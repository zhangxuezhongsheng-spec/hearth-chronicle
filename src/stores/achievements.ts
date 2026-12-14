/**
 * 成就系统与 3D 骰子自定义皮肤全局状态库（持久化至 localStorage，跨存档通用）。
 *
 * 任何页面（桌面主界面、战斗界面、故事模式、手机端）都能实时读取当前三槽位骰子配置、
 * 触发成就统计并弹出解锁横幅，或一键打开「骰子工坊 & 成就殿堂」弹窗。
 */

import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { AttackDieStyle } from '@/engine/combat'
import type { GameState } from '@/engine/types'
import {
  DEFAULT_DICE_LOADOUT,
  DICE_SKINS,
  DICE_SKIN_MAP,
  isValidDiceSkinId,
  type DiceSkinId,
  type DiceSlotLoadout,
} from '@/engine/diceSkins'
import {
  ACHIEVEMENTS,
  ACHIEVEMENT_MAP,
  emptyAchievementStats,
  type AchievementDef,
  type AchievementStats,
} from '@/engine/achievements'

const STORAGE_KEY = 'elondia.achievements_dice.v1'

interface PersistedAchievementData {
  unlocked: Record<string, number> // achievementId -> unlock timestamp (ms)
  stats: AchievementStats
  loadout: DiceSlotLoadout
}

export interface AchievementToastItem {
  id: number
  achievement: AchievementDef
  rewardSkinName?: string
}

function loadPersisted(): PersistedAchievementData {
  const fallback: PersistedAchievementData = {
    unlocked: {},
    stats: emptyAchievementStats(),
    loadout: { ...DEFAULT_DICE_LOADOUT },
  }
  if (typeof localStorage === 'undefined') return fallback
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<PersistedAchievementData>
    const unlocked: Record<string, number> = {}
    if (parsed.unlocked && typeof parsed.unlocked === 'object') {
      for (const [k, v] of Object.entries(parsed.unlocked)) {
        if (k in ACHIEVEMENT_MAP && typeof v === 'number') unlocked[k] = v
      }
    }
    const stats: AchievementStats = {
      ...emptyAchievementStats(),
      ...(parsed.stats && typeof parsed.stats === 'object' ? parsed.stats : {}),
    }
    const loadout: DiceSlotLoadout = { ...DEFAULT_DICE_LOADOUT }
    if (parsed.loadout && typeof parsed.loadout === 'object') {
      for (const slot of ['crimson', 'obsidian', 'ivory'] as const) {
        const candidate = parsed.loadout[slot]
        if (isValidDiceSkinId(candidate)) {
          const def = DICE_SKIN_MAP[candidate]
          if (def.tier === 'classic' || (def.achievementId && def.achievementId in unlocked)) {
            loadout[slot] = candidate
          }
        }
      }
    }
    return { unlocked, stats, loadout }
  } catch {
    return fallback
  }
}

/** 轻量跨模块读取当前三槽位骰子皮肤（方便纯 Three.js 模块无痛读取） */
let liveLoadoutGetter: (() => DiceSlotLoadout) | null = null

export function getActiveDiceSkinForSlot(slot: AttackDieStyle): DiceSkinId {
  if (liveLoadoutGetter) {
    const cur = liveLoadoutGetter()[slot]
    if (isValidDiceSkinId(cur)) return cur
  }
  return DEFAULT_DICE_LOADOUT[slot]
}

export function getActiveDiceLoadout(): DiceSlotLoadout {
  if (liveLoadoutGetter) return { ...liveLoadoutGetter() }
  return { ...DEFAULT_DICE_LOADOUT }
}

export const useAchievements = defineStore('achievements', () => {
  const initial = loadPersisted()
  const unlocked = ref<Record<string, number>>(initial.unlocked)
  const stats = ref<AchievementStats>(initial.stats)
  const loadout = ref<DiceSlotLoadout>(initial.loadout)

  // 全局弹窗状态
  const dialogOpen = ref(false)
  const dialogTab = ref<'dice' | 'achievements'>('dice')
  const focusSkinId = ref<DiceSkinId | null>(null)
  const unreadCount = ref(0)

  // 解锁浮窗队列
  const toasts = ref<AchievementToastItem[]>([])
  let toastSeq = 1

  liveLoadoutGetter = () => loadout.value

  function persist() {
    if (typeof localStorage === 'undefined') return
    try {
      const payload: PersistedAchievementData = {
        unlocked: unlocked.value,
        stats: stats.value,
        loadout: loadout.value,
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
    } catch {
      // ignore storage quota errors
    }
  }

  function isAchievementUnlocked(id: string): boolean {
    return id in unlocked.value
  }

  function isSkinUnlocked(skinId: DiceSkinId): boolean {
    const def = DICE_SKIN_MAP[skinId]
    if (!def) return false
    if (def.tier === 'classic') return true
    return !!def.achievementId && isAchievementUnlocked(def.achievementId)
  }

  const unlockedCount = computed(() => Object.keys(unlocked.value).length)
  const totalCount = computed(() => ACHIEVEMENTS.length)
  const unlockedAchievementDiceCount = computed(
    () => DICE_SKINS.filter((s) => s.tier === 'achievement' && isSkinUnlocked(s.id)).length,
  )
  const totalAchievementDiceCount = computed(
    () => DICE_SKINS.filter((s) => s.tier === 'achievement').length,
  )

  function pushToast(ach: AchievementDef) {
    const id = toastSeq++
    const rewardSkinName = ach.rewardDiceSkin ? DICE_SKIN_MAP[ach.rewardDiceSkin]?.name : undefined
    toasts.value = [...toasts.value.slice(-2), { id, achievement: ach, rewardSkinName }]
    setTimeout(() => {
      dismissToast(id)
    }, 6200)
  }

  function dismissToast(id: number) {
    toasts.value = toasts.value.filter((t) => t.id !== id)
  }

  function unlockAchievement(id: string, silent = false): boolean {
    if (id in unlocked.value) return false
    const def = ACHIEVEMENT_MAP[id]
    if (!def) return false
    unlocked.value = { ...unlocked.value, [id]: Date.now() }
    persist()
    if (!silent) {
      unreadCount.value += 1
      pushToast(def)
    }
    return true
  }

  /** 扫描全部未解锁成就，达成即自动解锁并弹通知 */
  function evaluateAll(state: GameState | null, silent = false): string[] {
    const newlyUnlocked: string[] = []
    for (const ach of ACHIEVEMENTS) {
      if (ach.id in unlocked.value) continue
      const prog = ach.evaluate(stats.value, state)
      if (prog.current >= prog.target) {
        if (unlockAchievement(ach.id, silent)) {
          newlyUnlocked.push(ach.id)
        }
      }
    }
    return newlyUnlocked
  }

  /** 记录一次战斗投骰结果（检测满点、暴击、单次高伤与技能施放） */
  function recordCombatRoll(
    payload: {
      sides: readonly number[]
      values: readonly number[]
      crit?: boolean
      isAbility?: boolean
      damageTotal?: number
    },
    state: GameState | null,
  ) {
    let changed = false
    if (payload.values.length > 0) {
      stats.value.diceRollsCount += payload.values.length
      changed = true
      for (let i = 0; i < payload.values.length; i++) {
        const s = payload.sides[i] ?? 0
        const v = payload.values[i] ?? 0
        if (s >= 4 && v >= s) {
          stats.value.maxRollHits += 1
        }
      }
    }
    if (payload.crit) {
      stats.value.critsLanded += 1
      changed = true
    }
    if (payload.isAbility) {
      stats.value.abilitiesCast += 1
      changed = true
    }
    if (typeof payload.damageTotal === 'number' && payload.damageTotal > stats.value.maxSingleHit) {
      stats.value.maxSingleHit = payload.damageTotal
      changed = true
    }
    if (changed) {
      persist()
      evaluateAll(state)
    }
  }

  function recordAbilityCast(state: GameState | null) {
    stats.value.abilitiesCast += 1
    persist()
    evaluateAll(state)
  }

  function recordBattleVictory(state: GameState | null) {
    stats.value.battlesWon += 1
    persist()
    evaluateAll(state)
  }

  /** 装备指定皮肤到指定槽位（武器 / 技能 / 附伤） */
  function setSlotSkin(slot: AttackDieStyle, skinId: DiceSkinId): boolean {
    if (!isSkinUnlocked(skinId)) return false
    loadout.value = { ...loadout.value, [slot]: skinId }
    persist()
    return true
  }

  /** 将某款已解锁皮肤同时套用到全部三个槽位 */
  function applySkinToAllSlots(skinId: DiceSkinId): boolean {
    if (!isSkinUnlocked(skinId)) return false
    loadout.value = { crimson: skinId, obsidian: skinId, ivory: skinId }
    persist()
    return true
  }

  /** 一键恢复经典默认三色配置 */
  function resetDefaultLoadout() {
    loadout.value = { ...DEFAULT_DICE_LOADOUT }
    persist()
  }

  function openDialog(tab: 'dice' | 'achievements' = 'dice', focusSkin: DiceSkinId | null = null) {
    dialogTab.value = tab
    focusSkinId.value = focusSkin
    dialogOpen.value = true
    unreadCount.value = 0
  }

  function closeDialog() {
    dialogOpen.value = false
  }

  return {
    unlocked,
    stats,
    loadout,
    dialogOpen,
    dialogTab,
    focusSkinId,
    unreadCount,
    toasts,
    unlockedCount,
    totalCount,
    unlockedAchievementDiceCount,
    totalAchievementDiceCount,
    isAchievementUnlocked,
    isSkinUnlocked,
    unlockAchievement,
    evaluateAll,
    recordCombatRoll,
    recordAbilityCast,
    recordBattleVictory,
    setSlotSkin,
    applySkinToAllSlots,
    resetDefaultLoadout,
    openDialog,
    closeDialog,
    dismissToast,
  }
})

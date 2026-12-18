<script setup lang="ts">
// 《白鸛月報》每月 1 日自動懸浮翻出調度器
// - 當新月份到來且玩家處於平安探索態（非戰鬥、非過場、非紮營、非舌戰）時，
//   直接讓 3D《白鸛月報》懸浮視窗從右往左翻飛出現在玩家眼前！
// - 若新刊仍在戰鬥或過場中送達，會安靜排隊，待回到平安街景後 420ms 自動從右側翻出。

import { computed, onBeforeUnmount, watch } from 'vue'
import type { NewspaperIssue } from '@/engine/worldNewsTypes'
import { useGame } from '@/stores/game'

const game = useGame()

const unnotifiedIssue = computed<NewspaperIssue | null>(() => {
  void game.stepTick
  const wn = game.state?.worldNews
  if (!wn?.unnotifiedIssueId) return null
  return wn.issues.find((i) => i.id === wn.unnotifiedIssueId) ?? null
})

const canAutoPresent = computed<boolean>(() => {
  void game.stepTick
  const s = game.state
  if (!s) return false
  return (
    !game.newspaperModalOpen &&
    !s.combat &&
    !s.pendingCutscene &&
    !game.inCampMap &&
    !game.activeDebate &&
    !!unnotifiedIssue.value
  )
})

let autoOpenTimer: ReturnType<typeof setTimeout> | null = null
let lastAutoOpenedId: string | null = null

function clearAutoTimer(): void {
  if (autoOpenTimer !== null) {
    clearTimeout(autoOpenTimer)
    autoOpenTimer = null
  }
}

watch(
  () => [canAutoPresent.value, unnotifiedIssue.value?.id ?? null] as const,
  ([ready, issueId]) => {
    clearAutoTimer()
    if (!ready || !issueId) return
    if (lastAutoOpenedId === issueId) return
    // 新月份刷新後延遲 420ms，直接從畫面右側翻出懸浮 3D《白鸛月報》
    autoOpenTimer = setTimeout(() => {
      autoOpenTimer = null
      if (!canAutoPresent.value) return
      const target = unnotifiedIssue.value
      if (!target || target.id !== issueId) return
      lastAutoOpenedId = issueId
      game.dismissNewspaperToast()
      game.openNewspaper(target.id)
    }, 420)
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  clearAutoTimer()
})
</script>

<template>
  <span v-if="false" aria-hidden="true" />
</template>

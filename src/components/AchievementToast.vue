<script setup lang="ts">
import { useAchievements } from '@/stores/achievements'
import { DICE_SKIN_MAP } from '@/engine/diceSkins'

const ach = useAchievements()
</script>

<template>
  <Teleport to="body">
    <div class="ach-toast-stack" aria-live="polite">
      <div v-for="item in ach.toasts" :key="item.id" class="ach-toast">
        <div class="toast-icon">{{ item.achievement.icon }}</div>
        <div class="toast-body">
          <div class="toast-kicker">🏆 成就解鎖</div>
          <div class="toast-title">{{ item.achievement.title }}</div>
          <div v-if="item.rewardSkinName && item.achievement.rewardDiceSkin" class="toast-reward">
            <i
              class="toast-gem"
              :style="{
                background: DICE_SKIN_MAP[item.achievement.rewardDiceSkin].swatchBg,
                borderColor: DICE_SKIN_MAP[item.achievement.rewardDiceSkin].swatchBorder,
              }"
            />
            <span>獲得限定 3D 骰子：<strong>{{ item.rewardSkinName }}</strong></span>
          </div>
        </div>
        <div class="toast-actions">
          <button
            v-if="item.achievement.rewardDiceSkin"
            type="button"
            class="toast-equip-btn"
            @click="ach.dismissToast(item.id); ach.openDialog('dice', item.achievement.rewardDiceSkin)"
          >
            立即更換
          </button>
          <button type="button" class="toast-close" aria-label="關閉" @click="ach.dismissToast(item.id)">×</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.ach-toast-stack {
  position: fixed;
  top: 18px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 420;
  display: flex;
  flex-direction: column;
  gap: 10px;
  pointer-events: none;
  max-width: min(92vw, 480px);
}
.ach-toast-stack:empty {
  display: none;
}
.ach-toast {
  pointer-events: auto;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 11px 14px;
  border-radius: 10px;
  border: 1.5px solid #f2c462;
  background: linear-gradient(135deg, rgba(44, 28, 14, 0.96), rgba(22, 14, 8, 0.97));
  box-shadow:
    0 10px 28px rgba(0, 0, 0, 0.65),
    0 0 18px rgba(242, 196, 98, 0.25);
  color: #fff2d4;
  animation: ach-toast-in 0.28s cubic-bezier(0.2, 1.35, 0.4, 1);
}
.toast-icon {
  flex: none;
  width: 40px;
  height: 40px;
  border-radius: 9px;
  display: grid;
  place-items: center;
  font-size: 21px;
  background: radial-gradient(circle at 35% 30%, rgba(255, 224, 130, 0.35), rgba(130, 78, 18, 0.35));
  border: 1px solid rgba(246, 206, 114, 0.72);
}
.toast-body {
  flex: 1;
  min-width: 0;
}
.toast-kicker {
  font-size: 10.5px;
  font-weight: 800;
  letter-spacing: 0.1em;
  color: #f5cb6e;
}
.toast-title {
  font-size: 14.5px;
  font-weight: 800;
  color: #fff8e2;
  margin-top: 1px;
}
.toast-reward {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: #e6cfa0;
  margin-top: 3px;
}
.toast-reward strong {
  color: #ffe294;
}
.toast-gem {
  display: inline-block;
  width: 11px;
  height: 11px;
  border-radius: 50%;
  border: 1.5px solid #f0be64;
  flex: none;
}
.toast-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
}
.toast-equip-btn {
  padding: 5px 10px;
  border-radius: 6px;
  border: 1px solid #f4ca72;
  background: linear-gradient(180deg, #c68828, #8a5614);
  color: #fff9e6;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
}
.toast-close {
  background: transparent;
  border: none;
  color: #bba37a;
  font-size: 18px;
  line-height: 1;
  padding: 2px 5px;
  cursor: pointer;
}
.toast-close:hover {
  color: #fff2cc;
}

@keyframes ach-toast-in {
  from {
    opacity: 0;
    transform: translateY(-14px) scale(0.94);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}
@media (prefers-reduced-motion: reduce) {
  .ach-toast {
    animation: none;
  }
}
@media (max-width: 640px) {
  .ach-toast-stack {
    width: calc(100vw - 20px);
    max-width: 370px;
  }
  .ach-toast {
    width: 100%;
    min-width: 0;
    box-sizing: border-box;
    padding: 8px 10px;
    gap: 8px;
  }
  .toast-icon {
    width: 34px;
    height: 34px;
    font-size: 18px;
  }
  .toast-title {
    font-size: 13px;
  }
  .toast-reward {
    font-size: 11px;
    flex-wrap: wrap;
    gap: 4px;
  }
  .toast-equip-btn {
    padding: 4px 8px;
    font-size: 11px;
  }
}
</style>

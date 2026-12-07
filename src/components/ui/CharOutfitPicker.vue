<script setup lang="ts">
import { computed } from 'vue'
import {
  activeCharOutfitLabel,
  charOutfitSpecOf,
  getCharOutfitMode,
  isCharInParty,
  resolveCharVariantId,
  setCharOutfitMode,
} from '@/engine/charOutfits'
import { useGame } from '@/stores/game'
import { preloadCharSpriteSet } from './charSprites'

const props = withDefaults(defineProps<{ id: string; compact?: boolean }>(), { compact: false })
const game = useGame()

const spec = computed(() => charOutfitSpecOf(props.id))
const visible = computed(() => !!spec.value && isCharInParty(game.state, props.id))
const currentMode = computed(() => getCharOutfitMode(game.state, props.id))
const activeLabel = computed(() =>
  activeCharOutfitLabel(props.id, { state: game.state, area: game.area }),
)

function pick(mode: string) {
  const st = game.state
  if (!st || currentMode.value === mode) return
  if (setCharOutfitMode(st, props.id, mode)) {
    const nextVariant = resolveCharVariantId(props.id, { state: st, area: game.area })
    if (nextVariant) preloadCharSpriteSet(nextVariant)
    game.save()
  }
}
</script>

<template>
  <div v-if="visible && spec" class="outfit-picker" :class="{ compact }">
    <span class="outfit-label small muted">
      裝束<template v-if="currentMode === 'auto' && activeLabel">（{{ activeLabel }}）</template>
    </span>
    <div class="outfit-btns" role="group" aria-label="角色外觀裝束切換">
      <button
        v-for="opt in spec.options"
        :key="opt.mode"
        type="button"
        class="small outfit-btn"
        :class="{ on: currentMode === opt.mode }"
        :title="opt.hint"
        @click="pick(opt.mode)"
      >
        {{ opt.label }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.outfit-picker {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: color-mix(in srgb, var(--panel-2) 82%, transparent);
}
.outfit-picker.compact {
  padding: 3px 8px;
  margin-left: auto;
  border-color: color-mix(in srgb, var(--gold-lo, var(--border)) 70%, transparent);
}
.outfit-label {
  white-space: nowrap;
}
.outfit-btns {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 4px;
}
.outfit-btn {
  padding: 2px 8px;
  font-size: 0.78rem;
}
.outfit-btn.on {
  background: var(--primary-bg, var(--accent));
  color: var(--primary-text, #1a120b);
  border-color: var(--primary-border, var(--accent));
  font-weight: 600;
}
</style>

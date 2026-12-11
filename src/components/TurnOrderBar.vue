<script setup lang="ts">
// 動態滾動式行動順序條（原生 Web Animations API 精準 FLIP 動畫）：
// - 甲行動結束後，其餘名牌與「第 N+1 回合」分隔牌整體柔和緩慢左移（860ms），
//   剛結束行動的甲以優雅上浮弧線（1050ms，高層級浮動）絲滑滑到隊尾！
// - 戰鬥中套用先攻 Buff（如加速術 +12、祝福術 +3）時，角色名牌帶發光微抬升流暢向前插隊超車！
import { computed, nextTick, onBeforeUnmount, watch } from 'vue'
import { isDying, moveRangeFor, turnTrackItems, type Combatant, type CombatState } from '@/engine/combat'
import { enemies } from '@/engine/data'
import { useGame } from '@/stores/game'
import { fxOn } from '@/fx/fx'
import { monsterDraw } from './icons/monsterArt'
import { classifyNpcSprite } from './ui/npcSprites'
import { charSpriteUrl, hasCharExtraPose, resolveCharSpriteId } from './ui/charSprites'
import type { HeroPose } from './ui/heroSprites'
import GameIcon from './ui/GameIcon.vue'

const props = defineProps<{
  combat: CombatState
  deployPick?: string | null
  /** 動畫回放進行中時，聚焦在「此刻正在螢幕上演出」的角色，避免行動軸提前跳動 */
  playingActorId?: string | null
}>()

const emit = defineEmits<{
  pick: [id: string]
}>()

const game = useGame()
const isDeploy = computed(() => props.combat.phase === 'deploy')
const items = computed(() => {
  const base = turnTrackItems(props.combat)
  const focusId = !isDeploy.value ? props.playingActorId : null
  if (!focusId) return base
  const idx = base.findIndex((it) => it.kind === 'unit' && it.unit.id === focusId)
  if (idx <= 0) return base
  // 回放敵方或連續回合期間：將正在演出的角色滑到最前面高亮，待播完該人再順暢推進至下一位！
  const units = base.filter((it): it is Extract<typeof it, { kind: 'unit' }> => it.kind === 'unit')
  const roundDiv = base.find((it) => it.kind === 'round')
  const focusPos = units.findIndex((u) => u.unit.id === focusId)
  if (focusPos < 0) return base
  const ordered = [
    ...units.slice(focusPos).map((u, i) => ({ ...u, current: i === 0, nextRound: false })),
    ...(roundDiv ? [roundDiv] : []),
    ...units.slice(0, focusPos).map((u) => ({ ...u, current: false, nextRound: true })),
  ]
  return ordered
})

// 原生 FLIP 動畫：精準追蹤每個名牌與回合分隔牌的真實螢幕位置
const slotEls = new Map<string, HTMLElement>()
const runningAnims = new Map<string, Animation>()

function setSlotEl(key: string, el: unknown) {
  if (el instanceof HTMLElement) slotEls.set(key, el)
  else slotEls.delete(key)
}

function cancelAllAnims() {
  for (const a of runningAnims.values()) a.cancel()
  runningAnims.clear()
}

onBeforeUnmount(cancelAllAnims)

watch(
  () => items.value.map((x) => x.key).join('|'),
  async (nextSeq, prevSeq) => {
    if (!prevSeq || nextSeq === prevSeq || !fxOn()) return

    // 1) First：在 DOM 更新前先量測每個名牌目前的視覺位置（包含正在播到一半的位移）
    const before = new Map<string, DOMRect>()
    for (const [k, el] of slotEls) {
      before.set(k, el.getBoundingClientRect())
    }
    cancelAllAnims()

    await nextTick()

    // 2) Last + Invert + Play：計算位移差並用溫潤絲滑的 WAAPI 緩動滑到定位
    for (const [k, el] of slotEls) {
      const oldRect = before.get(k)
      if (!oldRect || typeof el.animate !== 'function') continue
      const newRect = el.getBoundingClientRect()
      const dx = oldRect.left - newRect.left
      if (Math.abs(dx) < 1.5) continue

      const isWrapToBack = dx < -130 && k !== 'round-divider'
      const isBuffCutIn = dx > 120 && k !== 'round-divider'

      let anim: Animation
      if (isWrapToBack) {
        // 剛結束回合的牌子：從最左側優雅上浮，以柔和慢速弧線滑到最右側隊尾！
        el.style.zIndex = '25'
        anim = el.animate(
          [
            { transform: `translate3d(${dx}px, 0px, 0) scale(1.04)`, opacity: 1 },
            { transform: `translate3d(${Math.round(dx * 0.55)}px, -11px, 0) scale(0.97)`, opacity: 0.92, offset: 0.44 },
            { transform: `translate3d(${Math.round(dx * 0.14)}px, -4px, 0) scale(0.99)`, opacity: 0.8, offset: 0.82 },
            { transform: 'translate3d(0px, 0px, 0) scale(1)', opacity: 0.66 },
          ],
          { duration: 1080, easing: 'cubic-bezier(0.22, 0.82, 0.28, 1)' },
        )
      } else if (isBuffCutIn) {
        // 先攻 Buff 插隊向前：帶微抬升向前超車
        el.style.zIndex = '22'
        anim = el.animate(
          [
            { transform: `translate3d(${dx}px, 0px, 0) scale(1)` },
            { transform: `translate3d(${Math.round(dx * 0.45)}px, -8px, 0) scale(1.06)`, offset: 0.45 },
            { transform: 'translate3d(0px, 0px, 0) scale(1)' },
          ],
          { duration: 920, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
        )
      } else {
        // 其餘名牌與回合分隔牌整體平穩左滑，速度舒緩流暢
        anim = el.animate(
          [
            { transform: `translate3d(${dx}px, 0px, 0)` },
            { transform: 'translate3d(0px, 0px, 0)' },
          ],
          { duration: 860, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
        )
      }

      runningAnims.set(k, anim)
      anim.onfinish = () => {
        el.style.zIndex = ''
        if (runningAnims.get(k) === anim) runningAnims.delete(k)
      }
      anim.oncancel = () => {
        el.style.zIndex = ''
        if (runningAnims.get(k) === anim) runningAnims.delete(k)
      }
    }
  },
  { flush: 'pre' },
)

function emotePoseFor(c: Combatant, sid: string): HeroPose | string {
  if (c.statuses?.some((s) => s.id === 'asleep' || s.id === 'sleep' || s.id === 'unconscious' || s.id === 'stunned')) {
    return 'emote_sleep'
  }
  if (c.maxHp > 0 && c.hp > 0 && c.hp / c.maxHp < 0.35) {
    return 'emote_sweat'
  }
  const activeId = props.playingActorId ?? props.combat.combatants[props.combat.turn]?.id
  if (activeId === c.id && c.maxHp > 0 && c.hp / c.maxHp >= 0.7 && hasCharExtraPose(sid, 'emote_smirk')) {
    return 'emote_smirk'
  }
  return 'emote_normal'
}

function miniAvatar(c: Combatant): string | null {
  const st = game.state
  const outfitContext = st ? { state: st, area: game.area } : undefined
  if (c.side === 'party') {
    if (c.id === 'pc') {
      const pc = st?.pc
      const sid = pc ? resolveCharSpriteId({ role: 'pc', classId: pc.class, gender: pc.gender, tags: pc.tags }) : 'hero'
      return charSpriteUrl(sid, emotePoseFor(c, sid))
    }
    const m = st?.party.find((x) => x.id === c.id)
    if (m) {
      const sid = resolveCharSpriteId({ id: c.npcId ?? m.id, role: 'party', classId: m.class, gender: m.gender, tags: m.tags, outfitContext })
      return charSpriteUrl(sid, emotePoseFor(c, sid))
    }
    const npc = c.npcId ? st?.npcs?.[c.npcId] : undefined
    if (npc) {
      const sid = classifyNpcSprite(npc, { outfitContext }).spriteId
      return charSpriteUrl(sid, emotePoseFor(c, sid))
    }
    const sid = resolveCharSpriteId({ id: c.npcId ?? c.id, role: 'party', classId: 'fighter', gender: 'male', outfitContext })
    return charSpriteUrl(sid, emotePoseFor(c, sid))
  }
  if (c.defId && enemies[c.defId]) {
    const d = monsterDraw({ ...enemies[c.defId]!, id: c.defId })
    if ('img' in d) return d.img
    return null
  }
  const npc = c.npcId ? st?.npcs?.[c.npcId] : undefined
  if (npc) {
    const sid = classifyNpcSprite(npc, { outfitContext }).spriteId
    return charSpriteUrl(sid, emotePoseFor(c, sid))
  }
  return null
}
</script>

<template>
  <div class="turn-bar" aria-label="行動順序滾動條">
    <span class="bar-label small muted">
      <GameIcon name="d20" :size="13" />
      <span>行動軸</span>
    </span>
    <div class="track-viewport">
      <div class="turn-track">
        <div
          v-for="item in items"
          :key="item.key"
          :ref="(el) => setSlotEl(item.key, el)"
          class="track-slot"
        >
          <!-- 下一回合分隔提示框（固定 key，隨隊列絲滑平移） -->
          <div v-if="item.kind === 'round'" class="round-divider" :title="`第 ${item.round} 回合開始`">
            <span class="rd-flag">⚑</span>
            <span class="rd-txt">第 {{ item.round }} 回合</span>
          </div>

          <!-- 單位行動卡 -->
          <div
            v-else
            class="turn-card"
            :class="[
              item.unit.side,
              {
                'ally-auto': !!item.unit.autoAlly,
                'is-dying': isDying(item.unit),
                current: item.current,
                'next-round': item.nextRound,
                picked: isDeploy && deployPick === item.unit.id,
                boosted: item.initDelta > 0,
                slowed: item.initDelta < 0,
              },
            ]"
            :title="`${item.unit.name}${isDying(item.unit) ? `（瀕死 HP ${item.unit.hp}/${item.unit.maxHp}・輪到時進行瀕死檢定）` : ''}${item.unit.autoAlly ? '（合戰綠框友軍・自動作戰）' : ''}｜即時先攻 ${item.unit.initiative}${item.initDelta ? `（狀態 ${item.initDelta > 0 ? '+' : ''}${item.initDelta}）` : ''}｜移動力 ${item.unit.moveMax ?? moveRangeFor(item.unit.attrs.dex)} 格`"
            @click="isDeploy && item.unit.side === 'party' && !item.unit.autoAlly ? emit('pick', item.unit.id) : undefined"
          >
            <span v-if="item.current" class="now-arrow" aria-hidden="true">▼</span>
            <img v-if="miniAvatar(item.unit)" class="mini-av" :class="{ pixel: item.unit.side === 'party' }" :src="miniAvatar(item.unit)!" alt="" draggable="false" />
            <span class="tc-name">{{ item.unit.name }}</span>
            <span v-if="isDying(item.unit)" class="tc-dying">瀕死</span>
            <span class="tc-init">
              {{ item.unit.initiative }}
              <b v-if="item.initDelta > 0" class="delta up">+{{ item.initDelta }}</b>
              <b v-else-if="item.initDelta < 0" class="delta down">{{ item.initDelta }}</b>
            </span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.turn-bar {
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 8px;
  background: linear-gradient(90deg, #16110de8, #0f0c0ae0);
  border: 1px solid #d4a65655;
  border-radius: 5px;
  min-height: 38px;
  overflow: visible;
}

.bar-label {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
  padding-right: 6px;
  border-right: 1px solid #ffffff1a;
}

/* 保留上下浮動空間，讓名牌弧線滑動到隊尾時不被裁切 */
.track-viewport {
  flex: 1;
  min-width: 0;
  overflow-x: auto;
  overflow-y: visible;
  scrollbar-width: none;
  margin: -12px 0;
  padding: 14px 2px;
}
.track-viewport::-webkit-scrollbar { display: none; }

.turn-track {
  position: relative;
  display: flex;
  align-items: center;
  gap: 6px;
  width: max-content;
}

.track-slot {
  position: relative;
  flex: none;
  will-change: transform;
}

.turn-card {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 8px 3px 5px;
  border-radius: 4px;
  font-size: 12px;
  border: 1px solid #ffffff20;
  background: #1d1713;
  white-space: nowrap;
  user-select: none;
  transition: border-color 0.35s ease, box-shadow 0.35s ease, opacity 0.4s ease, filter 0.4s ease;
}
.turn-card.party {
  border-color: #5b9bd599;
  background: linear-gradient(180deg, #1b314a, #122133);
  color: #e4f2ff;
  cursor: pointer;
}
.turn-card.party.ally-auto {
  border-color: #52d178cc;
  background: linear-gradient(180deg, #173a25, #0e2618);
  color: #d9ffe5;
  cursor: default;
}
.turn-card.enemy {
  border-color: #cf564899;
  background: linear-gradient(180deg, #3e1b18, #28110f);
  color: #ffe0db;
}
.turn-card.next-round {
  opacity: 0.62;
  filter: saturate(0.75);
}
.turn-card.current {
  opacity: 1;
  filter: none;
  border-color: #ffd66b;
  box-shadow: 0 0 0 1px #ffd66b, 0 0 12px #f5c34b77;
  font-weight: 800;
}
.turn-card.picked {
  border-color: #70e2ff;
  box-shadow: 0 0 9px #70e2ff88;
}
.turn-card.boosted {
  box-shadow: inset 0 0 0 1px #67eb8a88, 0 0 10px #4ad97044;
}
.turn-card.current.boosted {
  box-shadow: 0 0 0 1px #ffd66b, 0 0 12px #67eb8a88;
}
.turn-card.is-dying {
  border-color: #ff4d4d;
  background: linear-gradient(180deg, #4b1518f0, #2b0c0ef0);
  box-shadow: 0 0 8px #ff3b3b66, inset 0 0 6px #ff555533;
}
.tc-dying {
  padding: 0 4px;
  border-radius: 3px;
  background: #d92626;
  color: #fff3d6;
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.04em;
  line-height: 1.45;
  flex-shrink: 0;
}

.now-arrow {
  position: absolute;
  top: -8px;
  left: 50%;
  transform: translateX(-50%);
  font-size: 8px;
  color: #ffe075;
  text-shadow: 0 1px 3px #000;
  pointer-events: none;
}

.mini-av {
  width: 20px;
  height: 20px;
  border-radius: 3px;
  object-fit: cover;
  background: #0006;
  border: 1px solid #fff3;
}
.mini-av.pixel {
  object-fit: contain;
  image-rendering: pixelated;
}

.tc-name {
  max-width: 78px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tc-init {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-size: 11px;
  padding: 0 4px;
  border-radius: 3px;
  background: #0006;
  color: #e8dcc6;
}
.delta.up { color: #7af59b; font-size: 10px; }
.delta.down { color: #ff8e85; font-size: 10px; }

/* 下一回合分隔提示框 */
.round-divider {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 9px;
  border-radius: 4px;
  border: 1px dashed #e6b85c;
  background: linear-gradient(180deg, #3b2d15, #241b0c);
  color: #ffe399;
  font-size: 11.5px;
  font-weight: 800;
  letter-spacing: 0.05em;
  white-space: nowrap;
  box-shadow: inset 0 0 8px #f5c34b22;
}
.rd-flag { font-size: 11px; color: #ffd059; }
</style>

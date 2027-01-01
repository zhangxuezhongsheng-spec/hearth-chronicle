<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  DEBATE_CARDS,
  debateCardMeta,
  resolveCardStats,
  type DebateCardRarity,
  type DebateStyle,
} from '@/engine/debateCards'

const props = withDefaults(
  defineProps<{
    cardId: string
    upgradeLevel?: number
    /** 若為實時手牌，可傳入經減費／加費後的實際費用 */
    effectiveCost?: number
    customName?: string
    customIcon?: string
    customDesc?: string
    isAbility?: boolean
    isTemp?: boolean
    /** 爐石經典：可打出時外圈綻放翠綠魔法光暈 */
    playable?: boolean
    disabled?: boolean
    locked?: boolean
    /** 目標提示文字（如「🎯 虛榮愛聽好話」） */
    targetHint?: string
    /** 卡面尺寸規格：hand（對局手牌扇）| book（話術典籍古書陳列）| discover（戰後 3 選 1 發現大卡） */
    size?: 'hand' | 'book' | 'discover'
    /** 典籍中標記已編入張數（如 "2/2"） */
    deckBadge?: string
  }>(),
  {
    upgradeLevel: 0,
    size: 'hand',
    playable: false,
    disabled: false,
    locked: false,
  },
)

const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'

const def = computed(() => DEBATE_CARDS[props.cardId] ?? DEBATE_CARDS.lg_reason!)
const resolved = computed(() => resolveCardStats(props.cardId, props.upgradeLevel))
const meta = computed(() => debateCardMeta(def.value))

const displayCost = computed(() => props.effectiveCost ?? resolved.value.cost)
const costState = computed(() => {
  if (displayCost.value < resolved.value.cost) return 'buffed'
  if (displayCost.value > resolved.value.cost) return 'taxed'
  return 'normal'
})

const displayName = computed(() => props.customName ?? def.value.name)
const displayIcon = computed(() => props.customIcon ?? meta.value.icon)
const upgradeBonusText = computed(() => {
  if (props.customDesc || props.upgradeLevel <= 0) return ''
  const baseEff = def.value.effect
  const upgEff = resolved.value.effect
  const parts: string[] = []
  const diffLogic = (upgEff.logicDmg ?? 0) - (baseEff.logicDmg ?? 0)
  const diffIntim = (upgEff.intimidateDmg ?? 0) - (baseEff.intimidateDmg ?? 0)
  const diffCharm = (upgEff.charmGain ?? 0) - (baseEff.charmGain ?? 0)
  const diffArg = (upgEff.argDmg ?? 0) - (baseEff.argDmg ?? 0)
  const diffComp = (upgEff.composure ?? 0) - (baseEff.composure ?? 0)
  const diffAtk = (upgEff.reduceEnemyAtk ?? 0) - (baseEff.reduceEnemyAtk ?? 0)
  const diffDom = (upgEff.gainDominance ?? 0) - (baseEff.gainDominance ?? 0)
  const diffDraw = (upgEff.draw ?? 0) - (baseEff.draw ?? 0)
  const diffCost = resolved.value.cost - def.value.cost
  if (diffLogic > 0) parts.push(`邏輯+${diffLogic}`)
  if (diffIntim > 0) parts.push(`威懾+${diffIntim}`)
  if (diffCharm > 0) parts.push(`心防+${diffCharm}`)
  if (diffArg > 0) parts.push(`破論+${diffArg}`)
  if (diffComp > 0) parts.push(`+${diffComp} 冷靜`)
  if (diffAtk > 0) parts.push(`降攻+${diffAtk}`)
  if (diffDom > 0) parts.push(`氣勢+${diffDom}`)
  if (diffDraw > 0) parts.push(`抽牌+${diffDraw}`)
  if (diffCost < 0) parts.push(`費用${diffCost}`)
  return parts.length ? `【精煉：${parts.join('、')}】` : ''
})
const displayDesc = computed(() => props.customDesc ?? def.value.desc)
const typeLabel = computed(() => (props.isAbility ? '技能卡' : meta.value.typeLabel))

const rarity = computed<DebateCardRarity>(() => {
  if (props.isAbility) return 'rare'
  return def.value.rarity
})

const rarityLabel: Record<DebateCardRarity, string> = {
  common: '普通',
  uncommon: '精良',
  rare: '稀有',
  epic: '傳說',
}

const styleKey = computed<DebateStyle | 'ability' | 'junk'>(() => {
  if (def.value.source === 'junk') return 'junk'
  if (props.isAbility) return 'ability'
  return def.value.style
})

const artFallback = ref(false)
watch(() => props.cardId, () => { artFallback.value = false })

const fallbackArtUrl = computed(() => `${BASE}assets/debate/cards/card_${styleKey.value}.jpg`)
const artUrl = computed(() => {
  if (!artFallback.value && !props.isAbility && def.value.art) {
    return `${BASE}assets/debate/cards/${def.value.art}`
  }
  return fallbackArtUrl.value
})
function onArtError() {
  artFallback.value = true
}
</script>

<template>
  <div
    class="hs-card"
    :class="[
      `sz-${size}`,
      `st-${styleKey}`,
      `rar-${rarity}`,
      {
        playable: playable && !disabled,
        disabled,
        locked,
        legendary: rarity === 'epic',
      },
    ]"
  >
    <!-- 爐石經典：可打出翠綠呼吸光暈 / 傳說橙金光環 -->
    <div v-if="playable && !disabled" class="hs-playable-glow" aria-hidden="true" />
    <div v-if="rarity === 'epic' && !locked" class="hs-legendary-shimmer" aria-hidden="true" />

    <!-- 傳說橙卡專屬：頂部立體雕塑盤龍邊框（1:1 致敬爐石傳說橙卡龍框！） -->
    <svg v-if="rarity === 'epic'" class="hs-dragon-crest" viewBox="0 0 220 96" aria-hidden="true">
      <defs>
        <linearGradient id="dragonGold" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#fff4bf" />
          <stop offset="35%" stop-color="#e3a93d" />
          <stop offset="75%" stop-color="#9e6215" />
          <stop offset="100%" stop-color="#5c3407" />
        </linearGradient>
        <linearGradient id="dragonScale" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#c99546" />
          <stop offset="100%" stop-color="#4e3010" />
        </linearGradient>
      </defs>
      <!-- 龍身盤踞拱頂與右緣 -->
      <path
        d="M52,32 C76,8 134,6 168,26 C188,38 202,60 206,88 L192,84 C188,62 178,44 160,34 C132,18 82,20 62,38 Z"
        fill="url(#dragonScale)"
        stroke="#2b1706"
        stroke-width="2.5"
      />
      <!-- 龍脊背尖刺 -->
      <path
        d="M84,17 L90,6 L98,15 L108,4 L116,14 L128,4 L136,16 L150,9 L156,22 L171,19 L174,33 L190,34 L188,48 L204,54 L196,67 L211,76 L196,84"
        fill="url(#dragonGold)"
        stroke="#2b1706"
        stroke-width="2"
        stroke-linejoin="round"
      />
      <!-- 昂首龍頭與銳目 -->
      <path
        d="M68,28 C58,20 44,21 36,30 C44,32 49,31 54,35 C46,38 40,42 42,46 C52,44 63,41 72,36 Z"
        fill="url(#dragonGold)"
        stroke="#2b1706"
        stroke-width="2.2"
        stroke-linejoin="round"
      />
      <circle cx="52" cy="29" r="2.4" fill="#ff5412" />
      <!-- 展翅龍翼 -->
      <path
        d="M158,29 C174,10 198,10 212,24 C198,25 188,31 180,40 C192,38 202,42 210,50 C195,50 185,54 176,60 Z"
        fill="url(#dragonGold)"
        stroke="#2b1706"
        stroke-width="2"
        stroke-linejoin="round"
      />
    </svg>

    <!-- 外層立體雕花金屬牌框 -->
    <div class="hs-frame">
      <!-- 四角金屬鉚釘裝飾 -->
      <span class="rivet tl" /><span class="rivet tr" /><span class="rivet bl" /><span class="rivet br" />

      <!-- 左上角：爐石立體六邊多面體法力水晶 -->
      <div class="hs-mana-crystal" :class="[`cost-${costState}`, { unaffordable: disabled && !locked }]">
        <svg viewBox="0 0 46 52" class="mana-svg" aria-hidden="true">
          <defs>
            <linearGradient id="manaGem" x1="20%" y1="0%" x2="80%" y2="100%">
              <stop offset="0%" stop-color="#87e0ff" />
              <stop offset="40%" stop-color="#2580e8" />
              <stop offset="100%" stop-color="#0d3278" />
            </linearGradient>
          </defs>
          <polygon points="23,2 43,14 43,38 23,50 3,38 3,14" fill="url(#manaGem)" stroke="#e8f6ff" stroke-width="2.6" />
          <polygon points="23,6 37,15 23,24 9,15" fill="rgba(255,255,255,0.34)" />
          <polygon points="23,24 37,15 37,35 23,45" fill="rgba(5,20,60,0.28)" />
        </svg>
        <span class="mana-num">{{ displayCost }}</span>
      </div>

      <!-- 典籍編入角標（僅典籍模式顯示） -->
      <span v-if="deckBadge" class="hs-deck-badge">{{ deckBadge }}</span>

      <!-- 上部：高精奇幻油畫插畫拱窗 -->
      <div class="hs-art-frame">
        <div class="hs-art-inner">
          <img :src="artUrl" alt="" class="hs-art-img" loading="lazy" @error="onArtError" />
          <div class="hs-art-vignette" />
          <span class="hs-art-emblem" :title="typeLabel">{{ displayIcon }}</span>
        </div>
      </div>

      <!-- 中央：爐石經典微彎立體羊皮紙捲軸卡名橫幅 -->
      <div class="hs-ribbon-wrap">
        <div class="hs-ribbon">
          <span class="hs-title">
            {{ displayName }}
            <em v-if="upgradeLevel > 0" class="hs-upg">{{ '+'.repeat(upgradeLevel) }}</em>
          </span>
        </div>

        <!-- 捲軸正下方：立體金屬爪鑲四檔稀有度寶石（白／藍／紫／橙一眼可辨！） -->
        <div class="hs-rarity-socket" :title="`稀有度：${rarityLabel[rarity]}`">
          <span class="hs-rarity-gem" :class="`gem-${rarity}`" />
        </div>
      </div>

      <!-- 下部：古舊羊皮紙效果說明板 -->
      <div class="hs-parchment">
        <p class="hs-desc">
          {{ displayDesc }}<span v-if="upgradeBonusText" class="hs-upg-bonus"> {{ upgradeBonusText }}</span>
        </p>
        <div class="hs-footer-row">
          <span class="hs-kind-tag">{{ typeLabel }}</span>
          <span v-if="targetHint" class="hs-target-hint">{{ targetHint }}</span>
          <span v-else-if="meta.buildLabel && !isAbility" class="hs-build-tag">{{ meta.buildLabel }}</span>
          <span v-if="def.effect.exhaust || isTemp" class="hs-exhaust-tag">✨消耗</span>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.hs-card {
  position: relative;
  display: inline-flex;
  flex-direction: column;
  user-select: none;
  box-sizing: border-box;
  font-family: 'Noto Serif TC', 'LXGW WenKai TC', Georgia, serif;
}

/* 三檔標準卡牌比例（忠實還原爐石厚實高貴比例！） */
.hs-card.sz-hand { width: 158px; height: 224px; }
.hs-card.sz-book { width: 176px; height: 248px; }
.hs-card.sz-discover { width: 204px; height: 288px; }

.hs-card.locked { filter: grayscale(0.75) brightness(0.66); opacity: 0.78; }
.hs-card.disabled:not(.locked) { filter: saturate(0.42) brightness(0.76); }

/* 爐石經典翠綠可出牌魔法光暈 */
.hs-playable-glow {
  position: absolute; inset: -4px; border-radius: 16px; pointer-events: none; z-index: 0;
  box-shadow: 0 0 14px 3px rgba(56, 240, 108, 0.85), 0 0 28px 4px rgba(24, 212, 96, 0.45);
  border: 2.5px solid #59ff88;
  animation: greenPulse 1.8s ease-in-out infinite;
}
@keyframes greenPulse {
  0%, 100% { opacity: 0.86; }
  50% { opacity: 1; box-shadow: 0 0 18px 4px rgba(72, 255, 124, 0.98), 0 0 34px 6px rgba(30, 224, 104, 0.58); }
}

/* 傳說橙卡流動金箔掃光 */
.hs-legendary-shimmer {
  position: absolute; inset: -3px; border-radius: 16px; pointer-events: none; z-index: 0;
  box-shadow: 0 0 16px rgba(255, 174, 42, 0.72);
  border: 2px solid rgba(255, 206, 94, 0.85);
}

/* 傳說盤龍頂框 */
.hs-dragon-crest {
  position: absolute; top: -18px; right: -14px; width: 108%; height: auto;
  z-index: 9; pointer-events: none;
  filter: drop-shadow(0 4px 6px rgba(0, 0, 0, 0.65));
}

/* 外層立體雕花金屬牌框 */
.hs-frame {
  position: relative; z-index: 2; width: 100%; height: 100%;
  border-radius: 14px; padding: 7px 7px 8px;
  display: flex; flex-direction: column;
  border: 3px solid #967241;
  background: linear-gradient(155deg, #63492c 0%, #3b2817 48%, #24170c 100%);
  box-shadow:
    0 12px 26px rgba(0, 0, 0, 0.58),
    inset 0 2px 3px rgba(255, 232, 178, 0.42),
    inset 0 -3px 6px rgba(0, 0, 0, 0.65);
  box-sizing: border-box;
}

/* 流派金屬卡框色系 */
.st-logic .hs-frame {
  border-color: #4f94db;
  background: linear-gradient(155deg, #27538a 0%, #173257 52%, #0e1e36 100%);
}
.st-intimidate .hs-frame {
  border-color: #d95238;
  background: linear-gradient(155deg, #7d2519 0%, #4d150e 52%, #2b0a07 100%);
}
.st-charm .hs-frame {
  border-color: #df63a1;
  background: linear-gradient(155deg, #7a2654 0%, #4d1534 52%, #2b0a1d 100%);
}
.st-neutral .hs-frame {
  border-color: #b89154;
  background: linear-gradient(155deg, #695035 0%, #42301e 52%, #24190f 100%);
}
.st-ability .hs-frame {
  border-color: #f4c14e;
  background: linear-gradient(155deg, #875d1b 0%, #52340b 52%, #2e1b04 100%);
}
.st-junk .hs-frame {
  border-color: #6b7280;
  background: linear-gradient(155deg, #4b5059 0%, #2f333a 52%, #1d2024 100%);
}

/* 稀有度邊框額外豪華強化（讓四檔稀有度遠看一眼就分清！） */
.rar-uncommon .hs-frame {
  box-shadow: 0 12px 26px rgba(0, 0, 0, 0.58), inset 0 0 0 1.5px rgba(102, 184, 255, 0.55);
}
.rar-rare .hs-frame {
  border-color: #b46cff;
  box-shadow: 0 12px 28px rgba(72, 20, 128, 0.55), inset 0 0 0 1.5px rgba(212, 148, 255, 0.62);
}
.rar-epic .hs-frame {
  border-color: #f8be4a;
  box-shadow: 0 14px 32px rgba(176, 98, 12, 0.62), inset 0 0 0 2px rgba(255, 224, 130, 0.72);
}

/* 四角金屬鉚釘 */
.rivet {
  position: absolute; width: 6px; height: 6px; border-radius: 50%; z-index: 4;
  background: radial-gradient(circle at 35% 35%, #fff0c2, #875c24);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.7);
}
.rivet.tl { top: 4px; left: 4px; }
.rivet.tr { top: 4px; right: 4px; }
.rivet.bl { bottom: 4px; left: 4px; }
.rivet.br { bottom: 4px; right: 4px; }

/* 左上角立體多面體法力水晶 */
.hs-mana-crystal {
  position: absolute; top: -11px; left: -11px; z-index: 10;
  width: 38px; height: 42px; display: grid; place-items: center;
  filter: drop-shadow(0 4px 7px rgba(0, 0, 0, 0.75));
}
.sz-discover .hs-mana-crystal { width: 44px; height: 48px; top: -13px; left: -13px; }
.mana-svg { position: absolute; inset: 0; width: 100%; height: 100%; }
.mana-num {
  position: relative; z-index: 2; font-size: 19px; font-weight: 900; color: #ffffff;
  text-shadow: -1.5px -1.5px 0 #091d42, 1.5px -1.5px 0 #091d42, -1.5px 1.5px 0 #091d42, 1.5px 1.5px 0 #091d42, 0 2px 4px #000;
}
.sz-discover .mana-num { font-size: 22px; }
.hs-mana-crystal.cost-buffed .mana-num { color: #7dff9c; }
.hs-mana-crystal.cost-taxed .mana-num,
.hs-mana-crystal.unaffordable .mana-num { color: #ff8080; }

.hs-deck-badge {
  position: absolute; top: 4px; right: 6px; z-index: 10;
  padding: 1px 7px; border-radius: 999px; font-size: 10.5px; font-weight: 900;
  background: rgba(20, 12, 6, 0.9); color: #ffe294; border: 1.5px solid #e0a848;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.55);
}

/* 上方奇幻油畫插畫拱窗 */
.hs-art-frame {
  flex: 0 0 47%; width: 100%; padding: 3px;
  border-radius: 44% 44% 8px 8px / 18% 18% 6px 6px;
  background: linear-gradient(180deg, #dfba6d, #704b1b);
  box-shadow: inset 0 2px 5px rgba(0, 0, 0, 0.6);
  box-sizing: border-box;
  overflow: hidden;
}
.hs-art-inner {
  position: relative; width: 100%; height: 100%;
  border-radius: 42% 42% 6px 6px / 16% 16% 5px 5px;
  overflow: hidden;
  background: radial-gradient(circle at 50% 40%, #4b3826, #1b120b);
}
.hs-art-img {
  width: 100%; height: 100%; object-fit: cover; display: block;
  transform: scale(1.04); transition: transform 0.35s ease;
}
.hs-card:hover .hs-art-img { transform: scale(1.12); }
.hs-art-vignette {
  position: absolute; inset: 0; pointer-events: none;
  box-shadow: inset 0 0 18px rgba(0, 0, 0, 0.62);
}
.hs-art-emblem {
  position: absolute; right: 5px; bottom: 5px; width: 22px; height: 22px; border-radius: 50%;
  display: grid; place-items: center; font-size: 12px;
  background: rgba(20, 12, 7, 0.8); border: 1px solid rgba(235, 190, 102, 0.7);
  box-shadow: 0 2px 5px rgba(0, 0, 0, 0.55);
}

/* 中央微彎立體羊皮紙捲軸卡名條 + 稀有度寶石爪鑲 */
.hs-ribbon-wrap {
  position: relative; z-index: 6; margin: -9px -4px 0;
  display: flex; flex-direction: column; align-items: center;
}
.hs-ribbon {
  width: 100%; padding: 3px 8px; border-radius: 50% / 14px;
  background: linear-gradient(180deg, #f7e4b5 0%, #d8ae61 52%, #a6782e 100%);
  border: 1.5px solid #4a2c0c;
  box-shadow: 0 4px 8px rgba(0, 0, 0, 0.55), inset 0 1px 1px rgba(255, 252, 232, 0.85);
  text-align: center; box-sizing: border-box;
}
.hs-title {
  display: block; font-size: 12px; font-weight: 900; color: #fffdf5;
  letter-spacing: 0.3px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  text-shadow: -1px -1px 0 #3a2007, 1px -1px 0 #3a2007, -1px 1px 0 #3a2007, 1px 1px 0 #3a2007, 0 2px 3px rgba(0, 0, 0, 0.8);
}
.sz-discover .hs-title { font-size: 14px; }
.hs-upg { font-style: normal; color: #fff275; margin-left: 2px; }

/* 四檔稀有度寶石爪鑲底座 */
.hs-rarity-socket {
  margin-top: -5px; width: 22px; height: 15px; border-radius: 50%;
  background: linear-gradient(180deg, #c9a157, #593b14);
  border: 1.5px solid #2b1806; display: grid; place-items: center;
  box-shadow: 0 2px 5px rgba(0, 0, 0, 0.65);
}
.hs-rarity-gem { width: 13px; height: 9px; border-radius: 50%; display: block; border: 1px solid rgba(255, 255, 255, 0.55); }
.gem-common {
  background: radial-gradient(circle at 35% 30%, #ffffff, #d9dce3 60%, #8c93a3);
}
.gem-uncommon {
  background: radial-gradient(circle at 35% 30%, #b8eaff, #2788f5 55%, #0e3d8c);
  box-shadow: 0 0 8px rgba(56, 168, 255, 0.9);
}
.gem-rare {
  background: radial-gradient(circle at 35% 30%, #f0c9ff, #a33dff 55%, #4d0d8a);
  box-shadow: 0 0 10px rgba(186, 85, 255, 0.95);
}
.gem-epic {
  background: radial-gradient(circle at 35% 30%, #fff4b8, #ff9914 52%, #b53d00);
  box-shadow: 0 0 12px rgba(255, 162, 32, 1);
  animation: gemGlow 1.6s ease-in-out infinite;
}
@keyframes gemGlow {
  0%, 100% { filter: brightness(1); }
  50% { filter: brightness(1.3); }
}

/* 底部古舊羊皮紙效果底板 */
.hs-parchment {
  flex: 1; margin-top: -4px; padding: 8px 7px 5px; border-radius: 6px 6px 9px 9px;
  background:
    radial-gradient(circle at 50% 30%, #f7ebd0 0%, #e7d1a3 72%, #d2b47c 100%);
  border: 1.5px solid #755329;
  box-shadow: inset 0 2px 8px rgba(74, 46, 16, 0.32);
  display: flex; flex-direction: column; justify-content: space-between;
  min-height: 0;
}
.hs-desc {
  margin: 0; text-align: center; font-size: 10.5px; line-height: 1.36; font-weight: 700;
  color: #2b1b0d; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical;
}
.hs-upg-bonus {
  color: #166534;
  font-weight: 900;
}
.sz-book .hs-desc { font-size: 11px; -webkit-line-clamp: 5; }
.sz-discover .hs-desc { font-size: 12.5px; line-height: 1.44; -webkit-line-clamp: 5; }

.hs-footer-row {
  display: flex; align-items: center; justify-content: space-between; gap: 4px;
  padding-top: 3px; border-top: 1px dashed rgba(117, 83, 41, 0.35);
  font-size: 9.5px; font-weight: 900;
}
.hs-kind-tag {
  padding: 0 6px; border-radius: 999px; background: #3d2712; color: #fae4b4;
}
.hs-target-hint {
  color: #9e380d; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 82px;
}
.hs-build-tag {
  color: #5c3712; font-weight: 900; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.hs-exhaust-tag { color: #7c3aed; white-space: nowrap; }
</style>

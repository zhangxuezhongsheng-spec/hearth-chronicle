<script setup lang="ts">
import { computed, ref } from 'vue'
import GameIcon from '@/components/ui/GameIcon.vue'
import { useGame } from '@/stores/game'
import { DEPRIVED_CAVE_BOSS_NAME } from '@/engine/deprivedPrologue'
import { leiaPortraitUrl, type LeiaMood } from '@/engine/leiaDefeatChat'
import { useCutsceneScript } from './useCutsceneScript'
import CutsceneAiBadge from './CutsceneAiBadge.vue'

const emit = defineEmits<{ done: [] }>()
const game = useGame()

const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'
const bossUrl = `${BASE}sprites/bosses/cave_bonebreaker_troll/portrait.webp`
const runeUrl = (mood: 'neutral' | 'serious') => `${BASE}portraits/rune/${mood}.webp`

const hasRune = computed(() => !!game.state?.party.some((m) => m.id === 'npc_rune'))
const leiaMember = computed(() => game.state?.party.find((m) => m.id === 'npc_leia'))
const leiaCanFight = computed(() => !!leiaMember.value && !leiaMember.value.nonCombatant && leiaMember.value.bond !== 'captive')

interface Beat {
  speaker: 'narrator' | 'rune' | 'leia'
  name: string
  text: string
  runeMood?: 'neutral' | 'serious'
  leiaMood?: LeiaMood
}

const beats = computed<Beat[]>(() => {
  const list: Beat[] = [
    {
      speaker: 'narrator',
      name: '洞窟深處',
      text: `穿過潮濕陰冷的岩道，中央溪島的火堆旁突然傳來沉重如雷的低吼——一頭身覆幽藍晶甲、手握尖刺石鎚的龐然巨怪【${DEPRIVED_CAVE_BOSS_NAME}】正蟄伏在那裡！它腳邊散落著一隻染血木箱，隱約透出藍色精良武器的微光。`,
      runeMood: 'serious',
      leiaMood: 'surprised',
    },
  ]

  if (hasRune.value) {
    list.push({
      speaker: 'rune',
      name: '魯恩',
      text: '「噓——停步！前面那頭是『晶甲洞窟巨魔・碎骨者』！看旁邊那隻箱子和殘破行囊，八成是先前哪個倒霉的冒險者死在這兒留下的遺物——裡頭肯定藏著好武器和藥水。」',
      runeMood: 'serious',
      leiaMood: 'combat',
    })
    if (leiaCanFight.value) {
      list.push({
        speaker: 'rune',
        name: '魯恩',
        text: '「這是條可選的支線——咱們可以悄悄躲開它直接繞去出口。不過現在連百夫長小姐都跟我們並肩作戰，三人聯手拿下這頭巨魔綽綽有餘！」',
        runeMood: 'neutral',
        leiaMood: 'combat',
      })
      list.push({
        speaker: 'leia',
        name: '蕾婭',
        text: '「哼，區區一頭洞窟孽畜罷了。有本官在側翼壓陣、配合你們兩個，拿下它輕而易舉——要搶下那位冒險者的遺物，還是悄悄繞過去，你來下令吧。」',
        runeMood: 'neutral',
        leiaMood: 'smile',
      })
    } else {
      list.push({
        speaker: 'rune',
        name: '魯恩',
        text: '「我得實話提醒你：這怪物皮糙肉厚、力大無窮，**咱們沒必要硬拼，悄悄躲開它繞道去出口就行**。不過要是你想賭一把拿那位冒險者留下的藍色武器和藥水……有我在，咱倆抓準地形高低差咬牙硬撐，**勉強也能拚贏**！」',
        runeMood: 'neutral',
        leiaMood: 'angry',
      })
      if (leiaMember.value) {
        list.push({
          speaker: 'leia',
          name: '蕾婭',
          text: '「喂！別忘了我現在被綁著根本沒法拔劍！你們兩個要是去送死，可別把本官也拖下水！」',
          runeMood: 'neutral',
          leiaMood: 'angry',
        })
      }
    }
  } else {
    list.push({
      speaker: 'narrator',
      name: '危險預警',
      text: '魯恩不在身邊，眼前這頭【晶甲洞窟巨魔・碎骨者】散發出令人窒息的壓迫感。憑你現在孤身一人硬闖幾乎必敗無疑——強烈建議悄悄躲開它、沿岩道繞往東方洞口！',
      leiaMood: 'surprised',
    })
  }

  return list
})

const idx = ref(0)

// 過場動畫的通用 AI 演出層：進入即自動用「過場動畫」來源潤色旁白與台詞，
// 先播預設台詞，AI 回來後無縫替換；等太久會亮提示，可重試或改回預設。
const { noticeVisible, elapsedMs, retry, useFallback, textAt } = useCutsceneScript({
  sceneId: 'cave_boss_intro',
  context: () => {
    const who = [hasRune.value ? '魯恩' : '', leiaMember.value ? '蕾婭（' + (leiaCanFight.value ? '可戰' : '被綁縛無法拔劍') + '）' : ''].filter(Boolean).join('、')
    return `灰石堡外幽暗洞窟的中央溪島，主角${who ? '與' + who + '同行' : '孤身一人'}，火堆旁蟄伏著身覆幽藍晶甲的支線首領【${DEPRIVED_CAVE_BOSS_NAME}】，牠腳邊散落著冒險者遺留的染血木箱。這一幕是遭遇前的預警演出，魯恩與蕾婭正在說服或警告主角「繞开」或「迎戰」。`
  },
  beats,
})
const cur = computed(() => {
  const base = beats.value[Math.min(idx.value, beats.value.length - 1)]!
  return { ...base, text: textAt(idx.value) || base.text }
})
const atEnd = computed(() => idx.value >= beats.value.length - 1)
const currentRuneMood = computed(() => cur.value.runeMood ?? 'serious')
const currentLeiaMood = computed<LeiaMood>(() => cur.value.leiaMood ?? 'combat')

function nextBeat() {
  if (!atEnd.value) idx.value++
}

function chooseAvoid() {
  game.avoidCaveBoss()
  emit('done')
}

function chooseFight() {
  game.startCaveBossCombat()
  emit('done')
}
</script>

<template>
  <div class="cave-cutscene" role="dialog" aria-modal="true" aria-label="灰石堡外幽暗洞窟・支線首領遭遇">
    <div class="cut-topbar">
      <div class="top-left">
        <span class="cut-badge">
          <GameIcon name="warning" :size="13" />
          灰石堡外幽暗洞窟・支線首領遭遇
        </span>
        <span class="hint-pill">
          {{ leiaCanFight ? '隊伍戰力：3 人（穩操勝券）' : hasRune ? '隊伍戰力：2 人（勉強可戰）' : '隊伍戰力：單人（極度危險）' }}
        </span>
      </div>
      <button type="button" class="skip-btn" @click="chooseAvoid">
        直接悄悄躲開
      </button>
    </div>

    <!-- 上半部：洞窟晶光視覺舞台（左側夥伴立繪 + 右側晶甲巨魔 Boss） -->
    <div class="gal-stage" @click="nextBeat">
      <div class="cave-bg" aria-hidden="true">
        <div class="crystal-glow" />
        <div class="ember-glow" />
        <div class="stage-vignette" />
      </div>

      <div class="cast-row">
        <div v-if="hasRune" class="actor-slot rune" :class="{ active: cur.speaker === 'rune', dim: cur.speaker !== 'rune' && cur.speaker !== 'narrator' }">
          <img :src="runeUrl(currentRuneMood)" alt="魯恩" class="actor-bust" draggable="false" />
        </div>
        <div v-if="leiaMember" class="actor-slot leia" :class="{ active: cur.speaker === 'leia', dim: cur.speaker !== 'leia' && cur.speaker !== 'narrator' }">
          <img :src="leiaPortraitUrl(currentLeiaMood)" alt="蕾婭" class="actor-bust" draggable="false" />
        </div>
        <div class="actor-slot boss" :class="{ active: cur.speaker === 'narrator' }">
          <img :src="bossUrl" :alt="DEPRIVED_CAVE_BOSS_NAME" class="boss-bust" draggable="false" />
          <div class="boss-tag">💀 支線首領・{{ DEPRIVED_CAVE_BOSS_NAME }}</div>
        </div>
      </div>
    </div>

    <!-- 下半部：Galgame 對話與分支選項 -->
    <div class="gal-panel">
      <div class="speaker-line">
        <span class="speaker-name" :class="cur.speaker">{{ cur.name }}</span>
        <span class="progress-dots">{{ idx + 1 }} / {{ beats.length }}</span>
      </div>
      <p class="dialogue-text">{{ cur.text }}</p>

      <div class="action-bar">
        <template v-if="!atEnd">
          <span class="tip-text">點擊畫面或按下「繼續」推進對話</span>
          <button type="button" class="btn-primary" @click="nextBeat">繼續 →</button>
        </template>
        <template v-else>
          <button type="button" class="btn-avoid" @click="chooseAvoid">
            悄悄躲開它（繞行支線・安全前往出口）
          </button>
          <button type="button" class="btn-fight" @click="chooseFight">
            拔出武器，迎戰{{ DEPRIVED_CAVE_BOSS_NAME }}！（擊敗掉落藍色武器寶箱）
          </button>
        </template>
      </div>
    </div>

    <CutsceneAiBadge :visible="noticeVisible" :elapsed-ms="elapsedMs" @retry="retry" @skip="useFallback" />
  </div>
</template>

<style scoped>
.cave-cutscene {
  position: fixed;
  inset: 0;
  z-index: 955;
  display: flex;
  flex-direction: column;
  background: #0a0c13;
  color: #efe6d5;
  font-family: var(--font-body, "Noto Serif TC", "Microsoft JhengHei", serif);
  overflow: hidden;
}
.cut-topbar {
  position: absolute;
  top: 12px;
  left: 16px;
  right: 16px;
  z-index: 10;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.top-left { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.cut-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 12px;
  border-radius: 999px;
  background: rgba(16, 20, 32, 0.86);
  border: 1px solid rgba(124, 198, 240, 0.5);
  color: #b8e4ff;
  font-size: 12px;
}
.hint-pill {
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(42, 26, 22, 0.84);
  border: 1px solid rgba(232, 174, 108, 0.48);
  color: #f4d29a;
  font-size: 11.5px;
}
.skip-btn {
  padding: 5px 14px;
  border-radius: 999px;
  border: 1px solid rgba(220, 214, 198, 0.35);
  background: rgba(20, 22, 28, 0.8);
  color: #dcd4c0;
  font-size: 12px;
  cursor: pointer;
}
.skip-btn:hover { background: rgba(54, 46, 36, 0.9); color: #fff; }

.gal-stage {
  position: fixed;
  inset: 0;
  z-index: 1;
  width: 100%;
  height: 100%;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  overflow: hidden;
  cursor: pointer;
}
.cave-bg {
  position: absolute;
  inset: 0;
  background:
    radial-gradient(ellipse 46% 64% at 72% 48%, rgba(72, 152, 208, 0.28) 0%, transparent 70%),
    radial-gradient(ellipse 40% 50% at 28% 58%, rgba(196, 118, 52, 0.2) 0%, transparent 70%),
    linear-gradient(180deg, #0d121d 0%, #151722 60%, #0d0c12 100%);
}
.stage-vignette {
  position: absolute;
  inset: 0;
  background: radial-gradient(ellipse at center, transparent 42%, rgba(5, 6, 10, 0.84) 100%);
}
.cast-row {
  position: relative;
  z-index: 2;
  width: min(1240px, 96vw);
  height: 100%;
  display: flex;
  align-items: flex-end;
  justify-content: space-around;
  gap: 12px;
  padding: 24px 16px 0;
}
.actor-slot {
  position: relative;
  height: 100%;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  transition: transform 0.42s cubic-bezier(0.22, 1, 0.36, 1), filter 0.42s ease, opacity 0.42s ease;
}
.actor-slot.active {
  transform: translateY(-4px) scale(1.02);
  filter: drop-shadow(0 16px 34px rgba(0, 0, 0, 0.72));
}
.actor-slot.dim {
  filter: brightness(0.62) saturate(0.82);
  opacity: 0.84;
}
.actor-bust {
  height: min(92dvh, 880px);
  max-height: 94dvh;
  width: auto;
  object-fit: contain;
  user-select: none;
}
.boss-bust {
  height: min(82dvh, 760px);
  max-height: 88dvh;
  width: auto;
  object-fit: contain;
  filter: drop-shadow(0 0 28px rgba(84, 190, 245, 0.35));
  user-select: none;
}
.boss-tag {
  position: absolute;
  bottom: 220px;
  left: 50%;
  transform: translateX(-50%);
  white-space: nowrap;
  padding: 4px 12px;
  border-radius: 999px;
  background: rgba(14, 18, 28, 0.84);
  border: 1px solid rgba(124, 198, 245, 0.55);
  color: #c8ebff;
  font-size: 12px;
  font-weight: 700;
}

.gal-panel {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 6;
  min-height: 205px;
  padding: 18px clamp(18px, 6vw, 72px) 22px;
  background: linear-gradient(180deg, rgba(12, 11, 16, 0.38) 0%, rgba(9, 9, 14, 0.68) 100%);
  border-top: 1px solid rgba(232, 198, 132, 0.3);
  backdrop-filter: blur(5px);
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.speaker-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.speaker-name {
  display: inline-block;
  padding: 3px 14px;
  border-radius: 999px;
  font-size: 13px;
  font-weight: 700;
  background: rgba(74, 54, 30, 0.85);
  border: 1px solid rgba(232, 192, 114, 0.55);
  color: #fce8bc;
}
.speaker-name.rune { background: rgba(46, 62, 78, 0.88); border-color: rgba(132, 182, 224, 0.55); color: #d8eeff; }
.speaker-name.leia { background: rgba(94, 34, 42, 0.88); border-color: rgba(232, 134, 142, 0.55); color: #ffdce0; }
.progress-dots { font-size: 12px; color: #b6aa94; }

.dialogue-text {
  margin: 0;
  font-size: 15.5px;
  line-height: 1.75;
  color: #f4ebd8;
  min-height: 62px;
}
.action-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
}
.tip-text { margin-right: auto; font-size: 12px; color: #a89c86; }
.btn-primary, .btn-avoid, .btn-fight {
  padding: 9px 18px;
  border-radius: 8px;
  font-size: 13.5px;
  font-weight: 700;
  cursor: pointer;
  transition: filter 0.15s ease, transform 0.15s ease;
}
.btn-primary {
  border: 1px solid #f0c975;
  background: linear-gradient(135deg, #b87e2d, #8d581a);
  color: #fff8e8;
}
.btn-avoid {
  border: 1px solid rgba(154, 196, 174, 0.58);
  background: rgba(30, 56, 48, 0.92);
  color: #daf7e8;
}
.btn-fight {
  border: 1px solid rgba(240, 128, 114, 0.72);
  background: linear-gradient(135deg, #a8322e, #741e20);
  color: #ffe8e6;
}
.btn-primary:hover, .btn-avoid:hover, .btn-fight:hover {
  filter: brightness(1.12);
  transform: translateY(-1px);
}

@media (max-width: 768px), (max-height: 500px) and (pointer: coarse) {
  .gal-panel {
    min-height: 175px;
    padding: 12px 14px max(14px, env(safe-area-inset-bottom, 0px));
    gap: 8px;
  }
  .dialogue-text { font-size: 14.5px; line-height: 1.65; min-height: 48px; }
  .action-bar { gap: 7px; }
  .tip-text { flex-basis: 100%; font-size: 11px; }
  .btn-primary, .btn-avoid, .btn-fight { flex: 1 1 auto; min-height: 42px; padding: 8px 12px; font-size: 13px; }
}
@media (max-height: 500px) and (pointer: coarse) {
  .gal-panel { min-height: 135px; padding: 9px 14px max(10px, env(safe-area-inset-bottom, 0px)); }
  .dialogue-text { font-size: 13.5px; min-height: 36px; }
  .btn-primary, .btn-avoid, .btn-fight { min-height: 36px; }
}
</style>

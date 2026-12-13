<script setup lang="ts">
import { computed, ref } from 'vue'
import { useGame } from '@/stores/game'
import { DEPRIVED_CAVE_BOSS_NAME } from '@/engine/deprivedPrologue'
import { leiaPortraitUrl, type LeiaMood } from '@/engine/leiaDefeatChat'
import { runePortraitUrl, type RuneMood } from '@/engine/runePortrait'
import { useCutsceneScript } from './useCutsceneScript'
import GalgameCutsceneShell, { type GalgameActor } from './GalgameCutsceneShell.vue'

const emit = defineEmits<{ done: [] }>()
const game = useGame()

const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'
const bossUrl = `${BASE}sprites/bosses/cave_bonebreaker_troll/portrait.webp`

const hasRune = computed(() => !!game.state?.party.some((m) => m.id === 'npc_rune'))
const leiaMember = computed(() => game.state?.party.find((m) => m.id === 'npc_leia'))
const leiaCanFight = computed(() => !!leiaMember.value && !leiaMember.value.nonCombatant && leiaMember.value.bond !== 'captive')

interface Beat {
  speaker: 'narrator' | 'rune' | 'leia'
  name: string
  text: string
  runeMood?: RuneMood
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
        runeMood: 'smirk',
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
        runeMood: 'worried',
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

const { noticeVisible, elapsedMs, retry, useFallback, textAt } = useCutsceneScript({
  sceneId: 'cave_boss_intro',
  context: () => {
    const who = [hasRune.value ? '魯恩' : '', leiaMember.value ? '蕾婭（' + (leiaCanFight.value ? '可戰' : '被綁縛無法拔劍') + '）' : ''].filter(Boolean).join('、')
    return `灰石堡外幽暗洞窟的中央溪島，主角${who ? '與' + who + '同行' : '孤身一人'}，火堆旁蟄伏著身覆幽藍晶甲的支線首領【${DEPRIVED_CAVE_BOSS_NAME}】，牠腳邊散落著冒險者遺留的染血木箱。這一幕是遭遇前的預警演出，魯恩與蕾婭正在說服或警告主角「繞開」或「迎戰」。`
  },
  beats,
})

const cur = computed(() => {
  const base = beats.value[Math.min(idx.value, beats.value.length - 1)]!
  return { ...base, text: textAt(idx.value) || base.text }
})
const atEnd = computed(() => idx.value >= beats.value.length - 1)

const actors = computed<GalgameActor[]>(() => {
  const list: GalgameActor[] = []
  if (hasRune.value) {
    list.push({
      id: 'rune',
      src: runePortraitUrl(cur.value.runeMood ?? 'serious'),
      alt: '魯恩',
      active: cur.value.speaker === 'rune',
      dim: cur.value.speaker !== 'rune' && cur.value.speaker !== 'narrator',
    })
  }
  if (leiaMember.value) {
    list.push({
      id: 'leia',
      src: leiaPortraitUrl(cur.value.leiaMood ?? 'combat'),
      alt: '蕾婭',
      active: cur.value.speaker === 'leia',
      dim: cur.value.speaker !== 'leia' && cur.value.speaker !== 'narrator',
    })
  }
  list.push({
    id: 'boss',
    src: bossUrl,
    alt: DEPRIVED_CAVE_BOSS_NAME,
    variant: 'boss',
    tag: `💀 支線首領・${DEPRIVED_CAVE_BOSS_NAME}`,
    active: cur.value.speaker === 'narrator',
  })
  return list
})

const hintPill = computed(() =>
  leiaCanFight.value ? '隊伍戰力：3 人（穩操勝券）' : hasRune.value ? '隊伍戰力：2 人（勉強可戰）' : '隊伍戰力：單人（極度危險）',
)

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
  <GalgameCutsceneShell
    aria-label="灰石堡外幽暗洞窟・支線首領遭遇"
    theme="cave"
    badge-text="灰石堡外幽暗洞窟・支線首領遭遇"
    badge-icon="warning"
    :hint-pill="hintPill"
    skip-label="直接悄悄躲開"
    :actors="actors"
    :speaker-name="cur.name"
    :speaker-tone="cur.speaker"
    :dialogue-text="cur.text"
    :progress-text="`${idx + 1} / ${beats.length}`"
    :fx-key="idx === 0 ? 'boss-roar' : `beat-${idx}`"
    :sfx="idx === 0 ? 'roar' : undefined"
    :shake="idx === 0 ? 'heavy' : undefined"
    :ai-notice-visible="noticeVisible"
    :ai-elapsed-ms="elapsedMs"
    @advance="nextBeat"
    @skip="chooseAvoid"
    @ai-retry="retry"
    @ai-skip="useFallback"
  >
    <template #actions>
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
    </template>
  </GalgameCutsceneShell>
</template>

<style scoped>
.action-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.tip-text { font-size: 0.8rem; color: #b79c72; }
.btn-primary, .btn-avoid, .btn-fight {
  padding: 9px 18px;
  border-radius: 9px;
  font-size: 0.9rem;
  font-weight: 800;
  cursor: pointer;
}
.btn-primary {
  border: 1.5px solid #e0ad52;
  background: linear-gradient(180deg, #954b1c, #612b0d);
  color: #fff3d2;
}
.btn-avoid {
  border: 1.5px solid #6b9a84;
  background: linear-gradient(180deg, #1d3c30, #12261e);
  color: #dcffec;
}
.btn-avoid:hover { background: linear-gradient(180deg, #275040, #183429); }
.btn-fight {
  border: 1.5px solid #e27852;
  background: linear-gradient(180deg, #8e281a, #5c160e);
  color: #ffe8d6;
}
.btn-fight:hover { background: linear-gradient(180deg, #ab3220, #701c11); }
</style>

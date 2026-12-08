<script setup lang="ts">
import { computed, ref } from 'vue'
import GameIcon from '@/components/ui/GameIcon.vue'
import { useGame } from '@/stores/game'
import { hasFlag } from '@/engine/storyFlags'
import { leiaPortraitUrl, type LeiaMood } from '@/engine/leiaDefeatChat'
import { useCutsceneScript } from './useCutsceneScript'
import CutsceneAiBadge from './CutsceneAiBadge.vue'

const emit = defineEmits<{ done: [] }>()
const game = useGame()

const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'
const runeUrl = (mood: 'neutral' | 'serious') => `${BASE}portraits/rune/${mood}.webp`

const runeDepartedHere = computed(() => !!game.state && hasFlag(game.state, 'deprived_rune_departed_at_cave'))
const leiaMember = computed(() => game.state?.party.find((m) => m.id === 'npc_leia'))
const leiaVoluntary = computed(() => !!leiaMember.value && !leiaMember.value.nonCombatant && leiaMember.value.bond !== 'captive')

interface Beat {
  speaker: 'narrator' | 'rune' | 'leia'
  name: string
  text: string
  showRune: boolean
  runeMood?: 'neutral' | 'serious'
  leiaMood?: LeiaMood
}

const beats = computed<Beat[]>(() => {
  const list: Beat[] = [
    {
      speaker: 'narrator',
      name: '河谷鎮郊外・洞口外',
      text: '跨出幽暗潮濕的山洞，身後鬆動的岩壁在餘震中轟然坍塌，將通往灰石堡的洞窟徹底封死——這裡再也無法折返。刺眼卻溫暖的陽光灑落翠綠山野，遠處河谷鎮的炊煙隨風升起。',
      showRune: runeDepartedHere.value,
      runeMood: 'neutral',
      leiaMood: 'neutral',
    },
  ]

  if (runeDepartedHere.value) {
    list.push({
      speaker: 'rune',
      name: '魯恩',
      text: '「呼……總算活著走出那片鬼地方了。身後的洞口也塌死了，灰石堡的殘兵短時間內追不上來。」',
      showRune: true,
      runeMood: 'neutral',
      leiaMood: 'neutral',
    })
    list.push({
      speaker: 'rune',
      name: '魯恩',
      text: '「夥伴，送到這兒我就得先走一步了——如今晨曦王國上頭昏庸、皇族爭儲鬧得愈演愈烈，底下百姓快喘不過氣了，我手頭還壓著件耽擱不得的要緊事得趕回去主持大局。前面不遠就是河谷鎮，你先去那兒落腳整頓吧。」',
      showRune: true,
      runeMood: 'serious',
      leiaMood: 'neutral',
    })
    list.push({
      speaker: 'rune',
      name: '魯恩',
      text: '「以後如果還想找我——就去**晨曦王國北方的『白銀堡』**吧，離河谷鎮不算遠。不過那兒眼下風聲緊、戒備森嚴，等你有足夠的本事（Lv.10）再往北走也不遲。」',
      showRune: true,
      runeMood: 'neutral',
      leiaMood: 'surprised',
    })

    if (leiaMember.value) {
      list.push({
        speaker: 'leia',
        name: '蕾婭',
        text: '蕾婭聽到「白銀堡」三個字瞬間臉色驟變，猛地轉頭死死盯著魯恩，紫眸裡寫滿震驚、脫口就要喊出聲：「等等……白銀堡？！晨曦王國北方那個反抗軍據點——難道你就是懸賞令上那支起義軍的——？！」',
        showRune: true,
        runeMood: 'serious',
        leiaMood: 'surprised',
      })
      list.push({
        speaker: 'rune',
        name: '魯恩',
        text: '魯恩眼神一沉，幾乎在同一瞬抬手打斷了她的話頭，笑意收斂、氣場驟然凌厲：「噓——百夫長小姐，這裡可不是灰石堡的軍營，有些名號在半路上喊破，對你對我可都沒好處。」',
        showRune: true,
        runeMood: 'serious',
        leiaMood: 'surprised',
      })
      list.push({
        speaker: 'rune',
        name: '魯恩',
        text: '「看在咱們也算共患難的份上，這事就當沒聽過。照顧好你身旁這位朋友吧——等你們羽翼豐滿的那一天，白銀堡見，後會有期！」說罷，魯恩轉身大步踏上北去的官道，很快消失在晨光之中。',
        showRune: false,
        runeMood: 'neutral',
        leiaMood: leiaVoluntary.value ? 'shy' : 'angry',
      })
      list.push({
        speaker: 'leia',
        name: '蕾婭',
        text: leiaVoluntary.value
          ? '蕾婭望著魯恩離去的背影久久未語，隨即輕嘆一聲收回目光：「……沒想到一路並肩逃命的傢伙，竟真的是白銀堡那支反抗軍的頭目。如今王室昏庸、皇族爭儲，也難怪各地起義不斷……既然他救過我們，我便替他守口如瓶。走吧，先去河谷鎮查清黑龍襲擊灰石堡的真相！」'
          : '蕾婭望著魯恩遠去的背影，咬緊下唇神色複雜：「……居然讓白銀堡那支反抗軍的首領從我眼皮底下溜了……哼，別以為扯上起義軍那幫傢伙，我就會對你屈服！」',
        showRune: false,
        leiaMood: leiaVoluntary.value ? 'neutral' : 'angry',
      })
    } else {
      list.push({
        speaker: 'rune',
        name: '魯恩',
        text: '「保重了，夥計！先去河谷鎮查清楚那頭黑翼災龍究竟為何襲擊灰石堡——等你長成能獨當一面的強者，咱們白銀堡再見！」魯恩揮手轉身，身影漸漸消失在北方官道盡頭。',
        showRune: false,
        runeMood: 'neutral',
      })
    }
  } else {
    list.push({
      speaker: 'narrator',
      name: '河谷鎮郊外',
      text: '你望著徹底坍塌的洞口喘了口氣，想起魯恩在地牢裡拚死替你斷後、以及他曾提過的去處——晨曦王國北方的「白銀堡」。等日後變強（達到 10 級）再去白銀堡尋他吧！',
      showRune: false,
      leiaMood: 'surprised',
    })
  }

  list.push({
    speaker: 'narrator',
    name: '序章完結・雙主線開啟',
    text: '✨ 序章【灰石堡災變與地牢逃亡】已階段性完結！冒險筆記中已開啟兩條主線：\n1. 【主線・巨龍傳說：河谷鎮打聽消息】—— 先前往河谷鎮酒館了解關於灰石堡巨龍的傳說；聽聞傳說後即可自由探索埃隆迪亞大陸。\n2. 【主線・北方之約：尋找魯恩】—— 🔒 目前呈灰色鎖定，須待主角達到 10 級後方可進行（解鎖前無法前往白銀堡）。',
    showRune: false,
    leiaMood: leiaVoluntary.value ? 'smile' : 'neutral',
  })

  return list
})

const idx = ref(0)

// 過場動畫的通用 AI 演出層：進入即自動用「過場動畫」來源潤色旁白與台詞。
const { noticeVisible, elapsedMs, retry, useFallback, textAt } = useCutsceneScript({
  sceneId: 'cave_exit_farewell',
  context: () => {
    const who = [runeDepartedHere.value ? '魯恩' : '', leiaMember.value ? '蕾婭' : ''].filter(Boolean).join('、')
    return `主角與${who || '自己'}剛跨出灰石堡地牢通往山野的洞窟，身後岩壁在餘震中坍塌封死了來路；眼前是翠綠山野與遠處河谷鎮的炊煙。這一幕是逃出生天後的離別戲：魯恩若在場會交代要去白銀堡、把冒險交給主角，蕾婭可能在旁震驚或擔憂。`
  },
  beats,
})
const cur = computed(() => {
  const base = beats.value[Math.min(idx.value, beats.value.length - 1)]!
  return { ...base, text: textAt(idx.value) || base.text }
})
const atEnd = computed(() => idx.value >= beats.value.length - 1)
const currentRuneMood = computed(() => cur.value.runeMood ?? 'neutral')
const currentLeiaMood = computed<LeiaMood>(() => cur.value.leiaMood ?? 'neutral')

function nextBeat() {
  if (!atEnd.value) idx.value++
  else finish()
}

function finish() {
  emit('done')
}
</script>

<template>
  <div class="farewell-cutscene" role="dialog" aria-modal="true" aria-label="離開幽暗洞窟・魯恩離別與雙主線開啟">
    <div class="cut-topbar">
      <div class="top-left">
        <span class="cut-badge">
          <GameIcon name="sparkles" :size="13" />
          河谷鎮郊外・告別幽暗洞窟
        </span>
      </div>
      <button type="button" class="skip-btn" @click="finish">
        {{ atEnd ? '踏入河谷鎮郊外 →' : '跳過過場' }}
      </button>
    </div>

    <!-- 上半部：晴朗山野視覺舞台（魯恩 + 蕾婭雙人半身立繪演出） -->
    <div class="gal-stage" @click="nextBeat">
      <div class="meadow-bg" aria-hidden="true">
        <div class="sun-shafts" />
        <div class="horizon-hills" />
        <div class="stage-vignette" />
      </div>

      <div class="cast-row">
        <Transition name="fade-actor">
          <div
            v-if="cur.showRune"
            class="actor-slot rune"
            :class="{ active: cur.speaker === 'rune', dim: cur.speaker === 'leia' }"
          >
            <img :src="runeUrl(currentRuneMood)" alt="魯恩" class="actor-bust" draggable="false" />
          </div>
        </Transition>

        <div
          v-if="leiaMember"
          class="actor-slot leia"
          :class="{ active: cur.speaker === 'leia', dim: cur.speaker === 'rune' }"
        >
          <img :src="leiaPortraitUrl(currentLeiaMood)" alt="蕾婭" class="actor-bust" draggable="false" />
        </div>
      </div>
    </div>

    <!-- 下半部：Galgame 對話框 -->
    <div class="gal-panel">
      <div class="speaker-line">
        <span class="speaker-name" :class="cur.speaker">{{ cur.name }}</span>
        <span class="progress-dots">{{ idx + 1 }} / {{ beats.length }}</span>
      </div>
      <p class="dialogue-text">{{ cur.text }}</p>

      <div class="action-bar">
        <span class="tip-text">{{ atEnd ? '兩條主線已寫入冒險筆記，隨時可於上方查看' : '點擊畫面或按下「繼續」推進劇情' }}</span>
        <button type="button" class="btn-primary" @click="nextBeat">
          {{ atEnd ? '結束序章・展開新冒險 →' : '繼續 →' }}
        </button>
      </div>
    </div>

    <CutsceneAiBadge :visible="noticeVisible" :elapsed-ms="elapsedMs" @retry="retry" @skip="useFallback" />
  </div>
</template>

<style scoped>
.farewell-cutscene {
  position: fixed;
  inset: 0;
  z-index: 955;
  display: flex;
  flex-direction: column;
  background: #10161e;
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
.top-left { display: flex; align-items: center; gap: 8px; }
.cut-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 12px;
  border-radius: 999px;
  background: rgba(16, 22, 28, 0.8);
  border: 1px solid rgba(232, 198, 122, 0.52);
  color: #f6e0a8;
  font-size: 12px;
}
.skip-btn {
  padding: 5px 14px;
  border-radius: 999px;
  border: 1px solid rgba(235, 220, 188, 0.42);
  background: rgba(20, 24, 28, 0.78);
  color: #eae0cc;
  font-size: 12px;
  cursor: pointer;
}
.skip-btn:hover { background: rgba(74, 54, 28, 0.9); color: #fff; }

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
.meadow-bg {
  position: absolute;
  inset: 0;
  background:
    radial-gradient(ellipse 60% 56% at 50% 24%, rgba(255, 224, 152, 0.34) 0%, transparent 72%),
    linear-gradient(180deg, #2d4c68 0%, #4b6e7a 42%, #3a523e 78%, #1d281e 100%);
}
.stage-vignette {
  position: absolute;
  inset: 0;
  background: radial-gradient(ellipse at center, transparent 48%, rgba(8, 12, 14, 0.72) 100%);
}
.cast-row {
  position: relative;
  z-index: 2;
  width: min(1160px, 96vw);
  height: 100%;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  gap: clamp(18px, 6vw, 90px);
  padding: 24px 16px 0;
}
.actor-slot {
  height: 100%;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  transition: transform 0.42s cubic-bezier(0.22, 1, 0.36, 1), filter 0.42s ease, opacity 0.42s ease;
}
.actor-slot.active {
  transform: translateY(-4px) scale(1.02);
  filter: drop-shadow(0 16px 34px rgba(0, 0, 0, 0.68));
}
.actor-slot.dim {
  filter: brightness(0.66) saturate(0.84);
  opacity: 0.84;
}
.actor-bust {
  height: min(92dvh, 880px);
  max-height: 94dvh;
  width: auto;
  object-fit: contain;
  user-select: none;
}
.fade-actor-enter-active, .fade-actor-leave-active { transition: opacity 0.52s cubic-bezier(0.22, 1, 0.36, 1), transform 0.52s cubic-bezier(0.22, 1, 0.36, 1); }
.fade-actor-enter-from, .fade-actor-leave-to { opacity: 0; transform: translateY(14px) scale(0.985); }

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
  background: rgba(74, 54, 30, 0.88);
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
  min-height: 68px;
  white-space: pre-line;
}
.action-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
}
.tip-text { margin-right: auto; font-size: 12px; color: #a89c86; }
.btn-primary {
  padding: 9px 20px;
  border-radius: 8px;
  border: 1px solid #f0c975;
  background: linear-gradient(135deg, #b87e2d, #8d581a);
  color: #fff8e8;
  font-size: 13.5px;
  font-weight: 700;
  cursor: pointer;
}
.btn-primary:hover { filter: brightness(1.12); transform: translateY(-1px); }

@media (max-width: 768px), (max-height: 500px) and (pointer: coarse) {
  .actor-bust { max-height: min(44dvh, 340px); }
  .gal-panel {
    min-height: 175px;
    padding: 12px 14px max(14px, env(safe-area-inset-bottom, 0px));
    gap: 8px;
  }
  .dialogue-text { font-size: 14.5px; line-height: 1.65; min-height: 48px; }
  .tip-text { flex-basis: 100%; font-size: 11px; }
  .btn-primary { flex: 1 1 auto; min-height: 42px; }
}
@media (max-height: 500px) and (pointer: coarse) {
  .actor-bust { max-height: min(42dvh, 180px); }
  .gal-panel { min-height: 135px; padding: 9px 14px max(10px, env(safe-area-inset-bottom, 0px)); }
  .btn-primary { min-height: 36px; }
}
</style>

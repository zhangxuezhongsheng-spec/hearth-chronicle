<script setup lang="ts">
import { computed, ref } from 'vue'
import GameIcon from '@/components/ui/GameIcon.vue'
import { useGame } from '@/stores/game'
import { hasFlag } from '@/engine/storyFlags'
import { leiaPortraitUrl, type LeiaMood } from '@/engine/leiaDefeatChat'
import { runePortraitUrl, type RuneMood } from '@/engine/runePortrait'
import type { CutsceneSfxKind } from '@/fx/cutsceneSfx'
import { useCutsceneScript } from './useCutsceneScript'
import GalgameCutsceneShell, { type GalgameActor } from './GalgameCutsceneShell.vue'

const emit = defineEmits<{ done: [] }>()
const game = useGame()

const runeDepartedHere = computed(() => !!game.state && hasFlag(game.state, 'deprived_rune_departed_at_cave'))
const leiaMember = computed(() => game.state?.party.find((m) => m.id === 'npc_leia'))
const leiaVoluntary = computed(() => !!leiaMember.value && !leiaMember.value.nonCombatant && leiaMember.value.bond !== 'captive')

interface Beat {
  speaker: 'narrator' | 'rune' | 'leia'
  name: string
  text: string
  showRune: boolean
  runeMood?: RuneMood
  leiaMood?: LeiaMood
  sfx?: CutsceneSfxKind
  shake?: 'light' | 'heavy'
  showWorldGuide?: boolean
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
      sfx: 'rumble',
      shake: 'heavy',
    },
  ]

  if (runeDepartedHere.value) {
    list.push({
      speaker: 'rune',
      name: '魯恩',
      text: '「呼……總算活著走出那片鬼地方了。身後的洞口也塌死了，灰石堡的殘兵短時間內追不上來。」',
      showRune: true,
      runeMood: 'smile',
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
      runeMood: 'smirk',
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
        sfx: 'tension',
        shake: 'light',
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
        runeMood: 'smile',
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
        text: '「保重了，夥計！臨走前留張河谷鎮的落腳便簽給你——先去酒館查清楚那頭黑翼災龍究竟為何襲擊灰石堡，等你長成能獨當一面的強者，咱們白銀堡再見！」魯恩揮手轉身，身影漸漸消失在北方官道盡頭。',
        showRune: false,
        runeMood: 'smile',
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
    name: '序章完結・河谷鎮啟程便簽',
    text: '✨ 序章【灰石堡災變與地牢逃亡】已階段性完結！冒險筆記中已開啟兩條主線：【主線・巨龍傳說：河谷鎮打聽消息】與【主線・北方之約：尋找魯恩（Lv.10 解鎖）】。收下這份大世界啟程便簽，踏入自由廣闊的埃隆迪亞大陸吧！',
    showRune: false,
    leiaMood: leiaVoluntary.value ? 'smile' : 'neutral',
    sfx: 'chime',
    showWorldGuide: true,
  })

  return list
})

const idx = ref(0)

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

const actors = computed<GalgameActor[]>(() => {
  const list: GalgameActor[] = []
  if (cur.value.showRune) {
    list.push({
      id: 'rune',
      src: runePortraitUrl(cur.value.runeMood ?? 'neutral'),
      alt: '魯恩',
      active: cur.value.speaker === 'rune',
      dim: cur.value.speaker === 'leia',
    })
  }
  if (leiaMember.value) {
    list.push({
      id: 'leia',
      src: leiaPortraitUrl(cur.value.leiaMood ?? 'neutral'),
      alt: '蕾婭',
      active: cur.value.speaker === 'leia',
      dim: cur.value.speaker === 'rune',
    })
  }
  return list
})

function nextBeat() {
  if (!atEnd.value) idx.value++
  else emit('done')
}
</script>

<template>
  <GalgameCutsceneShell
    aria-label="離開幽暗洞窟・魯恩離別與雙主線開啟"
    theme="meadow"
    badge-text="河谷鎮郊外・告別幽暗洞窟"
    badge-icon="sparkles"
    :skip-label="atEnd ? '踏入河谷鎮郊外 →' : '跳過過場'"
    :actors="actors"
    :speaker-name="cur.name"
    :speaker-tone="cur.speaker"
    :dialogue-text="cur.text"
    :progress-text="`${idx + 1} / ${beats.length}`"
    :fx-key="idx"
    :sfx="cur.sfx"
    :shake="cur.shake"
    :ai-notice-visible="noticeVisible"
    :ai-elapsed-ms="elapsedMs"
    @advance="nextBeat"
    @skip="emit('done')"
    @ai-retry="retry"
    @ai-skip="useFallback"
  >
    <template v-if="cur.showWorldGuide" #overlay>
      <div class="world-guide-note">
        <div class="wgn-title"><GameIcon name="compass" :size="14" /> 魯恩的河谷鎮落腳便簽・大世界四條啟程指引</div>
        <ol>
          <li><b>進河谷鎮查黑龍主線</b>：順著郊外路徑進城，前往酒館打聽灰石堡黑翼災龍的線索。</li>
          <li><b>公會公告欄賺第一桶金</b>：到冒險者公會接取 F 級委託、結識並招募可靠同伴。</li>
          <li><b>俯瞰 3D 大陸輿圖</b>：點擊上方「開啟世界地圖」瀏覽全大陸城邦與地下城，隨時啟程遠行。</li>
          <li><b>自由輸入「主動行動」</b>：右側日誌欄底部可隨時輸入任何想法，交由 AI 裁判即時擲骰演繹。</li>
        </ol>
      </div>
    </template>

    <template #actions>
      <div class="action-bar">
        <span class="tip-text">{{ atEnd ? '兩條主線已寫入冒險筆記，隨時可於上方查看' : '點擊畫面或按下「繼續」推進劇情' }}</span>
        <button type="button" class="btn-primary" @click="nextBeat">
          {{ atEnd ? '結束序章・展開新冒險 →' : '繼續 →' }}
        </button>
      </div>
    </template>
  </GalgameCutsceneShell>
</template>

<style scoped>
.world-guide-note {
  padding: 14px 18px;
  border-radius: 12px;
  background: linear-gradient(180deg, rgba(244, 232, 200, 0.96), rgba(226, 208, 166, 0.96));
  border: 2px solid #9c7438;
  color: #2f1f11;
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.62);
  font-size: 0.9rem;
}
.wgn-title { display: flex; align-items: center; gap: 6px; font-weight: 800; color: #6b3610; margin-bottom: 8px; }
.world-guide-note ol { margin: 0; padding-left: 20px; display: grid; gap: 5px; line-height: 1.5; }
.action-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.tip-text { font-size: 0.8rem; color: #b79c72; }
.btn-primary {
  padding: 8px 22px;
  border-radius: 9px;
  border: 1.5px solid #e0ad52;
  background: linear-gradient(180deg, #954b1c, #612b0d);
  color: #fff3d2;
  font-size: 0.92rem;
  font-weight: 800;
  cursor: pointer;
}
.btn-primary:hover { background: linear-gradient(180deg, #b05a22, #783510); }
</style>

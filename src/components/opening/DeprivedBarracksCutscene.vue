<script setup lang="ts">
import { computed, ref } from 'vue'
import GameIcon from '@/components/ui/GameIcon.vue'
import { leiaPortraitUrl, type LeiaMood } from '@/engine/leiaDefeatChat'
import { runePortraitUrl, type RuneMood } from '@/engine/runePortrait'
import type { CutsceneSfxKind } from '@/fx/cutsceneSfx'
import { useCutsceneScript } from './useCutsceneScript'
import GalgameCutsceneShell, { type GalgameActor } from './GalgameCutsceneShell.vue'

const emit = defineEmits<{ done: [] }>()

interface Beat {
  speaker: 'narrator' | 'leia' | 'rune'
  name: string
  text: string
  showLeia?: boolean
  leiaMood?: LeiaMood
  showRune?: boolean
  runeMood?: RuneMood
  sfx?: CutsceneSfxKind
  shake?: 'light' | 'heavy'
  flash?: 'hit' | 'warm'
  showGuide?: boolean
}

const beats = computed<Beat[]>(() => [
  {
    speaker: 'narrator',
    name: '灰石堡・奴隸營房',
    text: '你剛推開吱呀作響的木門踏進陰冷潮濕的奴隸營房，還沒來得及找張空床鋪——身後的厚木門驟然被人一腳狠狠踹開！',
    showLeia: true,
    leiaMood: 'angry',
    sfx: 'door_kick',
    shake: 'heavy',
    flash: 'hit',
  },
  {
    speaker: 'leia',
    name: '蕾婭',
    text: '「嘖……才過半刻鐘，這間豬圈就臭得讓人作嘔。」女百夫長蕾婭捏著鼻子邁進門檻，深紅斗篷掃過潮濕的草蓆，紫眸輕蔑地把你從頭刮到腳，「看看你這副細皮嫩肉的廢物模樣——我賭你連三天都撐不過去，就得像條死狗一樣被拖去亂葬崗。」',
    showLeia: true,
    leiaMood: 'angry',
  },
  {
    speaker: 'leia',
    name: '蕾婭',
    text: '她靴尖一勾，把門邊唯一的清水木桶踢得翻倒在地，冰水順著石板潑濕了你的褲腳。「誰准你們私藏乾糧跟乾淨水了？奴隸就該有奴隸的樣子——餓著肚子才有力氣記住誰是主子！」',
    showLeia: true,
    leiaMood: 'tease',
    sfx: 'splash',
    shake: 'light',
  },
  {
    speaker: 'leia',
    name: '蕾婭',
    text: '蕾婭冷冷收回視線，轉身前居高臨下地丟下一句：「明早點將台點卯，要是敢遲到半刻，本官親自賞你二十記馬鞭。給我滾去睡！」話音未落，木門被她重重甩上。',
    showLeia: false,
    leiaMood: 'angry',
    sfx: 'door_slam',
    shake: 'light',
  },
  {
    speaker: 'rune',
    name: '魯恩',
    text: '門外靴聲遠去，角落陰影裡傳來一聲輕嘆。魯恩走過來拍拍你的肩膀，悄悄從懷裡掏出半塊包著布巾的硬麵包塞給你：「別往心裡去，夥計。那個女百夫長蕾婭在灰石堡向來眼高於頂、刻薄得很，越是沒靠山的新奴隸她越愛拿來立威。」',
    showRune: true,
    runeMood: 'worried',
  },
  {
    speaker: 'rune',
    name: '魯恩',
    text: '「吃兩口墊墊肚子吧。今晚先養足精神，咱們總會找到機會離開這鬼地方的。」魯恩朝床鋪方向抬了抬下巴，嘴角勾起一抹溫和的笑，「走到床邊點一下【長休】進營地——睡前先跟我擲一局六面骰鬆鬆筋骨，再安心睡到明天早上。」',
    showRune: true,
    runeMood: 'smile',
    sfx: 'chime',
    flash: 'warm',
    showGuide: true,
  },
])

const idx = ref(0)

const { noticeVisible, elapsedMs, retry, useFallback, textAt } = useCutsceneScript({
  sceneId: 'barracks_visit',
  context: () =>
    '夜幕降臨，主角剛進灰石堡奴隸營房。刻薄傲慢的女百夫長蕾婭突然踹門查房、踢翻水桶羞辱主角後摔門離去；魯恩隨後出來安慰並引導主角去床邊長休、玩骰子休息。',
  beats,
})

const cur = computed(() => beats.value[idx.value] ?? beats.value[0]!)
const curText = computed(() => textAt(idx.value) || cur.value.text)
const isLast = computed(() => idx.value >= beats.value.length - 1)

const actors = computed<GalgameActor[]>(() => {
  const list: GalgameActor[] = []
  if (cur.value.showLeia) {
    list.push({
      id: 'leia',
      src: leiaPortraitUrl(cur.value.leiaMood ?? 'angry'),
      alt: '女百夫長蕾婭',
      active: cur.value.speaker === 'leia',
    })
  }
  if (cur.value.showRune) {
    list.push({
      id: 'rune',
      src: runePortraitUrl(cur.value.runeMood ?? 'worried'),
      alt: '魯恩',
      active: cur.value.speaker === 'rune',
    })
  }
  return list
})

function nextBeat() {
  if (!isLast.value) idx.value += 1
  else emit('done')
}
</script>

<template>
  <GalgameCutsceneShell
    aria-label="奴隸營房查房與長休指引"
    theme="barracks"
    badge-text="灰石堡・奴隸營房"
    badge-icon="moon"
    :actors="actors"
    :speaker-name="cur.name"
    :speaker-tone="cur.speaker"
    :dialogue-text="curText"
    :progress-text="`${idx + 1} / ${beats.length}`"
    :fx-key="idx"
    :sfx="cur.sfx"
    :shake="cur.shake"
    :flash="cur.flash"
    :ai-notice-visible="noticeVisible"
    :ai-elapsed-ms="elapsedMs"
    @advance="nextBeat"
    @skip="emit('done')"
    @ai-retry="retry"
    @ai-skip="useFallback"
  >
    <template v-if="cur.showGuide" #overlay>
      <div class="guide-card">
        <div class="guide-title"><GameIcon name="sparkles" :size="14" /> 新手指引・長休與營地互動</div>
        <ul>
          <li><b>靠近床鋪長休</b>：走到營房裡的木床旁，點擊下方「長休」即可進入營地介面。</li>
          <li><b>營地骰子與休息</b>：先與魯恩完成一局木桌六面骰（Farkle）教學，再睡到天亮回滿生命與體力。</li>
          <li><b>日常用途</b>：日後在城鎮旅店、自家或野外紮營，都能透過長休與同伴聊天、互動與整理狀態。</li>
        </ul>
      </div>
    </template>

    <template #actions>
      <div class="action-bar">
        <span class="tip-text">{{ isLast ? '前往營房床邊點擊「長休」即可進入營地教學' : '點擊畫面或按下「繼續」推進劇情' }}</span>
        <button type="button" class="btn-primary" @click="nextBeat">
          {{ isLast ? '前往床邊長休 →' : '繼續 →' }}
        </button>
      </div>
    </template>
  </GalgameCutsceneShell>
</template>

<style scoped>
.guide-card {
  padding: 12px 16px;
  border-radius: 12px;
  background: rgba(20, 32, 26, 0.94);
  border: 1.5px solid #c9a356;
  color: #f0e4c8;
  font-size: 0.88rem;
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.62);
}
.guide-title { display: flex; align-items: center; gap: 6px; color: #f8d778; font-weight: 800; margin-bottom: 6px; }
.guide-card ul { margin: 0; padding-left: 18px; display: grid; gap: 5px; line-height: 1.48; }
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

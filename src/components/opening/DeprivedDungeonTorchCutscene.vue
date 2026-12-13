<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import GameIcon from '@/components/ui/GameIcon.vue'
import { useGame } from '@/stores/game'
import { runePortraitUrl, type RuneMood } from '@/engine/runePortrait'
import type { CutsceneSfxKind } from '@/fx/cutsceneSfx'
import { useCutsceneScript } from './useCutsceneScript'
import GalgameCutsceneShell, { type GalgameActor } from './GalgameCutsceneShell.vue'

const emit = defineEmits<{ done: [] }>()
const game = useGame()

interface Beat {
  speaker: 'narrator' | 'rune'
  name: string
  text: string
  lit: boolean
  showRune: boolean
  runeMood?: RuneMood
  sfx?: CutsceneSfxKind
  shake?: 'light' | 'heavy'
  flash?: 'torch'
  grantTorch?: boolean
  showGuide?: boolean
}

const beats = computed<Beat[]>(() => [
  {
    speaker: 'narrator',
    name: '灰石堡地下地牢・漆黑石道',
    text: '你摸黑往地牢深處邁出第一步，腳底踩過潮濕冰冷的石磚，四周伸手不見五指——黑暗像一堵厚牆壓在眼前，連前方是通路還是陷阱都分辨不清。',
    lit: false,
    showRune: false,
    sfx: 'footstep',
  },
  {
    speaker: 'rune',
    name: '魯恩',
    text: '「等等，別再摸黑往前踩了！」身後傳來魯恩壓低的聲音，伴隨一陣急促的摸索聲，「這底下的火把全熄了，這麼黑連腳下有沒有潰兵跟陷阱都看不見——還好剛才衝進塔門時我順手抄了一捆火把！」',
    lit: false,
    showRune: true,
    runeMood: 'worried',
  },
  {
    speaker: 'narrator',
    name: '火光驟燃',
    text: '「嚓——轟！」火摺子擦出火星，松脂浸潤的火把驟然燃起一團暖橘火焰，瞬間驅散了壓迫感十足的漆黑！潮濕石壁、生鏽的牢房鐵柵欄與前方曲折的通道立刻清晰起來。',
    lit: true,
    showRune: true,
    runeMood: 'smile',
    sfx: 'torch_ignite',
    shake: 'light',
    flash: 'torch',
    grantTorch: true,
  },
  {
    speaker: 'rune',
    name: '魯恩',
    text: '「拿好這捆【火把（10 根）】！記住，進黑暗地牢一定要帶光源——沒光的話視野只剩腳下一格，開打時命中還會大幅下降。沿途牢房裡有守軍留下的寶箱，走近兩格內直接點就能搜刮；前面拐角有驚魂未定的灰石堡潰兵，看清再上，跟我殺出去！」',
    lit: true,
    showRune: true,
    runeMood: 'serious',
    sfx: 'chime',
    showGuide: true,
  },
])

const idx = ref(0)
const torchGranted = ref(false)

const { noticeVisible, elapsedMs, retry, useFallback, textAt } = useCutsceneScript({
  sceneId: 'dungeon_torch',
  context: () =>
    '主角與魯恩剛逃進全黑的灰石堡地下地牢，主角摸黑走了一步後魯恩趕緊叫停，擦亮火摺子點燃火把塞給主角，照亮漆黑的地牢並交代光源、搜刮寶箱與應付潰兵的要領。',
  beats,
})

const cur = computed(() => beats.value[idx.value] ?? beats.value[0]!)
const curText = computed(() => textAt(idx.value) || cur.value.text)
const isLast = computed(() => idx.value >= beats.value.length - 1)

const actors = computed<GalgameActor[]>(() =>
  cur.value.showRune
    ? [
        {
          id: 'rune',
          src: runePortraitUrl(cur.value.runeMood ?? 'worried'),
          alt: '魯恩',
          active: cur.value.speaker === 'rune',
        },
      ]
    : [],
)

function ensureTorch() {
  if (!torchGranted.value) {
    torchGranted.value = true
    game.grantDeprivedDungeonTorch()
  }
}

watch(
  idx,
  () => {
    if (cur.value.grantTorch) ensureTorch()
  },
  { immediate: true },
)

function nextBeat() {
  if (!isLast.value) idx.value += 1
  else {
    ensureTorch()
    emit('done')
  }
}

function skipAll() {
  ensureTorch()
  emit('done')
}
</script>

<template>
  <GalgameCutsceneShell
    aria-label="地牢點燃火把與求生指引"
    :theme="cur.lit ? 'torch' : 'dark'"
    :badge-text="cur.lit ? '灰石堡地下地牢・火光已點燃' : '灰石堡地下地牢・一片漆黑'"
    badge-icon="fire"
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
    @skip="skipAll"
    @ai-retry="retry"
    @ai-skip="useFallback"
  >
    <template v-if="cur.showGuide" #overlay>
      <div class="guide-card">
        <div class="guide-title"><GameIcon name="fire" :size="14" /> 地牢求生指引（已獲得並點燃：火把 ×1 捆）</div>
        <ul>
          <li><b>光源與黑暗</b>：黑暗區域會自動燃燒行囊裡的火把維持視野；無光源時視野歸零且戰鬥命中 -2。</li>
          <li><b>搜刮物資</b>：牢房內的寶箱與可翻找物件，走近 2 格內直接點擊即可開啟或搜查。</li>
          <li><b>活體敵人</b>：走廊拐角有灰石堡潰兵，靠近或點擊即可觸發戰前接敵與戰鬥。</li>
        </ul>
      </div>
    </template>

    <template #actions>
      <div class="action-bar">
        <span class="tip-text">{{ isLast ? '火把已照亮四周，準備探索地牢殺出重圍' : '點擊畫面或按下「繼續」推進劇情' }}</span>
        <button type="button" class="btn-primary" @click="nextBeat">
          {{ isLast ? '高舉火把前進 →' : '繼續 →' }}
        </button>
      </div>
    </template>
  </GalgameCutsceneShell>
</template>

<style scoped>
.guide-card {
  padding: 12px 16px;
  border-radius: 12px;
  background: rgba(28, 22, 14, 0.94);
  border: 1.5px solid #d69844;
  color: #f3e4c6;
  font-size: 0.88rem;
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.68);
}
.guide-title { display: flex; align-items: center; gap: 6px; color: #ffcf6e; font-weight: 800; margin-bottom: 6px; }
.guide-card ul { margin: 0; padding-left: 18px; display: grid; gap: 5px; line-height: 1.48; }
.action-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.tip-text { font-size: 0.8rem; color: #b79c72; }
.btn-primary {
  padding: 8px 22px;
  border-radius: 9px;
  border: 1.5px solid #e0ad52;
  background: linear-gradient(180deg, #91521c, #5e310c);
  color: #fff2cf;
  font-size: 0.92rem;
  font-weight: 800;
  cursor: pointer;
}
.btn-primary:hover { background: linear-gradient(180deg, #ab6222, #733c10); }
</style>

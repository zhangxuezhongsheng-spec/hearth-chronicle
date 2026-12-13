<script setup lang="ts">
import { computed, ref } from 'vue'
import GameIcon from '@/components/ui/GameIcon.vue'
import { useGame } from '@/stores/game'
import { runePortraitUrl } from '@/engine/runePortrait'
import { playCutsceneSfx } from '@/fx/cutsceneSfx'
import GalgameCutsceneShell, { type GalgameActor } from './GalgameCutsceneShell.vue'

const emit = defineEmits<{ done: [] }>()
const game = useGame()

interface WeaponChoice {
  optionIdx: number
  name: string
  tag: string
  desc: string
}

const WEAPONS: readonly WeaponChoice[] = [
  { optionIdx: 0, name: '守軍長劍', tag: '近戰・穩健', desc: '沉實的制式鐵劍，近身揮砍穩定，適合正面頂住前排。' },
  { optionIdx: 1, name: '邊境長弓', tag: '遠程・點射', desc: '堅韌橡木長弓，能在安全距離外點射敵人、拉開戰棋身位。' },
  { optionIdx: 2, name: '灰石法杖', tag: '奧術・施法', desc: '刻有導魔紋路的木杖，強化施法威力與法術命中。' },
]

const step = ref<'intro' | 'picked'>('intro')
const pickedName = ref('')

const actors = computed<GalgameActor[]>(() => [
  {
    id: 'rune',
    src: runePortraitUrl(step.value === 'intro' ? 'shout' : 'serious'),
    alt: '魯恩',
    active: true,
  },
])

const dialogueText = computed(() =>
  step.value === 'intro'
    ? '「別發愣了！那頭黑龍要衝過來了——監工兵早跑光了，架子上還剩三件順手的傢伙，快挑一件握在手裡，跟我衝回北側校場！」'
    : `「好眼光！『${pickedName.value}』抓緊了——要是待會兒還想換裝備或看屬性，打開右上角【行囊】就行。進戰場後別急著亂衝，先看好腳下移動格跟技能射程，跟我一起扛住那頭畜生！」`,
)

function pickWeapon(w: WeaponChoice) {
  if (step.value !== 'intro') return
  pickedName.value = w.name
  game.pickPrologueWeapon(w.optionIdx)
  setTimeout(() => playCutsceneSfx('chime'), 160)
  step.value = 'picked'
}

function handleAdvance() {
  if (step.value === 'picked') emit('done')
}
</script>

<template>
  <GalgameCutsceneShell
    aria-label="東側武器架・緊急武裝"
    theme="fire"
    badge-text="灰石堡校場・守軍武器架"
    badge-icon="sword"
    :show-skip="false"
    :actors="actors"
    speaker-name="魯恩"
    speaker-tone="rune"
    :dialogue-text="dialogueText"
    :progress-text="step === 'intro' ? '緊急挑選兵器' : '準備迎戰黑龍'"
    :fx-key="step"
    :sfx="step === 'intro' ? 'rumble' : 'sword_draw'"
    :shake="step === 'intro' ? 'heavy' : 'light'"
    :flash="step === 'intro' ? 'fire' : 'warm'"
    @advance="handleAdvance"
  >
    <template v-if="step === 'picked'" #overlay>
      <div class="guide-card">
        <div class="guide-title"><GameIcon name="backpack" :size="14" /> 戰前速覽・行囊與 3D 戰棋</div>
        <ul>
          <li><b>裝備武器</b>：已取得「{{ pickedName }}」並自動備妥，隨時可點地圖板右上角「<b>行囊</b>」查看與更換裝備。</li>
          <li><b>戰棋交鋒</b>：接下來的黑龍之戰中，藍色高亮格為可移動範圍；點選下方技能或普攻、看準射程再擲 3D 骰攻擊！</li>
        </ul>
      </div>
    </template>

    <template #actions>
      <div v-if="step === 'intro'" class="weapon-choices">
        <button
          v-for="w in WEAPONS"
          :key="w.optionIdx"
          type="button"
          class="weapon-btn"
          @click="pickWeapon(w)"
        >
          <span class="w-head">
            <b>{{ w.name }}</b>
            <em>{{ w.tag }}</em>
          </span>
          <small>{{ w.desc }}</small>
        </button>
      </div>
      <div v-else class="action-bar">
        <span class="tip-text">魯恩已加入隊伍，前往北側點將台與守軍會合迎戰黑龍</span>
        <button type="button" class="btn-primary" @click="emit('done')">衝回北側點將台迎敵 →</button>
      </div>
    </template>
  </GalgameCutsceneShell>
</template>

<style scoped>
.guide-card {
  padding: 12px 16px;
  border-radius: 12px;
  background: rgba(24, 34, 28, 0.94);
  border: 1.5px solid #d4a652;
  color: #f1e5c8;
  font-size: 0.88rem;
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.65);
}
.guide-title { display: flex; align-items: center; gap: 6px; color: #f8d778; font-weight: 800; margin-bottom: 6px; }
.guide-card ul { margin: 0; padding-left: 18px; display: grid; gap: 5px; line-height: 1.48; }

.weapon-choices {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}
@media (max-width: 768px) {
  .weapon-choices { grid-template-columns: 1fr; gap: 7px; }
  .weapon-btn { padding: 8px 11px; gap: 2px; }
  .weapon-btn small { font-size: 0.78rem; line-height: 1.35; }
}
@media (max-height: 500px) and (pointer: coarse) {
  .weapon-choices { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
  .weapon-btn { padding: 7px 9px; }
}
.weapon-btn {
  text-align: left;
  padding: 12px 14px;
  border-radius: 10px;
  border: 1.5px solid #a8743c;
  background: linear-gradient(180deg, rgba(64, 36, 18, 0.92), rgba(36, 20, 11, 0.96));
  color: #f9ebd0;
  cursor: pointer;
  display: grid;
  gap: 5px;
  transition: transform 0.12s, border-color 0.14s, background 0.14s;
}
.weapon-btn:hover {
  transform: translateY(-2px);
  border-color: #ffd37a;
  background: linear-gradient(180deg, rgba(94, 52, 22, 0.96), rgba(52, 28, 12, 0.98));
}
.w-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.w-head b { font-size: 0.96rem; color: #ffe5a3; }
.w-head em { font-style: normal; font-size: 0.74rem; padding: 1px 7px; border-radius: 999px; background: rgba(255, 214, 122, 0.16); color: #ffd982; }
.weapon-btn small { font-size: 0.8rem; color: #d8c4a3; line-height: 1.45; }

.action-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.tip-text { font-size: 0.8rem; color: #d8b58a; }
.btn-primary {
  padding: 8px 22px;
  border-radius: 9px;
  border: 1.5px solid #e0a84b;
  background: linear-gradient(180deg, #98461c, #64280d);
  color: #fff3d2;
  font-size: 0.92rem;
  font-weight: 800;
  cursor: pointer;
}
.btn-primary:hover { background: linear-gradient(180deg, #b55422, #7a3110); }
</style>

<script setup lang="ts">
import { computed } from 'vue'
import { locationById } from '@/engine/data'
import { playerRank } from '@/engine/guild'
import { rewardPreviewTiers } from '@/engine/questChain'
import { useGame } from '@/stores/game'
import { useSettings } from '@/stores/settings'
import GameIcon from '../ui/GameIcon.vue'

const game = useGame()
const settings = useSettings()
const s = computed(() => game.state!)
const offer = computed(() => s.value?.pendingChainOffer)
const placeName = computed(() => {
  if (!offer.value) return ''
  try {
    return locationById(offer.value.location).name
  } catch {
    return offer.value.location
  }
})
const hasApiReady = computed(() => settings.ready('judge'))
const preview = computed(() => rewardPreviewTiers(playerRank(s.value), 4, 'combat'))
</script>

<template>
  <section v-if="offer" class="panel chain-offer">
    <h3 class="title"><GameIcon name="sparkles" :size="16" /> 是否根據此次事件生成任務鏈？</h3>
    <div class="source-box">
      <div class="source-head">
        <b>{{ offer.title }}</b>
        <span class="muted small">{{ placeName }}</span>
      </div>
      <p class="small">{{ offer.summary }}</p>
    </div>

    <div class="rules-box small">
      <div><b>動態任務鏈規則（3～5 環）</b>：由 AI 依此事件編排多階段抉擇（五維單／雙屬性檢定、直接開戰、花費繞道）。</div>
      <div class="tiers">
        <span class="tier gold">金檔（0失誤）{{ preview.gold.money }}幣</span>
        <span class="tier silver">銀檔（1失誤）{{ preview.silver.money }}幣</span>
        <span class="tier bronze">銅檔（2失誤）{{ preview.bronze.money }}幣</span>
        <span class="tier fail">多次失手 → 任務失敗</span>
      </div>
    </div>

    <p v-if="game.chainStatus" class="status small">⏳ {{ game.chainStatus }}</p>
    <p v-if="game.chainError" class="warn small">{{ game.chainError }}</p>

    <div class="row">
      <button
        class="small primary"
        :disabled="game.generatingChain"
        @click="game.acceptQuestChain()"
      >
        <GameIcon name="sparkles" :size="14" />
        {{ game.generatingChain ? 'AI 正在構思任務鏈…' : '是，由 AI 生成任務鏈' }}
      </button>
      <button
        v-if="game.generatingChain"
        class="small danger"
        @click="game.cancelQuestChainGeneration()"
      >
        取消生成
      </button>
      <button
        v-if="!game.generatingChain && (!hasApiReady || game.chainError)"
        class="small"
        title="未設定外部 API 金鑰或連線失敗時，可用內建結構化範本直接試跑完整流程"
        @click="game.acceptQuestChain({ fallback: true })"
      >
        用本地測試範本生成
      </button>
      <button
        v-if="!game.generatingChain"
        class="small ghost"
        @click="game.declineQuestChain()"
      >
        不用了
      </button>
    </div>
  </section>
</template>

<style scoped>
.chain-offer { display: grid; gap: 10px; border-color: var(--accent); }
.chain-offer h3, .chain-offer p { margin: 0; line-height: 1.6; }
.title { display: flex; align-items: center; gap: 6px; color: var(--gold-hi, var(--accent)); }
.source-box {
  padding: 8px 10px;
  border-radius: 6px;
  background: rgba(0, 0, 0, 0.12);
  border: 1px solid rgba(180, 140, 72, 0.35);
  display: grid;
  gap: 4px;
}
.source-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.rules-box {
  padding: 7px 10px;
  border-radius: 6px;
  background: rgba(180, 140, 72, 0.1);
  border: 1px dashed rgba(180, 140, 72, 0.45);
  display: grid;
  gap: 6px;
}
.tiers { display: flex; flex-wrap: wrap; gap: 5px; }
.tier {
  font-size: 0.72rem;
  padding: 1px 6px;
  border-radius: 4px;
  font-weight: 700;
}
.tier.gold { background: rgba(212, 165, 52, 0.22); color: #9c6b08; border: 1px solid rgba(212, 165, 52, 0.55); }
.tier.silver { background: rgba(128, 142, 158, 0.18); color: #475569; border: 1px solid rgba(128, 142, 158, 0.45); }
.tier.bronze { background: rgba(168, 106, 62, 0.18); color: #7c421c; border: 1px solid rgba(168, 106, 62, 0.45); }
.tier.fail { background: rgba(190, 52, 42, 0.14); color: #a3261d; border: 1px solid rgba(190, 52, 42, 0.4); }
.status { color: var(--accent); font-weight: 700; }
.warn { color: var(--danger); }
.row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
</style>

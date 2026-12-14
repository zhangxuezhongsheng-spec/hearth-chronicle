<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { FARMERS, farmerPortraitUrl, pickFarmerLine, type FarmerId, type FarmerMood } from '@/engine/farmerPortraits'
import { hasLifePerk } from '@/engine/lifeSkills'
import { formatMoney } from '@/engine/money'
import { pcOf } from '@/engine/party'
import {
  buyFromVegetableMarket,
  defaultFarmerForLocation,
  listMarketGoods,
  listSellableToFarmer,
  sellToVegetableMarket,
} from '@/engine/vegetableMarket'
import { useGame } from '@/stores/game'
import AppDialog from './AppDialog.vue'

const game = useGame()
const s = computed(() => game.state!)
const pc = computed(() => pcOf(s.value))

const open = ref(false)
const activeFarmer = ref<FarmerId>(defaultFarmerForLocation(s.value?.location ?? 'rivervale'))
const mood = ref<FarmerMood>('neutral')
const lineSeed = ref(0)
const subTab = ref<'buy' | 'sell'>('buy')
const feedback = ref('')

watch(
  () => s.value?.location,
  (loc) => {
    if (!loc) return
    activeFarmer.value = defaultFarmerForLocation(loc)
    mood.value = 'neutral'
  },
)

const farmerMeta = computed(() => FARMERS[activeFarmer.value])
const portraitSrc = computed(() => farmerPortraitUrl(activeFarmer.value, mood.value))
const dialogue = computed(() => feedback.value || pickFarmerLine(activeFarmer.value, mood.value, lineSeed.value))
const hasCookDiscount = computed(() => hasLifePerk(pc.value, 'cook_50_extra'))

const goods = computed(() => {
  void game.stepTick
  return listMarketGoods(s.value, activeFarmer.value)
})

const sellables = computed(() => {
  void game.stepTick
  return listSellableToFarmer(s.value)
})

function switchFarmer(id: FarmerId) {
  activeFarmer.value = id
  mood.value = 'hawk'
  feedback.value = ''
  lineSeed.value += 1
}

function chatFarmer() {
  const moods: FarmerMood[] = ['hawk', 'happy', 'neutral', 'sweat']
  const next = moods[(moods.indexOf(mood.value) + 1) % moods.length]!
  mood.value = next
  feedback.value = ''
  lineSeed.value += 1
}

function doBuy(name: string, qty: number) {
  const res = buyFromVegetableMarket(s.value, activeFarmer.value, name, qty)
  if (!res.ok) {
    mood.value = 'sweat'
    feedback.value = res.error ?? '白鸛不太夠呢……'
    return
  }
  game.stepTick += 1
  mood.value = qty >= 5 ? 'sweat' : 'happy'
  feedback.value = `「拿好囉！【${name}】×${qty} 幫你包得妥妥的～一共 ${formatMoney(res.totalCost ?? 0)}！」`
}

function doSell(name: string, qty: number) {
  const res = sellToVegetableMarket(s.value, activeFarmer.value, name, qty)
  if (!res.ok) {
    mood.value = 'sweat'
    feedback.value = res.error ?? '這個我收不了喔。'
    return
  }
  game.stepTick += 1
  mood.value = 'happy'
  feedback.value = `「好貨好貨！【${name}】×${qty} 我收下了，這是 ${formatMoney(res.totalEarned ?? 0)}！」`
}

function openMarket(initial?: FarmerId) {
  if (initial) activeFarmer.value = initial
  mood.value = 'hawk'
  feedback.value = ''
  lineSeed.value += 1
  open.value = true
}
</script>

<template>
  <div class="vm-card">
    <div class="vm-preview" @click="openMarket()">
      <img :src="farmerPortraitUrl(activeFarmer, 'neutral')" :alt="farmerMeta.name" class="vm-mini-sprite" />
      <div class="vm-preview-body">
        <div class="vm-preview-title">
          <strong>🥬 露天菜市場攤位</strong>
          <span class="vm-badge">常駐菜農・{{ FARMERS.npc_farmer_mai.name }} &amp; {{ FARMERS.npc_farmer_qinghe.name }}</span>
        </div>
        <p class="small muted vm-preview-desc">
          街邊支著帆布棚的鮮菜與香料攤：買齊新鮮蔬果、肉蛋與烹飪第三輪必備調料，也能順手把剛釣起的鮮魚賣給菜農換錢！
        </p>
      </div>
    </div>
    <div class="vm-entry-btns">
      <button type="button" class="primary small" @click="openMarket('npc_farmer_mai')">🥕 逛老麥鮮菜肉蛋攤</button>
      <button type="button" class="small" @click="openMarket('npc_farmer_qinghe')">🌿 逛青禾香草調料攤</button>
    </div>

    <AppDialog :open="open" title="街邊露天菜市場" icon="store" width="960px" @close="open = false">
      <div class="vm-modal">
        <!-- 攤位切換條 -->
        <div class="vm-tabs">
          <button
            type="button"
            class="vm-tab"
            :class="{ active: activeFarmer === 'npc_farmer_mai' }"
            @click="switchFarmer('npc_farmer_mai')"
          >
            🥕 老麥鮮菜肉蛋攤（主料）
          </button>
          <button
            type="button"
            class="vm-tab"
            :class="{ active: activeFarmer === 'npc_farmer_qinghe' }"
            @click="switchFarmer('npc_farmer_qinghe')"
          >
            🌿 青禾香草調料攤（第三輪調料）
          </button>
          <div class="vm-wallet">
            💰 錢袋：<b>{{ formatMoney(s.money_cc) }}</b>
            <span v-if="hasCookDiscount" class="vm-disc-tag">省火巧炊 9 折</span>
          </div>
        </div>

        <div class="vm-grid">
          <!-- 左側：像素菜農立繪差分舞台 -->
          <aside class="vm-farmer-stage">
            <div class="vm-awning" aria-hidden="true" />
            <div class="vm-sprite-wrap" @click="chatFarmer">
              <img :src="portraitSrc" :alt="farmerMeta.name" class="vm-sprite" :class="`mood-${mood}`" />
            </div>
            <div class="vm-farmer-meta">
              <h4>{{ farmerMeta.name }} <small>・{{ farmerMeta.title }}</small></h4>
              <div class="vm-speech">
                {{ dialogue }}
              </div>
              <button type="button" class="vm-chat-btn" @click="chatFarmer">💬 搭話問今日鮮貨</button>
            </div>
          </aside>

          <!-- 右側：貨架清單 -->
          <section class="vm-shelf">
            <div class="vm-subtabs">
              <button type="button" :class="{ active: subTab === 'buy' }" @click="subTab = 'buy'">
                🧺 採買{{ farmerMeta.specialty === 'produce' ? '鮮菜與肉蛋' : '香料與調料' }}（{{ goods.length }}）
              </button>
              <button type="button" :class="{ active: subTab === 'sell' }" @click="subTab = 'sell'">
                🐟 賣出鮮魚／農產（{{ sellables.length }}）
              </button>
            </div>

            <div v-if="subTab === 'buy'" class="vm-list">
              <div v-for="g in goods" :key="g.name" class="vm-row">
                <div class="vm-item-info">
                  <div class="vm-item-top">
                    <b>{{ g.name }}</b>
                    <span class="vm-owned" v-if="g.owned > 0">行囊已有 {{ g.owned }}</span>
                  </div>
                  <div class="vm-item-desc">{{ g.desc }}</div>
                </div>
                <div class="vm-item-act">
                  <span class="vm-price">{{ formatMoney(g.priceCc) }}</span>
                  <button
                    type="button"
                    class="vm-buy-btn"
                    :disabled="s.money_cc < g.priceCc"
                    @click="doBuy(g.name, 1)"
                  >買 ×1</button>
                  <button
                    type="button"
                    class="vm-buy-btn bulk"
                    :disabled="s.money_cc < g.priceCc * 5"
                    @click="doBuy(g.name, 5)"
                  >×5</button>
                </div>
              </div>
            </div>

            <div v-else class="vm-list">
              <p v-if="!sellables.length" class="vm-empty">行囊裡目前沒有鮮魚、蔬果或食材可以賣給菜農。</p>
              <div v-for="it in sellables" :key="it.name" class="vm-row">
                <div class="vm-item-info">
                  <div class="vm-item-top">
                    <b>{{ it.name }}</b>
                    <span class="vm-owned">持有 ×{{ it.qty }}</span>
                  </div>
                  <div class="vm-item-desc">{{ it.desc }}</div>
                </div>
                <div class="vm-item-act">
                  <span class="vm-price sell">+{{ formatMoney(it.unitPrice) }}</span>
                  <button type="button" class="vm-buy-btn" @click="doSell(it.name, 1)">賣 ×1</button>
                  <button v-if="it.qty > 1" type="button" class="vm-buy-btn bulk" @click="doSell(it.name, it.qty)">全賣</button>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </AppDialog>
  </div>
</template>

<style scoped>
.vm-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 10px;
  background: linear-gradient(180deg, rgba(46, 33, 19, 0.85), rgba(29, 20, 12, 0.92));
  border: 1px solid rgba(214, 170, 96, 0.42);
}
.vm-preview {
  display: flex;
  align-items: center;
  gap: 10px;
  cursor: pointer;
}
.vm-mini-sprite {
  width: 58px;
  height: 58px;
  flex: none;
  object-fit: contain;
  image-rendering: pixelated;
  border-radius: 8px;
  background: radial-gradient(circle, rgba(255, 244, 214, 0.92), rgba(232, 211, 170, 0.88));
  border: 1px solid rgba(206, 162, 92, 0.65);
  padding: 2px;
}
.vm-preview-body { min-width: 0; flex: 1; }
.vm-preview-title { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-bottom: 3px; color: #fbe5b2; }
.vm-badge {
  font-size: 11px;
  padding: 1px 7px;
  border-radius: 999px;
  background: rgba(84, 152, 82, 0.28);
  border: 1px solid rgba(132, 206, 120, 0.5);
  color: #cdf5c6;
}
.vm-preview-desc { margin: 0; line-height: 1.45; }
.vm-entry-btns { display: flex; flex-wrap: wrap; gap: 8px; }

.vm-modal { display: flex; flex-direction: column; gap: 12px; color: #f6ebd4; }
.vm-tabs {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding-bottom: 8px;
  border-bottom: 1px solid rgba(206, 162, 92, 0.3);
}
.vm-tab {
  padding: 7px 14px;
  border-radius: 999px;
  cursor: pointer;
  font-size: 13px;
  font-weight: 800;
  background: rgba(34, 24, 15, 0.9);
  border: 1px solid rgba(206, 162, 92, 0.35);
  color: #d9c5a0;
}
.vm-tab.active {
  background: linear-gradient(180deg, #b86c22, #7a400f);
  border-color: #f3c464;
  color: #fff8e6;
}
.vm-wallet {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  font-weight: 800;
  color: #3d220a;
  background: rgba(182, 128, 52, 0.22);
  border: 1px solid rgba(154, 102, 34, 0.45);
  padding: 4px 10px;
  border-radius: 999px;
}
.vm-disc-tag {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(68, 166, 98, 0.25);
  border: 1px solid rgba(118, 224, 146, 0.5);
  color: #b4f5c7;
}

.vm-grid {
  display: grid;
  grid-template-columns: 270px 1fr;
  gap: 14px;
  align-items: start;
}
.vm-farmer-stage {
  position: relative;
  border-radius: 12px;
  overflow: hidden;
  background: linear-gradient(180deg, #f8eed8 0%, #ead8b5 58%, #3c2918 58%, #281b10 100%);
  border: 1.5px solid rgba(214, 170, 96, 0.55);
  display: flex;
  flex-direction: column;
}
.vm-awning {
  height: 16px;
  background: repeating-linear-gradient(90deg, #b6432b 0 18px, #f7ebd2 18px 36px);
  border-bottom: 2px solid #6b2416;
}
.vm-sprite-wrap {
  display: grid;
  place-items: center;
  padding: 12px 10px 6px;
  cursor: pointer;
}
.vm-sprite {
  width: 196px;
  height: 196px;
  object-fit: contain;
  image-rendering: pixelated;
  filter: drop-shadow(0 8px 10px rgba(48, 28, 12, 0.35));
  transition: transform 0.16s ease;
}
.vm-sprite:hover { transform: scale(1.04) translateY(-2px); }
.vm-sprite.mood-happy { animation: vm-hop 0.34s ease; }
.vm-sprite.mood-hawk { animation: vm-tilt 0.3s ease; }
@keyframes vm-hop {
  0% { transform: translateY(0); }
  45% { transform: translateY(-9px); }
  100% { transform: translateY(0); }
}
@keyframes vm-tilt {
  0% { transform: rotate(0deg); }
  35% { transform: rotate(-4deg) scale(1.03); }
  70% { transform: rotate(3deg); }
  100% { transform: rotate(0deg); }
}

.vm-farmer-meta {
  padding: 10px 12px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.vm-farmer-meta h4 { margin: 0; font-size: 15px; color: #fae2ae; }
.vm-farmer-meta h4 small { font-size: 11.5px; color: #ccb68c; font-weight: 500; }
.vm-speech {
  font-size: 12.5px;
  line-height: 1.5;
  color: #362211;
  background: #f5e8cc;
  border: 1px solid #bf924f;
  border-radius: 8px;
  padding: 8px 10px;
  min-height: 58px;
}
.vm-chat-btn {
  padding: 6px 10px;
  border-radius: 7px;
  cursor: pointer;
  font-size: 12px;
  font-weight: 700;
  background: rgba(68, 46, 26, 0.9);
  border: 1px solid rgba(214, 170, 96, 0.5);
  color: #f9e6be;
}

.vm-shelf { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.vm-subtabs { display: flex; gap: 8px; flex-wrap: wrap; }
.vm-subtabs button {
  padding: 6px 12px;
  border-radius: 8px;
  cursor: pointer;
  font-size: 12.5px;
  font-weight: 700;
  background: rgba(32, 22, 14, 0.88);
  border: 1px solid rgba(206, 162, 92, 0.34);
  color: #d6c29d;
}
.vm-subtabs button.active {
  background: rgba(112, 66, 22, 0.72);
  border-color: #f0be5e;
  color: #fff6df;
}
.vm-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
  max-height: 430px;
  overflow-y: auto;
  padding-right: 4px;
}
.vm-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  padding: 8px 11px;
  border-radius: 9px;
  background: rgba(24, 17, 11, 0.88);
  border: 1px solid rgba(196, 152, 86, 0.28);
}
.vm-item-info { min-width: 0; flex: 1; }
.vm-item-top { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.vm-item-top b { font-size: 13.5px; color: #faebc8; }
.vm-owned {
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 999px;
  background: rgba(74, 154, 102, 0.24);
  color: #a9efb8;
}
.vm-item-desc { font-size: 11.5px; color: #bba784; margin-top: 2px; line-height: 1.4; }
.vm-item-act { display: flex; align-items: center; gap: 6px; flex: none; }
.vm-price { font-size: 12.5px; font-weight: 800; color: #ffd978; min-width: 58px; text-align: right; }
.vm-price.sell { color: #9cf0b6; }
.vm-buy-btn {
  padding: 5px 10px;
  border-radius: 6px;
  cursor: pointer;
  font-size: 12px;
  font-weight: 800;
  background: linear-gradient(180deg, #b86a1e, #7a3e0c);
  border: 1px solid #f0be5e;
  color: #fff6df;
}
.vm-buy-btn.bulk {
  background: rgba(58, 40, 22, 0.92);
  border-color: rgba(214, 170, 96, 0.55);
  color: #f8e3b5;
}
.vm-buy-btn:disabled { opacity: 0.42; cursor: not-allowed; }
.vm-empty { font-size: 13px; color: #a79475; padding: 14px 4px; }

@media (max-width: 760px) {
  .vm-grid { grid-template-columns: 1fr; }
  .vm-sprite { width: 142px; height: 142px; }
  .vm-wallet { margin-left: 0; }
  .vm-row { flex-direction: column; align-items: stretch; }
  .vm-item-act { justify-content: flex-end; }
}
</style>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { foodKeeperPortraitUrl, type FoodKeeperId } from '@/engine/farmerPortraits'
import { hasLifePerk } from '@/engine/lifeSkills'
import { formatMoney } from '@/engine/money'
import { pcOf } from '@/engine/party'
import {
  buyFromVegetableMarket,
  listSellableToFarmer,
  listSpecialtyFoodGoods,
  sellToVegetableMarket,
} from '@/engine/vegetableMarket'
import { useGame } from '@/stores/game'
import AppDialog from './AppDialog.vue'

const props = defineProps<{ kind: 'butcher' | 'bakery' }>()
const game = useGame()
const s = computed(() => game.state!)
const pc = computed(() => pcOf(s.value))

const open = ref(false)
const tab = ref<'prepared' | 'ingredients' | 'sell'>('prepared')
const feedback = ref('')

const keeperId = computed<FoodKeeperId>(() => (props.kind === 'butcher' ? 'npc_butcher_hawk' : 'npc_bakery_meli'))
const portraitSrc = computed(() => foodKeeperPortraitUrl(keeperId.value))
const meta = computed(() => props.kind === 'butcher'
  ? {
      icon: '🥩',
      title: '城南肉鋪',
      keeperName: '霍克',
      keeperTitle: '鐵案屠夫掌櫃',
      shortDesc: '案板整齊碼著鮮切五花肉、牛腩、羊排等生鮮主材，一旁還現烤著香腸、煙燻火腿排與濃湯罐，買完即吃或帶回灶台爆炒皆宜！',
      greeting: '歡迎進門！要帶幾塊好肉回去爆炒，還是先拿根剛出爐的香料烤肉腸墊墊肚子？',
      preparedLabel: '🍖 成品熟肉菜餚（買完即吃）',
      ingLabel: '🥩 生鮮肉品主材（下鍋炒菜）',
      btnLabel: '🥩 進入肉鋪採買',
    }
  : {
      icon: '🥖',
      title: '晨光麵包房',
      keeperName: '梅莉',
      keeperTitle: '麥香烘焙店主',
      shortDesc: '磚窯裡飄出熱騰騰的麥香與奶油甜味！既賣圓麵包、蜂蜜厚吐司與奶油焗派等基礎菜餚，也供應麵粉、鮮奶、土雞蛋與黃油蜂蜜原料！',
      greeting: '剛出爐的麵包和奶油焗派還燙手呢～要買點熱食路上吃，還是挑些麵粉黃油回去下廚呀？',
      preparedLabel: '🥐 現烤基礎菜餚與派點（即吃）',
      ingLabel: '🧈 烘焙與下廚原料（麵粉／鮮奶／奶油）',
      btnLabel: '🥖 進入麵包房採買',
    })

const hasDiscount = computed(() => hasLifePerk(pc.value, 'cook_50_extra') || hasLifePerk(pc.value, 'cook_100_steady'))

const preparedList = computed(() => {
  void game.stepTick
  return listSpecialtyFoodGoods(s.value, props.kind, 'prepared')
})
const ingList = computed(() => {
  void game.stepTick
  return listSpecialtyFoodGoods(s.value, props.kind, 'ingredients')
})
const sellList = computed(() => {
  void game.stepTick
  return listSellableToFarmer(s.value)
})

function doBuy(name: string, qty: number) {
  const res = buyFromVegetableMarket(s.value, keeperId.value, name, qty)
  if (!res.ok) {
    feedback.value = res.error ?? '白鸛不足喔……'
    return
  }
  game.stepTick += 1
  feedback.value = `「包好囉！【${name}】×${qty}，一共 ${formatMoney(res.totalCost ?? 0)}，慢用！」`
}

function doSell(name: string, qty: number) {
  const res = sellToVegetableMarket(s.value, keeperId.value, name, qty)
  if (!res.ok) {
    feedback.value = res.error ?? '這東西收不了喔。'
    return
  }
  game.stepTick += 1
  feedback.value = `「好鮮貨！【${name}】×${qty} 我收下了，這是 ${formatMoney(res.totalEarned ?? 0)}！」`
}

function eatNow(name: string) {
  game.eatMealItem(name, 'pc')
}
</script>

<template>
  <div class="fs-card">
    <div class="fs-preview" @click="open = true">
      <img :src="portraitSrc" :alt="meta.keeperName" class="fs-mini-sprite" />
      <div class="fs-preview-body">
        <div class="fs-title-row">
          <strong>{{ meta.icon }} {{ meta.title }}</strong>
          <span class="fs-keeper-pill">常駐店主・{{ meta.keeperName }}</span>
        </div>
        <p class="small muted fs-desc">{{ meta.shortDesc }}</p>
      </div>
    </div>
    <div class="fs-entry-row">
      <button type="button" class="primary small" @click="tab = 'prepared'; open = true">{{ meta.btnLabel }}</button>
      <button type="button" class="small" @click="tab = 'ingredients'; open = true">🧺 只看下廚原料</button>
    </div>

    <AppDialog :open="open" :title="meta.title" icon="store" width="920px" @close="open = false">
      <div class="fs-modal">
        <div class="fs-top">
          <div class="fs-tabs">
            <button type="button" :class="{ active: tab === 'prepared' }" @click="tab = 'prepared'">{{ meta.preparedLabel }}（{{ preparedList.length }}）</button>
            <button type="button" :class="{ active: tab === 'ingredients' }" @click="tab = 'ingredients'">{{ meta.ingLabel }}（{{ ingList.length }}）</button>
            <button type="button" :class="{ active: tab === 'sell' }" @click="tab = 'sell'">💰 賣出鮮肉／食材（{{ sellList.length }}）</button>
          </div>
          <div class="fs-wallet">
            💰 錢袋：<b>{{ formatMoney(s.money_cc) }}</b>
            <span v-if="hasDiscount" class="fs-disc">熟客 9 折</span>
          </div>
        </div>

        <div class="fs-grid">
          <aside class="fs-keeper">
            <div class="fs-sprite-box">
              <img :src="portraitSrc" :alt="meta.keeperName" class="fs-sprite" />
            </div>
            <div class="fs-keeper-info">
              <h4>{{ meta.keeperName }} <small>・{{ meta.keeperTitle }}</small></h4>
              <div class="fs-bubble">{{ feedback || meta.greeting }}</div>
            </div>
          </aside>

          <section class="fs-list">
            <template v-if="tab !== 'sell'">
              <div v-for="g in (tab === 'prepared' ? preparedList : ingList)" :key="g.name" class="fs-row">
                <div class="fs-item">
                  <div class="fs-item-hd">
                    <b>{{ g.name }}</b>
                    <span v-if="g.owned > 0" class="fs-owned">行囊已有 {{ g.owned }}</span>
                  </div>
                  <div class="fs-item-desc">{{ g.desc }}</div>
                </div>
                <div class="fs-act">
                  <span class="fs-price">{{ formatMoney(g.priceCc) }}</span>
                  <button type="button" class="fs-btn" :disabled="s.money_cc < g.priceCc" @click="doBuy(g.name, 1)">買 ×1</button>
                  <button type="button" class="fs-btn sub" :disabled="s.money_cc < g.priceCc * 5" @click="doBuy(g.name, 5)">×5</button>
                  <button v-if="tab === 'prepared' && g.owned > 0" type="button" class="fs-btn eat" @click="eatNow(g.name)">食用</button>
                </div>
              </div>
            </template>

            <template v-else>
              <p v-if="!sellList.length" class="fs-empty">行囊裡暫無可出售的鮮肉、鮮魚或農產食材。</p>
              <div v-for="it in sellList" :key="it.name" class="fs-row">
                <div class="fs-item">
                  <div class="fs-item-hd">
                    <b>{{ it.name }}</b>
                    <span class="fs-owned">持有 ×{{ it.qty }}</span>
                  </div>
                  <div class="fs-item-desc">{{ it.desc }}</div>
                </div>
                <div class="fs-act">
                  <span class="fs-price sell">+{{ formatMoney(it.unitPrice) }}</span>
                  <button type="button" class="fs-btn" @click="doSell(it.name, 1)">賣 ×1</button>
                  <button v-if="it.qty > 1" type="button" class="fs-btn sub" @click="doSell(it.name, it.qty)">全賣</button>
                </div>
              </div>
            </template>
          </section>
        </div>
      </div>
    </AppDialog>
  </div>
</template>

<style scoped>
.fs-card {
  display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; border-radius: 10px;
  background: linear-gradient(180deg, rgba(48, 32, 19, 0.88), rgba(28, 19, 11, 0.94));
  border: 1px solid rgba(214, 170, 96, 0.44);
}
.fs-preview { display: flex; align-items: center; gap: 10px; cursor: pointer; }
.fs-mini-sprite {
  width: 58px; height: 58px; flex: none; object-fit: contain; image-rendering: pixelated;
  border-radius: 8px; background: #f6ead2; border: 1px solid rgba(206, 162, 92, 0.65); padding: 2px;
}
.fs-preview-body { min-width: 0; flex: 1; }
.fs-title-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-bottom: 3px; color: #fbe5b2; }
.fs-keeper-pill {
  font-size: 11px; padding: 1px 7px; border-radius: 999px;
  background: rgba(164, 102, 42, 0.3); border: 1px solid rgba(226, 178, 96, 0.5); color: #ffe7b8;
}
.fs-desc { margin: 0; line-height: 1.45; }
.fs-entry-row { display: flex; flex-wrap: wrap; gap: 8px; }

.fs-modal { display: flex; flex-direction: column; gap: 12px; }
.fs-top {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px;
  padding-bottom: 8px; border-bottom: 1px solid rgba(164, 116, 48, 0.35);
}
.fs-tabs { display: flex; flex-wrap: wrap; gap: 6px; }
.fs-tabs button {
  padding: 6px 12px; border-radius: 999px; cursor: pointer; font-size: 12.5px; font-weight: 800;
  background: rgba(34, 24, 15, 0.9); border: 1px solid rgba(206, 162, 92, 0.38); color: #e2cfa8;
}
.fs-tabs button.active {
  background: linear-gradient(180deg, #b86c22, #7a400f); border-color: #f3c464; color: #fff8e6;
}
.fs-wallet {
  display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 800; color: #3d220a;
  background: rgba(182, 128, 52, 0.22); border: 1px solid rgba(154, 102, 34, 0.45);
  padding: 4px 10px; border-radius: 999px;
}
.fs-disc {
  font-size: 11px; padding: 1px 6px; border-radius: 999px; background: #2c7a42; color: #fff;
}

.fs-grid { display: grid; grid-template-columns: 245px 1fr; gap: 14px; align-items: start; }
.fs-keeper {
  border-radius: 12px; overflow: hidden; border: 1.5px solid rgba(206, 162, 92, 0.55);
  background: linear-gradient(180deg, #f8eed8 0%, #ead8b5 58%, #3c2918 58%, #281b10 100%);
}
.fs-sprite-box { display: grid; place-items: center; padding: 14px 10px 6px; }
.fs-sprite { width: 178px; height: 178px; object-fit: contain; image-rendering: pixelated; }
.fs-keeper-info { padding: 10px 12px 12px; display: flex; flex-direction: column; gap: 7px; }
.fs-keeper-info h4 { margin: 0; font-size: 15px; color: #fae2ae; }
.fs-keeper-info h4 small { font-size: 11.5px; color: #ccb68c; font-weight: 500; }
.fs-bubble {
  font-size: 12.5px; line-height: 1.5; color: #362211;
  background: #f5e8cc; border: 1px solid #bf924f; border-radius: 8px; padding: 8px 10px; min-height: 54px;
}

.fs-list { display: flex; flex-direction: column; gap: 7px; max-height: 430px; overflow-y: auto; padding-right: 4px; }
.fs-row {
  display: flex; justify-content: space-between; align-items: center; gap: 10px;
  padding: 9px 11px; border-radius: 9px; background: rgba(24, 17, 11, 0.9); border: 1px solid rgba(196, 152, 86, 0.3);
}
.fs-item { min-width: 0; flex: 1; }
.fs-item-hd { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.fs-item-hd b { font-size: 13.5px; color: #faebc8; }
.fs-owned { font-size: 11px; padding: 1px 6px; border-radius: 999px; background: rgba(74, 154, 102, 0.25); color: #a9efb8; }
.fs-item-desc { font-size: 11.5px; color: #bda884; margin-top: 2px; line-height: 1.4; }
.fs-act { display: flex; align-items: center; gap: 6px; flex: none; }
.fs-price { font-size: 12.5px; font-weight: 800; color: #ffd978; min-width: 54px; text-align: right; }
.fs-price.sell { color: #9cf0b6; }
.fs-btn {
  padding: 5px 10px; border-radius: 6px; cursor: pointer; font-size: 12px; font-weight: 800;
  background: linear-gradient(180deg, #b86a1e, #7a3e0c); border: 1px solid #f0be5e; color: #fff6df;
}
.fs-btn.sub { background: rgba(58, 40, 22, 0.92); border-color: rgba(214, 170, 96, 0.55); color: #f8e3b5; }
.fs-btn.eat { background: linear-gradient(180deg, #2f854b, #1e5932); border-color: #84e0a0; color: #ecfff1; }
.fs-btn:disabled { opacity: 0.42; cursor: not-allowed; }
.fs-empty { font-size: 13px; color: #664c2d; padding: 12px 4px; }

@media (max-width: 760px) {
  .fs-grid { grid-template-columns: 1fr; }
  .fs-sprite { width: 136px; height: 136px; }
  .fs-row { flex-direction: column; align-items: stretch; }
  .fs-act { justify-content: flex-end; }
}
</style>

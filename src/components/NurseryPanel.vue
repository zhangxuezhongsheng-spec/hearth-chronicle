<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { useGame } from '@/stores/game'
import {
  carriedChildren,
  childrenAtTemple,
  eligibleBabyCarriers,
  owedFee,
  ownHomes,
  templeDebt,
} from '@/engine/children'
import { familyRules } from '@/engine/pregMarks'
import { genderName, raceName } from '@/engine/data'
import { formatMoney } from '@/engine/money'
import ChildMovePicker from './ChildMovePicker.vue'

// 神殿的育幼院（docs/FAMILY.md 第 7.2 節）：寄在這裡的孩子、隨行帶在身邊的寶寶安置／抱走、繳寄養費、探望、改名、接回家、送到別的城
const game = useGame()
const s = computed(() => game.state!)
const kids = computed(() => childrenAtTemple(s.value, s.value.location))
const carried = computed(() => carriedChildren(s.value))
const carriers = computed(() => eligibleBabyCarriers(s.value))
const debt = computed(() => templeDebt(s.value))
const fee = computed(() => (familyRules.nursery as { fee_cc: number }).fee_cc)
const homesHere = computed(() => ownHomes(s.value).filter((h) => h.location === s.value.location))
const prepay = ref(7)
const prepayCost = computed(() => debt.value + Math.max(0, prepay.value) * fee.value * kids.value.length)

const pickCarrier = reactive<Record<string, string>>({})
function selectedCarrier(childId: string, fallback?: string): string {
  return pickCarrier[childId] || fallback || carriers.value[0]?.id || ''
}
function carrierName(carrierId: string): string {
  return s.value.party.find((m) => m.id === carrierId)?.name ?? '隊員'
}
function promptRename(childId: string, oldName: string) {
  const next = prompt('為寶寶取一個新名字（最多 16 字）：', oldName)
  if (!next || !next.trim() || next.trim() === oldName) return
  game.renameChild(childId, next.trim())
}
</script>

<template>
  <div class="nursery small">
    <p class="muted">寄養費每個孩子每天 {{ formatMoney(fee) }}，寄養的第一天不收。欠著的時候孩子照樣有人照顧，只是神殿的其他服務（治療、解咒、洗刺青、診察）要先繳清。</p>

    <div v-if="carried.length" class="carried-box">
      <h4 class="sub">🤱 正隨行帶在身邊的寶寶（懷抱者無法參戰）</h4>
      <ul class="plain">
        <li v-for="k in carried" :key="k.id" class="row">
          <span>
            🤱 <b>{{ k.name }}</b>
            <span class="muted">（{{ genderName(k.gender) }}・{{ raceName(k.race) }}・{{ s.time.day - k.born }} 天大・由 {{ k.where.kind === 'carried' ? carrierName(k.where.carrierId) : '' }} 懷抱）</span>
          </span>
          <span class="row">
            <button class="small primary" @click="game.moveChild(k.id, { kind: 'temple', location: s.location })">⛪ 安置到這座育幼院</button>
            <button v-for="h in homesHere" :key="h.id" class="small" @click="game.moveChild(k.id, { kind: 'home', home: h.id })">🏡 安置到「{{ h.name }}」</button>
            <span v-if="carriers.length > 1" class="row compact">
              <select
                class="small"
                :value="selectedCarrier(k.id, k.where.kind === 'carried' ? k.where.carrierId : undefined)"
                @change="pickCarrier[k.id] = ($event.target as HTMLSelectElement).value"
              >
                <option v-for="m in carriers" :key="m.id" :value="m.id">{{ m.name }}</option>
              </select>
              <button
                class="small"
                :disabled="k.where.kind === 'carried' && selectedCarrier(k.id, k.where.carrierId) === k.where.carrierId"
                @click="game.carryChild(k.id, selectedCarrier(k.id))"
              >換人抱</button>
            </span>
            <button class="small" @click="game.visitChild(k.id)">抱抱</button>
            <button class="small" @click="promptRename(k.id, k.name)">✏️ 改名</button>
          </span>
        </li>
      </ul>
    </div>

    <ul class="plain">
      <li v-for="k in kids" :key="k.id" class="row">
        <span>🍼 {{ k.name }} <span class="muted">（{{ genderName(k.gender) }}・{{ raceName(k.race) }}・{{ s.time.day - k.born }} 天大・母親{{ k.mother.name }}・父親{{ k.father?.name ?? '不明' }}<template v-if="owedFee(s, k)">・欠 {{ formatMoney(owedFee(s, k)) }}</template>）</span></span>
        <span class="row">
          <button class="small" @click="game.visitChild(k.id)">探望</button>
          <button class="small" @click="promptRename(k.id, k.name)">✏️ 改名</button>
          <span v-if="carriers.length" class="row compact">
            <select
              class="small"
              :value="selectedCarrier(k.id)"
              title="選擇由哪位隊員懷抱隨行（懷抱者無法參與戰鬥）"
              @change="pickCarrier[k.id] = ($event.target as HTMLSelectElement).value"
            >
              <option v-for="m in carriers" :key="m.id" :value="m.id">{{ m.name }}抱</option>
            </select>
            <button
              class="small"
              :disabled="s.money_cc < owedFee(s, k)"
              :title="s.money_cc < owedFee(s, k) ? '請先繳清欠費' : '抱起來帶在身邊同行（懷抱者會背負減益且無法參戰）'"
              @click="game.carryChild(k.id, selectedCarrier(k.id))"
            >🤱 帶在身邊</button>
          </span>
          <button v-for="h in homesHere" :key="h.id" class="small" :disabled="s.money_cc < owedFee(s, k)" @click="game.moveChild(k.id, { kind: 'home', home: h.id })">接回「{{ h.name }}」</button>
          <ChildMovePicker :child="k" />
        </span>
      </li>
      <li v-if="!kids.length" class="muted">這座神殿沒有寄養你的孩子。</li>
    </ul>
    <div v-if="kids.length" class="row">
      <span>欠的寄養費：{{ formatMoney(debt) }}</span>
      <label>再預繳 <input v-model.number="prepay" type="number" min="0" max="60" style="width: 60px" /> 天</label>
      <button class="small" :disabled="prepayCost <= 0 || s.money_cc < prepayCost" @click="game.payNursery(prepay)">繳費（{{ formatMoney(prepayCost) }}）</button>
    </div>
  </div>
</template>

<style scoped>
.nursery { display: grid; gap: 8px; }
.nursery p, .nursery ul, .nursery h4 { margin: 0; }
.sub { font-size: 0.92em; color: var(--accent); margin-bottom: 4px; }
.carried-box {
  display: grid;
  gap: 6px;
  padding: 8px 10px;
  border-radius: 6px;
  border: 1px solid rgba(232, 185, 84, 0.45);
  background: rgba(232, 185, 84, 0.08);
}
.row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; justify-content: space-between; }
.compact { gap: 4px; justify-content: flex-start; }
</style>

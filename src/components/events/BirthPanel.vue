<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useGame } from '@/stores/game'
import { birthOptions, birthPlaces, personOf, pregnancyOf, rollSuggestedBabyName } from '@/engine/pregnancy'
import { raceName } from '@/engine/data'

// 生產兩階段（docs/FAMILY.md 第 6 節）：
// 1. 生產階段（pendingBirth）：選擇去神殿生或自己生 -> 立即完成分娩並揭曉寶寶性別！
// 2. 揭曉性別與取名階段（pendingChildNaming）：告訴玩家生了男孩還是女孩，由玩家親自取名並決定由誰隨行懷抱或安置在哪裡。
const game = useGame()
const pb = computed(() => game.state?.pendingBirth)
const pn = computed(() => game.state?.pendingChildNaming)
const mother = computed(() => (game.state && pb.value ? personOf(game.state, pb.value.mother) : undefined))
const preg = computed(() => (game.state && pb.value ? pregnancyOf(game.state, pb.value.mother) : undefined))
const options = computed(() => (game.state ? birthOptions(game.state) : []))
const places = computed(() => (game.state ? birthPlaces(game.state) : []))

const name = ref('')
const place = ref('')
const rollCount = ref(0)

watch(
  () => pn.value?.childId,
  (id) => {
    if (!id || !pn.value) return
    name.value = ''
    place.value = ''
    rollCount.value = 0
  },
  { immediate: true },
)

const placeId = computed(() => place.value || places.value[0]?.id || '')
const genderText = computed(() => (pn.value?.gender === 'male' ? '小男孩' : '小女孩'))
const genderSymbol = computed(() => (pn.value?.gender === 'male' ? '♂' : '♀'))

function rerollName() {
  if (!game.state || !pn.value) return
  rollCount.value += 1
  name.value = rollSuggestedBabyName(game.state, pn.value.race, pn.value.gender, rollCount.value)
}

function submitNaming() {
  if (!pn.value) return
  const chosenPlace = placeId.value === 'auto' ? undefined : placeId.value
  game.confirmBabyNaming(name.value, chosenPlace)
}
</script>

<template>
  <!-- 第一階段：分娩 -->
  <section v-if="pb && mother" class="panel birth">
    <h3 class="title">🍼 {{ mother.id === 'pc' ? '你要生了' : `${mother.name}要生了` }}</h3>
    <p class="small">
      {{ pb.wild ? '來不及趕到聚落，只能在這裡生了。' : '預產的日子到了。' }}
      父親：{{ preg?.father?.name ?? '父親不明' }}。不管怎麼生，母子都會平安；不順利只會讓產後虛弱久一點。
    </p>
    <p class="small muted">完成生產後會立刻公佈寶寶的性別，接著由你親自為孩子取名並決定由誰懷抱隨行或安置去處。</p>
    <div class="row">
      <button
        v-for="o in options"
        :key="o.id"
        class="small primary"
        :disabled="!!o.disabled"
        :title="o.disabled ?? ''"
        @click="game.deliverBirth(o.id)"
      >
        {{ o.label }}
      </button>
    </div>
  </section>

  <!-- 第二階段：公佈性別 → 玩家取名與決定隨行／安置 -->
  <section v-else-if="pn" class="panel birth naming">
    <div class="reveal-banner" :class="pn.gender">
      <span class="reveal-icon">{{ pn.gender === 'male' ? '👶💙' : '👶💖' }}</span>
      <div class="reveal-copy">
        <h3 class="title">
          🎉 恭喜！{{ pn.motherId === 'pc' ? '你' : pn.motherName }}生下了一個健康的{{ genderText }}（{{ genderSymbol }} {{ raceName(pn.race) }}）！
        </h3>
        <p class="small muted">
          父親：{{ pn.fatherName ?? '父親不明' }}・{{ pn.ok ? '生產很順利' : '過程有些折騰，但母子平安' }}（產後虛弱約 {{ pn.postDays }} 天）
        </p>
      </div>
    </div>

    <label class="small field">
      <span>為這個{{ genderText }}取名</span>
      <input
        v-model="name"
        type="text"
        maxlength="16"
        :placeholder="`留空則使用推薦名「${pn.suggestedName}」`"
      />
      <button type="button" class="small" @click="rerollName">🎲 換個推薦名</button>
    </label>

    <label class="small field">
      <span>寶寶先安排在</span>
      <select :value="placeId" @change="place = ($event.target as HTMLSelectElement).value">
        <option v-for="p in places" :key="p.id" :value="p.id">{{ p.label }}</option>
      </select>
    </label>

    <p class="small muted">
      提示：選擇「帶在身邊」可抱著寶寶同行前往任意城市再安置進家裡或神殿育幼院，但懷抱嬰兒的隊員會背負減益並無法參與戰鬥。
    </p>

    <div class="row">
      <button type="button" class="small primary" @click="submitNaming">
        ✨ 確認名字「{{ name.trim() || pn.suggestedName }}」並完成安置
      </button>
    </div>
  </section>
</template>

<style scoped>
.birth { display: grid; gap: 8px; border-color: var(--accent); }
.birth h3, .birth p { margin: 0; }
.field { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
.field input[type="text"] { flex: 1 1 180px; }
.row { display: flex; flex-wrap: wrap; gap: 6px; }
.reveal-banner {
  display: flex;
  gap: 10px;
  align-items: center;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid rgba(232, 185, 84, 0.5);
  background: rgba(232, 185, 84, 0.1);
}
.reveal-banner.male {
  border-color: rgba(110, 175, 245, 0.55);
  background: rgba(110, 175, 245, 0.12);
}
.reveal-banner.female {
  border-color: rgba(242, 138, 178, 0.55);
  background: rgba(242, 138, 178, 0.12);
}
.reveal-icon { font-size: 1.7rem; line-height: 1; }
.reveal-copy { display: grid; gap: 3px; }
</style>

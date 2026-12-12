<script setup lang="ts">
import { AI_DESIGNS, AI_JUDGED_PLACES, NARRATE_KINDS, NPC_LIFE_AI, useSettings } from '@/stores/settings'
import Hint from './ui/Hint.vue'

// 所有 AI 開關（判定、AI 設計、自動寫出經過）：設定頁與冒險頁面的泡泡視窗共用，
// 每一項的「?」寫出會影響哪些行為。kinds：也列出自動寫出經過的日誌種類（設定頁用）。
// brief：只列判定與性經歷（主動行動旁邊的 AI 按鈕用）。
defineProps<{ kinds?: boolean; brief?: boolean }>()
const settings = useSettings()

const JUDGE_HINT = `開啟：先擲骰，再把骰值與完整資料交給 AI，由 AI 決定成敗（可能出乎預料）與後果，數值由程式夾在上限內；經過交給「敘事正文」寫出。
關閉：依規則判定（預設屬性與參考 DC）。
影響：${AI_JUDGED_PLACES}。
等待判定的行動也可以單次選「AI 判定」或「依規則判定」。`
const DESIGN_HINT: Record<string, string> = {
  roster: '開啟：第一次到一個地點時，請 AI 設計名單上居民的名字、外貌、性格與背景（種族、職業、等級、要價不變）。\n影響：這裡的人、酒館的候選冒險者。\n關閉：用規則生成的名字與設定。',
  shop: '開啟：每間店每天第一次進店時，請 AI 設計今天的特別商品與收購（店名不經 AI）。\n影響：商店、酒館的交易、黑市。\n關閉：只有一般的商品清單。',
  negotiation: '開啟：開始談判時，請 AI 依對象與情境設計可以採取的方式。\n影響：委託談判、奴隸與主人的談判等所有談判。\n關閉：用談判範本寫好的方式。\n談判裡「自己描述做法」的判定看「擲骰的行動交給 AI 判定」。',
}
const NARRATION_HINT = `開啟：勾選種類的日誌產生後，自動請「敘事正文」的模型寫出詳細經過。
關閉：不自動呼叫 AI，戰鬥直接顯示戰報，其他事件顯示簡述；每則日誌都可以按底下的筆圖示手動寫出經過。
AI 判定的主動行動：只要「主動行動」這個種類有勾，就會寫出經過，不看這個開關。`
const CAMP_NIGHT_HINT = `獨立控制點擊底部「長休」進入的博德之門風格營地 Galgame 劇場與自由續聊。
開啟：先由「判定」模型編排三幕劇本大綱與判斷自由打字意圖，再由「過場動畫」模型寫出交替旁白與角色對話（不受上方「AI 細節描述」總開關限制）。
關閉：完全不呼叫 AI，直接使用內建三幕規則劇本與離線回應流暢演繹。`
const SEX_HINT = `開啟：親密場景的日誌寫完經過之後（沒有寫經過時，日誌產生後），另外請「性經歷記錄」的模型讀這段經過，記下誰和誰發生了關係、性侍奉、初體驗、最喜歡的人與性癖；判定時不記。
記錄在角色詳情的「屬性與戰鬥」與人際關係裡看得到，成人場景的敘事與判定會附上。
關閉：不呼叫；記錄停在目前的樣子（日誌上還是可以手動記）。`
</script>

<template>
  <!-- 分成四組，每組一個小標題、底下的開關縮排：判定、寫出經過（底下是種類）、AI 設計、性經歷（成人向） -->
  <div class="ai-toggles">
    <div class="group small muted">判定</div>
    <div class="row-line sub">
      <label class="check"><input v-model="settings.aiJudge" type="checkbox" /> 擲骰的行動交給 AI 判定</label>
      <Hint :text="JUDGE_HINT" :width="340" />
      <span v-if="settings.aiJudge && !settings.ready('judge')" class="small warn">模型來源未設定，目前依規則判定</span>
    </div>

    <template v-if="!brief">
    <div class="group small muted">寫出經過</div>
    <div class="row-line sub">
      <label class="check"><input v-model="settings.aiNarration" type="checkbox" /> AI 細節描述：自動寫出經過</label>
      <Hint :text="NARRATION_HINT" :width="340" />
      <span v-if="settings.aiNarration && !settings.ready('narration')" class="small warn">「敘事正文」的模型來源未設定</span>
    </div>
    <!-- 自動寫出經過的日誌種類：緊接在「AI 細節描述」下面 -->
    <div v-if="kinds" class="kinds">
      <div v-for="k in NARRATE_KINDS" :key="k.id" class="kind-item">
        <label class="check small" :title="k.desc">
          <input v-model="settings.narrateKinds[k.id]" type="checkbox" />
          <span class="kind-name">{{ k.name }}</span>
          <span class="muted kind-desc">{{ k.desc }}</span>
        </label>
        <label
          v-if="k.id === 'combat' || k.id === 'boss'"
          class="check small kind-sub-nsfw"
          title="開啟後，戰敗時提示詞會提示 AI 在輸出戰敗正文時直接輸出 NSFW 劇情"
        >
          <input v-model="settings.narrateDefeatNsfw[k.id]" type="checkbox" />
          <span>戰敗nsfw</span>
        </label>
      </div>
    </div>
    <div class="row-line sub">
      <label class="check"><input v-model="settings.campNightAi" type="checkbox" /> 🌙 長休營地 Galgame 敘事：交給 AI 編劇與潤飾</label>
      <Hint :text="CAMP_NIGHT_HINT" :width="340" />
      <span v-if="settings.campNightAi && !settings.ready('judge') && !settings.ready('cutscene')" class="small warn">模型來源未設定，目前以本地規則劇本演繹</span>
    </div>

    <div class="group small muted">AI 設計</div>
    <div v-for="d in AI_DESIGNS" :key="d.id" class="row-line sub">
      <label class="check"><input v-model="settings.aiDesign[d.id]" type="checkbox" /> {{ d.name }}</label>
      <Hint :text="DESIGN_HINT[d.id]" :width="320" />
      <span v-if="settings.aiDesign[d.id] && !settings.ready(d.id)" class="small warn">模型來源未設定，目前不會呼叫</span>
    </div>
    <div v-if="settings.npcLife" class="row-line sub">
      <label class="check">
        <span>NPC 近況潤飾：</span>
        <select v-model="settings.npcLifeAi" aria-label="NPC 近況交給 AI 寫的時機">
          <option v-for="o in NPC_LIFE_AI" :key="o.id" :value="o.id">{{ o.name }}</option>
        </select>
      </label>
      <Hint text="不在身邊的熟人每隔幾天擲出近況時，何時請「NPC 近況」模型寫成故事：重逢時（見到他才寫，比較省）、每次擲骰時（跨天一次寫完）、不用 AI（只留簡短近況）。" :width="320" />
      <span v-if="settings.npcLifeAi !== 'off' && !settings.ready('life')" class="small warn">模型來源未設定，目前不會呼叫</span>
    </div>
    </template>

    <template v-if="settings.sexRecords">
      <div class="group small muted">性經歷（成人向）</div>
      <div class="row-line sub">
        <label class="check"><input v-model="settings.sexRecordAi" type="checkbox" /> 親密場景之後自動請 AI 記下</label>
        <Hint :text="SEX_HINT" :width="340" />
        <span v-if="!settings.ready('sexlog')" class="small warn">「性經歷記錄」的模型來源未設定，自動、手動都不會記</span>
      </div>
      <div v-if="settings.ready('sexlog')" class="row-line sub small muted">{{ settings.sexRecordAi ? '自動記錄失敗或逾時時，' : '關掉時，' }}親密場景日誌右下角的 ♥ 可以手動記。</div>
    </template>
  </div>
</template>

<style scoped>
.ai-toggles { display: grid; gap: 6px; }
.row-line { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.row-line.sub { padding-left: 14px; }
.kinds { padding-left: 36px; }
.group { margin-top: 4px; font-weight: bold; }
.group:first-child { margin-top: 0; }
.check { display: flex; gap: 6px; align-items: center; }
.check input { flex-shrink: 0; }
.kinds { display: grid; gap: 4px; }
.kinds .muted { margin-left: 4px; }
/* 種類名不換行、說明自動換行，長說明（像 BOSS 戰）不會把名字擠成兩行 */
.kinds .check { align-items: flex-start; }
.kinds .check input { margin-top: 3px; }
.kind-item { display: flex; flex-direction: column; gap: 2px; }
.kind-sub-nsfw { padding-left: 22px; color: var(--accent, #b53f2a); font-weight: 600; }
.kind-name { flex-shrink: 0; white-space: nowrap; }
.kind-desc { flex: 1 1 auto; min-width: 0; }
.warn { color: var(--warn); }
</style>

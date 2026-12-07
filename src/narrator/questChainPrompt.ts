// 動態 AI 任務鏈的外部 API 提示詞組裝器（將單一隨機事件交給外部 LLM 生成 3～5 環結構化任務鏈）

import { ATTR_IDS, attrName, className, enemies, geography, locationById, raceName } from '@/engine/data'
import { CELL_NAME } from '@/engine/grid'
import { playerRank } from '@/engine/guild'
import { pcOf } from '@/engine/party'
import { availableFacilitiesFor, nearestSettlementId } from '@/engine/questChain'
import type { GameState, PendingChainOffer } from '@/engine/types'
import type { Prompt } from './prompt'

const SYSTEM_PROMPT = `你是奇幻跑團 RPG《埃隆迪亞大陸》的動態任務鏈設計師。
玩家剛經歷了一件隨機事件並決定順藤摸瓜。請根據該事件與周邊世界切片，設計一條 3～5 環、環環相扣、充滿跑團策略選擇的任務鏈。

# 嚴格規則
1. 只輸出一個合法 JSON 物件，不要輸出任何 JSON 以外的解釋文字。
2. 先在 "chain_of_thought" 欄位寫下你的設計思維鏈（200～500 字）：如何承接觸發事件、每環如何安排五維單/雙屬性檢定與戰鬥節奏、失敗如何有代價而不卡死。
3. 節點數量（nodes）必須是 3～5 個，類型（kind）混合使用：
   - "choice"（主力！提供 3～4 個截然不同的策略選項，例如：說服[雙屬性 cha+int]、安撫[cha+fai]、威嚇[str，失敗可設 fail_combat 翻臉開打]、潛行[dex]、花少量金錢 cost_cc 或乾糧 cost_item 免檢定、或直接開戰 type:"combat"）
   - "combat"（整條鏈 1～2 場戰鬥，使用目錄給的真實怪物 id）
   - "check" 或 "story"（可用作調查或收尾）
4. 五種屬性 id 只能用：${ATTR_IDS.join(' / ')}（${ATTR_IDS.map((a) => `${a}=${attrName(a)}`).join('、')}）。雙屬性檢定請寫 "attrs": ["cha", "int"]。
5. **不要自己亂寫高額獎勵或自創道具**：引擎會依玩家過程中檢定成功/失敗次數自動按「金／銀／銅三檔」發放預設報酬，並在多次檢定失敗時讓任務直接走向失敗。你只需指定 "theme"（"combat" | "mystery" | "diplomacy" | "treasure"）。
6. 每個節點的地點（at）只能使用目錄裡列出的聚落、地下城與該聚落真正存在的設施（cell），或聚落近郊（outskirts）。
7. 請使用繁體中文撰寫所有劇情文字。

# JSON 輸出骨架
{
  "chain_of_thought": "步驟1… 步驟2… 步驟3…",
  "title": "≤18 字任務鏈名稱",
  "summary": "≤120 字總覽",
  "theme": "combat | mystery | diplomacy | treasure",
  "nodes": [
    {
      "title": "第1環標題",
      "kind": "choice",
      "at": { "where": "dungeon | settlement | cell | outskirts", "location": "地點id", "cell": "設施id(where=cell時)", "layer": "shallow(where=dungeon時)" },
      "text": "現場情境描述（60～180 字）",
      "options": [
        { "label": "選項名稱", "check": { "attrs": ["cha", "int"], "dc": 13 }, "success_text": "…", "fail_text": "…" },
        { "label": "威嚇對方", "check": { "attr": "str", "dc": 14 }, "success_text": "…", "fail_text": "談崩開打！", "fail_combat": { "enemies": [["bandit", 2]], "win_text": "…" } },
        { "label": "直接拔劍開戰", "type": "combat", "enemies": [["bandit", 2]], "success_text": "…" },
        { "label": "花錢打點", "cost_cc": 25, "success_text": "…" }
      ]
    },
    {
      "title": "清剿據點",
      "kind": "combat",
      "at": { "where": "outskirts", "location": "聚落id" },
      "text": "開戰前情境",
      "enemies": [["bandit", 2]],
      "win_text": "勝利後推進",
      "lose_text": "暫退提示"
    }
  ]
}`

export function buildQuestChainPrompt(state: GameState, offer: PendingChainOffer): Prompt {
  const pc = pcOf(state)
  const curLoc = locationById(state.location)
  const settlementId = nearestSettlementId(state)
  const settlement = locationById(settlementId)
  const facilities = availableFacilitiesFor(settlementId)
  const regionName = geography.regions.find((r) => r.id === curLoc.region)?.name ?? curLoc.region

  const nearEnemies = Object.values(enemies)
    .filter((e) => !e.boss && Math.abs(e.level - pc.level) <= 2)
    .sort((a, b) => Math.abs(a.level - pc.level) - Math.abs(b.level - pc.level))
    .slice(0, 14)
    .map((e) => `- ${e.id}：${e.name}（Lv.${e.level}，HP ${e.hp}）`)
    .join('\n')

  const partyLine = state.party
    .map((m) => `${m.name}（${raceName(m.race)}・${className(m.class)} Lv.${m.level}，力${m.attrs.str} 敏${m.attrs.dex} 智${m.attrs.int} 信${m.attrs.fai} 魅${m.attrs.cha}）`)
    .join('；')

  const user = `# 觸發事件（必須緊密承接）
- 事件名稱：${offer.title}
- 事件經過：${offer.summary}
- 發生位置：${curLoc.name}（id: ${curLoc.id}，類型: ${curLoc.type}，所屬地區: ${regionName}）

# 當前隊伍狀態
- 成員：${partyLine}
- 主角公會階級：${playerRank(state)} 級｜持有金錢：${state.money_cc} 白鸛幣

# 可用世界目錄（請只引用以下真實 id）
- 當前地點：${curLoc.id}（${curLoc.name}，${curLoc.type}）
- 最近聚落：${settlement.id}（${settlement.name}）
- 該聚落可用設施（where="cell" 時的 cell）：${facilities.map((c) => `${c}(${CELL_NAME[c]})`).join('、')}
- 建議怪物池（Lv.${pc.level} 附近）：
${nearEnemies}

請為這個事件生成一條 4 環（3～5 環皆可）精彩且有選擇張力的動態任務鏈 JSON。`

  return { system: SYSTEM_PROMPT, user }
}

export function repairQuestChainPrompt(base: Prompt, badReply: string, errorMessage: string): Prompt {
  return {
    system: base.system,
    user: `${base.user}

# 上一次回覆格式有誤，請修正
錯誤訊息：${errorMessage}
上一次回覆片段：
${badReply.slice(0, 1200)}

請只輸出修正後的完整合法 JSON 物件。`,
  }
}

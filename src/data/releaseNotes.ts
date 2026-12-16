export interface ReleaseNoteEntry {
  version: string
  date: string
  title: string
  highlights: string[]
  updateTips?: string[]
}

/** 當前對外發佈的遊戲版本號（每次發新版時更新此處，首頁大門徽標與「每版彈一次」更新說明會自動同步） */
export const APP_VERSION = 'v0.7.2'

export const SEEN_RELEASE_KEY = 'elondia_seen_release_version'

export const CURRENT_RELEASE: ReleaseNoteEntry = {
  version: APP_VERSION,
  date: '2026-12-16',
  title: '神匠鍛魂 —— 3D 打鐵三段重塑 × 12 項鍛造專精全接入 × 旅店與地下城關鍵修復',
  highlights: [
    '3D 爐火打鐵三段式重塑：改為「① 一次燒鐵定上限（滿 100% 續烤會慢慢過燒掉上限）→ ② 長按起錘蓄力・鬆開落錘慢敲（按太短沒力掉上限、原地死敲或過打斷刃）→ ③ 輔料降 DC 博弈 5 層附魔（3 連敗或第 3 層起失敗直接炸爐）」。',
    '鍛造熟練度與全部 12 項專精全面接入：0～300 級鍛造熟練度與 12 條里程碑專精（含舊鐵回爐斷刃救主材、無圖盲打掉上限減半、輔料進化雙倍共鳴、千錘靈光防斷 +1、神匠銘刻每局 1 次「神匠護爐」免炸護盾等）全部實裝並於工坊與結算即時展示。',
    '全大陸旅店 NPC 一鍵「住店」直進長休 × 河谷鎮格蕾塔修復：與任意旅店掌櫃對話新增「住店」按鈕點擊直接進入長休，修復旅店櫃檯前地板誤報不在旅店的問題；補齊河谷鎮銀鱗旅店格蕾塔全部旅店掌櫃欄位（含舊檔自癒）並開放旅店買酒食／交易。',
    '地下城故事模式雙重修復：嚴格禁止抓捕層主、BOSS 與一切地下城普通怪物（如墮落的見習修士），僅允許抓捕戰敗敵對 NPC；修復透過公會討伐任務（如晉升考核打瘋狂的敲鐘人）擊敗本層層主後未同步層主討伐進度（仍顯示 0/4）的問題。',
    'ComfyUI 生圖管線修復：強化 %prompt% 節點保護、大小寫／空格容錯與正負面提示詞嚴格隔離，並同步 ImpactWildcardProcessor 的 populated_text，修復生圖提示詞為空或誤覆蓋負面框異常。',
  ],
  updateTips: [
    '線上網頁端／安卓輕量（在線）版：重新整理網頁或劃掉手機後台重新打開 App 即可自動熱更新，既有存檔完整保留。',
    '存檔跨端轉移：點「複製」或「匯出」取得壓縮存檔碼後，在新設備「貼上文本匯入」即可 100% 還原。',
  ],
}

export const HISTORY_RELEASES: ReleaseNoteEntry[] = [
  {
    version: 'v0.7.1',
    date: '2026-12-16',
    title: '四季鍛火 —— 3D 爐火打鐵 × 實時四季與年齡 × 助戰與故事模式修復',
    highlights: [
      '全新 3D 爐火打鐵小遊戲：引入《天國：拯救 2》式沉浸鍛造流程——鼓風加熱五段劍胚、鐵砧揮錘迸發火花、淬火定型與 3D 擲骰，原傳統鍛造完整保留。',
      '實時時間流動 × 可調四季曆法（120／240／360 天）× 河谷鎮四季 3D 風貌 × 人物年齡成長開關。',
      '助戰系統重塑、郊外／BOSS 圖分層、Galgame 破限重生成、城鎮容器爆率平衡及故事模式空白序章修復。',
    ],
  },
  {
    version: 'v0.7.0',
    date: '2026-12-15',
    title: '爐火行營 —— 2.5D 長休沙盒 × 八人後勤編隊 × 介面與 AI 提速',
    highlights: [
      '全新 2.5D 長休營地沙盒：旅店暖室、野外篝火、溫馨私宅、地下城安全房 4 套大空間實景重做，走近灶台開炒、圍坐棋盤擲骰、與自由走動互動的同伴搭話。',
      '八人編隊 × 普通人營地後勤：隊伍上限擴至 8 人（4 戰鬥 + 4 營地備戰），開放招募普通人入駐營地並新增「營地吟遊」與次日增益。',
      '暗曜石鎏金 HUD、高空彩寶石定位、全城商鋪店主修復與夜話／地下城 1000～1500 字提速控字。',
    ],
  },
  {
    version: 'v0.6.9',
    date: '2026-12-15',
    title: '全 2.5D 城市室外工坊煥新 × 壓縮存檔碼 × 永久覆蓋簽名',
    highlights: [
      '全 2.5D 城市室外開放式工坊：晨光城、索里耶爾、萊茵堡與新手村共 16 處店鋪與馬廄全面改造為室外敞開建築並配齊專屬綠寶石駐守掌櫃。',
      '壓縮存檔碼與 160 KB 安全分片：手機端匯出自動 Gzip 壓縮約 84%，支援超長老檔分段貼上匯入與純文本系統分享。',
      '首頁版本號與更新說明：新增大門版本徽標與每版首次啟動更新說明彈窗；啟用永久固定安卓發佈簽名。',
    ],
  },
  {
    version: 'v0.6.8',
    date: '2026-12-15',
    title: '河谷鎮 NPC 生態重構 × 臨時委託系統 × 鏡頭手感升級',
    highlights: [
      '河谷鎮 NPC 生態與城門重構：新增東西門守衛與範圍進出、專屬攤位駐守 NPC 與全職業像素差分、向任意 NPC 請教生活技能。',
      '新增「臨時委託」與開放 AI 世界行動總線：長休刷新本城臨時委託、白色「!」氣泡與兩段式套話、冒險筆記「當前目標」動態指引與交付對話正文。',
      '體驗與修復：3D 街景滾輪弧線全景縮放、主角加速與 NPC 放慢、冒險日誌字號自由縮放、修復長休排版偏移及舊存檔讀檔崩潰。',
    ],
  },
]

export function hasSeenCurrentRelease(): boolean {
  try {
    if (typeof localStorage === 'undefined') return true
    return localStorage.getItem(SEEN_RELEASE_KEY) === APP_VERSION
  } catch {
    return true
  }
}

export function markCurrentReleaseSeen(): void {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.setItem(SEEN_RELEASE_KEY, APP_VERSION)
  } catch {
    // ignore private browsing quota errors
  }
}

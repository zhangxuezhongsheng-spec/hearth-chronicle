export interface ReleaseNoteEntry {
  version: string
  date: string
  title: string
  highlights: string[]
  updateTips?: string[]
}

/** 當前對外發佈的遊戲版本號（每次發新版時更新此處，首頁大門徽標與「每版彈一次」更新說明會自動同步） */
export const APP_VERSION = 'v0.7.1'

export const SEEN_RELEASE_KEY = 'elondia_seen_release_version'

export const CURRENT_RELEASE: ReleaseNoteEntry = {
  version: APP_VERSION,
  date: '2026-12-16',
  title: '四季鍛火 —— 3D 爐火打鐵 × 實時四季與年齡 × 助戰與故事模式修復',
  highlights: [
    '全新 3D 爐火打鐵小遊戲：引入《天國：拯救 2》式沉浸鍛造流程——鼓風加熱五段劍胚、鐵砧節奏揮錘迸發漫天火花、淬火定型與 3D 雙 d20 優勢定品階，原傳統鍛造完整保留。',
    '實時時間流動 × 可調四季曆法 × 河谷鎮四季風貌：時間改為每秒推進並支援一鍵加速；設定內可自由切換 120／240／360 天為一年（同步寫入世界書），實裝河谷鎮春櫻／夏晴／秋楓／冬雪 3D 風貌。',
    '人物年齡成長與開關：角色會隨年份增長年齡，設定頁新增開關可隨時鎖定年齡；特殊角色在結識主角並完成個人任務前保持凍齡。',
    '助戰系統重塑 × 郊外／BOSS 圖分層：非同隊 NPC 不再隨意介入常規野戰，僅當交戰實力懸殊巨大時才允許助戰；各地郊外改投低階特色魔物，BOSS 地圖投放高階強敵。',
    'Galgame 破限與重生成 × 城鎮容器平衡 × 故事模式修復：Galgame 模式新增「重新生成」並確保全路徑穩定注入破限預設；城鎮翻找容器爆率去等級化改為固定低機率出極品；徹底修復地下城故事模式空白序章／不輸出正文問題，序章跳過冗餘判定並強化 JSON 容錯與進度顯示。',
  ],
  updateTips: [
    '線上網頁端／安卓輕量（在線）版：無需卸載重裝 APK，劃掉手機後台重新打開 App 即可自動熱更新，既有存檔完整保留。',
    '安卓全量（離線）APK：與 v0.6.9／v0.7.0 共用永久固定發佈簽名，直接覆蓋安裝即可無縫保留存檔！',
    '存檔跨端轉移：點「複製」或「匯出」取得壓縮存檔碼後，在新設備「貼上文本匯入」即可 100% 還原。',
  ],
}

export const HISTORY_RELEASES: ReleaseNoteEntry[] = [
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

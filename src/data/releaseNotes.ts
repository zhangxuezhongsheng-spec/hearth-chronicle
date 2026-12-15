export interface ReleaseNoteEntry {
  version: string
  date: string
  title: string
  highlights: string[]
  updateTips?: string[]
}

/** 當前對外發佈的遊戲版本號（每次發新版時更新此處，首頁大門徽標與「每版彈一次」更新說明會自動同步） */
export const APP_VERSION = 'v0.7.0'

export const SEEN_RELEASE_KEY = 'elondia_seen_release_version'

export const CURRENT_RELEASE: ReleaseNoteEntry = {
  version: APP_VERSION,
  date: '2026-12-15',
  title: '爐火行營 —— 2.5D 長休沙盒 × 八人後勤編隊 × 介面與 AI 提速',
  highlights: [
    '全新 2.5D 長休營地沙盒：旅店暖室、野外篝火、溫馨私宅、地下城安全房 4 套大空間實景重做，走近灶台開炒、圍坐棋盤擲骰、與自由走動互動的同伴搭話；棋盤旁同伴自動成為默認牌友（可隨時換人）。',
    '八人編隊 × 普通人營地後勤：隊伍上限擴至 8 人（4 戰鬥 + 4 營地備戰，長休可自由輪換）；開放招募普通人入駐營地，新增「營地吟遊」技藝，大廚長休自動備菜贈佳餚，吟遊與各項生活技藝轉化為全隊次日營地增益。',
    '暗曜石鎏金 HUD 與高空彩寶石定位：左下角主角狀態卡與底部對稱操作欄全面重做，屬性與三色刻度條一目了然；視角拉高俯瞰全城時，主角頭頂自動浮現彩色菱形寶石輕鬆找人。',
    '全城商鋪生態與體驗修復：修復晨光城等 2.5D 城市商鋪建築直購問題並補齊固定駐守店主，優化晨光城冒險者與貴族人口比例，修復晨光城近郊入口。',
    '長休夜話與地下城故事模式提速控字：自動收緊裁判／大綱階段的無效長考與冗餘輸入，將夜話與地下城正文（含戰後敘事）統一硬控在 1000～1500 字，響應更快、節奏更緊湊。',
  ],
  updateTips: [
    '線上網頁端／安卓輕量（在線）版：無需卸載重裝 APK，劃掉手機後台重新打開 App 即可自動熱更新，既有存檔完整保留。',
    '安卓全量（離線）APK：與 v0.6.9 共用永久固定發佈簽名，從 v0.6.9 升級可直接覆蓋安裝保留存檔！若從更早版本升級，請先匯出壓縮存檔碼備份。',
    '存檔跨端轉移：點「複製」或「匯出」取得壓縮存檔碼後，在新設備「貼上文本匯入」即可 100% 還原。',
  ],
}

export const HISTORY_RELEASES: ReleaseNoteEntry[] = [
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

export interface ReleaseNoteEntry {
  version: string
  date: string
  title: string
  highlights: string[]
  updateTips?: string[]
}

/** 當前對外發佈的遊戲版本號（每次發新版時更新此處，首頁大門徽標與「每版彈一次」更新說明會自動同步） */
export const APP_VERSION = 'v0.6.9'

export const SEEN_RELEASE_KEY = 'elondia_seen_release_version'

export const CURRENT_RELEASE: ReleaseNoteEntry = {
  version: APP_VERSION,
  date: '2026-12-15',
  title: '全 2.5D 城市室外工坊煥新 × 壓縮存檔碼 × 永久覆蓋簽名',
  highlights: [
    '全 2.5D 城市室外開放式工坊：晨光城、索里耶爾、萊茵堡與新手村共 16 處鐵匠鋪、雜貨商行、草藥鋪、麵包房、肉鋪、鞋匠鋪與大城馬廄全面改造為風格統一的室外敞開建築，前排可直接步入互動，爐火、駿馬與貨架一目了然。',
    '跨區駐守 NPC 與活人行動對齊：每座室外店鋪配齊專屬綠寶石駐守掌櫃（日出而作、日落而息），霍克與梅莉遷至晨光南市敞開鋪面迎客，並自動平滑遷移舊存檔室內位置與寶箱。',
    '壓縮存檔碼與 160 KB 安全分片：手機端匯出與複製存檔現自動以 Gzip 壓縮約 84%，超長老檔自動切分安全分片並支援逐段累加貼上匯入與純文本系統分享，徹底解決安卓剪貼簿無法複製的問題。',
    '首頁版本號與更新說明：大門介面新增版本號標記，每個新版本首次啟動自動彈出一次更新說明，隨時可點版本號重溫。',
  ],
  updateTips: [
    '線上網頁端／安卓輕量（在線）版：無需卸載重裝 APK，劃掉手機後台重新打開 App 即可自動熱更新，既有存檔完整保留。',
    '安卓 APK 覆蓋更新說明：本版起已啟用永久固定發佈簽名。若是從更早的舊版 APK 升級，請先在舊版「存檔與讀檔」匯出壓縮存檔碼備份，卸載舊版並安裝新版一次後匯入；從今往後所有未來版本皆可直接覆蓋安裝！',
    '存檔跨端轉移：點「複製」或「匯出」取得壓縮存檔碼後可暫存至備忘錄或「檔案傳輸助手」，在新設備「貼上文本匯入」即可 100% 還原。',
  ],
}

export const HISTORY_RELEASES: ReleaseNoteEntry[] = [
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

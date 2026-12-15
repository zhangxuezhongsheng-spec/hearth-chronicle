/**
 * 跨平台通用檔案匯出層（覆蓋桌面瀏覽器、Electron 桌面版、Android 離線／輕量 APK、手機瀏覽器）。
 *
 * - Android Capacitor APK（帶 ElondiaNative 原生橋接）：直接寫入系統「下載/埃隆迪亞大陸/」目錄，並支援呼出系統分享面板；
 * - 舊版未更新 APK 的 Android WebView：自動嘗試 Web Share API 檔案分享並回報需開啟純文本複製兜底；
 * - 桌面瀏覽器與 Electron：透過 Blob URL 下載並將 revokeObjectURL 延長至 60 秒，避免另存為選路徑超過 1 秒導致 0 位元組失敗。
 */

export interface ElondiaNativeBridge {
  saveFile?: (fileName: string, base64Data: string, mimeType: string) => string
  shareFile?: (fileName: string, base64Data: string, mimeType: string) => string
}

declare global {
  interface Window {
    ElondiaNative?: ElondiaNativeBridge
    Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string }
  }
}

export interface DownloadResult {
  ok: boolean
  method: 'android-native' | 'web-share' | 'browser-blob' | 'webview-fallback'
  /** 人類可讀的保存位置或檔名提示 */
  location?: string
  /** 錯誤原因（若有） */
  error?: string
  /** 無原生橋接的舊版 Android WebView 無法可靠觸發 blob 下載，呼叫端應同時提供純文本複製兜底 */
  needsManualFallback?: boolean
}

const BLOB_REVOKE_DELAY_MS = 60_000

/** 大檔案安全分塊轉 Base64（避免 String.fromCharCode(...bytes) 超過 64KB 爆棧） */
export function toBase64(data: string | Uint8Array): string {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data
  const CHUNK = 0x8000
  const parts: string[] = []
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const slice = bytes.subarray(i, Math.min(bytes.length, i + CHUNK))
    let bin = ''
    for (let j = 0; j < slice.length; j++) bin += String.fromCharCode(slice[j]!)
    parts.push(bin)
  }
  return btoa(parts.join(''))
}

export function hasAndroidNativeSave(): boolean {
  return typeof window !== 'undefined' && typeof window.ElondiaNative?.saveFile === 'function'
}

export function hasAndroidNativeShare(): boolean {
  return typeof window !== 'undefined' && typeof window.ElondiaNative?.shareFile === 'function'
}

export function isAndroidWebView(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false
  if (window.Capacitor?.isNativePlatform?.() && window.Capacitor.getPlatform?.() === 'android') return true
  const ua = navigator.userAgent || ''
  return /Android/i.test(ua) && (/\bwv\b/i.test(ua) || /; wv\)/i.test(ua) || /Capacitor/i.test(ua))
}

function parseNativeBridgeResponse(raw: string, fallbackName: string): DownloadResult {
  try {
    const parsed = JSON.parse(raw) as { ok?: boolean; path?: string; error?: string }
    if (parsed.ok) {
      return { ok: true, method: 'android-native', location: parsed.path || `Download/埃隆迪亚大陆/${fallbackName}` }
    }
    return { ok: false, method: 'android-native', error: parsed.error || '原生儲存失敗', needsManualFallback: true }
  } catch {
    return { ok: true, method: 'android-native', location: raw || `Download/埃隆迪亚大陆/${fallbackName}` }
  }
}

function triggerBrowserBlobDownload(name: string, blob: Blob): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.rel = 'noopener'
  // 有些瀏覽器要把連結放進頁面裡，檔名才會生效
  document.body.appendChild(a)
  a.click()
  a.remove()
  // 延長至 60 秒再釋放：確保 Electron「另存為」或瀏覽器詢問下載路徑時有充裕時間完成寫入
  setTimeout(() => URL.revokeObjectURL(url), BLOB_REVOKE_DELAY_MS)
}

/** 讓瀏覽器／Electron／Android APK 下載一個檔案（文字或二進位，例如 zip） */
export function download(name: string, text: string | Uint8Array, type = 'application/json'): DownloadResult {
  // 1. Android 離線／輕量 APK 原生橋接：直接寫入系統「下載/埃隆迪亞大陸/」目錄
  if (hasAndroidNativeSave()) {
    try {
      const b64 = toBase64(text)
      const raw = window.ElondiaNative!.saveFile!(name, b64, type)
      return parseNativeBridgeResponse(raw, name)
    } catch (err) {
      return {
        ok: false,
        method: 'android-native',
        error: err instanceof Error ? err.message : String(err),
        needsManualFallback: true,
      }
    }
  }

  const blob = new Blob([text as BlobPart], { type })

  // 2. 舊版未含原生橋接的 Android WebView：blob 下載通常被 WebView 靜默忽略，嘗試 Web Share 並回報需純文本兜底
  if (isAndroidWebView()) {
    try {
      const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean; share?: (d: ShareData) => Promise<void> }
      const file = new File([blob], name, { type })
      if (typeof nav.share === 'function' && (!nav.canShare || nav.canShare({ files: [file] }))) {
        void nav.share({ files: [file], title: name }).catch(() => { /* user cancelled */ })
        return { ok: true, method: 'web-share', location: name, needsManualFallback: false }
      }
    } catch {
      // fall through to blob + manual fallback notice
    }
    try {
      triggerBrowserBlobDownload(name, blob)
    } catch {
      // ignore
    }
    return {
      ok: false,
      method: 'webview-fallback',
      location: name,
      needsManualFallback: true,
    }
  }

  // 3. 桌面瀏覽器、Electron 桌面版、一般行動瀏覽器
  triggerBrowserBlobDownload(name, blob)
  return { ok: true, method: 'browser-blob', location: name }
}

/** 呼出系統分享面板分享檔案（優先走 Android APK 原生分享，其次走瀏覽器 Web Share API，最後降級為下載） */
export async function shareFile(name: string, text: string | Uint8Array, type = 'application/json'): Promise<DownloadResult> {
  if (hasAndroidNativeShare()) {
    try {
      const b64 = toBase64(text)
      const raw = window.ElondiaNative!.shareFile!(name, b64, type)
      return parseNativeBridgeResponse(raw, name)
    } catch (err) {
      return { ok: false, method: 'android-native', error: err instanceof Error ? err.message : String(err), needsManualFallback: true }
    }
  }
  const blob = new Blob([text as BlobPart], { type })
  try {
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean; share?: (d: ShareData) => Promise<void> }
    const file = new File([blob], name, { type })
    if (typeof nav.share === 'function' && (!nav.canShare || nav.canShare({ files: [file] }))) {
      await nav.share({ files: [file], title: name })
      return { ok: true, method: 'web-share', location: name }
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return { ok: false, method: 'web-share', error: '已取消分享' }
    }
  }
  return download(name, text, type)
}

/** 透過系統分享傳送純文本（特別適合壓縮存檔碼直傳微信「檔案傳輸助手」／QQ／手機備忘錄） */
export async function shareText(title: string, text: string): Promise<DownloadResult> {
  try {
    const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> }
    if (typeof nav.share === 'function') {
      await nav.share({ title, text })
      return { ok: true, method: 'web-share', location: title }
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return { ok: false, method: 'web-share', error: '已取消分享' }
    }
  }
  return { ok: false, method: 'webview-fallback', needsManualFallback: true }
}

/** 跨平台複製純文本至剪貼簿（同時兼容現代 Clipboard API 與舊版 Android WebView） */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // fallback to textarea selection below
    }
  }
  if (typeof document === 'undefined') return false
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.top = '-9999px'
    ta.style.left = '-9999px'
    document.body.appendChild(ta)
    ta.focus()
    ta.select()
    ta.setSelectionRange(0, text.length)
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  } catch {
    return false
  }
}

/** 檔名用的日期：YYYYMMDD */
export function dateStamp(d = new Date()): string {
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`
}

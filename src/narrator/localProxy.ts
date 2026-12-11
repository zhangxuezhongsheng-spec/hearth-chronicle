// 本機版內建轉送（docs/PROMPTS.md「本機轉送」）：本機版的啟動器（release/local 的 server.py、start-windows.ps1）
// 在 http://localhost:8473/proxy/ 提供轉送，請求從玩家自己的電腦送到服務，不經瀏覽器的跨域檢查（CORS）。
// 給沒開 CORS 的 OpenAI 相容服務（部分中轉站）用；線上版（GitHub Pages 只能放靜態檔案）沒有這個功能。
// 轉送的網址：/proxy/<http 或 https>/<主機[:port]>/<路徑>?<參數>；請求要帶 X-Elondia-Proxy: 1（別的網站送不出這個標頭，不能借用）。

export const PROXY_HEADER = 'X-Elondia-Proxy'

/** 是否為區網私有 IP 或 .local 主機名（讓手機透過電腦的區網網址存取時也能使用本機轉送） */
export function isPrivateLanHost(hostname: string): boolean {
  const h = hostname.toLowerCase()
  if (h.endsWith('.local')) return true
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(h)) return true
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return true
  const m172 = /^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(h)
  if (m172) {
    const second = Number(m172[1])
    if (second >= 16 && second <= 31) return true
  }
  return false
}

/** 遊戲現在是不是從本機或區網伺服器開的（本機版、手機區網網頁端或自建伺服器） */
export function onLocalhost(loc: Pick<Location, 'hostname'> | undefined = typeof location === 'undefined' ? undefined : location): boolean {
  const h = loc?.hostname ?? ''
  return h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || isPrivateLanHost(h)
}

/** 服務的網址換成經本機轉送的網址；格式不對時照原樣 */
export function proxiedURL(target: string, origin: string = typeof location === 'undefined' ? '' : location.origin): string {
  let u: URL
  try {
    u = new URL(target.trim())
  } catch {
    return target
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return target
  const path = u.pathname.replace(/\/+$/, '')
  return `${origin}/proxy/${u.protocol.slice(0, -1)}/${u.host}${path}${u.search}`
}

/** 本機轉送能不能用：啟動器回應 /proxy/ping（線上版、舊版啟動器、自己跑的伺服器都不能） */
export async function localProxyAvailable(): Promise<boolean> {
  if (!onLocalhost()) return false
  try {
    const res = await fetch(`${location.origin}/proxy/ping`, { headers: { [PROXY_HEADER]: '1' }, cache: 'no-store' })
    if (!res.ok) return false
    const body = (await res.json()) as { elondiaProxy?: boolean }
    return body.elondiaProxy === true
  } catch {
    return false
  }
}

let cachedProxy: boolean | null = null
let probingProxy: Promise<boolean> | null = null

/** 重設本機轉送探測快取（供測試或切換環境使用） */
export function resetLocalProxyCache(value: boolean | null = null) {
  cachedProxy = value
  probingProxy = null
}

/** 查詢（並快取）本機轉送是否可用 */
export async function ensureLocalProxy(): Promise<boolean> {
  if (!onLocalhost()) return false
  if (cachedProxy !== null) return cachedProxy
  if (!probingProxy) {
    probingProxy = localProxyAvailable().then((ok) => {
      cachedProxy = ok
      probingProxy = null
      return ok
    })
  }
  return probingProxy
}

/**
 * 自動搭配本機轉送送出請求（解決新版 ComfyUI 跨埠 Origin 403 與未加 --enable-cors-header 的瀏覽器 CORS 攔截）：
 * - 已確認本機轉送可用時直接走 /proxy/，避免瀏覽器主控台出現跨域錯誤；
 * - 尚未探測時先直連，若遇到瀏覽器 CORS 網路失敗或跨埠 Origin 403 且本機轉送可用，自動切換至 /proxy/ 重試。
 */
export async function proxyAwareFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const withProxyHeaders = (): RequestInit => {
    const h = new Headers(init.headers)
    h.set(PROXY_HEADER, '1')
    return { ...init, headers: h }
  }
  if (cachedProxy === true && onLocalhost()) {
    return fetch(proxiedURL(url), withProxyHeaders())
  }
  try {
    const res = await fetch(url, init)
    if (res.status === 403 && !init.signal?.aborted && onLocalhost() && await ensureLocalProxy()) {
      return fetch(proxiedURL(url), withProxyHeaders())
    }
    return res
  } catch (err) {
    if (!init.signal?.aborted && onLocalhost() && await ensureLocalProxy()) {
      return fetch(proxiedURL(url), withProxyHeaders())
    }
    throw err
  }
}

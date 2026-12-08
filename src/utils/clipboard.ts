/**
 * 跨瀏覽器剪貼簿複製：
 * - 優先使用 navigator.clipboard.writeText（HTTPS / localhost）
 * - 非 HTTPS 區網（例如手機連 http://192.168.x.x:8473）或舊版 WebView / Safari 權限受限時，
 *   自動降級為離屏 textarea + document.execCommand('copy')，避免報 TypeError 或靜默失效。
 */
export async function copyText(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // 某些瀏覽器在非安全來源或未聚焦時會 reject，改走下方 execCommand 降級
    }
  }
  if (typeof document === 'undefined' || !document.body) return false
  const ta = document.createElement('textarea')
  ta.value = text
  ta.setAttribute('readonly', '')
  ta.style.position = 'fixed'
  ta.style.top = '-9999px'
  ta.style.left = '-9999px'
  ta.style.opacity = '0'
  document.body.appendChild(ta)
  try {
    ta.focus()
    ta.select()
    ta.setSelectionRange(0, text.length)
    return typeof document.execCommand === 'function' ? document.execCommand('copy') : false
  } catch {
    return false
  } finally {
    document.body.removeChild(ta)
  }
}

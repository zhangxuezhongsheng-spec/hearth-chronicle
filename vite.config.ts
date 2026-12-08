import { readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, URL } from 'node:url'

import type { IncomingMessage, ServerResponse } from 'node:http'
import ts from 'typescript'
import { defineConfig, type Connect, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import vueDevTools from 'vite-plugin-vue-devtools'

// 版本號（首頁與設定頁顯示）：照 package.json
const version = (JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }).version

/**
 * @fontsource 的 CSS 每個字型切片都寫了 woff2 與舊的 woff 兩個檔案；現在的瀏覽器都支援 woff2，
 * 拿掉 woff 的那一段，建置結果少一千多個檔案（約 43 MB），GitHub Pages 同步檔案才不會逾時
 */
function woff2Only(): Plugin {
  return {
    name: 'woff2-only',
    enforce: 'pre',
    transform(code, id) {
      if (!id.includes('@fontsource') || !id.endsWith('.css')) return null
      return { code: code.replace(/,\s*url\([^)]+\.woff\)\s*format\('woff'\)/g, ''), map: null }
    },
  }
}

/**
 * 本機轉送（和本機版啟動器 release/local/server.py 一樣，docs/PROMPTS.md「本機版轉送」）：
 * 開發時的 `pnpm dev` 與 `pnpm preview` 也能勾「經本機版轉送」測試沒開 CORS 的服務。
 * /proxy/<http|https>/<主機[:port]>/<路徑>?<參數> 轉給服務；要帶 X-Elondia-Proxy: 1、Host 是本機，有 Origin 時要是這個開發伺服器
 */
function localRelay(): Plugin {
  const SKIP_REQUEST = new Set(['host', 'origin', 'referer', 'cookie', 'connection', 'keep-alive', 'proxy-connection', 'proxy-authorization',
    'te', 'trailer', 'transfer-encoding', 'upgrade', 'content-length', 'accept-encoding', 'x-elondia-proxy', 'expect'])
  const SKIP_RESPONSE = new Set(['connection', 'keep-alive', 'transfer-encoding', 'content-length', 'content-encoding', 'trailer', 'upgrade', 'set-cookie'])
  const json = (res: ServerResponse, status: number, body: unknown) => {
    res.statusCode = status
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.end(JSON.stringify(body))
  }
  const fail = (res: ServerResponse, status: number, message: string) => json(res, status, { error: { message, type: 'local_proxy_error' } })
  const handle: Connect.NextHandleFunction = (req: IncomingMessage, res: ServerResponse, next) => {
    const url = req.url ?? ''
    if (!url.startsWith('/proxy/')) return next()
    void (async () => {
      // Host 要是本機或私有區網 IP（支援手機透過區網連電腦網頁端；同時擋 DNS rebinding）
      const host = (req.headers.host ?? '').toLowerCase()
      const hostname = host.startsWith('[') ? host.slice(0, host.indexOf(']') + 1) : (host.split(':')[0] ?? '')
      const isPrivateLan = hostname.endsWith('.local')
        || /^192\.168\.\d{1,3}\.\d{1,3}$/.test(hostname)
        || /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname)
        || (() => { const m = /^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(hostname); return !!m && Number(m[1]) >= 16 && Number(m[1]) <= 31 })()
      const origin = req.headers.origin
      if (req.headers['x-elondia-proxy'] !== '1' || (!['localhost', '127.0.0.1', '[::1]'].includes(hostname) && !isPrivateLan)
        || (origin && origin !== `http://${req.headers.host}` && origin !== `https://${req.headers.host}`)) return fail(res, 403, '本機轉送只接受遊戲自己送出的請求')
      if (url === '/proxy/ping' || url.startsWith('/proxy/ping?')) return json(res, 200, { elondiaProxy: true })
      const m = /^\/proxy\/(https?)\/([^/?#]+)(.*)$/.exec(url)
      if (!m) return fail(res, 400, '轉送的網址格式不對')
      const target = `${m[1]}://${m[2]}${m[3]}`
      const headers: Record<string, string> = { 'accept-encoding': 'identity' }
      for (const [k, v] of Object.entries(req.headers)) {
        if (v === undefined || SKIP_REQUEST.has(k) || k.startsWith('sec-')) continue
        headers[k] = Array.isArray(v) ? v.join(', ') : v
      }
      const chunks: Buffer[] = []
      for await (const c of req) chunks.push(c as Buffer)
      const abort = new AbortController()
      res.on('close', () => abort.abort())
      let upstream: Response
      try {
        upstream = await fetch(target, {
          method: req.method, headers, signal: abort.signal,
          ...(chunks.length && req.method !== 'GET' && req.method !== 'HEAD' ? { body: Buffer.concat(chunks) } : {}),
        })
      } catch (e) {
        const cause = (e as { cause?: { message?: string } }).cause?.message ?? (e as Error).message
        return fail(res, 502, `本機轉送連不上 ${m[2]}：${cause}`)
      }
      res.statusCode = upstream.status
      upstream.headers.forEach((v, k) => { if (!SKIP_RESPONSE.has(k)) res.setHeader(k, v) })
      if (!upstream.body || req.method === 'HEAD') return res.end()
      // 一段一段即時轉（敘事是串流的）
      try {
        for await (const chunk of upstream.body as unknown as AsyncIterable<Uint8Array>) res.write(chunk)
      } catch {
        // 遊戲取消了請求，或連線中斷
      }
      res.end()
    })().catch((e) => {
      if (!res.headersSent) fail(res, 500, String(e))
      else res.end()
    })
  }
  return {
    name: 'elondia-local-relay',
    configureServer: (server) => { server.middlewares.use(handle) },
    configurePreviewServer: (server) => { server.middlewares.use(handle) },
  }
}

/**
 * 生產建置時移除僅供開發測試用的 public/dev-*-save.json（約 18.5 MB），
 * 保留 pnpm dev 時的 ?devSave= 快速除錯功能，同時顯著縮減網頁與桌面版體積。
 */
function stripDevSaves(): Plugin {
  let outDir = 'dist'
  return {
    name: 'strip-dev-saves',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir
    },
    closeBundle() {
      const dir = fileURLToPath(new URL(outDir, import.meta.url))
      try {
        for (const name of readdirSync(dir)) {
          if (/^dev-.*-save\.json$/i.test(name)) {
            rmSync(join(dir, name), { force: true })
          }
        }
      } catch {
        // 忽略建置目錄尚未就緒的情況
      }
    },
  }
}

/**
 * Vite 8 / Rolldown (Oxc) 按 Unicode 16.0 的 ID_Continue 表壓縮物件鍵名，會把含「・」(U+30FB)
 * 等字元的中文鍵名去掉引號（如 \u91CD\u9444\u7684\u9ECE\u660E\u30FB\u9577\u5F13:...）。
 * 但 Chrome <= 129 / 舊版 Android WebView / Safari < 18.2 採用 Unicode 15.1 以下，
 * 不承認 U+30FB 為合法識別字字元，載入時會直接拋出 Uncaught SyntaxError: Invalid or unexpected token。
 * 此插件在輸出階段精準將所有含非 ASCII 字元的未加引號物件鍵與屬性存取包回雙引號，徹底相容全版本引擎。
 */
function quoteNonAsciiKeys(): Plugin {
  const toAsciiJsonString = (s: string) =>
    JSON.stringify(s).replace(/[^\x00-\x7F]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`)
  const hasNonAscii = (s: string) => /[^\x00-\x7F]/.test(s)

  const rewriteCode = (fileName: string, code: string): string | null => {
    if (!/[^\x00-\x7F]|\\u[0-9a-fA-F]{4}|\\u\{/.test(code)) return null

    const sf = ts.createSourceFile(fileName, code, ts.ScriptTarget.ESNext, false, ts.ScriptKind.JS)
    const patches: Array<{ start: number; end: number; text: string }> = []

    const visit = (node: ts.Node): void => {
      if (
        (ts.isPropertyAssignment(node) || ts.isMethodDeclaration(node) || ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node))
        && ts.isIdentifier(node.name)
        && hasNonAscii(node.name.text)
      ) {
        patches.push({
          start: node.name.getStart(sf),
          end: node.name.getEnd(),
          text: toAsciiJsonString(node.name.text),
        })
      } else if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.name) && hasNonAscii(node.name.text)) {
        const dotStart = node.expression.getEnd()
        const opt = node.questionDotToken ? '?.' : ''
        patches.push({
          start: dotStart,
          end: node.name.getEnd(),
          text: `${opt}[${toAsciiJsonString(node.name.text)}]`,
        })
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)

    if (patches.length === 0) return null
    patches.sort((a, b) => a.start - b.start)
    const parts: string[] = []
    let cursor = 0
    for (const p of patches) {
      if (p.start < cursor) continue
      parts.push(code.slice(cursor, p.start), p.text)
      cursor = p.end
    }
    parts.push(code.slice(cursor))
    return parts.join('')
  }

  return {
    name: 'quote-non-ascii-keys',
    apply: 'build',
    enforce: 'post',
    // 在計算檔名雜湊前改寫 chunk，確保新舊版本的檔案雜湊不同、不會命中瀏覽器或 Android WebView 舊快取
    renderChunk(code, chunk) {
      if (!chunk.fileName.endsWith('.js')) return null
      const out = rewriteCode(chunk.fileName, code)
      return out ? { code: out, map: null } : null
    },
    // 兜底保護：若壓縮階段晚於 renderChunk，於 generateBundle 再次確保零未加引號非 ASCII 鍵
    generateBundle(_options, bundle) {
      for (const item of Object.values(bundle)) {
        if (item.type !== 'chunk' || !item.fileName.endsWith('.js')) continue
        const out = rewriteCode(item.fileName, item.code)
        if (out) item.code = out
      }
    },
  }
}

/**
 * 為建置產出的 CSS 自動補上舊瀏覽器回退宣告（不改變現代瀏覽器任何視覺）：
 * 1. dvh / svh / lvh（Chrome 108+ / Safari 15.4+）：自動於前面補一條等值 vh 宣告，避免舊 WebView 高度塌陷
 * 2. color-mix()（Chrome 111+ / Safari 16.2+ / Firefox 113+）：自動於前面補一條 rgba / 顏色回退，避免背景與邊框在舊瀏覽器變透明
 */
function cssCompatFallback(): Plugin {
  const THEME_RGB: Record<string, [number, number, number]> = {
    currentcolor: [128, 102, 72],
    'var(--danger)': [216, 96, 78],
    'var(--good)': [124, 186, 106],
    'var(--accent)': [217, 165, 74],
    'var(--accent-2)': [143, 179, 163],
    'var(--gold-hi)': [240, 208, 131],
    'var(--gold-lo)': [109, 81, 40],
    'var(--title)': [240, 208, 131],
    'var(--border)': [138, 106, 58],
    'var(--hp)': [200, 72, 58],
    'var(--mp)': [74, 131, 201],
    'var(--muted)': [154, 135, 104],
    'var(--text)': [239, 228, 204],
    'var(--panel)': [34, 26, 19],
    'var(--panel-2)': [45, 35, 26],
    'var(--bg)': [18, 13, 9],
    'var(--ink)': [51, 35, 26],
    'var(--parchment)': [236, 220, 182],
    'var(--r-common)': [201, 194, 178],
    'var(--r-uncommon)': [111, 191, 92],
    'var(--r-rare)': [79, 147, 216],
    'var(--r-epic)': [166, 107, 214],
    'var(--r-legendary)': [227, 154, 59],
    white: [255, 255, 255],
    black: [0, 0, 0],
  }

  const parseRgb = (colorStr: string): [number, number, number] | null => {
    const c = colorStr.trim()
    const key = c.toLowerCase().replace(/\s+/g, '')
    if (THEME_RGB[key]) return THEME_RGB[key]
    const hex6 = /^#([0-9a-f]{6})$/i.exec(c)
    if (hex6) {
      const h = hex6[1]!
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
    }
    const hex3 = /^#([0-9a-f]{3})$/i.exec(c)
    if (hex3) {
      const h = hex3[1]!
      return [parseInt(h[0]! + h[0]!, 16), parseInt(h[1]! + h[1]!, 16), parseInt(h[2]! + h[2]!, 16)]
    }
    const rgbm = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(c)
    if (rgbm) return [Number(rgbm[1]), Number(rgbm[2]), Number(rgbm[3])]
    return null
  }

  const splitTopComma = (s: string): string[] => {
    const out: string[] = []
    let depth = 0
    let start = 0
    for (let i = 0; i < s.length; i++) {
      const ch = s[i]
      if (ch === '(') depth++
      else if (ch === ')') depth = Math.max(0, depth - 1)
      else if (ch === ',' && depth === 0) {
        out.push(s.slice(start, i).trim())
        start = i + 1
      }
    }
    out.push(s.slice(start).trim())
    return out
  }

  const resolveColorMix = (inner: string): string => {
    const parts = splitTopComma(inner)
    if (parts.length < 3) return 'rgba(128,102,72,.2)'
    const parseSide = (side: string): { color: string; pct: number | null } => {
      const m = /^(.*?)\s+(\d+(?:\.\d+)?)%$/.exec(side.trim())
      if (m) return { color: m[1]!.trim(), pct: Number(m[2]) }
      const m2 = /^(\d+(?:\.\d+)?)%\s+(.*)$/.exec(side.trim())
      if (m2) return { color: m2[2]!.trim(), pct: Number(m2[1]) }
      return { color: side.trim(), pct: null }
    }
    const a = parseSide(parts[1]!)
    const b = parseSide(parts[2]!)
    if (b.color.toLowerCase() === 'transparent' || a.color.toLowerCase() === 'transparent') {
      const solid = b.color.toLowerCase() === 'transparent' ? a : b
      const other = b.color.toLowerCase() === 'transparent' ? b : a
      const pct = solid.pct ?? (other.pct !== null ? 100 - other.pct : 50)
      const alpha = Math.max(0, Math.min(1, Math.round(pct) / 100))
      const rgb = parseRgb(solid.color)
      if (rgb) return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha})`
      return solid.color
    }
    const rgbA = parseRgb(a.color)
    const rgbB = parseRgb(b.color)
    const wA = (a.pct ?? (b.pct !== null ? 100 - b.pct : 50)) / 100
    if (rgbA && rgbB) {
      const r = Math.round(rgbA[0] * wA + rgbB[0] * (1 - wA))
      const g = Math.round(rgbA[1] * wA + rgbB[1] * (1 - wA))
      const bl = Math.round(rgbA[2] * wA + rgbB[2] * (1 - wA))
      return `rgb(${r},${g},${bl})`
    }
    return wA >= 0.5 ? a.color : b.color
  }

  const replaceColorMixes = (val: string): string => {
    let out = val
    let guard = 0
    while (guard++ < 16) {
      const idx = out.indexOf('color-mix(')
      if (idx < 0) break
      let depth = 0
      let end = -1
      for (let i = idx + 'color-mix('.length - 1; i < out.length; i++) {
        if (out[i] === '(') depth++
        else if (out[i] === ')') {
          depth--
          if (depth === 0) { end = i; break }
        }
      }
      if (end < 0) break
      const inner = out.slice(idx + 'color-mix('.length, end)
      out = out.slice(0, idx) + resolveColorMix(inner) + out.slice(end + 1)
    }
    return out
  }

  const transformCss = (css: string): string => {
    if (!css.includes('color-mix(') && !/\d[dsl]vh\b/.test(css)) return css
    const out: string[] = []
    let i = 0
    const n = css.length
    let prevProp = ''

    while (i < n) {
      const ch = css[i]
      // 註釋直接保留
      if (ch === '/' && css[i + 1] === '*') {
        const end = css.indexOf('*/', i + 2)
        const next = end < 0 ? n : end + 2
        out.push(css.slice(i, next))
        i = next
        continue
      }
      // 區塊邊界重置前一個屬性名
      if (ch === '{' || ch === '}') {
        out.push(ch)
        prevProp = ''
        i++
        continue
      }
      if (ch === ';') {
        out.push(ch)
        i++
        continue
      }
      // 收集直到頂層 ; / { / }
      const start = i
      let depth = 0
      let quote = ''
      let colonPos = -1
      while (i < n) {
        const c = css[i]
        if (quote) {
          if (c === '\\') { i += 2; continue }
          if (c === quote) quote = ''
          i++
          continue
        }
        if (c === '"' || c === "'") { quote = c; i++; continue }
        if (c === '/' && css[i + 1] === '*') {
          const end = css.indexOf('*/', i + 2)
          i = end < 0 ? n : end + 2
          continue
        }
        if (c === '(') depth++
        else if (c === ')') depth = Math.max(0, depth - 1)
        else if (depth === 0) {
          if (c === ':' && colonPos < 0) colonPos = i
          else if (c === ';' || c === '{' || c === '}') break
        }
        i++
      }
      const seg = css.slice(start, i)
      const term = i < n ? css[i] : ''
      // 只有真正屬性宣告（結束於 ; 或 }，且非選擇器/at-rule）才插回退
      if ((term === ';' || term === '}') && colonPos > start) {
        const prop = css.slice(start, colonPos).trim()
        const val = css.slice(colonPos + 1, i).trim()
        const isValidProp = /^[a-z-][a-z0-9-]*$/i.test(prop) && !prop.startsWith('--')
        const needsCompat = isValidProp && (val.includes('color-mix(') || /\d+(?:\.\d+)?[dsl]vh\b/.test(val))
        if (needsCompat && prevProp !== prop.toLowerCase()) {
          let fb = val.replace(/(\d+(?:\.\d+)?)[dsl]vh\b/g, '$1vh')
          if (fb.includes('color-mix(')) fb = replaceColorMixes(fb)
          if (fb !== val && !fb.includes('color-mix(') && !/\d+(?:\.\d+)?[dsl]vh\b/.test(fb)) {
            out.push(`${prop}:${fb};`)
          }
        }
        if (isValidProp) prevProp = prop.toLowerCase()
      } else if (term === '{') {
        prevProp = ''
      }
      out.push(seg)
    }
    return out.join('')
  }

  return {
    name: 'css-compat-fallback',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      for (const item of Object.values(bundle)) {
        if (item.type === 'asset' && item.fileName.endsWith('.css') && typeof item.source === 'string') {
          item.source = transformCss(item.source)
        }
      }
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(version) },
  // 相對路徑：建置結果放在任何路徑底下都能用（例如 GitHub Pages 的 https://<帳號>.github.io/ElondiaRPG/）
  base: './',
  // 大型 JSON 統一轉成 JSON.parse(...)，避免 Vite 8 / Rolldown 產出未加引號的中文物件鍵名，在部分 WebView / 代理下觸發 SyntaxError
  json: {
    stringify: true,
  },
  plugins: [
    woff2Only(),
    stripDevSaves(),
    quoteNonAsciiKeys(),
    cssCompatFallback(),
    localRelay(),
    vue(),
    vueDevTools(),
  ],
  build: {
    target: ['es2019', 'chrome70', 'safari13'],
    cssTarget: ['chrome70', 'safari13'],
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        // 輸出純 ASCII 轉義的 JS（\uXXXX），徹底避免部分 Android WebView / 本機代理未帶 charset=utf-8 時把中文鍵或字面量誤當 Latin-1 解析而拋出 SyntaxError: Invalid or unexpected token
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ...({ charset: 'ascii' } as any),
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('/three/') || id.includes('\\three\\')) return 'vendor-three'
            if (id.includes('/vue/') || id.includes('\\vue\\') || id.includes('/@vue/') || id.includes('\\@vue\\') || id.includes('/pinia/') || id.includes('\\pinia\\')) {
              return 'vendor-vue'
            }
          }
          return undefined
        },
      },
    },
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@data': fileURLToPath(new URL('./data', import.meta.url)),
    },
  },
})

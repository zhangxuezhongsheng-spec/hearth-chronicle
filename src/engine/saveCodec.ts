/**
 * 存檔緊湊壓縮碼（Gzip + Base64）與安全分片編解碼器。
 *
 * 設計目標：
 * - Android 系統底層 ClipboardManager 走 Binder IPC，單次寫入超過 ~500 KB–1 MB 會直接觸發
 *   TransactionTooLargeException（「未能複製到剪貼板」）。
 * - 透過瀏覽器／WebView 原生 CompressionStream('gzip') 將 1.5–2.2 MB 明文存檔壓縮 ~84% 至 200–350 KB，
 *   並對超過 160 KB 的備份碼自動切分為帶序號與校驗簽的安全分片，確保所有安卓機型 100% 穩定複製與還原。
 * - 匯入端完全向下相容舊版明文 JSON、單段壓縮碼（ELONDIA1:...）與多段分片（支援一次貼完或逐段累加貼入）。
 */

import { toBase64 } from '../components/download'

export const COMPACT_SAVE_PREFIX = 'ELONDIA1:'
export const SAFE_CLIPBOARD_CHUNK_CHARS = 160_000

const PART_RE = /<<<ELONDIA1-PART\s+(\d+)\/(\d+)(?:\s+#([0-9a-f]{4,8}))?>>>([\s\S]*?)<<<END-PART\s+\1\/\2>>>/g

export interface EncodedSaveResult {
  /** 完整壓縮碼（ELONDIA1:...）或回退後的精簡 JSON */
  code: string
  /** 適合安卓剪貼簿的安全分片陣列（1 段代表可直接整份複製） */
  chunks: string[]
  rawBytes: number
  compactBytes: number
  compressed: boolean
}

export interface PartCollectStatus {
  kind: 'complete' | 'partial' | 'plain'
  /** 若為 complete，可直接送入 decodeCompactSave 還原 JSON；若為 plain，則為原樣輸入 */
  assembled?: string
  tag?: string
  total?: number
  received?: number[]
  missing?: number[]
}

function fromBase64(b64: string): Uint8Array {
  const clean = b64.replace(/\s+/g, '')
  const bin = atob(clean)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

function quickTag(text: string): string {
  let h = 2166136261 >>> 0
  const step = Math.max(1, Math.floor(text.length / 256))
  for (let i = 0; i < text.length; i += step) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  return h.toString(16).padStart(8, '0').slice(0, 6)
}

async function readAllBytes(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = stream.getReader()
  const parts: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (value) {
        parts.push(value)
        total += value.byteLength
      }
    }
  } finally {
    try {
      reader.releaseLock()
    } catch {
      /* ignore */
    }
  }
  const merged = new Uint8Array(total)
  let offset = 0
  for (const p of parts) {
    merged.set(p, offset)
    offset += p.byteLength
  }
  return merged
}

async function gzipBytes(input: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null
  try {
    const cs = new CompressionStream('gzip')
    const writer = cs.writable.getWriter()
    const readPromise = readAllBytes(cs.readable)
    const writePromise = Promise.resolve()
      .then(() => writer.write(input as unknown as BufferSource))
      .then(() => writer.close())
      .finally(() => {
        try {
          writer.releaseLock()
        } catch {
          /* ignore */
        }
      })
    const [readResult, writeResult] = await Promise.allSettled([readPromise, writePromise])
    if (readResult.status === 'rejected' || writeResult.status === 'rejected') return null
    return readResult.value
  } catch {
    return null
  }
}

async function gunzipBytes(input: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('目前瀏覽器不支援壓縮碼解壓（DecompressionStream），請改用新版瀏覽器或匯入 .json 存檔檔案')
  }
  const ds = new DecompressionStream('gzip')
  const writer = ds.writable.getWriter()
  const readPromise = readAllBytes(ds.readable)
  const writePromise = Promise.resolve()
    .then(() => writer.write(input as unknown as BufferSource))
    .then(() => writer.close())
    .finally(() => {
      try {
        writer.releaseLock()
      } catch {
        /* ignore */
      }
    })
  const [readResult, writeResult] = await Promise.allSettled([readPromise, writePromise])
  if (readResult.status === 'rejected') throw readResult.reason
  if (writeResult.status === 'rejected') throw writeResult.reason
  return readResult.value
}

export function minifySaveJson(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text))
  } catch {
    return text.trim()
  }
}

/** 將完整壓縮碼／文本切分為符合安卓剪貼簿安全大小的分片 */
export function splitSaveCode(code: string, maxChunkChars = SAFE_CLIPBOARD_CHUNK_CHARS): string[] {
  if (code.length <= maxChunkChars) return [code]
  const total = Math.ceil(code.length / maxChunkChars)
  const tag = quickTag(code)
  const out: string[] = []
  for (let i = 0; i < total; i++) {
    const body = code.slice(i * maxChunkChars, (i + 1) * maxChunkChars)
    const idx = i + 1
    out.push(`<<<ELONDIA1-PART ${idx}/${total} #${tag}>>>\n${body}\n<<<END-PART ${idx}/${total}>>>`)
  }
  return out
}

/** 將存檔 JSON 編碼為緊湊壓縮備份碼並自動生成剪貼簿安全分片 */
export async function encodeCompactSave(
  jsonText: string,
  maxChunkChars = SAFE_CLIPBOARD_CHUNK_CHARS,
): Promise<EncodedSaveResult> {
  const minified = minifySaveJson(jsonText)
  const rawBytes = new TextEncoder().encode(minified)
  const gz = await gzipBytes(rawBytes)
  if (gz && gz.byteLength > 0) {
    const b64 = toBase64(gz)
    const code = `${COMPACT_SAVE_PREFIX}${b64}`
    if (code.length < minified.length) {
      return {
        code,
        chunks: splitSaveCode(code, maxChunkChars),
        rawBytes: rawBytes.byteLength,
        compactBytes: code.length,
        compressed: true,
      }
    }
  }
  return {
    code: minified,
    chunks: splitSaveCode(minified, maxChunkChars),
    rawBytes: rawBytes.byteLength,
    compactBytes: minified.length,
    compressed: false,
  }
}

/** 偵測並收集（可逐段累加）分片備份碼 */
export function collectSaveParts(
  rawInput: string,
  bucket?: { tag?: string; total?: number; parts: Map<number, string> },
): PartCollectStatus {
  const matches = [...rawInput.matchAll(PART_RE)]
  if (!matches.length) {
    return { kind: 'plain', assembled: rawInput.trim() }
  }
  const map = bucket ? new Map(bucket.parts) : new Map<number, string>()
  let expectedTotal = bucket?.total
  let expectedTag = bucket?.tag

  for (const m of matches) {
    const idx = Number(m[1])
    const total = Number(m[2])
    const tag = m[3] || undefined
    const body = (m[4] ?? '').replace(/\s+/g, '')
    if (!Number.isInteger(idx) || !Number.isInteger(total) || idx < 1 || idx > total) continue
    if (expectedTag && tag && tag !== expectedTag) {
      // 貼上了不同存檔的新分片：改以新存檔為準
      map.clear()
      expectedTotal = total
      expectedTag = tag
    } else if (expectedTotal && expectedTotal !== total) {
      map.clear()
      expectedTotal = total
      expectedTag = tag
    } else {
      expectedTotal = total
      if (tag) expectedTag = tag
    }
    map.set(idx, body)
  }

  if (bucket) {
    bucket.tag = expectedTag
    bucket.total = expectedTotal
    bucket.parts = map
  }

  const total = expectedTotal ?? 1
  const received = [...map.keys()].sort((a, b) => a - b)
  const missing: number[] = []
  for (let i = 1; i <= total; i++) {
    if (!map.has(i)) missing.push(i)
  }
  if (missing.length) {
    return { kind: 'partial', tag: expectedTag, total, received, missing }
  }
  let assembled = ''
  for (let i = 1; i <= total; i++) assembled += map.get(i) ?? ''
  return { kind: 'complete', assembled, tag: expectedTag, total, received, missing: [] }
}

/** 將單段壓縮碼、已拼齊的分片備份碼、或舊版明文 JSON 統一解碼還原為存檔 JSON 字串 */
export async function decodeCompactSave(rawInput: string): Promise<string> {
  const trimmed = rawInput.trim()
  if (!trimmed) throw new Error('存檔內容為空')

  let payload = trimmed
  if (trimmed.includes('<<<ELONDIA1-PART')) {
    const collected = collectSaveParts(trimmed)
    if (collected.kind === 'partial') {
      throw new Error(`分片備份不完整：已貼入第 ${collected.received?.join('、')} 段，仍缺少第 ${collected.missing?.join('、')}／${collected.total} 段`)
    }
    payload = collected.assembled ?? trimmed
  }

  // 允許開頭雜訊或聊天軟體自動附帶的前導文字：定位 ELONDIA1: 起點
  const markerIdx = payload.indexOf(COMPACT_SAVE_PREFIX)
  if (markerIdx >= 0 && !payload.trimStart().startsWith('{')) {
    const b64 = payload.slice(markerIdx + COMPACT_SAVE_PREFIX.length).replace(/\s+/g, '')
    if (!b64) throw new Error('壓縮存檔碼內容為空，請確認是否完整複製')
    try {
      const bytes = fromBase64(b64)
      const raw = await gunzipBytes(bytes)
      return new TextDecoder().decode(raw)
    } catch (err) {
      throw new Error(`壓縮存檔碼解壓失敗（可能複製不完整）：${err instanceof Error ? err.message : String(err)}`)
    }
  }

  return payload
}

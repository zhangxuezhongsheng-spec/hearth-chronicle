import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { describe, expect, it, vi } from 'vitest'
import { copyText } from '@/utils/clipboard'

const ROOT = path.resolve(__dirname, '../..')

describe('跨瀏覽器與舊版 WebView 相容防線', () => {
  it('index.html 內聯補丁為純 ES5 語法，並在模擬 Chrome 70 / 舊 Safari 沙盒中正確補齊所有 ES2020–ES2024 與 Web API', async () => {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')
    const m = /<script>([\s\S]*?)<\/script>/.exec(html)
    expect(m).toBeTruthy()
    const inlineCode = m![1]!

    // 內聯補丁本身絕不能用 ES6+ 語法（const/let/箭頭函式/?. / ??），確保最老引擎也能先載入補丁
    expect(inlineCode).not.toMatch(/\b(const|let)\s+[a-zA-Z_$]/)
    expect(inlineCode).not.toContain('=>')
    expect(inlineCode).not.toContain('?.')
    expect(inlineCode).not.toContain('??')

    // 建立乾淨 VM 沙盒並刻意移除現代 API，模擬 Chrome 70 / iOS Safari 13
    const sandbox: Record<string, unknown> = {
      location: { protocol: 'http:', host: '192.168.1.5:8473', origin: 'http://192.168.1.5:8473', pathname: '/' },
      navigator: { userAgent: 'Mozilla/5.0 Chrome/70.0.3538.110 Mobile Safari/537.36' },
      document: {
        getElementById: () => null,
        addEventListener: () => {},
      },
      setTimeout,
      clearTimeout,
      AbortController,
      DOMException,
      URL: class MockURL extends URL {},
      ReadableStream: class MockReadableStream {
        private chunks: string[]
        constructor(chunks: string[]) { this.chunks = [...chunks] }
        getReader() {
          const list = this.chunks
          return {
            read: async () => (list.length ? { done: false, value: list.shift() } : { done: true, value: undefined }),
            releaseLock: () => {},
          }
        }
      },
      crypto: {},
    }
    sandbox.window = sandbox
    sandbox.addEventListener = () => {}

    const ctx = vm.createContext(sandbox)
    // 在沙盒內刻意刪除現代原型與靜態方法
    vm.runInContext(`
      delete Array.prototype.at;
      delete Array.prototype.flat;
      delete Array.prototype.flatMap;
      delete Array.prototype.findLast;
      delete Array.prototype.findLastIndex;
      delete Array.prototype.toSorted;
      delete Array.prototype.toReversed;
      delete Array.prototype.toSpliced;
      delete Array.prototype.with;
      delete String.prototype.at;
      delete String.prototype.replaceAll;
      delete String.prototype.matchAll;
      delete Object.hasOwn;
      delete Object.fromEntries;
      delete Object.groupBy;
      delete Promise.allSettled;
      delete Promise.any;
      delete Promise.withResolvers;
      delete URL.canParse;
      delete globalThis.structuredClone;
      globalThis.AbortSignal = function () {};
    `, ctx)

    // 執行 index.html 補丁
    vm.runInContext(inlineCode, ctx)

    // 驗證所有補丁皆已生效且行為正確
    const res = await vm.runInContext(`(async function () {
      var orig = [3, 1, 2];
      var sorted = orig.toSorted(function (a, b) { return a - b; });
      var rev = orig.toReversed();
      var spliced = orig.toSpliced(1, 1, 9);
      var replaced = orig.with(-1, 8);
      var flat = [1, [2, [3]]].flat(2);
      var flatMapped = [1, 2].flatMap(function (x) { return [x, x * 10]; });
      var fl = [10, 20, 30].findLast(function (x) { return x < 25; });
      var fli = [10, 20, 30].findLastIndex(function (x) { return x < 25; });
      var grouped = Object.groupBy(['a1', 'b1', 'a2'], function (s) { return s[0]; });
      var ma = Array.from('a1b2'.matchAll(/(\\d)/g)).map(function (m) { return m[1]; });
      var ra = 'foo-bar-foo'.replaceAll('foo', 'baz');
      var pwr = Promise.withResolvers();
      pwr.resolve(42);
      var pwrVal = await pwr.promise;
      var anyVal = await Promise.any([Promise.reject('e'), Promise.resolve('ok')]);
      var settled = await Promise.allSettled([Promise.resolve(1), Promise.reject('bad')]);
      var c1 = new AbortController();
      var c2 = new AbortController();
      var combined = AbortSignal.any([c1.signal, c2.signal]);
      c2.abort('stop');
      var timeoutSig = AbortSignal.timeout(10);
      var rs = new ReadableStream(['hi', 'there']);
      var chunks = [];
      for await (var ch of rs) chunks.push(ch);
      var cloned = structuredClone({ a: [1, 2], d: new Date(1000) });
      var uuid = crypto.randomUUID();
      var ro = new ResizeObserver(function () {});
      ro.disconnect();
      return {
        origUnchanged: orig.join(','),
        sorted: sorted.join(','),
        rev: rev.join(','),
        spliced: spliced.join(','),
        replaced: replaced.join(','),
        flat: flat.join(','),
        flatMapped: flatMapped.join(','),
        at: orig.at(-1),
        fl, fli,
        hasOwn: Object.hasOwn({ x: 1 }, 'x'),
        fromEntries: Object.fromEntries([['k', 'v']]).k,
        groupedA: grouped.a.join(','),
        ma: ma.join(','),
        ra, pwrVal, anyVal,
        settledLen: settled.length,
        combinedAborted: combined.aborted,
        hasTimeoutSig: typeof timeoutSig.aborted === 'boolean',
        streamChunks: chunks.join(' '),
        canParseOk: URL.canParse('https://example.com'),
        canParseBad: URL.canParse('not a url'),
        clonedOk: cloned.a[1] === 2 && cloned.d.getTime() === 1000,
        uuidOk: /^[0-9a-f-]{36}$/.test(uuid),
      };
    })()`, ctx)

    expect(res).toEqual({
      origUnchanged: '3,1,2',
      sorted: '1,2,3',
      rev: '2,1,3',
      spliced: '3,9,2',
      replaced: '3,1,8',
      flat: '1,2,3',
      flatMapped: '1,10,2,20',
      at: 2,
      fl: 20,
      fli: 1,
      hasOwn: true,
      fromEntries: 'v',
      groupedA: 'a1,a2',
      ma: '1,2',
      ra: 'baz-bar-baz',
      pwrVal: 42,
      anyVal: 'ok',
      settledLen: 2,
      combinedAborted: true,
      hasTimeoutSig: true,
      streamChunks: 'hi there',
      canParseOk: true,
      canParseBad: false,
      clonedOk: true,
      uuidOk: true,
    })
  })

  it('copyText 在非 HTTPS 區網缺少 navigator.clipboard 時自動降級走 execCommand("copy")', async () => {
    const origClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
    const execSpy = vi.fn(() => true)
    const origExec = (document as unknown as { execCommand?: unknown }).execCommand
    try {
      Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
      ;(document as unknown as { execCommand: typeof execSpy }).execCommand = execSpy
      const ok = await copyText('hello-lan')
      expect(ok).toBe(true)
      expect(execSpy).toHaveBeenCalledWith('copy')
    } finally {
      if (origClipboard) Object.defineProperty(navigator, 'clipboard', origClipboard)
      ;(document as unknown as { execCommand?: unknown }).execCommand = origExec
    }
  })

  it('AppDialog 與 imageUtils 皆包含舊版 Safari (< 15.4) 的安全降級保護', () => {
    const dialogSrc = fs.readFileSync(path.join(ROOT, 'src/components/AppDialog.vue'), 'utf8')
    expect(dialogSrc).toContain("typeof d.showModal === 'function'")
    expect(dialogSrc).toContain('dialog-fallback')
    expect(dialogSrc).toContain('height: 100vh; height: 100dvh;')

    const imgSrc = fs.readFileSync(path.join(ROOT, 'src/narrator/imageUtils.ts'), 'utf8')
    expect(imgSrc).toContain("typeof createImageBitmap === 'function'")
    expect(imgSrc).toContain("typeof blob.arrayBuffer === 'function'")
  })
})

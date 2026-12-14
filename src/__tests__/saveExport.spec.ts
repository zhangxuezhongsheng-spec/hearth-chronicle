import { afterEach, describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { download, shareFile, toBase64 } from '@/components/download'

describe('Cross-platform save export (Android Offline/Lite APK, Desktop Electron & Web)', () => {
  const origWindow = (globalThis as Record<string, unknown>).window
  const origNav = (globalThis as Record<string, unknown>).navigator
  const origDoc = (globalThis as Record<string, unknown>).document

  afterEach(() => {
    vi.restoreAllMocks()
    ;(globalThis as Record<string, unknown>).window = origWindow
    if (origNav !== undefined) Object.defineProperty(globalThis, 'navigator', { value: origNav, configurable: true })
    ;(globalThis as Record<string, unknown>).document = origDoc
  })

  it('encodes large UTF-8 strings and binary payloads to base64 safely without stack overflow', () => {
    const big = '埃隆迪亞存檔测试1234567890'.repeat(6000) // > 120KB UTF-8
    const b64 = toBase64(big)
    const decoded = Buffer.from(b64, 'base64').toString('utf8')
    expect(decoded).toBe(big)

    const bin = new Uint8Array(100_000)
    for (let i = 0; i < bin.length; i++) bin[i] = i & 0xff
    const binB64 = toBase64(bin)
    expect(Buffer.from(binB64, 'base64').length).toBe(100_000)
  })

  it('uses window.ElondiaNative.saveFile & shareFile on Android Offline/Lite APKs', async () => {
    const saveFile = vi.fn().mockReturnValue(JSON.stringify({ ok: true, path: 'Download/埃隆迪亚大陆/save.json' }))
    const nativeShare = vi.fn().mockReturnValue(JSON.stringify({ ok: true, path: 'save.json' }))
    ;(globalThis as Record<string, unknown>).window = {
      ElondiaNative: { saveFile, shareFile: nativeShare },
    }

    const res = download('save.json', '{"hello":"世界"}', 'application/json')
    expect(res).toEqual({
      ok: true,
      method: 'android-native',
      location: 'Download/埃隆迪亚大陆/save.json',
    })
    expect(saveFile).toHaveBeenCalledTimes(1)
    const [fname, b64, mime] = saveFile.mock.calls[0]!
    expect(fname).toBe('save.json')
    expect(mime).toBe('application/json')
    expect(Buffer.from(b64, 'base64').toString('utf8')).toBe('{"hello":"世界"}')

    const sRes = await shareFile('save.json', '{"hello":"世界"}', 'application/json')
    expect(sRes.ok).toBe(true)
    expect(nativeShare).toHaveBeenCalledTimes(1)
  })

  it('flags needsManualFallback on legacy Android WebView without native bridge or Web Share', () => {
    ;(globalThis as Record<string, unknown>).window = { Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' } }
    Object.defineProperty(globalThis, 'navigator', {
      value: { userAgent: 'Mozilla/5.0 (Linux; Android 13; wv) AppleWebKit/537.36' },
      configurable: true,
    })
    const clicked = vi.fn()
    ;(globalThis as Record<string, unknown>).document = {
      createElement: () => ({ click: clicked, remove: vi.fn() }),
      body: { appendChild: vi.fn() },
    }
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})

    const res = download('old-apk.json', '{"a":1}')
    expect(res.method).toBe('webview-fallback')
    expect(res.needsManualFallback).toBe(true)
  })

  it('keeps browser/Electron blob URL alive for 60s instead of revoking after 1s', () => {
    vi.useFakeTimers()
    try {
      ;(globalThis as Record<string, unknown>).window = {}
      Object.defineProperty(globalThis, 'navigator', {
        value: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Electron/33.0.0' },
        configurable: true,
      })
      const clicked = vi.fn()
      ;(globalThis as Record<string, unknown>).document = {
        createElement: () => ({ click: clicked, remove: vi.fn(), href: '', download: '', rel: '' }),
        body: { appendChild: vi.fn() },
      }
      const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:desktop-save')

      const res = download('desktop.json', '{"ok":true}')
      expect(res.ok).toBe(true)
      expect(res.method).toBe('browser-blob')
      expect(clicked).toHaveBeenCalledTimes(1)

      // 10 秒後仍未撤銷，讓使用者有充裕時間在「另存為」視窗選資料夾
      vi.advanceTimersByTime(10_000)
      expect(revokeSpy).not.toHaveBeenCalled()
      vi.advanceTimersByTime(50_000)
      expect(revokeSpy).toHaveBeenCalledWith('blob:desktop-save')
    } finally {
      vi.useRealTimers()
    }
  })

  it('patch-android.mjs injects ElondiaFileBridge and file_paths.xml for both Offline and Lite packages', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'elondia-patch-test-'))
    try {
      const androidDir = join(tmp, 'android')
      const pkgDir = join(androidDir, 'app/src/main/java/com/hearthfire/legends/lite')
      mkdirSync(pkgDir, { recursive: true })
      mkdirSync(join(androidDir, 'app/src/main/res/xml'), { recursive: true })
      writeFileSync(
        join(androidDir, 'app/src/main/AndroidManifest.xml'),
        '<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application></application></manifest>',
        'utf8',
      )
      writeFileSync(
        join(androidDir, 'app/build.gradle'),
        'android { defaultConfig { versionCode 1 versionName "0.1" } buildTypes { release { minifyEnabled false } } }',
        'utf8',
      )
      writeFileSync(
        join(pkgDir, 'MainActivity.java'),
        'package com.hearthfire.legends.lite;\nimport com.getcapacitor.BridgeActivity;\npublic class MainActivity extends BridgeActivity {}\n',
        'utf8',
      )
      writeFileSync(
        join(androidDir, 'app/src/main/res/xml/file_paths.xml'),
        '<?xml version="1.0" encoding="utf-8"?><paths><external-path name="my_images" path="." /></paths>',
        'utf8',
      )

      const script = resolve(__dirname, '../../android-assets/patch-android.mjs')
      execFileSync(process.execPath, [script, androidDir, '0.7.6', '120', '/tmp/test.keystore'], { stdio: 'pipe' })

      const bridgeJava = readFileSync(join(pkgDir, 'ElondiaFileBridge.java'), 'utf8')
      const mainJava = readFileSync(join(pkgDir, 'MainActivity.java'), 'utf8')
      const fpXml = readFileSync(join(androidDir, 'app/src/main/res/xml/file_paths.xml'), 'utf8')

      expect(bridgeJava).toContain('package com.hearthfire.legends.lite;')
      expect(bridgeJava).toContain('MediaStore.Downloads.EXTERNAL_CONTENT_URI')
      expect(bridgeJava).toContain('public String saveFile(')
      expect(bridgeJava).toContain('public String shareFile(')
      expect(mainJava).toContain('addJavascriptInterface(new ElondiaFileBridge(this), "ElondiaNative")')
      expect(fpXml).toContain('<cache-path name="elondia_cache" path="." />')
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })
})

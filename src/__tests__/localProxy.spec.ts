import { afterEach, describe, expect, it, vi } from 'vitest'
import { onLocalhost, proxiedURL, proxyAwareFetch, resetLocalProxyCache } from '@/narrator/localProxy'

describe('local relay (本機版轉送)', () => {
  afterEach(() => {
    resetLocalProxyCache()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('rewrites a service URL to go through the launcher', () => {
    const o = 'http://localhost:8473'
    expect(proxiedURL('https://revnovel.org/v1', o)).toBe('http://localhost:8473/proxy/https/revnovel.org/v1')
    expect(proxiedURL('https://revnovel.org/v1/', o)).toBe('http://localhost:8473/proxy/https/revnovel.org/v1')
    expect(proxiedURL('http://127.0.0.1:8011/v1', o)).toBe('http://localhost:8473/proxy/http/127.0.0.1:8011/v1')
    expect(proxiedURL('https://api.example.com/v1?x=1', o)).toBe('http://localhost:8473/proxy/https/api.example.com/v1?x=1')
    // 格式不對的照原樣（交給連線錯誤的說明處理）
    expect(proxiedURL('revnovel.org/v1', o)).toBe('revnovel.org/v1')
  })

  it('counts localhost and private LAN hosts as local while rejecting public hosts', () => {
    expect(onLocalhost({ hostname: 'localhost' })).toBe(true)
    expect(onLocalhost({ hostname: '127.0.0.1' })).toBe(true)
    expect(onLocalhost({ hostname: '192.168.31.98' })).toBe(true)
    expect(onLocalhost({ hostname: '10.0.0.5' })).toBe(true)
    expect(onLocalhost({ hostname: '172.20.10.2' })).toBe(true)
    expect(onLocalhost({ hostname: '172.32.0.1' })).toBe(false)
    expect(onLocalhost({ hostname: 'yellow630914.github.io' })).toBe(false)
  })

  it('falls back to /proxy/ when ComfyUI rejects cross-port origin with 403 or CORS error', async () => {
    vi.stubGlobal('location', { hostname: '127.0.0.1', origin: 'http://127.0.0.1:8480' })
    const calls: string[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      calls.push(url)
      if (url === 'http://127.0.0.1:8188/object_info/KSampler') {
        return new Response('403: Forbidden', { status: 403 })
      }
      if (url === 'http://127.0.0.1:8480/proxy/ping') {
        return new Response(JSON.stringify({ elondiaProxy: true }), { status: 200 })
      }
      if (url === 'http://127.0.0.1:8480/proxy/http/127.0.0.1:8188/object_info/KSampler') {
        return new Response(JSON.stringify({ KSampler: { input: { required: {} } } }), { status: 200 })
      }
      if (url === 'http://127.0.0.1:8480/proxy/http/127.0.0.1:8188/prompt') {
        return new Response(JSON.stringify({ prompt_id: 'ok-1' }), { status: 200 })
      }
      return new Response('not found', { status: 404 })
    })

    const r1 = await proxyAwareFetch('http://127.0.0.1:8188/object_info/KSampler')
    expect(r1.status).toBe(200)
    // 第二次呼叫已知 /proxy 可用，應直接走代理不再撞 403
    const r2 = await proxyAwareFetch('http://127.0.0.1:8188/prompt', { method: 'POST', body: '{}' })
    expect(r2.status).toBe(200)
    expect(calls).toEqual([
      'http://127.0.0.1:8188/object_info/KSampler',
      'http://127.0.0.1:8480/proxy/ping',
      'http://127.0.0.1:8480/proxy/http/127.0.0.1:8188/object_info/KSampler',
      'http://127.0.0.1:8480/proxy/http/127.0.0.1:8188/prompt',
    ])
  })
})

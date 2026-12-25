import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import { initContent } from './stores/content'
import { parseSaveFile, preloadCurrent, slotMeta, slotStore } from './stores/saves'
import { useGame } from './stores/game'
import { ensureLocalProxy } from './narrator/localProxy'
// 字型隨遊戲打包（不連 Google Fonts）：依 unicode-range 切片，瀏覽器只下載畫面上用到的字
// 只留 400 / 700 兩個字重：每多一個字重就多一百多個切片，開設定、開存檔時會一次拉幾十片（實測慢上 1 秒多）
import '@fontsource/noto-serif-tc/400.css'
import '@fontsource/noto-serif-tc/700.css'
// 繁體字型缺的簡體字（世界書原文、AI 用簡體寫的正文）用 Noto Serif SC 補
import '@fontsource/noto-serif-sc/400.css'
import '@fontsource/noto-serif-sc/700.css'
import '@fontsource/lxgw-wenkai-tc/400.css'
import '@fontsource/lxgw-wenkai-tc/700.css'
import './style.css'

// 網站更新後，還開著的舊頁面要載入的程式檔已經換了名字（例如連線測試、AI 敘事要用的模組）：
// 原本的「Failed to fetch dynamically imported module」看不懂，改成請玩家重新整理
window.addEventListener('vite:preloadError', (e) => {
  const err = (e as Event & { payload?: unknown }).payload
  if (err instanceof Error) err.message = `遊戲已經更新到新版本，這個頁面還是舊的：請重新整理頁面（F5）再試一次。（${err.message}）`
})

// 自訂內容（怪物、物品、裝備）要在讀檔之前套用；即使儲存空間受限或資料損毀也不阻斷開機
try {
  initContent()
} catch (err) {
  console.warn('載入自訂世界資料時發生例外，改以原版資料啟動：', err)
}

// 進行中的遊戲存在 IndexedDB（非同步），加上 3 秒逾時防呆避免瀏覽器 IndexedDB 卡死導致白屏
const preloadWithTimeout = Promise.race([
  preloadCurrent().catch((err) => {
    console.warn('預載進行中存檔失敗，改以空白啟動：', err)
  }),
  new Promise<void>((resolve) => {
    window.setTimeout(() => {
      console.warn('IndexedDB 預載超過 3 秒未回應，跳過預載直接進入畫面')
      resolve()
    }, 3000)
  }),
])

void preloadWithTimeout.finally(() => {
  const app = createApp(App)
  app.use(createPinia())
  // 畫面（元件）裡出的程式錯誤：原本只印在瀏覽器的主控台，玩家看不到；改成錯誤泡泡，細節附上出錯的位置、元件鏈與首次根因
  let firstVueErr: string | null = null
  const formatComponentChain = (inst: unknown): string => {
    const names: string[] = []
    let cur = inst as {
      $options?: { __name?: string; name?: string; __file?: string }
      $parent?: unknown
      $?: { type?: { __name?: string; name?: string; __file?: string }; parent?: { proxy?: unknown } }
    } | null | undefined
    while (cur && names.length < 6) {
      const file = cur.$options?.__file || cur.$?.type?.__file
      const fileName = file ? file.split(/[\\/]/).pop()?.replace(/\.vue$/i, '') : undefined
      const name = cur.$options?.__name || cur.$options?.name || cur.$?.type?.__name || cur.$?.type?.name || fileName
      if (name) names.push(name)
      cur = (cur.$parent || cur.$?.parent?.proxy) as typeof cur
    }
    return names.reverse().join(' > ')
  }
  app.config.errorHandler = (err, instance, info) => {
    console.error(err)
    try {
      const msg = err instanceof Error ? err.message : String(err)
      if (!firstVueErr) {
        firstVueErr = `${err instanceof Error ? err.name : 'Error'}: ${msg}`
      }
      const chain = formatComponentChain(instance)
      const isCascade = msg.includes('emitsOptions') && firstVueErr && !firstVueErr.includes('emitsOptions')
      const details = [
        info,
        ...(chain ? [chain] : []),
        ...(isCascade ? [`首次錯誤：${firstVueErr}`] : []),
      ].join(' · ')
      useGame().reportBug(err, `畫面顯示（${details}）`)
    } catch {
      // 連錯誤泡泡都出不來：至少主控台有
    }
  }
  app.mount('#app')
  void ensureLocalProxy()
  ;(window as unknown as { __elondiaMounted?: boolean }).__elondiaMounted = true
  // 掛載全接口 API 自測工具，方便在瀏覽器 Console 直接呼叫 window.__elondiaApiSelfTest()
  ;(window as unknown as Record<string, unknown>).__elondiaApiSelfTest = async (includeImage = false) => {
    const [{ API_TEST_CASES, formatApiSelfTestReport, runAllApiTests }, { useSettings }, { usePrompts }, { useImageSettings }] = await Promise.all([
      import('./narrator/apiSelfTest'),
      import('./stores/settings'),
      import('./stores/prompts'),
      import('./stores/image'),
    ])
    const settings = useSettings()
    const prompts = usePrompts()
    const image = useImageSettings()
    const ids = API_TEST_CASES.filter((c) => c.defaultEnabled || (includeImage && c.id === 'image_render')).map((c) => c.id)
    const results = await runAllApiTests(
      {
        language: settings.language,
        sourceFor: (feature) => {
          const s = settings.sourceFor(feature)
          return { ...s, ready: settings.sourceReady(s.index) }
        },
        composeOptions: () => prompts.composeOptions(),
        image: {
          service: image.service,
          ready: image.ready(image.service),
          config: image.configs[image.service],
          ...(image.service === 'comfyui' ? { comfy: image.preset() } : {}),
        },
      },
      {
        ids,
        onUpdate: (r) => {
          if (r.status !== 'running') console.info(`[API自測] ${r.status.toUpperCase()} ${r.name} (${r.durationMs}ms): ${r.summary}${r.error ? ` | ${r.error}` : ''}`)
        },
      },
    )
    const report = formatApiSelfTestReport(results)
    console.log(report)
    return { results, report }
  }
  if (import.meta.env.DEV) {
    const url = new URL(window.location.href)
    const devSave = url.searchParams.get('devSave')
    const devMap: Record<string, { file: string; slotId: string; title: string }> = {
      'phase1-4': { file: '/dev-test-save.json', slotId: 'm-dev-phase1-4', title: 'Phase 1-4 全系統測試檔' },
      'phase5': { file: '/dev-phase5-save.json', slotId: 'm-dev-phase5', title: 'Phase 5 神話終局測試檔' },
      'rivervale': { file: '/dev-rivervale-save.json', slotId: 'm-dev-rivervale', title: '河谷鎮全新規劃實景檔' },
      'idol_backstage': { file: '/dev-idol-backstage-save.json', slotId: 'm-dev-idol-backstage', title: '河谷鎮・星屑三重奏後台已解鎖體驗檔' },
      'mage_vfx': { file: '/dev-mage-vfx-save.json', slotId: 'm-dev-mage-vfx', title: '大法師全系法術特效實戰體驗檔' },
      'martial_vfx': { file: '/dev-martial-vfx-save.json', slotId: 'm-dev-martial-vfx', title: '武聖全系近戰與位移特效實戰體驗檔' },
      'grid_small': { file: '/dev-grid-small-save.json', slotId: 'm-dev-grid-small', title: '小規模不規則高坡戰場展示檔' },
      'grid_mid': { file: '/dev-grid-mid-save.json', slotId: 'm-dev-grid-mid', title: '中規模古堡階梯高臺展示檔' },
      'grid_large': { file: '/dev-grid-large-save.json', slotId: 'm-dev-grid-large', title: '大規模三層斷崖混戰展示檔' },
      'soriel': { file: '/dev-soriel-save.json', slotId: 'm-dev-soriel', title: '索里耶爾王都擴建實景檔' },
      'dawnlight': { file: '/dev-dawnlight-save.json', slotId: 'm-dev-dawnlight', title: '晨光城道路疏通實景檔' },
      'silvermoon': { file: '/dev-silvermoon-save.json', slotId: 'm-dev-silvermoon', title: '銀月城林冠聖都實景檔' },
      'albena': { file: '/dev-albena-save.json', slotId: 'm-dev-albena', title: '阿爾貝納階梯山城實景檔' },
      'tidehaven': { file: '/dev-tidehaven-save.json', slotId: 'm-dev-tidehaven', title: '潮汐港半月巨港實景檔' },
      'coast_ferry': { file: '/dev-coast-ferry-save.json', slotId: 'm-dev-coast-ferry', title: '沿海渡口孤礁漁港實景檔' },
      'coral_bay': { file: '/dev-coral-bay-save.json', slotId: 'm-dev-coral-bay', title: '珊瑚灣鎮翡翠沙灘實景檔' },
      'rhineburg': { file: '/dev-rhineburg-save.json', slotId: 'm-dev-rhineburg', title: '萊茵堡軍事王都實景檔' },
      'house_decor': { file: '/dev-house-decor-save.json', slotId: 'm-dev-house-decor', title: '豪宅精裝家具檢視檔' },
      'bond_web': { file: '/dev-bond-web-save.json', slotId: 'm-dev-bond-web', title: '羈絆星圖豪華實景檔（18位關係）' },
      'fresh': { file: '/dev-fresh-save.json', slotId: 'm-dev-fresh', title: '全新滿人口開局檔（晨光城）' },
    }
    const preset = devSave ? devMap[devSave] : undefined
    if (preset) {
      void (async () => {
        try {
          const res = await fetch(preset.file, { cache: 'no-store' })
          if (!res.ok) return
          const text = await res.text()
          const data = parseSaveFile(text)
          const meta = slotMeta(preset.slotId, preset.title, 'manual', data)
          await slotStore().put(meta, data)
          const game = useGame()
          await game.refreshSlots()
          await game.loadSlot(preset.slotId)
          url.searchParams.delete('devSave')
          window.history.replaceState({}, '', url.pathname + url.search + url.hash)
        } catch (err) {
          console.error('[devSave] 載入測試存檔失敗:', err)
        }
      })()
    }
  }
})

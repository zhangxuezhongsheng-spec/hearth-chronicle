import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { MOBILE_MEDIA_QUERY } from '@/components/mobile/mobile'
import { isRevealed, reveal, type Area } from '@/engine/grid'

const ROOT = resolve(__dirname, '../..')

describe('遊戲優化與手機端適配檢查', () => {
  it('MOBILE_MEDIA_QUERY 同時涵蓋手機豎屏（<=768px）與觸控橫屏手機（<=500px 高）', () => {
    expect(MOBILE_MEDIA_QUERY).toContain('max-width: 768px')
    expect(MOBILE_MEDIA_QUERY).toContain('max-height: 500px')
    expect(MOBILE_MEDIA_QUERY).toContain('pointer: coarse')
  })

  it('index.html 開啟劉海安全區 viewport-fit=cover 與行動裝置全螢幕 meta', () => {
    const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8')
    expect(html).toContain('viewport-fit=cover')
    expect(html).toContain('mobile-web-app-capable')
    expect(html).toContain('apple-mobile-web-app-capable')
  })

  it('MobileGame.vue 已對齊營地夜話劇場、營地入睡、NPC/建築查找與時鐘暫停控制', () => {
    const src = readFileSync(resolve(ROOT, 'src/components/mobile/MobileGame.vue'), 'utf8')
    expect(src).toContain('<CampRestTheatre')
    expect(src).toContain('finishCampAndSleep')
    expect(src).toContain('<TabletopNpcLocator')
    expect(src).toContain('toggleWorldPause')
    expect(src).toContain('(max-height: 500px) and (pointer: coarse)')
  })

  it('App.vue 與 WorldOverviewMap.vue 懶載入 3D 模組，避免手機端首屏下載 Three.js', () => {
    const appSrc = readFileSync(resolve(ROOT, 'src/App.vue'), 'utf8')
    expect(appSrc).toMatch(/asyncView\(\(\)\s*=>\s*import\('@\/components\/tabletop\/TabletopStage\.vue'\)/)
    expect(appSrc).toMatch(/asyncView\(\(\)\s*=>\s*import\('@\/components\/mobile\/MobileGame\.vue'\)/)

    const wmSrc = readFileSync(resolve(ROOT, 'src/components/WorldOverviewMap.vue'), 'utf8')
    expect(wmSrc).toContain("import('./worldmap/WorldMap3D.vue')")
    expect(wmSrc).toContain("isMobile.value ? '2d' : '3d'")
  })

  it('OpeningGate.vue 採用絕對置中大門與垂直文件流前景，避免手機豎屏偏左與底欄重疊', () => {
    const gate = readFileSync(resolve(ROOT, 'src/components/opening/OpeningGate.vue'), 'utf8')
    expect(gate).toContain('transform: translate(-50%, -50%)')
    expect(gate).toContain('class="closed-bottom"')
    expect(gate).not.toMatch(/\.gate-dock\s*\{[^}]*position:\s*fixed/s)
  })

  it('AreaMap.vue 消除手機步行頓挫與 NPC 閃現（原生 DOM 獨佔座標、零延遲觸控與按住連續滑行、不因首次同步瞬移）', () => {
    const mapSrc = readFileSync(resolve(ROOT, 'src/components/AreaMap.vue'), 'utf8')
    // 1. live-npc 與 live-monster 模板不再透過 :style 寫入 --nx/--ny/--mx/--my 避免 Vue 重繪回退閃現
    expect(mapSrc).not.toContain("'--nx': npc.fx")
    expect(mapSrc).not.toContain("'--mx': m.fx")
    // 2. followerViews 自由模式不因每幀浮點座標變動而觸發 60fps 全組件重繪
    expect(mapSrc).toContain('applyFollowerDom()')
    expect(mapSrc).not.toContain('Math.round(fx * 50)')
    // 3. 支援手機觸控零延遲點選與單指按住連續牽引滑行
    expect(mapSrc).toContain("e.pointerType !== 'touch'")
    expect(mapSrc).toContain('onViewportPointerDown')
    expect(mapSrc).toContain('resolveViewportTouchDir')
    // 4. syncAuthoritativeNpcPositions 不因 !prevKey 或小跨度直接瞬移
    expect(mapSrc).not.toContain('if (force || !prevKey || dist > 12)')
    // 5. 深度平滑走路優化：純像素 transform 快取、視口滯回、解綁 game.here 排序、手機行走批次時鐘、恆速多路點、無強制回流
    expect(mapSrc).toContain('function formatCellTranslate(')
    expect(mapSrc).toContain('viewHysteresis')
    expect(mapSrc).toContain('MOBILE_WALK_CLOCK_INTERVAL_SEC')
    expect(mapSrc).toContain('cachedViewportRect')
    expect(mapSrc).toContain('for (const p of game.hereBase)')
    expect(mapSrc).not.toContain('for (const p of game.here)')

    const mgSrc = readFileSync(resolve(ROOT, 'src/components/mobile/MobileGame.vue'), 'utf8')
    expect(mgSrc).toContain('for (const p of game.hereBase)')
    expect(mgSrc).not.toContain('nearbyPeople(s.value)')
  })

  it('WorldMap3D.vue 支援手機單指拖動平移、雙指捏合縮放與豎屏/橫屏無遮擋 HUD', () => {
    const src = readFileSync(resolve(ROOT, 'src/components/worldmap/WorldMap3D.vue'), 'utf8')
    expect(src).toContain('touch-action: none')
    expect(src).toContain('activePointers')
    expect(src).toContain("dragMode = 'pinch'")
    expect(src).toContain('const detailOpen = ref(!isMobile.value)')
    expect(src).toContain('crest-mini-bar')
    expect(src).toContain('(max-height: 500px) and (pointer: coarse)')
  })

  it('CombatView.vue 與 Tabletop3DScene.vue 支援手機 3D 戰典與平面戰場一鍵切換及雙指觸控旋轉縮放', () => {
    const cv = readFileSync(resolve(ROOT, 'src/components/CombatView.vue'), 'utf8')
    expect(cv).toContain('elondia.mobileCombat3d')
    expect(cv).toContain('MobileCombat3DScene')
    expect(cv).toContain('toggleMobile3dMode')
    expect(cv).toContain(':tabletop-surface="mobile3dActive"')
    expect(cv).toContain('rosterSheetOpen')
    expect(cv).toContain('.tactical-wrap.tabletop-surface:not(.projected-ground)')

    const s3d = readFileSync(resolve(ROOT, 'src/components/tabletop/Tabletop3DScene.vue'), 'utf8')
    expect(s3d).toContain('mobileCombat?: boolean')
    expect(s3d).toContain('combatTouches')
    expect(s3d).toContain('readCombatPinch')
    expect(s3d).toContain('antialias: true')
    expect(s3d).toContain('THREE.PCFSoftShadowMap')
    expect(s3d).toContain('resolveTargetDpr')

    const btex = readFileSync(resolve(ROOT, 'src/components/tabletop/battleTileTextures.ts'), 'utf8')
    expect(btex).toContain('function makeCanvas(size = 256, scale = 2)')
    expect(btex).toContain('tex.anisotropy = aniso')
  })

  it('vite.config.ts 啟用生產包剔除 dev 存檔外掛與 Three/Vue 拆包配置', () => {
    const cfg = readFileSync(resolve(ROOT, 'vite.config.ts'), 'utf8')
    expect(cfg).toContain('stripDevSaves')
    expect(cfg).toContain('vendor-three')
    expect(cfg).toContain('vendor-vue')
    expect(cfg).toContain("target: ['es2019', 'chrome70', 'safari13']")
    expect(cfg).toContain("cssTarget: ['chrome70', 'safari13']")
  })

  it('index.html 與 style.css 具備舊版 Android Chrome 相容補丁與背景不平鋪兜底', () => {
    const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8')
    expect(html).toContain('Object.hasOwn')
    expect(html).toContain('Array.prototype.at')
    expect(html).toContain('structuredClone')
    expect(html).toContain('showBootFallback')

    const css = readFileSync(resolve(ROOT, 'src/style.css'), 'utf8')
    expect(css).toContain('background-repeat: no-repeat, no-repeat, repeat, no-repeat;')
    expect(css).toContain('min-height: 100vh;')
  })

  it('郊外野外地圖優化：O(1) 迷霧增量快取、怪物視口裁剪、A* 尋路冷卻與預算、手機免重排與濾鏡卸載', () => {
    // 1. grid.ts 實測：reveal 走過已探索區域不重配陣列，isRevealed 支援增量與外部陣列替換
    const wildArea: Area = {
      key: 'outskirts/test_wild',
      location: 'dawnlight',
      name: '測試近郊',
      kind: 'wild',
      width: 10,
      height: 10,
      cells: Array.from({ length: 100 }, () => ({ kind: 'grass' as const })),
      revealed: [],
      day: 1,
    }
    const origRef = wildArea.revealed
    expect(isRevealed(wildArea, 4, 4)).toBe(false)
    reveal(wildArea, 4, 4, 2)
    expect(wildArea.revealed).toBe(origRef)
    expect(isRevealed(wildArea, 4, 4)).toBe(true)
    expect(isRevealed(wildArea, 6, 6)).toBe(true)
    expect(isRevealed(wildArea, 0, 0)).toBe(false)
    const countAfterFirst = wildArea.revealed!.length
    // 再次揭露完全已探索的範圍：零陣列寫入與零重分配
    reveal(wildArea, 4, 4, 2)
    expect(wildArea.revealed).toBe(origRef)
    expect(wildArea.revealed!.length).toBe(countAfterFirst)
    // 外部直接替換 revealed 陣列時 isRevealed 立即同步
    wildArea.revealed = [0]
    expect(isRevealed(wildArea, 0, 0)).toBe(true)
    expect(isRevealed(wildArea, 4, 4)).toBe(false)

    // 2. AreaMap.vue：郊外不掃暖燈／家具、活體怪物視口裁剪、手機端跳過揭霧濾鏡動畫與高權重精英怪 drop-shadow
    const mapSrc = readFileSync(resolve(ROOT, 'src/components/AreaMap.vue'), 'utf8')
    expect(mapSrc).toContain("if (a.kind === 'wild' || a.kind === 'road') return []")
    expect(mapSrc).toContain("if (a.kind !== 'home' && !a.indoor) return []")
    expect(mapSrc).toContain('if (m.fx < minX || m.fx > maxX || m.fy < minY || m.fy > maxY) continue')
    expect(mapSrc).toContain('preloadPixelMonsterSprites(m.leadEnemyId, { mapOnly: true })')
    expect(mapSrc).toContain("if (isMobile.value || a.kind === 'settlement' || a.kind === 'home' || a.indoor) return")
    expect(mapSrc).toContain('.m-pixel-wrap.elite .m-pixel-sprite')
    expect(mapSrc).toContain('.live-monster.pixel.fighting .m-pixel-sprite')
    expect(mapSrc).toContain('simRadius: 15')

    // 3. MobileGame.vue：郊外地磚列入 PLAIN，避免底部情境列閃爍引起地圖視口每步重排
    const mgSrc = readFileSync(resolve(ROOT, 'src/components/mobile/MobileGame.vue'), 'utf8')
    expect(mgSrc).toContain("'grass', 'tallgrass', 'trail'")

    // 4. freeMove.ts：野外生態支援單幀尋路預算、遠距怪物休眠與失敗冷卻
    const fmSrc = readFileSync(resolve(ROOT, 'src/engine/freeMove.ts'), 'utf8')
    expect(fmSrc).toContain('repathCooldown')
    expect(fmSrc).toContain('maxPathfinds')
    expect(fmSrc).toContain('simRadius')
  })

  it('手機端冒險日誌防止軟鍵盤誤判橫屏與標題列橫向撐破溢出', () => {
    const mgSrc = readFileSync(resolve(ROOT, 'src/components/mobile/MobileGame.vue'), 'utf8')
    expect(mgSrc).toContain('(max-height: 500px) and (pointer: coarse) and (min-width: 560px)')
    expect(mgSrc).toContain('.typing .log-drawer { height: 100%;')
    expect(mgSrc).toContain('max-width: 100vw')

    const logSrc = readFileSync(resolve(ROOT, 'src/components/LogView.vue'), 'utf8')
    expect(logSrc).not.toMatch(/@media\s*\(max-width:\s*720px\)\s*\{[^}]*\.log-head\s*\{[^}]*flex-wrap:\s*nowrap/s)
    expect(logSrc).toContain('overflow-x: hidden')

    const actSrc = readFileSync(resolve(ROOT, 'src/components/ActionPanel.vue'), 'utf8')
    expect(actSrc).toContain('flex: 1 1 100%')
  })

  it('手機端精簡圖例、世界地圖移入工具列、懸浮發光日誌氣泡球、戰鬥單部署與 1/4 屏緊湊技能排版', () => {
    const mapSrc = readFileSync(resolve(ROOT, 'src/components/AreaMap.vue'), 'utf8')
    expect(mapSrc).toContain('v-if="game.hereBase.length && !isMobile" class="legend small"')
    expect(mapSrc).toContain('cam-world-map')

    const mpSrc = readFileSync(resolve(ROOT, 'src/components/MapPanel.vue'), 'utf8')
    expect(mpSrc).toContain('desktop-world-btn')
    expect(mpSrc).toContain(':show-world-map-btn="true"')

    const mgSrc = readFileSync(resolve(ROOT, 'src/components/mobile/MobileGame.vue'), 'utf8')
    expect(mgSrc).toContain('class="log-fab"')
    expect(mgSrc).toContain('onOrbPointerDown')
    expect(mgSrc).toContain('log-orb-glow')
    expect(mgSrc).toContain('class="log-drawer"')

    const cvSrc = readFileSync(resolve(ROOT, 'src/components/CombatView.vue'), 'utf8')
    expect(cvSrc).toContain(`v-if="!(combat.status === 'ongoing' && isDeploy)" class="panel actions m"`)
    expect(cvSrc).toContain('max-height: 27dvh;')
    expect(cvSrc).toContain('grid-template-columns: repeat(4, minmax(0, 1fr))')
  })

  it('手機 3D 戰鬥防止雙 WebGL 顯存回收黑屏、相機飛出遠裁面與 0×0 塌陷並支援自動降級', () => {
    const s3d = readFileSync(resolve(ROOT, 'src/components/tabletop/Tabletop3DScene.vue'), 'utf8')
    expect(s3d).toContain("'webgl-lost'")
    expect(s3d).toContain('webglcontextrestored')
    expect(s3d).toContain('if (!props.mobileCombat)')
    expect(s3d).toContain('if (nw < 32 || nh < 32) return')
    expect(s3d).toContain('const maxSafeDistance = 42')
    expect(s3d).toContain('if (webglContextLost || !renderer || !scene || !camera) return')

    const cv = readFileSync(resolve(ROOT, 'src/components/CombatView.vue'), 'utf8')
    expect(cv).toContain('@webgl-lost="onMobileWebglLost"')
    expect(cv).toContain('function onMobileWebglLost()')
  })

  it('手機「這裡／查找」與桌面「此處人物」面板展開時自動暫停周邊移動與時間，關閉後恢復', () => {
    const mgSrc = readFileSync(resolve(ROOT, 'src/components/mobile/MobileGame.vue'), 'utf8')
    expect(mgSrc).toContain("const PEOPLE_PAUSE_TOKEN = 'mobile-people-sheet'")
    expect(mgSrc).toContain("sheet.value === 'here' || sheet.value === 'locate'")
    expect(mgSrc).toContain('game.acquireWorldPause(PEOPLE_PAUSE_TOKEN)')
    expect(mgSrc).toContain('game.releaseWorldPause(PEOPLE_PAUSE_TOKEN)')
    expect(mgSrc).toContain('sheet-pause-note')

    const stageSrc = readFileSync(resolve(ROOT, 'src/components/tabletop/TabletopStage.vue'), 'utf8')
    expect(stageSrc).toContain("const DESKTOP_PEOPLE_PAUSE_TOKEN = 'desktop-people-drawer'")
    expect(stageSrc).toContain("drawerTab.value === 'people'")
    expect(stageSrc).toContain('game.acquireWorldPause(DESKTOP_PEOPLE_PAUSE_TOKEN)')
    expect(stageSrc).toContain('game.releaseWorldPause(DESKTOP_PEOPLE_PAUSE_TOKEN)')
  })
})

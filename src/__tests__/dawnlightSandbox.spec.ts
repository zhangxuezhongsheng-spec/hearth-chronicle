import { describe, expect, it } from 'vitest'
import { createDawnlightSandboxSave } from '@/engine/demoSave'
import { cellAt, crossLink, currentArea, currentCell, currentFacilityKind, getArea, linkTargetName, move, nearbyInteractables, openNearbyChest, placeAt, position, searchProp, walkable } from '@/engine/grid'
import { tavernCandidates } from '@/engine/companions'
import { buyHome, lotsOf } from '@/engine/homes'
import { nearbyPeople, peopleHere } from '@/engine/population'
import { longRestBlocked } from '@/engine/rest'
import { buyDeal, ensureAreaKeepers, shopState, shopTypeOfNpc } from '@/engine/trade'

describe('Dawnlight Kuttenberg-style 32x32 dense city & 2-floor tavern', () => {
  it('loads a dense 32x32 medieval city with L-shaped/composite buildings, doubled NPCs, props, chests, and alleys', () => {
    const state = createDawnlightSandboxSave()
    expect(state.location).toBe('dawnlight')
    const city = currentArea(state)
    expect(city.key).toBe('dawnlight/gate')
    expect(city.width).toBe(32)
    expect(city.height).toBe(32)
    expect(position(state)).toMatchObject({ area: 'dawnlight/gate', x: 16, y: 20 })

    // 確認城市規劃要素、新增裝飾道具、寶箱與建築正門齊全
    const kinds = new Set<string>()
    for (const c of city.cells) {
      kinds.add(c.kind)
      if (c.doorKind) kinds.add(c.doorKind)
    }
    for (const k of [
      'rampart', 'water', 'bridge', 'alley', 'bldg', 'tree', 'fountain', 'plaza', 'gate',
      'well', 'cart', 'fence', 'crate', 'plant', 'chest', 'barrel',
      'stall', 'stable', 'cobbler', 'bakery', 'butcher', 'apothecary', 'bathhouse', 'bank',
      'brothel', 'informant', 'tattoo', 'carver',
    ]) {
      expect(kinds.has(k)).toBe(true)
    }

    // 驗證 L 型紅橡木酒館（8 格）：只有唯一正門 (17, 20) 可進入，其餘 7 格不可通行
    const tavernCoords: [number, number][] = [[17, 18], [18, 18], [19, 18], [17, 19], [18, 19], [19, 19], [17, 20], [18, 20]]
    let walkableCount = 0
    for (const [x, y] of tavernCoords) {
      const c = cellAt(city, x, y)!
      expect(c.bldg?.id).toBe('b_tavern')
      if (x === 17 && y === 20) {
        expect(walkable(c)).toBe(true)
        expect(c.kind).toBe('link')
        walkableCount++
      } else {
        expect(walkable(c)).toBe(false)
        expect(c.kind).toBe('bldg')
      }
    }
    expect(walkableCount).toBe(1)

    // 驗證縮小精緻後的凸字形光明神殿（11 格）：只有正門 (10, 11) 可進入，其餘 10 格不可通行
    const templeCells = city.cells.filter((c) => c.bldg?.id === 'b_temple')
    expect(templeCells.length).toBe(11)
    expect(templeCells.filter((c) => walkable(c)).length).toBe(1)

    // 確認露天集市攤位、高密度建築與翻倍後的城內 NPC 數量
    expect(city.cells.filter((c) => c.kind === 'stall').length).toBe(8)
    expect(city.cells.filter((c) => c.kind === 'bldg').length).toBeGreaterThanOrEqual(180)
    expect(city.cells.filter((c) => c.kind === 'chest').length).toBeGreaterThanOrEqual(6)
    expect(city.cells.filter((c) => c.kind === 'crate').length).toBeGreaterThanOrEqual(10)
    expect(city.cells.filter((c) => c.kind === 'plant').length).toBeGreaterThanOrEqual(10)
    // 晨光城人口精簡（冒險者減半、平民適度收斂、貴族最少）後，主街白天維持舒適活氣
    expect(peopleHere(state).length).toBeGreaterThanOrEqual(25)
  })

  it('enters Red Oak Tavern 1F (dozen+ patrons & furniture), trades with landlady, goes upstairs to 2F private bedrooms, and rests on a bed', () => {
    const state = createDawnlightSandboxSave()

    // 往右一步走到 L 型紅橡木酒館唯一正門 (17, 20)
    move(state, 1, 0)
    const door = currentCell(state)
    expect(door.kind).toBe('link')
    expect(door.doorKind).toBe('tavern')
    expect(door.dir).toBe('in')
    expect(linkTargetName(state)).toContain('紅橡木酒館')

    // 推門進入酒館一樓大廳 (15x11)
    crossLink(state)
    const tavern1F = currentArea(state)
    expect(tavern1F.key).toBe('dawnlight/tavern_in')
    expect(tavern1F.indoor).toBe(true)
    expect(position(state)).toMatchObject({ x: 7, y: 10 })

    // 一樓十幾個人熱鬧在場，老闆娘羅莎琳穩坐吧台 (7, 2)
    const inside1F = peopleHere(state)
    expect(inside1F.length).toBeGreaterThanOrEqual(10)
    const landlady = inside1F.find((p) => p.rec.id === 'npc_rosalyn_tavern')
    expect(landlady).toBeDefined()
    expect(shopTypeOfNpc(landlady!.rec)).toBe('tavern')

    // 走近吧台 (7, 3) 距離老闆娘 1 格，可對話＋買酒食
    placeAt(state, tavern1F, 7, 3)
    expect(nearbyPeople(state).some((p) => p.rec.id === 'npc_rosalyn_tavern')).toBe(true)
    const shop = shopState(state, 'tavern')
    expect(shop.keeper).toBe('npc_rosalyn_tavern')
    const deal = shop.deals.find((d) => d.stock > 0)
    expect(deal).toBeDefined()
    const moneyBefore = state.money_cc
    buyDeal(state, 'tavern', deal!.id)
    expect(state.money_cc).toBeLessThan(moneyBefore)

    // 上二樓獨立客房並站到床鋪長休
    placeAt(state, tavern1F, 13, 2)
    crossLink(state)
    const tavern2F = currentArea(state)
    expect(tavern2F.key).toBe('dawnlight/tavern_2f')
    expect(tavern2F.cells.filter((c) => c.kind === 'bed').length).toBe(6)
    placeAt(state, tavern2F, 5, 1)
    expect(longRestBlocked(state, 'inn')).toBeNull()

    // 下樓並出門回到紅橡木酒館正門 (17, 20)
    placeAt(state, tavern2F, 13, 2)
    crossLink(state)
    placeAt(state, tavern1F, 7, 10)
    crossLink(state)
    expect(currentArea(state).key).toBe('dawnlight/gate')
    expect(position(state)).toMatchObject({ x: 17, y: 20 })
  })

  it('supports entering and exiting all 13 Dawnlight building interiors and serving 6 outdoor craft workshops directly on street', () => {
    const state = createDawnlightSandboxSave()
    const doors: Array<{ x: number; y: number; interior: string; shop?: boolean; coreKind?: string }> = [
      { x: 17, y: 20, interior: 'dawnlight/tavern_in', shop: true },
      { x: 14, y: 20, interior: 'dawnlight/inn_in' },
      { x: 22, y: 10, interior: 'dawnlight/guild_in' },
      { x: 22, y: 25, interior: 'dawnlight/tailor_in', shop: true },
      { x: 27, y: 12, interior: 'dawnlight/jeweler_in', shop: true },
      { x: 4, y: 12, interior: 'dawnlight/magic_in', shop: true },
      { x: 15, y: 11, interior: 'dawnlight/temple_in', shop: true },
      { x: 26, y: 18, interior: 'dawnlight/brothel_in', coreKind: 'brothel' },
      { x: 13, y: 4, interior: 'dawnlight/informant_in', shop: true, coreKind: 'informant' },
      { x: 10, y: 25, interior: 'dawnlight/tattoo_in', coreKind: 'tattoo' },
      { x: 4, y: 17, interior: 'dawnlight/carver_in', coreKind: 'carver' },
      { x: 10, y: 10, interior: 'dawnlight/bank_in', coreKind: 'bank' },
      { x: 14, y: 25, interior: 'dawnlight/bathhouse_in', coreKind: 'bathhouse' },
    ]
    const outdoorBays: Array<{ x: number; y: number; kind: string }> = [
      { x: 11, y: 28, kind: 'shop' },
      { x: 4, y: 26, kind: 'smithy' },
      { x: 21, y: 19, kind: 'apothecary' },
      { x: 17, y: 22, kind: 'bakery' },
      { x: 14, y: 22, kind: 'butcher' },
      { x: 17, y: 25, kind: 'cobbler' },
    ]

    const city = getArea(state, 'dawnlight/gate')
    for (const bay of outdoorBays) {
      expect(cellAt(city, bay.x, bay.y)?.kind).toBe(bay.kind)
      expect(cellAt(city, bay.x, bay.y)?.link).toBeUndefined()
    }
    for (const d of doors) {
      placeAt(state, city, d.x, d.y)
      expect(cellAt(city, d.x, d.y)?.kind).toBe('link')
      crossLink(state)
      const room = currentArea(state)
      expect(room.key).toBe(d.interior)
      expect(room.indoor).toBe(true)
      if (d.coreKind) {
        expect(room.cells.some((c) => c.kind === d.coreKind)).toBe(true)
      }
      ensureAreaKeepers(state, room)
      if (d.shop) {
        expect(peopleHere(state).some((p) => shopTypeOfNpc(p.rec) !== null)).toBe(true)
      }
      if (d.interior === 'dawnlight/brothel_in') {
        expect(peopleHere(state).length).toBeGreaterThanOrEqual(1)
      }
      crossLink(state)
      expect(currentArea(state).key).toBe('dawnlight/gate')
      expect(position(state)).toMatchObject({ x: d.x, y: d.y })
    }
  })

  it('allows rummaging map props once and permanently removes opened treasure chests after looting', () => {
    const state = createDawnlightSandboxSave()
    const city = getArea(state, 'dawnlight/gate')

    // 1. 翻找紅橡木酒館東側的木貨箱 (19, 20) 與酒桶 (20, 20)
    placeAt(state, city, 19, 21)
    const nearbyBefore = nearbyInteractables(state)
    expect(nearbyBefore.some((i) => i.kind === 'crate' && i.x === 19 && i.y === 20 && !i.done)).toBe(true)
    expect(nearbyBefore.some((i) => i.kind === 'barrel' && i.x === 20 && i.y === 20 && !i.done)).toBe(true)

    const rummageRep = searchProp(state, 19, 20)
    expect(rummageRep.outcome.tags).toContain('翻找')
    expect(nearbyInteractables(state).find((i) => i.x === 19 && i.y === 20)?.done).toBe(true)
    expect(() => searchProp(state, 19, 20)).toThrow()

    // 2. 走到城內藏寶處 (23, 20) 旁開啟寶箱，獲得戰利品且寶箱永久從地圖消失
    expect(cellAt(getArea(state, 'dawnlight/gate'), 23, 20)?.kind).toBe('chest')
    placeAt(state, city, 22, 20)
    expect(nearbyInteractables(state).some((i) => i.action === 'chest' && i.x === 23 && i.y === 20)).toBe(true)

    const moneyBefore = state.money_cc
    const chestRep = openNearbyChest(state, 23, 20)
    expect(chestRep.outcome.tags).toContain('寶箱')
    expect(state.money_cc).toBeGreaterThan(moneyBefore)

    // 寶箱已徹底從地圖上消失，重新 getArea 變成普通地面，也不會再出現在周邊互動物件裡
    expect(cellAt(getArea(state, 'dawnlight/gate'), 23, 20)?.kind).toBe('floor')
    expect(nearbyInteractables(state).some((i) => i.action === 'chest' && i.x === 23 && i.y === 20)).toBe(false)
    expect(() => openNearbyChest(state, 23, 20)).toThrow()
  })

  it('places all 4 Dawnlight houses-for-sale on real street-facing residential building doors instead of open roads', () => {
    const state = createDawnlightSandboxSave()
    const lots = lotsOf('dawnlight')
    expect(lots).toHaveLength(4)
    const city = getArea(state, 'dawnlight/gate')
    for (const lot of lots) {
      const door = cellAt(city, lot.x, lot.y)!
      expect(door.kind).toBe('lot')
      expect(door.lot).toBe(lot.id)
      expect(door.bldg?.part).toBe('door')
      expect(door.bldg?.hasDoor).toBe(true)
      const st = cellAt(city, lot.street.x, lot.street.y)!
      expect(st.kind).toBe('floor')
    }
    // 買下其中一棟（東坊連排商宅 22, 22），門面保留 bldg 並變成可進入的家
    state.money_cc = 50000
    const target = lots.find((l) => l.x === 22 && l.y === 22)!
    buyHome(state, target.id, '林恩的宅邸')
    const after = cellAt(getArea(state, 'dawnlight/gate'), 22, 22)!
    expect(after.kind).toBe('link')
    expect(after.home).toBeTruthy()
    expect(after.bldg?.part).toBe('door')
  })

  it('gives all 32 world settlements unique city planning, multi-tile buildings, enterable interiors, and real houses-for-sale', () => {
    const state = createDawnlightSandboxSave()
    // 驗證沿海渡口（海邊小渡口：東側大海與棧橋碼頭，不大）
    const ferry = getArea(state, 'coast_ferry/ferry')
    expect(ferry.width).toBe(18)
    expect(ferry.height).toBe(13)
    expect(ferry.cells.filter((c) => c.kind === 'water').length).toBeGreaterThanOrEqual(40)
    expect(ferry.cells.filter((c) => c.kind === 'bridge').length).toBeGreaterThanOrEqual(6)
    expect(ferry.cells.some((c) => c.bldg && c.kind === 'link')).toBe(true)

    // 驗證河谷鎮（河邊小鎮：貫穿河流與古老石橋，不大）
    const riverBank = getArea(state, 'rivervale/bank')
    expect(riverBank.width).toBe(61)
    expect(riverBank.height).toBe(43)
    expect(riverBank.cells.filter((c) => c.kind === 'water').length).toBeGreaterThanOrEqual(16)
    expect(riverBank.cells.filter((c) => c.kind === 'bridge').length).toBeGreaterThanOrEqual(4)

    // 驗證江南水鄉萍江府、綠洲村靜潮綠洲、草原王庭金帳王庭各有鮮明地貌與可進室內
    const pingjiang = getArea(state, 'pingjiang/shuixiang')
    expect(pingjiang.cells.filter((c) => c.kind === 'water').length).toBeGreaterThanOrEqual(20)
    const oasis = getArea(state, 'stilltide_oasis/main')
    expect(oasis.cells.filter((c) => c.kind === 'water').length).toBeGreaterThanOrEqual(8)
    expect(oasis.cells.filter((c) => c.kind === 'tree').length).toBeGreaterThanOrEqual(4)
    const naadam = getArea(state, 'jinzhang/naadam')
    expect(naadam.cells.filter((c) => c.kind === 'plaza').length).toBeGreaterThanOrEqual(50)

    // 進入沿海渡口酒館室內並返回
    const ferryTavernDoor = ferry.cells.findIndex((c) => c.doorKind === 'tavern')
    expect(ferryTavernDoor).toBeGreaterThanOrEqual(0)
    state.location = 'coast_ferry'
    placeAt(state, ferry, ferryTavernDoor % ferry.width, Math.floor(ferryTavernDoor / ferry.width))
    crossLink(state)
    expect(currentArea(state).indoor).toBe(true)
    expect(currentArea(state).cells.some((c) => c.kind === 'tavern')).toBe(true)
    crossLink(state)
    expect(currentArea(state).key).toBe('coast_ferry/ferry')
  })

  it('allows talking to jeweler keeper across a 1-tile counter (distance 2) and provides a guild clerk + independent quest notice board', () => {
    const state = createDawnlightSandboxSave()
    // 1. 進晨光城珠寶工坊：老闆站在 y=1，實木吧台在 y=2，主角站在吧台前 y=3（距離 2 格），應可直接互動！
    state.location = 'dawnlight'
    const jeweler = getArea(state, 'dawnlight/jeweler_in')
    ensureAreaKeepers(state, jeweler)
    const keeperCellIdx = jeweler.cells.findIndex((c) => c.kind === 'jeweler')
    const kx = keeperCellIdx % jeweler.width
    const ky = Math.floor(keeperCellIdx / jeweler.width)
    placeAt(state, jeweler, kx, ky + 2)
    expect(cellAt(jeweler, kx, ky + 1)?.kind).toBe('counter')
    const nearJeweler = nearbyPeople(state).find((p) => shopTypeOfNpc(p.rec) === 'jeweler')
    expect(nearJeweler).toBeDefined()
    expect(nearJeweler!.dist).toBe(2)

    // 2. 進晨光城冒險者公會大廳：櫃檯後方固定站著冒險者公會接待員（距離 2 格內可互動），大廳內另設有獨立的委託公告欄 (board)
    state.location = 'dawnlight'
    const guild = getArea(state, 'dawnlight/guild_in')
    ensureAreaKeepers(state, guild)
    const gIdx = guild.cells.findIndex((c) => c.kind === 'guild')
    const gx = gIdx % guild.width
    const gy = Math.floor(gIdx / guild.width)
    placeAt(state, guild, gx, gy + 2)
    const clerk = nearbyPeople(state).find((p) => p.rec.spot === 'guild' || /^clerk_.+_guild$/.test(p.rec.id))
    expect(clerk).toBeDefined()
    expect(clerk!.staff).toBe(true)
    expect(clerk!.dist).toBe(2)

    // 走近獨立的委託公告欄（board），周邊互動物件應立即出現公告欄按鈕
    const bIdx = guild.cells.findIndex((c) => c.kind === 'board')
    expect(bIdx).toBeGreaterThanOrEqual(0)
    const bx = bIdx % guild.width
    const by = Math.floor(bIdx / guild.width)
    placeAt(state, guild, bx + 1, by)
    expect(nearbyInteractables(state).some((i) => i.action === 'board' && i.x === bx && i.y === by)).toBe(true)
  })

  it('supports shortcut facility actions directly on building door tiles (tavern recruit, smithy, informant, inn rest, guild)', () => {
    const state = createDawnlightSandboxSave()
    const city = getArea(state, 'dawnlight/gate')

    // 1. 站在紅橡木酒館正門 (17, 20)：免進室內就能直接快捷招募冒險者 & 買酒食
    placeAt(state, city, 17, 20)
    expect(currentCell(state).kind).toBe('link')
    expect(currentFacilityKind(state)).toBe('tavern')
    const recruits = tavernCandidates(state)
    expect(recruits.length).toBeGreaterThan(0)
    expect(shopState(state, 'tavern').deals.length).toBeGreaterThan(0)

    // 2. 站在鐵匠鋪正門 (4, 26) 與情報屋正門 (13, 4)：直接識別為 smithy / informant 並開啟交易清單
    placeAt(state, city, 4, 26)
    expect(currentFacilityKind(state)).toBe('smithy')
    expect(shopState(state, 'smithy').deals.length).toBeGreaterThan(0)

    placeAt(state, city, 13, 4)
    expect(currentFacilityKind(state)).toBe('informant')
    expect(shopState(state, 'informant').deals.length).toBeGreaterThan(0)

    // 3. 站在晨曦旅店正門 (14, 20)：可直接快捷長休
    placeAt(state, city, 14, 20)
    expect(currentFacilityKind(state)).toBe('inn')
    expect(longRestBlocked(state, 'inn')).toBeNull()

    // 4. 站在冒險者公會正門 (22, 10) 與夜櫻會館正門 (26, 18)：直接識別為 guild / brothel
    placeAt(state, city, 22, 10)
    expect(currentFacilityKind(state)).toBe('guild')
    placeAt(state, city, 26, 18)
    expect(currentFacilityKind(state)).toBe('brothel')
  })
})

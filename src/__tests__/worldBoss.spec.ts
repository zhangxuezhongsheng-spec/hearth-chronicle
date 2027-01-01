import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { builtinMonsterIcon } from '@/engine/builtinIcons'
import { finishCombat, startCombat } from '@/engine/combat'
import { battleThemeFor, generateBattleGrid, type BattleTheme } from '@/engine/combatGrid'
import { abilities, abilityDef, enemies, geography, itemDef, outskirtsMaps, specialMaps } from '@/engine/data'
import { createWorldBossDemoSave, createWorldBossGallerySave } from '@/engine/demoSave'
import { fieldAbilities } from '@/engine/fieldCast'
import { afterCombat, cellAt, crossLink, enterLocation, getArea, moveTo, placeAt } from '@/engine/grid'
import { canTurnIn } from '@/engine/materialQuests'
import { itemLabel } from '@/engine/itemKey'
import { areaOf, expireAllSkirmishes, nearbyJointAllies, peopleHere, skirmishHoursLeft } from '@/engine/population'
import { Rng } from '@/engine/rng'
import { addHours, newGame } from '@/engine/state'
import { acceptQuest, guildQuests, turnInQuest } from '@/engine/town'
import { isWorldBossDefeated, WORLD_BOSSES, worldBossAt } from '@/engine/worldBoss'
import { parseSaveFile } from '@/stores/saves'

describe('Dawnlight Forest & World Boss system', () => {
  const wb = WORLD_BOSSES[0]!

  it('defines a large hand-crafted Dawnlight Forest connected bidirectionally to Dawnlight outskirts', () => {
    const def = specialMaps[wb.specialMapId]
    expect(def).toBeDefined()
    expect(def!.name).toBe('晨光森林')
    expect(def!.grid?.length).toBeGreaterThanOrEqual(24)
    expect(def!.grid![0]!.length).toBeGreaterThanOrEqual(30)

    const state = newGame({ name: '旅人', race: 'human', classId: 'fighter', birthplace: 'dawnlight', seed: 101 })
    enterLocation(state)

    // 從晨光城近郊北端 (13, 1) 經通道進入晨光森林
    const outskirts = getArea(state, 'dawnlight/outskirts')
    const portalOut = cellAt(outskirts, 13, 1)
    expect(portalOut?.kind).toBe('link')
    expect(portalOut?.link?.area).toBe(`sm/${wb.specialMapId}`)

    placeAt(state, outskirts, 13, 1)
    crossLink(state)
    expect(state.position?.area).toBe(`sm/${wb.specialMapId}`)
    expect(state.position?.x).toBe(17)
    expect(state.position?.y).toBe(25)

    // 從晨光森林南口 (17, 25) 經通道返回晨光城近郊
    crossLink(state)
    expect(state.position?.area).toBe('dawnlight/outskirts')
    expect(state.position?.x).toBe(13)
    expect(state.position?.y).toBe(1)
  })

  it('spawns high-level world boss with custom portrait, dense adventurers, and joint allies near the altar', () => {
    const def = enemies[wb.id]
    expect(def).toBeDefined()
    expect(def!.level).toBeGreaterThanOrEqual(14)
    expect(def!.hp).toBeGreaterThanOrEqual(1000)
    expect(builtinMonsterIcon(wb.id)).toContain('wb_dawnlight_forest_king.webp')
    expect(itemDef(wb.tokenItem)).toBeDefined()

    const state = createWorldBossDemoSave()
    expect(state.position?.area).toBe(`sm/${wb.specialMapId}`)
    expect(state.party.length).toBe(4)

    const forest = getArea(state, `sm/${wb.specialMapId}`)
    const bossCell = cellAt(forest, wb.at.x, wb.at.y)
    expect(bossCell?.kind).toBe('boss')
    expect(bossCell?.done).toBeFalsy()
    expect(worldBossAt(forest.key, wb.at.x, wb.at.y)?.id).toBe(wb.id)

    // 高機率刷新大量其他冒險者，且古壇 3 格內必有可聯手參戰的精銳冒險者
    const present = peopleHere(state)
    expect(present.length).toBeGreaterThanOrEqual(5)
    const allies = nearbyJointAllies(state, forest, wb.at.x, wb.at.y, 3, 4)
    expect(allies.length).toBeGreaterThanOrEqual(2)

    // 走進 Boss 格觸發戰鬥時自動帶入聯手冒險者（autoAlly）
    placeAt(state, forest, wb.at.x, wb.at.y + 1)
    const step = moveTo(state, wb.at.x, wb.at.y)
    expect(step.combat).toBeDefined()
    const autoAllies = step.combat!.combatants.filter((c) => c.autoAlly)
    expect(autoAllies.length).toBeGreaterThanOrEqual(2)
    const bossUnit = step.combat!.combatants.find((c) => c.defId === wb.id)
    expect(bossUnit?.boss).toBe(true)
    expect(bossUnit?.headliner).toBe(true)
  })

  it('grants guaranteed fixed gear/items/token on defeat, never respawns boss, and allows post-kill guild board turn-in', () => {
    const state = createWorldBossDemoSave()
    const forest = getArea(state, `sm/${wb.specialMapId}`)

    // 模擬玩家在「尚未接取晨光城委託」的情況下，直接擊倒世界 Boss
    const wbQuestBefore = state.quests.find((q) => q.id === wb.quest.id)
    expect(wbQuestBefore?.status).toBe('available')

    const combat = startCombat(state, wb.group, {
      scene: '晨光森林・古森朽王・莫爾甘',
      cell: { area: forest.key, x: wb.at.x, y: wb.at.y },
    })
    for (const foe of combat.combatants.filter((c) => c.side === 'enemy')) foe.hp = 0
    combat.status = 'victory'

    const report = finishCombat(state)
    afterCombat(state, report)

    // 1. 必定掉落固定信物、固定材料與兩件專屬傳說裝備
    expect(state.inventory.find((i) => i.name === wb.tokenItem)?.qty).toBeGreaterThanOrEqual(1)
    expect(state.inventory.find((i) => i.name === '翡翠古樹心髓')?.qty).toBeGreaterThanOrEqual(3)
    expect(state.inventory.find((i) => itemLabel(i.name) === '晨林破曉巨劍')?.qty).toBeGreaterThanOrEqual(1)
    expect(state.inventory.find((i) => itemLabel(i.name) === '古樹之心護符')?.qty).toBeGreaterThanOrEqual(1)
    expect(Object.keys(state.customItems ?? {}).some((k) => itemLabel(k) === '晨林破曉巨劍')).toBe(true)
    expect(Object.keys(state.customItems ?? {}).some((k) => itemLabel(k) === '古樹之心護符')).toBe(true)

    // 2. 世界 Boss 永久記錄已擊敗，跨天刷新小怪也不會再刷新世界 Boss
    expect(isWorldBossDefeated(state, wb.id)).toBe(true)
    expect(cellAt(forest, wb.at.x, wb.at.y)?.done).toBe(true)

    const encIdx = forest.cells.findIndex((c) => c.kind === 'encounter')
    expect(encIdx).toBeGreaterThanOrEqual(0)
    forest.cells[encIdx]!.done = true

    state.time.day += 2
    const forestLater = getArea(state, `sm/${wb.specialMapId}`)
    expect(cellAt(forestLater, wb.at.x, wb.at.y)?.done).toBe(true)
    expect(forestLater.cells[encIdx]!.done).toBe(false)

    // 3. 即使已經提前打死世界 Boss，回到晨光城委託欄仍必定可見並可接取、憑信物立即交付領賞！
    state.location = 'dawnlight'
    const board = guildQuests(state)
    const q = board.find((x) => x.id === wb.quest.id)
    expect(q).toBeDefined()
    expect(q!.item).toBe(wb.tokenItem)

    acceptQuest(state, q!.id)
    expect(canTurnIn(state, q!)).toBe(true)

    const moneyBefore = state.money_cc
    const turnInReport = turnInQuest(state, q!.id)
    expect(turnInReport.quest?.status).toBe('completed')
    expect(state.money_cc).toBeGreaterThan(moneyBefore)
    expect(state.inventory.find((i) => i.name === wb.tokenItem)?.qty ?? 0).toBe(0)
  })

  it('produces a valid importable pre-battle save file payload with only valid abilities', () => {
    const state = createWorldBossDemoSave()
    for (const m of state.party) {
      for (const abId of m.abilities) {
        expect(abilities[abId], `ability ${abId} on ${m.name}`).toBeDefined()
        expect(() => abilityDef(abId)).not.toThrow()
      }
      expect(() => fieldAbilities(m)).not.toThrow()
    }
    const payload = JSON.stringify({ state, narrations: {}, usage: {} })
    const parsed = parseSaveFile(payload)
    expect(parsed.state.position?.area).toBe(`sm/${wb.specialMapId}`)
    expect(parsed.state.position?.x).toBe(17)
    expect(parsed.state.position?.y).toBe(5)
    expect(parsed.state.party.length).toBe(4)
  })

  it('never rolls negative traits like wounded on bosses across many seeds', () => {
    const banned = new Set(['wounded', 'young', 'old', 'timid', 'rut'])
    for (let seed = 1; seed <= 30; seed++) {
      const st = newGame({ name: '檢驗者', race: 'human', classId: 'fighter', birthplace: 'dawnlight', seed })
      const combat = startCombat(st, [[wb.id, 1]], { scene: '世界 Boss 詞條測試' })
      const bossUnit = combat.combatants.find((c) => c.defId === wb.id)!
      expect(bossUnit.hp).toBe(bossUnit.maxHp)
      for (const t of bossUnit.traits ?? []) {
        expect(banned.has(t), `unexpected negative trait ${t} on seed ${seed}`).toBe(false)
      }
    }
  })

  it('expires timed skirmish battles automatically when player does not intervene in time', () => {
    const state = createWorldBossDemoSave()
    const forest = getArea(state, `sm/${wb.specialMapId}`)
    const skmCell = forest.cells.find((c) => !c.done && c.skirmish?.allies.length)
    expect(skmCell).toBeDefined()
    expect(skmCell!.skirmish?.expiresAt).toBeDefined()
    expect(skirmishHoursLeft(state, skmCell!.skirmish)).toBeGreaterThanOrEqual(3)

    // 推進 6 小時：超過時限後支援戰鬥自動結束，交叉雙劍與臨時駐留均清除
    state.time = addHours(state.time, 6)
    const expired = expireAllSkirmishes(state)
    expect(expired).toBeGreaterThanOrEqual(1)
    expect(skmCell!.skirmish).toBeUndefined()
    expect(skmCell!.done).toBe(true)
  })

  it('rotates real town adventurers dynamically across time slots instead of locking them in the boss map', () => {
    const state = createWorldBossDemoSave()
    const firstWave = peopleHere(state).filter((p) => !p.rec.at).map((p) => p.rec.id)
    expect(firstWave.length).toBeGreaterThanOrEqual(4)

    // 推進 4 小時進入下一流動波次：名單會換一批新面孔，離開森林的冒險者會回到晨光城等其他地圖
    state.time = addHours(state.time, 4)
    const secondWave = peopleHere(state).filter((p) => !p.rec.at).map((p) => p.rec.id)
    expect(secondWave.length).toBeGreaterThanOrEqual(4)
    expect(secondWave).not.toEqual(firstWave)

    const leftIds = firstWave.filter((id) => !secondWave.includes(id))
    expect(leftIds.length).toBeGreaterThan(0)
    const returnedToOtherMap = leftIds.some((id) => {
      const rec = state.npcs?.[id]
      const dest = rec ? areaOf(state, rec, state.time.day) : undefined
      return !!dest && dest !== `sm/${wb.specialMapId}`
    })
    expect(returnedToOtherMap).toBe(true)
  })

  it('covers all 32 settlements with wilderness with unique outskirts, 32 dedicated World Boss maps, custom portraits, and guild quests', () => {
    const settlements = geography.locations.filter((l) => l.type !== 'dungeon' && !['silverkeep', 'novice_village'].includes(l.id))
    expect(settlements.length).toBe(32)
    expect(WORLD_BOSSES.length).toBe(32)

    const seenBossIds = new Set<string>()
    const seenMapIds = new Set<string>()
    const seenTokens = new Set<string>()
    const seenBiomes = new Set<string>()

    for (const loc of settlements) {
      const out = outskirtsMaps[loc.id]
      expect(out, `outskirts missing for ${loc.id}`).toBeDefined()
      expect(out!.grid.length).toBeGreaterThanOrEqual(17)
      expect(out!.grid[0]!.length).toBeGreaterThanOrEqual(24)

      const boss = WORLD_BOSSES.find((b) => b.townId === loc.id)
      expect(boss, `World Boss missing for ${loc.id}`).toBeDefined()
      const b = boss!
      seenBossIds.add(b.id)
      seenMapIds.add(b.specialMapId)
      seenTokens.add(b.tokenItem)
      seenBiomes.add(b.biome)

      // 特殊大圖存在、結構完整且與該城近郊雙向相連
      const sm = specialMaps[b.specialMapId]
      expect(sm, `special map missing for ${b.specialMapId}`).toBeDefined()
      expect(sm!.grid?.length).toBeGreaterThanOrEqual(24)
      expect(sm!.grid![0]!.length).toBeGreaterThanOrEqual(30)
      const conn = sm!.connections?.find((c) => c.to.area === `${loc.id}/outskirts`)
      expect(conn, `bidirectional outskirts connection missing for ${b.specialMapId}`).toBeDefined()

      // 怪物設定、技能、信物、專屬立繪全部合法且檔案存在
      const eDef = enemies[b.id]
      expect(eDef, `enemy def missing for ${b.id}`).toBeDefined()
      expect(eDef!.level).toBeGreaterThanOrEqual(12)
      expect(eDef!.level).toBeLessThanOrEqual(18)
      for (const abId of eDef!.abilities ?? []) {
        expect(abilities[abId], `invalid ability ${abId} on ${b.id}`).toBeDefined()
      }
      for (const [gid] of b.group) {
        expect(enemies[gid], `invalid guard ${gid} on ${b.id}`).toBeDefined()
      }
      expect(itemDef(b.tokenItem), `token item missing: ${b.tokenItem}`).toBeDefined()
      expect(builtinMonsterIcon(b.id), `portrait not registered for ${b.id}`).toContain(`${b.id}.webp`)
      const iconPath = resolve(process.cwd(), 'public/icons/monsters', `${b.id}.webp`)
      expect(existsSync(iconPath), `portrait file missing on disk: ${iconPath}`).toBe(true)
    }

    expect(seenBossIds.size).toBe(32)
    expect(seenMapIds.size).toBe(32)
    expect(seenTokens.size).toBe(32)
    // 涵蓋多樣化地貌（森林／古堡／地牢／墓地／沙漠／雪原／熔岩／沼澤／海域）
    expect(seenBiomes.size).toBeGreaterThanOrEqual(9)
  })

  it('generates procedural terrain-driven random battle grids across all 12 biomes', () => {
    const allThemes: BattleTheme[] = [
      'forest', 'dungeon', 'town', 'indoor', 'desert', 'snow', 'water', 'arena',
      'graveyard', 'castle', 'lava', 'swamp',
    ]
    for (const theme of allThemes) {
      const signatures = new Set<string>()
      for (let seed = 1; seed <= 8; seed++) {
        const g = generateBattleGrid(new Rng(seed * 97 + theme.length), theme, false, {
          biome: theme,
          nearbyKinds: ['rock', 'water', 'tree'],
        })
        expect(g.theme).toBe(theme)
        expect(g.width).toBeGreaterThanOrEqual(9)
        expect(g.height).toBeGreaterThanOrEqual(6)
        // 左右部署區非空缺格無高障/掩體阻擋
        for (let y = 0; y < g.height; y++) {
          for (const x of [0, 1, g.width - 2, g.width - 1]) {
            const t = g.tiles[y * g.width + x]
            expect(t !== 'obstacle' && t !== 'cover').toBe(true)
          }
        }
        signatures.add(`${g.width}x${g.height}|${g.tiles.join(',')}`)
      }
      // 同一地貌跨不同種子必須產生多樣化隨機佈局，而非死板固定圖
      expect(signatures.size, `theme ${theme} should vary randomly`).toBeGreaterThanOrEqual(4)
    }

    // 格子地貌提示可精準推導對應主題
    expect(battleThemeFor('dawnlight', '', false, 'wild', { cellKind: 'lava_pool' })).toBe('lava')
    expect(battleThemeFor('dawnlight', '', false, 'wild', { cellKind: 'bog_mire' })).toBe('swamp')
    expect(battleThemeFor('dawnlight', '', false, 'wild', { cellKind: 'tombstone' })).toBe('graveyard')
    expect(battleThemeFor('dawnlight', '', false, 'wild', { cellKind: 'castle_floor' })).toBe('castle')
    expect(battleThemeFor('dawnlight', '', false, 'wild', { cellKind: 'sand' })).toBe('desert')
    expect(battleThemeFor('dawnlight', '', false, 'wild', { cellKind: 'snow' })).toBe('snow')
  })

  it('builds the 32-Boss inspection gallery save with all bosses around the player and matching random combat biomes', () => {
    const state = createWorldBossGallerySave()
    expect(state.position?.area).toBe('sm/sm_world_boss_gallery')
    expect(state.position?.x).toBe(12)
    expect(state.position?.y).toBe(10)

    const gallery = getArea(state, 'sm/sm_world_boss_gallery')
    const bossCells = gallery.cells
      .map((c, i) => ({ c, x: i % gallery.width, y: Math.floor(i / gallery.width) }))
      .filter((e) => e.c.kind === 'boss')
    expect(bossCells.length).toBe(32)

    const galleryBossIds = new Set(bossCells.map((e) => e.c.group?.[0]?.[0]))
    for (const wb of WORLD_BOSSES) {
      expect(galleryBossIds.has(wb.id), `gallery missing ${wb.id}`).toBe(true)
      expect(state.bestiary?.[wb.id]?.seen).toBeGreaterThanOrEqual(1)
    }

    // 實測踏入熔岩炎龍與雪原巨狼王，戰鬥網格精準套用對應地貌主題！
    const wyrmCell = bossCells.find((e) => e.c.group?.[0]?.[0] === 'wb_moltenhold_wyrm')!
    placeAt(state, gallery, wyrmCell.x - 1, wyrmCell.y)
    const wyrmBattle = moveTo(state, wyrmCell.x, wyrmCell.y)
    expect(wyrmBattle.combat?.grid?.theme).toBe('lava')

    // 檢閱聖域內擊敗 Boss 不應把大世界 Boss 永久旗標鎖死
    for (const f of wyrmBattle.combat!.combatants) if (f.side === 'enemy') f.hp = 0
    wyrmBattle.combat!.status = 'victory'
    finishCombat(state)
    expect(isWorldBossDefeated(state, 'wb_moltenhold_wyrm')).toBe(false)

    // 匯出檢閱存檔可完整通過存檔解析校驗
    const fresh = createWorldBossGallerySave()
    const parsed = parseSaveFile(JSON.stringify({ state: fresh, narrations: {}, usage: {} }))
    expect(parsed.state.position?.area).toBe('sm/sm_world_boss_gallery')
  })
})

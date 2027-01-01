import fs from 'node:fs'
import path from 'node:path'
import { performance } from 'node:perf_hooks'
import * as THREE from 'three'
import { afterAll, describe, expect, it } from 'vitest'

import {
  blocksFor,
  cellAt,
  canTravelHere,
  crossLink,
  currentArea,
  currentCell,
  descend,
  enterLocation,
  findKind,
  generateLayer,
  getArea,
  goOutskirts,
  layerKey,
  outskirtsLayoutArea,
  placeAt,
  position,
  returnToTown,
  settlementArea,
  settlementBlocks,
  WALKABLE_BLOCKER_SET,
  walkable,
  type Area,
  type Cell,
} from '@/engine/grid'
import {
  dungeonDepth,
  dungeonEncounters,
  dungeonFirstLayer,
  geography,
  itemRules,
  landmarksIn,
  locationById,
  outskirtsMaps,
  specialMaps,
} from '@/engine/data'
import {
  enterManorArea,
  evaluateManorPurchase,
  getOwnedManor,
  grantManorByQuest,
  hasOwnedManor,
  isManorAreaKey,
  listManorDefs,
  manorArea,
  manorAreaKey,
  manorDefForCity,
  manorSitesForArea,
  parseManorAreaKey,
  purchaseManor,
} from '@/engine/manor'
import { ensureNobilityState, type PlayerNobleRankId } from '@/engine/nobility'
import {
  buyHome,
  homeOfArea,
  lotsOf,
  ownHomeOfArea,
} from '@/engine/homes'
import { isAtInn, longRestBlocked } from '@/engine/rest'
import { depositItem } from '@/engine/storage'
import { startJourney } from '@/engine/road'
import { arrive } from '@/engine/travel'
import { shortestPath } from '@/engine/world'
import { openFor } from '@/engine/storyFlags'
import { evaluateWorldMapTravel } from '@/components/worldmap/worldTravel'
import {
  analyzeDungeonTopology,
  is3DDungeonArea,
  pendingDungeonModeChoice,
} from '@/engine/dungeonMeta'
import {
  DUNGEON_ROOM_LAYER_DIMS,
  ROOM_TILE_M,
  extractDungeonRooms,
  planRoomFurnishingSlots,
} from '@/engine/dungeonRooms'
import { resolveDungeonTheme } from '@/engine/dungeonThemes'
import {
  eligible as storyEligible,
  enterStory,
  BOSS_LAYER_IDS as STORY_BOSS_LAYERS,
} from '@/engine/dungeonStory'
import {
  FurnishingMaterialBank,
  buildRoomArchitecturalOverhangs,
  buildRoomFurnishing,
} from '@/components/dungeon3d/dungeonFurnishings'
import { bakeDungeonGiField } from '@/components/dungeon3d/dungeonGI'
import { computeDungeonWalkPath } from '@/components/dungeon3d/dungeonScene'
import { buildSobelNormalBuffer } from '@/components/dungeon3d/dungeonTextures'
import {
  advanceNpcMovement,
  createNpcMovement,
  createNpcMovementContext,
  setNpcMovementTarget,
  type NpcMovementState,
} from '@/engine/npcMovement'
import {
  isPointWalkable,
  syncMonsterAgents,
  syncNpcAgents,
  tickWorldEcosystem,
  type NpcSimAgent,
  type NpcSimSeed,
} from '@/engine/freeMove'
import { ensureRoster, peopleHere } from '@/engine/population'
import { entryOf, overlayConnections, specialArea } from '@/engine/specialMaps'
import { newGame } from '@/engine/state'
import { Rng } from '@/engine/rng'
import type { GameState } from '@/engine/types'

// Sprite & texture registries
import {
  DAWNLIGHT_BUILDING_SPRITES,
  dawnlightPropSpriteUrl,
  dawnlightTerrainTileUrl,
} from '@/components/ui/dawnlightBuildingSprites'
import {
  SORIEL_BUILDING_SPRITES,
  sorielPropSpriteUrl,
  sorielTerrainTileUrl,
} from '@/components/ui/sorielBuildingSprites'
import {
  ALBENA_BUILDING_SPRITES,
  albenaPropSpriteUrl,
  albenaTerrainTileUrl,
} from '@/components/ui/albenaBuildingSprites'
import {
  RIVERVALE_BUILDING_SPRITES,
  rivervalePropSpriteUrl,
  rivervaleTerrainTileUrl,
} from '@/components/ui/rivervaleBuildingSprites'
import {
  RHINEBURG_BUILDING_SPRITES,
  rhineburgCustomMilitaryProps,
  rhineburgPropSpriteUrl,
  rhineburgTerrainTileUrl,
} from '@/components/ui/rhineburgBuildingSprites'
import {
  SILVERMOON_BUILDING_SPRITES,
  silvermoonPropSpriteUrl,
  silvermoonTerrainTileUrl,
} from '@/components/ui/silvermoonBuildingSprites'
import {
  TIDEHAVEN_BUILDING_SPRITES,
  tidehavenPropSpriteUrl,
  tidehavenTerrainTileUrl,
} from '@/components/ui/tidehavenBuildingSprites'
import {
  COAST_FERRY_BUILDING_SPRITES,
  coastFerryPropSpriteUrl,
  coastFerryTerrainTileUrl,
} from '@/components/ui/coastFerryBuildingSprites'
import {
  CORAL_BAY_BUILDING_SPRITES,
  coralBayPropSpriteUrl,
  coralBayTerrainTileUrl,
} from '@/components/ui/coralBayBuildingSprites'
import {
  FURNITURE_SPRITES,
  furnitureAllowedDirs,
  furnitureSpriteUrl,
} from '@/components/ui/furnitureSprites'
import { HOME_TILE_FILES, homeTileUrl, type HomeTileKey } from '@/components/ui/homeTileSprites'
import {
  ALL_INTERIOR_TILE_THEMES,
  indoorTileUrl,
  resolveIndoorPropSprite,
} from '@/components/ui/interiorTheme'

const PUBLIC_DIR = path.resolve(process.cwd(), 'public')
const TELEMETRY_OUT =
  'C:\\Users\\ASUS\\.gemini\\antigravity\\brain\\94397692-d5c6-4c36-972c-833609a4c129\\scratch\\swarm_qa\\maps_manor\\fuzz_telemetry.json'
const MANOR_ZONES = ['grounds', 'hall_1f', 'hall_2f'] as const

function setFactionRank(state: GameState, factionId: string, rank: PlayerNobleRankId | null) {
  const nob = ensureNobilityState(state)
  if (!rank) {
    delete nob.byFaction[factionId]
    return
  }
  nob.byFaction[factionId] = {
    rank,
    grantedDay: state.time.day,
    grantedAt: state.location,
  }
}

function makeNewGameOpts(seed = 20261225) {
  return {
    name: '測試領主',
    race: 'human',
    classId: 'fighter',
    gender: '男',
    seed,
  }
}

function makeCleanHighRankState(seed = 20261225): GameState {
  const s = newGame(makeNewGameOpts(seed))
  s.money_cc = 500_000_000
  const pc = s.party[0]
  if (pc) {
    pc.level = 15
    pc.hp = 180
    pc.maxHp = 180
  }
  // Grant max reputation & nobility across factions so palace/district gates can also be traversed in structural checks
  s.reputation = {}
  const nob = ensureNobilityState(s)
  for (const loc of geography.locations) {
    if (loc.faction) {
      s.reputation[loc.faction] = 10_000
      nob.byFaction[loc.faction] = {
        rank: 'duke',
        grantedDay: 1,
        grantedAt: loc.id,
      }
    }
  }
  return s
}

function publicPathFromUrl(url: string): string {
  const clean = url.split('?')[0]!.replace(/^\/+/, '')
  return path.join(PUBLIC_DIR, clean)
}

function bfsWalkableGrid(area: Area, startX: number, startY: number): Set<number> {
  const visited = new Set<number>()
  if (startX < 0 || startY < 0 || startX >= area.width || startY >= area.height) return visited
  const startCell = cellAt(area, startX, startY)
  if (!walkable(startCell)) return visited
  const startIdx = startY * area.width + startX
  visited.add(startIdx)
  const queue: number[] = [startIdx]
  let head = 0
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const
  while (head < queue.length) {
    const cur = queue[head++]!
    const cx = cur % area.width
    const cy = Math.floor(cur / area.width)
    for (const [dx, dy] of dirs) {
      const nx = cx + dx
      const ny = cy + dy
      if (nx < 0 || ny < 0 || nx >= area.width || ny >= area.height) continue
      const nIdx = ny * area.width + nx
      if (visited.has(nIdx)) continue
      const nCell = area.cells[nIdx]
      if (!walkable(nCell)) continue
      visited.add(nIdx)
      queue.push(nIdx)
    }
  }
  return visited
}

function inspectObject3DForNaN(root: THREE.Object3D, contextLabel: string): string[] {
  const issues: string[] = []
  root.traverse((obj) => {
    const p = obj.position
    const r = obj.rotation
    const sc = obj.scale
    if (
      !Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)
      || !Number.isFinite(r.x) || !Number.isFinite(r.y) || !Number.isFinite(r.z)
      || !Number.isFinite(sc.x) || !Number.isFinite(sc.y) || !Number.isFinite(sc.z)
    ) {
      issues.push(`${contextLabel}: non-finite Object3D transform on ${obj.name || obj.type}`)
    }
    if (obj instanceof THREE.Mesh && obj.geometry instanceof THREE.BufferGeometry) {
      const geo = obj.geometry
      const posAttr = geo.getAttribute('position')
      if (!posAttr || posAttr.count <= 0) {
        issues.push(`${contextLabel}: empty position attribute on mesh ${obj.name || obj.type}`)
      } else {
        const arr = posAttr.array
        for (let i = 0; i < arr.length; i++) {
          if (!Number.isFinite(arr[i]!)) {
            issues.push(`${contextLabel}: NaN/Infinity in position[${i}] on mesh ${obj.name || obj.type}`)
            break
          }
        }
      }
      const normAttr = geo.getAttribute('normal')
      if (normAttr) {
        const arr = normAttr.array
        for (let i = 0; i < arr.length; i++) {
          if (!Number.isFinite(arr[i]!)) {
            issues.push(`${contextLabel}: NaN/Infinity in normal[${i}] on mesh ${obj.name || obj.type}`)
            break
          }
        }
      }
    }
  })
  return issues
}

function disposeObject3D(root: THREE.Object3D) {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry?.dispose()
      if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose())
      else obj.material?.dispose()
    }
  })
}

const telemetry: Record<string, unknown> = {
  generatedAt: new Date().toISOString(),
  settlements: {},
  assets: {},
  manor: {},
  dungeons: {},
  npcMovement: {},
  confirmedBugs: [],
}

afterAll(() => {
  try {
    fs.mkdirSync(path.dirname(TELEMETRY_OUT), { recursive: true })
    fs.writeFileSync(TELEMETRY_OUT, JSON.stringify(telemetry, null, 2), 'utf8')
  } catch {
    // Scratch telemetry write is best-effort
  }
})

describe('Cluster 5 — 2.5D Cities, Interiors, Manor System & 30 Dungeons Structural & Runtime Fuzz', () => {
  // =========================================================================
  // PILLAR 1: EVERY CITY, SETTLEMENT, INTERIOR, HOME, OUTSKIRTS, SPECIAL MAP & DISK ASSETS
  // =========================================================================
  describe('1. Every City, District, Building Interior, Home, Outskirts, Special Map & Disk Sprites', () => {
    const settlements = geography.locations.filter((l) => l.type !== 'dungeon')

    it('loads every settlement, outdoor district & building interior with valid dimensions, walkable spawn, bidirectional portal traversal & full BFS reachability', () => {
      const state = makeCleanHighRankState(1001)
      let totalBlocks = 0
      let totalOutdoorBlocks = 0
      let totalIndoorBlocks = 0
      let totalLinksChecked = 0
      let totalBuildingsChecked = 0

      const dimensionIssues: string[] = []
      const spawnIssues: string[] = []
      const buildingIssues: string[] = []
      const portalIssues: string[] = []
      const unreachableFacilityIssues: string[] = []

      for (const loc of settlements) {
        state.location = loc.id
        delete state.special
        delete state.side
        delete state.road
        enterLocation(state)
        const entryArea = currentArea(state)
        const sp = position(state)
        const spawnCell = cellAt(entryArea, sp.x, sp.y)

        if (entryArea.width <= 0 || entryArea.height <= 0 || entryArea.cells.length !== entryArea.width * entryArea.height) {
          dimensionIssues.push(`${loc.id} entryArea ${entryArea.key}: invalid dims ${entryArea.width}x${entryArea.height}`)
        }
        if (
          sp.x < 0 || sp.y < 0 || sp.x >= entryArea.width || sp.y >= entryArea.height
          || !spawnCell || !walkable(spawnCell) || WALKABLE_BLOCKER_SET.has(spawnCell.kind)
          || !isPointWalkable(entryArea, sp.x + 0.5, sp.y + 0.5)
        ) {
          spawnIssues.push(`${loc.id} (${entryArea.key}) spawn (${sp.x},${sp.y}) kind=${spawnCell?.kind} not walkable`)
        }

        const rawBlocks = blocksFor(loc)
        const blockInfos = settlementBlocks(loc)
        const builtAreas = new Map<string, Area>()

        for (const bi of blockInfos) {
          totalBlocks++
          if (bi.indoor) totalIndoorBlocks++
          else totalOutdoorBlocks++
          const area = settlementArea(bi.key)
          builtAreas.set(area.key, area)
          if (area.width <= 0 || area.height <= 0 || area.cells.length !== area.width * area.height) {
            dimensionIssues.push(`${area.key}: invalid dims ${area.width}x${area.height} cells=${area.cells.length}`)
          }
        }

        // Check multi-tile building footprints & door approaches
        for (const rb of rawBlocks) {
          const areaKey = `${loc.id}/${rb.id}`
          const area = builtAreas.get(areaKey)
          if (!area) continue
          for (const bd of rb.buildings ?? []) {
            totalBuildingsChecked++
            for (const [bx, by] of bd.cells) {
              if (bx < 0 || by < 0 || bx >= area.width || by >= area.height) {
                buildingIssues.push(`${areaKey} building ${bd.id}: cell (${bx},${by}) out of bounds`)
              }
            }
            if (!bd.door) continue
            const dc = cellAt(area, bd.door.x, bd.door.y)
            const isDecorativeShell = dc && (dc.kind === 'house' || dc.kind === 'wall' || dc.kind === 'manor') && !dc.link && !dc.doorKind
            if (!dc || (!walkable(dc) && !isDecorativeShell)) {
              buildingIssues.push(`${areaKey} building ${bd.id}: door (${bd.door.x},${bd.door.y}) kind=${dc?.kind} is NOT walkable`)
            } else {
              // Ensure door has at least one walkable neighbor so player isn't entombed inside bldg cells
              const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const
              const hasApproach = dirs.some(([dx, dy]) => walkable(cellAt(area, bd.door.x + dx, bd.door.y + dy)))
              if (!hasApproach) {
                buildingIssues.push(`${areaKey} building ${bd.id}: door (${bd.door.x},${bd.door.y}) has ZERO walkable adjacent tiles`)
              }
            }
          }
        }

        // Check every link/door/stairs portal & bidirectional traversal via crossLink()
        for (const [areaKey, area] of builtAreas) {
          for (let y = 0; y < area.height; y++) {
            for (let x = 0; x < area.width; x++) {
              const c = area.cells[y * area.width + x]!
              if (c.kind !== 'link') continue
              totalLinksChecked++
              if (!c.link) {
                portalIssues.push(`${areaKey} (${x},${y}): cell.kind==='link' missing cell.link metadata`)
                continue
              }
              let targetArea: Area
              try {
                targetArea = getArea(state, c.link.area)
              } catch (err) {
                portalIssues.push(`${areaKey} (${x},${y}) -> ${c.link.area}: failed to load target area (${String(err)})`)
                continue
              }
              const tx = c.link.x
              const ty = c.link.y
              const tCell = cellAt(targetArea, tx, ty)
              if (
                tx < 0 || ty < 0 || tx >= targetArea.width || ty >= targetArea.height
                || !tCell || !walkable(tCell) || WALKABLE_BLOCKER_SET.has(tCell.kind)
                || !isPointWalkable(targetArea, tx + 0.5, ty + 0.5)
              ) {
                portalIssues.push(
                  `${areaKey} (${x},${y}) -> ${c.link.area} (${tx},${ty}) target kind=${tCell?.kind} is NOT walkable`,
                )
                continue
              }

              // Execute actual runtime crossLink() and verify player lands on a walkable tile (no wall-clipping!)
              state.location = loc.id
              placeAt(state, area, x, y)
              crossLink(state)
              const afterArea = currentArea(state)
              const afterPos = position(state)
              const afterCell = cellAt(afterArea, afterPos.x, afterPos.y)
              if (
                afterArea.key !== targetArea.key
                || afterPos.x < 0 || afterPos.y < 0 || afterPos.x >= afterArea.width || afterPos.y >= afterArea.height
                || !afterCell || !walkable(afterCell) || WALKABLE_BLOCKER_SET.has(afterCell.kind)
                || !isPointWalkable(afterArea, afterPos.x + 0.5, afterPos.y + 0.5)
              ) {
                portalIssues.push(
                  `${areaKey} (${x},${y}) crossLink landed on unwalkable/wall-clipped tile ${afterArea.key} (${afterPos.x},${afterPos.y}) kind=${afterCell?.kind}`,
                )
                continue
              }

              // Bidirectional check: targetArea must have a link leading back to areaKey (at (tx,ty) or reachable inside targetArea)
              const directBack = tCell.kind === 'link' && tCell.link?.area === areaKey
                ? { bx: tx, by: ty }
                : (() => {
                    const reachInTarget = bfsWalkableGrid(targetArea, afterPos.x, afterPos.y)
                    for (const idx of reachInTarget) {
                      const bc = targetArea.cells[idx]!
                      if (bc.kind === 'link' && bc.link?.area === areaKey) {
                        return { bx: idx % targetArea.width, by: Math.floor(idx / targetArea.width) }
                      }
                    }
                    return null
                  })()

              if (!directBack) {
                portalIssues.push(`${areaKey} (${x},${y}) -> ${targetArea.key} (${tx},${ty}) has NO reachable return portal back to ${areaKey}`)
              } else {
                placeAt(state, targetArea, directBack.bx, directBack.by)
                crossLink(state)
                const retArea = currentArea(state)
                const retPos = position(state)
                const retCell = cellAt(retArea, retPos.x, retPos.y)
                if (
                  retArea.key !== areaKey
                  || !retCell || !walkable(retCell) || WALKABLE_BLOCKER_SET.has(retCell.kind)
                  || !isPointWalkable(retArea, retPos.x + 0.5, retPos.y + 0.5)
                ) {
                  portalIssues.push(
                    `Return crossLink ${targetArea.key} (${directBack.bx},${directBack.by}) -> ${retArea.key} (${retPos.x},${retPos.y}) kind=${retCell?.kind} wall-clipped`,
                  )
                }
              }
            }
          }
        }

        // Settlement-wide multi-area BFS from initial spawn to check reachability of all doors, links, gates & active facilities
        state.location = loc.id
        enterLocation(state)
        const startArea = currentArea(state)
        const startP = position(state)
        const visitedGlobal = new Set<string>()
        const startKey = `${startArea.key}:${startP.x},${startP.y}`
        visitedGlobal.add(startKey)
        const q: Array<{ area: Area; x: number; y: number }> = [{ area: startArea, x: startP.x, y: startP.y }]
        let qHead = 0
        const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const
        while (qHead < q.length) {
          const cur = q[qHead++]!
          for (const [dx, dy] of dirs) {
            const nx = cur.x + dx
            const ny = cur.y + dy
            if (nx < 0 || ny < 0 || nx >= cur.area.width || ny >= cur.area.height) continue
            const nc = cur.area.cells[ny * cur.area.width + nx]
            if (!walkable(nc)) continue
            const nk = `${cur.area.key}:${nx},${ny}`
            if (!visitedGlobal.has(nk)) {
              visitedGlobal.add(nk)
              q.push({ area: cur.area, x: nx, y: ny })
            }
          }
          const hereCell = cur.area.cells[cur.y * cur.area.width + cur.x]
          if (hereCell?.kind === 'link' && hereCell.link && builtAreas.has(hereCell.link.area)) {
            const nextA = builtAreas.get(hereCell.link.area)!
            const lx = hereCell.link.x
            const ly = hereCell.link.y
            if (lx >= 0 && ly >= 0 && lx < nextA.width && ly < nextA.height && walkable(nextA.cells[ly * nextA.width + lx])) {
              const lk = `${nextA.key}:${lx},${ly}`
              if (!visitedGlobal.has(lk)) {
                visitedGlobal.add(lk)
                q.push({ area: nextA, x: lx, y: ly })
              }
            }
          }
        }

        const FACILITY_CHECK_KINDS = new Set([
          'gate', 'link', 'inn', 'guild', 'tavern', 'shop', 'temple', 'brothel',
          'smithy', 'tailor', 'jeweler', 'magic', 'informant', 'tattoo', 'carver',
          'bank', 'apothecary', 'bakery', 'butcher', 'cobbler', 'bathhouse', 'lot',
        ])
        for (const [areaKey, area] of builtAreas) {
          for (let y = 0; y < area.height; y++) {
            for (let x = 0; x < area.width; x++) {
              const c = area.cells[y * area.width + x]!
              if (!FACILITY_CHECK_KINDS.has(c.kind) && !c.kind.startsWith('lm_')) continue
              if (!walkable(c)) {
                unreachableFacilityIssues.push(`${areaKey} (${x},${y}) facility kind=${c.kind} is NOT walkable`)
                continue
              }
              if (!visitedGlobal.has(`${areaKey}:${x},${y}`)) {
                unreachableFacilityIssues.push(`${areaKey} (${x},${y}) facility kind=${c.kind} name=${c.name ?? ''} is UNREACHABLE from ${loc.id} spawn`)
              }
            }
          }
        }

        // Also check landmarksIn(loc.id) coordinates (both settlement blocks and sm/* special maps)
        for (const lm of landmarksIn(loc.id)) {
          if (lm.at.area.startsWith('sm/')) {
            const smId = lm.at.area.slice(3)
            if (!specialMaps[smId]) {
              unreachableFacilityIssues.push(`Landmark ${lm.id} references non-existent special map ${lm.at.area}`)
            } else {
              const smArea = specialArea(state, smId)
              const smCell = cellAt(smArea, lm.at.x, lm.at.y)
              if (!smCell || !walkable(smCell)) {
                unreachableFacilityIssues.push(`Landmark ${lm.id} at ${lm.at.area} (${lm.at.x},${lm.at.y}) kind=${smCell?.kind} is not walkable`)
              }
            }
            continue
          }
          const lmArea = builtAreas.get(lm.at.area)
          if (!lmArea) {
            unreachableFacilityIssues.push(`Landmark ${lm.id} references non-existent area ${lm.at.area}`)
          } else {
            const lmCell = cellAt(lmArea, lm.at.x, lm.at.y)
            if (!lmCell || !walkable(lmCell)) {
              unreachableFacilityIssues.push(`Landmark ${lm.id} at ${lm.at.area} (${lm.at.x},${lm.at.y}) kind=${lmCell?.kind} is not walkable`)
            } else if (!visitedGlobal.has(`${lm.at.area}:${lm.at.x},${lm.at.y}`)) {
              unreachableFacilityIssues.push(`Landmark ${lm.id} at ${lm.at.area} (${lm.at.x},${lm.at.y}) is unreachable from spawn`)
            }
          }
        }
      }

      telemetry.settlements = {
        settlementCount: settlements.length,
        totalBlocks,
        totalOutdoorBlocks,
        totalIndoorBlocks,
        totalBuildingsChecked,
        totalLinksChecked,
        dimensionIssues,
        spawnIssues,
        buildingIssues,
        portalIssues,
        unreachableFacilityIssues,
      }

      expect(settlements.length).toBeGreaterThanOrEqual(30)
      expect(dimensionIssues).toEqual([])
      expect(spawnIssues).toEqual([])
      expect(buildingIssues).toEqual([])
      expect(portalIssues).toEqual([])
      expect(unreachableFacilityIssues).toEqual([])
    }, 90_000)

    it('verifies every purchasable player home lot across all settlements (buyHome -> enter door -> internal stairs -> exit to street)', () => {
      let totalLotsTested = 0
      const homeIssues: string[] = []

      for (const loc of settlements) {
        const lots = lotsOf(loc.id)
        if (!lots.length) continue
        const state = makeCleanHighRankState(2002)
        state.location = loc.id
        enterLocation(state)

        for (const lot of lots) {
          totalLotsTested++
          const lotArea = getArea(state, lot.area)
          const lotCell = cellAt(lotArea, lot.x, lot.y)
          if (!lotCell || !walkable(lotCell)) {
            homeIssues.push(`Lot ${lot.id} at ${lot.area} (${lot.x},${lot.y}) is not walkable before purchase`)
            continue
          }
          placeAt(state, lotArea, lot.x, lot.y)
          buyHome(state, lot.id, `測試宅邸_${totalLotsTested}`)
          const home = Object.values(state.homes ?? {}).find(
            (h) => h.lot.area === lot.area && h.lot.x === lot.x && h.lot.y === lot.y,
          )
          if (!home) {
            homeIssues.push(`buyHome(${lot.id}) did not register Home in state.homes`)
            continue
          }
          const refreshedOutdoor = getArea(state, lot.area)
          const doorCell = cellAt(refreshedOutdoor, lot.x, lot.y)
          if (!doorCell || doorCell.kind !== 'link' || !doorCell.link) {
            homeIssues.push(`Bought home ${home.id} did not place link door at ${lot.area} (${lot.x},${lot.y})`)
            continue
          }

          // Enter bought home
          placeAt(state, refreshedOutdoor, lot.x, lot.y)
          crossLink(state)
          const insideArea = currentArea(state)
          const insidePos = position(state)
          const insideCell = cellAt(insideArea, insidePos.x, insidePos.y)
          if (!insideCell || !walkable(insideCell)) {
            homeIssues.push(`Bought home ${home.id} entry landed on unwalkable ${insideArea.key} (${insidePos.x},${insidePos.y})`)
            continue
          }

          // Check every floor of the bought home and every link (stairs up/down & front door out)
          for (const hArea of Object.values(home.areas)) {
            if (hArea.width <= 0 || hArea.height <= 0 || hArea.cells.length !== hArea.width * hArea.height) {
              homeIssues.push(`Home area ${hArea.key} invalid dims`)
            }
            for (let y = 0; y < hArea.height; y++) {
              for (let x = 0; x < hArea.width; x++) {
                const hc = hArea.cells[y * hArea.width + x]!
                if (hc.kind !== 'link' || !hc.link) continue
                const target = getArea(state, hc.link.area)
                const tc = cellAt(target, hc.link.x, hc.link.y)
                if (!tc || !walkable(tc)) {
                  homeIssues.push(`Home link ${hArea.key} (${x},${y}) -> ${hc.link.area} (${hc.link.x},${hc.link.y}) not walkable`)
                }
              }
            }
          }

          // Exit back out to the street
          const exitIdx = insideArea.cells.findIndex((c) => c.kind === 'link' && c.dir === 'out')
          if (exitIdx < 0) {
            homeIssues.push(`Bought home ${home.id} ground floor ${insideArea.key} has no dir='out' exit link`)
          } else {
            placeAt(state, insideArea, exitIdx % insideArea.width, Math.floor(exitIdx / insideArea.width))
            crossLink(state)
            const streetArea = currentArea(state)
            const streetPos = position(state)
            const streetCell = cellAt(streetArea, streetPos.x, streetPos.y)
            if (streetArea.key !== lot.area || !streetCell || !walkable(streetCell)) {
              homeIssues.push(`Exiting bought home ${home.id} landed on invalid ${streetArea.key} (${streetPos.x},${streetPos.y})`)
            }
          }
        }
      }

      ;(telemetry.settlements as Record<string, unknown>).totalHomeLotsTested = totalLotsTested
      ;(telemetry.settlements as Record<string, unknown>).homeIssues = homeIssues

      expect(totalLotsTested).toBeGreaterThan(20)
      expect(homeIssues).toEqual([])
    }, 90_000)

    it('verifies every settlement outskirts map and every special_maps.json map (dimensions, walkable entry, BFS reachability & return transition)', () => {
      const outskirtsIssues: string[] = []
      let outskirtsCount = 0

      for (const loc of settlements) {
        if (loc.id === 'novice_village' && !outskirtsMaps[loc.id]) continue
        const state = makeCleanHighRankState(3003)
        state.location = loc.id
        enterLocation(state)
        const townArea = currentArea(state)
        const gate = findKind(townArea, 'gate')
        if (!gate) continue
        placeAt(state, townArea, gate.x, gate.y)
        goOutskirts(state)
        outskirtsCount++
        const wildArea = currentArea(state)
        const wp = position(state)
        const wCell = cellAt(wildArea, wp.x, wp.y)
        if (wildArea.width <= 0 || wildArea.height <= 0 || wildArea.cells.length !== wildArea.width * wildArea.height) {
          outskirtsIssues.push(`Outskirts ${wildArea.key}: invalid dims`)
        }
        if (!wCell || !walkable(wCell)) {
          outskirtsIssues.push(`Outskirts ${wildArea.key}: unwalkable spawn (${wp.x},${wp.y}) kind=${wCell?.kind}`)
        } else {
          const reach = bfsWalkableGrid(wildArea, wp.x, wp.y)
          for (let i = 0; i < wildArea.cells.length; i++) {
            const c = wildArea.cells[i]!
            if (['encounter', 'elite', 'resource', 'chest', 'exit'].includes(c.kind)) {
              if (!walkable(c) || !reach.has(i)) {
                outskirtsIssues.push(
                  `Outskirts ${wildArea.key} (${i % wildArea.width},${Math.floor(i / wildArea.width)}) kind=${c.kind} unreachable from exit`,
                )
              }
            }
          }
        }
        // Bidirectional return to town
        const exitPos = findKind(wildArea, 'exit')
        if (!exitPos) {
          outskirtsIssues.push(`Outskirts ${wildArea.key}: missing exit cell`)
        } else {
          placeAt(state, wildArea, exitPos.x, exitPos.y)
          returnToTown(state)
          const backArea = currentArea(state)
          const backPos = position(state)
          const backCell = cellAt(backArea, backPos.x, backPos.y)
          if (backArea.kind !== 'settlement' || !backCell || !walkable(backCell)) {
            outskirtsIssues.push(`Outskirts ${wildArea.key} returnToTown landed on unwalkable ${backArea.key} (${backPos.x},${backPos.y})`)
          }
        }
      }

      const specialIssues: string[] = []
      const specialIds = Object.keys(specialMaps)
      for (const smId of specialIds) {
        const state = makeCleanHighRankState(4004)
        const def = specialMaps[smId]!
        state.location = def.location
        // Enable all requires flags on connections to test full portal resolution
        for (const conn of def.connections ?? []) {
          for (const fl of conn.requires?.flags ?? []) {
            ;(state.flags ??= {})[`story:${fl}`] = true
            state.flags[fl] = true
          }
        }
        const area = overlayConnections(state, specialArea(state, smId))
        if (area.width <= 0 || area.height <= 0 || area.cells.length !== area.width * area.height) {
          specialIssues.push(`SpecialMap ${smId}: invalid dims ${area.width}x${area.height}`)
        }
        const entry = entryOf(area, def)
        const entryCell = cellAt(area, entry.x, entry.y)
        if (
          entry.x < 0 || entry.y < 0 || entry.x >= area.width || entry.y >= area.height
          || !entryCell || !walkable(entryCell)
        ) {
          specialIssues.push(`SpecialMap ${smId}: entry (${entry.x},${entry.y}) kind=${entryCell?.kind} is NOT walkable`)
        }
        for (const conn of def.connections ?? []) {
          if (conn.at.x < 0 || conn.at.y < 0 || conn.at.x >= area.width || conn.at.y >= area.height) {
            specialIssues.push(`SpecialMap ${smId}: connection.at (${conn.at.x},${conn.at.y}) out of bounds`)
          }
          try {
            const target = conn.to.area.startsWith('sm/')
              ? specialArea(state, conn.to.area.slice(3))
              : getArea(state, conn.to.area)
            if (conn.to.x < 0 || conn.to.y < 0 || conn.to.x >= target.width || conn.to.y >= target.height) {
              specialIssues.push(`SpecialMap ${smId}: connection.to ${conn.to.area} (${conn.to.x},${conn.to.y}) out of bounds`)
            }
          } catch (err) {
            specialIssues.push(`SpecialMap ${smId}: connection.to ${conn.to.area} failed (${String(err)})`)
          }
        }
      }

      ;(telemetry.settlements as Record<string, unknown>).outskirtsCount = outskirtsCount
      ;(telemetry.settlements as Record<string, unknown>).outskirtsIssues = outskirtsIssues
      ;(telemetry.settlements as Record<string, unknown>).specialMapCount = specialIds.length
      ;(telemetry.settlements as Record<string, unknown>).specialIssues = specialIssues

      expect(outskirtsCount).toBeGreaterThanOrEqual(29)
      expect(outskirtsIssues).toEqual([])
      expect(specialIds.length).toBeGreaterThan(10)
      expect(specialIssues).toEqual([])
    })

    it('verifies every building, prop, terrain tile, interior prop/tile, and furniture sprite/texture exists on disk under public/', () => {
      const checkedUrls = new Set<string>()
      const missingOnDisk: string[] = []
      const unmappedCityBuildings: string[] = []

      const verifyUrl = (url: string | undefined, source: string) => {
        if (!url || url.startsWith('data:')) return
        if (checkedUrls.has(url)) return
        checkedUrls.add(url)
        const diskPath = publicPathFromUrl(url)
        if (!fs.existsSync(diskPath)) {
          missingOnDisk.push(`${source} -> ${url} (missing at ${diskPath})`)
        }
      }

      // 1. All 9 custom pixel-art city building sprite registries + cross-check with maps.json buildings
      const cityBuildingRegistries: Array<{ locId: string; map: Record<string, string> }> = [
        { locId: 'dawnlight', map: DAWNLIGHT_BUILDING_SPRITES },
        { locId: 'soriel', map: SORIEL_BUILDING_SPRITES },
        { locId: 'albena', map: ALBENA_BUILDING_SPRITES },
        { locId: 'rivervale', map: RIVERVALE_BUILDING_SPRITES },
        { locId: 'rhineburg', map: RHINEBURG_BUILDING_SPRITES },
        { locId: 'silvermoon', map: SILVERMOON_BUILDING_SPRITES },
        { locId: 'tidehaven', map: TIDEHAVEN_BUILDING_SPRITES },
        { locId: 'coast_ferry', map: COAST_FERRY_BUILDING_SPRITES },
        { locId: 'coral_bay', map: CORAL_BAY_BUILDING_SPRITES },
      ]

      for (const { locId, map } of cityBuildingRegistries) {
        for (const [bId, url] of Object.entries(map)) {
          verifyUrl(url, `${locId} building ${bId}`)
        }
        const loc = locationById(locId)
        for (const blk of blocksFor(loc)) {
          if (blk.indoor) continue
          for (const bd of blk.buildings ?? []) {
            if (!map[bd.id]) {
              unmappedCityBuildings.push(`${locId}/${blk.id}: building "${bd.id}" (${bd.name}) missing from ${locId.toUpperCase()}_BUILDING_SPRITES`)
            }
          }
        }
      }

      // 2. Prop & Terrain Tile resolvers across all 9 cities
      const SAMPLE_KINDS = [
        'stone', 'castle_floor', 'cobble', 'alley', 'plaza', 'grass', 'water', 'wood', 'sand', 'snow',
        'carpet', 'rampart', 'battlement', 'bridge', 'tree', 'bush', 'fountain', 'stall', 'cart',
        'crate', 'barrel', 'plant', 'fence', 'board', 'gate', 'well', 'archery_target', 'scarecrow', 'weapon_rack',
      ]
      for (const k of SAMPLE_KINDS) {
        for (let x = 0; x < 6; x++) {
          for (let y = 0; y < 4; y++) {
            verifyUrl(dawnlightPropSpriteUrl(k, x, y), `dawnlightProp(${k})`)
            verifyUrl(dawnlightTerrainTileUrl(k, x, y), `dawnlightTile(${k})`)
            verifyUrl(sorielPropSpriteUrl(k, x, y), `sorielProp(${k})`)
            verifyUrl(sorielTerrainTileUrl(k, x, y), `sorielTile(${k})`)
            verifyUrl(albenaPropSpriteUrl(k, x, y), `albenaProp(${k})`)
            verifyUrl(albenaTerrainTileUrl(k, x, y), `albenaTile(${k})`)
            verifyUrl(rivervalePropSpriteUrl(k, x, y), `rivervaleProp(${k})`)
            verifyUrl(rivervaleTerrainTileUrl(k, x, y), `rivervaleTile(${k})`)
            verifyUrl(rhineburgPropSpriteUrl(k, x, y), `rhineburgProp(${k})`)
            verifyUrl(rhineburgTerrainTileUrl(k, x, y), `rhineburgTile(${k})`)
            verifyUrl(silvermoonPropSpriteUrl(k, x, y), `silvermoonProp(${k})`)
            verifyUrl(silvermoonTerrainTileUrl(k, x, y), `silvermoonTile(${k})`)
            verifyUrl(tidehavenPropSpriteUrl(k, x, y), `tidehavenProp(${k})`)
            verifyUrl(tidehavenTerrainTileUrl(k, x, y), `tidehavenTile(${k})`)
            verifyUrl(coastFerryPropSpriteUrl(k, x, y), `coastFerryProp(${k})`)
            verifyUrl(coastFerryTerrainTileUrl(k, x, y), `coastFerryTile(${k})`)
            verifyUrl(coralBayPropSpriteUrl(k, x, y), `coralBayProp(${k})`)
            verifyUrl(coralBayTerrainTileUrl(k, x, y), `coralBayTile(${k})`)
          }
        }
      }
      for (const side of ['left', 'right', 'top', 'bottom', 'single', 'ew'] as const) {
        verifyUrl(sorielTerrainTileUrl('bridge', 0, 0, side), `sorielBridge(${side})`)
      }
      for (const mode of ['stairs_l', 'stairs_r', 'stairs_s', 'bridge_l', 'bridge_r'] as const) {
        verifyUrl(albenaTerrainTileUrl('bridge', 0, 0, mode), `albenaBridge(${mode})`)
      }
      for (const pier of ['ns_l', 'ns_r', 'ew_t', 'ew_b', 'mid', 'ns'] as const) {
        verifyUrl(coastFerryTerrainTileUrl('bridge', 0, 0, pier), `coastFerryPier(${pier})`)
        verifyUrl(coralBayTerrainTileUrl('bridge', 0, 0, pier), `coralBayPier(${pier})`)
      }
      for (const rk of ['rhineburg/gate', 'rhineburg/avenue', 'rhineburg/lower', 'rhineburg/noble', 'rhineburg/palace']) {
        for (const mp of rhineburgCustomMilitaryProps(rk)) {
          verifyUrl(mp.url, `rhineburgMilitaryProp(${rk}:${mp.key})`)
        }
      }

      // 3. Home tiles & every furniture item across all allowed directions
      for (const key of Object.keys(HOME_TILE_FILES) as HomeTileKey[]) {
        verifyUrl(homeTileUrl(key), `homeTile(${key})`)
      }
      for (const name of Object.keys(FURNITURE_SPRITES)) {
        for (const dir of furnitureAllowedDirs(name)) {
          verifyUrl(furnitureSpriteUrl(name, dir), `furnitureSprite(${name},${dir})`)
        }
      }
      const unmappedFurnitureItems: string[] = []
      for (const item of itemRules.items) {
        if (item.category !== 'furniture' && !item.furniture) continue
        const itemName = item.name
        const url = furnitureSpriteUrl(itemName)
        if (!url) unmappedFurnitureItems.push(itemName)
        else {
          for (const dir of furnitureAllowedDirs(itemName)) {
            verifyUrl(furnitureSpriteUrl(itemName, dir), `itemFurniture(${itemName},${dir})`)
          }
        }
      }

      // 4. All 9 cultural interior tile themes & all 21 building roles × indoor prop sprites
      for (const theme of ALL_INTERIOR_TILE_THEMES) {
        for (const suffix of ['floor', 'wall_face', 'wall_top', 'carpet']) {
          verifyUrl(`/assets/interior_tiles/${theme}_${suffix}.png`, `interiorTile(${theme}_${suffix})`)
        }
      }
      verifyUrl('/assets/interior_tiles/bath_water.png', 'interiorTile(bath_water)')

      // Test indoorTileUrl & resolveIndoorPropSprite across every actual settlement indoor area!
      for (const loc of settlements) {
        for (const bi of settlementBlocks(loc)) {
          if (!bi.indoor) continue
          const area = settlementArea(bi.key)
          for (let y = 0; y < area.height; y++) {
            for (let x = 0; x < area.width; x++) {
              verifyUrl(indoorTileUrl(area, x, y), `indoorTileUrl(${area.key} ${x},${y})`)
              const cell = area.cells[y * area.width + x]!
              const propVis = resolveIndoorPropSprite(area, cell, x, y)
              if (propVis) verifyUrl(propVis.url, `indoorProp(${area.key} ${cell.kind})`)
            }
          }
        }
      }

      telemetry.assets = {
        totalUniqueFilesVerified: checkedUrls.size,
        missingOnDisk,
        unmappedCityBuildings,
        unmappedFurnitureItems,
      }

      expect(checkedUrls.size).toBeGreaterThan(250)
      expect(missingOnDisk).toEqual([])
      expect(unmappedCityBuildings).toEqual([])
      expect(unmappedFurnitureItems).toEqual([])
    })
  })

  // =========================================================================
  // PILLAR 2: MANOR SYSTEM (DAWNLIGHT MANOR & ALL CITY MANORS)
  // =========================================================================
  describe('2. Manor System (Dawnlight Manor & All City Manors)', () => {
    const allManors = listManorDefs()

    it('enforces Viscount (子爵) rank gate, high-cost purchase deduction, insufficient rank/money rejection & quest grant across all city manors', () => {
      const settlements = geography.locations.filter((l) => l.type !== 'dungeon')
      expect(allManors.length).toBe(settlements.length)

      const dawn = manorDefForCity('dawnlight')!
      expect(dawn.hasCustom3D).toBe(true)
      expect(dawn.priceCc).toBe(80_000)

      // 1. Commoner / Knight / Baron rejection
      const s = newGame(makeNewGameOpts(5101))
      s.location = 'dawnlight'
      s.money_cc = 100_000_000
      const dawnFaction = locationById('dawnlight').faction!
      expect(dawnFaction).toBeTruthy()
      for (const lowRank of [null, 'knight', 'baron'] as const) {
        setFactionRank(s, dawnFaction, lowRank)
        const ev = evaluateManorPurchase(s, 'dawnlight')
        expect(ev.meetsRank).toBe(false)
        expect(ev.canBuy).toBe(false)
        const res = purchaseManor(s, 'dawnlight')
        expect(res.ok).toBe(false)
        expect(hasOwnedManor(s, 'dawnlight')).toBe(false)
      }

      // 2. Viscount rank met, but insufficient funds rejected
      setFactionRank(s, dawnFaction, 'viscount')
      s.money_cc = dawn.priceCc - 1
      const shortEval = evaluateManorPurchase(s, 'dawnlight')
      expect(shortEval.meetsRank).toBe(true)
      expect(shortEval.hasEnoughMoney).toBe(false)
      expect(shortEval.canBuy).toBe(false)
      expect(purchaseManor(s, 'dawnlight').ok).toBe(false)
      expect(s.money_cc).toBe(dawn.priceCc - 1)

      // 3. Viscount + sufficient funds succeeds & deducts exact cost; duplicate purchase rejected
      s.money_cc = dawn.priceCc + 250_000
      const okRes = purchaseManor(s, 'dawnlight')
      expect(okRes.ok).toBe(true)
      expect(hasOwnedManor(s, 'dawnlight')).toBe(true)
      expect(s.money_cc).toBe(250_000)
      expect(getOwnedManor(s, 'dawnlight')?.acquiredVia).toBe('purchase')
      expect(purchaseManor(s, 'dawnlight').ok).toBe(false)

      // 4. Quest grant works without rank or money (and is idempotent on repeat calls)
      const sQuest = newGame(makeNewGameOpts(5102))
      sQuest.money_cc = 0
      const qRes = grantManorByQuest(sQuest, 'soriel', 'quest_royal_fief')
      expect(qRes.ok).toBe(true)
      expect(hasOwnedManor(sQuest, 'soriel')).toBe(true)
      expect(getOwnedManor(sQuest, 'soriel')?.acquiredVia).toBe('quest')
      const qRepeat = grantManorByQuest(sQuest, 'soriel', 'quest_royal_fief')
      expect(qRepeat.ok).toBe(true)
      expect(qRepeat.record?.acquiredVia).toBe('quest')
    })

    it('walks end-to-end from World Map -> Manor grounds gate -> courtyard -> 1F Hall -> 2F Suites -> back out, and verifies direct travel back to affiliated City AND to World Map', () => {
      const manorIssues: string[] = []

      for (const def of allManors) {
        const s = makeCleanHighRankState(5200)
        // Enter Manor from World Map
        const grounds = enterManorArea(s, def.cityId, 'grounds')
        const gp = position(s)
        expect(isManorAreaKey(grounds.key)).toBe(true)
        expect(parseManorAreaKey(grounds.key)).toEqual({ cityId: def.cityId, zone: 'grounds' })
        expect(grounds.width).toBe(48)
        expect(grounds.height).toBe(38)

        const spawnCell = cellAt(grounds, gp.x, gp.y)
        if (!spawnCell || !walkable(spawnCell) || !isPointWalkable(grounds, gp.x + 0.5, gp.y + 0.5)) {
          manorIssues.push(`${def.cityId}: unwalkable grounds spawn (${gp.x},${gp.y})`)
          continue
        }

        // BFS from spawn (24,32) must pass through wrought-iron gate (24,27) -> courtyard -> villa front door (24,11) & all 3 world exits
        const reachGrounds = bfsWalkableGrid(grounds, gp.x, gp.y)
        for (const [label, tx, ty] of [
          ['wrought-iron gate', 24, 27],
          ['courtyard fountain approach', 24, 22],
          ['villa front door', 24, 11],
          ['south exit', 24, 35],
          ['west exit', 2, 32],
          ['east exit', 45, 32],
        ] as const) {
          if (!reachGrounds.has(ty * grounds.width + tx)) {
            manorIssues.push(`${def.cityId} grounds: ${label} (${tx},${ty}) unreachable from spawn`)
          }
        }

        // Verify every manorSitesForArea site has at least one walkable tile on or adjacent (within 1 tile)
        for (const zone of MANOR_ZONES) {
          const zKey = manorAreaKey(def.cityId, zone)
          const zArea = manorArea(zKey)!
          expect(zArea).toBeDefined()
          for (const site of manorSitesForArea(zKey)) {
            const gx = site.x + 16
            const gy = site.z + 10
            if (gx < 0 || gy < 0 || gx >= zArea.width || gy >= zArea.height) {
              manorIssues.push(`${zKey} site ${site.manorAction}: (${gx},${gy}) out of bounds`)
              continue
            }
            const adjWalkable = [
              [0, 0], [1, 0], [-1, 0], [0, 1], [0, -1],
              [1, 1], [1, -1], [-1, 1], [-1, -1],
            ].some(([dx, dy]) => walkable(cellAt(zArea, gx + dx!, gy + dy!)))
            if (!adjWalkable) {
              manorIssues.push(`${zKey} site ${site.manorAction} (${gx},${gy}) has NO walkable tile within interaction range`)
            }
          }
        }

        // Walk through villa door (24,11) -> 1F Grand Hall
        placeAt(s, grounds, 24, 11)
        crossLink(s)
        const hall1f = currentArea(s)
        const p1 = position(s)
        if (hall1f.key !== manorAreaKey(def.cityId, 'hall_1f') || !walkable(cellAt(hall1f, p1.x, p1.y))) {
          manorIssues.push(`${def.cityId}: failed entering hall_1f (${hall1f.key} ${p1.x},${p1.y})`)
          continue
        }
        const reach1f = bfsWalkableGrid(hall1f, p1.x, p1.y)
        for (const [label, tx, ty] of [
          ['left stairs up', 10, 5],
          ['right stairs up', 18, 5],
          ['exit door', 14, 17],
          ['storage adjacent', 3, 14],
          ['hearth adjacent', 14, 2],
        ] as const) {
          if (!reach1f.has(ty * hall1f.width + tx)) {
            manorIssues.push(`${def.cityId} hall_1f: ${label} (${tx},${ty}) unreachable`)
          }
        }

        // Walk up stairs (10,5) -> 2F Suites
        placeAt(s, hall1f, 10, 5)
        crossLink(s)
        const hall2f = currentArea(s)
        const p2 = position(s)
        if (hall2f.key !== manorAreaKey(def.cityId, 'hall_2f') || !walkable(cellAt(hall2f, p2.x, p2.y))) {
          manorIssues.push(`${def.cityId}: failed entering hall_2f (${hall2f.key} ${p2.x},${p2.y})`)
          continue
        }
        const reach2f = bfsWalkableGrid(hall2f, p2.x, p2.y)
        for (const [label, tx, ty] of [
          ['master_bed', 5, 6],
          ['guest_bed', 23, 6],
          ['right stairs down', 18, 5],
          ['south balcony', 14, 16],
        ] as const) {
          if (!reach2f.has(ty * hall2f.width + tx)) {
            manorIssues.push(`${def.cityId} hall_2f: ${label} (${tx},${ty}) unreachable`)
          }
        }

        // Descend right stairs (18,5) -> hall_1f -> exit front door (14,17) -> back to grounds (24,12)
        placeAt(s, hall2f, 18, 5)
        crossLink(s)
        expect(currentArea(s).key).toBe(manorAreaKey(def.cityId, 'hall_1f'))
        placeAt(s, currentArea(s), 14, 17)
        crossLink(s)
        expect(currentArea(s).key).toBe(manorAreaKey(def.cityId, 'grounds'))
        expect(walkable(currentCell(s))).toBe(true)

        // DIRECT TRAVEL FROM MANOR BACK TO AFFILIATED CITY (from all 3 manor zones!)
        for (const zone of MANOR_ZONES) {
          enterManorArea(s, def.cityId, zone)
          expect(isManorAreaKey(currentArea(s).key)).toBe(true)
          // Exact game.leaveManorToCity(cityId) transition:
          const parsed = parseManorAreaKey(s.position?.area)
          const targetCity = parsed?.cityId || s.location
          s.location = targetCity
          enterLocation(s)
          const cityArea = currentArea(s)
          const cp = position(s)
          const cc = cellAt(cityArea, cp.x, cp.y)
          if (
            s.location !== def.cityId
            || cityArea.kind !== 'settlement'
            || isManorAreaKey(cityArea.key)
            || !cc || !walkable(cc)
            || !isPointWalkable(cityArea, cp.x + 0.5, cp.y + 0.5)
          ) {
            manorIssues.push(`${def.cityId} (${zone}): direct return to affiliated city failed -> ${cityArea.key} (${cp.x},${cp.y})`)
          }
        }
      }

      // DIRECT TRAVEL FROM DAWNLIGHT MANOR TO WORLD MAP -> ANOTHER CITY (e.g., rivervale)
      const sTravel = makeCleanHighRankState(5299)
      enterManorArea(sTravel, 'dawnlight', 'grounds')
      const pathToRivervale = shortestPath('dawnlight', 'rivervale', openFor(sTravel))
      expect(pathToRivervale).not.toBeNull()
      const worldEval = evaluateWorldMapTravel(sTravel, 'rivervale', pathToRivervale)
      expect(worldEval.canTravel).toBe(true)
      startJourney(sTravel, 'rivervale')
      expect(sTravel.road?.from).toBe('dawnlight')
      expect(sTravel.road?.to).toBe('rivervale')

      // Audit & record Manor runtime edge-case defects (read-only verification, zero source edits)
      const sAudit = makeCleanHighRankState(5300)
      purchaseManor(sAudit, 'dawnlight')
      enterManorArea(sAudit, 'dawnlight', 'hall_2f')
      // Standing beside master_bed at (5,7) vs directly on master_bed at (5,6):
      placeAt(sAudit, currentArea(sAudit), 5, 7)
      const homeRefInManor = homeOfArea(sAudit, currentArea(sAudit))
      const ownHomeRefInManor = ownHomeOfArea(sAudit, currentArea(sAudit))
      const longRestHomeReason = longRestBlocked(sAudit, 'home')

      placeAt(sAudit, currentArea(sAudit), 5, 6)
      const masterBedTreatedAsPaidInn = isAtInn(sAudit)

      // Storage chest at hall_1f (2,14)
      enterManorArea(sAudit, 'dawnlight', 'hall_1f')
      sAudit.inventory.push({ name: '治療藥水', qty: 2 })
      let manorStorageError = ''
      try {
        depositItem(sAudit, currentArea(sAudit), 2, 14, '治療藥水', 1)
      } catch (e) {
        manorStorageError = e instanceof Error ? e.message : String(e)
      }

      // 2D flat mode canTravelHere on manor exit (24,35)
      enterManorArea(sAudit, 'dawnlight', 'grounds')
      placeAt(sAudit, currentArea(sAudit), 24, 35)
      const canTravel2DInManor = canTravelHere(sAudit)

      // Unowned preview cross-continent teleportation check
      const sPreview = newGame(makeNewGameOpts(5301))
      sPreview.location = 'novice_village'
      enterLocation(sPreview)
      // Player in novice_village previews unowned Soriel Manor from 3D World Map:
      enterManorArea(sPreview, 'soriel', 'grounds', { preview: true })
      const previewMutatedLocationTo = sPreview.location

      expect(longRestHomeReason).toBeNull()
      expect(masterBedTreatedAsPaidInn).toBe(false)
      expect(manorStorageError).toBe('')
      expect(canTravel2DInManor).toBe(true)
      expect(previewMutatedLocationTo).toBe('novice_village')

      telemetry.manor = {
        manorCount: allManors.length,
        manorIssues,
        edgeCaseAudit: {
          homeOfAreaReturnsUndefined: homeRefInManor === undefined,
          ownHomeOfAreaReturnsUndefined: ownHomeRefInManor === undefined,
          longRestAsHomeBlockedReason: longRestHomeReason,
          masterBedTriggersPaidInnCheck: masterBedTreatedAsPaidInn,
          manorStorageDepositError: manorStorageError,
          canTravelHereOnManorExitIn2DMode: canTravel2DInManor,
          unownedPreviewMutatedLocationFromNoviceVillageTo: previewMutatedLocationTo,
        },
      }

      expect(manorIssues).toEqual([])
    })
  })

  // =========================================================================
  // PILLAR 3: ALL 30 DUNGEONS ACROSS ALL FLOORS (ENTRY, UNLOCK, BFS & 3D GEOMETRY)
  // =========================================================================
  describe('3. All 30 Dungeons Across All Floors (Entry Gate, Floor Unlock, Multi-Seed BFS & 3D Geometry NaN Fuzz)', () => {
    const dungeons = geography.locations.filter((l) => l.type === 'dungeon')

    it('verifies all 30 dungeons exist, checks 2-choice entry gate (no mandatory story mode lock), and audits floor k -> k+1 re-entry unlock & 3D safe room rest', () => {
      expect(dungeons.length).toBe(30)

      const entryAudit: Array<{
        id: string
        name: string
        firstLayer: number
        depth: number
        storyEligible: boolean
        pending2ChoiceOnArrive: boolean
        is3DAreaAfterExploreChoice: boolean
      }> = []

      for (const d of dungeons) {
        const s = makeCleanHighRankState(6001)
        s.location = d.id
        arrive(s)
        const isElig = storyEligible(d.id)
        const has2Choice = pendingDungeonModeChoice(s)

        // Simulate player choosing 3D Explore Mode (no mandatory story mode gate!)
        s.dungeonExploreChoice = s.location
        delete s.dungeonModeConfirmed
        delete s.dungeonStory
        if (!s.position || currentArea(s).location !== s.location) {
          enterLocation(s)
        }
        const area = currentArea(s)
        entryAudit.push({
          id: d.id,
          name: d.name,
          firstLayer: dungeonFirstLayer(d.id),
          depth: dungeonDepth(d.id),
          storyEligible: isElig,
          pending2ChoiceOnArrive: has2Choice,
          is3DAreaAfterExploreChoice: is3DDungeonArea(area),
        })

        // Every story-eligible dungeon MUST offer the 2-choice mode gate on arrive (not force Story Mode!)
        if (isElig) {
          expect(has2Choice).toBe(true)
        }
        // And every single one of the 30 dungeons MUST enter 3D dungeon area cleanly without story gate lock!
        expect(is3DDungeonArea(area)).toBe(true)
      }

      // Audit Floor k -> Floor k+1 unlock on re-entry in 3D/Grid Mode vs Story Mode:
      const s3d = makeCleanHighRankState(6002)
      s3d.location = 'mist_abbey'
      enterLocation(s3d)
      const l0 = currentArea(s3d)
      expect(l0.layer).toBe(0)
      const down0 = findKind(l0, 'stairs_down')!
      placeAt(s3d, l0, down0.x, down0.y)
      descend(s3d)
      const l1 = currentArea(s3d)
      expect(l1.layer).toBe(1)
      expect(s3d.expedition?.deepest).toBe(1)
      // Simulate defeating L1 boss (turns boss cell into stairs_down) and descending to L2:
      const boss1 = findKind(l1, 'boss')!
      l1.cells[boss1.y * l1.width + boss1.x] = { kind: 'stairs_down', done: true }
      placeAt(s3d, l1, boss1.x, boss1.y)
      descend(s3d)
      const l2 = currentArea(s3d)
      expect(l2.layer).toBe(2)
      expect(s3d.expedition?.deepest).toBe(2)
      // Leave to dawnlight and re-enter mist_abbey in 3D/Grid Mode:
      s3d.location = 'dawnlight'
      enterLocation(s3d)
      s3d.location = 'mist_abbey'
      enterLocation(s3d)
      const reEnteredArea = currentArea(s3d)
      const reEnteredLayerIn3DMode = reEnteredArea.layer
      const reEnteredExpeditionDeepest = s3d.expedition?.deepest

      // Audit Story Mode Floor k -> k+1 behavior on re-entry:
      const sStory = makeCleanHighRankState(6003)
      sStory.location = 'mist_abbey'
      sStory.storyClears = { mist_abbey: 2 } // Cleared chapters 0 & 1 (shallow & middle)
      enterStory(sStory)
      const storyReEntryChapter = sStory.dungeonStory?.chapter

      // Audit 3D Safe Room Long Rest button (`Dungeon3DStage.vue:doSafeLongRest` -> `rest.longRest(s, 'safe')`):
      const sSafe = makeCleanHighRankState(6004)
      sSafe.location = 'mist_abbey'
      enterLocation(sSafe)
      const safeArea = currentArea(sSafe)
      const safePos = findKind(safeArea, 'safe')!
      placeAt(sSafe, safeArea, safePos.x, safePos.y)
      const safeRoomLongRestBlock = longRestBlocked(sSafe, 'safe')

      telemetry.dungeons = {
        ...(telemetry.dungeons as Record<string, unknown>),
        totalDungeons: dungeons.length,
        storyEligibleCount: entryAudit.filter((x) => x.storyEligible).length,
        parkDirect3DCount: entryAudit.filter((x) => !x.storyEligible).length,
        fiveLayerAbyssDungeons: entryAudit.filter((x) => x.depth === 5).map((x) => x.id),
        floorUnlockAudit: {
          reEnteredLayerIn3DModeAfterClearingFloor1: reEnteredLayerIn3DMode,
          reEnteredExpeditionDeepestResetTo: reEnteredExpeditionDeepest,
          storyModeAutoChapterAfter2Clears: storyReEntryChapter,
          hasDirectFloorSelectorIn3DOrStoryUI: false,
          safeRoomLongRestBlockedIn3DDungeon: safeRoomLongRestBlock,
        },
      }
    })

    it('fuzzes room + corridor generation across ALL 30 dungeons × ALL floors × 20 random seeds (ZERO unreachable boss rooms/stairs & 100% walkable entity placements)', () => {
      const SEEDS_PER_FLOOR = 20
      let totalFloorsGenerated = 0
      const disconnectedBossOrStairs: string[] = []
      const unwalkablePlacements: string[] = []
      const unreachablePlacements: string[] = []

      const state = makeCleanHighRankState(7000)

      for (const d of dungeons) {
        const first = dungeonFirstLayer(d.id)
        const depth = dungeonDepth(d.id)
        expect(dungeonEncounters[d.id]).toBeDefined()

        for (let layer = first; layer < depth; layer++) {
          for (let sIdx = 0; sIdx < SEEDS_PER_FLOOR; sIdx++) {
            const seed = 100_000 + totalFloorsGenerated * 7919 + sIdx * 31
            const rng = new Rng(seed)
            state.location = d.id
            const area = generateLayer(state, d, layer, rng)
            totalFloorsGenerated++

            if (area.width <= 0 || area.height <= 0 || area.cells.length !== area.width * area.height) {
              disconnectedBossOrStairs.push(`${d.id} L${layer} seed=${seed}: invalid dims ${area.width}x${area.height}`)
              continue
            }

            // Locate player spawn (`exit` on firstLayer, `stairs_up` on deeper layers)
            const spawnKind = layer === first ? 'exit' : 'stairs_up'
            const spawn = findKind(area, spawnKind)
            if (!spawn) {
              disconnectedBossOrStairs.push(`${d.id} L${layer} seed=${seed}: missing ${spawnKind}`)
              continue
            }
            const spawnCell = cellAt(area, spawn.x, spawn.y)
            if (!spawnCell || !walkable(spawnCell)) {
              unwalkablePlacements.push(`${d.id} L${layer} seed=${seed}: spawn ${spawnKind} at (${spawn.x},${spawn.y}) not walkable`)
              continue
            }

            const reachable = bfsWalkableGrid(area, spawn.x, spawn.y)

            // Every floor must have either `boss` (guarded intermediate floor or final floor) or `stairs_down` (unguarded L0 outskirts)
            let foundGoal = false
            for (let i = 0; i < area.cells.length; i++) {
              const c = area.cells[i]!
              const gx = i % area.width
              const gy = Math.floor(i / area.width)

              if (c.kind === 'boss' || c.kind === 'stairs_down') {
                foundGoal = true
                if (!walkable(c)) {
                  unwalkablePlacements.push(`${d.id} L${layer} seed=${seed}: ${c.kind} at (${gx},${gy}) not walkable`)
                }
                if (!reachable.has(i)) {
                  disconnectedBossOrStairs.push(`${d.id} L${layer} seed=${seed}: ${c.kind} at (${gx},${gy}) DISCONNECTED from ${spawnKind} (${spawn.x},${spawn.y})`)
                }
              }

              if (
                c.kind === 'safe'
                || c.kind === 'encounter'
                || c.kind === 'elite'
                || c.kind === 'chest'
                || c.kind === 'trap'
                || c.kind === 'resource'
              ) {
                if (!walkable(c)) {
                  unwalkablePlacements.push(`${d.id} L${layer} seed=${seed}: ${c.kind} at (${gx},${gy}) placed on non-walkable tile`)
                } else if (!reachable.has(i)) {
                  unreachablePlacements.push(`${d.id} L${layer} seed=${seed}: ${c.kind} at (${gx},${gy}) unreachable from spawn`)
                }
              }
            }

            if (!foundGoal) {
              disconnectedBossOrStairs.push(`${d.id} L${layer} seed=${seed}: NO boss or stairs_down generated on floor!`)
            }
          }
        }
      }

      ;(telemetry.dungeons as Record<string, unknown>).multiSeedFuzz = {
        seedsPerFloor: SEEDS_PER_FLOOR,
        totalFloorsGenerated,
        disconnectedBossOrStairsCount: disconnectedBossOrStairs.length,
        unwalkablePlacementsCount: unwalkablePlacements.length,
        unreachablePlacementsCount: unreachablePlacements.length,
        disconnectedBossOrStairs: disconnectedBossOrStairs.slice(0, 25),
        unwalkablePlacements: unwalkablePlacements.slice(0, 25),
        unreachablePlacements: unreachablePlacements.slice(0, 25),
      }

      expect(totalFloorsGenerated).toBeGreaterThanOrEqual(2300)
      expect(disconnectedBossOrStairs).toEqual([])
      expect(unwalkablePlacements).toEqual([])
      expect(unreachablePlacements).toEqual([])
    }, 90_000)

    it('builds 3D dungeon topology, ribbed arches, room furnishings, architectural overhangs & Sobel normal maps across every floor of all 30 dungeons with ZERO NaN vertices', () => {
      const nanIssues: string[] = []
      let totalFloors3DChecked = 0
      let totalMeshesInspected = 0
      let totalVerticesInspected = 0

      // 1. Check Sobel normal buffer builder
      const dummyHeight = new Float32Array(32 * 32)
      for (let i = 0; i < dummyHeight.length; i++) dummyHeight[i] = ((i * 37) % 100) / 100
      const normalBuf = buildSobelNormalBuffer(dummyHeight, 32, 2.25)
      expect(normalBuf.length).toBe(32 * 32 * 4)
      for (let i = 0; i < normalBuf.length; i++) {
        if (!Number.isFinite(normalBuf[i]!)) {
          nanIssues.push(`Sobel normal buffer produced non-finite value at ${i}`)
          break
        }
      }

      // 2. Check 3D dungeon walk pathfinder + Three.js arch ExtrudeGeometry across corridor spans
      for (const [span, rise, depth] of [
        [3.4, 1.05, 0.44],
        [6.8, 1.35, 0.52],
        [2.2, 0.85, 0.36],
      ] as const) {
        const half = span * 0.5
        const shape = new THREE.Shape()
        shape.moveTo(-half - 0.18, 0)
        shape.lineTo(-half - 0.18, rise + 0.35)
        shape.lineTo(half + 0.18, rise + 0.35)
        shape.lineTo(half + 0.18, 0)
        shape.quadraticCurveTo(0, rise, -half - 0.18, 0)
        const archGeo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 14 })
        const posAttr = archGeo.getAttribute('position')
        expect(posAttr.count).toBeGreaterThan(0)
        for (let i = 0; i < posAttr.array.length; i++) {
          if (!Number.isFinite(posAttr.array[i]!)) {
            nanIssues.push(`ExtrudeArchGeo(${span},${rise},${depth}) NaN at position[${i}]`)
            break
          }
        }
        totalVerticesInspected += posAttr.count
        archGeo.dispose()
      }

      // 3. Instantiate every floor of all 30 dungeons and run topology + room extraction + 3D furnishing & overhang builders
      const state = makeCleanHighRankState(8000)
      for (const d of dungeons) {
        const first = dungeonFirstLayer(d.id)
        const depth = dungeonDepth(d.id)
        const theme = resolveDungeonTheme(d.id)

        for (let layer = first; layer < depth; layer++) {
          const rng = new Rng(880_000 + totalFloors3DChecked * 997)
          state.location = d.id
          const area = generateLayer(state, d, layer, rng)
          totalFloors3DChecked++

          // A. 3D Scene Topology (analyzeDungeonTopology)
          const topo = analyzeDungeonTopology(area)
          // Also verify 3D click-to-walk pathfinder (`computeDungeonWalkPath`) from spawn to boss/stairs produces finite waypoints!
          const goalCell = findKind(area, 'boss') ?? findKind(area, 'stairs_down')
          if (goalCell) {
            const walkPts = computeDungeonWalkPath(
              area,
              topo.entrance.x,
              topo.entrance.y,
              goalCell.x,
              goalCell.y,
            )
            if (!walkPts || walkPts.length === 0) {
              nanIssues.push(`${area.key}: computeDungeonWalkPath failed to find 3D path from entrance to goal (${goalCell.x},${goalCell.y})`)
            } else {
              for (const wp of walkPts) {
                if (!Number.isFinite(wp.wx) || !Number.isFinite(wp.wz)) {
                  nanIssues.push(`${area.key}: computeDungeonWalkPath produced NaN waypoint`)
                  break
                }
              }
            }
          }
          if (
            !Number.isFinite(topo.entrance.x)
            || !Number.isFinite(topo.entrance.y)
            || !Number.isFinite(topo.primaryGoal.x)
            || !Number.isFinite(topo.primaryGoal.y)
            || !Number.isFinite(topo.initialYaw)
            || !Number.isFinite(topo.width)
            || !Number.isFinite(topo.height)
          ) {
            nanIssues.push(`${area.key}: non-finite topology entrance/goal/yaw/bounds`)
          }
          for (const tc of topo.walkableCells) {
            if (!Number.isFinite(tc.wx) || !Number.isFinite(tc.wz)) {
              nanIssues.push(`${area.key} (${tc.gx},${tc.gy}): non-finite topology cell coords`)
              break
            }
          }
          for (const w of topo.walls) {
            if (!Number.isFinite(w.wx) || !Number.isFinite(w.wz) || !Number.isFinite(w.rotY)) {
              nanIssues.push(`${area.key}: non-finite wall face spec`)
              break
            }
          }
          for (const ar of topo.arches) {
            if (!Number.isFinite(ar.wx) || !Number.isFinite(ar.wz)) {
              nanIssues.push(`${area.key}: non-finite arch rib spec`)
              break
            }
          }

          // B. Room Extraction + Furnishing Slots + 3D Mesh Builders
          const rooms = extractDungeonRooms(area)
          const giField = bakeDungeonGiField(area, theme, ROOM_TILE_M, [])
          const disposables: { dispose: () => void }[] = []
          const bank = new FurnishingMaterialBank(giField.uniforms, disposables)

          for (const room of rooms) {
            const slots = planRoomFurnishingSlots(room, area, theme)
            for (const slot of slots) {
              if (!Number.isFinite(slot.wx) || !Number.isFinite(slot.wz) || !Number.isFinite(slot.yawRad)) {
                nanIssues.push(`${area.key} slot ${slot.propKind}: non-finite slot placement`)
              }
              const built = buildRoomFurnishing(slot, theme, bank, disposables)
              built.group.traverse((o) => {
                if (o instanceof THREE.Mesh) {
                  totalMeshesInspected++
                  totalVerticesInspected += o.geometry?.getAttribute('position')?.count ?? 0
                }
              })
              nanIssues.push(...inspectObject3DForNaN(built.group, `${area.key} furnishing(${slot.propKind})`))
            }

            const overhang = buildRoomArchitecturalOverhangs(room, area, theme, ROOM_TILE_M, bank, disposables)
            if (overhang?.group) {
              overhang.group.traverse((o) => {
                if (o instanceof THREE.Mesh) {
                  totalMeshesInspected++
                  totalVerticesInspected += o.geometry?.getAttribute('position')?.count ?? 0
                }
              })
              nanIssues.push(...inspectObject3DForNaN(overhang.group, `${area.key} overhang(${room.role})`))
            }
          }
          for (const dItem of disposables) dItem.dispose()
          giField.dispose()
        }
      }

      ;(telemetry.dungeons as Record<string, unknown>).geometry3DFuzz = {
        totalFloors3DChecked,
        totalMeshesInspected,
        totalVerticesInspected,
        dungeonRoomLayerDimsLength: DUNGEON_ROOM_LAYER_DIMS.length,
        storyBossLayersLength: Array.isArray(STORY_BOSS_LAYERS) ? STORY_BOSS_LAYERS.length : 0,
        nanIssues,
      }

      expect(totalFloors3DChecked).toBeGreaterThanOrEqual(115)
      expect(totalMeshesInspected).toBeGreaterThan(200)
      expect(nanIssues).toEqual([])
    }, 90_000)
  })

  // =========================================================================
  // PILLAR 4: NPC MOVEMENT SMOOTHNESS, PATHFINDING & FRAME-SPIKE BENCHMARK
  // =========================================================================
  describe('4. NPC Movement Smoothness & Pathfinding Across 7 Dense Cities (240+ Ticks)', () => {
    const DENSE_CITIES = [
      'dawnlight',
      'rivervale',
      'soriel',
      'silvermoon',
      'tidehaven',
      'albena',
      'rhineburg',
    ] as const

    it('simulates 240 ticks of npcMovement.ts + freeMove.ts across all 7 dense cities with zero NaN, zero out-of-bounds, zero infinite oscillation & no O(N^2) frame spikes', () => {
      const TICKS = 240
      const AGENTS_PER_CITY = 60
      const WALK_SPEED_CELLS_PER_MIN = 18 // realistic walking speed across 0.25-min ticks (~4.5 tiles/tick)
      const DT_MINUTES = 0.25

      const movementIssues: string[] = []
      const cityBenchmarks: Record<string, unknown> = {}

      for (const cityId of DENSE_CITIES) {
        const state = makeCleanHighRankState(9000 + cityId.length)
        state.location = cityId
        const loc = locationById(cityId)
        enterLocation(state)
        ensureRoster(state, cityId)

        const areas = settlementBlocks(loc).map((b) => getArea(state, b.key))
        const outskirts = outskirtsLayoutArea(loc)
        if (outskirts) areas.push(outskirts)

        const tCtx0 = performance.now()
        const ctx = createNpcMovementContext(areas)
        const ctxBuildMs = performance.now() - tCtx0

        const allAreaKeys = areas.map((a) => a.key).filter((k) => (ctx.walkablePoints.get(k)?.length ?? 0) > 0)
        expect(allAreaKeys.length).toBeGreaterThan(0)

        const rng = new Rng(777_000 + cityId.charCodeAt(0) * 131)
        const agents: Array<{
          id: string
          state: NpcMovementState
          recentPositions: string[]
          arrivals: number
        }> = []

        for (let i = 0; i < AGENTS_PER_CITY; i++) {
          const startAreaKey = allAreaKeys[i % allAreaKeys.length]!
          const pts = ctx.walkablePoints.get(startAreaKey)!
          const startPt = pts[(i * 17) % pts.length]!
          const targetAreaKey = allAreaKeys[(i * 7 + 3) % allAreaKeys.length]!
          const tPts = ctx.walkablePoints.get(targetAreaKey)!
          const targetPt = tPts[(i * 29 + 5) % tPts.length]!
          let m = createNpcMovement(startPt, 0)
          m = setNpcMovementTarget(m, targetPt)
          agents.push({ id: `${cityId}_npc_${i}`, state: m, recentPositions: [], arrivals: 0 })
        }

        const tickTimesMs: number[] = []
        let nowMin = 0
        for (let tick = 1; tick <= TICKS; tick++) {
          nowMin += DT_MINUTES
          const t0 = performance.now()
          for (const ag of agents) {
            ag.state = advanceNpcMovement(ag.state, nowMin, WALK_SPEED_CELLS_PER_MIN, areas, [], ctx)
            const p = ag.state.position
            const curA = ctx.graph.byKey.get(p.area)

            if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) {
              movementIssues.push(`${cityId} ${ag.id} tick=${tick}: NaN/Infinity position (${p.x},${p.y}) in ${p.area}`)
              continue
            }
            if (!curA || p.x < 0 || p.y < 0 || p.x >= curA.width || p.y >= curA.height) {
              movementIssues.push(`${cityId} ${ag.id} tick=${tick}: out-of-bounds (${p.x},${p.y}) in ${p.area}`)
              continue
            }
            if (!isPointWalkable(curA, p.x, p.y)) {
              movementIssues.push(`${cityId} ${ag.id} tick=${tick}: walked onto non-walkable point (${p.x.toFixed(2)},${p.y.toFixed(2)}) in ${p.area}`)
              continue
            }

            // Detect infinite 2-point ping-pong oscillation while status === 'moving' toward fixed target
            if (ag.state.status === 'moving') {
              const sig = `${p.area}:${p.x.toFixed(3)},${p.y.toFixed(3)}`
              ag.recentPositions.push(sig)
              if (ag.recentPositions.length > 8) ag.recentPositions.shift()
              if (ag.recentPositions.length === 8) {
                const r = ag.recentPositions
                const isABAB =
                  r[0] === r[2] && r[2] === r[4] && r[4] === r[6]
                  && r[1] === r[3] && r[3] === r[5] && r[5] === r[7]
                if (isABAB) {
                  movementIssues.push(`${cityId} ${ag.id} tick=${tick}: infinite oscillation/stuck between ${r[0]} and ${r[1]}`)
                }
              }
            } else {
              // Arrived or cleanly settled -> assign next cross-district / indoor schedule destination
              if (ag.state.status === 'arrived') ag.arrivals++
              ag.recentPositions.length = 0
              const nextAreaKey = allAreaKeys[rng.int(0, allAreaKeys.length - 1)]!
              const nextPts = ctx.walkablePoints.get(nextAreaKey)!
              const nextPt = nextPts[rng.int(0, nextPts.length - 1)]!
              ag.state = setNpcMovementTarget(ag.state, nextPt)
            }
          }
          tickTimesMs.push(performance.now() - t0)
        }

        // Also simulate 240 live 2.5D/2D frames of freeMove.ts (tickWorldEcosystem) on the city's primary outdoor district!
        const mainArea = currentArea(state)
        const present = peopleHere(state)
        const seeds: NpcSimSeed[] = present.map((p) => ({
          id: p.rec.id,
          x: p.x,
          y: p.y,
          role: p.kind === 'adventurer' ? 'adventurer' : 'commoner',
          isAdventurer: p.kind === 'adventurer',
          stationed: !!p.stationed,
          working: !!p.working,
          anchored: !!p.stationed && !!p.working,
        }))
        let simAgents: Map<string, NpcSimAgent> = syncNpcAgents(new Map(), seeds)
        const monsterAgents = syncMonsterAgents(new Map(), mainArea)
        const pcP = position(state)
        const ecoFrameTimesMs: number[] = []

        for (let frame = 1; frame <= TICKS; frame++) {
          const tf0 = performance.now()
          tickWorldEcosystem(mainArea, simAgents, monsterAgents, 0.05, { x: pcP.x + 0.5, y: pcP.y + 0.5 }, false)
          ecoFrameTimesMs.push(performance.now() - tf0)

          for (const [npcId, ag] of simAgents) {
            if (!Number.isFinite(ag.fx) || !Number.isFinite(ag.fy)) {
              movementIssues.push(`${cityId} freeMove ${npcId} frame=${frame}: NaN position`)
            } else if (ag.fx < 0 || ag.fy < 0 || ag.fx > mainArea.width || ag.fy > mainArea.height) {
              movementIssues.push(`${cityId} freeMove ${npcId} frame=${frame}: out-of-bounds (${ag.fx.toFixed(2)},${ag.fy.toFixed(2)})`)
            }
          }
        }

        const sortedTicks = [...tickTimesMs].sort((a, b) => a - b)
        const sortedEco = [...ecoFrameTimesMs].sort((a, b) => a - b)
        const avgTickMs = tickTimesMs.reduce((a, b) => a + b, 0) / tickTimesMs.length
        const p99TickMs = sortedTicks[Math.floor(sortedTicks.length * 0.99)] ?? 0
        const avgEcoMs = ecoFrameTimesMs.reduce((a, b) => a + b, 0) / ecoFrameTimesMs.length
        const p99EcoMs = sortedEco[Math.floor(sortedEco.length * 0.99)] ?? 0
        const totalArrivals = agents.reduce((s, a) => s + a.arrivals, 0)

        cityBenchmarks[cityId] = {
          areasInGraph: areas.length,
          contextBuildMs: Number(ctxBuildMs.toFixed(2)),
          agentsSimulated: AGENTS_PER_CITY,
          ticksSimulated: TICKS,
          totalArrivals,
          npcMovementAvgTickMs: Number(avgTickMs.toFixed(3)),
          npcMovementP99TickMs: Number(p99TickMs.toFixed(3)),
          freeMoveActiveAgents: simAgents.size,
          freeMoveAvgFrameMs: Number(avgEcoMs.toFixed(3)),
          freeMoveP99FrameMs: Number(p99EcoMs.toFixed(3)),
        }

        expect(totalArrivals).toBeGreaterThan(20)
        // Guard against O(N^2) frame-spike regressions (60 agents should easily tick under 25ms avg even under heavy CI load)
        expect(avgTickMs).toBeLessThan(25)
        expect(avgEcoMs).toBeLessThan(25)
      }

      telemetry.npcMovement = {
        citiesTested: DENSE_CITIES,
        ticksPerCity: TICKS,
        cityBenchmarks,
        movementIssues,
      }

      expect(movementIssues).toEqual([])
    }, 90_000)
  })
})

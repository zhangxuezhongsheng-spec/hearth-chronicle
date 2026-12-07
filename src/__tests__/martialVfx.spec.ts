import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { abilities } from '@/engine/data'
import { ensureCombatGrid, startCombat } from '@/engine/combat'
import { newGame } from '@/engine/state'
import { parseSaveFile } from '@/stores/saves'
import { sfxKindForElement } from '@/fx/combatSfx'
import { resolveMartialVfx, resolveMoveVfx } from '@/fx/martialVfxCatalog'
import { isMartialPreset } from '@/fx/martialVfxRenderer'

const MARTIAL_VFX_ABILITIES = [
  // 位移類（衝鋒／飛躍／影步／後撤／疾步／擊退）
  'fighter_charge',
  'heroic_leap',
  'shadow_step',
  'vault_shot',
  'step_of_wind',
  'fancy_footwork',
  'radiant_charge',
  'shield_bash',
  'crushing_fist',
  // 近戰武技（旋風斬／重劈／穿刺／連斬／暗殺／地裂／劍河）
  'whirlwind',
  'titan_strike',
  'armor_piercer',
  'blade_flurry',
  'assassinate',
  'earthshaker',
  'sword_river',
  // 遠程弓箭（連射／瞄準射擊／箭雨風暴）
  'double_shot',
  'aimed_shot',
  'storm_of_arrows',
  // 戰嚎狂暴
  'war_cry',
  'rage',
]

function buildMartialVfxSave() {
  const state = newGame({ name: '武聖・雷歐', race: 'human', classId: 'fighter', seed: 202609 })
  const pc = state.party[0]!
  pc.level = 20
  pc.attrs = { str: 20, dex: 20, int: 14, fai: 14, cha: 16 }
  pc.maxHp = 600
  pc.hp = 600
  pc.abilities = [...MARTIAL_VFX_ABILITIES]
  pc.slotsUsed = []
  state.money_cc = 50000
  state.location = 'dawnlight'

  // 開啟 5 台試煉魔像實戰演武場：近距有 1 格貼身敵人（測近戰／旋風／推擠），中遠距有直線衝鋒／飛躍／箭雨目標！
  const combat = startCombat(state, [['guild_golem', 5]])
  combat.status = 'ongoing'
  combat.phase = 'active'
  combat.round = 1
  combat.timeline = []
  const grid = ensureCombatGrid(combat)

  for (let y = 1; y <= 5; y++) {
    for (let x = 1; x <= 10; x++) {
      grid.tiles[y * grid.width + x] = 'open'
    }
  }

  const pcUnit = combat.combatants.find((c) => c.id === pc.id)!
  pcUnit.pos = { x: 2, y: 3 }
  pcUnit.facing = 'E'
  pcUnit.maxHp = 600
  pcUnit.hp = 600
  pcUnit.statuses = []
  delete pcUnit.vitalState
  delete pcUnit.grievousWound
  pcUnit.abilities = [...MARTIAL_VFX_ABILITIES]
  pcUnit.ap = Math.max(pcUnit.apMax, 12)
  pcUnit.apMax = Math.max(pcUnit.apMax, 12)
  pcUnit.slotsUsed = []
  pcUnit.usesPerRest = {}

  const golemPositions: { x: number; y: number; name: string }[] = [
    { x: 3, y: 3, name: '演武木人・近衛' },
    { x: 3, y: 2, name: '演武木人・側衛' },
    { x: 6, y: 3, name: '演武魔像・衝鋒靶' },
    { x: 7, y: 2, name: '演武魔像・箭雨左' },
    { x: 7, y: 4, name: '演武魔像・箭雨右' },
  ]
  const foes = combat.combatants.filter((c) => c.side === 'enemy')
  foes.forEach((f, idx) => {
    const slot = golemPositions[idx]
    if (slot) {
      f.pos = { x: slot.x, y: slot.y }
      f.name = slot.name
    }
    f.facing = 'W'
    f.maxHp = 800
    f.hp = 800
    f.statuses = []
    delete f.vitalState
  })

  combat.order = [pcUnit.id, ...foes.map((f) => f.id)]
  combat.turn = 0
  combat.actedThisRound = []
  state.combat = combat

  return {
    state,
    narrations: {},
    usage: {},
  }
}

describe('Martial & Movement VFX Catalog', () => {
  it('maps every movement action to a dedicated high-contrast non-spell preset', () => {
    expect(resolveMoveVfx({ action: '猛衝斬・直線衝鋒至 (5, 3)', moveKind: 'charge' })?.preset).toBe('charge_rush')
    expect(resolveMoveVfx({ action: '聖光衝鋒・直線衝鋒至 (5, 3)', moveKind: 'charge' })?.variant).toBe('holy')

    const leap = resolveMoveVfx({ action: '野蠻飛躍（飛躍至 (6, 3)）', moveKind: 'leap' })
    expect(leap?.preset).toBe('leap_slam')
    expect(leap?.variant).toBe('heavy_earth')

    const windLeap = resolveMoveVfx({ action: '疾步（飛躍至 (5, 3)）', moveKind: 'leap' })
    expect(windLeap?.preset).toBe('leap_slam')
    expect(windLeap?.variant).toBe('wind_leap')

    expect(resolveMoveVfx({ action: '影步（瞬移至 (6, 3)）', isTeleport: true })?.preset).toBe('shadow_blink')
    expect(resolveMoveVfx({ action: '後躍射擊・後撤至 (1, 3)', moveKind: 'retreat' })?.preset).toBe('retreat_vault')
    expect(resolveMoveVfx({ action: '疾跑（移動力 +4）', moveKind: 'dash' })?.preset).toBe('dash_wind')

    const disengage = resolveMoveVfx({ action: '脫離（本回合移動不觸發借機攻擊）', moveKind: 'disengage' })
    expect(disengage?.preset).toBe('dash_wind')
    expect(disengage?.variant).toBe('feint')

    const wallSlam = resolveMoveVfx({ action: '推擠', moveKind: 'knockback', collided: true })
    expect(wallSlam?.preset).toBe('knockback_shove')
    expect(wallSlam?.variant).toBe('wall_slam')
  })

  it('maps signature melee, archery, warcry, guard, and miss actions to tailored presets', () => {
    const cases: { name: string; sfx: ReturnType<typeof sfxKindForElement>; elem?: string; dmg?: boolean; buff?: boolean; miss?: boolean; ranged?: boolean; preset: string }[] = [
      { name: '普通攻擊', sfx: 'slashing', elem: '斬擊', dmg: true, preset: 'melee_slash' },
      { name: '劍河', sfx: 'slashing', elem: '斬擊', dmg: true, ranged: true, preset: 'melee_slash' },
      { name: '重擊', sfx: 'slashing', elem: '斬擊', dmg: true, preset: 'melee_heavy_cleave' },
      { name: '泰坦之擊', sfx: 'slashing', elem: '斬擊', dmg: true, preset: 'melee_heavy_cleave' },
      { name: '旋風斬', sfx: 'slashing', elem: '斬擊', dmg: true, preset: 'melee_whirlwind' },
      { name: '橫掃', sfx: 'slashing', elem: '斬擊', dmg: true, preset: 'melee_whirlwind' },
      { name: '透甲槍', sfx: 'piercing', elem: '穿刺', dmg: true, preset: 'melee_thrust' },
      { name: '連環刺', sfx: 'piercing', elem: '穿刺', dmg: true, preset: 'melee_flurry' },
      { name: '獸爪', sfx: 'slashing', elem: '斬擊', dmg: true, preset: 'melee_flurry' },
      { name: '盾擊', sfx: 'bludgeoning', elem: '鈍擊', dmg: true, preset: 'melee_bludgeon' },
      { name: '地裂', sfx: 'bludgeoning', elem: '鈍擊', dmg: true, preset: 'melee_bludgeon' },
      { name: '暗殺', sfx: 'piercing', elem: '穿刺', dmg: true, preset: 'shadow_backstab' },
      { name: '偷襲', sfx: 'piercing', elem: '穿刺', dmg: true, preset: 'shadow_backstab' },
      { name: '瞄準射擊', sfx: 'piercing', elem: '穿刺', dmg: true, ranged: true, preset: 'ranged_arrow' },
      { name: '連射', sfx: 'piercing', elem: '穿刺', dmg: true, ranged: true, preset: 'ranged_arrow' },
      { name: '箭雨風暴', sfx: 'piercing', elem: '穿刺', dmg: true, ranged: true, preset: 'arrow_rain' },
      { name: '戰嚎', sfx: 'buff', dmg: false, buff: true, preset: 'martial_warcry' },
      { name: '狂暴', sfx: 'buff', dmg: false, buff: true, preset: 'martial_warcry' },
      { name: '防禦', sfx: 'buff', dmg: false, buff: true, preset: 'martial_guard' },
      { name: '普通攻擊', sfx: 'miss', dmg: false, miss: true, preset: 'martial_miss' },
    ]

    for (const c of cases) {
      const spec = resolveMartialVfx({
        action: c.name,
        sfxKind: c.sfx,
        element: c.elem,
        hasDamage: !!c.dmg,
        hasHeal: false,
        isBuff: !!c.buff,
        isMiss: !!c.miss,
        ranged: !!c.ranged,
        hitCount: 1,
      })
      expect(spec.preset, `action ${c.name} should map to ${c.preset}`).toBe(c.preset)
      expect(isMartialPreset(spec.preset)).toBe(true)
    }
  })

  it('covers 100% of non-spell abilities in abilities.json with valid martial presets', () => {
    const nonSpells = Object.values(abilities).filter((a) => a.kind !== 'spell')
    expect(nonSpells.length).toBeGreaterThanOrEqual(200)

    for (const a of nonSpells) {
      const firstElem = a.damage?.find((d) => d.type)?.type
      const hasDamage = !!a.damage?.length
      const spec = resolveMartialVfx({
        action: a.name,
        sfxKind: sfxKindForElement(firstElem, a.name),
        element: firstElem,
        hasDamage,
        hasHeal: !!a.heal,
        isBuff: !hasDamage,
        ranged: (a.range ?? 1) >= 2,
        hitCount: a.aoe ? 3 : 1,
      })
      expect(isMartialPreset(spec.preset), `${a.id} (${a.name}) -> ${spec.preset}`).toBe(true)
      expect(spec.durationMs).toBeGreaterThanOrEqual(350)
    }
  })

  it('builds and validates public/dev-martial-vfx-save.json', () => {
    for (const id of MARTIAL_VFX_ABILITIES) {
      expect(abilities[id], `ability ${id} should exist`).toBeDefined()
    }
    const savePath = resolve(process.cwd(), 'public/dev-martial-vfx-save.json')
    if (process.env.GEN_MARTIAL_SAVE === '1' || !existsSync(savePath)) {
      const payload = buildMartialVfxSave()
      writeFileSync(savePath, JSON.stringify(payload, null, 2) + '\n', 'utf8')
    }
    expect(existsSync(savePath)).toBe(true)
    const parsed = parseSaveFile(readFileSync(savePath, 'utf8'))
    const pc = parsed.state.party[0]!
    expect(pc.abilities.length).toBe(MARTIAL_VFX_ABILITIES.length)
    expect(parsed.state.combat?.status).toBe('ongoing')
    expect(parsed.state.combat?.combatants.filter((c) => c.side === 'enemy').length).toBe(5)
  })
})

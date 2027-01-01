import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { abilities } from '@/engine/data'
import { ensureCombatGrid, startCombat } from '@/engine/combat'
import { newGame } from '@/engine/state'
import { parseSaveFile } from '@/stores/saves'
import { sfxKindForElement } from '@/fx/combatSfx'
import { resolveSpellVfx } from '@/fx/spellVfxCatalog'
import { resolveSubclassVfx } from '@/fx/subclassVfxCatalog'

const MAGE_VFX_ABILITIES = [
  // 火焰系
  'fire_bolt',
  'burning_hands',
  'scorching_ray',
  'fireball',
  'meteor_swarm',
  // 寒冰系
  'ray_of_frost',
  'ice_knife',
  'cone_of_cold',
  'ice_storm',
  // 雷電與雷鳴系
  'shocking_grasp',
  'thunderwave',
  'lightning_bolt',
  'chain_lightning',
  // 奧術、時空與神話終極系
  'magic_missile',
  'shield',
  'misty_step',
  'disintegrate',
  'time_stop',
  'mythic_astral_cataclysm',
  // 聖光、劇毒、心靈與真言系
  'sunburst',
  'poison_spray',
  'synaptic_static',
  'power_word_kill',
]

function buildMageVfxSave() {
  const state = newGame({ name: '星穹大法師・艾琳', race: 'human', classId: 'wizard', seed: 202608 })
  const pc = state.party[0]!
  pc.level = 20
  pc.attrs = { str: 10, dex: 20, int: 20, fai: 16, cha: 16 }
  pc.maxHp = 500
  pc.hp = 500
  pc.abilities = [...MAGE_VFX_ABILITIES]
  pc.slotsUsed = []
  state.money_cc = 50000
  state.location = 'dawnlight'

  // 開啟一場 5 台工會試煉魔像的實戰靶場，直接排好陣型方便試放所有單體／直線／扇形／範圍／連鎖法術！
  const combat = startCombat(state, [['guild_golem', 5]])
  combat.status = 'ongoing'
  combat.phase = 'active'
  combat.round = 1
  combat.timeline = []
  const grid = ensureCombatGrid(combat)

  // 清空靶場中軸障礙物，確保視線與彈道 100% 暢通無阻
  for (let y = 1; y <= 5; y++) {
    for (let x = 1; x <= 10; x++) {
      grid.tiles[y * grid.width + x] = 'open'
    }
  }

  const pcUnit = combat.combatants.find((c) => c.id === pc.id)!
  pcUnit.pos = { x: 2, y: 3 }
  pcUnit.facing = 'E'
  pcUnit.maxHp = 500
  pcUnit.hp = 500
  pcUnit.statuses = []
  delete pcUnit.vitalState
  delete pcUnit.grievousWound
  pcUnit.abilities = [...MAGE_VFX_ABILITIES]
  pcUnit.ap = Math.max(pcUnit.apMax, 12)
  pcUnit.apMax = Math.max(pcUnit.apMax, 12)
  pcUnit.slotsUsed = []
  pcUnit.usesPerRest = {}

  const golemPositions: { x: number; y: number; name: string }[] = [
    { x: 4, y: 3, name: '試煉魔像・前衛' },
    { x: 7, y: 3, name: '試煉魔像・中樞' },
    { x: 8, y: 2, name: '試煉魔像・左翼' },
    { x: 8, y: 4, name: '試煉魔像・右翼' },
    { x: 9, y: 3, name: '試煉魔像・後陣' },
  ]
  const foes = combat.combatants.filter((c) => c.side === 'enemy')
  foes.forEach((f, idx) => {
    const slot = golemPositions[idx]
    if (slot) {
      f.pos = { x: slot.x, y: slot.y }
      f.name = slot.name
    }
    f.facing = 'W'
    f.maxHp = 600
    f.hp = 600
    f.statuses = []
    delete f.vitalState
  })

  // 確保開局第一動就是大法師主角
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

describe('Spell VFX Catalog & Mage Test Save', () => {
  it('maps every wizard spell to a dedicated visual preset', () => {
    const wizardAbilities = Object.values(abilities).filter((a) => a.classes.includes('wizard'))
    expect(wizardAbilities.length).toBeGreaterThanOrEqual(40)

    for (const a of wizardAbilities) {
      const firstElem = a.damage?.find((d) => d.type)?.type
      const isTp = a.move?.kind === 'teleport'
      const hasDamage = !!a.damage?.length
      const spec = resolveSubclassVfx({ action: a.name, abilityId: a.id }) ?? resolveSpellVfx({
        action: a.name,
        sfxKind: sfxKindForElement(firstElem, a.name),
        element: firstElem,
        hasDamage,
        hasHeal: !!a.heal,
        isBuff: !hasDamage && !isTp,
        isTeleport: isTp,
        hitCount: a.aoe ? 3 : 1,
      })
      expect(spec, `wizard spell ${a.id} (${a.name}) should have VFX preset`).not.toBeNull()
    }
  })

  it('does not hijack pure physical melee actions', () => {
    for (const name of ['普通攻擊', '重擊', '斬擊', '防禦', '疾跑']) {
      const spec = resolveSpellVfx({
        action: name,
        sfxKind: name === '防禦' || name === '疾跑' ? 'buff' : 'slashing',
        hasDamage: name !== '防禦' && name !== '疾跑',
        hasHeal: false,
        isBuff: name === '防禦' || name === '疾跑',
        hitCount: 1,
      })
      expect(spec, `${name} should stay on physical/standard FX`).toBeNull()
    }
  })

  it('builds and validates public/dev-mage-vfx-save.json', () => {
    const savePath = resolve(process.cwd(), 'public/dev-mage-vfx-save.json')
    if (process.env.GEN_MAGE_SAVE === '1' || !existsSync(savePath)) {
      const payload = buildMageVfxSave()
      writeFileSync(savePath, JSON.stringify(payload, null, 2) + '\n', 'utf8')
    }
    expect(existsSync(savePath)).toBe(true)
    const parsed = parseSaveFile(readFileSync(savePath, 'utf8'))
    const pc = parsed.state.party[0]!
    expect(pc.class).toBe('wizard')
    expect(pc.abilities.length).toBeGreaterThanOrEqual(20)
    expect(parsed.state.combat?.status).toBe('ongoing')
    expect(parsed.state.combat?.combatants.filter((c) => c.side === 'enemy').length).toBe(5)
  })
})

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import TabletopTopHud from '@/components/tabletop/TabletopTopHud.vue'
import { createCombatShowcaseSave, createDawnlightSandboxSave } from '@/engine/demoSave'
import { className } from '@/engine/data'
import { useGame } from '@/stores/game'

describe('TabletopTopHud 隊伍成員名牌列', () => {
  let mounted: VueWrapper | null = null

  beforeEach(() => {
    setActivePinia(createPinia())
  })

  afterEach(() => {
    mounted?.unmount()
    mounted = null
  })

  it('只顯示目前在隊伍中的成員，不把地圖 NPC 塞進名牌列', () => {
    const game = useGame()
    const sandbox = createDawnlightSandboxSave()
    game.state = sandbox

    // 確認地圖上確實有很多 NPC，但名牌列只該出現隊伍裡的人
    expect(game.here.length).toBeGreaterThan(0)
    const npcNames = new Set(game.here.map((p) => p.rec.name))
    const partyNames = sandbox.party.map((m) => m.name)

    mounted = mount(TabletopTopHud, {
      props: { crime: null, eventCount: 0, blockingEvent: false },
      global: { stubs: { Avatar: true, GameIcon: true } },
    })

    const plates = mounted.findAll('.party-stack .nameplate')
    expect(plates).toHaveLength(sandbox.party.length)
    expect(plates.map((p) => p.find('.plate-name').text())).toEqual(partyNames)

    for (const p of plates) {
      const name = p.find('.plate-name').text()
      if (!partyNames.includes(name)) {
        expect(npcNames.has(name)).toBe(false)
      }
    }

    const pc = sandbox.party[0]!
    expect(plates[0]!.classes()).toContain('self')
    expect(plates[0]!.find('.plate-lv').text()).toBe(`Lv.${pc.level}`)
    expect(plates[0]!.find('.plate-hp').text()).toBe(`${pc.hp}/${pc.maxHp}`)
    expect(plates[0]!.find('.plate-role').text()).toBe('你')

    // 底部「此區人物」計數入口仍保留
    expect(mounted.find('.presence-foot').text()).toContain(`共 ${game.here.length} 人`)
  })

  it('多人隊伍顯示每位成員的頭像、名字、等級、職業、生命值、暫離與升級標記，點擊會發出 openMember', async () => {
    const game = useGame()
    const save = createCombatShowcaseSave()
    save.combat = undefined
    const [pc, ally1, ally2] = save.party
    expect(save.party.length).toBeGreaterThanOrEqual(3)

    // 設低血量、臨時生命、可升級與暫離狀態來驗證摘要呈現
    ally1!.hp = Math.max(1, Math.floor(ally1!.maxHp * 0.25))
    ally1!.tempHp = 6
    ally1!.attrPoints = 1
    ally2!.status = [...ally2!.status, 'away']

    game.state = save
    mounted = mount(TabletopTopHud, {
      props: { crime: null, eventCount: 1, blockingEvent: false },
      global: { stubs: { Avatar: true, GameIcon: true } },
    })

    const plates = mounted.findAll('.party-stack .nameplate')
    expect(plates).toHaveLength(save.party.length)

    // 主角
    expect(plates[0]!.find('.plate-name').text()).toBe(pc!.name)
    expect(plates[0]!.find('.plate-lv').text()).toBe(`Lv.${pc!.level}`)
    expect(plates[0]!.find('.plate-role').text()).toBe('你')
    expect(plates[0]!.find('.mini-bar.hp i').attributes('style')).toContain('width:')
    expect(plates[0]!.find('.mini-bar.stamina i').attributes('style')).toContain('width:')

    // 隊友 1：低血量 + 臨時生命 + 可升級
    expect(plates[1]!.find('.plate-name').text()).toBe(ally1!.name)
    expect(plates[1]!.find('.plate-lv').text()).toBe(`Lv.${ally1!.level}`)
    expect(plates[1]!.find('.plate-role').text()).toBe(className(ally1!.class))
    expect(plates[1]!.find('.plate-hp').text()).toBe(`${ally1!.hp}/${ally1!.maxHp}+6`)
    expect(plates[1]!.classes()).toContain('low')
    expect(plates[1]!.find('.plate-up').exists()).toBe(true)

    // 隊友 2：暫離
    expect(plates[2]!.classes()).toContain('away')
    expect(plates[2]!.find('.plate-role').text()).toBe('暫離')

    // 點擊不同成員會發出對應 memberId
    await plates[1]!.trigger('click')
    await plates[0]!.trigger('click')
    expect(mounted.emitted('openMember')).toEqual([[ally1!.id], [pc!.id]])
  })
})

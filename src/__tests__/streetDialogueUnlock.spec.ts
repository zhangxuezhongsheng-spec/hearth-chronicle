// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import TabletopNpcDialogue from '@/components/tabletop/TabletopNpcDialogue.vue'
import { useGame } from '@/stores/game'

const rootDir = resolve(__dirname, '../..')

function readSrc(rel: string): string {
  return readFileSync(resolve(rootDir, rel), 'utf8').replace(/\r\n/g, '\n')
}

describe('2.5D post-dialogue unlock regression', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('immediately clears an orphaned dialogueNpcId when TabletopNpcDialogue mounts without targetNpc', () => {
    const game = useGame()
    game.start('測試旅人', 'human', 'fighter', undefined, { birthplace: 'dawnlight' })
    expect(game.state).toBeTruthy()

    game.openNpcDialogue('__missing_npc_id__')
    expect(game.dialogueNpcId).toBe('__missing_npc_id__')

    const wrapper = mount(TabletopNpcDialogue)
    expect(game.dialogueNpcId).toBeNull()
    expect(game.focusedNpcId).toBeNull()
    wrapper.unmount()
  })

  it('closeDebate clears any lingering dialogueNpcId', () => {
    const game = useGame()
    game.start('測試旅人', 'human', 'fighter', undefined, { birthplace: 'dawnlight' })
    game.openNpcDialogue('some_npc_id')
    expect(game.dialogueNpcId).toBe('some_npc_id')

    game.closeDebate()
    expect(game.dialogueNpcId).toBeNull()
    expect(game.focusedNpcId).toBeNull()
  })

  it('maintains dialogue layering, scroll bounds, cleanup, and 2.5D auto-dismiss contracts', () => {
    const dlg = readSrc('src/components/tabletop/TabletopNpcDialogue.vue')
    expect(dlg).toContain('if (id && !npc) game.closeNpcDialogue()')
    expect(dlg).toContain('{ immediate: true }')
    expect(dlg).toMatch(/\.dlg-paper\s*\{[^}]*overflow-y:\s*auto/s)

    const stage = readSrc('src/components/tabletop/TabletopStage.vue')
    expect(stage).toContain("'has-dialogue': !!game.dialogueNpcId")
    expect(stage).toMatch(/\.table-center\.has-dialogue\s*\{\s*z-index:\s*21;/s)
    expect(stage).toContain('stopTomeResize?.()')

    const people = readSrc('src/components/PeoplePanel.vue')
    expect(people).toContain('onBeforeUnmount')
    expect(people).toContain('game.closeNpcDialogue(false)')

    const mobile = readSrc('src/components/mobile/MobileGame.vue')
    expect(mobile).toMatch(/watch\(sheet,\s*\(next,\s*prev\)\s*=>\s*\{[\s\S]*prev === 'here' && next !== 'here'[\s\S]*closeNpcDialogue\(false\)/)

    const streetVue = readSrc('src/components/tabletop/VillageStreet.vue')
    expect(streetVue).toContain('const canDismissDialogue = () =>')
    expect(streetVue).toContain('if (!enabled() && canDismissDialogue()) game.closeNpcDialogue(false)')
    expect(streetVue).toContain('if (game.dialogueNpcId) game.closeNpcDialogue(false)')
    expect(streetVue).toContain('canDismissDialogue,')
    expect(streetVue).toContain('onDismissDialogue: () => game.closeNpcDialogue(false)')

    const streetJs = readSrc('src/components/tabletop/villageScene.js')
    expect(streetJs).toContain('canDismissDialogue,onDismissDialogue')
    expect(streetJs).toContain('canDismissDialogue?.()&&/^(Key[WASD]|Arrow(Up|Left|Right|Down))$/.test(e.code)')
    expect(streetJs).toContain('onDismissDialogue?.()')
  })
})

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('營房長休教程入口提示', () => {
  it.each([
    ['src/components/RestPanel.vue', "place === 'barracks'", "'tutorial-rest': !blocked"],
    ['src/components/tabletop/TabletopDmScreen.vue', "restPlace === 'barracks'", "'tutorial-rest': restPlace === 'barracks' && !longDisabled"],
    ['src/components/tabletop/TabletopStage.vue', "campPlace === 'barracks'", "'tutorial-rest': !inCampMap && campPlace === 'barracks' && !campBlockedReason"],
  ])('%s 有條件高亮並提供可讀提示', (path, place, condition) => {
    const source = readFileSync(resolve(process.cwd(), path), 'utf8')
    expect(source).toContain(place)
    expect(source).toContain(condition)
    expect(source).toContain('aria-label')
    expect(source).toContain('教學：開始營房長休，進入營地')
    expect(source).toContain('outline: 3px solid')
  })
})

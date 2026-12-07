import { describe, expect, it } from 'vitest'
import { gainXp, learnAbility, xpToNext } from '@/engine/character'
import { combatClasses } from '@/engine/data'
import { pcOf } from '@/engine/party'
import { newGame, withRng } from '@/engine/state'

/** 從 1 級升到 30 級、每次選第一個，記下每次升級有幾個選項（僅前 10 級給基礎技能，11～30 級升級不再給技能） */
function choicesPerLevel(classId: string): number[] {
  const state = newGame({ name: '艾倫', race: 'human', classId, seed: 7 })
  const pc = pcOf(state)
  const out: number[] = []
  while (pc.level < 30) {
    withRng(state, (rng) => gainXp(pc, xpToNext(pc.level) - pc.xp, rng))
    const choices = pc.pendingAbilityChoices?.shift() ?? []
    out.push(choices.length)
    if (choices[0]) learnAbility(pc, choices[0])
  }
  return out
}

describe('level-up ability choices', () => {
  // 每個職業在 2～10 級每次升級都有基礎技能三選一，11～30 級升級不再送技能
  for (const id of Object.keys(combatClasses)) {
    it(`${combatClasses[id]!.name} has three base options at levels 2-10 and none at 11-30`, () => {
      expect(choicesPerLevel(id)).toEqual([...Array(9).fill(3), ...Array(20).fill(0)])
    })
  }
})

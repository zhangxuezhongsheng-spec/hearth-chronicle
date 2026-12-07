import { describe, expect, it } from 'vitest'
import { prepareAction, resolveAction, sanitizeJudgment } from '@/engine/actions'
import { applyEffects } from '@/engine/effects'
import { currentArea, enterLocation, standOn } from '@/engine/grid'
import { generateNpc, npcRecord } from '@/engine/npcs'
import { longRest } from '@/engine/rest'
import { newGame, withRng } from '@/engine/state'

function setup() {
  const state = newGame({ name: '測試', race: 'human', classId: 'fighter', seed: 5 })
  enterLocation(state)
  standOn(state, 'inn')
  longRest(state, 'inn')
  return state
}

function guest(state: ReturnType<typeof setup>) {
  const rec = withRng(state, (rng) => generateNpc(state, rng, { haunts: [{ location: state.location, zone: 'town', weight: 1 }] }))
  rec.at = { area: currentArea(state).key, x: state.position!.x, y: state.position!.y, until: state.time.day }
  return rec
}

describe('認識在場旅客', () => {
  it('規則判定只使用已在場人物，不改寫人物或增加人口', () => {
    const s = setup()
    const rec = guest(s)
    const before = JSON.stringify(rec)
    const ids = Object.keys(s.npcs!).sort()
    prepareAction(s, { kind: 'rest_talk', target: 'guests', text: '聊天' })
    s.pendingAction!.natural = 20
    const report = resolveAction(s, null)
    expect(s.relationships?.[rec.id]).toBeDefined()
    expect(report.others?.some((r) => r.id === rec.id)).toBe(true)
    expect(Object.keys(s.npcs!).sort()).toEqual(ids)
    expect(JSON.stringify(rec)).toBe(before)
  })

  it('AI 虛構角色被忽略，選擇真實在場者並丟棄虛構敘事', () => {
    const s = setup()
    const rec = guest(s)
    const p = prepareAction(s, { kind: 'rest_talk', target: 'guests', text: '聊天' })
    const j = sanitizeJudgment(s, p, { degree: 'success', summary: '遇到虛構人物', narrative: '虛構人物', effects: [{ type: 'meet', npc: { name: '虛構人物' }, affinity: 4 }] })
    expect(j.effects).toMatchObject([{ type: 'meet', npc: { id: rec.id } }])
    expect(j.summary).toBeUndefined()
    expect(j.narrative).toBeUndefined()
    resolveAction(s, j)
    expect(s.relationships?.[rec.id]).toBeDefined()
    expect(Object.values(s.npcs!).some((n) => n.name === '虛構人物')).toBe(false)
  })

  it('沒有在場陌生客人時不造人、不假稱認識', () => {
    const s = setup()
    const before = Object.keys(s.npcs ?? {}).sort()
    const p = prepareAction(s, { kind: 'rest_talk', target: 'guests', text: '聊天' })
    const j = sanitizeJudgment(s, p, { degree: 'success', summary: '認識虛構人物', effects: [{ type: 'meet', npc: { name: '虛構人物' } }] })
    expect(j.effects).toEqual([])
    const report = resolveAction(s, j)
    expect(report.outcome.summary).not.toContain('虛構人物')
    expect(Object.keys(s.npcs ?? {}).sort()).toEqual(before)
    prepareAction(s, { kind: 'rest_talk', target: 'guests', text: '聊天' })
    s.pendingAction!.natural = 20
    const ruleReport = resolveAction(s, null)
    expect(ruleReport.outcome.summary).toContain('沒有可以新認識的客人')
    expect(Object.keys(s.npcs ?? {}).sort()).toEqual(before)
  })

  it('meet 不覆寫現有角色的站點，固定角色也保護', () => {
    const s = setup()
    const rec = guest(s)
    const p = prepareAction(s, { kind: 'rest_talk', target: 'guests', text: '聊天' })
    const j = sanitizeJudgment(s, p, { degree: 'success', effects: [] })
    const report = resolveAction(s, j)
    const named = npcRecord(s, 'npc_lina')!
    const originalSpot = named.spot
    applyEffects(s, report, [{ type: 'meet', npc: { id: rec.id }, spot: 'inn' }, { type: 'meet', npc: { id: named.id }, spot: 'inn' }])
    expect(rec.spot).toBeUndefined()
    expect(named.spot).toBe(originalSpot)
  })
})

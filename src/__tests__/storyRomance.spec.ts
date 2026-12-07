import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { campLogActive, canPlayerConfess, isLover, noteCampEvent, syncCampLogMilestones } from '@/engine/campEvents'
import { canMarry } from '@/engine/marriage'
import { npcRecord } from '@/engine/npcs'
import { joinParty } from '@/engine/party'
import { ensureRelationship, setAffinity } from '@/engine/social'
import { newGame } from '@/engine/state'
import {
  hasStoryConfession,
  promoteNpcToLover,
  pruneStoryConfessionCampLogs,
  romanceCheckCandidates,
  STORY_CONFESSION_NPC_IDS,
  STORY_ROMANCE_FLAGS,
  syncStoryLoversFromFlags,
} from '@/engine/storyRomance'
import { buildRomanceCheckPrompt, parseRomanceCheckResponse } from '@/narrator/romanceJudge'
import type { Report } from '@/engine/types'

function makeTestState() {
  const state = newGame({ name: '林恩', race: 'human', classId: 'fighter', birthplace: 'soriel', seed: 20261207 })
  state.time = { day: 5, hour: 20, minute: 0 }
  return state
}

describe('Story built-in confession exclusions & relationship lover promotion', () => {
  it('covers every *_lover / *_lovers story flag in data/rules/stories.json', () => {
    const raw = readFileSync(resolve(process.cwd(), 'data/rules/stories.json'), 'utf8')
    const matches = [...new Set((raw.match(/"([a-z0-9_]+_lovers?)"/g) ?? []).map((m) => m.slice(1, -1)))]
    expect(matches.length).toBeGreaterThanOrEqual(65)
    for (const flag of matches) {
      expect(STORY_ROMANCE_FLAGS[flag], `Missing story lover flag mapping for ${flag}`).toBeTruthy()
      expect(STORY_ROMANCE_FLAGS[flag]!.length).toBeGreaterThan(0)
    }
    expect(STORY_CONFESSION_NPC_IDS.size).toBe(72)
    expect(hasStoryConfession('npc_amber')).toBe(true)
    expect(hasStoryConfession('npc_lilian')).toBe(true)
    expect(hasStoryConfession('npc_isadora')).toBe(true)
    expect(hasStoryConfession('npc_aurelia')).toBe(true)
    expect(hasStoryConfession('npc_gwendolyn')).toBe(true)
    // 普通夥伴沒有劇情表白，應繼續透過長休高好感觸發表白
    expect(hasStoryConfession('npc_selene')).toBe(false)
    expect(hasStoryConfession('npc_lina')).toBe(false)
  })

  it('prevents story-confession NPCs from entering camp confession log and prunes legacy entries while keeping normal partners intact', () => {
    const state = makeTestState()

    const amber = npcRecord(state, 'npc_amber')!
    joinParty(state, amber, 'voluntary')
    ensureRelationship(state, amber)
    setAffinity(state, 'npc_amber', 92)

    const selene = npcRecord(state, 'npc_selene')!
    joinParty(state, selene, 'voluntary')
    ensureRelationship(state, selene)
    setAffinity(state, 'npc_selene', 85)

    // 模擬老存檔中已經誤記的琥珀長休表白條目
    noteCampEvent(state, {
      kind: 'confession',
      npcId: 'npc_amber',
      npcName: '琥珀',
      title: '琥珀鼓起勇氣向你表白',
      summary: '老存檔遺留的誤記高好感表白',
    })
    expect(campLogActive(state).some((e) => e.kind === 'confession' && e.npcId === 'npc_amber')).toBe(true)

    syncCampLogMilestones(state)

    const active = campLogActive(state)
    // 琥珀的誤記長休表白已被刪除且不會重新寫入；白天通用告白按鈕也關閉（留給個人劇情）
    expect(active.some((e) => e.kind === 'confession' && e.npcId === 'npc_amber')).toBe(false)
    expect(canPlayerConfess(state, 'npc_amber')).toBe(false)

    // 普通正式夥伴瑟琳（85 好感）依舊正常觸發長休表白與通用告白
    expect(active.some((e) => e.kind === 'confession' && e.npcId === 'npc_selene')).toBe(true)
    expect(canPlayerConfess(state, 'npc_selene')).toBe(true)

    // 確認重複呼叫 prune 不會誤刪普通夥伴的長休表白
    expect(pruneStoryConfessionCampLogs(state)).toBe(0)
    expect(campLogActive(state).some((e) => e.kind === 'confession' && e.npcId === 'npc_selene')).toBe(true)
  })

  it('promotes story-confession NPCs to lover when their story flags are set (both in-party and off-party)', () => {
    const state = makeTestState()
    const amber = npcRecord(state, 'npc_amber')!
    joinParty(state, amber, 'hired')
    ensureRelationship(state, amber)
    setAffinity(state, 'npc_amber', 88)

    // 模擬完成琥珀劇情結局（在隊）與安納塔西亞劇情結局（不在隊）
    state.flags.amb_lover = true
    state.flags.ana_lover = true

    const promoted = syncStoryLoversFromFlags(state)
    expect(promoted.map((p) => p.id).sort()).toEqual(['npc_amber', 'npc_anastasia'])

    expect(isLover(state, 'npc_amber')).toBe(true)
    expect(state.relationships?.npc_amber?.romance).toBe('lover')
    expect(state.relationships?.npc_amber?.toPlayer).toContain('戀人')
    expect(state.party.find((m) => m.id === 'npc_amber')?.bond).toBe('voluntary')
    expect(canMarry(state, 'npc_amber').ok).toBe(true)

    expect(isLover(state, 'npc_anastasia')).toBe(true)
    expect(state.relationships?.npc_anastasia?.romance).toBe('lover')
    expect(state.relationships?.npc_anastasia?.toPlayer).toContain('戀人')
  })

  it('detects confession narratives for AI romance check, parses AI response safely, and upgrades relationship to lover', () => {
    const state = makeTestState()
    const amber = npcRecord(state, 'npc_amber')!
    joinParty(state, amber, 'voluntary')
    ensureRelationship(state, amber)
    setAffinity(state, 'npc_amber', 86)

    const now = { ...state.time }
    const storyReport: Report = {
      schema_version: '0.1',
      report_id: 'r-story-confess',
      kind: 'event',
      time: { start: now, end: now },
      location: { at: state.location },
      party: [],
      story: { id: 'amb_fastest', title: '最快的精靈', node: 'after', status: 'completed' },
      outcome: { result: 'success', summary: '天亮時在屋頂上，琥珀停下了腳步。' },
      changes: { affinity: [{ npc: 'npc_amber', delta: 25, after: 86, reason: '讓她不用再跑' }] },
    }

    const romanticNarrative = '晨光灑在屋頂瓦片上，琥珀紅著臉緊緊握住你的手：「我不想再一個人跑下去了，你願意當我的戀人嗎？」你笑著答應了她，兩人正式在一起。'
    const cands = romanceCheckCandidates(state, storyReport, romanticNarrative)
    expect(cands).toContain('npc_amber')

    const prompt = buildRomanceCheckPrompt(state, storyReport, romanticNarrative, cands)
    expect(prompt.user).toContain('npc_amber')
    expect(prompt.user).toContain(romanticNarrative)

    const aiReply = '<think>雙方明確表白並答應在一起</think>\n```json\n{"lovers":[{"id":"npc_amber","to_player":"停下腳步並與你攜手相伴的戀人","reason":"在屋頂表白並答應在一起"},{"id":"npc_fake","to_player":"捏造角色"}]}\n```'
    const parsed = parseRomanceCheckResponse(aiReply, cands)
    expect(parsed).toHaveLength(1)
    expect(parsed[0]!.id).toBe('npc_amber')

    const res = promoteNpcToLover(state, parsed[0]!.id, {
      toPlayer: parsed[0]!.toPlayer,
      reason: parsed[0]!.reason,
      source: 'ai',
    })
    expect(res.changed).toBe(true)
    expect(isLover(state, 'npc_amber')).toBe(true)
    expect(state.relationships?.npc_amber?.toPlayer).toBe('停下腳步並與你攜手相伴的戀人')

    // 已經成為戀人後，再次出現相關文字不會重複進入候選名單
    expect(romanceCheckCandidates(state, storyReport, romanticNarrative)).toEqual([])
  })

  it('does not trigger AI romance check for ordinary combat or non-romantic reports', () => {
    const state = makeTestState()
    const selene = npcRecord(state, 'npc_selene')!
    joinParty(state, selene, 'voluntary')
    ensureRelationship(state, selene)

    const now = { ...state.time }
    const combatReport: Report = {
      schema_version: '0.1',
      report_id: 'r-combat-1',
      kind: 'combat',
      time: { start: now, end: now },
      location: { at: state.location },
      party: [],
      outcome: { result: 'victory', summary: '擊敗了兩名哥布林斥候。' },
      changes: {},
    }
    expect(romanceCheckCandidates(state, combatReport, '瑟琳舉起長劍砍倒了哥布林，兩人擊掌慶祝勝利。')).toEqual([])
  })
})

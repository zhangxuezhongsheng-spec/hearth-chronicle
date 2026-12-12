import { describe, expect, it } from 'vitest'
import { newGame } from '@/engine/state'
import { enterLocation } from '@/engine/grid'
import {
  ASSEMBLY_ADDRESS_BASE_DC,
  ASSEMBLY_BRAWL_ENEMY_ID,
  afterDeprivedAssemblyBrawl,
  deprivedAssemblyAddressed,
  initDeprivedPrologue,
  judgeDeprivedAssemblyAddress,
  startDeprivedAssemblyBrawl,
} from '@/engine/deprivedPrologue'
import { ASSEMBLY_SPEECH_BEATS, evaluateAssemblyAddressFallback, parseAssemblyAddressJson } from '@/engine/leiaAssemblyChat'
import { hasFlag } from '@/engine/storyFlags'
import { enemies } from '@/engine/data'
import type { Report } from '@/engine/types'

function freshState(seed = 4242) {
  const state = newGame({ name: '無名者', race: 'human', classId: 'fighter', birthplace: 'dawnlight', origin: 'deprived', seed })
  enterLocation(state)
  initDeprivedPrologue(state)
  state.pendingCutscene = null
  return state
}

function fakeReport(result: Report['outcome']['result']): Report {
  return { outcome: { result, summary: '' } } as unknown as Report
}

describe('slave assembly: Leia scolding speech, roll for addressing her, brawl fallback', () => {
  it('plays a long scolding speech with narration before she singles out the player', () => {
    expect(ASSEMBLY_SPEECH_BEATS.length).toBeGreaterThanOrEqual(6)
    const text = ASSEMBLY_SPEECH_BEATS.map((b) => b.text).join('\n')
    // 骂奴隶的主旨：苦力、账、眼泪不值钱
    expect(text).toContain('幹活')
    expect(text).toContain('眼淚')
    // 至少三帧旁白，且最后一帧是蕾娅点名问名字
    expect(ASSEMBLY_SPEECH_BEATS.filter((b) => b.role === 'narrator').length).toBeGreaterThanOrEqual(3)
    const last = ASSEMBLY_SPEECH_BEATS.at(-1)!
    expect(last.role).toBe('leia')
    expect(last.text).toContain('名字')
    expect(ASSEMBLY_SPEECH_BEATS[0]!.role).toBe('narrator')
  })

  it('adjusts the address DC by how the player answers', () => {
    const humble = evaluateAssemblyAddressFallback('我叫阿瑟，原本是河谷镇的鐵匠，被債主賣過來的，不敢有別的心思。')
    const rude = evaluateAssemblyAddressFallback('憑你也配問我的名字？不過是個看門的百夫長。')
    const insult = evaluateAssemblyAddressFallback('賤人，閉嘴，再問一句我撕了你的嘴。')

    expect(humble.dcDelta).toBeLessThan(0)
    expect(rude.dcDelta).toBeGreaterThan(0)
    expect(insult.dcDelta).toBeGreaterThanOrEqual(4)
    // 最難的挑釁仍落在 DC 上限內
    expect(insult.dcDelta).toBeLessThanOrEqual(5)
    for (const ev of [humble, rude, insult]) {
      expect(ASSEMBLY_ADDRESS_BASE_DC + ev.dcDelta).toBeGreaterThanOrEqual(9)
      expect(ev.replies.cold).toContain('蕾婭')
      expect(ev.replies.hostile.length).toBeGreaterThan(10)
    }
  })

  it('parses AI judge JSON and falls back on broken output', () => {
    const parsed = parseAssemblyAddressJson('{"dcDelta": 4, "rationale": "当面挑衅", "coldReply": "冷", "snubReply": "辱", "hostileReply": "打"}', '挑釁')
    expect(parsed.source).toBe('ai')
    expect(parsed.dcDelta).toBe(4)
    expect(parsed.replies.hostile).toBe('打')

    const broken = parseAssemblyAddressJson('not json at all', '我叫阿瑟，被賣來的')
    expect(broken.source).toBe('fallback')
    expect(broken.dcDelta).toBeLessThan(0)
  })

  it('rolls a charisma check and reports the outcome into the adventure log', () => {
    const state = freshState(77)
    const before = state.reports.length
    const roll = judgeDeprivedAssemblyAddress(state, '我叫無名者，被抓來的，只求一口飯。', -2)

    expect(roll.dc).toBe(ASSEMBLY_ADDRESS_BASE_DC - 2)
    expect(roll.natural).toBeGreaterThanOrEqual(1)
    expect(roll.natural).toBeLessThanOrEqual(20)
    expect(roll.total).toBe(roll.natural + roll.modifier)
    expect(['cold', 'snub', 'hostile']).toContain(roll.tone)
    expect(roll.report.check?.skill).toBe('persuade')
    expect(roll.report.check?.dc).toBe(roll.dc)
    expect(state.reports.length).toBe(before + 1)
    expect(deprivedAssemblyAddressed(state)).toBe(true)
    expect(state.flags['story:deprived_assembly_tone']).toBe(roll.tone)
  })

  it('fumble or over-provocation turns the scolding into a guard brawl, then hands the scene back', () => {
    // 自然 1 大失敗必定動手：連續擲到 hostile 就開打，這裡直接驗證 hostile 分支的戰鬥入口
    const state = freshState(314)
    const hostile = (() => {
      for (let i = 0; i < 40; i++) {
        const roll = judgeDeprivedAssemblyAddress(state, '賤人，你算什麼東西。', 5)
        if (roll.tone === 'hostile') return roll
      }
      return null
    })()
    expect(hostile).not.toBeNull()
    expect(hostile!.attacked).toBe(true)
    expect(hasFlag(state, 'deprived_assembly_attacked')).toBe(true)

    const combat = startDeprivedAssemblyBrawl(state)
    expect(state.combat).toBe(combat)
    expect(combat.scriptedDefeat).toBe(true)
    const foes = combat.combatants.filter((c) => c.side === 'enemy')
    expect(foes).toHaveLength(2)
    expect(foes[0]!.defId).toBe(ASSEMBLY_BRAWL_ENEMY_ID)
    expect(enemies[ASSEMBLY_BRAWL_ENEMY_ID]?.name).toBe('灰石堡士兵')
    expect(state.pendingCutscene).toBeFalsy()
    expect(hasFlag(state, 'deprived_assembly_brawl')).toBe(true)

    const back = afterDeprivedAssemblyBrawl(state, fakeReport('defeat'))
    expect(back).toBe(true)
    expect(state.pendingCutscene).toBe('deprived_assembly')
    expect(hasFlag(state, 'deprived_assembly_brawl_done')).toBe(true)
    expect(hasFlag(state, 'deprived_assembly_brawl_won')).toBe(false)
    expect(hasFlag(state, 'deprived_assembly_brawl')).toBe(false)

    // 只接一次：重複呼叫不會再搶鏡頭
    state.pendingCutscene = null
    expect(afterDeprivedAssemblyBrawl(state, fakeReport('defeat'))).toBe(false)
  })
})

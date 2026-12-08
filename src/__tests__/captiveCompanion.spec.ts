import { describe, expect, it } from 'vitest'
import { currentArea, enterLocation } from '@/engine/grid'
import { initDeprivedPrologue } from '@/engine/deprivedPrologue'
import {
  ENSLAVE_CAPTIVE_AFFINITY_DROP,
  LEIA_CAPTIVE_CG,
  PERSUADE_CAPTIVE_MIN_AFFINITY,
  RECRUIT_CAPTIVE_BASE_DC,
  VIOLATE_CAPTIVE_AFFINITY_DROP,
  enslaveAbductedCompanion,
  persuadeAbductedCompanion,
  recruitDefeatedCaptive,
  resolveCaptive,
  violateAbductedCompanion,
} from '@/engine/captives'
import { isNoncombatant, isEnslaved } from '@/engine/party'
import { clearPartyHostility, isHostile } from '@/engine/population'
import { npcRecord } from '@/engine/npcs'
import { setupFor } from '@/engine/companions'
import { newGame } from '@/engine/state'

function capturedLeia(seed: number) {
  const state = newGame({ name: '無名者', race: 'human', classId: 'fighter', birthplace: 'dawnlight', origin: 'deprived', seed })
  enterLocation(state)
  initDeprivedPrologue(state)
  state.captives = { npcs: ['npc_leia'], aggressor: 'npc', location: state.location, area: currentArea(state).key, day: state.time.day }
  const abductReport = resolveCaptive(state, 'npc_leia', 'abduct')
  return { state, abductReport }
}

describe('灰石堡隨隊俘虜互動', () => {
  it('綁走蕾婭時會將蕾婭受縛 CG 附帶寫入冒險日誌', () => {
    const { state, abductReport } = capturedLeia(99)
    expect(state.party.find((m) => m.id === 'npc_leia')?.bond).toBe('captive')
    expect(abductReport.cg).toEqual([LEIA_CAPTIVE_CG])
  })

  it('可對隨隊俘虜進行 AI 自由行動判定', () => {
    const { state } = capturedLeia(99)
    expect(state.party.find((m) => m.id === 'npc_leia')?.bond).toBe('captive')
    expect(() => setupFor(state, 'free', 'npc_leia')).not.toThrow()
  })

  it('說服加入隊伍要求好感度至少為 0，達標且檢定成功時轉為自願隊友並可參戰', () => {
    const { state: lowAffState } = capturedLeia(99)
    const initialAff = lowAffState.party.find((m) => m.id === 'npc_leia')?.affinity ?? 0
    expect(initialAff).toBeLessThan(PERSUADE_CAPTIVE_MIN_AFFINITY)
    expect(() => persuadeAbductedCompanion(lowAffState, 'npc_leia')).toThrow(/好感度/)

    let state = capturedLeia(99).state
    state.party.find((m) => m.id === 'npc_leia')!.affinity = 0
    if (state.relationships?.npc_leia) state.relationships.npc_leia.affinity = 0
    let report = persuadeAbductedCompanion(state, 'npc_leia')
    for (let seed = 100; report.outcome.result !== 'success' && seed < 300; seed++) {
      state = capturedLeia(seed).state
      state.party.find((m) => m.id === 'npc_leia')!.affinity = 0
      if (state.relationships?.npc_leia) state.relationships.npc_leia.affinity = 0
      report = persuadeAbductedCompanion(state, 'npc_leia')
    }
    expect(report.outcome.result).toBe('success')
    expect(state.party.find((m) => m.id === 'npc_leia')?.bond).toBe('voluntary')
    expect(isNoncombatant(state.party.find((m) => m.id === 'npc_leia')!)).toBe(false)
  })

  it('說服成夥伴後不再敵對，長休靠近不會再開打', () => {
    let state = capturedLeia(99).state
    // 模擬戰後留下的敵對標記
    state.npcs!['npc_leia'] = { ...state.npcs!['npc_leia']!, hostile: true }
    state.party.find((m) => m.id === 'npc_leia')!.affinity = 0
    if (state.relationships?.npc_leia) state.relationships.npc_leia.affinity = 0
    let report = persuadeAbductedCompanion(state, 'npc_leia')
    for (let seed = 100; report.outcome.result !== 'success' && seed < 300; seed++) {
      state = capturedLeia(seed).state
      state.npcs!['npc_leia'] = { ...state.npcs!['npc_leia']!, hostile: true }
      state.party.find((m) => m.id === 'npc_leia')!.affinity = 0
      if (state.relationships?.npc_leia) state.relationships.npc_leia.affinity = 0
      report = persuadeAbductedCompanion(state, 'npc_leia')
    }
    expect(report.outcome.result).toBe('success')
    expect(state.party.find((m) => m.id === 'npc_leia')?.bond).toBe('voluntary')
    expect(state.npcs!['npc_leia']?.hostile).toBeUndefined()
    expect(isHostile(state, npcRecord(state, 'npc_leia'))).toBe(false)
  })

  it('隊伍裡的隊友即使存檔還掛著敵對也不會被當成敵人', () => {
    const state = capturedLeia(42).state
    state.npcs!['npc_leia'] = { ...state.npcs!['npc_leia']!, hostile: true }
    expect(state.party.some((m) => m.id === 'npc_leia')).toBe(true)
    expect(isHostile(state, npcRecord(state, 'npc_leia'))).toBe(false)
  })

  it('讀入舊存檔時會把隊友身上殘留的敵對標記清掉，非隊友不動', () => {
    const state = capturedLeia(42).state
    state.npcs!['npc_leia'] = { ...state.npcs!['npc_leia']!, hostile: true }
    const npcs = state.npcs as unknown as Record<string, { hostile?: boolean }>
    npcs['npc_bandit_test'] = { hostile: true }
    clearPartyHostility(state)
    expect(state.npcs!['npc_leia']?.hostile).toBeUndefined()
    expect(npcs['npc_bandit_test']?.hostile).toBe(true)
  })

  it('強行刻印為奴隸無需好感，但會大幅降低親密度 (-40)', () => {
    const { state } = capturedLeia(42)
    const before = state.party.find((m) => m.id === 'npc_leia')!.affinity ?? 0
    const report = enslaveAbductedCompanion(state, 'npc_leia')
    const leia = state.party.find((m) => m.id === 'npc_leia')!
    expect(leia.bond).toBe('slave')
    expect(leia.status).toContain('slave_mark')
    expect(leia.affinity).toBe(Math.max(-100, before + ENSLAVE_CAPTIVE_AFFINITY_DROP))
    expect(report.changes.affinity?.find((a) => a.npc === 'npc_leia')?.delta).toBe(ENSLAVE_CAPTIVE_AFFINITY_DROP)
    expect(isEnslaved(state)).toBe(false)
  })

  it('可選擇侵犯隨隊俘虜：大幅降低好感、標記成人場景並為蕾婭附上受縛 CG', () => {
    const { state } = capturedLeia(77)
    const before = state.party.find((m) => m.id === 'npc_leia')!.affinity ?? 0
    const report = violateAbductedCompanion(state, 'npc_leia', '在營帳裡強行壓制了反抗的蕾婭')
    const leia = state.party.find((m) => m.id === 'npc_leia')!
    expect(leia.bond).toBe('captive')
    expect(leia.affinity).toBe(Math.max(-100, before + VIOLATE_CAPTIVE_AFFINITY_DROP))
    expect(report.narration?.adult_scene).toBeTruthy()
    expect(report.cg).toEqual([LEIA_CAPTIVE_CG])
    expect(report.changes.affinity?.find((a) => a.npc === 'npc_leia')?.delta).toBe(VIOLATE_CAPTIVE_AFFINITY_DROP)
  })

  it('可在 Galgame 過場中以基礎 DC 18（支援 AI 調整難度）直接說服戰敗的蕾婭自願入隊', () => {
    // 測試失敗分支：提高 DC（+6 -> DC 24）讓 1 級低魅力角色高機率失敗，蕾婭留在 captives 供後續改選綁架／放走
    let failRes: ReturnType<typeof recruitDefeatedCaptive> | null = null
    let failState: ReturnType<typeof newGame> | null = null
    for (let seed = 1; seed < 40; seed++) {
      const s = newGame({ name: '無名者', race: 'human', classId: 'fighter', birthplace: 'dawnlight', origin: 'deprived', seed })
      enterLocation(s)
      initDeprivedPrologue(s)
      s.captives = { npcs: ['npc_leia'], aggressor: 'npc', location: s.location, area: currentArea(s).key, day: s.time.day }
      const res = recruitDefeatedCaptive(s, 'npc_leia', { text: '威脅她屈服', dcDelta: 6, rationale: '威脅引發反感' })
      if (!res.success) {
        failRes = res
        failState = s
        break
      }
    }
    expect(failRes?.success).toBe(false)
    expect(failRes?.baseDc).toBe(RECRUIT_CAPTIVE_BASE_DC)
    expect(failRes?.dc).toBe(24)
    expect(failState?.captives?.npcs).toContain('npc_leia')
    expect(failState?.party.some((m) => m.id === 'npc_leia')).toBe(false)

    // 測試成功分支：降低 DC（-6 -> DC 12）並提升魅力，成功後蕾婭直接以自願參戰隊友入隊並清空 captives
    let okRes: ReturnType<typeof recruitDefeatedCaptive> | null = null
    let okState: ReturnType<typeof newGame> | null = null
    for (let seed = 10; seed < 80; seed++) {
      const s = newGame({ name: '林恩', race: 'human', classId: 'fighter', birthplace: 'dawnlight', origin: 'deprived', seed })
      enterLocation(s)
      initDeprivedPrologue(s)
      s.party[0]!.attrs.cha = 20
      s.captives = { npcs: ['npc_leia'], aggressor: 'npc', location: s.location, area: currentArea(s).key, day: s.time.day }
      const res = recruitDefeatedCaptive(s, 'npc_leia', { text: '黑龍毀了灰石堡，並肩活下去查明真相', dcDelta: -6, rationale: '直擊信念與痛點' })
      if (res.success) {
        okRes = res
        okState = s
        break
      }
    }
    expect(okRes?.success).toBe(true)
    expect(okRes?.dc).toBe(12)
    expect(okState?.captives).toBeUndefined()
    const leia = okState?.party.find((m) => m.id === 'npc_leia')
    expect(leia?.bond).toBe('voluntary')
    expect(isNoncombatant(leia!)).toBe(false)
  })
})

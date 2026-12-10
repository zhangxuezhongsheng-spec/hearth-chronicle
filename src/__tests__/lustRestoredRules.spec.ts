import { describe, expect, it } from 'vitest'
import { customFrom, difficultyRule, gameRule, sanitizeRules } from '@/engine/gameRules'
import { act, finishCombat, gainLust, modsOf, startCombat } from '@/engine/combat'
import { locationById } from '@/engine/data'
import { pcOf } from '@/engine/party'
import { Rng } from '@/engine/rng'
import { newGame } from '@/engine/state'

describe('恢復的慾望存檔規則', () => {
  it('舊存檔使用預設，明確關閉仍保留為零', () => {
    const old = { options: { defeatLoot: 'half' as const } }
    expect(gameRule(old, 'lustMult')).toBe(1)
    expect(gameRule(old, 'climaxHpParty')).toBe(33)
    expect(gameRule(old, 'bossLustPct')).toBe(100)
    expect(gameRule(old, 'bindCapStat')).toBe(3)
    expect(gameRule(old, 'bindCapAp')).toBe(1)
    expect(gameRule(old, 'bindCapInit')).toBe(5)
    const rules = sanitizeRules({ lustMult: 0, climaxHpParty: 0, bossLustPct: 50, bindCapStat: 0 })
    expect(rules).toEqual({ lustMult: 0, climaxHpParty: 0, bossLustPct: 50, bindCapStat: 0 })
    expect(gameRule({ options: { ...old.options, ...rules } }, 'lustMult')).toBe(0)
    expect(gameRule({ options: { ...old.options, bossLustPct: 500 } }, 'bossLustPct')).toBe(400)
  })

  it('關閉慾望戰鬥時移除敵人的混合物理與慾望技能', () => {
    const state = newGame({ name: '測試', race: 'human', classId: 'fighter', seed: 3, options: { defeatLoot: 'half', lustMult: 0 } })
    const enemy = startCombat(state, [['lp_lewd_cat', 1]]).combatants.find((c) => c.side === 'enemy')!
    expect(enemy.abilities).not.toContain('lp_pounce')
    expect(enemy.abilities).toContain('lp_lurk')
  })

  it('自訂難度保留慾望上限係數，舊設定缺項時使用預設', () => {
    const c = customFrom('normal')
    c.minions.wild.lust = 0.5
    expect(difficultyRule({ options: { defeatLoot: 'half', difficulty: 'custom', customDifficulty: c } }).minions.wild.lust).toBe(0.5)
    expect(difficultyRule({ options: { defeatLoot: 'half', difficulty: 'custom' } }).lust).toBe(1)
  })

  it('流派特質的曝露名聲與敏感度按原版換算為魅惑傷害固定加值（lustMods.bonus）', () => {
    const state = newGame({ name: '測試', race: 'human', classId: 'bard', seed: 7 })
    const pc = pcOf(state)
    pc.perks = ['school_exhibition', 'center_stage', 'school_flesh', 'alluring_flesh']
    pc.lewd = { lewdness: 40, sensitivity: 50, endurance: 20, submission: 0 }
    // 脫光衣物讓 exposureLevel(pc) = 3；地區曝露名聲設為 50（baseExpBonus = floor(50/25) = 2）
    pc.gear = {}
    state.exposure = { [pc.id]: { [locationById(state.location).region]: 50 } }
    const combat = startCombat(state, [['slime', 1]])
    const me = combat.combatants.find((c) => c.id === pc.id)!
    // baseExpBonus (2) + school_exhibition (2 * 1 = 2) + center_stage (exposureLevel 3 * 1 = 3) + alluring_flesh (floor(50/25) * 1 = 2) = 9
    expect(me.lustMods?.bonus).toBe(9)
  })

  it('餘韻記憶的 regen 按原版每回合固定回復 2 點生命，高潮時 climax_heal 按比例回復生命', () => {
    const state = newGame({ name: '測試', race: 'human', classId: 'fighter', seed: 11 })
    const pc = pcOf(state)
    pc.perks = ['school_flesh', 'afterglow_memory']
    const combat = startCombat(state, [['slime', 1]])
    const me = combat.combatants.find((c) => c.id === pc.id)!
    me.hp = 10
    const effects: Parameters<typeof gainLust>[4] = []
    gainLust(combat, new Rng(11), me, me.lustMax ?? 100, effects)
    // 高潮先扣血再由餘韻記憶回復 round(maxHp * 0.15)
    expect(effects.some((e: { type: string; target?: string; amount?: number }) => e.type === 'heal' && e.target === me.id && (e.amount ?? 0) === Math.round(me.maxHp * 0.15))).toBe(true)
  })

  it('寬衣累計 exposureGain 並在戰後結算曝露名聲，淫鬥場零高潮獲勝仍成長忍耐', () => {
    const state = newGame({ name: '測試', race: 'human', classId: 'fighter', seed: 19 })
    const pc = pcOf(state)
    pc.abilities.push('lust_disrobe')
    const combat = startCombat(state, [['slime', 1]], { lustOnly: true })
    const me = combat.combatants.find((c) => c.id === pc.id)!
    const foe = combat.combatants.find((c) => c.side === 'enemy')!
    act(state, { type: 'ability', ability: 'lust_disrobe' })
    expect(me.exposureGain).toBe(1)
    foe.hp = 0
    foe.lustDefeated = true
    combat.status = 'victory'
    const region = locationById(state.location).region
    const beforeEndurance = pc.lewd?.endurance ?? 0
    const beforeExposure = state.exposure?.[pc.id]?.[region] ?? 0
    const report = finishCombat(state)
    expect(state.exposure?.[pc.id]?.[region] ?? 0).toBeGreaterThan(beforeExposure)
    expect(pc.lewd?.endurance ?? 0).toBeGreaterThan(beforeEndurance)
    expect(report.changes.lewd?.some((x) => x.stat === 'exposure')).toBe(true)
    expect(report.changes.lewd?.some((x) => x.stat === 'endurance')).toBe(true)
  })

  it('modsOf 結算狀態的 lust_scale、流派的 wounded 與 allyDown 加成', () => {
    const state = newGame({ name: '測試', race: 'human', classId: 'fighter', seed: 23 })
    const pc = pcOf(state)
    pc.perks = ['school_punishment', 'trained_body']
    const combat = startCombat(state, [['slime', 1]])
    const me = combat.combatants.find((c) => c.id === pc.id)!
    const baseDmg = modsOf(me).damage
    const baseDr = modsOf(me).dr
    // 半血以下觸發 wounded (school_punishment damage +1, trained_body dr +1)
    me.hp = Math.floor(me.maxHp * 0.4)
    expect(modsOf(me).damage).toBe(baseDmg + 1)
    expect(modsOf(me).dr).toBe(baseDr + 1)
    // 隊友倒下觸發 allyDown (damage +2, dr +1)
    me.lustMods!.allyDown = { damage: 2, dr: 1 }
    me.allyDown = true
    expect(modsOf(me).damage).toBe(baseDmg + 3)
    expect(modsOf(me).dr).toBe(baseDr + 2)
    // 狀態 lust_scale（渴望之舞 longing_dance）按當前慾望比例縮放，滿慾望時 damage +5
    me.statuses.push({ id: 'longing_dance', turns: 2, source: me.id })
    me.lust = me.lustMax ?? 100
    expect(modsOf(me).damage).toBe(baseDmg + 8)
  })
})

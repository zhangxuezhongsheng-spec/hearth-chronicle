// Phase 5：首領多階段轉換、相位護盾、破盾反制（「破防震盪」）與專屬首領機制引擎。
// - 適用於地下城層主、32 座聚落世界 Boss 與 5 大神話終局世界首領。
// - 所有階段狀態皆存於 Combatant.bossState，天然支援存檔序列化與戰報輸出。

import bossMechanicsJson from '@data/rules/boss_mechanics.json'
import { enemies, statusDef, type Mods } from './data'
import type { Rng } from './rng'
import type { Effect } from './types'
import type { Combatant, CombatState, StatusInstance } from './combat'
import type { TriggerHost } from './combatTriggers'

export interface BossShockwaveDef {
  dice: string
  type: string
  scale_level?: number
  status?: string
  turns?: number
}

export interface BossPhaseDef {
  hp_below: number
  title: string
  shield_ratio: number
  cleanse_debuffs?: number
  heal_ratio?: number
  ap_bonus?: number
  buff_mods?: Partial<Mods>
  shockwave?: BossShockwaveDef
  log: string
}

export interface BossArchetypeDef {
  name: string
  phases: BossPhaseDef[]
}

export interface BossMechanicsRules {
  version: number
  shield_break: {
    window_turns: number
    vulnerable_turns: number
    ap_penalty: number
    vuln_ratio: number
    note: string
  }
  archetypes: Record<string, BossArchetypeDef>
  mythic_bosses: Record<string, BossArchetypeDef>
}

export const bossMechanicsRules = bossMechanicsJson as unknown as BossMechanicsRules

export interface CombatBossState {
  archetype: string
  /** 已觸發過的階段索引（0 = 第一道轉階段，1 = 第二道…） */
  triggeredPhases: number[]
  /** 當前相位護盾剩餘點數（用於判定破盾反制） */
  phaseShield: number
  /** 當前相位護盾初始值 */
  phaseShieldMax: number
  /** 相位護盾破盾倒數（首領回合數） */
  shieldWindowTurns: number
  /** 破防震盪剩餘回合數（期間全易傷 +vuln_ratio） */
  brokenTurns: number
  /** 破防震盪待扣除的 AP */
  pendingApPenalty: number
}

/** 推導首領所屬的戰鬥原型（5 大神話終局首領使用專屬多階段，其餘依種類／技能推導） */
export function bossProfileFor(c: Pick<Combatant, 'defId' | 'boss' | 'headliner' | 'abilities' | 'resist'>): { key: string; def: BossArchetypeDef } | null {
  if (!c.boss && !c.headliner) return null
  if (c.defId && bossMechanicsRules.mythic_bosses[c.defId]) {
    return { key: c.defId, def: bossMechanicsRules.mythic_bosses[c.defId]! }
  }
  const eDef = c.defId ? enemies[c.defId] : undefined
  const id = (c.defId ?? '').toLowerCase()
  const kind = eDef?.kind ?? ''
  const abs = new Set(c.abilities ?? [])

  let arch = 'overlord'
  if (kind === 'plant' || abs.has('venom_burst') || abs.has('thorn_volley') || id.includes('plague') || id.includes('forest')) {
    arch = 'plague'
  } else if (abs.has('eternal_frost') || id.includes('frost') || id.includes('snow') || id.includes('ice') || id.includes('fenrir')) {
    arch = 'frost'
  } else if (id.includes('crimson') || id.includes('vampire') || id.includes('blood') || abs.has('dark_mend') || abs.has('death_decree')) {
    arch = 'crimson'
  } else if (kind === 'construct' || abs.has('core_eruption') || abs.has('world_pyre') || id.includes('colossus') || id.includes('titan') || id.includes('iron')) {
    arch = 'colossus'
  } else if (kind === 'spirit' || kind === 'fey' || abs.has('arcane_collapse') || abs.has('rune_blast') || id.includes('lich') || id.includes('mage')) {
    arch = 'arcanist'
  } else if (kind === 'demon' || id.includes('abyss') || id.includes('void') || id.includes('rift')) {
    arch = 'abyssal'
  }
  const def = bossMechanicsRules.archetypes[arch] ?? bossMechanicsRules.archetypes.overlord!
  return { key: arch, def }
}

/** 判斷單段巨額傷害是否應在即將跨越未觸發的階段門檻時進行鎖線截斷，避免一刀跳過整個 Boss 階段 */
export function clampBossPhaseHpLoss(target: Combatant, nextHp: number): number {
  const profile = bossProfileFor(target)
  if (!profile || target.side !== 'enemy' || target.maxHp <= 0) return nextHp
  const triggered = target.bossState?.triggeredPhases ?? []
  const prevRatio = (target.hp / target.maxHp) * 100
  for (let i = 0; i < profile.def.phases.length; i++) {
    if (triggered.includes(i)) continue
    const threshold = profile.def.phases[i]!.hp_below
    const floorHp = Math.max(1, Math.floor((target.maxHp * threshold) / 100))
    if (prevRatio > threshold && nextHp < floorHp) {
      return floorHp
    }
  }
  return nextHp
}

/** 追蹤首領相位護盾吸收與破盾反制（「破防震盪」） */
export function trackBossShieldAbsorption(
  target: Combatant,
  absorbedTempHp: number,
  effects: Effect[],
) {
  const bs = target.bossState
  if (!bs || bs.phaseShield <= 0 || absorbedTempHp <= 0) return
  bs.phaseShield = Math.max(0, bs.phaseShield - absorbedTempHp)
  if (bs.phaseShield === 0 && bs.shieldWindowTurns > 0) {
    const sb = bossMechanicsRules.shield_break
    bs.shieldWindowTurns = 0
    bs.brokenTurns = Math.max(bs.brokenTurns, sb.vulnerable_turns)
    bs.pendingApPenalty = Math.max(bs.pendingApPenalty, sb.ap_penalty)
    effects.push({
      type: 'note',
      target: target.id,
      text: `⚡ ${sb.note}`,
    })
  }
}

/** 首領處於「破防震盪」時的額外受傷倍率 */
export function bossBrokenDamageMult(target: Combatant | null | undefined): number {
  if (!target?.bossState || target.bossState.brokenTurns <= 0) return 1
  return 1 + bossMechanicsRules.shield_break.vuln_ratio
}

/** 首領回合開始時結算相位護盾視窗與破防震盪 */
export function tickBossTurnStart(combat: CombatState, actor: Combatant, effects: Effect[]) {
  const bs = actor.bossState
  if (!bs) return
  if (bs.pendingApPenalty > 0) {
    actor.ap = Math.max(1, actor.ap - bs.pendingApPenalty)
    effects.push({ type: 'note', target: actor.id, text: `【破防震盪】首領氣息紊亂，本回合行動點 -${bs.pendingApPenalty}！` })
    bs.pendingApPenalty = 0
  }
  if (bs.brokenTurns > 0) {
    bs.brokenTurns -= 1
    if (bs.brokenTurns === 0) {
      effects.push({ type: 'note', target: actor.id, text: '首領從「破防震盪」中重整姿態。' })
    }
  }
  if (bs.phaseShield > 0 && bs.shieldWindowTurns > 0) {
    bs.shieldWindowTurns -= 1
    if (bs.shieldWindowTurns === 0 && bs.phaseShield > 0) {
      // 玩家未能在視窗內破盾：護盾化為殘餘威能（首領獲得 1 點 AP 蓄能，但護盾計數歸零避免永遠鎖死）
      bs.phaseShield = 0
      actor.ap = Math.min(actor.apMax + 2, actor.ap + 1)
      effects.push({ type: 'note', target: actor.id, text: '【相位護盾穩固】未能及時擊破護盾，首領汲取護盾殘能，行動點 +1！' })
    }
  }
  void combat
}

/** 檢查並在首領血量跨越門檻時觸發轉階段（含護盾、淨化、增幅、範圍衝擊波） */
export function checkBossPhaseTransition(
  combat: CombatState,
  rng: Rng,
  target: Combatant,
  effects: Effect[],
  host: TriggerHost,
) {
  if (target.side !== 'enemy' || target.hp <= 0 || target.maxHp <= 0) return
  const profile = bossProfileFor(target)
  if (!profile) return

  const bs: CombatBossState = (target.bossState ??= {
    archetype: profile.key,
    triggeredPhases: [],
    phaseShield: 0,
    phaseShieldMax: 0,
    shieldWindowTurns: 0,
    brokenTurns: 0,
    pendingApPenalty: 0,
  })

  const pct = (target.hp / target.maxHp) * 100
  for (let i = 0; i < profile.def.phases.length; i++) {
    if (bs.triggeredPhases.includes(i)) continue
    const phase = profile.def.phases[i]!
    if (pct > phase.hp_below) continue

    bs.triggeredPhases.push(i)
    const phaseEffects: Effect[] = [
      { type: 'note', target: target.id, text: `🔥【首領轉階段：${phase.title}】${phase.log}` },
    ]

    // 1. 淨化指定數量的減益（控制或負面狀態）
    if (phase.cleanse_debuffs && phase.cleanse_debuffs > 0) {
      let cleaned = 0
      target.statuses = target.statuses.filter((s) => {
        const d = statusDef(s.id)
        if (cleaned < phase.cleanse_debuffs! && d.kind === 'debuff' && !d.no_cleanse) {
          cleaned++
          phaseEffects.push({ type: 'status_remove', target: target.id, status: d.name })
          return false
        }
        return true
      })
    }

    // 2. 階段再生
    if (phase.heal_ratio && phase.heal_ratio > 0) {
      const healAmt = Math.max(10, Math.round(target.maxHp * phase.heal_ratio))
      const before = target.hp
      target.hp = Math.min(target.maxHp, target.hp + healAmt)
      if (target.hp > before) {
        phaseEffects.push({ type: 'heal', target: target.id, amount: target.hp - before })
      }
    }

    // 3. 展開相位護盾（可供玩家 2 回合內破盾反制）
    const shieldAmt = Math.max(20, Math.round(target.maxHp * phase.shield_ratio))
    target.tempHp = Math.max(target.tempHp, shieldAmt)
    bs.phaseShield = shieldAmt
    bs.phaseShieldMax = shieldAmt
    bs.shieldWindowTurns = bossMechanicsRules.shield_break.window_turns
    phaseEffects.push({
      type: 'note',
      target: target.id,
      text: `🛡️ 展開「${phase.title}」相位護盾 ${shieldAmt} 點（${bs.shieldWindowTurns} 回合內擊碎可觸發破防震盪！）`,
    })

    // 4. 階段永久增幅與 AP 提升
    if (phase.buff_mods) {
      for (const [k, v] of Object.entries(phase.buff_mods)) {
        if (!v) continue
        target.baseMods[k as keyof Mods] = (target.baseMods[k as keyof Mods] ?? 0) + v
      }
    }
    if (phase.ap_bonus) {
      target.apMax += phase.ap_bonus
      target.ap = Math.min(target.apMax, target.ap + phase.ap_bonus)
    }

    // 5. 轉階段全場衝擊波（以基礎值抵消首領高 offense/dmgMult 連乘，控制在約 10%–16% 血線壓力，製造張力而不瞬秒滿血隊伍）
    if (phase.shockwave) {
      const sw = phase.shockwave
      const foes = combat.combatants.filter((u) => u.side === 'party' && host.isActive(u))
      const offFactor = Math.max(1, (1 + (target.offense.all ?? 0)) * (target.dmgMult ?? 1))
      for (const foe of foes) {
        const rawRoll = host.rollDice(rng, sw.dice) + Math.round(target.level * (sw.scale_level ?? 0.5))
        // 目標期望實際傷害約為 12%~18% 隊友最大生命（最高不超過 maxHp * 0.22），先除以 offFactor 避免 dealDamage 重複放大
        const desiredFinal = Math.max(6, Math.min(Math.round(foe.maxHp * 0.2), Math.round(rawRoll * 0.55)))
        const normalized = Math.max(2, Math.round(desiredFinal / offFactor))
        host.dealDamage(
          combat,
          rng,
          target,
          foe,
          [{ amount: normalized, type: sw.type, weapon: false }],
          phaseEffects,
          { aoe: true, noFlank: true, skipTriggers: true },
        )
        if (sw.status && host.isActive(foe)) {
          const inst: StatusInstance = { id: sw.status, turns: sw.turns ?? 2, source: target.id }
          host.inflict(foe, inst, phaseEffects, { combat, rng, source: target, skipTriggers: true })
        }
      }
    }

    effects.push(...phaseEffects)
    // 單次傷害最多觸發一道階段門檻，避免連續跨兩階造成雙重衝擊波
    break
  }
}

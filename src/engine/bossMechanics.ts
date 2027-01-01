// Phase 5 & Dungeon Boss Overhaul：首領多階段轉換、相位護盾、破盾反制（「破防震盪」）與 111 位地牢層主專屬機制引擎。
// - 適用於 30 座地下城全部 111 位層主（dungeon_bosses）、32 座聚落世界 Boss 與 5 大神話終局世界首領。
// - 所有階段與專屬機制狀態皆存於 Combatant.bossState，天然支援存檔序列化、UI 即時徽章與戰報輸出。

import bossMechanicsJson from '@data/rules/boss_mechanics.json'
import { damageTypeName, enemies, statusDef, statuses, type Mods, type SummonDef } from './data'
import { footprintCells, posKey, pullDestination, pushDestination, unitGridDist, type BattlePos } from './combatGrid'
import type { Rng } from './rng'
import type { Effect } from './types'
import type { Combatant, CombatState, FlankKind, StatusInstance } from './combat'
import type { PassiveBadge, TriggerHost } from './combatTriggers'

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
  /** 轉階段時召喚戰場增援（受 max_active 與場上上限約束） */
  summon?: SummonDef
  log: string
}

export type DungeonBossMechanicKind =
  | 'pack_bond'
  | 'directional_guard'
  | 'mirror_counter'
  | 'stance_cycle'
  | 'charge_gauge'
  | 'reactive_thorns'
  | 'nemesis_mark'
  | 'tidal_field'
  | 'detonate_mark'
  | 'soul_siphon'
  | 'undying_rally'
  | 'glamour_stage'

export interface DungeonBossMechanicSpec {
  kind: DungeonBossMechanicKind
  log: string
  // pack_bond
  guard_dr?: number
  guard_hit?: number
  on_break?: 'falter' | 'enrage'
  // directional_guard
  front_cut?: number
  counter_element?: string
  flank_expose_turns?: number
  // mirror_counter / reactive_thorns
  flat?: number
  scale_level?: number
  damage_type?: string
  inflict_status?: string
  inflict_chance?: number
  // stance_cycle
  odd_label?: string
  odd_status?: string
  even_label?: string
  even_status?: string
  // charge_gauge
  gauge_name?: string
  max_stacks?: number
  pulse_dice?: string
  pulse_type?: string
  pulse_status?: string
  pulse_turns?: number
  // nemesis_mark
  prefer?: 'lowest_hp' | 'highest_threat' | 'backline'
  mark_status?: string
  mark_turns?: number
  bonus_damage?: number
  lifesteal_ratio?: number
  // tidal_field
  mode?: 'alternate' | 'pull' | 'push'
  dist?: number
  field_status?: string
  // detonate_mark
  prime_status?: string
  pop_dice?: string
  pop_type?: string
  // soul_siphon
  required_debuff?: string
  heal_flat?: number
  to_shield?: boolean
  // undying_rally
  trigger_hp_pct?: number
  shield_ratio?: number
  buff_status?: string
  buff_turns?: number
  heal_ratio?: number
  // glamour_stage
  lust_gain?: number
  stage_status?: string
  status_chance?: number
}

export interface BossArchetypeDef {
  name: string
  /** 一句話說明此地牢層主專屬機制與反制策略（供開戰戰報與狀態徽章懸停提示） */
  summary?: string
  /** 地牢層主專屬互動機制定義 */
  mechanic?: DungeonBossMechanicSpec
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
  dungeon_bosses?: Record<string, BossArchetypeDef>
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
  /** 地牢首領專屬機制動態狀態 */
  gaugeStacks?: number
  stanceLabel?: string
  packActive?: boolean
  packBroken?: boolean
  rallyTriggered?: boolean
  mirrorUsedRound?: number
  siphonUsedRound?: number
  siphonBlockedRound?: number
  thornsHitTurn?: string[]
  markedTargetId?: string
}

/** 當單元測試手動清空怪物技能（如耐打度純白板測試 balanceSim）時，不額外介入被動減免以保持基礎數值量測純淨 */
function isBossMechanicEnabled(c: Pick<Combatant, 'boss' | 'headliner' | 'abilities'> | null | undefined): boolean {
  return !!c && (!!c.boss || !!c.headliner) && (c.abilities?.length ?? 0) > 0
}

export function ensureBossState(c: Combatant, profileKey: string): CombatBossState {
  return (c.bossState ??= {
    archetype: profileKey,
    triggeredPhases: [],
    phaseShield: 0,
    phaseShieldMax: 0,
    shieldWindowTurns: 0,
    brokenTurns: 0,
    pendingApPenalty: 0,
  })
}

/** 查詢地牢層主是否擁有專屬機制配置 */
export function dungeonBossProfileFor(c: Pick<Combatant, 'defId' | 'boss' | 'headliner' | 'abilities'> | null | undefined): { key: string; def: BossArchetypeDef } | null {
  if (!c || (!c.boss && !c.headliner) || !c.defId) return null
  const db = bossMechanicsRules.dungeon_bosses?.[c.defId]
  if (!db) return null
  return { key: c.defId, def: db }
}

/** 推導首領所屬的戰鬥原型（5 大神話終局首領與 111 位地牢層主優先使用專屬配置，其餘依種類／技能推導） */
export function bossProfileFor(c: Pick<Combatant, 'defId' | 'boss' | 'headliner' | 'abilities' | 'resist'>): { key: string; def: BossArchetypeDef } | null {
  if (!c.boss && !c.headliner) return null
  if (c.defId && bossMechanicsRules.mythic_bosses[c.defId]) {
    return { key: c.defId, def: bossMechanicsRules.mythic_bosses[c.defId]! }
  }
  if (c.defId && bossMechanicsRules.dungeon_bosses?.[c.defId]) {
    return { key: c.defId, def: bossMechanicsRules.dungeon_bosses[c.defId]! }
  }
  const eDef = c.defId ? enemies[c.defId] : undefined
  if (eDef?.boss_archetype && bossMechanicsRules.archetypes[eDef.boss_archetype]) {
    return { key: eDef.boss_archetype, def: bossMechanicsRules.archetypes[eDef.boss_archetype]! }
  }
  const id = (c.defId ?? '').toLowerCase()
  const kind = eDef?.kind ?? ''
  const abs = new Set(c.abilities ?? [])

  let arch = 'overlord'
  if (eDef?.ai_style === 'summoner' && bossMechanicsRules.archetypes.summoner_lord) {
    arch = 'summoner_lord'
  } else if (eDef?.ai_style === 'flanker' && bossMechanicsRules.archetypes.swift_predator) {
    arch = 'swift_predator'
  } else if (kind === 'plant' || abs.has('venom_burst') || abs.has('thorn_volley') || id.includes('plague') || id.includes('forest')) {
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

/** 追蹤首領相位護盾吸收與破盾反制（「破防震盪」，並同步瓦解首領蓄能／汲魂節奏） */
export function trackBossShieldAbsorption(
  target: Combatant,
  absorbedTempHp: number,
  effects: Effect[],
  currentRound?: number,
) {
  const bs = target.bossState
  if (!bs || bs.phaseShield <= 0 || absorbedTempHp <= 0) return
  bs.phaseShield = Math.max(0, bs.phaseShield - absorbedTempHp)
  if (bs.phaseShield === 0 && bs.shieldWindowTurns > 0) {
    const sb = bossMechanicsRules.shield_break
    bs.shieldWindowTurns = 0
    bs.brokenTurns = Math.max(bs.brokenTurns, sb.vulnerable_turns)
    bs.pendingApPenalty = Math.max(bs.pendingApPenalty, sb.ap_penalty)
    let extraBreakNote = ''
    if ((bs.gaugeStacks ?? 0) > 0) {
      bs.gaugeStacks = 0
      extraBreakNote = '，並打斷了首領的蓄能計量'
    }
    if (currentRound !== undefined) {
      bs.siphonBlockedRound = currentRound
    }
    effects.push({
      type: 'note',
      target: target.id,
      text: `⚡ ${sb.note}${extraBreakNote}`,
    })
  }
}

/** 首領處於「破防震盪」時的額外受傷倍率 */
export function bossBrokenDamageMult(target: Combatant | null | undefined): number {
  if (!target?.bossState || target.bossState.brokenTurns <= 0) return 1
  return 1 + bossMechanicsRules.shield_break.vuln_ratio
}

/** 地牢首領【方位甲冑／重盾正面減傷】與【軍陣共生護衛】的受擊倍率修正 */
export function bossDirectionalDamageMult(
  combat: CombatState,
  attacker: Combatant | null,
  target: Combatant,
  damageType: string,
  flank: FlankKind,
  skipMechanic = false,
): { mult: number; label?: string } {
  if (skipMechanic || !attacker || attacker.side === target.side || target.side !== 'enemy' || !isBossMechanicEnabled(target)) {
    return { mult: 1 }
  }
  const db = dungeonBossProfileFor(target)
  const mech = db?.def.mechanic
  if (!mech) return { mult: 1 }

  if (mech.kind === 'directional_guard') {
    const isCounterElem = !!mech.counter_element && mech.counter_element === damageType
    if (flank === 'front' && !isCounterElem && (target.bossState?.brokenTurns ?? 0) <= 0) {
      const cut = Math.min(0.4, Math.max(0.1, mech.front_cut ?? 0.25))
      return { mult: Math.round((1 - cut) * 100) / 100, label: `${db!.def.name}・正面減免` }
    }
  }
  if (mech.kind === 'pack_bond' && target.bossState?.packActive && !target.bossState.packBroken) {
    const aliveEscorts = combat.combatants.some(
      (u) => u.side === target.side && u.id !== target.id && u.hp > 0 && !u.fled && u.vitalState !== 'downed',
    )
    if (aliveEscorts) {
      const cut = Math.min(0.22, Math.max(0.08, (mech.guard_dr ?? 1) * 0.08))
      return { mult: Math.round((1 - cut) * 100) / 100, label: `${db!.def.name}・護衛分擔` }
    }
  }
  return { mult: 1 }
}

/** 開戰時啟動地牢層主專屬機制（寫入開戰機制宣告、初始化軍陣／首輪姿態） */
export function runDungeonBossCombatStart(combat: CombatState, host: TriggerHost) {
  for (const boss of combat.combatants) {
    if (boss.side !== 'enemy' || !isBossMechanicEnabled(boss)) continue
    const db = dungeonBossProfileFor(boss)
    const mech = db?.def.mechanic
    if (!db || !mech) continue

    const bs = ensureBossState(boss, db.key)
    bs.thornsHitTurn = []
    const effects: Effect[] = []
    const summaryText = db.def.summary ? `——${db.def.summary}` : ''
    effects.push({
      type: 'note',
      target: boss.id,
      text: `⚔️【層主專屬機制・${db.def.name}】${mech.log}${summaryText}`,
    })

    if (mech.kind === 'pack_bond') {
      const hasEscorts = combat.combatants.some((u) => u.side === boss.side && u.id !== boss.id && host.isActive(u))
      bs.packActive = hasEscorts
      bs.packBroken = !hasEscorts
      if (hasEscorts && mech.guard_hit) {
        boss.baseMods.hit = (boss.baseMods.hit ?? 0) + mech.guard_hit
      }
    } else if (mech.kind === 'stance_cycle') {
      const stId = mech.odd_status
      bs.stanceLabel = mech.odd_label ?? '第一姿態'
      if (stId && statuses[stId]) {
        host.inflict(boss, { id: stId, turns: 1, source: boss.id }, effects, { combat, source: boss, skipTriggers: true } as never)
      }
    } else if (mech.kind === 'charge_gauge') {
      bs.gaugeStacks = 0
    }

    host.pushLog(combat, boss.id, `層主機制・${db.def.name}`, effects)
  }
}

/** 首領回合開始時結算相位護盾視窗、破防震盪與地牢層主專屬回合機制 */
export function tickBossTurnStart(
  combat: CombatState,
  actor: Combatant,
  effects: Effect[],
  rng?: Rng,
  host?: TriggerHost,
  opts?: { stunned?: boolean },
) {
  const db = dungeonBossProfileFor(actor)
  const bs = actor.bossState ?? (db ? ensureBossState(actor, db.key) : undefined)
  if (!bs) return

  bs.thornsHitTurn = []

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
      bs.phaseShield = 0
      actor.ap = Math.min(actor.apMax + 2, actor.ap + 1)
      effects.push({ type: 'note', target: actor.id, text: '【相位護盾穩固】未能及時擊破護盾，首領汲取護盾殘能，行動點 +1！' })
    }
  }

  // 執行地牢層主專屬回合開始機制
  const mech = db?.def.mechanic
  if (!db || !mech || !rng || !host || !isBossMechanicEnabled(actor) || !host.isActive(actor)) return
  if (opts?.stunned || host.controls(actor).has('stun')) return

  const activeFoes = combat.combatants.filter((u) => u.side !== actor.side && host.isActive(u))
  if (activeFoes.length === 0) return

  switch (mech.kind) {
    case 'stance_cycle': {
      const isOdd = combat.round % 2 === 1
      const label = isOdd ? (mech.odd_label ?? '陽極姿態') : (mech.even_label ?? '陰極姿態')
      const nextStatus = isOdd ? mech.odd_status : mech.even_status
      const prevStatus = isOdd ? mech.even_status : mech.odd_status
      bs.stanceLabel = label
      if (prevStatus) {
        actor.statuses = actor.statuses.filter((s) => s.id !== prevStatus)
      }
      if (nextStatus && statuses[nextStatus]) {
        host.inflict(actor, { id: nextStatus, turns: 1, source: actor.id }, effects, { combat, rng, source: actor, skipTriggers: true })
      }
      effects.push({ type: 'note', target: actor.id, text: `☯️【${db.def.name}】切換為「${label}」！` })
      break
    }

    case 'charge_gauge': {
      const maxS = Math.max(2, mech.max_stacks ?? 3)
      const nextS = (bs.gaugeStacks ?? 0) + 1
      const gName = mech.gauge_name ?? db.def.name
      if (nextS >= maxS) {
        bs.gaugeStacks = 0
        const pType = mech.pulse_type ?? 'force'
        const pDice = mech.pulse_dice ?? (actor.level <= 5 ? '1d6' : actor.level <= 10 ? '1d8' : '2d6')
        const capRatio = actor.level <= 5 ? 0.13 : actor.level <= 10 ? 0.17 : 0.20
        effects.push({ type: 'note', target: actor.id, text: `🔔【${gName}・滿層爆發】${mech.log}` })
        for (const foe of activeFoes) {
          const raw = host.rollDice(rng, pDice) + Math.round(actor.level * 0.35)
          const capped = Math.max(2, Math.min(Math.round(foe.maxHp * capRatio), raw))
          host.dealDamage(combat, rng, actor, foe, [{ amount: capped, type: pType, weapon: false }], effects, {
            aoe: true,
            noFlank: true,
            skipTriggers: true,
          })
          if (mech.pulse_status && statuses[mech.pulse_status] && host.isActive(foe) && rng.chance(0.55)) {
            host.inflict(foe, { id: mech.pulse_status, turns: mech.pulse_turns ?? 1, source: actor.id }, effects, {
              combat, rng, source: actor, skipTriggers: true,
            })
          }
        }
      } else {
        bs.gaugeStacks = nextS
        const counterHint = mech.counter_element ? `（以${damageTypeName(mech.counter_element)}攻擊或破盾可打斷）` : ''
        effects.push({ type: 'note', target: actor.id, text: `⏳【${gName}】蓄能 ${nextS}/${maxS}${counterHint}` })
      }
      break
    }

    case 'nemesis_mark': {
      const sorted = [...activeFoes].sort((a, b) => {
        if (mech.prefer === 'highest_threat') return (b.threat ?? 0) - (a.threat ?? 0)
        if (mech.prefer === 'backline') return (a.armorDr ?? 0) - (b.armorDr ?? 0) || (a.hp / Math.max(1, a.maxHp)) - (b.hp / Math.max(1, b.maxHp))
        return (a.hp / Math.max(1, a.maxHp)) - (b.hp / Math.max(1, b.maxHp))
      })
      const victim = sorted[0]!
      bs.markedTargetId = victim.id
      const stId = mech.mark_status && statuses[mech.mark_status] ? mech.mark_status : 'marked'
      host.inflict(victim, { id: stId, turns: mech.mark_turns ?? 1, source: actor.id }, effects, {
        combat, rng, source: actor, skipTriggers: true,
      })
      effects.push({
        type: 'note',
        target: victim.id,
        text: `🎯【${db.def.name}】鎖定了 ${victim.name}！（採取「防禦」或淨化可化解追擊）`,
      })
      break
    }

    case 'tidal_field': {
      if (!combat.grid || !actor.pos) break
      const pullTurn = mech.mode === 'pull' ? true : mech.mode === 'push' ? false : combat.round % 2 === 1
      const dist = Math.max(1, Math.min(2, mech.dist ?? 1))
      let movedAny = false
      for (const foe of activeFoes) {
        if (!foe.pos || (foe.footprint?.w ?? 1) > 1 || (foe.footprint?.h ?? 1) > 1) continue
        const d = unitGridDist(actor.pos, actor.footprint, foe.pos, foe.footprint)
        const occ = new Set<string>()
        for (const u of combat.combatants) {
          if (u.id === foe.id || !u.pos || (!host.isActive(u) && !host.isDying(u))) continue
          for (const cell of footprintCells(u.pos, u.footprint)) occ.add(posKey(cell.x, cell.y))
        }
        let nextPos: BattlePos | null = null
        if (pullTurn && d >= 3 && d <= 7) {
          const res = pullDestination(combat.grid, actor.pos, foe.pos, dist, occ, foe.footprint)
          if (res.moved > 0) nextPos = res.pos
        } else if (!pullTurn && d <= 2) {
          const res = pushDestination(combat.grid, actor.pos, foe.pos, dist, occ, foe.footprint)
          if (res.moved > 0) nextPos = res.pos
        }
        if (nextPos) {
          foe.pos = nextPos
          movedAny = true
          effects.push({
            type: 'move',
            target: foe.id,
            text: pullTurn ? `受【${db.def.name}】牽引拉近` : `受【${db.def.name}】氣流推開`,
          })
          if (mech.field_status && statuses[mech.field_status] && rng.chance(0.45)) {
            host.inflict(foe, { id: mech.field_status, turns: 1, source: actor.id }, effects, {
              combat, rng, source: actor, skipTriggers: true,
            })
          }
        }
      }
      if (movedAny) {
        effects.push({ type: 'note', target: actor.id, text: `🌊【${db.def.name}】${pullTurn ? '引力牽引戰場！' : '斥力震退近身敵人！'}` })
      }
      break
    }

    case 'glamour_stage': {
      const lustOn = (combat.lustMult ?? 0) > 0
      const gain = Math.max(2, Math.min(12, mech.lust_gain ?? 5))
      let affected = 0
      for (const foe of activeFoes) {
        if (lustOn && foe.lust !== undefined && foe.lustMax) {
          const before = foe.lust
          foe.lust = Math.min(Math.max(before, foe.lustMax - 1), before + Math.round(gain * (combat.lustMult ?? 1)))
          if (foe.lust > before) {
            affected++
            effects.push({ type: 'lust', target: foe.id, amount: foe.lust - before })
          }
        }
        const st = mech.stage_status
        if (st && statuses[st] && rng.chance(mech.status_chance ?? 0.4)) {
          // 若慾望戰鬥關閉，改施加通用戰術干擾（exposed）以保證純戰棋同樣有互動感
          const actualStatus = !lustOn && (st === 'aphrodisiac' || st === 'sensitized' || st === 'longing_dance') ? 'exposed' : st
          if (statuses[actualStatus]) {
            host.inflict(foe, { id: actualStatus, turns: 1, source: actor.id }, effects, {
              combat, rng, source: actor, skipTriggers: true,
            })
            affected++
          }
        }
      }
      if (affected > 0) {
        effects.push({ type: 'note', target: actor.id, text: `✨【${db.def.name}】${mech.log}` })
      }
      break
    }

    default:
      break
  }
}

/** 地牢層主命中敵人時的專屬機制觸發（追獵點名追傷、印記引爆、汲魂續命） */
export function runDungeonBossOnHit(
  combat: CombatState,
  rng: Rng,
  actor: Combatant,
  target: Combatant,
  ctx: { dealtDamage: number; effects: Effect[] },
  host: TriggerHost,
) {
  if (actor.side !== 'enemy' || target.side === actor.side || !isBossMechanicEnabled(actor) || !host.isActive(target)) return
  const db = dungeonBossProfileFor(actor)
  const mech = db?.def.mechanic
  if (!db || !mech) return
  const bs = ensureBossState(actor, db.key)

  if (mech.kind === 'nemesis_mark') {
    const stId = mech.mark_status ?? 'marked'
    const isMarked = bs.markedTargetId === target.id || target.statuses.some((s) => s.id === stId)
    if (isMarked) {
      if (target.statuses.some((s) => s.id === 'defending')) {
        ctx.effects.push({ type: 'note', target: target.id, text: `🛡️ ${target.name} 以嚴密防禦化解了【${db.def.name}】的追擊！` })
      } else {
        const bonus = Math.max(1, Math.min(Math.round(target.maxHp * 0.14), mech.bonus_damage ?? 3))
        const dealt = host.dealDamage(combat, rng, actor, target, [{ amount: bonus, type: actor.weapon.type, weapon: false }], ctx.effects, {
          noFlank: true,
          skipTriggers: true,
        })
        if (mech.lifesteal_ratio && dealt > 0 && host.isActive(actor)) {
          host.heal(combat, rng, actor, actor, Math.max(1, Math.round(dealt * mech.lifesteal_ratio)), ctx.effects, { isTriggered: true })
        }
        ctx.effects.push({ type: 'note', target: target.id, text: `🎯【${db.def.name}】對標記目標追加 ${bonus} 點追擊！` })
      }
    }
  } else if (mech.kind === 'detonate_mark') {
    const pStatus = mech.prime_status && statuses[mech.prime_status] ? mech.prime_status : 'burning'
    const existing = target.statuses.find((s) => s.id === pStatus)
    if (existing) {
      target.statuses = target.statuses.filter((s) => s.id !== pStatus)
      ctx.effects.push({ type: 'status_remove', target: target.id, status: statusDef(pStatus).name })
      const popDice = mech.pop_dice ?? (actor.level <= 6 ? '1d6' : actor.level <= 12 ? '2d6' : '2d8')
      const popType = mech.pop_type ?? 'fire'
      const raw = host.rollDice(rng, popDice)
      const cap = Math.max(3, Math.round(target.maxHp * (actor.level <= 5 ? 0.14 : 0.20)))
      const dmg = Math.min(cap, raw)
      host.dealDamage(combat, rng, actor, target, [{ amount: dmg, type: popType, weapon: false }], ctx.effects, {
        noFlank: true,
        skipTriggers: true,
      })
      ctx.effects.push({ type: 'note', target: target.id, text: `💥【${db.def.name}】引爆「${statusDef(pStatus).name}」印記！` })
    } else {
      host.inflict(target, { id: pStatus, turns: 2, source: actor.id }, ctx.effects, {
        combat, rng, source: actor, skipTriggers: true,
      })
    }
  } else if (mech.kind === 'soul_siphon') {
    if (bs.siphonUsedRound === combat.round || bs.siphonBlockedRound === combat.round) return
    const req = mech.required_debuff
    const hasDebuff = target.statuses.some((s) =>
      req && req !== 'any' ? s.id === req : statusDef(s.id).kind === 'debuff',
    )
    if (!hasDebuff) return
    bs.siphonUsedRound = combat.round
    const amt = Math.max(2, Math.round((mech.heal_flat ?? 6) + actor.level * (mech.scale_level ?? 0.3)))
    if (mech.to_shield) {
      actor.tempHp = Math.min(actor.maxHp, actor.tempHp + amt)
      ctx.effects.push({ type: 'note', target: actor.id, text: `🩸【${db.def.name}】汲取減益目標靈能，凝聚 ${amt} 點護盾！` })
    } else {
      host.heal(combat, rng, actor, actor, amt, ctx.effects, { isTriggered: true })
      ctx.effects.push({ type: 'note', target: actor.id, text: `🩸【${db.def.name}】汲取生機回復 ${amt} 點生命！` })
    }
  }
}

/** 地牢層主受到傷害時的專屬反制與弱點破除（破甲側襲、鏡像反擊、屬性打斷蓄能、近戰反濺、不屈殘旗） */
export function runDungeonBossOnDamaged(
  combat: CombatState,
  rng: Rng,
  attacker: Combatant | null,
  target: Combatant,
  ctx: { damageTypes: string[]; flank: FlankKind; effects: Effect[] },
  host: TriggerHost,
) {
  if (target.side !== 'enemy' || !isBossMechanicEnabled(target) || !host.isActive(target)) return
  const db = dungeonBossProfileFor(target)
  const mech = db?.def.mechanic
  if (!db || !mech) return
  const bs = ensureBossState(target, db.key)
  const hitCounter = !!mech.counter_element && ctx.damageTypes.includes(mech.counter_element)

  // 1) 方位甲冑被側襲／背襲或弱點屬性擊中：破甲暴露！
  if (mech.kind === 'directional_guard' && (ctx.flank === 'back' || ctx.flank === 'side' || hitCounter)) {
    if (!target.statuses.some((s) => s.id === 'exposed')) {
      host.inflict(target, { id: 'exposed', turns: mech.flank_expose_turns ?? 1, source: attacker?.id ?? target.id }, ctx.effects, {
        combat, rng, source: attacker, skipTriggers: true,
      })
      ctx.effects.push({
        type: 'note',
        target: target.id,
        text: `🔓【${db.def.name}・破綻洞開】${hitCounter ? `遭受${damageTypeName(mech.counter_element!)}克制重擊` : '遭側背繞襲'}，護甲破綻暴露！`,
      })
    }
  }

  // 2) 蓄能計量被弱點屬性打斷
  if (mech.kind === 'charge_gauge' && hitCounter && (bs.gaugeStacks ?? 0) > 0) {
    bs.gaugeStacks = 0
    bs.pendingApPenalty = Math.max(bs.pendingApPenalty, 1)
    ctx.effects.push({
      type: 'note',
      target: target.id,
      text: `❄️【${mech.gauge_name ?? db.def.name}・反制打斷】${damageTypeName(mech.counter_element!)}精準命中，蓄能清零且下回合 AP -1！`,
    })
  }

  // 3) 汲魂／魅惑舞台被克制屬性壓制
  if (mech.kind === 'soul_siphon' && hitCounter && bs.siphonBlockedRound !== combat.round) {
    bs.siphonBlockedRound = combat.round
    ctx.effects.push({
      type: 'note',
      target: target.id,
      text: `✨【${db.def.name}・聖潔壓制】${damageTypeName(mech.counter_element!)}封鎖了首領本輪的汲魂續命！`,
    })
  }
  if (mech.kind === 'glamour_stage' && hitCounter && !target.statuses.some((s) => s.id === 'exposed')) {
    host.inflict(target, { id: 'exposed', turns: 1, source: attacker?.id ?? target.id }, ctx.effects, {
      combat, rng, source: attacker, skipTriggers: true,
    })
    ctx.effects.push({ type: 'note', target: target.id, text: `✨【${db.def.name}・幻魅破除】氣場動搖，露出破綻！` })
  }

  // 4) 鏡像反擊（每輪限 1 次；背襲、首領受控／沉默時不觸發）
  if (
    mech.kind === 'mirror_counter'
    && attacker
    && attacker.side !== target.side
    && host.isActive(attacker)
    && ctx.flank !== 'back'
    && bs.mirrorUsedRound !== combat.round
  ) {
    const ctrl = host.controls(target)
    if (!ctrl.has('stun') && !ctrl.has('silence')) {
      bs.mirrorUsedRound = combat.round
      const raw = Math.round((mech.flat ?? 3) + target.level * (mech.scale_level ?? 0.25))
      const cap = Math.max(2, Math.round(attacker.maxHp * (target.level <= 5 ? 0.10 : 0.14)))
      let reflectDmg = Math.min(cap, raw)
      if (target.level <= 5 && attacker.hp > 1) reflectDmg = Math.min(reflectDmg, attacker.hp - 1)
      if (reflectDmg > 0) {
        const dType = mech.damage_type ?? 'psychic'
        if (dType === 'lust') {
          if ((combat.lustMult ?? 0) > 0 && attacker.lust !== undefined && attacker.lustMax) {
            const before = attacker.lust
            attacker.lust = Math.min(Math.max(before, attacker.lustMax - 1), before + reflectDmg)
            if (attacker.lust > before) ctx.effects.push({ type: 'lust', target: attacker.id, amount: attacker.lust - before })
          }
        } else {
          host.dealDamage(combat, rng, target, attacker, [{ amount: reflectDmg, type: dType, weapon: false }], ctx.effects, {
            noFlank: true,
            skipTriggers: true,
          })
        }
        ctx.effects.push({ type: 'note', target: attacker.id, text: `🪞【${db.def.name}】正面鏡像反射！（繞至背後攻擊可破解）` })
      }
    }
  }

  // 5) 受擊反濺（僅對 1 格內無護盾近戰生效，每位攻擊者每回合限 1 次）
  if (
    mech.kind === 'reactive_thorns'
    && attacker
    && attacker.side !== target.side
    && host.isActive(attacker)
    && attacker.tempHp <= 0
  ) {
    const isClose = !combat.grid || !attacker.pos || !target.pos
      || unitGridDist(attacker.pos, attacker.footprint, target.pos, target.footprint) <= 1
    const hitList = (bs.thornsHitTurn ??= [])
    if (isClose && !hitList.includes(attacker.id)) {
      hitList.push(attacker.id)
      const raw = Math.round((mech.flat ?? 2) + target.level * (mech.scale_level ?? 0.2))
      const cap = Math.max(1, Math.round(attacker.maxHp * (target.level <= 5 ? 0.09 : 0.12)))
      let splash = Math.min(cap, raw)
      if (target.level <= 5 && attacker.hp > 1) splash = Math.min(splash, attacker.hp - 1)
      const dType = mech.damage_type ?? 'piercing'
      if (splash > 0) {
        if (dType === 'lust') {
          if ((combat.lustMult ?? 0) > 0 && attacker.lust !== undefined && attacker.lustMax) {
            const before = attacker.lust
            attacker.lust = Math.min(Math.max(before, attacker.lustMax - 1), before + splash)
            if (attacker.lust > before) ctx.effects.push({ type: 'lust', target: attacker.id, amount: attacker.lust - before })
          }
        } else {
          host.dealDamage(combat, rng, target, attacker, [{ amount: splash, type: dType, weapon: false }], ctx.effects, {
            noFlank: true,
            skipTriggers: true,
          })
        }
        if (mech.inflict_status && statuses[mech.inflict_status] && rng.chance(mech.inflict_chance ?? 0.35)) {
          const st = (combat.lustMult ?? 0) === 0 && mech.inflict_status === 'sensitized' ? 'hindered' : mech.inflict_status
          if (statuses[st]) {
            host.inflict(attacker, { id: st, turns: 1, source: target.id }, ctx.effects, {
              combat, rng, source: target, skipTriggers: true,
            })
          }
        }
        ctx.effects.push({ type: 'note', target: attacker.id, text: `🌵【${db.def.name}】近身反濺！（遠程攻擊或護盾可免疫）` })
      }
    }
  }

  // 6) 不屈殘旗／回溯重組（每場戰鬥限 1 次）
  if (mech.kind === 'undying_rally' && !bs.rallyTriggered) {
    const pct = (target.hp / Math.max(1, target.maxHp)) * 100
    if (pct <= (mech.trigger_hp_pct ?? 30)) {
      bs.rallyTriggered = true
      if (mech.heal_ratio && mech.heal_ratio > 0) {
        const hAmt = Math.max(4, Math.round(target.maxHp * mech.heal_ratio))
        host.heal(combat, rng, target, target, hAmt, ctx.effects, { isTriggered: true })
      }
      const shAmt = Math.max(8, Math.round(target.maxHp * (mech.shield_ratio ?? 0.10)))
      target.tempHp = Math.max(target.tempHp, shAmt)
      if (mech.buff_status && statuses[mech.buff_status]) {
        host.inflict(target, { id: mech.buff_status, turns: mech.buff_turns ?? 2, source: target.id }, ctx.effects, {
          combat, rng, source: target, skipTriggers: true,
        })
      }
      ctx.effects.push({ type: 'note', target: target.id, text: `🚩【${db.def.name}】${mech.log}（展開 ${shAmt} 點不屈護盾！）` })
    }
  }
}

/** 隨從陣亡時檢查場上【軍陣／共生護衛】首領的破陣或狂怒反應 */
export function runDungeonBossOnAllyDeath(
  combat: CombatState,
  deadUnit: Combatant,
  effects: Effect[],
  rng?: Rng,
  host?: TriggerHost,
) {
  if (deadUnit.side !== 'enemy') return
  for (const boss of combat.combatants) {
    if (boss.side !== 'enemy' || boss.id === deadUnit.id || !isBossMechanicEnabled(boss) || boss.hp <= 0 || boss.fled) continue
    const db = dungeonBossProfileFor(boss)
    const mech = db?.def.mechanic
    if (!db || !mech || mech.kind !== 'pack_bond') continue
    const bs = ensureBossState(boss, db.key)
    if (bs.packBroken) continue

    const stillHasEscorts = combat.combatants.some(
      (u) => u.side === boss.side && u.id !== boss.id && u.id !== deadUnit.id && u.hp > 0 && !u.fled && u.vitalState !== 'downed',
    )
    if (stillHasEscorts) continue

    bs.packActive = false
    bs.packBroken = true
    if (mech.guard_hit) {
      boss.baseMods.hit = (boss.baseMods.hit ?? 0) - mech.guard_hit
    }
    if (mech.on_break === 'enrage') {
      const dmgGain = boss.level <= 6 ? 2 : 3
      boss.baseMods.damage = (boss.baseMods.damage ?? 0) + dmgGain
      boss.ap = Math.min(boss.apMax + 1, boss.ap + 1)
      if (rng && host && statuses.raging) {
        host.inflict(boss, { id: 'raging', turns: 2, source: boss.id }, effects, {
          combat, rng, source: boss, skipTriggers: true,
        })
      }
      effects.push({ type: 'note', target: boss.id, text: `🐺【${db.def.name}・孤狼狂怒】隨從盡墨，${boss.name} 爆發孤注一擲的凶性（傷害 +${dmgGain}、AP +1）！` })
    } else {
      if (rng && host && statuses.exposed) {
        host.inflict(boss, { id: 'exposed', turns: 2, source: boss.id }, effects, {
          combat, rng, source: boss, skipTriggers: true,
        })
      }
      effects.push({ type: 'note', target: boss.id, text: `💥【${db.def.name}・軍陣瓦解】護衛全滅，${boss.name} 失去掩護並露出破綻！` })
    }
  }
}

/** 產出地牢層主專屬機制的即時 UI 狀態徽章（讓玩家在戰場 HUD 一眼看懂機制與破解法） */
export function dungeonBossBadgesOf(c: Combatant): PassiveBadge[] {
  const db = dungeonBossProfileFor(c)
  const mech = db?.def.mechanic
  if (!db || !mech || !isBossMechanicEnabled(c)) return []
  const bs = c.bossState
  const title = `【${db.def.name}】${db.def.summary ?? mech.log}`

  switch (mech.kind) {
    case 'charge_gauge': {
      const cur = bs?.gaugeStacks ?? 0
      const maxS = Math.max(2, mech.max_stacks ?? 3)
      return [{
        key: `db_${db.key}`,
        label: `${mech.gauge_name ?? db.def.name} ${cur}/${maxS}`,
        title,
        tone: cur + 1 >= maxS ? 'ready' : 'charge',
      }]
    }
    case 'stance_cycle':
      return [{
        key: `db_${db.key}`,
        label: `${db.def.name}・${bs?.stanceLabel ?? mech.odd_label ?? '輪轉'}`,
        title,
        tone: 'buff',
      }]
    case 'pack_bond':
      return [{
        key: `db_${db.key}`,
        label: bs?.packBroken
          ? `${db.def.name}・${mech.on_break === 'enrage' ? '狂怒' : '破陣'}`
          : `${db.def.name}・護衛中`,
        title,
        tone: bs?.packBroken ? 'ready' : 'buff',
      }]
    case 'undying_rally':
      return [{
        key: `db_${db.key}`,
        label: bs?.rallyTriggered ? `${db.def.name}・已觸發` : db.def.name,
        title,
        tone: bs?.rallyTriggered ? 'charge' : 'buff',
      }]
    default:
      return [{
        key: `db_${db.key}`,
        label: db.def.name,
        title,
        tone: 'buff',
      }]
  }
}

/** 檢查並在首領血量跨越門檻時觸發轉階段（含護盾、淨化、增幅、範圍衝擊波；地牢淺層低級首領自動柔化數值） */
export function checkBossPhaseTransition(
  combat: CombatState,
  rng: Rng,
  target: Combatant,
  effects: Effect[],
  host: TriggerHost,
) {
  if (target.side !== 'enemy' || target.hp <= 0 || target.maxHp <= 0 || !isBossMechanicEnabled(target)) return
  const profile = bossProfileFor(target)
  if (!profile) return

  const bs = ensureBossState(target, profile.key)
  const isWorldBoss = !!target.headliner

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
      const minHeal = isWorldBoss ? 10 : Math.max(4, target.level)
      const healAmt = Math.max(minHeal, Math.round(target.maxHp * phase.heal_ratio))
      const before = target.hp
      target.hp = Math.min(target.maxHp, target.hp + healAmt)
      if (target.hp > before) {
        phaseEffects.push({ type: 'heal', target: target.id, amount: target.hp - before })
      }
    }

    // 3. 展開相位護盾（低等級地牢首領按等級平滑下調護盾下限，確保新手小隊 1-2 擊即可破盾獲益！）
    const minShield = isWorldBoss ? 20 : Math.max(8, Math.round(target.level * 1.5))
    const shieldAmt = Math.max(minShield, Math.round(target.maxHp * phase.shield_ratio))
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

    // 5. 轉階段全場衝擊波（地牢淺層低級首領嚴格壓低比例上限，絕不越級秒殺）
    if (phase.shockwave) {
      const sw = phase.shockwave
      const foes = combat.combatants.filter((u) => u.side === 'party' && host.isActive(u))
      const offFactor = Math.max(1, (1 + (target.offense.all ?? 0)) * (target.dmgMult ?? 1))
      const maxHpCapRatio = isWorldBoss ? 0.20 : target.level <= 5 ? 0.11 : target.level <= 10 ? 0.15 : 0.18
      const minDmgFloor = isWorldBoss ? 6 : target.level <= 5 ? 2 : 4
      const rollScale = isWorldBoss ? 0.55 : target.level <= 5 ? 0.42 : 0.50
      for (const foe of foes) {
        const rawRoll = host.rollDice(rng, sw.dice) + Math.round(target.level * (sw.scale_level ?? 0.4))
        const desiredFinal = Math.max(minDmgFloor, Math.min(Math.round(foe.maxHp * maxHpCapRatio), Math.round(rawRoll * rollScale)))
        const normalized = Math.max(1, Math.round(desiredFinal / offFactor))
        host.dealDamage(
          combat,
          rng,
          target,
          foe,
          [{ amount: normalized, type: sw.type, weapon: false }],
          phaseEffects,
          { aoe: true, noFlank: true, skipTriggers: true },
        )
        if (sw.status && statuses[sw.status] && host.isActive(foe)) {
          const inst: StatusInstance = { id: sw.status, turns: sw.turns ?? 1, source: target.id }
          host.inflict(foe, inst, phaseEffects, { combat, rng, source: target, skipTriggers: true })
        }
      }
    }

    // 6. 轉階段增援召喚（若有設定 summon）
    if (phase.summon && host.summon) {
      host.summon(combat, rng, target, phase.summon, phaseEffects, `轉階段增援・${phase.title}`)
    }

    effects.push(...phaseEffects)
    // 單次傷害最多觸發一道階段門檻，避免連續跨兩階造成雙重衝擊波
    break
  }
}

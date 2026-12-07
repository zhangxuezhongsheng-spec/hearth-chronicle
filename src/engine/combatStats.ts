// 戰後數據小戰報統計（純函式，從 combat.timeline 與 combatants 計算 MVP 榜單）：
// - MVP（綜合表現最高）
// - 最高輸出（造成最多對敵傷害）
// - 最高承傷（承受最多傷害）
// - 最多最後一擊（擊殺／擊倒敵人最多）
// - 友方傷害統計（誰造成了友軍誤傷、幾次、總傷害）

import type { CombatState } from './combat'

export interface UnitCombatStat {
  id: string
  name: string
  side: 'party' | 'enemy'
  autoAlly?: boolean
  damageDealt: number
  damageTaken: number
  healingDone: number
  kills: number
  friendlyFireCount: number
  friendlyFireDamage: number
  flankHits: number
  mvpScore: number
}

export interface CombatMvpSummary {
  rounds: number
  skipped: boolean
  mvp: UnitCombatStat | null
  topDamage: UnitCombatStat | null
  topTank: UnitCombatStat | null
  topKiller: UnitCombatStat | null
  friendlyFireOffenders: UnitCombatStat[]
  totalFriendlyFireCount: number
  totalFriendlyFireDamage: number
  byUnit: UnitCombatStat[]
}

export function computeCombatSummary(combat: CombatState): CombatMvpSummary {
  const map = new Map<string, UnitCombatStat>()
  for (const c of combat.combatants) {
    map.set(c.id, {
      id: c.id,
      name: c.name,
      side: c.side,
      autoAlly: c.autoAlly,
      damageDealt: 0,
      damageTaken: 0,
      healingDone: 0,
      kills: 0,
      friendlyFireCount: 0,
      friendlyFireDamage: 0,
      flankHits: 0,
      mvpScore: 0,
    })
  }

  for (const entry of combat.timeline) {
    const actorStat = map.get(entry.actor)
    const effects = entry.effects ?? []
    let ffDmgInEntry = 0

    if (entry.flank && actorStat && effects.some((e) => e.type === 'damage' && (e.amount ?? 0) > 0)) {
      actorStat.flankHits += 1
    }

    for (const eff of effects) {
      if (eff.type === 'damage' && eff.target && (eff.amount ?? 0) > 0) {
        const amt = eff.amount!
        const tgtStat = map.get(eff.target)
        if (tgtStat) tgtStat.damageTaken += amt
        if (actorStat) {
          if (entry.friendlyFire || (tgtStat && tgtStat.side === actorStat.side && tgtStat.id !== actorStat.id)) {
            ffDmgInEntry += amt
          } else if (!tgtStat || tgtStat.id !== actorStat.id) {
            actorStat.damageDealt += amt
          }
        }
      } else if (eff.type === 'heal' && (eff.amount ?? 0) > 0 && actorStat) {
        actorStat.healingDone += eff.amount!
      } else if (eff.type === 'status_add' && eff.target && (eff.status === '死亡' || eff.status === '倒下')) {
        const tgtStat = map.get(eff.target)
        if (actorStat && tgtStat && tgtStat.side !== actorStat.side) {
          actorStat.kills += 1
        }
      }
    }

    if (ffDmgInEntry > 0 && actorStat) {
      actorStat.friendlyFireCount += 1
      actorStat.friendlyFireDamage += ffDmgInEntry
    }
  }

  const all = [...map.values()]
  for (const s of all) {
    s.mvpScore = Math.round(
      s.damageDealt
      + s.healingDone * 1.15
      + s.kills * 28
      + s.damageTaken * 0.25
      + s.flankHits * 6
      - s.friendlyFireDamage * 0.5,
    )
  }

  // MVP 與各項主要榮譽以我方（含合戰友軍）為主；若無數據則回退全場
  const partyStats = all.filter((s) => s.side === 'party')
  const pool = partyStats.length ? partyStats : all

  const pickMax = (list: UnitCombatStat[], fn: (s: UnitCombatStat) => number): UnitCombatStat | null => {
    let best: UnitCombatStat | null = null
    let bestVal = 0
    for (const s of list) {
      const v = fn(s)
      if (v > bestVal) {
        bestVal = v
        best = s
      }
    }
    return best
  }

  const mvp = pickMax(pool, (s) => s.mvpScore) ?? pool[0] ?? null
  const topDamage = pickMax(pool, (s) => s.damageDealt)
  const topTank = pickMax(pool, (s) => s.damageTaken)
  const topKiller = pickMax(pool, (s) => s.kills)
  const friendlyFireOffenders = all
    .filter((s) => s.friendlyFireCount > 0)
    .sort((a, b) => b.friendlyFireDamage - a.friendlyFireDamage || b.friendlyFireCount - a.friendlyFireCount)

  return {
    rounds: combat.round,
    skipped: !!combat.skipped,
    mvp,
    topDamage,
    topTank,
    topKiller,
    friendlyFireOffenders,
    totalFriendlyFireCount: friendlyFireOffenders.reduce((sum, s) => sum + s.friendlyFireCount, 0),
    totalFriendlyFireDamage: friendlyFireOffenders.reduce((sum, s) => sum + s.friendlyFireDamage, 0),
    byUnit: all,
  }
}

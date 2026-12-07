import { act, actorReachable, currentActor, finishCombat, gridDist, isActive, validTargets } from '@/engine/combat'
import { combatRules } from '@/engine/data'
import type { GameState } from '@/engine/types'

/** 每位隊員都自動走進射程並用武器攻擊第一個敵人，行動點不夠就結束回合，直到戰鬥結束。 */
export function fightToEnd(state: GameState) {
  if (state.combat?.phase === 'deploy') act(state, { type: 'deploy_confirm' })
  for (let i = 0; i < 500 && state.combat?.status === 'ongoing'; i++) {
    const combat = state.combat
    const actor = currentActor(combat)!
    const target = validTargets(combat, actor.id)[0]
    if (target && actor.ap >= combatRules.action_costs.weapon_attack) {
      act(state, { type: 'attack', target: target.id })
      continue
    }
    // 射程外：自動往最近的敵人移動（必要時疾跑）
    const foes = combat.combatants.filter((c) => c.side === 'enemy' && isActive(c) && c.pos)
    const foe = foes[0]
    if (foe?.pos && actor.pos) {
      const reach = [...actorReachable(combat, actor).values()]
      if (reach.length > 0) {
        reach.sort((a, b) => gridDist(a, foe.pos!) - gridDist(b, foe.pos!))
        const best = reach[0]!
        if (gridDist(best, foe.pos) < gridDist(actor.pos, foe.pos)) {
          act(state, { type: 'move', x: best.x, y: best.y })
          continue
        }
      }
      if (!actor.dashed && actor.ap >= 1) {
        act(state, { type: 'dash' })
        continue
      }
    }
    act(state, { type: 'end_turn' })
  }
  if (state.combat?.status === 'ongoing') throw new Error('combat did not end')
  return finishCombat(state)
}

// 世界地圖直接選點啟程：統一計算航線船資、途經地點、奴隸許可期限與可否啟程的規則校驗
import { locationById } from '@/engine/data'
import { canTravelHere, currentArea } from '@/engine/grid'
import { homeDeadline } from '@/engine/masterHome'
import { formatMoney } from '@/engine/money'
import { pcOf } from '@/engine/party'
import { pcTagMult } from '@/engine/pcTags'
import { blockingNode } from '@/engine/story'
import { locationLockReason } from '@/engine/storyFlags'
import { legFare } from '@/engine/travel'
import type { GameState } from '@/engine/types'
import type { Path } from '@/engine/world'

export interface WorldTravelEval {
  canTravel: boolean
  reason: string
  perPersonFare: number
  totalFare: number
  partySize: number
  viaText: string
  overdue: '' | 'will' | 'may'
  overdueHint: string
}

export function evaluateWorldMapTravel(
  state: GameState | null | undefined,
  destId: string,
  path: Path | null,
): WorldTravelEval {
  const empty: WorldTravelEval = {
    canTravel: false,
    reason: '',
    perPersonFare: 0,
    totalFare: 0,
    partySize: 1,
    viaText: '',
    overdue: '',
    overdueHint: '',
  }
  if (!state) return { ...empty, reason: '尚未載入存檔' }
  if (!destId || destId === state.location) return { ...empty, reason: '已身處此地' }
  const lockReason = locationLockReason(state, destId)
  if (lockReason) return { ...empty, reason: lockReason }
  if (!path || path.legs.length === 0) return { ...empty, reason: '尚未探明直達航線' }

  const partySize = Math.max(1, state.party.length)
  const mult = pcTagMult(pcOf(state), 'fare_mult')
  const baseFare = path.legs.reduce((sum, l) => sum + legFare(l), 0)
  const perPersonFare = Math.round(baseFare * mult)
  const totalFare = Math.round(baseFare * partySize * mult)
  const viaText = path.legs.slice(0, -1).map((l) => locationById(l.to).name).join('、')

  let overdue: '' | 'will' | 'may' = ''
  let overdueHint = ''
  const deadline = homeDeadline(state)
  if (deadline && !deadline.atHome) {
    const leftDays = deadline.hoursLeft / 24
    if (leftDays <= 0) {
      overdueHint = `離家已逾期 ${Math.round(-leftDays * 10) / 10} 天`
    } else if (path.days[0] > leftDays) {
      overdue = 'will'
      overdueHint = `會超過主人許可（剩 ${Math.round(leftDays * 10) / 10} 天）`
    } else if (path.days[1] > leftDays) {
      overdue = 'may'
      overdueHint = `可能超過主人許可（剩 ${Math.round(leftDays * 10) / 10} 天）`
    }
  }

  const baseInfo = { perPersonFare, totalFare, partySize, viaText, overdue, overdueHint }

  if (state.combat) return { ...baseInfo, canTravel: false, reason: '戰鬥中無法啟程' }
  if (state.road) return { ...baseInfo, canTravel: false, reason: '目前已在旅途中' }
  if (state.standoff) return { ...baseInfo, canTravel: false, reason: '僵持對峙中，需先解決' }
  if (
    state.pendingAction
    || state.pendingMasterEvent
    || state.roadEvent
    || state.townEvent
    || state.dungeonEvent
    || state.leadEvent
    || state.pregnancyEvent
    || state.pendingBirth
    || state.pendingBroodBirth
    || state.parasiteEvent
    || blockingNode(state)
  ) {
    return { ...baseInfo, canTravel: false, reason: '請先處理眼前的事件' }
  }

  const area = currentArea(state)
  if (area.kind === 'side') return { ...baseInfo, canTravel: false, reason: '需先離開當前臨時地點' }
  if (area.kind === 'special') return { ...baseInfo, canTravel: false, reason: '需先離開當前特殊場所' }
  if (area.kind === 'dungeon' && !canTravelHere(state)) {
    return { ...baseInfo, canTravel: false, reason: '需先返回地下城出口方可啟程' }
  }

  if (totalFare > state.money_cc) {
    return { ...baseInfo, canTravel: false, reason: `船資不足（全隊需 ${formatMoney(totalFare)}）` }
  }

  return { ...baseInfo, canTravel: true, reason: '' }
}

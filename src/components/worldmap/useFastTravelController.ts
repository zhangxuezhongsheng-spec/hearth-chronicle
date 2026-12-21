import { computed, ref, shallowRef, toRaw, watch } from 'vue'
import { shortestPath, type Path } from '@/engine/world'
import { openFor } from '@/engine/storyFlags'
import { ROAD_KEY, roadJourneySnapshot, type RoadJourneySnapshot, type RoadScoutInfo } from '@/engine/road'
import { pickTravelActivity } from '@/engine/travelActivities'
import { useGame } from '@/stores/game'

/** 正式遭遇事件彈出後的默認倒計時秒數（時間屆滿未點「參與事件」則自動默認不參與、繼續趕路） */
export const ENCOUNTER_DECISION_SECONDS = 10

export interface FastTravelCameraCue {
  wx: number
  wz: number
  dist: number
  pitch: number
  forceFollow: boolean
}

/**
 * 類《天國：拯救》3D 大世界地圖自動快速旅行控制器：
 * - 啟程後角色自動沿真實 3D 官道／航線向終點平滑前進，驅動頂部機械刻度鐘轉動
 * - 未觸發正式事件時，在頂部刻度鐘下方滾動顯示預設旅途日常片段（欣賞風景、和隊友聊天打趣、找路、喝酒等）並記錄供旅途結束後統一發給 AI
 * - 前方偵察到正式事件／伏擊時（每日 10% 觸發）：自動放慢行軍速度、拉近鏡頭聚焦主角位置，並在右側彈出帶倒計時條的《魔獸爭霸3》事件懸浮窗
 * - 選擇「不參與」或倒計時結束：繞過事件恢復行軍速度繼續前行
 * - 選擇「參與」：進入隨機生成的局部遭遇地圖（side），完成事件／戰鬥離開出口後無縫回到大世界繼續移動
 */
export function useFastTravelController(options?: {
  onFocusTraveler?: (cue: FastTravelCameraCue) => void
  onArrived?: (destinationId: string) => void
}) {
  const game = useGame()

  /** 當前道路格 x 至下一格 x+1 之間的連續插值 [0, 1) */
  const subStep = ref(0)
  /** 行軍倍速：1x 常速、2x 急行軍 */
  const speedMode = ref<1 | 2>(1)
  const pausedByUser = ref(false)
  /** 是否正處於「發現事件 -> 減速聚焦」階段 */
  const slowingForEvent = ref(false)
  /** 當前彈出於右側等待玩家選擇「參與 / 不參與」的遭遇事件 */
  const activeEncounter = shallowRef<RoadScoutInfo | null>(null)
  /** 右側遭遇事件剩餘倒計時秒數（0 表示未啟動或已屆滿） */
  const encounterCountdownLeft = ref(0)
  /** 玩家按 WASD 主動平移大世界鏡頭時暫時解除死鎖跟隨；遭遇事件或點「跟隨主角」時自動恢復 */
  const followTraveler = ref(true)
  /** 頂部刻度鐘下方滾動顯示的當前旅途日常活動文案 */
  const currentAmbientActivity = ref('')
  const ambientActivitySeq = ref(0)

  let lastKnownCellX = -1
  let lastJourneyKey = ''
  let focusSentForCell = -1
  let ambientCooldown = 0
  let stuckMoveCount = 0
  let subStepRaw = 0
  let encounterCountdownRaw = 0
  let cachedScoutKey = ''
  let cachedScoutResult: RoadScoutInfo | null = null
  const recentAmbientTexts: string[] = []

  function setSubStep(next: number) {
    subStepRaw = next
    if (subStep.value !== next) subStep.value = next
  }

  function invalidateScoutCache() {
    cachedScoutKey = ''
    cachedScoutResult = null
  }

  function resetEncounterCountdown(seconds = 0) {
    encounterCountdownRaw = seconds
    if (encounterCountdownLeft.value !== seconds) {
      encounterCountdownLeft.value = seconds
    }
  }

  /** 純路由鍵（僅隨起點／終點變化，與 60fps subStep 完全隔離） */
  const routeKey = computed(() => {
    const r = game.state?.road
    return r ? `${r.from}|${r.to}` : ''
  })

  /** 是否正處於大世界官道路段（獨立於 subStep，不隨 60fps 行進失效） */
  const isOnWorldMap = computed(() => {
    const s = game.state
    return !!s?.road && !s.side && !s.special && !s.combat && game.area.kind === 'road'
  })

  const journey = computed<RoadJourneySnapshot | null>(() => {
    // 訂閱時間、位置與旅途紀事變動
    void game.state?.time.day
    void game.state?.time.hour
    void game.state?.position?.x
    void game.state?.position?.area
    void game.state?.side
    void game.state?.road?.log?.length
    void game.state?.road?.timeline.length
    return roadJourneySnapshot(game.state, subStep.value)
  })

  const isFastTravelling = computed(() => !!game.state?.road)
  const isMovingOnWorldMap = isOnWorldMap

  /** 非響應式讀取當前格內平滑流逝天數，供 3D 大世界 NPC 旅人 60fps 連續推進而不觸發 Vue computed 連鎖重算 */
  function getSubElapsedDays(): number {
    const rawState = game.state ? toRaw(game.state) : null
    if (!rawState?.road || rawState.side || rawState.special || rawState.combat) return 0
    const area = rawState.areas?.[ROAD_KEY]
    if (!area || rawState.position?.area !== ROAD_KEY) return 0
    const cellIndex = Math.max(0, Math.min(area.cells.length - 1, rawState.position.x))
    const nextCell = area.cells[Math.min(area.cells.length - 1, cellIndex + 1)]
    if (!nextCell?.road || nextCell.road.paid) return 0
    const clampedSub = Math.max(0, Math.min(0.999, subStepRaw))
    return (nextCell.road.hours * clampedSub) / 24
  }

  const encounterCountdownRatio = computed(() => {
    if (!activeEncounter.value || ENCOUNTER_DECISION_SECONDS <= 0) return 0
    return Math.max(0, Math.min(1, encounterCountdownLeft.value / ENCOUNTER_DECISION_SECONDS))
  })

  const activeRoutePath = computed<Path | null>(() => {
    const key = routeKey.value
    const st = game.state
    if (!key || !st) return null
    void st.flags
    void st.party[0]?.level
    const sep = key.indexOf('|')
    const fromId = key.slice(0, sep)
    const toId = key.slice(sep + 1)
    return shortestPath(fromId, toId, openFor(toRaw(st)))
  })

  function rollNextAmbientActivity(j: RoadJourneySnapshot | null) {
    const s = game.state
    if (!s?.road || !j) return
    const companions = s.party.filter((m) => !m.isPlayer && m.hp > 0).map((m) => m.name)
    const text = pickTravelActivity({
      companions,
      mode: j.legMode,
      worldHour: j.currentWorldHour,
      recentTexts: recentAmbientTexts,
    })
    recentAmbientTexts.push(text)
    if (recentAmbientTexts.length > 14) recentAmbientTexts.shift()
    currentAmbientActivity.value = text
    ambientActivitySeq.value++
    game.noteTravelAmbient(text)
  }

  // 偵測新啟程或從局部遭遇地圖（side）返回大世界
  watch(
    () => {
      const s = game.state
      if (!s?.road) return ''
      return `${s.road.from}->${s.road.to}|side:${s.side?.area ?? 'none'}`
    },
    (key, prevKey) => {
      invalidateScoutCache()
      if (!key) {
        setSubStep(0)
        slowingForEvent.value = false
        activeEncounter.value = null
        resetEncounterCountdown(0)
        currentAmbientActivity.value = ''
        ambientCooldown = 0
        recentAmbientTexts.length = 0
        lastKnownCellX = -1
        focusSentForCell = -1
        lastJourneyKey = ''
        return
      }
      const baseKey = key.split('|side:')[0]!
      const prevBase = (prevKey ?? '').split('|side:')[0]!
      if (baseKey !== prevBase || !lastJourneyKey) {
        // 全新啟程
        setSubStep(0)
        pausedByUser.value = false
        slowingForEvent.value = false
        activeEncounter.value = null
        resetEncounterCountdown(0)
        followTraveler.value = true
        focusSentForCell = -1
        recentAmbientTexts.length = 0
        ambientCooldown = 1.8
        rollNextAmbientActivity(roadJourneySnapshot(game.state, 0))
      } else if (prevKey?.includes('|side:') && !prevKey.endsWith('|side:none') && key.endsWith('|side:none')) {
        // 剛從隨機生成的局部遭遇地圖返回大世界！重置子步進並恢復跟隨主角繼續向終點行軍
        setSubStep(0)
        slowingForEvent.value = false
        activeEncounter.value = null
        resetEncounterCountdown(0)
        followTraveler.value = true
        ambientCooldown = 1.6
        rollNextAmbientActivity(roadJourneySnapshot(game.state, 0))
      }
      lastJourneyKey = key
    },
    { immediate: true },
  )

  function hasExternalBlocker(): boolean {
    const s = game.state
    if (!s) return true
    return !!(
      s.combat ||
      s.side ||
      s.special ||
      s.roadEvent ||
      s.pendingMasterEvent ||
      s.parasiteEvent ||
      s.pregnancyEvent ||
      s.pendingBirth ||
      s.pendingChildNaming ||
      s.pendingBroodBirth ||
      s.pendingDefeat ||
      s.pendingMark ||
      s.pendingCutscene ||
      s.trapLure ||
      s.leadEvent ||
      s.dungeonEvent ||
      s.standoff ||
      s.captives?.npcs.length ||
      s.pendingJoins?.length ||
      s.pendingAction ||
      game.judging
    )
  }

  /** 每幀推進快速旅行狀態機（由 Tabletop3DScene 或 WorldMap3D 的 RAF 迴圈調用） */
  function tickFastTravel(
    rawDt: number,
    travelerPose?: { wx: number; wz: number } | null,
  ) {
    if (!(rawDt > 0)) return
    const dt = Math.min(0.08, rawDt)
    const s = game.state
    const j = journey.value
    if (!s?.road || !j || !j.onWorldMap) return
    // 清理旅途中不該殘留的城鎮事件，避免 blockedMove 靜默攔住 roadMove 導致大世界卡死
    if (s.townEvent) delete s.townEvent
    if (hasExternalBlocker()) return

    const curX = j.cellIndex
    if (curX !== lastKnownCellX) {
      lastKnownCellX = curX
      stuckMoveCount = 0
    }

    // 若已站在終點格（或超出最後一格）卻尚未結算抵達，直接收尾抵達
    if (curX >= j.totalCells) {
      const destBefore = s.road.to
      try {
        game.arriveJourney()
      } catch {
        // 容錯：結算異常不應拖死 RAF
      }
      if (!game.state?.road) {
        invalidateScoutCache()
        setSubStep(0)
        slowingForEvent.value = false
        activeEncounter.value = null
        resetEncounterCountdown(0)
        stuckMoveCount = 0
        options?.onArrived?.(destBefore)
      }
      return
    }

    // 檢查下一格是否有需要停車詢問「參與 / 不參與」的遭遇事件（依格鍵快取，杜絕每格 60fps 重複偵察與 NPC 偶遇重擲）
    const nextCell = s.areas?.[ROAD_KEY]?.cells[curX + 1]
    const scoutKey = `${s.road.from}|${s.road.to}|${curX}|${nextCell?.kind ?? ''}|${nextCell?.done ? 1 : 0}|${nextCell?.event?.template ?? nextCell?.event?.story ?? ''}|${nextCell?.group?.length ?? 0}|${s.road.pendingNpcMeeting?.npcId ?? ''}|${s.roadEvent?.template ?? ''}`
    let scout: RoadScoutInfo | null
    if (scoutKey === cachedScoutKey) {
      scout = cachedScoutResult
    } else {
      scout = game.peekRoadEncounter()
      cachedScoutKey = scoutKey
      cachedScoutResult = scout
    }
    if (scout) {
      const alreadyPopped = activeEncounter.value?.cellIndex === scout.cellIndex
      if (!alreadyPopped && subStepRaw < 0.34 && !pausedByUser.value) {
        setSubStep(Math.min(0.34, subStepRaw + dt * 0.85 * speedMode.value))
      } else if (alreadyPopped || !pausedByUser.value || slowingForEvent.value) {
        // 遭遇抉擇窗彈出當幀即凍結 subStep，不再於懸浮窗顯示期間每幀無意義緩爬觸發 60fps Vue 重算
        slowingForEvent.value = true
        followTraveler.value = true

        if (travelerPose && focusSentForCell !== scout.cellIndex) {
          focusSentForCell = scout.cellIndex
          options?.onFocusTraveler?.({
            wx: travelerPose.wx,
            wz: travelerPose.wz,
            dist: 23.5,
            pitch: 0.84,
            forceFollow: true,
          })
        }
        if (!alreadyPopped) {
          activeEncounter.value = scout
          resetEncounterCountdown(ENCOUNTER_DECISION_SECONDS)
        } else {
          // 事件窗已彈出：內部精確遞減倒計時，對外響應式 prop 節流至 ~10fps（每 0.1s 同步一次）
          encounterCountdownRaw = Math.max(0, encounterCountdownRaw - dt)
          if (encounterCountdownRaw <= 0) {
            resetEncounterCountdown(0)
            chooseBypass('timeout')
          } else if (Math.abs(encounterCountdownLeft.value - encounterCountdownRaw) >= 0.1) {
            encounterCountdownLeft.value = Math.round(encounterCountdownRaw * 10) / 10
          }
        }
      }
      return
    }

    slowingForEvent.value = false
    if (activeEncounter.value) {
      activeEncounter.value = null
      resetEncounterCountdown(0)
    }
    if (pausedByUser.value) return

    // 沒有觸發正式事件時：定時滾動旅途日常片段（正在欣賞風景、正在和琥珀聊天打趣、正在找路……）
    ambientCooldown -= dt
    if (!currentAmbientActivity.value || ambientCooldown <= 0) {
      rollNextAmbientActivity(j)
      ambientCooldown = speedMode.value === 2 ? 1.55 : 2.35
    }

    // 正常暢通行軍：平滑推進至下一格
    const baseRate = 0.84 * speedMode.value
    const nextSub = subStepRaw + dt * baseRate
    if (nextSub < 1.0) {
      setSubStep(nextSub)
    } else {
      setSubStep(Math.max(0, nextSub - 1.0))
      invalidateScoutCache()
      const destBefore = s.road.to
      const beforeX = game.state?.position?.x ?? curX
      let forcedArrive = false
      try {
        game.move(1, 0, { fastRoadStep: true })
      } catch {
        // 旅途被推到底（例如前面繞過了終點格的偶遇，再往前走就沒有下一格）：直接結算抵達。
        // 若讓例外往外拋，RAF 每幀都會在 tickFastTravel 炸掉，畫面上就是「進度條不動、整個大世界卡死」
        forcedArrive = true
      }

      // game.move() 內部經由 game.run() 捕獲錯誤並回傳 undefined，不會拋出例外；
      // 若呼叫後仍留在同一格且沒有新的外部事件攔截，代表被阻擋或已走到終點邊界，必須介入防止永久卡死
      if (game.state?.road && !hasExternalBlocker() && (game.state.position?.x ?? beforeX) === beforeX) {
        const roadArea = game.state.areas?.road
        const nextRoadCell = roadArea?.cells[beforeX + 1]
        if (!nextRoadCell || nextRoadCell.kind === 'arrive') {
          forcedArrive = true
        } else {
          stuckMoveCount += 1
          if (stuckMoveCount >= 2) forcedArrive = true
        }
      } else {
        stuckMoveCount = 0
      }

      if (forcedArrive && game.state?.road) {
        try {
          game.arriveJourney()
        } catch {
          // 已經沒有旅途了（或結算本身失敗），下一幀依 !road 判斷收尾
        }
      }
      if (!game.state?.road) {
        // 已順利抵達終點！
        invalidateScoutCache()
        setSubStep(0)
        slowingForEvent.value = false
        activeEncounter.value = null
        resetEncounterCountdown(0)
        stuckMoveCount = 0
        options?.onArrived?.(destBefore)
      }
    }
  }

  /** 玩家點擊右側《魔獸爭霸3》事件窗的【不參與】，或倒計時屆滿自動略過：繞過事件繼續行動 */
  function chooseBypass(reason: 'manual' | 'timeout' = 'manual') {
    if (!game.state?.road) return
    const destBefore = game.state.road.to
    invalidateScoutCache()
    activeEncounter.value = null
    resetEncounterCountdown(0)
    slowingForEvent.value = false
    setSubStep(0)
    stuckMoveCount = 0
    followTraveler.value = true
    try {
      game.bypassRoadEncounter(reason)
    } catch {
      // 遭遇處理失敗不能讓 RAF 每幀炸掉；下一幀 tick 會依 !road 或行為收尾
    }
    if (!game.state?.road) {
      options?.onArrived?.(destBefore)
    }
  }

  /** 玩家點擊右側《魔獸爭霸3》事件窗的【參與】：進入隨機生成的局部遭遇地圖 */
  function chooseEngage() {
    if (!game.state?.road) return
    invalidateScoutCache()
    activeEncounter.value = null
    resetEncounterCountdown(0)
    slowingForEvent.value = false
    setSubStep(0)
    followTraveler.value = true
    try {
      game.engageRoadEncounter()
    } catch {
      // 同上：局部地圖生成失敗時保持大世界還能繼續跑
    }
  }

  function toggleSpeed() {
    speedMode.value = speedMode.value === 1 ? 2 : 1
  }

  function togglePause() {
    if (activeEncounter.value) return
    pausedByUser.value = !pausedByUser.value
  }

  function detachCameraFollow() {
    if (!slowingForEvent.value && !activeEncounter.value) {
      followTraveler.value = false
    }
  }

  function resumeCameraFollow() {
    followTraveler.value = true
  }

  return {
    subStep,
    routeKey,
    isOnWorldMap,
    speedMode,
    pausedByUser,
    slowingForEvent,
    activeEncounter,
    encounterCountdownLeft,
    encounterCountdownRatio,
    currentAmbientActivity,
    ambientActivitySeq,
    followTraveler,
    journey,
    isFastTravelling,
    isMovingOnWorldMap,
    activeRoutePath,
    getSubElapsedDays,
    tickFastTravel,
    chooseBypass,
    chooseEngage,
    toggleSpeed,
    togglePause,
    detachCameraFollow,
    resumeCameraFollow,
  }
}

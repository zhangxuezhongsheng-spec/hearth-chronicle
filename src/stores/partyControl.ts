import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { Character } from '@/engine/types'

const LS_FOLLOW = 'elondia.partyFollowTrain'
const LS_LEADER = 'elondia.partyLeaderId'

export const MAX_MAP_PARTY = 4

function readFollowPref(): boolean {
  try {
    const raw = localStorage.getItem(LS_FOLLOW)
    if (raw === '0' || raw === 'false') return false
    if (raw === '1' || raw === 'true') return true
  } catch {
    // ignore storage errors
  }
  return true
}

function readLeaderPref(): string | null {
  try {
    const raw = localStorage.getItem(LS_LEADER)
    return raw && raw.trim() ? raw.trim() : null
  } catch {
    return null
  }
}

export function isMemberPresent(m: Pick<Character, 'status'> | undefined | null): boolean {
  if (!m) return false
  return !(m.status ?? []).includes('away')
}

/**
 * 依目前設定解析有效的地圖主控領隊：
 * - 若指定的 leaderId 仍在隊伍且未暫離，使用該隊員
 * - 否則自動退回主角（isPlayer），再退回第一位在隊成員
 */
export function resolveActiveLeader<T extends { id: string; isPlayer?: boolean; status?: readonly string[] }>(
  party: readonly T[] | undefined | null,
  preferredId: string | null | undefined,
): T | null {
  if (!party || party.length === 0) return null
  const present = party.filter((m) => isMemberPresent(m as Pick<Character, 'status'>))
  const pool = present.length > 0 ? present : party
  if (preferredId) {
    const chosen = pool.find((m) => m.id === preferredId)
    if (chosen) return chosen
  }
  return pool.find((m) => m.isPlayer) ?? pool[0] ?? null
}

/**
 * 依主控領隊排好地圖行進隊列（最多 4 人：1 位主控領隊＋最多 3 位跟隨隊友）：
 * - followEnabled 為 false 時僅回傳主控領隊本人
 */
export function orderPartyForMap<T extends { id: string; isPlayer?: boolean; status?: readonly string[] }>(
  party: readonly T[] | undefined | null,
  preferredLeaderId: string | null | undefined,
  followEnabled = true,
  maxMembers = MAX_MAP_PARTY,
): T[] {
  if (!party || party.length === 0) return []
  const leader = resolveActiveLeader(party, preferredLeaderId)
  if (!leader) return []
  if (!followEnabled) return [leader]
  const others = party.filter((m) => m.id !== leader.id && isMemberPresent(m as Pick<Character, 'status'>))
  return [leader, ...others].slice(0, Math.max(1, maxMembers))
}

export const usePartyControl = defineStore('partyControl', () => {
  /** 是否在小地圖／大世界顯示隊友成列跟隨（最多 3 人跟在主控背後） */
  const followEnabled = ref<boolean>(readFollowPref())
  /** 目前選中的主控角色 ID（null 代表預設主角） */
  const leaderId = ref<string | null>(readLeaderPref())

  function setFollow(enabled: boolean) {
    followEnabled.value = enabled
    try {
      localStorage.setItem(LS_FOLLOW, enabled ? '1' : '0')
    } catch {
      // ignore
    }
  }

  function toggleFollow() {
    setFollow(!followEnabled.value)
  }

  function setLeader(id: string | null) {
    leaderId.value = id
    try {
      if (id) localStorage.setItem(LS_LEADER, id)
      else localStorage.removeItem(LS_LEADER)
    } catch {
      // ignore
    }
  }

  function leaderOf<T extends { id: string; isPlayer?: boolean; status?: readonly string[] }>(
    party: readonly T[] | undefined | null,
  ): T | null {
    return resolveActiveLeader(party, leaderId.value)
  }

  function orderedParty<T extends { id: string; isPlayer?: boolean; status?: readonly string[] }>(
    party: readonly T[] | undefined | null,
    maxMembers = MAX_MAP_PARTY,
  ): T[] {
    return orderPartyForMap(party, leaderId.value, followEnabled.value, maxMembers)
  }

  function cycleLeader<T extends { id: string; isPlayer?: boolean; status?: readonly string[] }>(
    party: readonly T[] | undefined | null,
  ): T | null {
    if (!party || party.length === 0) return null
    const present = party.filter((m) => isMemberPresent(m as Pick<Character, 'status'>))
    const pool = present.length > 0 ? present : [...party]
    if (pool.length <= 1) {
      const only = pool[0] ?? null
      setLeader(only?.isPlayer ? null : (only?.id ?? null))
      return only
    }
    const cur = resolveActiveLeader(pool, leaderId.value)
    const idx = cur ? pool.findIndex((m) => m.id === cur.id) : -1
    const next = pool[(idx + 1) % pool.length]!
    setLeader(next.isPlayer ? null : next.id)
    return next
  }

  return {
    followEnabled,
    leaderId,
    setFollow,
    toggleFollow,
    setLeader,
    leaderOf,
    orderedParty,
    cycleLeader,
  }
})

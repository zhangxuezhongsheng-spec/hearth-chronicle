// 鑰匙與脫縛（docs/LEWD_STATS.md 第 16 節）：別人鎖在身上的拘束具（主人強制戴上的、陷阱鎖住的）可以試著掙開，或用鑰匙打開；
// 陷阱鎖住的也可以在鐵匠鋪花錢剪掉（第 27 節）。這幾種方法打開的鎖都會壞掉，不會回到行囊。
// 自己鎖的、鑰匙在自己身上時直接打開（inventory.ts 的 unlockGear）；鑰匙交給別人或丟掉了，就和別人鎖上的一樣只剩這幾種方法（不算主人的鎖，沒有懲罰）。
// 戰鬥中的拘束（狀態有 struggle）用掙脫、撕開擺脫，見 combat.ts。

import { classDef, CURSE_LOCK, itemDef, lewdRules, LOCK_GRADES, lockedByThing, type Degree, type LockGrade } from './data'
import { slotName, syncGear } from './gear'
import { recalc } from './character'
import { addLewdStat, lewdPowerOf } from './lewd'
import { PARASITE_LOCK } from './parasites'
import { isFugitive, pcOf, punish } from './party'
import { bindsOf, lockName } from './schools'
import { masterNearby } from './slavery'
import { contractOf } from './tattoos'
import { currentCell, currentFacilityKind } from './grid'
import { nurseryRefusal } from './children'
import { formatMoney } from './money'
import { commitReport } from './state'
import { baseReport } from './town'
import type { Character, GameState, GearSlot, Report } from './types'

export const unbindRules = () => lewdRules.unbind

/**
 * 這一格是自己打不開的拘束具：主人強制戴上的（契約還在時）、陷阱鎖住的、詛咒具，
 * 以及自己鎖上、鑰匙不在自己身上的（self：交給別人保管或丟掉了）；寄生物不算
 */
export function stuckRestraint(m: Character, slot: GearSlot): { name: string; lock: LockGrade; bind: number; master: string; trap?: boolean; curse?: boolean; self?: boolean } | undefined {
  const g = m.gear?.[slot]
  if (g?.lock && !g.locked && g.keyHolder !== 'self') {
    const b = bindsOf(m).find((x) => x.slot === slot)
    return b ? { name: g.name, lock: g.lock, bind: b.bind, master: '', self: true } : undefined
  }
  if (!g?.locked || g.locked.startsWith(PARASITE_LOCK)) return undefined
  const curse = g.locked.startsWith(CURSE_LOCK)
  const trap = !curse && lockedByThing(g.locked)
  if (!trap && !curse && !contractOf(m)) return undefined
  const b = bindsOf(m).find((x) => x.slot === slot)
  if (!b) return undefined
  return { name: g.name, lock: b.lock ?? lewdRules.locks.master_default, bind: b.bind, master: g.locked, ...(trap ? { trap } : {}), ...(curse ? { curse } : {}) }
}

/** 身上所有掙不開的拘束具 */
export function stuckRestraints(m: Character): GearSlot[] {
  return (Object.keys(m.gear ?? {}) as GearSlot[]).filter((s) => !!stuckRestraint(m, s))
}

/** 雙手被綁住（身上有「束縛雙手」的拘束具） */
export function handsBound(m: Character): boolean {
  return bindsOf(m).some((b) => b.kind === 'hands')
}

/** 嘗試脫縛的 DC 與組成（主動行動與畫面的提示用）；雙手被綁的減值照雙面效應算在檢定上（schools.ts 的 bindModifiers） */
export function unbindDc(m: Character, slot: GearSlot): { dc: number; parts: { label: string; value: number }[] } {
  const r = unbindRules()
  const s = stuckRestraint(m, slot)
  if (!s) throw new Error(`${slotName(slot)}沒有掙不開的拘束具`)
  const parts = [
    { label: lockName(s.lock), value: r.lock_dc[s.lock] ?? 0 },
    { label: `拘束程度 ${s.bind}`, value: s.bind * r.bind_dc },
  ]
  const ease = Math.floor(lewdPowerOf(m).endurance / r.endurance_per)
  if (ease) parts.push({ label: '忍耐', value: -ease })
  return { dc: r.base + parts.reduce((a, p) => a + p.value, 0), parts: parts.filter((p) => p.value) }
}

/** 主動行動的對象：「隊員 id:欄位」 */
export function parseUnbindTarget(state: GameState, target: string | undefined): { m: Character; slot: GearSlot } {
  const [id, slot] = (target ?? '').split(':')
  const m = state.party.find((x) => x.id === id)
  if (!m || !slot) throw new Error('要選一件掙不開的拘束具')
  const s = stuckRestraint(m, slot as GearSlot)
  if (!s) throw new Error(`${m.name}的${slotName(slot as GearSlot)}沒有掙不開的拘束具`)
  if (s.curse) throw new Error(`${s.name}是詛咒具，掙不開（要到神殿解咒）`)
  return { m, slot: slot as GearSlot }
}

/** 主人看得到：還沒逃走的奴隸（主人帶在身邊），或逃亡奴隸的主人就在附近 */
function masterWatching(state: GameState, m: Character, master: string): boolean {
  if (m.id !== pcOf(state).id || contractOf(m)?.master !== master) return false
  return !isFugitive(state) || masterNearby(state)
}

export function setupUnbind(state: GameState, target?: string) {
  const { m, slot } = parseUnbindTarget(state, target)
  const s = stuckRestraint(m, slot)!
  const { dc } = unbindDc(m, slot)
  const watched = masterWatching(state, m, s.master)
  const r = unbindRules()
  return {
    attr: r.attr, dc, targetName: s.name, situational: [], actor: m.id,
    scene: `${m.name}・${slotName(slot)}的${s.name}`,
    outcomes: {
      critical: `${lockName(s.lock)}被弄壞，${s.name}可以卸下了`,
      success: `${lockName(s.lock)}被弄壞，${s.name}可以卸下了`,
      partial: '鬆動了一點，但還是掙不開',
      fail: watched ? '掙不開，被主人發現：輕度懲罰' : '掙不開',
      fumble: `越掙越緊，順從 +${r.fumble_submission}${watched ? '；被主人當場抓到：嚴厲懲罰' : ''}`,
    } as Partial<Record<Degree, string>>,
  }
}

/** 解開：鎖拿掉（壞掉了，不回到行囊）、不再是別人鎖上的、鑰匙的保管也一起清掉（拘束具留在身上，之後可以自己卸下） */
function release(m: Character, slot: GearSlot) {
  const g = m.gear![slot]!
  delete g.lock
  delete g.locked
  delete g.keyHolder
  syncGear(m, classDef(m.class).weapon)
  recalc(m)
}

export function applyUnbind(state: GameState, report: Report, target: string, degree: Degree): string {
  const { m, slot } = parseUnbindTarget(state, target)
  const s = stuckRestraint(m, slot)!
  const r = unbindRules()
  if (degree === 'critical' || degree === 'success') {
    release(m, slot)
    return `${m.name}弄壞了${s.name}上的${lockName(s.lock)}，終於可以把它卸下來了。`
  }
  if (degree === 'partial') return `${s.name}鬆動了一點，但還是掙不開。`
  const watched = masterWatching(state, m, s.master)
  const lines = [`${m.name}怎麼掙都掙不開${s.name}。`]
  if (degree === 'fumble') {
    const d = addLewdStat(m, 'submission', r.fumble_submission, report)
    lines.push(`越掙越緊，勒得${m.name}動彈不得${d ? `（順從 +${d}）` : ''}。`)
  }
  if (watched) lines.push(punish(state, degree === 'fumble' ? 'heavy' : 'light', report))
  return lines.join('')
}

// ---- 鑰匙 ----

/** 鑰匙打得開這把鎖嗎（同等級以下） */
export function keyFits(key: LockGrade, lock: LockGrade): boolean {
  return LOCK_GRADES.indexOf(key) >= LOCK_GRADES.indexOf(lock)
}

/** 行囊裡打得開這一格的一次性鑰匙（等級低的排前面） */
export function keysFor(state: GameState, m: Character, slot: GearSlot): string[] {
  const s = stuckRestraint(m, slot)
  if (!s || s.curse) return []
  return state.inventory
    .filter((i) => i.qty > 0 && itemDef(i.name)?.key && keyFits(itemDef(i.name)!.key!, s.lock))
    .sort((a, b) => LOCK_GRADES.indexOf(itemDef(a.name)!.key!) - LOCK_GRADES.indexOf(itemDef(b.name)!.key!))
    .map((i) => i.name)
}

/** 用一次性的鑰匙打開自己打不開的拘束具：鑰匙用掉，鎖也壞掉（不回到行囊）。回傳日誌的說明 */
export function openWithKey(m: Character, slot: GearSlot, key: string): { text: string } {
  const s = stuckRestraint(m, slot)
  if (!s) throw new Error(`${slotName(slot)}沒有需要鑰匙的鎖`)
  if (s.curse) throw new Error(`${s.name}是詛咒具，鑰匙打不開`)
  const grade = itemDef(key)?.key
  if (!grade) throw new Error(`${key}不是鑰匙`)
  if (!keyFits(grade, s.lock)) throw new Error(`${key}打不開${lockName(s.lock)}`)
  release(m, slot)
  return { text: `${m.name}用${key}打開了${s.name}上的${lockName(s.lock)}，可以把它卸下來了；鑰匙卡在鎖孔裡，鎖也跟著壞了。` }
}

// ---- 鐵匠剪鎖（陷阱鎖住的，docs/LEWD_STATS.md 第 27 節） ----

/** 站在能剪鎖的店（lewd.json 的 unbind.cut.shops） */
export function cutLockHere(state: GameState): boolean {
  return unbindRules().cut.shops.includes(currentFacilityKind(state))
}

/** 剪掉這一格的鎖的價錢：陷阱鎖、自己鎖上但鑰匙不在身上的（其他時候 undefined；主人的鎖不能剪） */
export function cutLockFee(m: Character, slot: GearSlot): number | undefined {
  const s = stuckRestraint(m, slot)
  return s?.trap || s?.self ? unbindRules().cut.fee_cc[s.lock] : undefined
}

/** 請鐵匠剪掉陷阱鎖（或自己鎖上、鑰匙不在身上的鎖）：收錢，鎖被剪壞（不歸自己），拘束具留在身上、之後可以自己卸下 */
export function cutLock(state: GameState, memberId: string, slot: GearSlot): Report {
  if (state.combat) throw new Error('戰鬥中不能這麼做')
  if (!cutLockHere(state)) throw new Error('要在鐵匠鋪才能剪鎖')
  const m = state.party.find((x) => x.id === memberId)
  if (!m) throw new Error('沒有這個隊員')
  const s = stuckRestraint(m, slot)
  if (!s) throw new Error(`${slotName(slot)}沒有鎖住的拘束具`)
  if (s.curse) throw new Error(`${s.name}是詛咒具，鐵匠剪不斷（要到神殿解咒）`)
  if (!s.trap && !s.self) throw new Error(`${s.name}是主人鎖上的，鐵匠不敢剪`)
  const fee = cutLockFee(m, slot)!
  if (state.money_cc < fee) throw new Error(`錢不夠（要 ${formatMoney(fee)}）`)
  release(m, slot)
  const r = baseReport(state, 'trade', 1)
  r.changes.money_cc = -fee
  r.outcome.summary = `鐵匠剪斷了${m.name}${s.name}上的${lockName(s.lock)}，收費 ${formatMoney(fee)}。${s.name}可以卸下了。`
  r.outcome.tags = ['剪鎖']
  return commitReport(state, r)
}

// ---- 神殿解咒（詛咒具，docs/LEWD_STATS.md 第 7.2 節） ----

/** 站在能解咒的地方（lewd.json 的 unbind.uncurse.shops） */
export function uncurseHere(state: GameState): boolean {
  return !!unbindRules().uncurse?.shops.includes(currentFacilityKind(state))
}

/** 解開這一格詛咒具的價錢（不是詛咒具時 undefined） */
export function uncurseFee(m: Character, slot: GearSlot): number | undefined {
  const s = stuckRestraint(m, slot)
  return s?.curse ? unbindRules().uncurse?.fee_cc[s.lock] : undefined
}

/** 請神殿解咒：收錢，詛咒散去、詛咒具碎掉（不回到行囊） */
export function uncurse(state: GameState, memberId: string, slot: GearSlot): Report {
  if (state.combat) throw new Error('戰鬥中不能這麼做')
  if (!uncurseHere(state)) throw new Error('要在神殿才能解咒')
  const owed = nurseryRefusal(state)
  if (owed) throw new Error(owed)
  const m = state.party.find((x) => x.id === memberId)
  if (!m) throw new Error('沒有這個隊員')
  const s = stuckRestraint(m, slot)
  if (!s?.curse) throw new Error(`${slotName(slot)}沒有詛咒具`)
  const fee = uncurseFee(m, slot)!
  if (state.money_cc < fee) throw new Error(`錢不夠（要 ${formatMoney(fee)}）`)
  delete m.gear![slot]
  syncGear(m, classDef(m.class).weapon)
  recalc(m)
  const r = baseReport(state, 'trade', 1)
  r.changes.money_cc = -fee
  r.outcome.summary = `神官替${m.name}解開了${s.name}上的詛咒，收費 ${formatMoney(fee)}。詛咒散去，${s.name}碎成了灰。`
  r.outcome.tags = ['解咒']
  return commitReport(state, r)
}

/** 隊上每一件詛咒具與解咒的價錢（神殿的「解開詛咒具」） */
export function cursedGearOf(state: GameState): { member: string; memberName: string; slot: GearSlot; name: string; fee: number }[] {
  return state.party.flatMap((m) => (Object.keys(m.gear ?? {}) as GearSlot[]).flatMap((slot) => {
    const fee = uncurseFee(m, slot)
    return fee === undefined ? [] : [{ member: m.id, memberName: m.name, slot, name: m.gear![slot]!.name, fee }]
  }))
}

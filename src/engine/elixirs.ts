// Phase 4 秘藥體系：
// - 永久屬性秘藥：高難層主／世界 Boss 低機率掉落 + 主角高級煉金（Lv.5）+ 單屬性 +2 / 總計 5 瓶上限。
// - 限時屬性秘藥：煉金（Lv.2）與魔法商店限量供應，走 addAttrProvider 生效，長休自動清除。

import { addAttrProvider, recalc } from './character'
import { ATTR_IDS, attrName, elixirById, elixirRules, type AttrId, type ElixirDef, type ShopType } from './data'
import type { Rng } from './rng'
import type { Character, Deal } from './types'

let providerRegistered = false

/** 確保秘藥屬性提供者已註冊至 character.ts 的 addAttrProvider */
export function ensureElixirAttrProvider() {
  if (providerRegistered) return
  providerRegistered = true
  addAttrProvider((c: Character) => {
    const out: { label: string; attrs: Partial<Record<AttrId, number>> }[] = []
    const perm = c.permElixirs
    if (perm) {
      const clean: Partial<Record<AttrId, number>> = {}
      let has = false
      for (const attr of ATTR_IDS) {
        const v = Math.floor(Number(perm[attr] ?? 0))
        if (v > 0) {
          clean[attr] = v
          has = true
        }
      }
      if (has) out.push({ label: '永久秘藥', attrs: clean })
    }
    const temp = c.tempElixirs
    if (temp) {
      const clean: Partial<Record<AttrId, number>> = {}
      let has = false
      for (const attr of ATTR_IDS) {
        const v = Math.floor(Number(temp[attr] ?? 0))
        if (v > 0) {
          clean[attr] = v
          has = true
        }
      }
      if (has) out.push({ label: '限時秘藥（長休消散）', attrs: clean })
    }
    return out
  })
}

/** 統計角色已飲用的永久秘藥次數（總計與各屬性） */
export function permElixirUsage(c: Pick<Character, 'permElixirs'>): {
  total: number
  maxTotal: number
  perAttrMax: number
  byAttr: Partial<Record<AttrId, number>>
} {
  const byAttr: Partial<Record<AttrId, number>> = {}
  let total = 0
  for (const attr of ATTR_IDS) {
    const v = Math.max(0, Math.floor(Number(c.permElixirs?.[attr] ?? 0)))
    if (v > 0) {
      byAttr[attr] = v
      total += v
    }
  }
  return {
    total,
    maxTotal: elixirRules.permanent_caps.total,
    perAttrMax: elixirRules.permanent_caps.per_attr,
    byAttr,
  }
}

/** 取得角色身上生效中的限時秘藥清單 */
export function activeTempElixirs(c: Pick<Character, 'tempElixirs'>): { attr: AttrId; bonus: number }[] {
  const list: { attr: AttrId; bonus: number }[] = []
  for (const attr of ATTR_IDS) {
    const bonus = Math.max(0, Math.floor(Number(c.tempElixirs?.[attr] ?? 0)))
    if (bonus > 0) list.push({ attr, bonus })
  }
  return list
}

/**
 * 飲用永久或限時屬性秘藥：
 * - 校驗上限（永久：單屬性 <= per_attr、總計 <= total；限時：同屬性不可疊加、最多同時生效 max_active 種）
 * - 寫入並重算角色衍生數值（recalc）
 */
export function drinkElixir(
  member: Character,
  spec: { id: string; kind: 'permanent' | 'temporary'; attr: AttrId; bonus: number },
): { text: string; def?: ElixirDef } {
  ensureElixirAttrProvider()
  const def = elixirById[spec.id]
  const attrLabel = attrName(spec.attr)
  if (spec.kind === 'permanent') {
    const usage = permElixirUsage(member)
    const curAttr = usage.byAttr[spec.attr] ?? 0
    if (usage.total >= usage.maxTotal) {
      throw new Error(`${member.name}已飲用 ${usage.total}/${usage.maxTotal} 瓶永久屬性秘藥，體質已達吸收極限`)
    }
    if (curAttr + spec.bonus > usage.perAttrMax) {
      throw new Error(`${member.name}的${attrLabel}已透過永久秘藥提升 ${curAttr}/${usage.perAttrMax} 點，無法再吸收同類永久秘藥`)
    }
    member.permElixirs = { ...(member.permElixirs ?? {}), [spec.attr]: curAttr + spec.bonus }
    recalc(member)
    return {
      def,
      text: `體內潛能永久昇華，${attrLabel}永久 +${spec.bonus}（永久秘藥進度 ${usage.total + spec.bonus}/${usage.maxTotal}）`,
    }
  }

  // temporary elixir
  const active = activeTempElixirs(member)
  if ((member.tempElixirs?.[spec.attr] ?? 0) > 0) {
    throw new Error(`${member.name}身上已有生效中的${attrLabel}限時秘藥，無法重複疊加`)
  }
  if (active.length >= elixirRules.temporary_caps.max_active) {
    throw new Error(`${member.name}同時最多只能承受 ${elixirRules.temporary_caps.max_active} 種限時屬性秘藥（長休後藥力消散即可再飲用）`)
  }
  member.tempElixirs = { ...(member.tempElixirs ?? {}), [spec.attr]: spec.bonus }
  recalc(member)
  return {
    def,
    text: `藥力在體內奔湧，${attrLabel}暫時 +${spec.bonus}（持續至下次長休時自動消散）`,
  }
}

/** 長休時自動清除全隊限時屬性秘藥並重算數值 */
export function clearTempElixirs(party: Character[]): string[] {
  ensureElixirAttrProvider()
  const cleared: string[] = []
  for (const m of party) {
    const active = activeTempElixirs(m)
    if (!active.length) continue
    const desc = active.map((x) => `${attrName(x.attr)} +${x.bonus}`).join('、')
    delete m.tempElixirs
    recalc(m)
    m.hp = Math.min(m.hp, m.maxHp)
    cleared.push(`${m.name}身上的限時秘藥藥力已消散（${desc}）`)
  }
  return cleared
}

/** 魔法商店每日上架限時屬性秘藥（不直接賣永久聖藥，永久聖藥須靠高級煉金或高難 Boss 掉落） */
export function elixirShopDeals(type: ShopType, rng: Rng, priceMult = 1): Deal[] {
  if (!elixirRules.shop.types.includes(type)) return []
  const pool = elixirRules.elixirs.filter((e) => e.kind === 'temporary')
  if (!pool.length) return []
  const count = Math.min(elixirRules.shop.daily_count, pool.length)
  const copy = [...pool]
  const picked: ElixirDef[] = []
  while (picked.length < count && copy.length) {
    const idx = rng.int(0, copy.length - 1)
    picked.push(copy.splice(idx, 1)[0]!)
  }
  return picked.map((e) => {
    const price = Math.max(50, Math.round(e.value_cc * priceMult))
    return {
      id: `elixir_${e.id}`,
      title: e.name,
      desc: e.desc,
      gives: [{ type: 'money', amount: price }],
      gets: [{ type: 'item', name: e.name, qty: 1 }],
      stock: elixirRules.shop.stock,
    }
  })
}

/** 高難層主／世界 Boss 低機率掉落 1 瓶永久屬性秘藥 */
export function rollBossPermanentElixir(
  rng: Rng,
  tier: 'world_boss' | 'abyss_boss' | 'mid_boss',
): string | undefined {
  const chance = elixirRules.drop_chances[tier] ?? 0
  if (chance <= 0 || !rng.chance(chance)) return undefined
  const pool = elixirRules.elixirs.filter((e) => e.kind === 'permanent')
  if (!pool.length) return undefined
  return rng.pick(pool).name
}

/** 存檔清洗：修正永久與限時秘藥數值至合法範圍 */
export function sanitizeElixirs(c: Character) {
  if (c.permElixirs && typeof c.permElixirs === 'object') {
    const clean: Partial<Record<AttrId, number>> = {}
    let total = 0
    for (const attr of ATTR_IDS) {
      const raw = Math.floor(Number(c.permElixirs[attr] ?? 0))
      if (raw <= 0) continue
      const allowed = Math.min(raw, elixirRules.permanent_caps.per_attr, Math.max(0, elixirRules.permanent_caps.total - total))
      if (allowed > 0) {
        clean[attr] = allowed
        total += allowed
      }
    }
    if (total > 0) c.permElixirs = clean
    else delete c.permElixirs
  } else {
    delete c.permElixirs
  }

  if (c.tempElixirs && typeof c.tempElixirs === 'object') {
    const clean: Partial<Record<AttrId, number>> = {}
    let count = 0
    for (const attr of ATTR_IDS) {
      const raw = Math.floor(Number(c.tempElixirs[attr] ?? 0))
      if (raw <= 0) continue
      if (count >= elixirRules.temporary_caps.max_active) break
      clean[attr] = Math.min(raw, 4)
      count++
    }
    if (count > 0) c.tempElixirs = clean
    else delete c.tempElixirs
  } else {
    delete c.tempElixirs
  }
}

// 角色：屬性、三資源（生命值、行動點、法術環）的推導、升級與能力學習。
// 公式說明見 docs/COMBAT_SYSTEM.md，數值在 data/rules/combat.json。

import { pcTagSummary } from './pcTags'
import { parasiteSummary, parasitesOf } from './parasites'
import { npcPerksOf, perkCombat, perksOf } from './perks'
import {
  abilities as abilityTable, ATTR_IDS, armorDef, attributeRules, classAbilities, classDef, classes, combatRules, companionRules, genderPrompt, progression, subclassDef, subclassRules, weaponDef,
  type AbilityDef, type AffinityMap, type AttrId, type Attrs, type Mods, type NpcDef, type WeaponDef,
  mulResist,
} from './data'
import { assignNpcSubclass, canLearnAbilityByClass, formatClassWithSubclass, grantSubclassMilestoneAbilities, subclassStaticBonuses } from './subclasses'
import { bonusesOff, gearBonuses, gearName, onlyNegative, gearRules, generateLoadout, startingGear, syncGear, wearDefaultUnderwear } from './gear'
import { bodyOf } from './traits'
import { dressNpc } from './outfits'
import { tattoosOf, tattooSummary } from './tattoos'
import { npcLewd, VACUUM_TEXT, vacuumSides } from './lewd'
import type { Rng } from './rng'
import { currentStamina, maxStamina, staminaXpMultiplier } from './stamina'
import type { ActorState, Character, GameState, GuildRank, SkillQuality } from './types'

const QUALITY_ORDER: SkillQuality[] = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic']

// ---- 基本換算 ----

/** 屬性調整值 = floor((屬性值 - 10) / 2) */
export function mod(score: number): number {
  return Math.floor((score - 10) / 2)
}

export function proficiency(level: number): number {
  const { base, every_levels, late_start, late_every_levels, cap } = combatRules.proficiency
  let p: number
  if (late_start && late_every_levels && level >= late_start) {
    const pre = base + Math.floor((late_start - 2) / every_levels)
    p = pre + Math.floor((level - late_start + 1) / late_every_levels)
  } else {
    p = base + Math.floor((Math.max(1, level) - 1) / every_levels)
  }
  return cap ? Math.min(cap, p) : p
}

export function lifeTier(level: number): number {
  const tiers = progression.life_tiers
  if (level <= tiers[0]!.levels[0]) return tiers[0]!.tier
  return tiers.find((t) => level >= t.levels[0] && level <= t.levels[1])?.tier ?? tiers[tiers.length - 1]!.tier
}

export function maxSkillQuality(level: number): SkillQuality {
  return progression.life_tiers.find((t) => t.tier === lifeTier(level))?.max_skill_quality ?? 'common'
}

/** 從 1 級升到 level 累計獲得的升級屬性點（每升 level_up_every_levels 級給 level_up_points 點；達滿級時補齊整數階梯） */
export function totalLevelUpAttrPoints(level: number): number {
  if (level <= 1) return 0
  const every = Math.max(1, attributeRules.level_up_every_levels ?? 1)
  const pts = attributeRules.level_up_points
  const base = Math.floor((level - 1) / every) * pts
  const capBonus = every > 1 && level >= progression.level.max && (progression.level.max - 1) % every !== 0 ? pts : 0
  return base + capBonus
}

/** 剛從 level - 1 升到 level 這一級獲得的屬性點 */
export function levelUpAttrGain(level: number): number {
  if (level <= 1) return 0
  return Math.max(0, totalLevelUpAttrPoints(level) - totalLevelUpAttrPoints(level - 1))
}

export function guildRankFor(level: number): GuildRank {
  const ranks = progression.guild_ranks
  return ranks.find((r) => level >= r.levels[0] && level <= r.levels[1])?.rank ?? ranks[ranks.length - 1]!.rank
}

export function xpToNext(level: number): number {
  return combatRules.xp_to_next_level_per_level * level
}

export function affinityStage(value: number): string {
  return progression.affinity.stages.find((s) => value >= s.range[0] && value <= s.range[1])?.name ?? ''
}

/** 角色扮演指導第一層：觀察者對目標的基準態度（以生命層級差計算）。 */
export function powerGapAttitude(observerLevel: number, targetLevel: number): string {
  const { by_diff, clamp } = progression.power_gap_attitude
  const diff = Math.max(clamp[0], Math.min(clamp[1], lifeTier(observerLevel) - lifeTier(targetLevel)))
  return by_diff[String(diff)] ?? '對等'
}

// ---- 有效屬性 ----
//
// c.attrs 是基礎屬性：建角與升級時分配、受 attributes.json 的上限限制，配點與升級只改它。
// 其他地方（檢定、戰鬥、生命值、行動點、法術環）一律讀 attrsOf(c)：基礎屬性加上各種來源的加減
// （誓約印記，以及用 addAttrProvider 登記的），夾在 score.min～score.max。來源移除時不需要把加減扣回去。

/** 屬性加減的一個來源：名稱與各屬性的加減 */
export interface AttrSource { label: string; attrs: Partial<Attrs> }
export type AttrProvider = (c: Character) => AttrSource[]

const attrProviders: AttrProvider[] = []

/** 登記一種屬性加減的來源（回傳取消登記的函式） */
export function addAttrProvider(p: AttrProvider): () => void {
  attrProviders.push(p)
  return () => {
    const i = attrProviders.indexOf(p)
    if (i >= 0) attrProviders.splice(i, 1)
  }
}

/** 裝備給的屬性加減：每件一個來源；同一項合計超過上限（gear.json 的 attrs.cap）時加一項扣回來 */
function gearAttrSources(c: Character): AttrSource[] {
  // 額外飾品欄的拘束具：只算扣分（gear.ts 的 bonusesOff）
  const list = Object.entries(c.gear ?? {}).filter(([, g]) => g?.spec.attrs)
    .map(([slot, g]) => ({ label: `裝備【${g!.name}】`, attrs: bonusesOff(slot, g!.spec) ? onlyNegative(g!.spec.attrs!) : g!.spec.attrs! }))
    .filter((x) => Object.values(x.attrs).some(Boolean))
  const cap = gearRules.attrs.cap
  const over: Partial<Attrs> = {}
  for (const a of ATTR_IDS) {
    const sum = list.reduce((s, x) => s + (x.attrs[a] ?? 0), 0)
    if (Math.abs(sum) > cap) over[a] = Math.sign(sum) * cap - sum
  }
  return Object.keys(over).length ? [...list, { label: `裝備的加減上限 ±${cap}`, attrs: over }] : list
}

/** 角色身上所有的屬性加減（給畫面與 AI 說明來源）：誓約印記、裝備，加上登記的來源 */
export function attrSources(c: Character): AttrSource[] {
  const oaths = (c.tattoos ?? []).filter((t) => (t.kind === 'oath' || (t.kind === 'curse' && t.tamed)) && t.attrs)
    .map((t) => ({ label: `${t.kind === 'oath' ? '誓約印記' : '印記'}【${t.name ?? ''}】`, attrs: t.attrs! }))
  return [...oaths, ...gearAttrSources(c), ...attrProviders.flatMap((p) => p(c))].filter((s) => ATTR_IDS.some((a) => s.attrs[a]))
}

/** 有效屬性：基礎屬性加上所有來源的加減 */
export function attrsOf(c: Character): Attrs {
  const out = { ...c.attrs }
  const { min, max } = attributeRules.score
  for (const s of attrSources(c)) for (const a of ATTR_IDS) out[a] += s.attrs[a] ?? 0
  for (const a of ATTR_IDS) out[a] = Math.max(min, Math.min(max, out[a]))
  return out
}

/** 一項屬性的有效值 */
export function attrOf(c: Character, a: AttrId): number {
  return attrsOf(c)[a]
}

// ---- 三資源 ----

/** 生命值 = base + 等級 × max(下限, per_level + floor((mod(力量) + mod(信仰) + 1) / 2)) */
export function maxHpFor(level: number, attrs: Attrs): number {
  const r = combatRules.hp
  const statBonus = Math.floor((mod(attrs.str) + mod(attrs.fai) + 1) / 2)
  return r.base + level * Math.max(r.min_per_level, r.per_level + statBonus)
}

/** 行動點上限 = clamp(base + floor(等級 / every_levels) + min(attr_bonus_cap, trunc((mod(靈巧) + mod(魅力)) / attr_bonus_div)), min, max) */
export function apMaxFor(level: number, attrs: Attrs): number {
  const r = combatRules.ap
  const rawAttr = Math.trunc((mod(attrs.dex) + mod(attrs.cha)) / (r.attr_bonus_div ?? 3))
  const attrBonus = Math.min(r.attr_bonus_cap ?? 3, rawAttr)
  return Math.min(r.max ?? 9, Math.max(r.min, r.base + Math.floor(level / r.every_levels) + attrBonus))
}

/** 每回合基礎回復的行動點（受 regen_cap 封頂） */
export function apRegenFor(level: number): number {
  const r = combatRules.ap
  return Math.min(r.regen_cap ?? 4, r.regen + Math.floor(level / r.regen_every_levels))
}

/** 法術環上限（索引 0 = 1 環）。依職業的施法者類型查表，再加上智力與信仰帶來的額外法術環。
 * 若主職業非施法者但 5E 衍生子職業附帶 1/3 施法進度（如奧法騎士、詭術師），依 ceil(level / 3) 計算最高 4 環。 */
export function slotMaxFor(classId: string, level: number, attrs: Attrs, subclassId?: string): number[] {
  const cls = classDef(classId)
  if (cls.caster === 'none') {
    const sub = subclassDef(subclassId)
    const subCast = sub && sub.parentClass === classId ? sub.spellcasting : undefined
    if (!subCast || level < subclassRules.unlock_level) return []
    const table = combatRules.spell_slots
    const casterLevel = Math.ceil(level / 3)
    return [...(table.full[String(Math.max(1, Math.min(progression.level.max, casterLevel)))] ?? [])].slice(0, 4)
  }
  const table = combatRules.spell_slots
  const casterLevel = cls.caster === 'full' ? level : Math.ceil(level / 2)
  let slots = [...(table.full[String(Math.max(1, Math.min(progression.level.max, casterLevel)))] ?? [])]
  if (cls.caster === 'half') slots = slots.slice(0, table.half_max_circle)
  const s = mod(attrs.int) + mod(attrs.fai)
  for (let c = 1; c <= table.bonus_max_circle; c++) {
    if ((slots[c - 1] ?? 0) > 0 && s >= 2 * c) slots[c - 1]! += 1
  }
  return slots
}

export function maxCircle(c: Character): number {
  return slotMaxFor(c.class, c.level, attrsOf(c), c.subclass).length
}

export function slotsLeft(c: Character): number[] {
  return slotMaxFor(c.class, c.level, attrsOf(c), c.subclass).map((n, i) => Math.max(0, n - (c.slotsUsed[i] ?? 0)))
}

export function maxCantrips(level: number): number {
  const r = combatRules.cantrip
  return r.known_base + Math.floor(level / r.known_every_levels)
}

// ---- 戰鬥屬性 ----

export function castingAttr(classId: string, subclassId?: string): AttrId {
  const cls = classDef(classId)
  if (cls.casting) return cls.casting
  const sub = subclassDef(subclassId)
  if (sub && sub.parentClass === classId && sub.spellcasting?.casting) {
    return sub.spellcasting.casting
  }
  return cls.priority[0]!
}

/** 幸運一擊閾值（自然骰 ≥ 此值）。屬性造成的區間夾在 [attr_floor, 20]，避免負屬性修正溢出至 21；crit 修正另外扣除，最低到 floor。 */
export function luckyThreshold(attrs: Attrs, critBonus = 0): number {
  const r = combatRules.lucky
  const rawFromAttrs = r.base - Math.floor((mod(attrs.dex) + mod(attrs.cha)) / 3)
  const fromAttrs = Math.min(20, Math.max(r.attr_floor, rawFromAttrs))
  return Math.max(r.floor, fromAttrs - critBonus)
}

/** 迴避骰的下限：1 + max(0, mod(靈巧)) */
/** 一項戰鬥加值的來源（角色詳情：命中、迴避……的加值寫出從哪裡來） */
export interface BonusPart { src: string; v: number }
export type BonusKey = 'hit' | 'evade' | 'damage' | 'dr' | 'save' | 'ap_regen'

/**
 * 戰鬥加值與來源（和 combat.ts 開戰時一樣的算法；戰鬥中的狀態另外算）：
 * 命中 = 熟練 + 武器屬性的調整值 + 裝備 + 特質 + 非戰鬥狀態；迴避 = d20（有下限）+ 靈巧調整值的一半 + 防具 + 裝備 + 特質 + 狀態；
 * 傷害、豁免 = 裝備 + 特質 + 狀態；減傷 = 防具 + 裝備（只擋物理）+ 特質 + 狀態；
 * 行動點回復 = 依等級的基本回復 + 裝備 + 特質 + 狀態（戰鬥中每回合最少 0）
 */
export function combatBonuses(c: Character): Record<BonusKey, { total: number; parts: BonusPart[] }> {
  const attrs = attrsOf(c)
  const armor = armorDef(c.armor)
  const weapon = weaponFor(c)
  const gear = gearBonuses(c).mods
  const perks = perkCombat(c).mods
  const subMods = subclassStaticBonuses(c).mods
  const cond: Mods = {}
  for (const s of c.status ?? []) {
    for (const [k, v] of Object.entries(companionRules.conditions[s]?.combat_mods ?? {})) cond[k as keyof Mods] = (cond[k as keyof Mods] ?? 0) + (v ?? 0)
  }
  const shared = (k: keyof Mods): BonusPart[] => [
    { src: '裝備', v: gear[k] ?? 0 },
    { src: '特質', v: perks[k] ?? 0 },
    { src: '子職業', v: subMods[k] ?? 0 },
    { src: '狀態', v: cond[k] ?? 0 },
  ]
  const out = (parts: BonusPart[]) => {
    const kept = parts.filter((p) => p.v)
    return { total: kept.reduce((s, p) => s + p.v, 0), parts: kept }
  }
  return {
    hit: out([{ src: '熟練', v: proficiency(c.level) }, { src: attributeRules.attributes.find((a) => a.id === weapon.attr)?.name ?? weapon.attr, v: mod(attrs[weapon.attr]) }, ...shared('hit')]),
    evade: out([
      ...(armor.dex_cap === 0 ? [] : [{ src: armor.dex_cap !== undefined ? `靈巧（上限 +${armor.dex_cap}）` : '靈巧', v: dexEvadeBonus(attrs, armor.dex_cap) }]),
      { src: armor.dex_cap === 0 ? '重甲防禦' : armor.dex_cap !== undefined ? '中甲防禦' : '防具', v: armor.evade },
      ...shared('evade'),
    ]),
    damage: out(shared('damage')),
    dr: out([{ src: '防具', v: armor.dr }, ...shared('dr')]),
    save: out(shared('save')),
    ap_regen: (() => {
      const cap = combatRules.ap.total_regen_cap ?? 6
      const r = out([{ src: '基本', v: apRegenFor(c.level) }, ...shared('ap_regen')])
      return { ...r, total: Math.min(cap, Math.max(0, r.total)) }
    })(),
  }
}

/** 靈巧對防禦／迴避的加值，受護甲靈巧上限約束（重甲 0 不吃靈巧、中甲最多 +1、輕甲與布甲不設限）。 */
export function dexEvadeBonus(attrs: Attrs, dexCap?: number): number {
  if (dexCap === 0) return 0
  const raw = Math.floor(mod(attrs.dex) / 2)
  return dexCap !== undefined ? Math.min(dexCap, raw) : raw
}

/** 迴避骰自然骰下限，同樣受護甲靈巧上限約束（重甲固定為基礎下限 1，中甲靈巧修正上限 +2）。 */
export function evadeFloor(attrs: Attrs, dexCap?: number): number {
  const base = combatRules.hit.evade_floor_base
  if (dexCap === 0) return base
  const dexMod = Math.max(0, mod(attrs.dex))
  const capped = dexCap !== undefined ? Math.min(dexCap * 2, dexMod) : dexMod
  return base + capped
}

export function weaponFor(c: Pick<Character, 'weapon' | 'level'>): WeaponDef {
  const w = weaponDef(c.weapon)
  if (!w.scale) return w
  let dice = w.dice
  for (const [lvl, d] of Object.entries(w.scale)) if (c.level >= Number(lvl)) dice = d
  return { ...w, dice }
}

/** 防具類型 + 身上所有裝備（材料、附魔）+ 特質（包括種族特質）+ 職業（武僧的卸力）+ 5E 衍生子職業常駐里程碑帶來的傷害倍率加減與戰鬥修正 */
export function gearAffinities(
  c: Pick<Character, 'race' | 'class' | 'armor' | 'gear' | 'perks' | 'customPerks'> & Partial<Pick<Character, 'level' | 'subclass'>>,
): { resist: AffinityMap; offense: AffinityMap; mods: Mods } {
  const armor = armorDef(c.armor)
  const gear = gearBonuses(c)
  // 特質（包括依種族自動擁有的種族特質）：一直生效的戰鬥修正、抗性與增傷
  const perks = perkCombat(c)
  const sub = c.subclass && c.level !== undefined
    ? subclassStaticBonuses({ class: c.class, level: c.level, subclass: c.subclass })
    : undefined
  const resist: AffinityMap = {}
  const offense: AffinityMap = {}
  for (const src of [armor.resist, gear.resist, perks.resist, classes[c.class]?.resist, sub?.resist]) mulResist(resist, src)
  for (const src of [armor.offense, gear.offense, perks.offense, sub?.offense]) {
    for (const [k, v] of Object.entries(src ?? {})) offense[k] = (offense[k] ?? 0) + (v ?? 0)
  }
  const mods: Mods = {}
  for (const src of [gear.mods, perks.mods, sub?.mods]) {
    for (const [k, v] of Object.entries(src ?? {})) mods[k as keyof Mods] = (mods[k as keyof Mods] ?? 0) + (v ?? 0)
  }
  return { resist, offense, mods }
}

// ---- 建立角色 ----

/** 職業基礎陣列依優先順序分配，再加種族加值。 */
export function baseAttrs(classId: string, race: string): Attrs {
  const array = attributeRules.creation.array
  const attrs = Object.fromEntries(ATTR_IDS.map((a) => [a, 10])) as Attrs
  classDef(classId).priority.forEach((a, i) => (attrs[a] = array[i] ?? 10))
  for (const [a, v] of Object.entries(attributeRules.races[race]?.bonus ?? {})) attrs[a as AttrId] += v ?? 0
  return attrs
}

/** 依等級與屬性重算推導值（目前只有最大生命值），生命值不超過上限。 */
export function recalc(c: Character): Character {
  const before = c.maxHp
  c.maxHp = maxHpFor(c.level, attrsOf(c))
  if (c.maxHp > before) c.hp += c.maxHp - before
  c.hp = Math.min(c.hp, c.maxHp)
  return c
}

function baseCharacter(id: string, name: string, race: string, classId: string, attrs: Attrs): Character {
  const cls = classDef(classId)
  const maxHp = maxHpFor(1, attrs)
  return {
    id, name, race, class: classId, level: 1, xp: 0,
    attrs, attrPoints: 0,
    hp: maxHp, maxHp,
    slotsUsed: [], usesPerRest: {},
    abilities: [...cls.start],
    weapon: cls.weapon, armor: cls.armor,
    status: [],
  }
}

/** bonus：建角時自由分配的屬性點（合計不超過 creation.bonus_points，單項不超過 max_score）。 */
export function createPlayer(name: string, race: string, classId: string, bonus: Partial<Attrs> = {}): Character {
  const attrs = baseAttrs(classId, race)
  const { bonus_points, max_score } = attributeRules.creation
  let budget = bonus_points
  for (const a of ATTR_IDS) {
    const add = Math.max(0, Math.min(bonus[a] ?? 0, budget, max_score - attrs[a]))
    attrs[a] += add
    budget -= add
  }
  const c: Character = { ...baseCharacter('pc', name, race, classId, attrs), isPlayer: true }
  // 主角從職業的基本配備開始（第一級材料）
  c.gear = startingGear(classId)
  syncGear(c, classDef(classId).weapon)
  return c
}

/** NPC 依等級自動成長：每 2 級屬性點加在主屬性，前 10 級學基礎能力、11 級起模擬向導師修習高階能力。 */
export function createNpc(def: NpcDef, rng: Rng): Character {
  const c: Character = {
    ...baseCharacter(def.id, def.name, def.race, def.class, baseAttrs(def.class, def.race)),
    personality: def.personality,
    ...(def.faction ? { faction: def.faction } : {}),
    ...(def.gender ? { gender: def.gender } : {}),
    affinity: progression.affinity.initial,
  }
  while (c.level < def.level) {
    c.level += 1
    const gain = levelUpAttrGain(c.level)
    if (gain > 0) {
      // 主屬性滿上限後自動順延至副屬性，確保 Lv.21–30 傳奇／神話 NPC 與聯手盟友不浪費屬性點
      const priOrder = classDef(c.class).priority
      const targetAttr = priOrder.find((a) => c.attrs[a] < attributeRules.score.max) ?? priOrder[0]!
      c.attrs[targetAttr] = Math.min(attributeRules.score.max, c.attrs[targetAttr] + gain)
    }
    if (c.level === subclassRules.unlock_level) {
      assignNpcSubclass(c, rng, def.subclass)
    }
    if (c.level <= progression.base_skill_max_level || c.level % 2 === 1) {
      const choice = npcAbilityPick(c, rng)
      if (choice) c.abilities.push(choice)
    }
  }
  // 夥伴與敵對冒險者：依等級即時生成裝備
  c.gear = generateLoadout(c.class, c.level, rng, c.race)
  // 固定 NPC：內容頁籤設定的屬性、能力與裝備取代生成的
  for (const a of ATTR_IDS) {
    const v = def.attrs?.[a]
    if (v) c.attrs[a] = v
  }
  if (def.abilities?.length) c.abilities = [...new Set(def.abilities.filter((id) => !!abilityTable[id]))]
  // Lv.3+ 戰鬥 NPC 重建最終攜帶槽並確保已配置 5E 衍生子職業與全部已解鎖里程碑能力（優先裝備 sc_* 專屬技）
  if (c.level >= subclassRules.unlock_level) {
    delete c.loadout
    assignNpcSubclass(c, rng, def.subclass)
  }
  if (def.gear) {
    c.gear = {}
    for (const [slot, spec] of Object.entries(def.gear)) {
      if (spec && gearRules.bases[spec.base] && gearRules.materials[spec.material]) c.gear[slot as keyof typeof c.gear] = { name: gearName(spec), spec: { ...spec } }
    }
  }
  // 依身分補上服裝（頭、鞋、腿飾、內衣褲……空著的欄位），再依性別穿上預設的內衣、內褲；固定 NPC 指定了的欄位不動
  dressNpc(c, def)
  wearDefaultUnderwear(c, bodyOf(def.race, def.gender))
  if (def.appearance) c.appearance = def.appearance
  if (def.background) c.background = def.background
  // 特質：資料裡指定的，沒有時依 id 固定地抽
  const perks = npcPerksOf(def)
  if (perks.length) c.perks = [...new Set(perks)]
  // 慾望指標：依標籤與 id 固定地擲（固定 NPC 寫了的優先）
  c.lewd = npcLewd(def)
  syncGear(c, classDef(c.class).weapon)
  recalc(c)
  c.hp = c.maxHp
  return c
}

// ---- 能力學習 ----

export function abilityQuality(a: AbilityDef): SkillQuality {
  if (a.quality) return a.quality
  if (a.type === 'cantrip') return 'common'
  if (a.type === 'spell') return combatRules.quality_by_circle[(a.circle ?? 1) - 1] ?? 'legendary'
  const lvl = a.unlock ?? 1
  return combatRules.quality_by_level.find((q) => lvl >= q.levels[0] && lvl <= q.levels[1])?.quality ?? 'legendary'
}

/** 目前可以學的能力：技能看解鎖等級、法術看是否擁有該環、戲法看可學數量；品質不超過生命層級上限，且尊重 5E 子職業專屬權限。 */
export function learnable(c: Character): AbilityDef[] {
  const cap = QUALITY_ORDER.indexOf(maxSkillQuality(c.level))
  const circles = maxCircle(c)
  const cantripsKnown = c.abilities.filter((id) => classAbilities(c.class).find((a) => a.id === id)?.type === 'cantrip').length
  return classAbilities(c.class).filter((a) => {
    if (c.abilities.includes(a.id)) return false
    if (!canLearnAbilityByClass(c, a).ok) return false
    if (QUALITY_ORDER.indexOf(abilityQuality(a)) > cap) return false
    if (a.type === 'skill') return (a.unlock ?? 1) <= c.level
    if (a.type === 'spell') return (a.circle ?? 1) <= circles
    return cantripsKnown < maxCantrips(c.level)
  })
}

/** 能力的層級：技能看解鎖等級，法術看環數（換算成全施法者拿到該環的等級），戲法最低 */
function abilityTier(a: AbilityDef): number {
  if (a.type === 'skill') return a.unlock ?? 1
  if (a.type === 'spell') return 2 * (a.circle ?? 1) - 1
  return 0
}

/** NPC 自動成長：學能學的能力裡層級最高的（同層級隨機），跟上新解鎖的能力，不會因為能力池變大就停在低階 */
function npcAbilityPick(c: Character, rng: Rng): string | undefined {
  const pool = learnable(c)
  if (!pool.length) return undefined
  const top = Math.max(...pool.map(abilityTier))
  const best = pool.filter((a) => abilityTier(a) === top)
  return best[rng.int(0, best.length - 1)]!.id
}

/** 基礎入門期可學的能力（僅 1～10 級升級三選一與鑽研技能的來源）：解鎖等級封頂 base_skill_max_level。 */
export function baseLearnable(c: Character): AbilityDef[] {
  const capLv = Math.min(c.level, progression.base_skill_max_level)
  const cap = QUALITY_ORDER.indexOf(maxSkillQuality(capLv))
  const circles = slotMaxFor(c.class, capLv, attrsOf(c), c.subclass).length
  return classAbilities(c.class).filter((a) => {
    if (c.abilities.includes(a.id)) return false
    if (!canLearnAbilityByClass(c, a).ok) return false
    // 軌 3 分流：非起始戲法統一由秘籍戲法池取得，不進 2–10 級升級選項
    if (a.type === 'cantrip') return false
    if (QUALITY_ORDER.indexOf(abilityQuality(a)) > cap) return false
    if (a.type === 'skill') return (a.unlock ?? 1) <= capLv
    if (a.type === 'spell') return (a.circle ?? 1) <= circles
    return false
  })
}

/** 升級時的能力三選一（預設從基礎入門池抽） */
export function abilityChoices(c: Character, rng: Rng, count = 3, baseOnly = true): string[] {
  const pool = baseOnly ? baseLearnable(c) : learnable(c)
  const picked: string[] = []
  while (picked.length < count && pool.length > 0) {
    picked.push(pool.splice(rng.int(0, pool.length - 1), 1)[0]!.id)
  }
  return picked
}

/** 這組能力選項還能重抽幾次。max 為每組的重抽上限（玩家可在設定中調整，預設見 progression.json）。 */
export function rerollsLeft(c: Character, max = progression.ability_rerolls): number {
  return c.pendingAbilityChoices?.length ? Math.max(0, max - (c.abilityRerollsUsed ?? 0)) : 0
}

/** 重抽這組選項時還有沒有別的能力可換（可學的能力都已經列在選項裡時就沒有） */
export function hasRerollPool(c: Character): boolean {
  const current = c.pendingAbilityChoices?.[0]
  return !!current && baseLearnable(c).some((a) => !current.includes(a.id))
}

/** 重抽升級時的能力三選一：盡量換成目前沒出現的能力。 */
export function rerollAbilityChoices(c: Character, rng: Rng, max = progression.ability_rerolls): string[] {
  const current = c.pendingAbilityChoices?.[0]
  if (!current) throw new Error('沒有待選的能力')
  if (rerollsLeft(c, max) <= 0) throw new Error('這次升級已經不能再重抽了')
  const fresh = baseLearnable(c).filter((a) => !current.includes(a.id))
  if (!fresh.length) throw new Error('沒有其他能力可換了')
  const picked: string[] = []
  while (picked.length < current.length && fresh.length) picked.push(fresh.splice(rng.int(0, fresh.length - 1), 1)[0]!.id)
  // 新的能力不夠三個時，用原本的選項補上
  for (const id of current) if (picked.length < current.length && !picked.includes(id)) picked.push(id)
  c.pendingAbilityChoices![0] = picked
  c.abilityRerollsUsed = (c.abilityRerollsUsed ?? 0) + 1
  return picked
}

function isNoncombatantChar(c: Pick<Character, 'class' | 'nonCombatant' | 'campOnly' | 'bond'>): boolean {
  return !!classes[c.class]?.noncombat || !!c.nonCombatant || !!c.campOnly || c.bond === 'captive'
}

/** 學會一項能力（事件、任務的技能報酬、技能書、戲法秘籍）。必須符合本職／子職業權限、色情技能，或來自秘籍的非怪物戲法（非戰鬥人員不可學戰鬥技與戲法）。 */
export function learnAbility(c: Character, id: string): AbilityDef {
  const raw = abilityTable[id]
  const noncombat = isNoncombatantChar(c)
  if (noncombat && raw && !raw.classes.includes('lewd')) {
    throw new Error('非戰鬥人員無法學習戰鬥能力或戲法')
  }
  const a = (!noncombat && raw && canLearnAbilityByClass(c, raw).ok ? raw : undefined)
    ?? (raw?.classes.includes('lewd') ? raw : undefined)
    ?? (!noncombat && raw?.type === 'cantrip' && !raw.classes.includes('monster') ? raw : undefined)
  if (!a) throw new Error('這個職業或子職業學不了這項能力')
  if (c.abilities.includes(id)) throw new Error('已經學會了')
  c.abilities.push(id)
  return a
}

/** 技能書／戲法秘籍下一個能學的能力：還沒學、學得了的第一個；等級不夠時回傳原因 */
export function nextBookAbility(c: Character, list: string[]): { ability?: AbilityDef; reason?: string } {
  const noncombat = isNoncombatantChar(c)
  const entries = list.map((id) => abilityTable[id]).filter((a): a is AbilityDef => !!a)
  if (noncombat && entries.length > 0 && entries.every((a) => !a.classes.includes('lewd'))) {
    return { reason: `${c.name}是非戰鬥人員，無法研讀戰鬥技能書或戲法秘籍` }
  }
  const open = entries.filter((a) => !c.abilities.includes(a.id)
    && (a.classes.includes('lewd') || (!noncombat && a.type === 'cantrip' && !a.classes.includes('monster')) || (!noncombat && canLearnAbilityByClass(c, a).ok)))
  if (!open.length) return { reason: `${c.name}已經學會書裡能學的能力了` }
  const ready = open.find((a) => (a.unlock ?? 1) <= c.level)
  if (ready) return { ability: ready }
  const next = open[0]!
  return { reason: `等級不夠：書裡下一個能力【${next.name}】要 ${next.unlock} 級` }
}

// ---- 戰鬥技能與戲法雙軌攜帶上限（流派核心：主角主技能 4→6、戲法 2→3；NPC 主技能 4→5、戲法 2） ----

export interface LoadoutCaps {
  /** 主技能與法術上限（0 表示不限） */
  main: number
  /** 戲法單獨上限（0 表示不限） */
  cantrip: number
}

export type LoadoutArg = number | LoadoutCaps

export function isCantrip(id: string): boolean {
  return abilityTable[id]?.type === 'cantrip'
}

/** 這項能力算不算進主技能攜帶上限（非戲法） */
export function countsForLoadout(id: string): boolean {
  return !isCantrip(id)
}

/** 依角色身分與生命層級計算預設雙軌攜帶上限 */
export function defaultLoadoutCaps(c: Pick<Character, 'level' | 'isPlayer'>): LoadoutCaps {
  const r = progression.loadout
  const idx = Math.max(0, Math.min(r.player_by_tier.length - 1, lifeTier(c.level) - 1))
  if (c.isPlayer) {
    return { main: r.player_by_tier[idx] ?? 4, cantrip: r.player_cantrip_by_tier[idx] ?? 2 }
  }
  return { main: r.npc_by_tier[idx] ?? 4, cantrip: r.npc_cantrip }
}

/** 結合存檔規則基礎值計算角色的雙軌攜帶上限（ruleBase = 0 表示全不限；預設 4 對應標準動態階梯） */
export function loadoutCapsFor(c: Pick<Character, 'level' | 'isPlayer'>, ruleBase?: number): LoadoutCaps {
  if (ruleBase === 0) return { main: 0, cantrip: 0 }
  const def = defaultLoadoutCaps(c)
  const base0 = progression.loadout.player_by_tier[0] ?? 4
  if (ruleBase === undefined || ruleBase === base0) return def
  const delta = ruleBase - base0
  return { main: Math.max(1, def.main + delta), cantrip: def.cantrip }
}

/** 從存檔狀態讀取某位角色的雙軌攜帶上限 */
export function loadoutCapsOf(c: Pick<Character, 'level' | 'isPlayer'>, state?: Pick<GameState, 'options'> | null): LoadoutCaps {
  const raw = state?.options?.skillLoadout
  if (raw === undefined) return defaultLoadoutCaps(c)
  const n = Math.max(0, Math.min(30, Math.round(Number(raw) || 0)))
  return loadoutCapsFor(c, n)
}

function resolveCaps(c: Pick<Character, 'level' | 'isPlayer'>, cap: LoadoutArg, cantripCap?: number): LoadoutCaps {
  if (typeof cap === 'object') return cap
  if (cap <= 0) return { main: 0, cantrip: 0 }
  return { main: cap, cantrip: cantripCap ?? defaultLoadoutCaps(c).cantrip }
}

function selectWithinCap(allIds: string[], saved: string[] | undefined, classId: string, cap: number): string[] {
  if (cap <= 0) return allIds
  const picked = saved ? allIds.filter((id) => saved.includes(id)) : allIds
  if (picked.length <= cap) return picked
  const core = new Set((classDef(classId)?.start ?? []).filter((id) => picked.includes(id)).slice(0, cap))
  const room = cap - core.size
  const rest = room > 0 ? picked.filter((id) => !core.has(id)).slice(-room) : []
  const keep = new Set([...core, ...rest])
  return picked.filter((id) => keep.has(id))
}

function carriedCounted(c: Pick<Character, 'abilities' | 'loadout' | 'class'>, cap: number): string[] {
  return selectWithinCap(c.abilities.filter(countsForLoadout), c.loadout, c.class, cap)
}

function carriedCantrips(c: Pick<Character, 'abilities' | 'cantripLoadout' | 'class'>, cantripCap: number): string[] {
  return selectWithinCap(c.abilities.filter(isCantrip), c.cantripLoadout, c.class, cantripCap)
}

/** 戰鬥時帶上的能力：攜帶中的主技能與法術，加上攜帶中的戲法 */
export function carriedAbilities(c: Character, cap: LoadoutArg, cantripCap?: number): string[] {
  const caps = resolveCaps(c, cap, cantripCap)
  const keepMain = new Set(carriedCounted(c, caps.main))
  const keepCantrip = new Set(carriedCantrips(c, caps.cantrip))
  return c.abilities.filter((id) => (isCantrip(id) ? keepCantrip.has(id) : keepMain.has(id)))
}

/** 攜帶了幾個、技能庫還有幾個（主技能與戲法分開統計，並附總收納數） */
export function loadoutUsage(c: Character, cap: LoadoutArg, cantripCap?: number): {
  carried: number
  library: number
  cantripCarried: number
  cantripLibrary: number
  totalLibrary: number
} {
  const caps = resolveCaps(c, cap, cantripCap)
  const carried = carriedCounted(c, caps.main).length
  const library = c.abilities.filter(countsForLoadout).length - carried
  const cantripCarried = carriedCantrips(c, caps.cantrip).length
  const cantripLibrary = c.abilities.filter(isCantrip).length - cantripCarried
  return { carried, library, cantripCarried, cantripLibrary, totalLibrary: library + cantripLibrary }
}

/** 剛學會一項能力（已經放進 abilities）：還有空位就帶上，滿了就留在技能庫。回傳有沒有帶上 */
export function carryLearned(c: Character, id: string, cap: LoadoutArg, cantripCap?: number): boolean {
  const caps = resolveCaps(c, cap, cantripCap)
  if (isCantrip(id)) {
    if (caps.cantrip <= 0) return true
    const before = carriedCantrips({ abilities: c.abilities.filter((x) => x !== id), cantripLoadout: c.cantripLoadout, class: c.class }, caps.cantrip)
    if (before.length < caps.cantrip) {
      if (c.cantripLoadout) c.cantripLoadout = [...before, id]
      return true
    }
    c.cantripLoadout = before
    return false
  }
  if (caps.main <= 0) return true
  const before = carriedCounted({ abilities: c.abilities.filter((x) => x !== id), loadout: c.loadout, class: c.class }, caps.main)
  if (before.length < caps.main) {
    if (c.loadout) c.loadout = [...before, id]
    return true
  }
  // 帶滿了：記下原本帶的，新學的留在技能庫（不擠掉舊的）
  c.loadout = before
  return false
}

/** 把一項學會的技能、法術或戲法帶上，或放回技能庫 */
export function setCarried(c: Character, id: string, on: boolean, cap: LoadoutArg, cantripCap?: number) {
  if (!c.abilities.includes(id)) throw new Error('還沒學會這項能力')
  const caps = resolveCaps(c, cap, cantripCap)
  if (isCantrip(id)) {
    if (caps.cantrip <= 0) throw new Error('目前不限戲法攜帶數量，全部都帶著')
    const now = carriedCantrips(c, caps.cantrip)
    if (on) {
      if (now.includes(id)) return
      if (now.length >= caps.cantrip) throw new Error(`戲法已經帶滿 ${caps.cantrip} 個，先放回一個`)
      c.cantripLoadout = [...now, id]
    } else c.cantripLoadout = now.filter((x) => x !== id)
    return
  }
  if (caps.main <= 0) throw new Error('目前不限攜帶數量，全部都帶著')
  const now = carriedCounted(c, caps.main)
  if (on) {
    if (now.includes(id)) return
    if (now.length >= caps.main) throw new Error(`已經帶滿 ${caps.main} 個，先放回一個`)
    c.loadout = [...now, id]
  } else c.loadout = now.filter((x) => x !== id)
}

/**
 * 還沒處理的技能三選一、屬性點裡，用經驗換來的有幾個（其餘是升級給的）。
 * 記的數字可能比實際多（玩家已經選掉了）：一律夾在實際的數量以內
 */
export function sinkPending(c: Character): { ability: number; attr: number } {
  return {
    ability: Math.min(c.xpSinkPending?.ability ?? 0, c.pendingAbilityChoices?.length ?? 0),
    attr: Math.min(c.xpSinkPending?.attr ?? 0, Math.max(0, c.attrPoints)),
  }
}

/** 把記的數字夾回實際的數量（升級、再換一次之前呼叫，免得已經選掉的還被算成經驗換來的） */
export function settleSinkPending(c: Character) {
  if (!c.xpSinkPending) return
  const now = sinkPending(c)
  if (!now.ability && !now.attr) delete c.xpSinkPending
  else c.xpSinkPending = { ...(now.ability ? { ability: now.ability } : {}), ...(now.attr ? { attr: now.attr } : {}) }
}

export function gainXp(
  c: Character,
  amount: number,
  rng: Rng,
  staminaAdjustedOrState: boolean | Pick<GameState, 'options'> | null = false,
  state?: Pick<GameState, 'options'> | null,
): number {
  const staminaAdjusted = typeof staminaAdjustedOrState === 'boolean' ? staminaAdjustedOrState : false
  const resolvedState = typeof staminaAdjustedOrState === 'object' ? staminaAdjustedOrState : state
  const actual = amount > 0 && !staminaAdjusted ? Math.max(1, Math.round(amount * staminaXpMultiplier(c))) : amount
  c.xp += actual
  let gained = 0
  const maxLv = progression.level.max
  // 用經驗換來、還沒選的技能與屬性點：先夾回實際的數量，升級給的才不會被算成經驗換來的
  if (c.level < maxLv && c.xp >= xpToNext(c.level)) settleSinkPending(c)
  while (c.level < maxLv && c.xp >= xpToNext(c.level)) {
    c.xp -= xpToNext(c.level)
    c.level += 1
    gained += 1
    c.attrPoints += levelUpAttrGain(c.level)
    if (c.subclass) grantSubclassMilestoneAbilities(c, resolvedState)
    recalc(c)
    // 升級僅在前 10 級發放基礎入門技能（10 級後改由導師、秘籍與熟練度進化取得），且升級不再送特質
    if (c.level <= progression.base_skill_max_level) {
      const choices = abilityChoices(c, rng, 3, true)
      if (choices.length > 0) c.pendingAbilityChoices = [...(c.pendingAbilityChoices ?? []), choices]
    }
  }
  return gained
}

/** 分配一點屬性點 */
export function spendAttrPoint(c: Character, attr: AttrId): void {
  if (c.attrPoints <= 0) throw new Error('沒有可分配的屬性點')
  if (c.attrs[attr] >= attributeRules.score.max) throw new Error('屬性已達上限')
  c.attrs[attr] += 1
  c.attrPoints -= 1
  // 先算成洗點退回來的點用掉
  if (c.respecPoints) c.respecPoints = Math.min(c.respecPoints - 1, c.attrPoints)
  if (!c.respecPoints) delete c.respecPoints
  recalc(c)
}

// ---- 報告 ----

/**
 * 報告用的角色快照。player 傳入時，NPC 隊友會附上對主角的態度
 * （角色扮演指導：實力差 → 親密值；立場與性格交給 AI 依 personality 演繹）。
 */
export function snapshot(c: Character, before?: Character, player?: Character): ActorState {
  const b = before ?? c
  const state: ActorState = {
    id: c.id,
    name: c.name,
    race: c.race,
    class: c.class,
    ...(c.subclass ? { subclass: c.subclass } : {}),
    level: c.level,
    rank: guildRankFor(c.level),
    hp: [b.hp, c.hp, c.maxHp],
    stamina: [currentStamina(b), currentStamina(c), maxStamina(c)],
    status: [...c.status],
    // 真空（外衣底下沒穿內衣褲、會走光的那一側）也寫進去，敘事才會寫到
    equipment: c.gear ? [...Object.values(c.gear).filter((g) => !!g).map((g) => g!.name), ...vacuumSides(c).map((v) => VACUUM_TEXT[v])] : [weaponDef(c.weapon).name, armorDef(c.armor).name],
  }
  if (c.personality) state.personality = c.personality
  // 報告的角色快照交給 AI：偽娘、TS、扶她附上身體的說明
  if (c.gender) state.gender = genderPrompt(c.gender)
  if (player && !c.isPlayer && c.affinity !== undefined) {
    state.attitude = `${powerGapAttitude(c.level, player.level)} / ${affinityStage(c.affinity)}`
  }
  return state
}

/** 主角的設定（性別、出身、外貌、背景），交給 AI 參考。 */
export function protagonistText(c: Character, birthplaceName?: string): string {
  const lines = [
    `${c.name}｜${c.gender ? `${genderPrompt(c.gender)}｜` : ''}${c.age ? `${c.age}歲｜` : ''}${attributeRules.races[c.race]?.name ?? c.race}・${formatClassWithSubclass(c)} Lv.${c.level}${birthplaceName ? `｜出身：${birthplaceName}` : ''}`,
    c.tags?.length ? `身分：${pcTagSummary(c)}` : '',
    c.appearance ? `外貌：${c.appearance}` : '',
    c.background ? `背景：${c.background}` : '',
    perksOf(c).length ? `特質：${perksOf(c).map((p) => (p.flaw ? `${p.name}（缺陷）` : p.name)).join('、')}` : '',
    tattoosOf(c).length ? `刺青：\n${tattooSummary(c)}` : '',
    parasitesOf(c).length ? `寄生物：\n${parasiteSummary(c)}` : '',
  ]
  return lines.filter(Boolean).join('\n')
}

export const PROFILE_APPEARANCE_MAX = 1000
export const PROFILE_BACKGROUND_MAX = 3000

export type ProfilePatch = Partial<Pick<Character, 'gender' | 'appearance' | 'background'>> & {
  /** 體型（裝備欄、刺青的人形圖）；空字串＝依種族與性別 */
  body?: Character['body'] | ''
}

/** 修改主角設定（名字以外的文字欄位與體型） */
export function editProfile(c: Character, patch: ProfilePatch) {
  if (patch.body !== undefined) {
    if (patch.body === 'masc' || patch.body === 'fem' || patch.body === 'andro') c.body = patch.body
    else delete c.body
  }
  for (const k of ['gender', 'appearance', 'background'] as const) {
    const v = patch[k]
    if (v === undefined) continue
    const t = v.trim().slice(0, k === 'background' ? PROFILE_BACKGROUND_MAX : k === 'appearance' ? PROFILE_APPEARANCE_MAX : 20)
    if (t) c[k] = t
    else delete c[k]
  }
}

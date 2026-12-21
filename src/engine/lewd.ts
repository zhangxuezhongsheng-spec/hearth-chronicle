// 慾望指標（成人向；docs/LEWD_STATS.md）：淫亂、敏感、忍耐、順從記在角色身上，曝露名聲依地區記在存檔。
// 規則與數值在 data/rules/lewd.json。戰鬥的換算在 combat.ts（慾望上限、受到的慾望、初始慾望……）。

import { familyRules, lactatingNow } from './pregMarks'
import { pcTagMult } from './pcTags'
import { recordFusedWear } from './fusion'
import { residents, trainingRoomOf } from './homes'
import { abilities, canonicalReputationFaction, lewdRules, locationById, stories, lockedByThing, type LewdKey, type LewdTitleDef, type NpcSexSeed } from './data'
import { experienceLewdness, npcSexSeed } from './sexRecord'
import { charmExposureMult, chasingRegions, spreadExposure } from './charm'
import { gearLewdOf, gearRules, type VacuumSide } from './gear'
import { gameRule } from './gameRules'
import { characterBody } from './look'
import { bindsOf, keyCustody, lustTotals, schoolName, schoolsOf } from './schools'
import { contractOf } from './tattoos'
import type { Character, GameState, LewdStat, LewdStats, Report } from './types'

export { gearLewdOf }
export const LEWD_STATS: LewdStat[] = ['lewdness', 'sensitivity', 'endurance', 'submission']
export const LEWD_KEYS: LewdKey[] = [...LEWD_STATS, 'exposure']

const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)))

/** 指標的名稱 */
export function lewdName(key: LewdKey): string {
  return lewdRules.stats[key]?.name ?? key
}

/** 基本值（沒有記錄時用預設） */
export function baseLewd(c: Pick<Character, 'lewd'>): LewdStats {
  return c.lewd ?? { ...lewdRules.defaults }
}

/** 身上裝備的加值合計（每項全身 ±total_cap） */
export function gearLewd(c: Pick<Character, 'gear'>): Record<LewdStat, number> {
  const out = { lewdness: 0, sensitivity: 0, endurance: 0, submission: 0 }
  for (const g of Object.values(c.gear ?? {})) {
    if (!g) continue
    const b = gearLewdOf(g.spec)
    for (const k of LEWD_STATS) out[k] += b[k] ?? 0
  }
  const cap = lewdRules.gear.total_cap
  for (const k of LEWD_STATS) out[k] = Math.max(-cap, Math.min(cap, out[k]))
  return out
}

/**
 * 有效值：基本值（含泌乳）先夾在 0～100，再加上裝備的加值。
 * 只有裝備能把指標推過 100（最多 100 + total_cap）；機制用的是 lewdPowerOf（超過 100 的部分邊際遞減）。
 */
export function lewdOf(c: Pick<Character, 'lewd' | 'gear'> & Partial<Pick<Character, 'race' | 'gender' | 'body' | 'isPlayer' | 'tattoos' | 'pregMark'>>): Record<LewdStat, number> {
  const base = baseLewd(c)
  const gear = gearLewd(c)
  // 泌乳：敏感的有效值加一點（docs/FAMILY.md 第 10 節）
  const lact = c.race && lactatingNow(c as Character) ? lactationSensitivity() : 0
  const top = 100 + lewdRules.gear.total_cap
  return Object.fromEntries(LEWD_STATS.map((k) => [k, Math.max(0, Math.min(top, clamp(base[k] + (k === 'sensitivity' ? lact : 0)) + gear[k]))])) as Record<LewdStat, number>
}

/**
 * 指標的效力：100 以內照算；超過 100 的部分邊際遞減：100 + over_scale × (1 − 100 ÷ 值)。
 * over_scale 80 時 150 → 127、200 → 140（以前的 1.4 倍），再怎麼堆也不會到 180。
 */
export function lewdPower(v: number): number {
  if (v <= 100) return v
  return Math.round(100 + (lewdRules.gear.over_scale ?? 80) * (1 - 100 / v))
}

/** 每項指標的效力（戰鬥、檢定、身價這些機制都用這個；畫面顯示與故事條件用 lewdOf 的原值） */
export function lewdPowerOf(c: Parameters<typeof lewdOf>[0]): Record<LewdStat, number> {
  const v = lewdOf(c)
  return Object.fromEntries(LEWD_STATS.map((k) => [k, lewdPower(v[k])])) as Record<LewdStat, number>
}

/** 泌乳時敏感的有效值加多少（family.json 的 lactation.sensitivity） */
export function lactationSensitivity(): number {
  return (familyRules.lactation as { sensitivity?: number } | undefined)?.sensitivity ?? 0
}

/** 分段的名稱（每 20 一段）。順從：身上有奴隸契約時用被迫者的分段 */
export function bandName(key: LewdKey, value: number, forced = false): string {
  const def = lewdRules.stats[key]
  const bands = forced && def.forced_bands ? def.forced_bands : def.bands
  return bands[Math.min(bands.length - 1, Math.max(0, Math.floor(value / 20)))] ?? ''
}

/** 順從用被迫者的分段：身上有奴隸契約 */
export function forcedSubmission(c: Character): boolean {
  return !!contractOf(c)
}

/**
 * NPC 的慾望指標：依 id 固定地擲（不用共用的亂數，不影響其他生成），標籤（娼婦、奴隸、貴族……）決定範圍，
 * 淫亂再照初始的性經歷調整；固定 NPC 寫了的值優先
 */
export function npcLewd(def: { id: string; tags?: string[]; lewd?: Partial<Record<LewdStat, number>>; sex?: NpcSexSeed }): LewdStats {
  let h = 2166136261
  for (const ch of `${def.id}:lewd`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0
  const next = () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0
    h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0
    return (h >>> 0) / 4294967296
  }
  const out = {} as LewdStats
  for (const k of LEWD_STATS) {
    let range = lewdRules.npc_random[k]
    let tagged = false
    for (const t of def.tags ?? []) {
      const r = lewdRules.npc_tags[t]?.[k]
      if (r) { range = r; tagged = true }
    }
    let roll = range[0] + Math.floor(next() * (range[1] - range[0] + 1))
    // 淫亂照性經歷調整：還沒有經驗的打折，有經驗的依人數加一點（docs/LEWD_STATS.md 第 29 節；固定 NPC 寫了的不動）
    if (k === 'lewdness') roll = experienceLewdness(roll, npcSexSeed(def), tagged)
    out[k] = clamp(def.lewd?.[k] ?? roll)
  }
  return out
}

// ---- 服裝的曝露度 ----

/** 一種底材的曝露度（底材自己的 exposure，沒寫時照服裝種類） */
export function baseExposure(id: string): number {
  const base = gearRules.bases[id]
  if (base?.exposure !== undefined) return base.exposure
  return base?.outfit ? lewdRules.gear.outfit[base.outfit]?.exposure ?? 0 : 0
}

function slotExposure(c: Pick<Character, 'gear'>, slot: string): number {
  const g = c.gear?.[slot as keyof NonNullable<Character['gear']>]
  return g ? baseExposure(g.spec.base) : 0
}

type Wearer = Pick<Character, 'gear'> & Partial<Pick<Character, 'race' | 'gender' | 'body'>>

/** 這件會不會在真空時走光：曝露度 1 以上，或底材寫了這一側（gear.json 的 vacuum） */
function flashes(c: Pick<Character, 'gear'>, slot: 'body' | 'legs', side: VacuumSide): boolean {
  const g = c.gear?.[slot]
  if (!g) return false
  return slotExposure(c, slot) >= 1 || !!gearRules.bases[g.spec.base]?.vacuum?.includes(side)
}

/**
 * 真空（docs/LEWD_STATS.md 第 3 節）：外衣底下沒穿內衣（top）或內褲（bottom），而外面那件會走光的一側。
 * 上身只算陰柔、中性的體型；下身的內褲欄被種族改名的（人馬族的後蹄）不算。
 */
export function vacuumSides(c: Wearer): VacuumSide[] {
  const g = c.gear ?? {}
  const out: VacuumSide[] = []
  const masc = !!c.race && characterBody(c as Pick<Character, 'race' | 'gender' | 'body'>) === 'masc'
  if (g.body && !g.underwear_top && !masc && flashes(c, 'body', 'top')) out.push('top')
  const relabeled = !!c.race && !!gearRules.races[c.race]?.relabel?.underwear_bottom
  const cover = g.legs ? 'legs' : coversBottom(c) ? 'body' : undefined
  if (cover && !g.underwear_bottom && !relabeled && flashes(c, cover, 'bottom')) out.push('bottom')
  return out
}

/** 沒穿下身時，上身那件算不算遮住下身：連身類（連身裙、旗袍、長袍、鎧甲……）算，上衣類（top_only）不算 */
function coversBottom(c: Pick<Character, 'gear'>): boolean {
  const g = c.gear?.body
  return !!g && !gearRules.bases[g.spec.base]?.top_only
}

/** 交給 AI 與畫面的真空說明（只寫會走光的那一側） */
export const VACUUM_TEXT: Record<VacuumSide, string> = { top: '沒穿內衣', bottom: '沒穿內褲' }

/**
 * 曝露度 0～3：上身與下身看得到的那一層。上身穿著就看上身那件，沒有時看內衣（只穿內衣至少算 underwear_visible），
 * 什麼都沒穿是 naked；下身看下身那件，沒有時上身那件也算遮住，再沒有才看內褲。頭飾、鞋子、飾品不算。
 * 真空的一側 +1（最多 naked）。
 */
export function exposureLevel(c: Wearer): number {
  return levelOf(c, true)
}

function levelOf(c: Wearer, withVacuum: boolean): number {
  const g = c.gear ?? {}
  const vis = lewdRules.gear.underwear_visible
  const naked = lewdRules.gear.naked
  const vac = withVacuum ? vacuumSides(c) : []
  const plus = (side: VacuumSide) => (vac.includes(side) ? 1 : 0)
  const top = g.body ? Math.min(naked, slotExposure(c, 'body') + plus('top')) : g.underwear_top ? Math.max(vis, slotExposure(c, 'underwear_top')) : naked
  // 改名的內褲欄（人馬族的後蹄）是鞋子，不算遮住下身
  const pants = !!g.underwear_bottom && !(c.race && gearRules.races[c.race]?.relabel?.underwear_bottom)
  // 沒穿下身時：連身類的上身那件遮住下身；上衣類不算，看內褲（沒有就是全裸）
  const bottom = g.legs ? Math.min(naked, slotExposure(c, 'legs') + plus('bottom'))
    : coversBottom(c) ? Math.min(naked, slotExposure(c, 'body') + plus('bottom'))
      : pants ? Math.max(vis, slotExposure(c, 'underwear_bottom')) : naked
  return Math.max(top, bottom)
}

/** 這一側真空讓曝露度多了多少（角色詳情的說明）：沒有真空時 0 */
export function vacuumBonus(c: Wearer): number {
  return levelOf(c, true) - levelOf(c, false)
}

// ---- 曝露名聲（依地區） ----

/** 這個人在這個地區的曝露名聲 */
export function exposureAt(state: Pick<GameState, 'exposure'>, id: string, region: string): number {
  return state.exposure?.[id]?.[region] ?? 0
}

/** 目前所在地區 */
export function currentRegion(state: Pick<GameState, 'location'>): string {
  return locationById(state.location).region
}

// ---- 稱號（docs/LEWD_STATS.md 第 28 節；只顯示，沒有效果） ----

/**
 * 符合的慾望稱號（lewd.json 的 titles，由上往下最多 max 個）：五項慾望指標（有效值；曝露名聲看所在地區）、
 * 至少有一個身分標籤、所在地勢力的聲望。目前只顯示在角色詳情，不影響檢定、價格或 AI
 */
export function lewdTitles(state: Pick<GameState, 'exposure' | 'location' | 'reputation' | 'broodBirths'>, c: Character): LewdTitleDef[] {
  const t = lewdRules.titles
  if (!t) return []
  const v = lewdOf(c)
  const exposure = exposureAt(state, c.id, currentRegion(state))
  const faction = canonicalReputationFaction(locationById(state.location).faction)
  const rep = faction ? state.reputation?.[faction] ?? 0 : 0
  const inRange = (x: number, r: { min?: number; max?: number } | undefined) => !r || ((r.min === undefined || x >= r.min) && (r.max === undefined || x <= r.max))
  return t.list.filter((d) => {
    const q = d.requires
    if (q.pc_tags?.length && !c.tags?.some((tag) => q.pc_tags!.includes(tag))) return false
    if (q.reputation && !inRange(rep, q.reputation)) return false
    if (q.brood_births && (!c.isPlayer || !inRange(state.broodBirths ?? 0, q.brood_births))) return false
    return Object.entries(q.stats ?? {}).every(([k, r]) => inRange(k === 'exposure' ? exposure : v[k as LewdStat], r))
  }).slice(0, t.max)
}

// ---- 增減 ----

/** 增減一項指標（基本值），記在報告的 changes.lewd；曝露名聲記在指定的地區（沒指定時是目前的地區） */
export function addLewd(state: GameState, c: Character, key: LewdKey, delta: number, report?: Report, region?: string): number {
  if (!delta) return 0
  if (key === 'exposure') {
    // 主角的身分標籤：貴族、皇族的風流事傳得快，平民沒人在意（零頭記著，下次一起算）
    const mult = delta > 0 ? pcTagMult(c, 'exposure_mult') : 1
    if (mult !== 1) {
      const raw = delta * mult + (state.exposureCarry?.[c.id] ?? 0)
      delta = Math.floor(raw)
      const rest = Math.round((raw - delta) * 100) / 100
      if (rest) (state.exposureCarry ??= {})[c.id] = rest
      else if (state.exposureCarry) delete state.exposureCarry[c.id]
      if (!delta) return 0
    }
    const r = region ?? currentRegion(state)
    const map = ((state.exposure ??= {})[c.id] ??= {})
    const before = map[r] ?? 0
    const after = clamp(before + delta)
    if (after === before) return 0
    if (after) map[r] = after
    else delete map[r]
    if (report) (report.changes.lewd ??= []).push({ actor: c.id, stat: key, delta: after - before, after, region: r })
    return after - before
  }
  return addLewdStat(c, key, delta, report)
}

/** 增減淫亂、敏感、忍耐、順從（基本值，不含曝露名聲）；不需要存檔的其他部分（寄生物的侵蝕成長也用） */
export function addLewdStat(c: Character, key: Exclude<LewdKey, 'exposure'>, delta: number, report?: Report): number {
  if (!delta) return 0
  const stats = (c.lewd ??= { ...lewdRules.defaults })
  const before = stats[key]
  // 流派特質改變成長的速度（清心寡慾：淫亂的增加減半）；零頭記著，下次一起算
  const g = delta > 0 ? lustTotals(c).growth[key] ?? 0 : 0
  if (g) {
    const raw = delta * Math.max(0, 1 + g) + (stats.carry?.[key] ?? 0)
    delta = Math.floor(raw)
    const rest = Math.round((raw - delta) * 100) / 100
    if (rest) (stats.carry ??= {})[key] = rest
    else if (stats.carry) delete stats.carry[key]
    if (!delta) return 0
  }
  stats[key] = clamp(before + delta)
  const d = stats[key] - before
  if (d && report) (report.changes.lewd ??= []).push({ actor: c.id, stat: key, delta: d, after: stats[key] })
  return d
}

/** 套用 lewd.json 的一種成長（growth 的鍵），count 次 */
export function growLewd(state: GameState, c: Character, kind: keyof typeof lewdRules.growth, report?: Report, count = 1) {
  for (const [k, v] of Object.entries(lewdRules.growth[kind] ?? {})) if (v) addLewd(state, c, k as LewdKey, v * count, report)
  // 戰鬥中高潮：記下日子（敏感太久沒有親密場景、也沒高潮會慢慢降）
  if (kind === 'climax' && count > 0) (c.lewd ??= { ...lewdRules.defaults }).lastClimax = state.time.day
}

/** 親密場景：報告帶成人場景時，場景的主角（通常是主角本人）淫亂成長，並記下日子（太久沒有親密場景會慢慢降） */
export function noteAdultScene(state: GameState, report: Report) {
  if (!report.narration?.adult_scene) return
  // 戰鬥中只有挑逗、剝衣：交給成人場景的寫手，但不算親密場景（後來換成別的場景時照算）
  if (report.narration.tease === report.narration.adult_scene) return
  const who = report.narration.adult_actor
  const m = who ? state.party.find((x) => x.id === who) : state.party.find((x) => x.isPlayer)
  if (!m) return
  growLewd(state, m, 'adult_scene', report)
  ;(m.lewd ??= { ...lewdRules.defaults }).lastScene = report.time.end.day
}

// ---- 每天的變化 ----

const wears = (c: Character, test: (base: NonNullable<(typeof gearRules.bases)[string]>) => boolean) =>
  Object.values(c.gear ?? {}).some((g) => { const b = g && gearRules.bases[g.spec.base]; return !!b && test(b) })

/**
 * 跨過幾天（from 天到 to 天之間的每一天）：曝露名聲每天淡掉；在聚落裡穿著曝露的服裝會累積；
 * 穿成人向服裝淫亂成長、在聚落裡真空淫亂成長、穿束縛用的底材忍耐成長、被主人鎖上的裝備（與鑰匙交給別人保管的）順從成長；沒有契約的日子順從慢慢降；
 * 太久沒有親密場景，淫亂慢慢降回預設；也沒在戰鬥中高潮時，敏感也慢慢降回預設。四種下跌（曝露名聲、順從、淫亂、敏感）每次幾點照存檔規則，頻率不變。
 * 只看隊伍裡的人；不寫進報告。
 */
export function lewdDaily(state: GameState, fromDay: number, toDay: number) {
  const days = Math.min(30, toDay - fromDay)
  if (days <= 0) return
  const d = lewdRules.daily
  const loc = locationById(state.location)
  const inTown = d.settlements.includes(loc.type)
  // 每次下跌幾點（存檔規則；頻率照舊，0 不跌）
  const exposureDecay = Math.round(gameRule(state, 'exposureDecay'))
  const submissionDecay = Math.round(gameRule(state, 'submissionDecay'))
  const lewdnessDecay = Math.round(gameRule(state, 'lewdnessDecay'))
  const sensitivityDecay = Math.round(gameRule(state, 'sensitivityDecay'))
  for (let i = 1; i <= days; i++) {
    const day = fromDay + i
    for (const m of state.party) {
      const map = state.exposure?.[m.id]
      // 還在追相鄰地區目標的地區這一天不淡掉（charm.ts 的 spreadExposure）
      const chasing = map ? chasingRegions(state, m.id) : undefined
      const fade = exposureDecay
      if (map && fade) for (const r of Object.keys(map)) if (!chasing!.has(r)) addLewd(state, m, 'exposure', -fade, undefined, r)
      const level = exposureLevel(m)
      // 魅氣濃度越高累積得越快（charm.ts）
      if (inTown && level > 0) addLewd(state, m, 'exposure', Math.round(level * d.exposure_per_level * charmExposureMult(loc.id)), undefined, loc.region)
      const bonus = (b: Partial<Record<LewdKey, number>>) => { for (const [k, v] of Object.entries(b)) if (v) addLewd(state, m, k as LewdKey, v) }
      if (wears(m, (b) => b.outfit === 'adult')) bonus(d.adult_outfit)
      if (wears(m, (b) => !!b.restraint)) bonus(d.restraint)
      // 在聚落裡真空的日子
      if (inTown && d.vacuum && vacuumSides(m).length) bonus(d.vacuum)
      // 泌乳：胸前真空或曝露時，乳汁滲出來被人看見（docs/FAMILY.md 第 10 節）
      const lactExp = (familyRules.lactation as { exposure?: number } | undefined)?.exposure ?? 0
      if (inTown && lactExp && lactatingNow(m) && (vacuumSides(m).includes('top') || exposureLevel(m) >= 2)) addLewd(state, m, 'exposure', lactExp, undefined, loc.region)
      // 被鎖住的拘束具：主人鎖上的（契約還在時）、陷阱鎖住的，或自己鎖上、鑰匙交給同伴或主人保管的
      const held = (k: string | undefined) => k === 'companion' || k === 'master'
      if (Object.values(m.gear ?? {}).some((g) => (g?.locked && (contractOf(m) || lockedByThing(g.locked))) || held(keyCustody(g, m)))) bonus(d.locked)
      // 奴隸印記的順從累積（條款的 submission_every）
      const every = contractOf(m)?.terms.submission_every
      if (every && day % every === 0) addLewd(state, m, 'submission', 1)
      // 沒有契約的日子順從慢慢降（每 free_submission_every 天一次，每次幾點照存檔規則）
      if (!contractOf(m) && d.free_submission_every > 0 && day % d.free_submission_every === 0 && submissionDecay) addLewd(state, m, 'submission', -submissionDecay)
      // 太久沒有親密場景，淫亂慢慢降回預設（不會降到預設以下）
      const stats = baseLewd(m)
      if (day - (stats.lastScene ?? 0) > d.idle_days && stats.lewdness > lewdRules.defaults.lewdness) {
        const drop = Math.min(lewdnessDecay, stats.lewdness - lewdRules.defaults.lewdness)
        if (drop) addLewd(state, m, 'lewdness', -drop)
      }
      // 太久沒有親密場景、也沒在戰鬥中高潮，敏感慢慢降回預設（不會降到預設以下）
      const lastTouch = Math.max(stats.lastScene ?? 0, stats.lastClimax ?? 0)
      if (sensitivityDecay && day - lastTouch > d.sensitivity_idle_days && stats.sensitivity > lewdRules.defaults.sensitivity) {
        const drop = Math.min(sensitivityDecay, stats.sensitivity - lewdRules.defaults.sensitivity)
        if (drop) addLewd(state, m, 'sensitivity', -drop)
      }
    }
    // 淫器：記下穿著的日子（fusion.ts）
    recordFusedWear(state, day)
    // 調教室：留在擺了調教家具的房子裡的奴隸，每天順從上升（docs/LEWD_STATS.md 第 19 節）
    for (const home of Object.values(state.homes ?? {})) {
      if (!trainingRoomOf(home)) continue
      for (const c of residents(state, home.id)) if (c.bond === 'slave') addLewd(state, c, 'submission', lewdRules.training.resident_submission)
    }
    // 曝露名聲傳到相鄰地區
    spreadExposure(state)
  }
}

// ---- 奴隸的身價（docs/LEWD_STATS.md 第 23 節） ----

/** 指標超過門檻的部分與會的色情技能讓身價變高：回傳倍率（lewd.json 的 slave_price） */
export function slaveValueMult(stats: Record<LewdStat, number>, lewdSkills: number): number {
  const r = lewdRules.slave_price
  const fromStats = (Object.entries(r.per) as [LewdStat, number][]).reduce((s, [k, w]) => s + Math.max(0, (stats[k] ?? 0) - r.above) * w, 0)
  return 1 + Math.min(r.max, fromStats + lewdSkills * r.per_skill)
}

/** 這個人的身價倍率：指標與學會的色情技能 */
export function slaveValueOf(c: Pick<Character, 'lewd' | 'gear' | 'abilities'>): number {
  return slaveValueMult(lewdPowerOf(c), c.abilities.filter((id) => abilities[id]?.classes.includes('lewd')).length)
}

// ---- 給 AI ----

/** 一行分段的說明（例如「淫亂：開放；敏感：敏感；忍耐：漸成；順從：配合；在這一帶小有名氣」） */
export function lewdSummary(state: Pick<GameState, 'exposure' | 'location'>, c: Character, withNumbers = false): string {
  const v = lewdOf(c)
  const n = (x: number) => (withNumbers ? `（${x}）` : '')
  const parts = LEWD_STATS.map((k) => `${lewdName(k)}：${bandName(k, v[k], k === 'submission' && forcedSubmission(c))}${n(v[k])}`)
  const exp = exposureAt(state, c.id, currentRegion(state))
  parts.push(`${lewdName('exposure')}：在這一帶${bandName('exposure', exp)}${n(exp)}`)
  const schools = schoolsOf(c)
  if (schools.length) parts.push(`慾望流派：${schools.map(schoolName).join('、')}`)
  const binds = bindsOf(c)
  if (binds.length) parts.push(`身上的拘束：${binds.map((b) => `${b.name}${b.lock ? '（上鎖）' : ''}`).join('、')}`)
  return parts.join('；')
}

// ---- 舊存檔：補發打工線的獨特技能（慾望戰鬥 S6，docs/LEWD_STATS.md 第 11 節） ----

/** 任務的結果裡直接給的色情技能（ability 效果寫了 ability 的） */
function storyLewdSkills(def: { nodes: unknown[] }): string[] {
  const out = new Set<string>()
  const walk = (o: unknown) => {
    if (Array.isArray(o)) o.forEach(walk)
    else if (o && typeof o === 'object') {
      const r = o as Record<string, unknown>
      if (r.type === 'ability' && typeof r.ability === 'string' && abilities[r.ability]?.classes.includes('lewd')) out.add(r.ability)
      Object.values(r).forEach(walk)
    }
  }
  walk(def.nodes)
  return [...out]
}

/** 已完成的任務線，補發其中直接給予但尚未學會的色情技能。 */
export function backfillLewdSkills(state: GameState): string[] {
  const pc = state.party.find((c) => c.isPlayer)
  if (!pc) return []
  const added: string[] = []
  for (const story of stories) {
    if (state.stories?.[story.id]?.status !== 'completed') continue
    for (const id of storyLewdSkills(story)) if (!pc.abilities.includes(id)) {
      pc.abilities.push(id)
      added.push(id)
    }
  }
  return added
}

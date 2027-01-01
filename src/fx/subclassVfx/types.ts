// 5E 衍生子職業專屬 60fps Canvas 特效系統 — 共用型別契約
// 涵蓋 12 主職業 × 2 子職業 = 24 子職業、72 個 sc_* 專屬技能，提供 18 套全新多段式演出原型。

import type { SfxKind } from '../combatSfx'
import type { MartialRenderHelpers, MartialRenderHost } from '../martialVfxRenderer'
import type { SpellSigilKind } from '../spellVfxCatalog'

export type SubclassVfxPreset =
  // ── 1. 戰士／野蠻人／聖騎士（5 套）──
  | 'tactical_command_matrix'
  | 'champion_crimson_cleave'
  | 'primal_totem_spirit'
  | 'holy_bastion_nimbus'
  | 'vengeance_judgment_blade'
  // ── 2. 遊俠／遊蕩者／武僧（5 套）──
  | 'hunter_precision_volley'
  | 'umbral_nightmare_barrage'
  | 'assassin_crimson_mark'
  | 'swashbuckler_rose_duel'
  | 'monk_qi_shadow_palm'
  // ── 3. 吟遊詩人／牧師／德魯伊／法師（4 套）──
  | 'bard_symphony_waltz'
  | 'divine_corona_sanctuary'
  | 'nature_lunar_spore'
  | 'arcane_prism_cataclysm'
  // ── 4. 東方炎華：武夫／仙術師（4 套）──
  | 'badao_overlord_cleave'
  | 'qimai_taiji_meridian'
  | 'jianxiu_myriad_swords'
  | 'fulu_bagua_five_elements'

export interface SubclassVfxSpec {
  preset: SubclassVfxPreset
  /** 同套原型內的招式變體（如 command / feint / tactician、bear / wolf / avatar、life / light 等） */
  variant: string
  /** 對應子職業 ID（便於測試驗證與調試） */
  subclassId: string
  /** 對應技能 ID（sc_*） */
  abilityId: string
  sigil?: SpellSigilKind
  primary: string
  secondary: string
  core: string
  /** 深色墨線／描底對比色，確保淺色羊皮紙與深色 3D 棋盤同樣銳利醒目 */
  ink: string
  /** 第四點綴色（符籙／星光／花瓣／次元素） */
  accent?: string
  durationMs: number
  shakePx: number
  grand?: boolean
  /** 連斬段數／箭矢數／飛劍數／符印數 */
  count?: number
  /** 建議配套音效類型 */
  sfxHint?: SfxKind
}

export interface SubclassVfxRenderCtx {
  ctx: CanvasRenderingContext2D
  sp: MartialRenderHost
  spec: SubclassVfxSpec
  cw: number
  ch: number
  t: number
  fromX: number
  fromY: number
  targets: { x: number; y: number }[]
  unitR: number
  /** 以 unitR/44 歸一化的尺度倍率，適配 2D 與 3D 棋盤 */
  s: number
  crit: boolean
  h: MartialRenderHelpers
}

export const SUBCLASS_VFX_PRESET_SET: ReadonlySet<string> = new Set<SubclassVfxPreset>([
  'tactical_command_matrix',
  'champion_crimson_cleave',
  'primal_totem_spirit',
  'holy_bastion_nimbus',
  'vengeance_judgment_blade',
  'hunter_precision_volley',
  'umbral_nightmare_barrage',
  'assassin_crimson_mark',
  'swashbuckler_rose_duel',
  'monk_qi_shadow_palm',
  'bard_symphony_waltz',
  'divine_corona_sanctuary',
  'nature_lunar_spore',
  'arcane_prism_cataclysm',
  'badao_overlord_cleave',
  'qimai_taiji_meridian',
  'jianxiu_myriad_swords',
  'fulu_bagua_five_elements',
])

export function isSubclassVfxPreset(preset: string): preset is SubclassVfxPreset {
  return SUBCLASS_VFX_PRESET_SET.has(preset)
}

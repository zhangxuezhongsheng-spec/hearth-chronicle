// 全系法術技能特效編排目錄（專為法師 45 個法術與全施法職業設計）
// 負責將戰鬥時間軸上的行動名稱、元素類型與命中數量，精準映射至 18 種專屬多段式法術演出原型。

import type { SfxKind } from './combatSfx'

export type SpellSigilKind = 'arcane' | 'flame' | 'frost' | 'thunder'

export type SpellVfxPreset =
  | 'fire_bolt'
  | 'scorching_ray'
  | 'fireball'
  | 'flame_cone'
  | 'meteor_swarm'
  | 'frost_beam'
  | 'ice_knife'
  | 'blizzard_storm'
  | 'cone_of_cold'
  | 'lightning_bolt'
  | 'shocking_grasp'
  | 'chain_lightning'
  | 'sonic_wave'
  | 'magic_missile'
  | 'disintegrate'
  | 'sunburst'
  | 'holy_heal'
  | 'poison_cloud'
  | 'psychic_mind'
  | 'power_word'
  | 'arcane_shield'
  | 'teleport_blink'
  | 'time_stop'
  | 'astral_cataclysm'

export interface SpellVfxSpec {
  preset: SpellVfxPreset
  sigil: SpellSigilKind
  primary: string
  secondary: string
  core: string
  durationMs: number
  shakePx: number
  /** 是否為全場／超大範圍終極法術 */
  grand?: boolean
}

export interface SpellVfxEvent {
  id: number
  spec: SpellVfxSpec
  /** 施法者中心百分比座標 (0..100) */
  fromX: number
  fromY: number
  /** 所有命中目標中心百分比座標 (0..100) */
  targets: { x: number; y: number }[]
  crit: boolean
  speedScale: number
  /** 技能顯示名稱（供部分真言／終極技微幅展示） */
  actionName: string
}

/** 依具體法術名稱、元素與目標形態，解析專屬法術特效規格；純物理武器攻擊回傳 null */
export function resolveSpellVfx(opts: {
  action: string
  sfxKind: SfxKind
  element?: string
  hasDamage: boolean
  hasHeal: boolean
  isBuff: boolean
  isTeleport?: boolean
  hitCount: number
}): SpellVfxSpec | null {
  const { action, sfxKind, element, hasDamage, hasHeal, isBuff, isTeleport, hitCount } = opts
  const name = action.trim()

  // 1. 明確按招牌法術名稱精準配對專屬高光演出（涵蓋法師全 45 法術與主流施法技）
  if (/星辰湮滅|終末法典|天墜星辰/.test(name)) {
    return { preset: 'astral_cataclysm', sigil: 'arcane', primary: '#c57aff', secondary: '#5ee7ff', core: '#fff7d6', durationMs: 1280, shakePx: 9, grand: true }
  }
  if (/時間暫停|時停/.test(name)) {
    return { preset: 'time_stop', sigil: 'arcane', primary: '#ffd966', secondary: '#7dd3fc', core: '#ffffff', durationMs: 1150, shakePx: 4, grand: true }
  }
  if (/流星爆|隕石|天火/.test(name)) {
    return { preset: 'meteor_swarm', sigil: 'flame', primary: '#ff5d2e', secondary: '#ffbd45', core: '#fff5cc', durationMs: 1180, shakePx: 9, grand: true }
  }
  if (/延遲爆裂火球|火球術|爆炎|炎爆/.test(name)) {
    return { preset: 'fireball', sigil: 'flame', primary: '#ff6a28', secondary: '#ffc44d', core: '#fff7d4', durationMs: 960, shakePx: 7 }
  }
  if (/燃燒之手|烈焰吐息|火浪|噴火/.test(name)) {
    return { preset: 'flame_cone', sigil: 'flame', primary: '#ff7426', secondary: '#ffd159', core: '#fff9de', durationMs: 820, shakePx: 4 }
  }
  if (/灼熱射線|連珠火/.test(name)) {
    return { preset: 'scorching_ray', sigil: 'flame', primary: '#ff7d2e', secondary: '#ffdc6b', core: '#ffffff', durationMs: 780, shakePx: 3 }
  }
  if (/火焰箭|火彈|炎箭/.test(name)) {
    return { preset: 'fire_bolt', sigil: 'flame', primary: '#ff7b29', secondary: '#ffd562', core: '#fff9e0', durationMs: 680, shakePx: 2.5 }
  }
  if (/冰風暴|暴風雪|冰雹/.test(name)) {
    return { preset: 'blizzard_storm', sigil: 'frost', primary: '#56ccff', secondary: '#b8f0ff', core: '#ffffff', durationMs: 1020, shakePx: 5, grand: true }
  }
  if (/寒冰錐|冰霜吐息|霜浪/.test(name)) {
    return { preset: 'cone_of_cold', sigil: 'frost', primary: '#63d5ff', secondary: '#c8f5ff', core: '#ffffff', durationMs: 860, shakePx: 4 }
  }
  if (/冰刃|冰槍|霜矛/.test(name)) {
    return { preset: 'ice_knife', sigil: 'frost', primary: '#66d6ff', secondary: '#d0f7ff', core: '#ffffff', durationMs: 720, shakePx: 3 }
  }
  if (/寒冰射線|凍霜|冰箭/.test(name)) {
    return { preset: 'frost_beam', sigil: 'frost', primary: '#5bcaff', secondary: '#b8f1ff', core: '#ffffff', durationMs: 700, shakePx: 2.5 }
  }
  if (/連環閃電|連鎖閃電|雷鏈/.test(name)) {
    return { preset: 'chain_lightning', sigil: 'thunder', primary: '#6be5ff', secondary: '#a78bfa', core: '#ffffff', durationMs: 920, shakePx: 6 }
  }
  if (/閃電束|天雷|落雷|雷擊/.test(name)) {
    return { preset: 'lightning_bolt', sigil: 'thunder', primary: '#7be8ff', secondary: '#b294ff', core: '#ffffff', durationMs: 820, shakePx: 5.5 }
  }
  if (/電爪|電擊|雷掌/.test(name)) {
    return { preset: 'shocking_grasp', sigil: 'thunder', primary: '#67e8f9', secondary: '#c4b5fd', core: '#ffffff', durationMs: 660, shakePx: 3 }
  }
  if (/雷鳴波|碎裂術|烈風推斥|音爆|震盪波|狂風/.test(name)) {
    return { preset: 'sonic_wave', sigil: 'thunder', primary: '#93c5fd', secondary: '#e0f2fe', core: '#ffffff', durationMs: 780, shakePx: 5 }
  }
  if (/解離術|湮滅射線|瓦解/.test(name)) {
    return { preset: 'disintegrate', sigil: 'arcane', primary: '#38f59a', secondary: '#b6ff8f', core: '#ffffff', durationMs: 960, shakePx: 6.5 }
  }
  if (/魔法飛彈|奧術飛彈|星彈/.test(name)) {
    return { preset: 'magic_missile', sigil: 'arcane', primary: '#b57cff', secondary: '#67e8f9', core: '#ffffff', durationMs: 840, shakePx: 3 }
  }
  if (/陽爆術|烈日|聖焰|聖光術|神聖|審判|光耀|黎明/.test(name)) {
    return { preset: 'sunburst', sigil: 'flame', primary: '#ffd452', secondary: '#fff2a6', core: '#ffffff', durationMs: 960, shakePx: 5.5, grand: hitCount > 1 }
  }
  if (/毒氣噴濺|病弱射線|毒霧|酸液|腐蝕|劇毒/.test(name)) {
    return { preset: 'poison_cloud', sigil: 'thunder', primary: '#68e35b', secondary: '#bef264', core: '#ecfccb', durationMs: 820, shakePx: 2.5 }
  }
  if (/突觸靜電|心靈之楔|弱智術|困惑術|恐懼術|塔莎狂笑術|奧托迷舞|心靈|幻術|催眠/.test(name)) {
    return { preset: 'psychic_mind', sigil: 'arcane', primary: '#f472b6', secondary: '#c084fc', core: '#fdf2f8', durationMs: 840, shakePx: 3.5 }
  }
  if (/律令：死|律令：震懾|力場牢籠|定身術|反制法術|封印|禁錮|咒殺/.test(name)) {
    const dark = /死|咒殺|暗/.test(name)
    return {
      preset: 'power_word',
      sigil: 'thunder',
      primary: dark ? '#ef4444' : '#c084fc',
      secondary: dark ? '#7c3aed' : '#fbbf24',
      core: '#fff7ed',
      durationMs: 920,
      shakePx: dark ? 7 : 4.5,
    }
  }
  if (isTeleport || /迷蹤步|次元躍遷|閃現|瞬移|傳送/.test(name)) {
    return { preset: 'teleport_blink', sigil: 'arcane', primary: '#818cf8', secondary: '#5eead4', core: '#ffffff', durationMs: 720, shakePx: 1.5 }
  }
  if (/護盾術|劍刃防護|石膚術|虛假生命|朦朧術|高等隱形術|加速術|奧術回復|法師護甲|祝福|庇護|靈盾/.test(name)) {
    const isHaste = /加速|回復/.test(name)
    return {
      preset: 'arcane_shield',
      sigil: 'arcane',
      primary: isHaste ? '#fbbf24' : '#60a5fa',
      secondary: isHaste ? '#67e8f9' : '#c084fc',
      core: '#ffffff',
      durationMs: 780,
      shakePx: 0,
    }
  }

  // 2. 通用元素／法術回退（讓牧師、德魯伊、吟遊詩人、仙術師與怪物法術全數享有華麗特效！）
  if (hasHeal || sfxKind === 'heal') {
    return { preset: 'holy_heal', sigil: 'flame', primary: '#5ee88b', secondary: '#fde047', core: '#ffffff', durationMs: 820, shakePx: 0 }
  }

  const el = element ?? ''
  if (sfxKind === 'fire' || el === '火焰') {
    return hitCount > 1
      ? { preset: 'fireball', sigil: 'flame', primary: '#ff6a28', secondary: '#ffc44d', core: '#fff7d4', durationMs: 920, shakePx: 6 }
      : { preset: 'fire_bolt', sigil: 'flame', primary: '#ff7b29', secondary: '#ffd562', core: '#fff9e0', durationMs: 680, shakePx: 2.5 }
  }
  if (sfxKind === 'cold' || el === '寒冰') {
    return hitCount > 1
      ? { preset: 'blizzard_storm', sigil: 'frost', primary: '#56ccff', secondary: '#b8f0ff', core: '#ffffff', durationMs: 960, shakePx: 4.5 }
      : { preset: 'frost_beam', sigil: 'frost', primary: '#5bcaff', secondary: '#b8f1ff', core: '#ffffff', durationMs: 700, shakePx: 2.5 }
  }
  if (sfxKind === 'lightning' || el === '閃電') {
    return hitCount > 1
      ? { preset: 'chain_lightning', sigil: 'thunder', primary: '#6be5ff', secondary: '#a78bfa', core: '#ffffff', durationMs: 900, shakePx: 5.5 }
      : { preset: 'lightning_bolt', sigil: 'thunder', primary: '#7be8ff', secondary: '#b294ff', core: '#ffffff', durationMs: 780, shakePx: 4.5 }
  }
  if (sfxKind === 'thunder' || el === '雷鳴') {
    return { preset: 'sonic_wave', sigil: 'thunder', primary: '#93c5fd', secondary: '#e0f2fe', core: '#ffffff', durationMs: 760, shakePx: 4.5 }
  }
  if (sfxKind === 'force' || el === '奧術') {
    return { preset: 'magic_missile', sigil: 'arcane', primary: '#b57cff', secondary: '#67e8f9', core: '#ffffff', durationMs: 800, shakePx: 3 }
  }
  if (sfxKind === 'radiant' || el === '神聖') {
    return { preset: 'sunburst', sigil: 'flame', primary: '#ffd452', secondary: '#fff2a6', core: '#ffffff', durationMs: 880, shakePx: 4.5 }
  }
  if (sfxKind === 'poison' || sfxKind === 'acid' || el === '毒素' || el === '酸蝕') {
    return { preset: 'poison_cloud', sigil: 'thunder', primary: '#68e35b', secondary: '#bef264', core: '#ecfccb', durationMs: 800, shakePx: 2.5 }
  }
  if (sfxKind === 'psychic' || el === '心靈') {
    return { preset: 'psychic_mind', sigil: 'arcane', primary: '#f472b6', secondary: '#c084fc', core: '#fdf2f8', durationMs: 800, shakePx: 3 }
  }
  if (sfxKind === 'necrotic' || el === '暗影') {
    return { preset: 'power_word', sigil: 'thunder', primary: '#a855f7', secondary: '#ef4444', core: '#fae8ff', durationMs: 860, shakePx: 4 }
  }

  // 法術型增益（非「防禦」「疾跑」等純物理動作）
  if (isBuff && !hasDamage && !/^(防禦|疾跑|撤退|蓄力|戰吼|狂暴)$/.test(name) && /術|咒|印|光|靈|星|盾|祈|歌|法|訣/.test(name)) {
    return { preset: 'arcane_shield', sigil: 'arcane', primary: '#60a5fa', secondary: '#c084fc', core: '#ffffff', durationMs: 760, shakePx: 0 }
  }

  return null
}

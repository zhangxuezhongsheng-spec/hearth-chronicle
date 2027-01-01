// 全系非魔法戰鬥技能特效編排目錄（近戰武技、武器普攻、弓箭射擊、位移衝鋒、擊退撞牆、戰嚎與防禦姿態）
// 與 spellVfxCatalog.ts 共享 60fps 高對比 Canvas 渲染引擎，絕不使用法師魔法陣，
// 改採高張力刀光斬弧、碎地裂紋、破風馬赫錐、實體箭矢彈道與盾徽光幕，在明亮羊皮紙／3D 桌遊棋盤上銳利奪目。

import type { SfxKind } from './combatSfx'
import type { SpellSigilKind, SpellVfxPreset, SpellVfxSpec } from './spellVfxCatalog'
import type { SubclassVfxPreset, SubclassVfxSpec } from './subclassVfx/types'

export type MartialVfxPreset =
  // 一、位移與戰術機動（6 種）
  | 'charge_rush'
  | 'leap_slam'
  | 'shadow_blink'
  | 'retreat_vault'
  | 'dash_wind'
  | 'knockback_shove'
  // 二、近戰、弓箭與武技攻擊（9 種）
  | 'melee_slash'
  | 'melee_heavy_cleave'
  | 'melee_whirlwind'
  | 'melee_thrust'
  | 'melee_flurry'
  | 'melee_bludgeon'
  | 'shadow_backstab'
  | 'ranged_arrow'
  | 'arrow_rain'
  // 三、戰嚎、防禦姿態與失手招架（3 種）
  | 'martial_warcry'
  | 'martial_guard'
  | 'martial_miss'

export type CombatVfxPreset = SpellVfxPreset | MartialVfxPreset | SubclassVfxPreset

export type MartialVfxVariant =
  | 'default'
  | 'holy'
  | 'wind_leap'
  | 'heavy_earth'
  | 'claw'
  | 'rapid'
  | 'blade_wave'
  | 'wall_slam'
  | 'pull'
  | 'feint'

export interface MartialVfxSpec {
  preset: MartialVfxPreset
  /** 兼容統一渲染介面（武技不繪製法師魔法陣） */
  sigil?: SpellSigilKind
  primary: string
  secondary: string
  core: string
  /** 暗色勾邊／刀背／地縫對比色（確保在淺色羊皮紙石磚棋盤上刀刀銳利） */
  ink: string
  durationMs: number
  shakePx: number
  grand?: boolean
  variant?: MartialVfxVariant
  /** 連射箭矢數／多段連斬段數 */
  count?: number
}

export type CombatVfxSpec = SpellVfxSpec | MartialVfxSpec | SubclassVfxSpec

export interface CombatVfxEvent {
  id: number
  spec: CombatVfxSpec
  /** 發起點中心百分比座標 (0..100) */
  fromX: number
  fromY: number
  /** 所有目標／落點中心百分比座標 (0..100) */
  targets: { x: number; y: number }[]
  crit: boolean
  speedScale: number
  actionName: string
  /** 可選的完整折線路徑百分比座標（供衝鋒拖尾、躍擊弧線使用） */
  pathPcts?: { x: number; y: number }[]
}

/** 解析非魔法位移／戰術機動類行動（衝鋒、飛躍、影步、後撤、疾跑、脫離、擊退／拉近／撞牆） */
export function resolveMoveVfx(opts: {
  action: string
  isTeleport?: boolean
  moveKind?: 'charge' | 'leap' | 'retreat' | 'dash' | 'disengage' | 'knockback' | 'pull' | 'shove' | 'teleport'
  collided?: boolean
}): MartialVfxSpec | null {
  const name = opts.action.trim()
  const mk = opts.moveKind

  // 1) 影步／無面影殺／猩紅血步／流沙潛行＆基礎怪瞬移刺殺專屬暗影瞬閃
  if (/影步|無面影殺|猩紅血步|永夜血影|流沙潛行|影襲切後|暗影絕殺|幽影閃切|潛地突襲|時隙閃回斬|魅影貼身閃|裂隙暗影切殺|血月裁決瞬殺/.test(name)) {
    return {
      preset: 'shadow_blink',
      primary: '#dc2626',
      secondary: '#9333ea',
      core: '#ffe4e6',
      ink: '#180c24',
      durationMs: 680,
      shakePx: 3.5,
    }
  }

  // 2) 直線衝鋒（衝撞／猛衝斬／聖光衝鋒／鐵甲撞擊／怯薛奔襲／隕星聖盾衝鋒）
  if (mk === 'charge' || /衝鋒至|直線衝鋒|鐵甲撞擊|怯薛奔襲|隕星聖盾衝鋒/.test(name)) {
    const isHoly = /聖光|神聖|正義|榮光|隕星|聖盾/.test(name)
    return {
      preset: 'charge_rush',
      primary: isHoly ? '#f59e0b' : '#ea580c',
      secondary: isHoly ? '#fef08a' : '#facc15',
      core: '#ffffff',
      ink: isHoly ? '#451a03' : '#2a120a',
      durationMs: 620,
      shakePx: isHoly ? 4.5 : 4,
      variant: isHoly ? 'holy' : 'default',
    }
  }

  // 3) 飛躍（野蠻飛躍砸地／獵殺飛撲／高空俯衝掠襲／輕功掠影斬／霜淵海獸躍襲）
  if (mk === 'leap' || /飛躍至|野蠻飛躍|疾步|獵殺飛撲|高空俯衝掠襲|超聲波俯衝|輕功掠影斬|霜淵海獸躍襲/.test(name)) {
    const isWind = /疾步|輕功|踏風|高空|俯衝|超聲波|掠影/.test(name)
    return {
      preset: 'leap_slam',
      primary: isWind ? '#0ea5e9' : '#dc2626',
      secondary: isWind ? '#bae6fd' : '#f59e0b',
      core: '#fffbeb',
      ink: isWind ? '#0c2a3d' : '#2b1008',
      durationMs: isWind ? 640 : 820,
      shakePx: isWind ? 1.5 : 6.5,
      variant: isWind ? 'wind_leap' : 'heavy_earth',
      grand: !isWind,
    }
  }

  // 4) 後撤步法（後躍射擊／後躍撤射／煙幕遁走／花俏步法／後撤至）
  if (mk === 'retreat' || /後撤至|後躍撤射|煙幕遁走/.test(name)) {
    return {
      preset: 'retreat_vault',
      primary: '#0284c7',
      secondary: '#e0f2fe',
      core: '#ffffff',
      ink: '#172554',
      durationMs: 560,
      shakePx: 0,
    }
  }

  // 5) 疾跑 & 脫離
  if (mk === 'dash' || /^疾跑/.test(name)) {
    return {
      preset: 'dash_wind',
      primary: '#0ea5e9',
      secondary: '#fbbf24',
      core: '#ffffff',
      ink: '#0f2942',
      durationMs: 560,
      shakePx: 0,
    }
  }
  if (mk === 'disengage' || /^脫離/.test(name)) {
    return {
      preset: 'dash_wind',
      primary: '#64748b',
      secondary: '#cbd5e1',
      core: '#f8fafc',
      ink: '#1e293b',
      durationMs: 540,
      shakePx: 0,
      variant: 'feint',
    }
  }

  // 6) 推擠／擊退／拉近／撞牆（涵蓋鉤拉、毒藤拽扯、蛛絲牽縛、觸手拖曳、紅綢牽引、虛空牽引、盾擊撞牆）
  if (mk === 'knockback' || mk === 'pull' || mk === 'shove' || name === '推擠' || /鉤拉|拽扯|牽縛|拖曳|牽引|盾擊撞牆|核心過載爆破|深淵巨獸碎地/.test(name)) {
    const isPull = mk === 'pull' || /鉤拉|拽扯|牽縛|拖曳|牽引/.test(name)
    const wall = !!opts.collided
    return {
      preset: 'knockback_shove',
      primary: wall ? '#dc2626' : isPull ? '#0284c7' : '#d97706',
      secondary: wall ? '#fde047' : isPull ? '#7dd3fc' : '#fed7aa',
      core: '#ffffff',
      ink: wall ? '#3b0a0a' : '#291c0e',
      durationMs: wall ? 660 : 520,
      shakePx: wall ? 6 : 3,
      variant: wall ? 'wall_slam' : isPull ? 'pull' : 'default',
    }
  }

  return null
}

/** 解析所有非魔法近戰攻擊、遠程弓箭、格鬥武技、戰嚎狂暴、防禦姿態與失手招架特效 */
export function resolveMartialVfx(opts: {
  action: string
  sfxKind: SfxKind
  element?: string
  hasDamage: boolean
  hasHeal: boolean
  isBuff: boolean
  isMiss?: boolean
  ranged: boolean
  hitCount: number
}): MartialVfxSpec {
  const { action, sfxKind, element, hasDamage, isBuff, isMiss, ranged, hitCount } = opts
  const name = action.trim()

  // 0) 未命中（Miss）：俐落的揮空風弧／金屬招架微火花
  if (isMiss) {
    return {
      preset: 'martial_miss',
      primary: '#94a3b8',
      secondary: '#e2e8f0',
      core: '#ffffff',
      ink: '#334155',
      durationMs: 380,
      shakePx: 0,
    }
  }

  // 1) 防禦姿態／舉盾／守護系非魔法增益
  if (
    name === '防禦' ||
    (!hasDamage && /防禦|鐵壁|招架|格擋|堅守|舉盾|先祖守護|守望意志|守護光環|護身陣|盾牆|堅毅|符文石甲|聖盾祝福/.test(name))
  ) {
    return {
      preset: 'martial_guard',
      primary: '#d97706',
      secondary: '#93c5fd',
      core: '#fffbeb',
      ink: '#1e293b',
      durationMs: 680,
      shakePx: 0,
    }
  }

  // 2) 閃避／步法類自身機動增益（醉仙步、閃避本能、移花接木）
  if (!hasDamage && /閃避本能|醉仙步|疾步|輕功|踏風|殘影|閃身/.test(name)) {
    return {
      preset: 'dash_wind',
      primary: '#0ea5e9',
      secondary: '#fde68a',
      core: '#ffffff',
      ink: '#0f2942',
      durationMs: 620,
      shakePx: 0,
      variant: 'feint',
    }
  }

  // 3) 戰嚎／戰吼／狂暴／集結號令／鼓舞／戰神之姿／動作如潮／威壓挑釁／督戰號角
  if (
    !hasDamage &&
    (isBuff || /戰嚎|戰吼|戰歌|狂暴|戰神之姿|動作如潮|集結號令|狂熱臨場|榮光鼓舞|征服威壓|王冠挑戰|激昂之歌|高等激勵|安可|蓄力|誓言|怒吼|咆哮|威嚇|嘲諷|破釜沉舟|決意|聚氣|內息|督戰號角|狼群呼嘯/.test(name))
  ) {
    const isFury = /狂暴|戰神|怒|嚎|吼|威壓|咆哮|破釜|呼嘯/.test(name)
    return {
      preset: 'martial_warcry',
      primary: isFury ? '#dc2626' : '#d97706',
      secondary: isFury ? '#f59e0b' : '#fde047',
      core: '#fffbeb',
      ink: isFury ? '#3b0a0a' : '#3a2208',
      durationMs: 760,
      shakePx: isFury ? 4 : 2,
      grand: hitCount > 1 || /集結|戰歌|狂熱|榮光|征服|戰嚎|戰吼/.test(name),
    }
  }

  // 4) 箭雨／天穹之矢／齊射／火銃破甲齊射／蟲群／羽刃／霜翎等大範圍遠程物理傾瀉
  if (/箭雨|箭雨風暴|天穹之矢|齊射|潛行者連擊|萬箭|亂箭|蟲群|羽刃亂射|萬羽霜翎/.test(name)) {
    const isStorm = /風暴|天穹|萬箭|羽刃|萬羽|火銃/.test(name)
    return {
      preset: 'arrow_rain',
      primary: /火銃/.test(name) ? '#ea580c' : /萬羽/.test(name) ? '#38bdf8' : isStorm ? '#d97706' : '#0284c7',
      secondary: /火銃/.test(name) ? '#fde047' : /萬羽/.test(name) ? '#e0f2fe' : isStorm ? '#fde047' : '#bae6fd',
      core: '#ffffff',
      ink: '#1e293b',
      durationMs: isStorm ? 960 : 840,
      shakePx: isStorm ? 4.5 : 3,
      grand: isStorm || hitCount > 1,
      count: isStorm ? 20 : 14,
    }
  }

  // 5) 旋風斬／橫掃千軍／橫掃／風捲殘雲（360° 周身刀刃旋風）
  if (/旋風斬|橫掃千軍|橫掃|風捲殘雲|迴旋斬|圓月斬/.test(name)) {
    const isBig = /旋風|千軍|風捲/.test(name)
    return {
      preset: 'melee_whirlwind',
      primary: isBig ? '#dc2626' : '#2563eb',
      secondary: isBig ? '#fbbf24' : '#93c5fd',
      core: '#ffffff',
      ink: '#1e1b2e',
      durationMs: isBig ? 760 : 660,
      shakePx: isBig ? 5.5 : 3.5,
      grand: isBig || hitCount >= 2,
    }
  }

  // 6) 偷襲／暗殺／背刺／靈魂收割／點穴／封穴／毒牙／割喉／無面影殺＆基礎怪刺殺技
  if (/偷襲|暗殺|背刺|靈魂收割|點穴|封穴|毒牙|割喉|影襲|致命一擊|絕殺|要害|無面影殺|幽影閃切|潛地突襲|魅影貼身閃|時隙閃回斬|裂隙暗影切殺|血月裁決瞬殺|屍煞吸髓/.test(name)) {
    return {
      preset: 'shadow_backstab',
      primary: '#be123c',
      secondary: '#9333ea',
      core: '#ffe4e6',
      ink: '#1a0616',
      durationMs: 640,
      shakePx: 4.5,
    }
  }

  // 7) 重擊／粉碎重擊／蠻力劈砍／泰坦之擊／魯莽猛擊／以牙還牙／天下無雙／猛衝斬／處決／督軍斷岳／可汗鐵蹄／千甲巨螯
  if (/泰坦之擊|天下無雙|粉碎重擊|蠻力劈砍|魯莽猛擊|以牙還牙|猛衝斬|重擊|重劈|處決|斬殺|破軍|裂空斬|斷鋼|斷岳破陣|鐵蹄踏破|千甲巨螯|黑曜石翼|隕星聖盾衝鋒|怯薛奔襲|高空俯衝掠襲/.test(name)) {
    const isTitan = /泰坦|無雙|粉碎|處決|斷岳|鐵蹄|千甲巨螯|黑曜石翼|隕星/.test(name)
    return {
      preset: 'melee_heavy_cleave',
      primary: isTitan ? '#b91c1c' : '#d97706',
      secondary: '#fde047',
      core: '#fffbeb',
      ink: '#290d0a',
      durationMs: isTitan ? 760 : 660,
      shakePx: isTitan ? 7 : 5,
      grand: isTitan,
    }
  }

  // 8) 劍氣／劍河（青金月牙遠程刀氣波）
  if (/劍氣|劍河|飛劍|劍芒|氣刃/.test(name)) {
    return {
      preset: 'melee_slash',
      primary: '#0284c7',
      secondary: '#67e8f9',
      core: '#ffffff',
      ink: '#0f172a',
      durationMs: 660,
      shakePx: 3.5,
      variant: 'blade_wave',
      grand: hitCount > 1,
    }
  }

  // 9) 地裂／崩地重擊／野蠻飛躍（砸地傷害段）／大地震顫／踐踏／衝撞／撼地重踏／深淵巨獸碎地／鐵甲撞擊
  if (/地裂|崩地重擊|野蠻飛躍|大地震顫|踐踏|衝撞|重錘|砸地|震地|撼地重踏|深淵巨獸碎地|鐵甲撞擊|霜淵海獸躍襲|霹靂震天砲|核心過載爆破/.test(name)) {
    return {
      preset: 'melee_bludgeon',
      primary: '#c2410c',
      secondary: '#facc15',
      core: '#fffbeb',
      ink: '#2c1208',
      durationMs: 740,
      shakePx: 6.5,
      variant: 'heavy_earth',
      grand: hitCount > 1 || /地裂|崩地|野蠻飛躍|震顫|撼地|碎地|霜淵|霹靂|過載/.test(name),
    }
  }

  // 10) 多段連斬／連環刺／刀舞／疾風連斬／獸爪／撕裂／噬咬／連環腿／雙重殘影斬／輕功掠影斬
  if (/獸爪|爪擊|利爪|撕裂|啃咬|噬咬|撲咬|撕咬|獵殺飛撲/.test(name)) {
    return {
      preset: 'melee_flurry',
      primary: '#b91c1c',
      secondary: '#fca5a5',
      core: '#fff1f2',
      ink: '#2a0808',
      durationMs: 600,
      shakePx: 3.5,
      variant: 'claw',
      count: 3,
    }
  }
  if (/連環刺|刀舞|疾風連斬|連環腿|亂舞|雙擊|連擊|連斬|疾刺|狂風快劍|百裂|雙重殘影斬|輕功掠影斬/.test(name)) {
    return {
      preset: 'melee_flurry',
      primary: '#0284c7',
      secondary: '#fbbf24',
      core: '#ffffff',
      ink: '#172554',
      durationMs: 660,
      shakePx: 3.5,
      count: 4,
    }
  }

  // 11) 遠程弓弩／飛刀／瞄準射擊／致命一箭／連射／速射／釘射／絆足箭／後躍射擊／穿甲狙擊／絆足捕網／爆裂秘矢
  if (
    /射擊|撤射|狙擊|捕網|一箭|連射|速射|釘射|絆足箭|爆裂秘矢|弓|箭|弩|飛刀|投擲|擲斧|標槍|吹箭|石彈|甩鞭|荊棘鞭/.test(name) ||
    (ranged && (sfxKind === 'piercing' || element === '穿刺'))
  ) {
    const isRapid = /連射|速射|連發|多箭/.test(name)
    const isSnipe = /致命|瞄準|爆裂|穿心|穿甲|狙擊/.test(name)
    return {
      preset: 'ranged_arrow',
      primary: isSnipe ? '#dc2626' : '#0284c7',
      secondary: isSnipe ? '#fde047' : '#bae6fd',
      core: '#ffffff',
      ink: '#1e293b',
      durationMs: isRapid ? 680 : 580,
      shakePx: isSnipe ? 4 : 2,
      variant: isRapid ? 'rapid' : 'default',
      count: isRapid ? 3 : 1,
    }
  }

  // 12) 推擠／盾擊撞牆／鉤拉牽引（作為攻擊項入口）
  if (name === '推擠' || /盾擊撞牆|鐵鏈鉤拉|毒藤拽扯|蛛絲牽縛|觸手拖曳|紅綢牽引|虛空折躍牽引/.test(name)) {
    const isPull = /鉤拉|拽扯|牽縛|拖曳|牽引/.test(name)
    return {
      preset: 'knockback_shove',
      primary: isPull ? '#0284c7' : '#d97706',
      secondary: isPull ? '#7dd3fc' : '#fed7aa',
      core: '#ffffff',
      ink: '#291c0e',
      durationMs: 520,
      shakePx: 3,
      variant: isPull ? 'pull' : 'default',
    }
  }

  // 13) 盾擊／崩拳／震勁／掃堂腿／絆摔／撲倒／柄擊／鈍擊武器普攻
  if (
    sfxKind === 'bludgeoning' ||
    element === '鈍擊' ||
    /盾擊|崩拳|震勁|掃堂腿|絆摔|撲倒|柄擊|拳|掌|踢|腿|鎚|錘|棒|棍|撞|砸|拍/.test(name)
  ) {
    return {
      preset: 'melee_bludgeon',
      primary: '#d97706',
      secondary: '#fde047',
      core: '#fffbeb',
      ink: '#2b1808',
      durationMs: 580,
      shakePx: 4,
    }
  }

  // 14) 透甲槍／快刺／穿刺近戰武器普攻
  if (sfxKind === 'piercing' || element === '穿刺' || /刺|槍|矛|戟|穿甲|破甲|突擊|匕/.test(name)) {
    return {
      preset: 'melee_thrust',
      primary: '#0284c7',
      secondary: '#bae6fd',
      core: '#ffffff',
      ink: '#0f172a',
      durationMs: 540,
      shakePx: 3,
    }
  }

  // 15) 遠程其他物理普攻（如投石等）
  if (ranged) {
    return {
      preset: 'ranged_arrow',
      primary: '#d97706',
      secondary: '#fde68a',
      core: '#ffffff',
      ink: '#291c0e',
      durationMs: 560,
      shakePx: 2,
    }
  }

  // 16) 默認近戰斬擊（普通攻擊／長劍／太刀／戰斧／彎刀／借機攻擊）
  return {
    preset: 'melee_slash',
    primary: '#334155',
    secondary: '#fbbf24',
    core: '#ffffff',
    ink: '#0f172a',
    durationMs: 520,
    shakePx: 2.5,
  }
}

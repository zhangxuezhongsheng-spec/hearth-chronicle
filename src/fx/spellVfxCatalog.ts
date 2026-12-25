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
  | 'summon_circle'
  | 'blood_moon_nova'
  | 'abyssal_vortex'
  | 'emerald_thorn_eruption'
  | 'solar_eclipse_cleave'
  | 'draconic_cataclysm'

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

  // 0. 世界首領＆神話首領＆基礎怪物召喚／招牌特效編排（涵蓋全 37 位世界 Boss 與 64 個 m_sk_* 基礎怪特色技）
  if (/召喚增援|召靈|亡軍集結|跳幫|冰骸復甦|怨魂引渡|毒蛇分裂|巨觸湧現|母體分裂|陵衛甦醒|亡騎衝鋒號|迴路展開|白骨屍山|鎮陵石獸|血誓魔門|雷靈召潮|餘燼聖衛|魔潮湧生|血月眷屬|造物織成|狼群嚎召|狼群呼嘯|分身顯現|巢群湧出|巢母孵育|呼喚蟲群|喚骨復甦|靈魅幻象|蜜蠟蛛網植卵刺/.test(name)) {
    const isNature = /古木|菌巢|毒蛇|巢群|巢母|蟲群/.test(name)
    const isHoly = /陵衛|聖衛|石獸|造物/.test(name)
    const isFrost = /冰骸|狼群|雷靈/.test(name)
    return {
      preset: 'summon_circle',
      sigil: isNature ? 'thunder' : isHoly ? 'flame' : isFrost ? 'frost' : 'arcane',
      primary: isNature ? '#34d399' : isHoly ? '#fbbf24' : isFrost ? '#38bdf8' : '#a855f7',
      secondary: isNature ? '#a3e635' : isHoly ? '#fef08a' : isFrost ? '#818cf8' : '#ef4444',
      core: '#ffffff',
      durationMs: 1080,
      shakePx: 4,
      grand: true,
    }
  }
  if (/猩紅血宴|猩紅血步|血釀狂宴|熾翼血獄|永夜血影|十二冥鐘|血月|亡者哀歌|裂隙暗影切殺|屍毒爆裂|永生血詔萬魂哭|血囊擁縛吮吸|血冠鎮叛敕咒|月蝕原石坍縮|朱砂破棺斬|緋夢黑薔薇謝幕斬|無言破誓碎血晶|無座王權血敕/.test(name)) {
    return {
      preset: 'blood_moon_nova',
      sigil: 'arcane',
      primary: '#e11d48',
      secondary: '#9333ea',
      core: '#ffe4e6',
      durationMs: 1180,
      shakePx: 8,
      grand: true,
    }
  }
  if (/歸墟怒濤|歸墟深淵|海皇暴雷海嘯|沸灰旋渦|滄海靈潮|玄溟滄瀾|蝕海鬼錨|紅蓮水鏡|霜淵海獸躍襲|虛空折躍牽引|夜鱗淵湖獻祭絞|海神遺骸・潮隕神罰|骸島萬觸絞海|彼岸裂門・腐界傾瀉|祖忘凝視・墨淵吞噬|深淵萬腕溺擁|展櫃吸盤拖入|三環絞胴旋咬/.test(name)) {
    const isLotus = /紅蓮|虛空/.test(name)
    const isAsh = /沸灰/.test(name)
    return {
      preset: 'abyssal_vortex',
      sigil: isAsh ? 'flame' : 'frost',
      primary: isLotus ? '#f43f5e' : isAsh ? '#f97316' : '#0284c7',
      secondary: isLotus ? '#38bdf8' : isAsh ? '#7dd3fc' : '#6366f1',
      core: '#f0f9ff',
      durationMs: 1160,
      shakePx: 7.5,
      grand: true,
    }
  }
  if (/朽冠萬藤|迷幻萬孢|九頭劇毒|流沙潛行毒襲|劇毒爆發|溶蝕洪流|毒藤拽扯|毒腺爆破|強酸溶甲|酸液裹縛|蛇母盤身絞縛|規章清除・鐵藤絞鉗|零號原株・蝕骨蔓生|搖籃夢藤縛|森羅問心棘陣|萬根搏動絞吸|捕獵花瓣黏縛彈|千花蜜蔓絞冠|金蘋果蜜蔓撫觸|莉薇婭禁果墜落/.test(name)) {
    return {
      preset: 'emerald_thorn_eruption',
      sigil: 'thunder',
      primary: '#22c55e',
      secondary: '#a3e635',
      core: '#ecfccb',
      durationMs: 1060,
      shakePx: 6,
      grand: true,
    }
  }
  if (/日蝕焚天斬|日蝕王座|墜星天降|赤鬃烈陽|炙鬃日輪|黃金方尖碑|星輝天裁|隕星聖盾衝鋒|抹名熾羽天裁|萬魔源火噴湧|日晷稜鏡折線砲|赫塔尼真陽日冕裁決|焦垣守城斬|無名斷碑霸斬/.test(name)) {
    return {
      preset: 'solar_eclipse_cleave',
      sigil: 'flame',
      primary: '#f59e0b',
      secondary: '#ef4444',
      core: '#fffbeb',
      durationMs: 1180,
      shakePx: 8.5,
      grand: true,
    }
  }
  if (/熔核災龍|應龍玄甲|覆海赤焰|赤蛟翻江|千爐熔鐵|失控奧能符文砲|天穹疾風俯衝|海東青極速|萬骨崩山|神話威壓咆哮|萬怨熔鐵吞噬潮|黑角焚翼裂地斬|鴆火焚祭吐息|天青熔釉火雨|震天霹靂火雷/.test(name)) {
    const isLightning = /應龍|符文砲|天穹|霹靂火雷/.test(name)
    const isFrost = /海東青/.test(name)
    const isBone = /萬骨|神話威壓/.test(name)
    return {
      preset: 'draconic_cataclysm',
      sigil: isLightning ? 'thunder' : isFrost ? 'frost' : isBone ? 'arcane' : 'flame',
      primary: isLightning ? '#38bdf8' : isFrost ? '#60a5fa' : isBone ? '#c084fc' : '#ff5a1f',
      secondary: isLightning ? '#fde047' : isFrost ? '#bae6fd' : isBone ? '#fbbf24' : '#fbbf24',
      core: '#ffffff',
      durationMs: 1200,
      shakePx: 8.5,
      grand: true,
    }
  }
  if (/星穹超新星|星軌矩陣|墮月星輝|千年編年星崩/.test(name)) {
    return { preset: 'astral_cataclysm', sigil: 'arcane', primary: '#c57aff', secondary: '#5ee7ff', core: '#fff7d6', durationMs: 1280, shakePx: 9, grand: true }
  }
  if (/時序斷裂|時空摺疊|時序遲滯領域|編年時鎖力場/.test(name)) {
    return { preset: 'time_stop', sigil: 'arcane', primary: '#ffd966', secondary: '#7dd3fc', core: '#ffffff', durationMs: 1150, shakePx: 5.5, grand: true }
  }
  if (/九尾狐火|青丘狐火|極寒命匣|霜牙裂空/.test(name)) {
    const isFox = /九尾|青丘/.test(name)
    return {
      preset: 'blizzard_storm',
      sigil: isFox ? 'arcane' : 'frost',
      primary: isFox ? '#f472b6' : '#38bdf8',
      secondary: isFox ? '#67e8f9' : '#e0f2fe',
      core: '#ffffff',
      durationMs: 1080,
      shakePx: 6,
      grand: true,
    }
  }
  if (/天墜火山隕石雨/.test(name)) {
    return { preset: 'meteor_swarm', sigil: 'flame', primary: '#ff5d2e', secondary: '#ffbd45', core: '#fff5cc', durationMs: 1180, shakePx: 9, grand: true }
  }
  if (/凌波紅蓮幻步|月影星躍/.test(name)) {
    return { preset: 'teleport_blink', sigil: 'arcane', primary: '#f472b6', secondary: '#38bdf8', core: '#ffffff', durationMs: 780, shakePx: 2.5 }
  }
  if (/黑鐵重爐|石化雕像重殼|珊瑚巨甲堅壁|星穹聖誓壁壘|符文石甲護盾|聖盾祝福/.test(name)) {
    const isGold = /星穹聖誓|聖盾/.test(name)
    return {
      preset: 'arcane_shield',
      sigil: isGold ? 'flame' : 'arcane',
      primary: isGold ? '#fbbf24' : '#38bdf8',
      secondary: isGold ? '#fef08a' : '#94a3b8',
      core: '#ffffff',
      durationMs: 880,
      shakePx: 2.5,
    }
  }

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
  if (/延遲爆裂火球|火球術|火球爆裂|核心過載爆破|霹靂震天砲|爆炎|炎爆|赤爐黑鐵鐐銬鎖|三首輪焰飛撲|原初火線縛身|試片擲火嘆|龍口萬箭齊發|雪茄烈焰催票鞭/.test(name)) {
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
  if (/寒冰錐|冰霜吐息|霜浪|霜環拒敵|冰冠母后掠空撲|震嵴冰岩踏碎|歸海祖靈寒潮|冰宮凝雕嘆|瑤池蓮霧沁心波/.test(name)) {
    return { preset: 'cone_of_cold', sigil: 'frost', primary: '#63d5ff', secondary: '#c8f5ff', core: '#ffffff', durationMs: 860, shakePx: 4 }
  }
  if (/冰刃|冰槍|霜矛/.test(name)) {
    return { preset: 'ice_knife', sigil: 'frost', primary: '#66d6ff', secondary: '#d0f7ff', core: '#ffffff', durationMs: 720, shakePx: 3 }
  }
  if (/寒冰射線|凍霜|冰箭/.test(name)) {
    return { preset: 'frost_beam', sigil: 'frost', primary: '#5bcaff', secondary: '#b8f1ff', core: '#ffffff', durationMs: 700, shakePx: 2.5 }
  }
  if (/連環閃電|連鎖閃電|連鎖電弧|雷鏈/.test(name)) {
    return { preset: 'chain_lightning', sigil: 'thunder', primary: '#6be5ff', secondary: '#a78bfa', core: '#ffffff', durationMs: 920, shakePx: 6 }
  }
  if (/閃電束|天雷|落雷|雷擊|鎮邪雷符/.test(name)) {
    return { preset: 'lightning_bolt', sigil: 'thunder', primary: '#7be8ff', secondary: '#b294ff', core: '#ffffff', durationMs: 820, shakePx: 5.5 }
  }
  if (/電爪|電擊|雷掌/.test(name)) {
    return { preset: 'shocking_grasp', sigil: 'thunder', primary: '#67e8f9', secondary: '#c4b5fd', core: '#ffffff', durationMs: 660, shakePx: 3 }
  }
  if (/雷鳴波|碎裂術|烈風推斥|音爆|震盪波|狂風|超聲波俯衝|碎鐘鐵鎚震擊|無形萬響崩谷曲|重疊怨音震爆|終焉浩劫絕響|百戰殘響號角|萬眾矚目留席令/.test(name)) {
    return { preset: 'sonic_wave', sigil: 'thunder', primary: '#93c5fd', secondary: '#e0f2fe', core: '#ffffff', durationMs: 780, shakePx: 5 }
  }
  if (/解離術|湮滅射線|瓦解/.test(name)) {
    return { preset: 'disintegrate', sigil: 'arcane', primary: '#38f59a', secondary: '#b6ff8f', core: '#ffffff', durationMs: 960, shakePx: 6.5 }
  }
  if (/魔法飛彈|奧術飛彈|星彈|刻罪符文枷鎖|銀輝枯榮潮|刪名斷代筆|滿箱異界機關彈射/.test(name)) {
    return { preset: 'magic_missile', sigil: 'arcane', primary: '#b57cff', secondary: '#67e8f9', core: '#ffffff', durationMs: 840, shakePx: 3 }
  }
  if (/陽爆術|烈日|聖焰|聖光術|神聖|審判|光耀|黎明/.test(name)) {
    return { preset: 'sunburst', sigil: 'flame', primary: '#ffd452', secondary: '#fff2a6', core: '#ffffff', durationMs: 960, shakePx: 5.5, grand: hitCount > 1 }
  }
  if (/毒氣噴濺|病弱射線|毒霧|酸液|腐蝕|劇毒|盤穴毒牙撲噬|修枝剪催肥噴灑|王冠菌傘震落|蜜凍黏池吞裹|菌傘媚酸噴湧/.test(name)) {
    return { preset: 'poison_cloud', sigil: 'thunder', primary: '#68e35b', secondary: '#bef264', core: '#ecfccb', durationMs: 820, shakePx: 2.5 }
  }
  if (/突觸靜電|心靈之楔|弱智術|困惑術|恐懼術|塔莎狂笑術|奧托迷舞|心靈|幻術|催眠|妖精迷夢|魅影貼身閃|亡者呼名共鳴|溫室呢喃・花冠惑心|鏡像破綻摹寫|初瞳掠光擊|春夢劇本強行入戲|神鏡倒影・棄械溫言|溺愛潮音詠嘆|白尾狐火攝魂扇|原初龍眸極樂聖詠|妄想鏡影貼身吻/.test(name)) {
    return { preset: 'psychic_mind', sigil: 'arcane', primary: '#f472b6', secondary: '#c084fc', core: '#fdf2f8', durationMs: 840, shakePx: 3.5 }
  }
  if (/律令：死|律令：震懾|力場牢籠|定身術|反制法術|封印|禁錮|咒殺|禁魔詛咒|幽冥攝魂|屍煞吸髓|骨杖蝕脈咒錐|墮落聖典贖魂咒|灰霧異端賜福|赫塔尼王權終咒/.test(name)) {
    const dark = /死|咒殺|暗|幽冥|屍煞/.test(name)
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
  if (hasHeal || sfxKind === 'heal' || /聖光癒合|驅邪淨化|熾天使餘燼聖癒/.test(name)) {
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

// 5E 衍生子職業專屬 60fps Canvas 特效統一調度器
// 將 18 套子職業多段式演出原型統一接軌至 SpellVfxLayer.vue 渲染管線：
// 1) renderMartialCrusader.ts    (5 套：戰術陣列／霸王狂斬／圖騰三靈／聖光壁壘／復仇天罰)
// 2) renderShadowHunterMonk.ts   (5 套：精准箭雨／幽影夢魘／刺客絕殺／浪客玫瑰／氣勁影步)
// 3) renderArcaneDivineNature.ts (4 套：交響劍舞／真陽日冕／銀月毒孢／奧術穹頂)
// 4) renderYanhuaWuxia.ts        (4 套：霸刀金鐘／氣脈太極／劍修萬劍／符籙八卦)

import type { MartialRenderHelpers, MartialRenderHost } from './martialVfxRenderer'
import { initArcaneDivineNatureVfx, renderArcaneDivineNatureVfx } from './subclassVfx/renderArcaneDivineNature'
import { initMartialCrusaderVfx, renderMartialCrusaderVfx } from './subclassVfx/renderMartialCrusader'
import { initShadowHunterMonkVfx, renderShadowHunterMonkVfx } from './subclassVfx/renderShadowHunterMonk'
import { initYanhuaWuxiaVfx, renderYanhuaWuxiaVfx } from './subclassVfx/renderYanhuaWuxia'
import { isSubclassVfxPreset, type SubclassVfxRenderCtx, type SubclassVfxSpec } from './subclassVfx/types'

export { isSubclassVfxPreset } from './subclassVfx/types'

/** 預先初始化子職業專屬特效所需的隕石／飛劍／箭矢／碎屑與階段旗標 */
export function initSubclassVfx(
  sp: MartialRenderHost,
  cw: number,
  ch: number,
  h: MartialRenderHelpers,
): void {
  const rawSpec = sp.ev.spec
  if (!isSubclassVfxPreset(rawSpec.preset)) return
  const spec = rawSpec as SubclassVfxSpec
  sp.burstFlags = sp.burstFlags ?? {}

  switch (spec.preset) {
    case 'tactical_command_matrix':
    case 'champion_crimson_cleave':
    case 'primal_totem_spirit':
    case 'holy_bastion_nimbus':
    case 'vengeance_judgment_blade':
      initMartialCrusaderVfx(sp, spec, cw, ch, h)
      return

    case 'hunter_precision_volley':
    case 'umbral_nightmare_barrage':
    case 'assassin_crimson_mark':
    case 'swashbuckler_rose_duel':
    case 'monk_qi_shadow_palm':
      initShadowHunterMonkVfx(sp, spec, cw, ch, h)
      return

    case 'bard_symphony_waltz':
    case 'divine_corona_sanctuary':
    case 'nature_lunar_spore':
    case 'arcane_prism_cataclysm':
      initArcaneDivineNatureVfx(sp, spec, cw, ch, h)
      return

    case 'badao_overlord_cleave':
    case 'qimai_taiji_meridian':
    case 'jianxiu_myriad_swords':
    case 'fulu_bagua_five_elements':
      initYanhuaWuxiaVfx(sp, spec, cw, ch, h)
      return
  }
}

/** 渲染子職業專屬特效單幀；若 spec 屬於 18 套子職業原型之一並成功渲染則回傳 true */
export function renderSubclassVfx(
  ctx: CanvasRenderingContext2D,
  sp: MartialRenderHost,
  cw: number,
  ch: number,
  fromX: number,
  fromY: number,
  targets: { x: number; y: number }[],
  unitR: number,
  t: number,
  h: MartialRenderHelpers,
): boolean {
  const rawSpec = sp.ev.spec
  if (!isSubclassVfxPreset(rawSpec.preset)) return false
  const spec = rawSpec as SubclassVfxSpec
  const rc: SubclassVfxRenderCtx = {
    ctx,
    sp,
    spec,
    cw,
    ch,
    t,
    fromX,
    fromY,
    targets,
    unitR,
    s: Math.max(1, unitR / 44),
    crit: Boolean(sp.ev.crit),
    h,
  }

  return (
    renderMartialCrusaderVfx(rc) ||
    renderShadowHunterMonkVfx(rc) ||
    renderArcaneDivineNatureVfx(rc) ||
    renderYanhuaWuxiaVfx(rc)
  )
}

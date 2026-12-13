// 「一無所有者」序章即時任務提示氣泡解析器：
// 依當前旗標與所在區域精準告知玩家下一步該做什麼與對應操作指引；序章完結後自動隱藏。

import type { GameState } from './types'
import { hasFlag } from './storyFlags'

export interface PrologueHint {
  step: number
  total: number
  title: string
  detail: string
  tip?: string
}

const TOTAL_STEPS = 10

export function resolvePrologueHint(state: GameState | null | undefined): PrologueHint | null {
  if (!state || state.origin !== 'deprived') return null
  if (hasFlag(state, 'deprived_reached_rivervale')) return null
  if (state.combat || state.pendingCutscene) return null

  const areaKey = state.position?.area ?? ''
  const tutorialRequired = hasFlag(state, 'deprived_tutorial_required')
  const campStarted = hasFlag(state, 'deprived_tutorial_camp_started')
  const diceDone = hasFlag(state, 'deprived_tutorial_dice_done')
  const sleepDone = hasFlag(state, 'deprived_tutorial_sleep_done')
  const dragonArrived = hasFlag(state, 'deprived_dragon_arrived')
  const armed = hasFlag(state, 'deprived_armed')
  const dragonFought = hasFlag(state, 'deprived_dragon_fought')
  const enteredDungeon = hasFlag(state, 'deprived_entered_dungeon')
  const torchGiven = hasFlag(state, 'deprived_dungeon_torch_given')
  const leiaDefeated = hasFlag(state, 'deprived_leia_defeated')
  const leiaResolved = hasFlag(state, 'deprived_leia_resolved')

  if (tutorialRequired && !campStarted) {
    return {
      step: 1,
      total: TOTAL_STEPS,
      title: '跟隨押解士兵前往校場集合點',
      detail: '點擊地面或按 WASD 移動，跟著前方高舉標記的士兵巴倫走到校場中央。',
      tip: '按空白鍵（Space）可隨時暫停時間',
    }
  }

  if (campStarted && !sleepDone) {
    if (areaKey !== 'sm/sm_deprived_barracks' && areaKey !== 'camp/barracks') {
      return {
        step: 2,
        total: TOTAL_STEPS,
        title: '前往西南側奴隸營房休息',
        detail: '走到校場西南側發光的營房入口，點擊進入奴隸營房準備過夜。',
        tip: '地圖上的明黃色菱形水晶標示著當前目標方位',
      }
    }
    return {
      step: 3,
      total: TOTAL_STEPS,
      title: diceDone ? '在床邊完成長休至明早' : '靠近床鋪長休・完成魯恩骰子教學',
      detail: diceDone
        ? '骰子教學已完成！靠近營房木床點下方「長休」睡到明天早上回滿狀態。'
        : '走到營房木床旁，點擊下方「長休」進入營地，先與魯恩玩一局六面骰再睡到明早。',
      tip: '營地骰子教學獲勝可獲得「幸運黃銅骰」',
    }
  }

  if (!dragonArrived) {
    return {
      step: 4,
      total: TOTAL_STEPS,
      title: areaKey === 'sm/sm_deprived_barracks' ? '離開營房，前往校場北側點將台' : '走向北側點將台尋找隊長霍克',
      detail: areaKey === 'sm/sm_deprived_barracks'
        ? '從營房大門回到灰石堡校場，前往最北側的點將台向隊長報到。'
        : '沿校場向北走向點將台（黃色星標處），點擊或走近觸發報到劇情。',
    }
  }

  if (!armed) {
    return {
      step: 5,
      total: TOTAL_STEPS,
      title: '黑龍襲城！衝向東側守軍武器架',
      detail: '立刻往校場東側（右側）跑向武器架，靠近後在魯恩指引下挑選你的第一把武器！',
      tip: '拿到武器後可點地圖板右上角「行囊」查看裝備',
    }
  }

  if (!dragonFought) {
    return {
      step: 6,
      total: TOTAL_STEPS,
      title: '與魯恩及守軍迎戰黑翼災龍',
      detail: '衝回北側焦黑點將台迎敵！戰棋中藍色格為移動範圍，點技能或普攻擲 3D 骰出招。',
      tip: '這場為劇情首戰，放開手熟悉走位與技能即可',
    }
  }

  if (!enteredDungeon) {
    return {
      step: 7,
      total: TOTAL_STEPS,
      title: '防線崩潰！衝向東側守望石塔',
      detail: '正門已被黑龍封死，立刻往校場最右側（東側）的守望石塔拱門奔去，逃入地下地牢！',
    }
  }

  if (!torchGiven && areaKey === 'sm/sm_deprived_dungeon') {
    return {
      step: 8,
      total: TOTAL_STEPS,
      title: '地牢一片漆黑・試著邁出第一步',
      detail: '塔底伸手不見五指——點一下身旁地面或按方向鍵往前走一步，聽魯恩的安排！',
      tip: '無光源時視野會縮到腳下，點起火把才能看清前路',
    }
  }

  if (!leiaResolved) {
    if (leiaDefeated) {
      return {
        step: 9,
        total: TOTAL_STEPS,
        title: '推開地牢盡頭暗門進入幽暗洞窟',
        detail: '攔路的蕾婭已解決！點擊地牢東南盡頭的逃生暗門踏入山外幽暗洞窟。',
      }
    }
    return {
      step: 9,
      total: TOTAL_STEPS,
      title: '探索地下地牢，殺向東南方出口',
      detail: '走近 2 格內點擊牢房寶箱搜刮物資，清理沿途灰石堡潰兵，往東南盡頭突破重圍！',
      tip: '火把會隨步數自動照明，注意行囊補給與藥水',
    }
  }

  return {
    step: 10,
    total: TOTAL_STEPS,
    title: '穿出幽暗洞窟，前往河谷鎮郊外',
    detail: '沿洞窟向東尋找透出天光的山洞出口；中央溪島盤踞著強敵巨魔，可悄悄繞開或挑戰拿藍裝。',
    tip: '離開洞窟後序章完結，正式踏入自由大世界！',
  }
}

import type { RouteMode } from './data'

export interface TravelActivityTemplate {
  id: string
  /** 支援 {companion} 佔位符（存在隊友時自動替換為隊伍中真實隊友姓名） */
  text: string
  /** 是否需要隊伍裡至少有一名非主角隊友 */
  needsCompanion?: boolean
  /** 限定路段（不填代表全陸路適用；'sea' 代表海路／潛水航程） */
  scope?: 'land' | 'sea' | 'any'
  /** 限定時段（不填代表全天候適用） */
  time?: 'day' | 'night'
}

/**
 * 旅途日常小片段預設池（不觸發任何規則數值或事件，只在行軍頂欄滾動顯示當前旅途氛圍，
 * 並記錄下來於旅行結束抵達後統一發送給 AI 融入旅途正文）。
 */
export const TRAVEL_ACTIVITY_POOL: readonly TravelActivityTemplate[] = [
  // ---- 隊友互動（動態帶入隊伍中真實隊友姓名，如琥珀、莉娜、奧菈莉婭等）----
  { id: 'comp_banter', text: '正在和{companion}聊天打趣', needsCompanion: true, scope: 'any' },
  { id: 'comp_past_tale', text: '正在聽{companion}講起以前的冒險趣事', needsCompanion: true, scope: 'any' },
  { id: 'comp_inn_debate', text: '正在和{companion}拌嘴，討論今晚住哪家旅店', needsCompanion: true, scope: 'land' },
  { id: 'comp_dried_fruit', text: '正在和{companion}分吃口袋裡的果乾', needsCompanion: true, scope: 'any' },
  { id: 'comp_bet_distance', text: '正在和{companion}打賭下個路口還要走多久', needsCompanion: true, scope: 'land' },
  { id: 'comp_pack_strap', text: '正在幫{companion}整理歪掉的行囊肩帶', needsCompanion: true, scope: 'any' },
  { id: 'comp_rumors', text: '正和{companion}並肩趕路，順口聊著各地傳聞', needsCompanion: true, scope: 'land' },
  { id: 'comp_mountain', text: '{companion}指著遠處山影，幾人正順著方向望去', needsCompanion: true, scope: 'land', time: 'day' },
  { id: 'comp_waterskin', text: '正在和{companion}交換水囊喝了幾口清水', needsCompanion: true, scope: 'any' },
  { id: 'comp_pebbles', text: '正在和{companion}小聲吐槽這段路的石子真多', needsCompanion: true, scope: 'land' },
  { id: 'comp_hum_tune', text: '正聽著{companion}哼起一段輕快的民謠小調', needsCompanion: true, scope: 'any' },
  { id: 'comp_map_marks', text: '正在和{companion}核對地圖上的驛站記號', needsCompanion: true, scope: 'any' },
  { id: 'comp_wild_berry', text: '正在和{companion}分食路邊順手摘的野果', needsCompanion: true, scope: 'land', time: 'day' },
  { id: 'comp_tavern_dish', text: '正在和{companion}聊起下座城邦酒館的招牌菜', needsCompanion: true, scope: 'any' },
  { id: 'comp_carry_turns', text: '正與{companion}輪流分擔較重的行囊', needsCompanion: true, scope: 'land' },
  { id: 'comp_milestone_race', text: '正在和{companion}比賽誰先看到前方的里程碑', needsCompanion: true, scope: 'land', time: 'day' },
  { id: 'comp_gear_tips', text: '正在和{companion}交流裝備保養的小竅門', needsCompanion: true, scope: 'any' },
  { id: 'comp_puddle', text: '正和{companion}並肩繞過路邊一窪泥水', needsCompanion: true, scope: 'land' },
  { id: 'comp_toast', text: '正在和{companion}輪流抿了一口隨身酒壺裡的麥酒', needsCompanion: true, scope: 'any' },
  { id: 'comp_night_whisper', text: '正在和{companion}壓低聲音說著夜路見聞', needsCompanion: true, scope: 'land', time: 'night' },
  { id: 'comp_sea_prow', text: '正在和{companion}站在船頭迎著浪花閒聊', needsCompanion: true, scope: 'sea' },

  // ---- 通用陸路與個人旅途日常 ----
  { id: 'land_scenery', text: '正在欣賞沿途風景', scope: 'any' },
  { id: 'land_find_way', text: '正在找路……', scope: 'land' },
  { id: 'land_drinking', text: '正在喝酒解乏', scope: 'any' },
  { id: 'land_check_map', text: '正在核對羊皮紙地圖與方向', scope: 'any' },
  { id: 'land_shake_boots', text: '正在路旁稍歇片刻，抖掉靴子裡的沙土', scope: 'land' },
  { id: 'land_wipe_weapon', text: '正在擦拭武器與護具上的路塵', scope: 'any' },
  { id: 'land_chew_ration', text: '正在啃著乾糧邊走邊趕路', scope: 'any' },
  { id: 'land_watch_clouds', text: '正在仰望飄過山脊的流雲', scope: 'any', time: 'day' },
  { id: 'land_birdsong', text: '正在側耳聆聽林間鳥鳴與風聲', scope: 'land', time: 'day' },
  { id: 'land_milestones', text: '正在數著官道兩旁斑駁的里程石', scope: 'land' },
  { id: 'land_check_pack', text: '正在盤點行囊裡的乾糧與水袋', scope: 'any' },
  { id: 'land_stretch', text: '正在迎著微風深呼吸，活動發酸的肩膀', scope: 'any' },
  { id: 'land_wheel_ruts', text: '正在留意路面上新留下的車轍印', scope: 'land' },
  { id: 'land_walking_stick', text: '正在路邊折了一根趁手木枝當手杖', scope: 'land' },
  { id: 'land_humming', text: '正在哼著不知名的小調自娛自樂', scope: 'any' },
  { id: 'land_wildflowers', text: '正在打量路邊盛開的不知名野花', scope: 'land', time: 'day' },
  { id: 'land_cloak_collar', text: '正在緊了緊披風領口，迎著山風前行', scope: 'land' },
  { id: 'land_ale_memory', text: '正在回味上一座城邦酒館裡的麥酒香氣', scope: 'any' },
  { id: 'land_plan_dest', text: '正在盤算抵達目的地後先去哪裡逛逛', scope: 'any' },
  { id: 'land_bootlaces', text: '正在檢查鞋帶與綁腿有沒有鬆開', scope: 'land' },
  { id: 'land_windmills', text: '正在遠眺田間緩緩轉動的風車與炊煙', scope: 'land', time: 'day' },
  { id: 'land_count_hours', text: '正在細算這趟路程大概還剩多少時辰', scope: 'any' },
  { id: 'land_sunlight', text: '正走在斑駁樹影間，享受片刻清涼', scope: 'land', time: 'day' },
  { id: 'land_passing_cart', text: '正向迎面駛過的商隊車夫點頭致意', scope: 'land', time: 'day' },
  { id: 'land_coin_pouch', text: '正在掂量腰間錢袋，盤算沿途路費', scope: 'any' },

  // ---- 夜間專屬日常 ----
  { id: 'night_lantern', text: '正在點亮提燈，借著微光辨認前方夜路', scope: 'land', time: 'night' },
  { id: 'night_stars', text: '正在仰望清朗夜空中的星河辨認方向', scope: 'any', time: 'night' },
  { id: 'night_footsteps', text: '正在趁著夜涼安靜趕路，腳步聲在路面上迴響', scope: 'land', time: 'night' },
  { id: 'night_insects', text: '正在聽著草叢裡的蟲鳴穩步前行', scope: 'land', time: 'night' },
  { id: 'night_warm_drink', text: '正在抿一口烈酒驅散夜風的涼意', scope: 'any', time: 'night' },

  // ---- 海路航行專屬日常 ----
  { id: 'sea_breeze', text: '正倚在船舷吹著鹹濕的海風', scope: 'sea' },
  { id: 'sea_seagulls', text: '正在甲板上眺望海平線與追隨船尾的海鷗', scope: 'sea', time: 'day' },
  { id: 'sea_rum', text: '正在甲板陰影下小口喝著朗姆酒', scope: 'sea' },
  { id: 'sea_sails', text: '正在看著水手拉動帆索，感受船身輕輕搖晃', scope: 'sea' },
  { id: 'sea_foam', text: '正在俯身觀察船舷旁翻湧的白色浪沫', scope: 'sea' },
  { id: 'sea_pack_dry', text: '正在整理行囊油布，免得被海風濺濕', scope: 'sea' },
]

export interface PickTravelActivityOptions {
  /** 隊伍中的非主角隊友名字（例如 ['琥珀', '莉娜', '奧菈莉婭']） */
  companions: readonly string[]
  /** 當前路段方式 */
  mode?: RouteMode
  /** 當前世界小時（0~24） */
  worldHour?: number
  /** 最近已顯示過的活動文案（避免連續重複） */
  recentTexts?: readonly string[]
  /** 可選隨機種子函數（測試用） */
  random?: () => number
}

/**
 * 從預設池中依隊伍成員、路段（陸路／海路）與晝夜，挑選一條不重複的旅途日常活動文案。
 * 有隊友時會自然提高隊友互動比例（並隨機代入隊友姓名，如「正在和琥珀聊天打趣」）。
 */
export function pickTravelActivity(opts: PickTravelActivityOptions): string {
  const rand = opts.random ?? Math.random
  const isSea = opts.mode === 'sea' || opts.mode === 'dive'
  const hour = ((opts.worldHour ?? 12) % 24 + 24) % 24
  const isNight = hour >= 19 || hour < 5
  const companions = opts.companions.filter((n) => !!n && n.trim().length > 0)
  const hasCompanion = companions.length > 0

  const eligible = TRAVEL_ACTIVITY_POOL.filter((item) => {
    if (item.needsCompanion && !hasCompanion) return false
    if (item.scope === 'sea' && !isSea) return false
    if (item.scope === 'land' && isSea) return false
    if (item.time === 'night' && !isNight) return false
    if (item.time === 'day' && isNight) return false
    return true
  })

  const pool = eligible.length > 0 ? eligible : TRAVEL_ACTIVITY_POOL.filter((i) => !i.needsCompanion)
  const recentSet = new Set((opts.recentTexts ?? []).slice(-10))

  // 有隊友時約 45% 機率優先抽一條帶隊友名字的互動片段，讓同行感更鮮活
  const companionPool = hasCompanion ? pool.filter((i) => i.needsCompanion) : []
  const generalPool = pool.filter((i) => !i.needsCompanion)
  const preferCompanion = companionPool.length > 0 && (generalPool.length === 0 || rand() < 0.45)
  const primaryPool = preferCompanion ? companionPool : (generalPool.length > 0 ? generalPool : pool)

  const format = (tpl: TravelActivityTemplate): string => {
    if (!tpl.text.includes('{companion}')) return tpl.text
    const who = companions[Math.floor(rand() * companions.length)] ?? companions[0] ?? '同伴'
    return tpl.text.replaceAll('{companion}', who)
  }

  // 最多嘗試幾次避開最近剛滾過的一模一樣文案
  for (let attempt = 0; attempt < 12; attempt++) {
    const pick = primaryPool[Math.floor(rand() * primaryPool.length)]!
    const text = format(pick)
    if (!recentSet.has(text)) return text
  }

  const fallback = pool[Math.floor(rand() * pool.length)]!
  return format(fallback)
}

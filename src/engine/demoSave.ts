// 晨光城 20×20 大城沙盒即時體驗存檔：一鍵開局即站在晨光城主城紅橡木酒館正門左側 (12, 13)，
// 視口即時跟隨人物移動；往右一步即可走進 15×11 熱鬧的紅橡木酒館一樓大廳（十餘位酒客、桌椅吧台壁爐酒桶，
// 與老闆娘羅莎琳聊天買酒食），走上東北角樓梯還能探索二樓 6 間獨立帶床客房並直接休息！

import { createPlayer, gainXp, maxHpFor } from './character'
import { startCombat } from './combat'
import { currentArea, enterLocation, getArea, placeAt, reveal } from './grid'
import { ensureAreaSkirmishes, ensureRoster, spawnWorldBossAdventurers } from './population'
import { newGame, newReportId, withRng } from './state'
import { guildQuests } from './town'
import { ensureAreaKeepers } from './trade'
import { WORLD_BOSSES } from './worldBoss'
import type { GameState } from './types'

export const DAWNLIGHT_DEMO_SLOT = 'demo_dawnlight_sandbox'
export const COMBAT_DEMO_SLOT = 'demo_combat_showcase'
export const WORLD_BOSS_DEMO_SLOT = 'demo_world_boss_forest'
export const WORLD_BOSS_GALLERY_SLOT = 'demo_world_boss_gallery'
export const QUEST_CHAIN_TEST_SLOT = 'demo_quest_chain_test'

export function createDawnlightSandboxSave(): GameState {
  const state = newGame({
    name: '林恩',
    race: 'human',
    classId: 'fighter',
    gender: 'male',
    birthplace: 'dawnlight',
    seed: 20261130,
    bonus: { str: 2, dex: 1, cha: 2 },
    appearance: '背著長劍與行囊的年輕冒險者，風塵僕僕卻目光明亮。',
    background: '剛結束商隊護衛任務來到晨光城，打算先去晨曦溪畔的紅橡木酒館喝上一杯、補充補給並逛逛這座繁華大城。',
  })

  // 升至 Lv.3，讓體驗時有充裕屬性與技能
  withRng(state, (rng) => gainXp(state.party[0]!, 350, rng))
  // 充裕的旅費與補給，方便直接和酒館老闆娘、各商店交易以及在酒館二樓客房過夜
  state.money_cc = 1500
  state.inventory = [
    { name: '乾糧', qty: 8 },
    { name: '小型治療藥水', qty: 3 },
  ]

  // 進入庫滕堡風格高密度 32×32 晨光城，站在繁華主商街中段 (16, 20)：
  // 右手一步 (17, 20) 即是 L 型紅橡木酒館唯一正門，左手對街 (14, 20) 是 L 型晨曦旅店，南側緊鄰麵包房／肉鋪／鞋匠鋪／澡堂，往北直抵露天集市廣場
  enterLocation(state)
  const city = getArea(state, 'dawnlight/gate')
  placeAt(state, city, 16, 20)

  // 初始化晨光城擴容居民名單、室外開放式工坊與所有室內店主
  ensureRoster(state, 'dawnlight')
  ensureAreaKeepers(state, city)
  for (const id of ['tavern_in', 'tavern_2f', 'inn_in', 'guild_in', 'tailor_in', 'jeweler_in', 'magic_in', 'temple_in', 'brothel_in', 'informant_in', 'tattoo_in', 'carver_in']) {
    try {
      ensureAreaKeepers(state, getArea(state, `dawnlight/${id}`))
    } catch {
      // 忽略無商店格的室內
    }
  }

  // 寫一則引導日誌
  state.reports.push({
    schema_version: '0.1',
    report_id: newReportId(state),
    kind: 'event',
    time: { start: { ...state.time }, end: { ...state.time } },
    location: { at: '晨光城・酒館商業主街', region: 'sunlit_plains' },
    party: [],
    outcome: {
      result: 'success',
      summary: '你站在晨光城繁華的商業主街上，街道兩旁門臉緊挨：右手邊 (17, 20) 是 L 型紅瓦「紅橡木酒館」正門、對街是「晨曦旅店」，往南緊鄰麵包房、肉鋪、鞋匠鋪、公共澡堂與南門馬廄，店鋪之間穿插著幽靜的石板小巷；往北幾步就是擺滿彩色攤位的中央露天集市廣場、凸字形光明神殿與晨光鑄幣所！',
      tags: ['沙盒體驗', '晨光城'],
    },
    changes: {},
  })

  return state
}

/** 全系戰棋特效測試存檔：涵蓋近戰、遠程、元素法術（3×3／5×5／直線／錐形）、位移、治療、Buff、Debuff，開局直入 7×12 戰前部署！ */
export const SHOWCASE_ABILITIES = [
  // 近戰物理／衝鋒／飛躍／擊退／周圍橫掃
  'fighter_charge',
  'power_strike',
  'shield_bash',
  'sweeping_strike',
  'heroic_leap',
  // 遠程物理／後撤／箭雨
  'vault_shot',
  'lightning_arrow',
  'volley',
  // 元素與奧術法術（3×3 / 5×5 / 直線 / 錐形 / 單體）
  'fireball',
  'ice_storm',
  'lightning_bolt',
  'burning_hands',
  'gust_push',
  'magic_missile',
  'radiant_charge',
  'inflict_wounds',
  // 位移瞬移
  'misty_step',
  'arcane_blink',
  // 治療／Buff／Debuff
  'haste',
  'cure_wounds',
  'mass_healing_word',
  'bless',
  'stand_firm',
  'shield',
  'faerie_fire',
  'hold_person',
  'bane',
] as const

export function createCombatShowcaseSave(): GameState {
  const state = newGame({
    name: '林恩',
    race: 'human',
    classId: 'fighter',
    gender: 'male',
    birthplace: 'dawnlight',
    seed: 20261201,
    bonus: { str: 2, dex: 2, int: 2 },
    appearance: '身兼劍術與奧術的全能戰棋試煉者。',
    background: '專為測試 7×12 戰棋地圖、D20 骰子演出、爐石衝撞與全系技能特效而備齊裝備與秘術的測試存檔。',
  })

  // 把主角調整為 Lv.9 全能戰法雙修，屬性均衡偏高、移動力 5 格、所有測試技能直接裝備
  const pc = state.party[0]!
  pc.level = 9
  pc.attrs = { str: 16, dex: 16, int: 16, fai: 16, cha: 14 }
  pc.maxHp = maxHpFor(9, pc.attrs)
  pc.hp = pc.maxHp
  pc.weapon = 'longsword'
  pc.armor = 'chain_shield'
  pc.abilities = [...SHOWCASE_ABILITIES]
  pc.loadout = undefined
  pc.slotsUsed = [0, 0, 0, 0, 0]

  // 加入 2 名不同定位隊友：精靈遠程遊俠「艾拉」＋牧師輔助「塞拉」，方便實測敵我穿插先攻與團隊配合
  const ranger = createPlayer('艾拉', 'elf', 'ranger', { dex: 2 })
  ranger.id = 'demo_ally_ranger'
  ranger.isPlayer = false
  ranger.gender = 'female'
  ranger.level = 7
  ranger.attrs = { str: 11, dex: 18, int: 12, fai: 13, cha: 13 }
  ranger.maxHp = maxHpFor(7, ranger.attrs)
  ranger.hp = ranger.maxHp
  ranger.weapon = 'longbow'
  ranger.armor = 'leather'
  ranger.abilities = ['vault_shot', 'lightning_arrow', 'volley', 'hunters_mark']
  ranger.loadout = undefined

  const cleric = createPlayer('塞拉', 'human', 'cleric', { fai: 2 })
  cleric.id = 'demo_ally_cleric'
  cleric.isPlayer = false
  cleric.gender = 'female'
  cleric.level = 7
  cleric.attrs = { str: 12, dex: 10, int: 12, fai: 17, cha: 15 }
  cleric.maxHp = maxHpFor(7, cleric.attrs)
  cleric.hp = cleric.maxHp
  cleric.weapon = 'mace'
  cleric.armor = 'chain_shield'
  cleric.abilities = ['cure_wounds', 'mass_healing_word', 'bless', 'gust_push', 'hold_person', 'spirit_guardians']
  cleric.loadout = undefined

  state.party.push(ranger, cleric)
  state.money_cc = 5000
  state.inventory = [
    { name: '小型治療藥水', qty: 6 },
    { name: '治療藥水', qty: 4 },
    { name: '乾糧', qty: 8 },
  ]

  enterLocation(state)
  // 直接開啟 7×12 森林戰場戰前部署：對陣近戰哥布林、遠程骷髏弓手、火焰餘燼火蜥、墮落精靈法師！
  const combat = startCombat(
    state,
    [
      ['goblin', 1],
      ['skeleton_archer', 1],
      ['ember_salamander', 1],
      ['fallen_elf_mage', 1],
    ],
    {
      scene: '晨霧之森・全技能特效試煉場',
      deploy: true,
    },
  )
  // 確保主角在場上擁有充沛法術環與全套測試技能（不受職業環表與攜帶數上限限制）
  const pcFighter = combat.combatants.find((c) => c.id === 'pc')
  if (pcFighter) {
    pcFighter.abilities = [...SHOWCASE_ABILITIES]
    pcFighter.slots = [6, 5, 5, 4, 3]
    pcFighter.slotMax = [6, 5, 5, 4, 3]
    pcFighter.ap = 8
    pcFighter.apMax = 8
    pcFighter.apRegen = 4
  }
  return state
}

/** 晨光森林・世界 Boss 戰前體驗存檔：4 人 Lv.9～10 精銳小隊立於朽冠古壇南階 (17, 5)，北行兩步即戰 Lv.14 古森朽王・莫爾甘！ */
export function createWorldBossDemoSave(): GameState {
  const state = newGame({
    name: '林恩',
    race: 'human',
    classId: 'fighter',
    gender: 'male',
    birthplace: 'dawnlight',
    seed: 20261208,
    bonus: { str: 2, dex: 1, fai: 1, cha: 1 },
    appearance: '久經沙場的精銳劍士，身披戰鎧立於晨光森林深處的朽冠古壇前。',
    background: '聽聞晨光森林深處出現千年世界 Boss「古森朽王・莫爾甘」，率領四人精銳小隊與各路冒險者深入密林前線準備聯手討伐。',
  })

  // 主角：Lv.10 精銳戰士
  const pc = state.party[0]!
  pc.level = 10
  pc.attrs = { str: 18, dex: 16, int: 12, fai: 14, cha: 14 }
  pc.maxHp = maxHpFor(10, pc.attrs)
  pc.hp = pc.maxHp
  pc.weapon = 'longsword'
  pc.armor = 'chain_shield'
  pc.abilities = ['fighter_charge', 'power_strike', 'shield_bash', 'sweeping_strike', 'heroic_leap', 'stand_firm', 'second_wind']
  pc.loadout = undefined

  // 隊友 1：Lv.9 精靈遠程遊俠「艾拉」
  const ranger = createPlayer('艾拉', 'elf', 'ranger', { dex: 2 })
  ranger.id = 'wb_ally_ranger'
  ranger.isPlayer = false
  ranger.gender = 'female'
  ranger.level = 9
  ranger.attrs = { str: 12, dex: 19, int: 12, fai: 13, cha: 13 }
  ranger.maxHp = maxHpFor(9, ranger.attrs)
  ranger.hp = ranger.maxHp
  ranger.weapon = 'longbow'
  ranger.armor = 'leather'
  ranger.abilities = ['vault_shot', 'lightning_arrow', 'volley', 'hunters_mark']
  ranger.loadout = undefined

  // 隊友 2：Lv.9 聖光牧師「塞拉」
  const cleric = createPlayer('塞拉', 'human', 'cleric', { fai: 2 })
  cleric.id = 'wb_ally_cleric'
  cleric.isPlayer = false
  cleric.gender = 'female'
  cleric.level = 9
  cleric.attrs = { str: 14, dex: 11, int: 12, fai: 18, cha: 15 }
  cleric.maxHp = maxHpFor(9, cleric.attrs)
  cleric.hp = cleric.maxHp
  cleric.weapon = 'warhammer'
  cleric.armor = 'chain_shield'
  cleric.abilities = ['cure_wounds', 'mass_healing_word', 'bless', 'radiant_charge', 'shield_of_faith', 'spirit_guardians']
  cleric.loadout = undefined
  cleric.slotsUsed = [0, 0, 0, 0, 0]

  // 隊友 3：Lv.9 烈焰法師「莉娜」（火屬性剛好克制古森朽王）
  const wizard = createPlayer('莉娜', 'human', 'wizard', { int: 2 })
  wizard.id = 'wb_ally_wizard'
  wizard.isPlayer = false
  wizard.gender = 'female'
  wizard.level = 9
  wizard.attrs = { str: 9, dex: 14, int: 19, fai: 12, cha: 14 }
  wizard.maxHp = maxHpFor(9, wizard.attrs)
  wizard.hp = wizard.maxHp
  wizard.weapon = 'staff'
  wizard.armor = 'robe'
  wizard.abilities = ['fireball', 'burning_hands', 'lightning_bolt', 'magic_missile', 'haste', 'misty_step', 'shield']
  wizard.loadout = undefined
  wizard.slotsUsed = [0, 0, 0, 0, 0]

  state.party.push(ranger, cleric, wizard)
  state.money_cc = 3500
  state.inventory = [
    { name: '治療藥水', qty: 8 },
    { name: '小型治療藥水', qty: 6 },
    { name: '乾糧', qty: 10 },
  ]

  // 初始化晨光城居民、公會委託欄（確保世界 Boss 信物委託已掛上晨光城委託欄）
  enterLocation(state)
  ensureRoster(state, 'dawnlight')
  guildQuests(state)
  // 同時生成晨光城近郊（確保往南退回近郊時無縫銜接）
  getArea(state, 'dawnlight/outskirts')

  // 進入晨光森林（sm_dawnlight_forest），生成高機率冒險者與激戰支援點
  const wb = WORLD_BOSSES[0]!
  const forest = getArea(state, `sm/${wb.specialMapId}`)
  ensureAreaSkirmishes(state, forest)
  spawnWorldBossAdventurers(state, forest)

  // 設好回程資訊並站在朽冠古壇南階 (17, 5)，往北兩步 (17, 3) 即正面挑戰世界 Boss！
  state.special = { back: { area: 'dawnlight/outskirts', x: 13, y: 1 }, location: 'dawnlight', visited: [] }
  placeAt(state, forest, 17, 5)
  // 揭開朽冠古壇聖域與南側進路視野，一眼望見古森朽王與周邊助陣冒險者
  reveal(forest, 17, 3, 4)
  reveal(forest, 17, 7, 3)
  reveal(forest, 17, 12, 3)

  state.reports.push({
    schema_version: '0.1',
    report_id: newReportId(state),
    kind: 'event',
    time: { start: { ...state.time }, end: { ...state.time } },
    location: { at: 'dawnlight', region: 'sunlit_plains', scene: '晨光森林・朽冠古壇南階' },
    party: [],
    outcome: {
      result: 'success',
      summary: '你率領四人精銳小隊抵達晨光森林最深處「朽冠古壇」南階 (17, 5)。北方兩步處 (17, 3) 便是 Lv.14 世界 Boss「古森朽王・莫爾甘」，古壇周邊已聚集多位高階冒險者，踏入開戰將自動聯手討伐！擊敗後必定掉落傳說裝備「晨林破曉巨劍」「古樹之心護符」與信物「朽王的枯榮鹿冠」且永不再刷新；即便尚未接委託就提前討伐，也能帶信物回晨光城冒險者公會委託欄領取重賞。',
      tags: ['世界Boss', '晨光森林', '戰前存檔'],
    },
    changes: {},
  })

  return state
}

/** 世界 Boss 全景檢閱存檔：立於萬象檢閱聖域中央 (12, 10)，全大陸 32 隻世界 Boss 與九大地貌展區環繞身旁，一步即戰！ */
export function createWorldBossGallerySave(): GameState {
  const state = newGame({
    name: '林恩',
    race: 'human',
    classId: 'fighter',
    gender: 'male',
    birthplace: 'dawnlight',
    seed: 20261218,
    bonus: { str: 2, dex: 2, int: 1, fai: 1 },
    appearance: '身披傳奇戰甲的總檢閱官，正逐一檢閱埃隆迪亞大陸 32 隻世界 Boss 與各地貌戰場。',
    background: '專為檢閱全部 32 隻世界 Boss 立繪、專屬技能、九大地貌像素圖塊與地形隨機戰棋地圖而建的滿級試煉檢閱存檔。',
  })

  // Lv.16 滿配 4 人檢閱小隊（足以正面測試 Lv.12～18 所有世界 Boss）
  const pc = state.party[0]!
  pc.level = 16
  pc.attrs = { str: 22, dex: 18, int: 14, fai: 16, cha: 16 }
  pc.maxHp = maxHpFor(16, pc.attrs)
  pc.hp = pc.maxHp
  pc.weapon = 'greatsword'
  pc.armor = 'plate'
  pc.abilities = ['fighter_charge', 'power_strike', 'shield_bash', 'sweeping_strike', 'heroic_leap', 'stand_firm', 'second_wind']
  pc.loadout = undefined

  const ranger = createPlayer('艾拉', 'elf', 'ranger', { dex: 2 })
  ranger.id = 'gallery_ally_ranger'
  ranger.isPlayer = false
  ranger.gender = 'female'
  ranger.level = 15
  ranger.attrs = { str: 14, dex: 22, int: 14, fai: 15, cha: 15 }
  ranger.maxHp = maxHpFor(15, ranger.attrs)
  ranger.hp = ranger.maxHp
  ranger.weapon = 'longbow'
  ranger.armor = 'leather'
  ranger.abilities = ['vault_shot', 'lightning_arrow', 'volley', 'hunters_mark']
  ranger.loadout = undefined

  const cleric = createPlayer('塞拉', 'human', 'cleric', { fai: 2 })
  cleric.id = 'gallery_ally_cleric'
  cleric.isPlayer = false
  cleric.gender = 'female'
  cleric.level = 15
  cleric.attrs = { str: 15, dex: 13, int: 14, fai: 22, cha: 18 }
  cleric.maxHp = maxHpFor(15, cleric.attrs)
  cleric.hp = cleric.maxHp
  cleric.weapon = 'warhammer'
  cleric.armor = 'chain_shield'
  cleric.abilities = ['cure_wounds', 'mass_healing_word', 'bless', 'radiant_charge', 'shield_of_faith', 'spirit_guardians']
  cleric.loadout = undefined
  cleric.slotsUsed = [0, 0, 0, 0, 0]

  const wizard = createPlayer('莉娜', 'human', 'wizard', { int: 2 })
  wizard.id = 'gallery_ally_wizard'
  wizard.isPlayer = false
  wizard.gender = 'female'
  wizard.level = 15
  wizard.attrs = { str: 10, dex: 16, int: 22, fai: 14, cha: 16 }
  wizard.maxHp = maxHpFor(15, wizard.attrs)
  wizard.hp = wizard.maxHp
  wizard.weapon = 'staff'
  wizard.armor = 'robe'
  wizard.abilities = ['fireball', 'ice_storm', 'lightning_bolt', 'burning_hands', 'magic_missile', 'haste', 'misty_step', 'shield']
  wizard.loadout = undefined
  wizard.slotsUsed = [0, 0, 0, 0, 0]

  state.party.push(ranger, cleric, wizard)
  state.money_cc = 20000
  state.inventory = [
    { name: '治療藥水', qty: 15 },
    { name: '小型治療藥水', qty: 10 },
    { name: '乾糧', qty: 15 },
  ]

  // 將全部 32 隻世界 Boss 登錄至怪物圖鑑（方便直接於「世界 → 圖鑑」瀏覽全部 32 張立繪與弱點屬性）
  state.bestiary = state.bestiary ?? {}
  for (const wb of WORLD_BOSSES) {
    state.bestiary[wb.id] = { seen: 1, killed: 0, subdued: 0, lost: 0 }
  }

  enterLocation(state)
  ensureRoster(state, 'dawnlight')
  guildQuests(state)
  getArea(state, 'dawnlight/outskirts')

  // 進入世界 Boss 萬象檢閱聖域，全圖解除迷霧讓 32 隻 Boss 與九大地貌一覽無遺！
  const gallery = getArea(state, 'sm/sm_world_boss_gallery')
  gallery.revealed = Array.from({ length: gallery.width * gallery.height }, (_, i) => i)
  state.special = { back: { area: 'dawnlight/outskirts', x: 13, y: 1 }, location: 'dawnlight', visited: [] }
  placeAt(state, gallery, 12, 10)

  state.reports.push({
    schema_version: '0.1',
    report_id: newReportId(state),
    kind: 'event',
    time: { start: { ...state.time }, end: { ...state.time } },
    location: { at: 'dawnlight', region: 'sunlit_plains', scene: '世界 Boss 萬象檢閱聖域' },
    party: [],
    outcome: {
      result: 'success',
      summary: '歡迎來到「世界 Boss 萬象檢閱聖域」！全大陸 32 座城市的世界 Boss（Lv.12～18）已按九大地貌展區（森林、沼澤、古堡、雪原、地牢、熔岩、墓地、沙漠、海域）全數集結在你身旁。向任意方向走幾步踏上 Boss 頭像即可直接開戰，體驗對應地貌的程式化隨機 7×12 戰棋戰場與專屬立繪！正南一步 (12, 11) 是安全營火可隨時休整回滿，亦可在上方「世界 → 怪物圖鑑」一次瀏覽 32 隻 Boss 檔案。',
      tags: ['世界Boss', '全景檢閱', '全地貌'],
    },
    changes: {},
  })

  return state
}

/**
 * 動態 AI 任務鏈測試存檔（地牢少女奇遇）：
 * 開局即站在「晨霧修道院遺址・淺層」，剛擊敗地牢魔物、正準備處理「鐵籠裡的少女」隨機事件！
 * 解救少女後會立刻彈出「是否生成任務鏈」確認框；本測試存檔開啟 debugCot，生成後可於遊戲內直接檢視 AI 思維鏈（正常遊玩隱藏）。
 */
export function createQuestChainTestSave(): GameState {
  const state = newGame({
    name: '林恩',
    race: 'human',
    classId: 'fighter',
    gender: 'male',
    birthplace: 'dawnlight',
    seed: 20261201,
    bonus: { str: 2, dex: 1, int: 1, cha: 1 },
    appearance: '背著長劍、披著風塵斗篷的年輕冒險者，腰間別著公會鐵牌。',
    background: '聽聞晨霧修道院遺址近來魔物異動，受雇前來探查，剛在地牢淺層解決一頭巡邏魔物。',
  })

  // 升至 Lv.4（E 級冒險者），兼顧五維檢定與戰鬥體驗
  withRng(state, (rng) => gainXp(state.party[0]!, 900, rng))
  const pc = state.party[0]!
  pc.attrPoints = 0
  pc.pendingAbilityChoices = []
  pc.perkOffers = []

  // 配一位精靈遊俠隊友艾拉同行，方便體驗多人隊伍與 3D 戰典戰鬥
  const ranger = createPlayer('艾拉', 'elf', 'ranger', { dex: 2, int: 1 })
  ranger.id = 'chain_test_ally_ranger'
  ranger.isPlayer = false
  ranger.bond = 'voluntary'
  ranger.gender = 'female'
  withRng(state, (rng) => gainXp(ranger, 800, rng))
  ranger.attrPoints = 0
  ranger.pendingAbilityChoices = []
  ranger.perkOffers = []
  state.party.push(ranger)

  state.guild = { rank: 'E', merit: 18 }
  state.money_cc = 420
  state.inventory = [
    { name: '乾糧', qty: 6 },
    { name: '止血繃帶', qty: 3 },
    { name: '微弱治療藥劑', qty: 2 },
  ]

  // 先初始化晨光城名單，再把隊伍安置在晨霧修道院遺址・淺層
  state.location = 'mist_abbey'
  enterLocation(state)
  const shallow = currentArea(state)
  const floorIdx = shallow.cells.findIndex((c) => c.kind === 'floor')
  if (floorIdx >= 0) {
    const fx = floorIdx % shallow.width
    const fy = Math.floor(floorIdx / shallow.width)
    placeAt(state, shallow, fx, fy)
    reveal(shallow, fx, fy, 3)
  }

  // 標記僅供本次測試存檔檢視 AI 思維鏈（正常遊玩存檔絕無此旗標）
  state.flags.__quest_chain_debug_cot = true

  // 立刻掛上「鐵籠裡的少女」地牢隨機事件：玩家一點「撬開鐵籠救出少女」就會彈出是否生成任務鏈！
  state.dungeonEvent = { template: 'dn_caged_maiden', trigger: 'chest' }

  state.reports.push({
    schema_version: '0.1',
    report_id: newReportId(state),
    kind: 'event',
    time: { start: { ...state.time }, end: { ...state.time } },
    location: { at: 'mist_abbey', region: 'central', scene: '晨霧修道院遺址・淺層' },
    party: [],
    outcome: {
      result: 'success',
      summary: '你剛解決盤踞在地牢淺層的魔物，正準備打掃戰場時，忽聽陰影深處的鐵籠裡傳來微弱的啜泣聲……（請在彈出的事件視窗選擇解救少女，體驗 AI 動態任務鏈生成與測試思維鏈檢視！）',
      tags: ['任務鏈測試', '地下城'],
    },
    changes: {},
  })

  return state
}

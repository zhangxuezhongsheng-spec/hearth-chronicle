// 怪物與 BOSS 2D 像素精靈差分引擎（1～6 級普通怪物 253 種 + 高清 BOSS 119 種，共 372 種，各 13 幀無損透明 WebP）
// 支援大世界沙盒四向漫步／待機／激戰揮擊，以及戰棋（2D＋3D 桌面）去卡牌化無框像素演出。
// 所有左右朝向幀均經人工逐格校驗，直接輸出真實朝向圖片，嚴禁外部再疊加 scaleX(-1) 翻轉！

import type { HeroDirection } from './heroSprites'

const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'

export const PIXEL_MONSTER_POSES = [
  'idle_down',
  'idle_up',
  'idle_left',
  'idle_right',
  'walk_down',
  'walk_up',
  'walk_left',
  'walk_right',
  'attack_left',
  'attack_right',
  'hurt_left',
  'hurt_right',
  'down',
] as const

export type PixelMonsterPose = (typeof PIXEL_MONSTER_POSES)[number]

/** 全部 27 種一級怪物（與 data/rules/enemies.json 中 level === 1 完全一一對應） */
export const LV1_PIXEL_MONSTER_IDS = [
  'abbey_crow',
  'bamboo_viper',
  'carp_spirit',
  'cave_bat',
  'clay_doll',
  'creek_toad',
  'fire_rat',
  'ghoul',
  'giant_rat',
  'goblin',
  'grave_rat',
  'greyrock_soldier',
  'heretic_zealot',
  'jianjing_robber',
  'kiln_ash_rat',
  'kiln_firefly',
  'ruin_scavenger',
  'saltpeter_worm',
  'serpent_hatchling',
  'sheep_spirit',
  'slime',
  'steppe_vulture',
  'steppe_wolf_pack',
  'stray_dog_pack',
  'tomb_rat',
  'wolf',
  'yz_tomb_robber',
] as const

/** 全部 46 種二級怪物（與 data/rules/enemies.json 中 level === 2 完全一一對應） */
export const LV2_PIXEL_MONSTER_IDS = [
  'artisan_ghost',
  'ash_hyena',
  'bandit',
  'brimstone_imp',
  'canal_ghost',
  'canopy_spider',
  'canyon_lizard',
  'censer_spirit',
  'dancer_figurine',
  'drowned',
  'dune_jackal',
  'fallen_acolyte',
  'fishman_raider',
  'frost_bear',
  'glow_beetle',
  'glow_jelly',
  'golden_scarab',
  'hill_harpy',
  'horse_bandit',
  'huang_pizi',
  'mist_sprite',
  'myconid',
  'oilpaper_umbrella',
  'outcast_hunter',
  'palace_maid_soul',
  'peony_spirit',
  'plains_boar',
  'porcelain_shard_spirit',
  'reef_crab',
  'salt_smuggler',
  'sand_scorpion',
  'sandstorm_spirit',
  'sandworm_larva',
  'shade_bat',
  'skeleton',
  'skeleton_archer',
  'skull_crab',
  'smuggler',
  'snow_leopard',
  'snow_wolf',
  'spring_sprite',
  'storm_gull',
  'terracotta_soldier',
  'thorn_hound',
  'thornvine',
  'white_deer_spirit',
] as const

/** 全部 39 種三級怪物（與 data/rules/enemies.json 中 level === 3 完全一一對應） */
export const LV3_PIXEL_MONSTER_IDS = [
  'algae_lurker',
  'ash_wisp',
  'battlefield_crow_girl',
  'blast_sprite',
  'blood_bat',
  'bloodvine',
  'bone_picker',
  'bramble_knight',
  'carnivorous_pod',
  'carrion_crow',
  'creek_serpent',
  'deep_fishman',
  'dream_moth',
  'echo_bat',
  'echo_ghost',
  'ember_salamander',
  'fallen_elf_archer',
  'fallen_elf_blade',
  'foreman_ghost',
  'grave_robber_chief',
  'ice_troll',
  'ice_weasel',
  'linen_guard',
  'mad_bellringer',
  'mine_gasbat',
  'quicksand_lurker',
  'rift_vulture',
  'rock_leech',
  'rock_spider',
  'saggar_crab',
  'salt_skeleton',
  'smuggler_boss',
  'snow_hare_swarm',
  'spore_beast',
  'spore_crawler',
  'stoneheart_spider',
  'storm_hawk',
  'terracotta_centurion',
  'wailing_sailor',
] as const

/** 全部 19 種四級普通怪物（與 data/rules/enemies.json 中 level === 4 非 BOSS 條目完全對應） */
export const LV4_PIXEL_MONSTER_IDS = [
  'bell_golem',
  'broken_arrow_ghost',
  'celadon_figurine',
  'crossbow_trap',
  'crypt_wight',
  'crystal_crawler',
  'cursed_seal',
  'exile_ghoul',
  'firework_sprite',
  'frostwing',
  'ghost_rider',
  'greek_fire_cabinet',
  'ice_bat',
  'magma_golem',
  'mural_lady',
  'rune_sentinel',
  'smuggler_mage',
  'white_wolf',
  'yeti',
] as const

/** 全部 94 種五級普通怪物（與 data/rules/enemies.json 中 level === 5 非 BOSS 條目完全對應） */
export const LV5_PIXEL_MONSTER_IDS = [
  'arcane_spark',
  'ash_hound',
  'ashport_robber',
  'barrier_leech',
  'blight_sprite',
  'blood_ooze',
  'bloodcrystal_worm',
  'bloodhorn_cub',
  'bloodhorn_raider',
  'bloodsworn_squire',
  'brick_crawler',
  'catnip_bandit',
  'cloister_deacon',
  'concert_goblin',
  'contract_breaker',
  'coral_imp',
  'courier_ambusher',
  'dock_cutthroat',
  'dock_enforcer',
  'dream_firefly',
  'dream_stalker',
  'dune_bandit',
  'dune_hyena',
  'dusk_blade_assassin',
  'echo_wraith',
  'faded_wisp',
  'fake_demon_raider',
  'false_nightclaw',
  'fear_mirror',
  'field_boar',
  'fog_stalker',
  'frenzied_totem',
  'fungal_titan',
  'giant_crab',
  'glaze_butterfly',
  'glutton_eel',
  'grain_rat',
  'grave_ghoul',
  'harbor_cutpurse',
  'hellhound',
  'highway_robber',
  'hired_raider',
  'hohenheim_guard',
  'imperial_agent',
  'infected_elf',
  'jealous_wraith',
  'kiln_flame_yao',
  'lava_crab',
  'legion_deserter',
  'mana_slime',
  'memory_eater',
  'mire_mutant',
  'mire_toad',
  'mirror_wraith',
  'mist_wraith',
  'moon_wraith',
  'murk_elemental',
  'musk_stag',
  'oasis_wraith',
  'pilgrim_raider',
  'pirate_gunner',
  'pirate_printer_thug',
  'pollen_moth',
  'promoter_bouncer',
  'prototype_golem',
  'restless_soul',
  'rowdy_noble_guard',
  'salt_golem',
  'saltpeter_centipede',
  'scorch_wisp',
  'sea_phantom',
  'shadow_stalker',
  'shore_crab',
  'slaver_catcher',
  'smuggler_deckhand',
  'snow_marauder',
  'song_harpy',
  'star_phantom',
  'stone_mite',
  'street_thug',
  'sugar_road_wolf',
  'sundial_golem',
  'td_horse_raider',
  'td_smuggler_guard',
  'tea_road_bandit',
  'thornguard_ranger',
  'tomb_asp',
  'tomb_beast',
  'trial_lizard',
  'vine_puppet',
  'war_drum_spirit',
  'yh_old_weasel',
  'yh_street_thug',
  'yh_yamen_runner',
] as const

/** 全部 28 種六級普通怪物（與 data/rules/enemies.json 中 level === 6 非 BOSS 條目完全對應） */
export const LV6_PIXEL_MONSTER_IDS = [
  'bisque_giant',
  'buried_general',
  'drought_demon',
  'giant_skeleton',
  'guaizi_horse_ghost',
  'ice_crystal_sprite',
  'inquisitor_shade',
  'iron_pagoda_shell',
  'ironbound_wraith',
  'jade_suit_corpse',
  'lp_aphro_leech',
  'lp_glue_flower',
  'lp_lewd_cat',
  'lp_lewd_frog',
  'lp_mimic_s',
  'lp_succ_dancer',
  'mimic_shade',
  'mist_knight',
  'mist_serpent',
  'porcelain_beauty_vase',
  'serpent_guard',
  'skeleton_knight',
  'slag_crawler',
  'snow_wildman',
  'sonic_phantom',
  'thunder_cannon_puppet',
  'thunder_spirit',
  'whisper_wraith',
] as const

/** 全部 119 種 4 級以上與世界 BOSS 怪物 2D 像素精靈（192×192 透明 13 幀差分；連同 LV3 的 6 隻 3 級頭目共 125 隻 BOSS） */
export const BOSS_PIXEL_MONSTER_IDS = [
  'abyss_watcher',
  'ancestor_tide_spirit',
  'ancient_totem_beast',
  'atonement_priest',
  'blackiron_jailer',
  'blackiron_tyrant',
  'blood_leech_queen',
  'bloodsworn_captain',
  'canglang',
  'celadon_general',
  'centurion_ghost_rider',
  'corrupted_treant',
  'crypt_general',
  'crypt_necromancer',
  'dwarf_seal_keeper',
  'echo_lord',
  'echo_spirit',
  'emperor_of_whispers',
  'failed_potter_spirit',
  'fallen_abbot',
  'fallen_demon_lord',
  'fallen_elf_captain',
  'fg_boss_forbidden_tree',
  'fg_boss_gardener',
  'fg_boss_toybox',
  'fire_dragon_rocket',
  'first_experiment',
  'first_oathbreaker',
  'flame_weaver',
  'forbidden_saint',
  'frost_giant',
  'garden_heart',
  'greenhouse_warden',
  'heart_of_flame',
  'hellhound_alpha',
  'heretic_saint',
  'hr_boss_last_castellan',
  'hr_boss_standard_bearer',
  'hr_boss_unending_battle',
  'ice_bear_king',
  'ice_queen',
  'ice_troll_chief',
  'iron_fire_puppet',
  'iron_pagoda',
  'kheshig_ghost',
  'kiln_god_rampant',
  'kraken_of_skull_isle',
  'last_pharaoh',
  'lp_boss_abyss_mother',
  'lp_boss_director',
  'lp_boss_flower_queen',
  'lp_boss_giant_glue',
  'lp_boss_hive_queen',
  'lp_boss_hound_alpha',
  'lp_boss_lotus',
  'lp_boss_manager',
  'lp_boss_queen',
  'lp_boss_sea_serpent',
  'lp_boss_slime_mother',
  'lp_boss_slug_king',
  'lp_boss_stallion',
  'lp_boss_tank_octopus',
  'lp_boss_white_fox',
  'mad_gardener',
  'mirror_self',
  'moon_fragment_core',
  'moon_shard_avatar',
  'moonshadow_huntmaster',
  'mushroom_king',
  'nameless_khan',
  'nature_goddess_shadow',
  'nature_trial',
  'otherworld_gate',
  'outcast_chief',
  'pirate_bosun',
  'pirate_king',
  'pirate_mate',
  'pit_overseer',
  'poisoned_zhulong_lord',
  'primordial_balor',
  'primordial_giant',
  'rift_matriarch',
  'rot_root_heart',
  'sacrificed_marshal',
  'scarab_queen',
  'sea_god_remnant',
  'serpent_alpha',
  'serpent_matriarch',
  'serpent_progenitor',
  'spirit_of_echoes',
  'storm_colossus',
  'sun_god_avatar',
  'thorn_hag',
  'thunderbolt_king',
  'tide_siren',
  'tomb_architect',
  'tomb_beast_king',
  'voice_of_catastrophe',
  'wb_albena_crimson_lord',
  'wb_ashport_kraken',
  'wb_bone_hills_behemoth',
  'wb_coast_ferry_captain',
  'wb_coral_bay_crabking',
  'wb_dawnlight_forest_king',
  'wb_greyrock_gargoyle',
  'wb_mosswhisper_mycelia',
  'wb_pingjiang_waterfey',
  'wb_qingqiu_ninetail',
  'wb_quanzhou_red_wyrm',
  'wb_rivervale_warlord',
  'wb_rotmarsh_hydra',
  'wb_sandcastle_pharaoh',
  'wb_snowridge_lich',
  'wb_stilltide_scorpion',
  'wb_sunscorch_sunlion',
  'wb_windhammer_fenrir',
  'wb_windspeak_griffin',
  'wb_yinghe_roceagle',
  'white_wolf_alpha',
] as const

export const PIXEL_MONSTER_IDS = [
  ...LV1_PIXEL_MONSTER_IDS,
  ...LV2_PIXEL_MONSTER_IDS,
  ...LV3_PIXEL_MONSTER_IDS,
  ...LV4_PIXEL_MONSTER_IDS,
  ...LV5_PIXEL_MONSTER_IDS,
  ...LV6_PIXEL_MONSTER_IDS,
  ...BOSS_PIXEL_MONSTER_IDS,
] as const

export type Lv1PixelMonsterId = (typeof LV1_PIXEL_MONSTER_IDS)[number]
export type PixelMonsterId = (typeof PIXEL_MONSTER_IDS)[number]

const PIXEL_MONSTER_SET = new Set<string>(PIXEL_MONSTER_IDS)
const BOSS_PIXEL_MONSTER_SET = new Set<string>(BOSS_PIXEL_MONSTER_IDS)

/** 判斷某敵人是否為專屬 192×192 高清 BOSS 像素建模 */
export function isBossPixelMonster(defId?: string | null): boolean {
  return !!defId && BOSS_PIXEL_MONSTER_SET.has(defId)
}

/** 判斷某敵人定義 ID 是否擁有 2D 像素精靈差分（全部 253 種一～六級普通怪物 + 119 種高清 BOSS） */
export function hasPixelMonsterSprite(defId?: string | null): boolean {
  return !!defId && PIXEL_MONSTER_SET.has(defId)
}

/** 取得指定怪物指定動作幀的靜態資源路徑 */
export function pixelMonsterFrameUrl(defId: string, pose: PixelMonsterPose): string {
  return `${BASE}sprites/monsters/${defId}/${pose}.webp`
}

/** 依戰棋動作與朝向選擇準確像素幀（已內建正確左右方向，不需 CSS 翻轉） */
export function pixelMonsterCombatUrl(
  defId: string,
  action: string,
  dir: HeroDirection,
  fallbackSide: 'left' | 'right' = 'left',
): string {
  if (action === 'down') return pixelMonsterFrameUrl(defId, 'down')
  const side: 'left' | 'right' = dir === 'left' || dir === 'right' ? dir : fallbackSide
  if (action === 'walk') {
    return pixelMonsterFrameUrl(defId, `walk_${dir}` as PixelMonsterPose)
  }
  if (action === 'hurt') {
    return pixelMonsterFrameUrl(defId, `hurt_${side}` as PixelMonsterPose)
  }
  if (
    action === 'attack'
    || action.startsWith('attack_')
    || action.startsWith('cast')
    || action === 'shoot'
    || action === 'lunge'
  ) {
    return pixelMonsterFrameUrl(defId, `attack_${side}` as PixelMonsterPose)
  }
  return pixelMonsterFrameUrl(defId, `idle_${dir}` as PixelMonsterPose)
}

/** 依沙盒大世界活體怪物狀態選擇準確像素幀（四向漫步／待機／交戰出招） */
export function pixelMonsterMapUrl(
  defId: string,
  opts: { dir: HeroDirection; moving: boolean; fighting: boolean; facingLeft: boolean },
): string {
  if (opts.fighting) {
    return pixelMonsterFrameUrl(defId, opts.facingLeft ? 'attack_left' : 'attack_right')
  }
  if (opts.moving) {
    return pixelMonsterFrameUrl(defId, `walk_${opts.dir}` as PixelMonsterPose)
  }
  return pixelMonsterFrameUrl(defId, `idle_${opts.dir}` as PixelMonsterPose)
}

const MAP_PIXEL_MONSTER_POSES: readonly PixelMonsterPose[] = [
  'idle_down',
  'idle_up',
  'idle_left',
  'idle_right',
  'walk_down',
  'walk_up',
  'walk_left',
  'walk_right',
  'attack_left',
  'attack_right',
]

const preloaded = new Set<string>()
const preloadedMap = new Set<string>()

/** 預載某種像素怪物的動作幀（大世界地圖可傳 mapOnly 跳過戰鬥專用的受擊與倒地幀，減輕手機併發解碼壓力） */
export function preloadPixelMonsterSprites(defId?: string | null, opts?: { mapOnly?: boolean }): void {
  if (!defId || !hasPixelMonsterSprite(defId)) return
  if (preloaded.has(defId)) return
  if (opts?.mapOnly) {
    if (preloadedMap.has(defId)) return
    preloadedMap.add(defId)
  } else {
    preloaded.add(defId)
    preloadedMap.add(defId)
  }
  if (typeof Image === 'undefined') return
  const poses = opts?.mapOnly ? MAP_PIXEL_MONSTER_POSES : PIXEL_MONSTER_POSES
  for (const pose of poses) {
    const img = new Image()
    img.decoding = 'async'
    img.src = pixelMonsterFrameUrl(defId, pose)
  }
}

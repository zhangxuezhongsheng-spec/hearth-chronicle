// 全大陸 30 座地下城差異化建築形制與世界書主題定義
export type ArchKitId =
  | 'imperial_crypt' | 'limestone_karst' | 'gothic_ruin' | 'chrono_sanctum'
  | 'dwarven_mine' | 'glacial_fissure' | 'titan_ossuary' | 'volcanic_basalt'
  | 'iron_conservatory' | 'velvet_pavilion' | 'sylvan_living' | 'corsair_bastion'
  | 'desert_monolith' | 'steppe_fortress' | 'yanhua_imperial'

export type CeilingKind =
  | 'coffered_vault' | 'cavern_stalactite' | 'gothic_ribbed' | 'iron_beam'
  | 'glacial_overhang' | 'titan_ribcage' | 'glass_dome' | 'aquarium_arch'
  | 'timber_dougong' | 'kiln_barrel' | 'pyramid_corbel' | 'mushroom_canopy'
  | 'open_sky_dusk' | 'open_slit_canyon' | 'daylight_oculus'

export type PropKind =
  | 'stone_altar' | 'oak_pew' | 'gothic_bookshelf' | 'knight_sarcophagus'
  | 'smuggler_cargo' | 'dwarf_minecart' | 'resonance_crystal' | 'titan_monolith'
  | 'obsidian_magma_basin' | 'blood_crystal_banner' | 'glass_incubator' | 'aquarium_wall_tank'
  | 'velvet_stage_divan' | 'gilded_banquet_table' | 'forbidden_fruit_tree'
  | 'elven_moonwell' | 'giant_glowing_mushroom' | 'shipwreck_cannon_hoard'
  | 'pharaoh_obelisk_coffin' | 'bone_totem_brazier' | 'imperial_coffin_terracotta'
  | 'celadon_dome_kiln' | 'gunpowder_bronze_cannon' | 'steppe_banner_barricade'
  | 'frozen_ice_shrine' | 'chrono_astrolabe'

export type DungeonRoomRole = 'foyer' | 'sanctuary' | 'hall' | 'treasury' | 'sanctum'
export interface RoomPropLoadout {
  back: PropKind
  side: PropKind
  corner: PropKind
  hero?: PropKind
}

export interface DungeonThemeSpec {
  id: string
  archKit: ArchKitId
  ceilingKind: CeilingKind
  openSky: boolean
  wallPrimary: string
  wallSecondary: string
  floorPrimary: string
  floorSecondary: string
  trimColor: string
  carpetMain: string
  carpetBorder: string
  emissiveColor: string
  giBounceColor: string
  fogColor: string
  keyLightColor: string
  sconceColor: string
  wallRoughness: number
  floorRoughness: number
  metalness: number
  roleProps: Record<DungeonRoomRole, RoomPropLoadout>
}

function t(
  id: string, archKit: ArchKitId, ceilingKind: CeilingKind, openSky: boolean,
  colors: [string, string, string, string, string, string, string, string, string, string, string, string],
  pbr: [number, number, number],
  props: [PropKind, PropKind, PropKind, PropKind?],
): DungeonThemeSpec {
  const [wallPrimary, wallSecondary, floorPrimary, floorSecondary, trimColor, carpetMain, carpetBorder, emissiveColor, giBounceColor, fogColor, keyLightColor, sconceColor] = colors
  const [back, side, corner, hero] = props
  return {
    id, archKit, ceilingKind, openSky,
    wallPrimary, wallSecondary, floorPrimary, floorSecondary, trimColor,
    carpetMain, carpetBorder, emissiveColor, giBounceColor, fogColor, keyLightColor, sconceColor,
    wallRoughness: pbr[0], floorRoughness: pbr[1], metalness: pbr[2],
    roleProps: {
      foyer: { back, side, corner },
      sanctuary: { back: 'stone_altar', side, corner },
      hall: { back, side, corner, hero },
      treasury: { back, side: 'smuggler_cargo', corner, hero },
      sanctum: { back: hero ?? back, side, corner, hero: hero ?? back },
    },
  }
}

export const DUNGEON_THEMES: Record<string, DungeonThemeSpec> = {
  whisper_crypt: t('whisper_crypt', 'imperial_crypt', 'coffered_vault', false, ['#717985', '#3e444f', '#656e7a', '#393f4a', '#a3b1c4', '#7a2535', '#e3ba5f', '#e8a660', '#445268', '#151c26', '#f2bd79', '#ffad4d'], [0.76, 0.72, 0.08], ['knight_sarcophagus', 'oak_pew', 'gothic_bookshelf', 'stone_altar']),
  snake_creek: t('snake_creek', 'limestone_karst', 'cavern_stalactite', false, ['#4c686b', '#273a3d', '#435c5e', '#233336', '#72d6c4', '#235e54', '#7df2d5', '#4ee8c2', '#266960', '#0d2422', '#6ef5d3', '#49f2c2'], [0.46, 0.32, 0.06], ['smuggler_cargo', 'resonance_crystal', 'bone_totem_brazier', 'giant_glowing_mushroom']),
  mist_abbey: t('mist_abbey', 'gothic_ruin', 'gothic_ribbed', false, ['#8d929c', '#4c5261', '#7d8491', '#444b59', '#c7c2b6', '#9e2b3c', '#f5cb67', '#ffe0a0', '#58667d', '#1e2633', '#ffe6ab', '#ffb254'], [0.82, 0.76, 0.06], ['gothic_bookshelf', 'oak_pew', 'knight_sarcophagus', 'stone_altar']),
  history_rift: t('history_rift', 'gothic_ruin', 'open_sky_dusk', true, ['#7a6875', '#3e3145', '#6e5e6b', '#3b2e42', '#d49eff', '#87294a', '#ffb85c', '#c76bff', '#6e4285', '#22152e', '#ffab4c', '#d175ff'], [0.84, 0.8, 0.14], ['chrono_astrolabe', 'steppe_banner_barricade', 'knight_sarcophagus', 'chrono_astrolabe']),
  history_corridor: t('history_corridor', 'chrono_sanctum', 'coffered_vault', false, ['#b89c70', '#635138', '#ab9065', '#5c4b33', '#ffd875', '#78346e', '#ffe082', '#ffd278', '#7a5e36', '#241d2e', '#ffe094', '#c9a6ff'], [0.45, 0.34, 0.28], ['chrono_astrolabe', 'gilded_banquet_table', 'titan_monolith', 'chrono_astrolabe']),
  redemption_pit: t('redemption_pit', 'dwarven_mine', 'iron_beam', false, ['#595c63', '#2e3036', '#4f5259', '#2b2d33', '#8c929e', '#7d2a1d', '#eb8c38', '#ff5930', '#6b5e30', '#1c1a16', '#ff7447', '#ff622e'], [0.64, 0.78, 0.36], ['dwarf_minecart', 'obsidian_magma_basin', 'titan_monolith', 'dwarf_minecart']),
  echo_rift: t('echo_rift', 'glacial_fissure', 'glacial_overhang', false, ['#6bc2e8', '#2a5a80', '#7ad0f2', '#336991', '#c7f4ff', '#235982', '#9eeaff', '#70e5ff', '#3870a3', '#122740', '#a8eeff', '#63e5ff'], [0.16, 0.14, 0.14], ['resonance_crystal', 'frozen_ice_shrine', 'resonance_crystal', 'resonance_crystal']),
  giants_spine: t('giants_spine', 'titan_ossuary', 'titan_ribcage', false, ['#9ea8b5', '#515d6e', '#8693a3', '#495463', '#dce8f5', '#2f5273', '#a6dcff', '#9be2ff', '#4f6e91', '#213145', '#ccf0ff', '#8cdbff'], [0.68, 0.72, 0.1], ['titan_monolith', 'bone_totem_brazier', 'frozen_ice_shrine', 'titan_monolith']),
  ember_rift: t('ember_rift', 'volcanic_basalt', 'cavern_stalactite', false, ['#473c3d', '#241d1e', '#403536', '#211a1b', '#ff8038', '#8c2814', '#ffb042', '#ff6e24', '#85331c', '#210e09', '#ff853d', '#ff6a1f'], [0.72, 0.66, 0.12], ['obsidian_magma_basin', 'blood_crystal_banner', 'bone_totem_brazier', 'obsidian_magma_basin']),
  bloodrock_cave: t('bloodrock_cave', 'volcanic_basalt', 'cavern_stalactite', false, ['#5e2a32', '#2e1217', '#52242b', '#291014', '#eb4654', '#781420', '#ff6e7a', '#eb3440', '#701f29', '#1f090d', '#ff5460', '#eb2f3d'], [0.44, 0.36, 0.14], ['blood_crystal_banner', 'obsidian_magma_basin', 'titan_monolith', 'blood_crystal_banner']),
  hell_greenhouse: t('hell_greenhouse', 'iron_conservatory', 'glass_dome', false, ['#4a5752', '#252c2b', '#46544e', '#242e2a', '#96b5a8', '#70214d', '#f075b8', '#eb59a3', '#5c3854', '#18131c', '#f279b8', '#4affb0'], [0.48, 0.58, 0.42], ['glass_incubator', 'giant_glowing_mushroom', 'forbidden_fruit_tree', 'glass_incubator']),
  park_beast: t('park_beast', 'velvet_pavilion', 'iron_beam', false, ['#8f623d', '#4f331d', '#825b3a', '#4a321e', '#e3b259', '#8c351e', '#f2be5c', '#ffb454', '#7a4e2e', '#26180e', '#ffc26b', '#ffad42'], [0.76, 0.82, 0.22], ['gilded_banquet_table', 'smuggler_cargo', 'bone_totem_brazier', 'velvet_stage_divan']),
  park_insect: t('park_insect', 'iron_conservatory', 'glass_dome', false, ['#ba832b', '#694412', '#ad7926', '#614011', '#ffd666', '#8a5212', '#ffe073', '#ffc845', '#8c5e1e', '#2b1d0a', '#ffd463', '#ffbe36'], [0.46, 0.38, 0.26], ['glass_incubator', 'giant_glowing_mushroom', 'forbidden_fruit_tree', 'glass_incubator']),
  park_aquarium: t('park_aquarium', 'iron_conservatory', 'aquarium_arch', false, ['#387596', '#1b4059', '#326380', '#1a384d', '#8ae8ff', '#1b5778', '#75ebff', '#3ce0ff', '#1f5e8c', '#081e30', '#6be8ff', '#3be0ff'], [0.22, 0.2, 0.38], ['aquarium_wall_tank', 'aquarium_wall_tank', 'elven_moonwell', 'aquarium_wall_tank']),
  park_garden: t('park_garden', 'velvet_pavilion', 'mushroom_canopy', false, ['#dbd4dc', '#876e8a', '#cfc4d1', '#7a6380', '#ff9ee0', '#8f296b', '#ff99de', '#ff6ec7', '#7d3b6b', '#261224', '#ff8cd3', '#ff66c4'], [0.42, 0.36, 0.14], ['forbidden_fruit_tree', 'velvet_stage_divan', 'elven_moonwell', 'forbidden_fruit_tree']),
  park_theater: t('park_theater', 'velvet_pavilion', 'coffered_vault', false, ['#8a2238', '#45101c', '#d6d0c9', '#302c33', '#f2c45a', '#a31932', '#ffd46b', '#ff4769', '#752236', '#1f0910', '#ff6b84', '#ffc454'], [0.88, 0.2, 0.28], ['velvet_stage_divan', 'gilded_banquet_table', 'velvet_stage_divan', 'velvet_stage_divan']),
  forbidden_garden: t('forbidden_garden', 'velvet_pavilion', 'daylight_oculus', false, ['#e8e2d3', '#9c927e', '#ded7c5', '#8f8571', '#ffe28a', '#9e3b52', '#ffe382', '#fff0b8', '#968663', '#383124', '#fff5d1', '#ffd666'], [0.44, 0.38, 0.18], ['forbidden_fruit_tree', 'gilded_banquet_table', 'elven_moonwell', 'forbidden_fruit_tree']),
  pleasure_palace: t('pleasure_palace', 'velvet_pavilion', 'coffered_vault', false, ['#7d3b75', '#401b3d', '#6b3266', '#381736', '#f2a6d8', '#8c266e', '#ffade3', '#eb6bce', '#78306e', '#240d22', '#f587dc', '#eb65cc'], [0.38, 0.22, 0.3], ['gilded_banquet_table', 'velvet_stage_divan', 'forbidden_fruit_tree', 'velvet_stage_divan']),
  moonshadow_roots: t('moonshadow_roots', 'sylvan_living', 'mushroom_canopy', false, ['#8e9fb5', '#3b506b', '#455e70', '#26394a', '#c4dcff', '#284d78', '#9ad4ff', '#75d8ff', '#3a6696', '#122236', '#a6dcff', '#7ee6ff'], [0.76, 0.4, 0.08], ['elven_moonwell', 'giant_glowing_mushroom', 'resonance_crystal', 'elven_moonwell']),
  thorn_corridor: t('thorn_corridor', 'sylvan_living', 'mushroom_canopy', false, ['#355e46', '#1c3626', '#3b523e', '#213024', '#a86ee0', '#52266e', '#d39eff', '#c46eff', '#3d694c', '#122119', '#c78cff', '#b76eff'], [0.65, 0.8, 0.06], ['elven_moonwell', 'giant_glowing_mushroom', 'forbidden_fruit_tree', 'elven_moonwell']),
  verdant_hollow: t('verdant_hollow', 'sylvan_living', 'mushroom_canopy', false, ['#3d6e5e', '#23423a', '#36695e', '#1f423d', '#5effc8', '#1f6b5c', '#7dffda', '#42ffc2', '#4a3875', '#132830', '#66ffd0', '#ff6be6'], [0.68, 0.36, 0.06], ['giant_glowing_mushroom', 'giant_glowing_mushroom', 'elven_moonwell', 'giant_glowing_mushroom']),
  tidefall_cave: t('tidefall_cave', 'limestone_karst', 'titan_ribcage', false, ['#52788a', '#2c4757', '#476e7d', '#26414f', '#bceeff', '#215973', '#8ce8ff', '#52e8ff', '#2e6a85', '#0e2430', '#75e8ff', '#57f2d6'], [0.32, 0.24, 0.12], ['shipwreck_cannon_hoard', 'resonance_crystal', 'elven_moonwell', 'shipwreck_cannon_hoard']),
  skull_isle: t('skull_isle', 'corsair_bastion', 'iron_beam', false, ['#546066', '#2b3338', '#5e6b70', '#343d42', '#dce6eb', '#2b4f4a', '#85ffd2', '#6bffb8', '#3f5c5e', '#182528', '#8affc9', '#6bffb8'], [0.56, 0.62, 0.18], ['shipwreck_cannon_hoard', 'smuggler_cargo', 'bone_totem_brazier', 'shipwreck_cannon_hoard']),
  echo_canyon: t('echo_canyon', 'desert_monolith', 'open_slit_canyon', true, ['#b55638', '#6e301d', '#a85838', '#69341e', '#e3b07b', '#8c3520', '#f0b86e', '#ffad5c', '#8f472c', '#381c12', '#ffc987', '#ff9642'], [0.88, 0.9, 0.05], ['bone_totem_brazier', 'bone_totem_brazier', 'titan_monolith', 'bone_totem_brazier']),
  quicksand_temple: t('quicksand_temple', 'desert_monolith', 'pyramid_corbel', false, ['#c99b52', '#7d5b28', '#bfa84a', '#7a5828', '#ffd966', '#1f5478', '#ffd95e', '#ffd447', '#966b2b', '#33230f', '#ffe07d', '#ffbe3b'], [0.68, 0.54, 0.26], ['pharaoh_obelisk_coffin', 'titan_monolith', 'bone_totem_brazier', 'pharaoh_obelisk_coffin']),
  mingdi_field: t('mingdi_field', 'steppe_fortress', 'open_sky_dusk', true, ['#8c6b4a', '#4a3726', '#785e43', '#423324', '#ba412b', '#7d281d', '#d69e54', '#ff6e38', '#7d4b30', '#382317', '#ff8e59', '#ff7733'], [0.94, 0.95, 0.1], ['steppe_banner_barricade', 'steppe_banner_barricade', 'bone_totem_brazier', 'steppe_banner_barricade']),
  whitewolf_cave: t('whitewolf_cave', 'glacial_fissure', 'glacial_overhang', false, ['#8ad8eb', '#3b738f', '#9ce6f5', '#4d88a3', '#e3fcff', '#286480', '#b8f7ff', '#8affed', '#3d7494', '#152a38', '#b0fff2', '#7cf5ff'], [0.16, 0.14, 0.12], ['frozen_ice_shrine', 'resonance_crystal', 'bone_totem_brazier', 'frozen_ice_shrine']),
  yongzhao_tomb: t('yongzhao_tomb', 'yanhua_imperial', 'timber_dougong', false, ['#962924', '#292220', '#4a4e54', '#282b30', '#e0b354', '#8f1d1d', '#f0c45d', '#5effa6', '#733029', '#1c1011', '#85ffbd', '#5effa1'], [0.34, 0.26, 0.24], ['imperial_coffin_terracotta', 'steppe_banner_barricade', 'bone_totem_brazier', 'imperial_coffin_terracotta']),
  qianyao_valley: t('qianyao_valley', 'yanhua_imperial', 'kiln_barrel', false, ['#8c4932', '#4d2619', '#6e8c85', '#3f544f', '#98d6c8', '#38756b', '#b6ebe0', '#ff8030', '#754834', '#241712', '#ff9b4d', '#ff7b29'], [0.84, 0.22, 0.14], ['celadon_dome_kiln', 'celadon_dome_kiln', 'smuggler_cargo', 'celadon_dome_kiln']),
  gunpowder_ruins: t('gunpowder_ruins', 'yanhua_imperial', 'iron_beam', false, ['#4a525c', '#25292e', '#454a52', '#26292e', '#e6edf2', '#6e281e', '#e09b52', '#ff592e', '#4f4852', '#1a181e', '#ff7347', '#ff5c33'], [0.88, 0.85, 0.22], ['gunpowder_bronze_cannon', 'smuggler_cargo', 'celadon_dome_kiln', 'gunpowder_bronze_cannon']),
}
export function resolveDungeonTheme(
  locationId: string,
  layer = 0,
  locName = '',
  region = '',
  desc = '',
): DungeonThemeSpec {
  if (locationId === 'history_corridor') {
    if (layer === 0) return t('history_corridor_0', 'chrono_sanctum', 'open_sky_dusk', true, ['#b89c70', '#635138', '#9e855c', '#574730', '#ffe0a3', '#7a5230', '#ffd47e', '#ffcf87', '#786245', '#2b2318', '#ffdca3', '#ffc266'], [0.78, 0.74, 0.1], ['chrono_astrolabe', 'oak_pew', 'gothic_bookshelf', 'chrono_astrolabe'])
    if (layer === 1) return t('history_corridor_1', 'chrono_sanctum', 'coffered_vault', false, ['#dfd6c3', '#968255', '#e8dfc9', '#9c8656', '#ffd966', '#8f2436', '#ffe375', '#ffd278', '#8f6d2c', '#292010', '#ffe694', '#ffd059'], [0.26, 0.2, 0.36], ['gilded_banquet_table', 'titan_monolith', 'chrono_astrolabe', 'chrono_astrolabe'])
    if (layer === 2) return t('history_corridor_2', 'volcanic_basalt', 'gothic_ribbed', false, ['#38283b', '#1c1221', '#302236', '#18101c', '#d94c6b', '#751830', '#ff6e8c', '#d63b5a', '#59203d', '#170a14', '#eb4d6e', '#e0385a'], [0.18, 0.14, 0.32], ['obsidian_magma_basin', 'blood_crystal_banner', 'titan_monolith', 'chrono_astrolabe'])
    return t('history_corridor_3', 'chrono_sanctum', 'daylight_oculus', false, ['#574d80', '#2b2447', '#4d4473', '#25203d', '#e3c778', '#462c7a', '#f2d57e', '#c4a8ff', '#453a7a', '#14102b', '#d7c2ff', '#ffe082'], [0.24, 0.22, 0.42], ['chrono_astrolabe', 'titan_monolith', 'resonance_crystal', 'chrono_astrolabe'])
  }
  const hit = DUNGEON_THEMES[locationId]
  if (hit) return hit

  const blob = `${locName} ${desc}`
  if (/窯|瓷/.test(blob)) return DUNGEON_THEMES.qianyao_valley!
  if (/火藥|硝|砲/.test(blob)) return DUNGEON_THEMES.gunpowder_ruins!
  if (region.startsWith('yanhua')) return /雪|冰|狼/.test(blob) ? DUNGEON_THEMES.whitewolf_cave! : /戰場|草原|帳/.test(blob) ? DUNGEON_THEMES.mingdi_field! : DUNGEON_THEMES.yongzhao_tomb!
  if (/水|海|潮|礁|魚/.test(blob) || region === 'east_sea') return /水族|玻璃/.test(blob) ? DUNGEON_THEMES.park_aquarium! : DUNGEON_THEMES.tidefall_cave!
  if (/沙|金字塔|法老/.test(blob) || region === 'west') return DUNGEON_THEMES.quicksand_temple!
  if (/冰|雪|霜|寒/.test(blob) || region === 'north') return /礦|鐵|獄/.test(blob) ? DUNGEON_THEMES.redemption_pit! : DUNGEON_THEMES.echo_rift!
  if (/熔|火|燼|血/.test(blob) || region === 'south') return /溫室|花|園/.test(blob) ? DUNGEON_THEMES.hell_greenhouse! : DUNGEON_THEMES.ember_rift!
  if (/森|樹|根|菇|藤/.test(blob) || region === 'forest') return DUNGEON_THEMES.verdant_hollow!
  if (/墓|棺|骨/.test(blob)) return DUNGEON_THEMES.whisper_crypt!
  return DUNGEON_THEMES.mist_abbey!
}


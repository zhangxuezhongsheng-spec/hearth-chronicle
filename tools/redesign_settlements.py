# -*- coding: utf-8 -*-
"""
埃隆迪亞大陸：全大陸 31 座聚落（81 個室外區塊）城鎮規劃與標誌建築重構引擎
- 保留晨光城 (dawnlight) 原樣不動，保留所有室內區塊 (indoor: true) 原樣不動。
- 徹底打破單調方塊與火車廂貼牆排屋，按世界書為每座城市量身設計獨特外輪廓
  （圓形聖城、半月海灣＋連續長棧橋、六角星堡＋穿城河流／熔岩護城河、不規則山城／峽谷、
   江南十字運河水鄉、大燁朱牆御街、海底琉璃圓穹、大漠綠洲彎湖、草原圓形斡魯朵、腐沼多島棧橋等）。
- 嚴格保證：建築互不重疊黏連、正門臨寬道、所有門／地標／跨區／宅地／特殊地圖入口 100% 連通。
"""
import json
import math
import os
from collections import deque

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MAPS_PATH = os.path.join(ROOT, 'data', 'world', 'maps.json')
LANDMARKS_PATH = os.path.join(ROOT, 'data', 'world', 'landmarks.json')
SPECIAL_MAPS_PATH = os.path.join(ROOT, 'data', 'world', 'special_maps.json')

# 新增到 maps.json legend 的 16 種高清自然地貌瓦片字元（均不與既有 legend 或 doors 衝突）
EXTRA_LEGEND = {
    '`': {'kind': 'grass', 'name': '青翠草坪'},
    "'": {'kind': 'sand', 'name': '大漠金沙'},
    '"': {'kind': 'snow', 'name': '北境積雪'},
    '_': {'kind': 'grave_ground', 'name': '墓園荒地'},
    ';': {'kind': 'ash_ground', 'name': '火山焦岩'},
    '-': {'kind': 'swamp_ground', 'name': '腐沼濕地'},
    '{': {'kind': 'snow_tree', 'name': '覆雪冷杉'},
    '}': {'kind': 'dead_tree', 'name': '枯木老樹'},
    '<': {'kind': 'lava_pool', 'name': '熾熱熔岩'},
    '>': {'kind': 'bog_mire', 'name': '腐沼泥潭'},
    '/': {'kind': 'obsidian_rock', 'name': '黑曜尖岩'},
    '|': {'kind': 'rock', 'name': '風蝕巨岩'},
    '(': {'kind': 'bush', 'name': '灌木花叢'},
    ')': {'kind': 'tombstone', 'name': '古舊墓碑'},
    '\\': {'kind': 'rot_stump', 'name': '腐朽樹樁'},
    '[': {'kind': 'battlement', 'name': '石砌城垛'},
}

WALKABLE_CHARS = set(['.', ',', ':', '+', 'r', 'E', '1', '2', '3', '4', 'P', 'q', '`', "'", '"', '_', ';', '-'])

# 31 座聚落的專屬建築規劃風格檔案（嚴格對齊世界書與 3D 世界輿圖）
CITY_SPECS = {
    'soriel': {
        'shape': 'circle', 'wall': '=', 'outer': '~', 'soft': '`', 'tree': '^', 'accent': 'O',
        'water': '~', 'roof_pal': ['gold', 'blue', 'red', 'brown'], 'landmark_roof': 'gold',
        'theme': 'holy_circle', 'house_names': ['聖環朝聖宿屋', '白石修院宅', '晨禱市民居', '河畔石砌民宅'],
    },
    'rhineburg': {
        'shape': 'star_fort', 'wall': '[', 'outer': '`', 'soft': '`', 'tree': '^', 'accent': 'O',
        'water': '~', 'river': 'v', 'roof_pal': ['red', 'slate', 'brown', 'blue'], 'landmark_roof': 'gold',
        'theme': 'imperial_river', 'house_names': ['帝國石砌邸宅', '騎士家眷石屋', '萊茵河畔商宅', '紅瓦市民居'],
    },
    'albena': {
        'shape': 'irregular_ridge', 'wall': '=', 'outer': '|', 'soft': '`', 'tree': '^', 'accent': 'O',
        'water': '~', 'roof_pal': ['red', 'brown', 'blue', 'green'], 'landmark_roof': 'gold',
        'theme': 'hill_terrace', 'house_names': ['丘陵階梯商屋', '七議聯邦民宅', '山腰酒坊屋', '石階旅商居'],
    },
    'rivervale': {
        'shape': 'river_valley', 'wall': '^', 'outer': '`', 'soft': '`', 'tree': '^', 'accent': 'W',
        'water': '~', 'river': 'diag', 'roof_pal': ['brown', 'red', 'green', 'blue'], 'landmark_roof': 'blue',
        'theme': 'open_river', 'house_names': ['河岸穀倉木屋', '石橋商旅屋', '綠蔭農商居', '河谷民宅'],
    },
    'coast_ferry': {
        'shape': 'crescent_e', 'wall': '^', 'outer': '`', 'soft': '`', 'tree': '^', 'accent': 'w',
        'water': '~', 'roof_pal': ['blue', 'red', 'brown'], 'landmark_roof': 'blue',
        'theme': 'harbor_east', 'house_names': ['渡口海風木屋', '水手石基宅', '漁民曬網屋', '海客歇腳屋'],
    },
    'ironforge': {
        'shape': 'irregular_ridge', 'wall': '#', 'outer': '"', 'soft': '"', 'tree': '{', 'accent': 'w',
        'water': '<', 'river': 'v', 'roof_pal': ['slate', 'brown', 'red', 'gold'], 'landmark_roof': 'gold',
        'theme': 'dwarf_lava', 'house_names': ['矮人鑿岩石屋', '黑鐵工匠坊', '雪峰礦工居', '熔爐家族石邸'],
    },
    'greyrock': {
        'shape': 'star_fort', 'wall': '[', 'outer': '"', 'soft': '"', 'tree': '{', 'accent': 'w',
        'water': '~', 'roof_pal': ['slate', 'brown', 'blue'], 'landmark_roof': 'slate',
        'theme': 'north_fort', 'house_names': ['花崗岩戍衛營', '關隘軍需石屋', '山口工匠舍', '北境石堡居'],
    },
    'windhammer': {
        'shape': 'open_camp', 'wall': '{', 'outer': '"', 'soft': '"', 'tree': '{', 'accent': 'w',
        'water': '~', 'roof_pal': ['brown', 'slate', 'red'], 'landmark_roof': 'brown',
        'theme': 'snow_village', 'house_names': ['風錘原木長屋', '雪坡獵戶屋', '高山牧民木舍', '暖爐山民居'],
    },
    'snowridge': {
        'shape': 'star_fort', 'wall': '[', 'outer': '"', 'soft': '"', 'tree': '{', 'accent': 'w',
        'water': '~', 'roof_pal': ['slate', 'brown', 'blue'], 'landmark_roof': 'red',
        'theme': 'snow_outpost', 'house_names': ['隘口雪橇驛舍', '毛皮商隊暖屋', '烽火守衛石房', '北境商旅棧'],
    },
    'bloodplume': {
        'shape': 'star_fort', 'wall': '/', 'outer': '<', 'soft': ';', 'tree': '}', 'accent': 'w',
        'water': '<', 'roof_pal': ['purple', 'red', 'slate', 'gold'], 'landmark_roof': 'purple',
        'theme': 'demon_star', 'house_names': ['黑曜魔裔宅邸', '赤焰紋章石屋', '血羽貴族閣樓', '焦岩城下民居'],
    },
    'moltenhold': {
        'shape': 'star_fort', 'wall': '[', 'outer': ';', 'soft': ';', 'tree': '/', 'accent': 'w',
        'water': '<', 'river': 'v', 'roof_pal': ['slate', 'red', 'brown'], 'landmark_roof': 'red',
        'theme': 'molten_fort', 'house_names': ['千爐魔鐵鑄坊', '機偶技師石舍', '黑鐵守軍營房', '熔橋工匠居'],
    },
    'shadow_vale': {
        'shape': 'canyon', 'wall': '/', 'outer': ';', 'soft': ';', 'tree': '}', 'accent': 'w',
        'water': '<', 'roof_pal': ['purple', 'slate', 'red'], 'landmark_roof': 'purple',
        'theme': 'shadow_canyon', 'house_names': ['暗影裂谷高屋', '幽谷秘商石宅', '黑石巷弄居', '夜霧旅人屋'],
    },
    'bone_hills': {
        'shape': 'star_fort', 'wall': '/', 'outer': ';', 'soft': ';', 'tree': '}', 'accent': 'w',
        'water': '<', 'roof_pal': ['slate', 'brown', 'red'], 'landmark_roof': 'red',
        'theme': 'bone_outpost', 'house_names': ['荒丘戰士營棚', '獸骨哨衛石屋', '前線軍械木坊', '焦土守備舍'],
    },
    'silent_tomb': {
        'shape': 'irregular_ridge', 'wall': '=', 'outer': '_', 'soft': '_', 'tree': '}', 'accent': ')',
        'water': '~', 'roof_pal': ['slate', 'purple', 'brown'], 'landmark_roof': 'purple',
        'theme': 'tomb_city', 'house_names': ['守墓人灰石屋', '寂靜長廊祈舍', '黑石燭火坊', '枯骨巷民宅'],
    },
    'rotmarsh': {
        'shape': 'marsh_isles', 'wall': '}', 'outer': '>', 'soft': '-', 'tree': '}', 'accent': '\\',
        'water': '>', 'roof_pal': ['brown', 'green', 'slate'], 'landmark_roof': 'green',
        'theme': 'swamp_village', 'house_names': ['腐沼吊腳木屋', '採藥茅棚居', '濕地蘆葦舍', '木棧漁獵屋'],
    },
    'ashport': {
        'shape': 'crescent_s', 'wall': '=', 'outer': ';', 'soft': ';', 'tree': '/', 'accent': 'w',
        'water': '~', 'roof_pal': ['slate', 'brown', 'red', 'blue'], 'landmark_roof': 'slate',
        'theme': 'ash_harbor', 'house_names': ['灰帆海商石屋', '火山港貨棧', '遠航水手旅屋', '黑礁岸邊居'],
    },
    'silvermoon': {
        'shape': 'circle', 'wall': '^', 'outer': '`', 'soft': '`', 'tree': '^', 'accent': 'O',
        'water': '~', 'roof_pal': ['green', 'gold', 'blue'], 'landmark_roof': 'gold',
        'theme': 'elf_circle', 'house_names': ['銀葉林蔭樹屋', '月光精靈雅舍', '古樹歌詠居', '白石花庭宅'],
    },
    'mosswhisper': {
        'shape': 'open_camp', 'wall': '^', 'outer': '`', 'soft': '`', 'tree': '^', 'accent': 'O',
        'water': '~', 'roof_pal': ['green', 'brown', 'gold'], 'landmark_roof': 'green',
        'theme': 'elf_village', 'house_names': ['苔語原木林屋', '樹靈草藥舍', '林間巡守小屋', '青苔石庭居'],
    },
    'windspeak': {
        'shape': 'open_camp', 'wall': '^', 'outer': '`', 'soft': '`', 'tree': '^', 'accent': 'O',
        'water': '~', 'roof_pal': ['green', 'blue', 'brown'], 'landmark_roof': 'blue',
        'theme': 'elf_outpost', 'house_names': ['風語巡林木屋', '林哨商旅驛舍', '星台守望居', '古木哨所房'],
    },
    'tidehaven': {
        'shape': 'crescent_se', 'wall': '=', 'outer': '`', 'soft': '`', 'tree': '^', 'accent': 'O',
        'water': '~', 'roof_pal': ['blue', 'red', 'brown', 'gold'], 'landmark_roof': 'blue',
        'theme': 'grand_harbor', 'house_names': ['七潮石基海景屋', '遠洋商會疊屋', '風痕水手木石居', '珊瑚磚海商別墅'],
    },
    'coral_bay': {
        'shape': 'crescent_s', 'wall': '^', 'outer': '`', 'soft': '`', 'tree': '^', 'accent': 'O',
        'water': '~', 'roof_pal': ['blue', 'red', 'green'], 'landmark_roof': 'blue',
        'theme': 'coral_harbor', 'house_names': ['珊瑚貝殼海屋', '採珠漁民木宅', '淺灣白石小屋', '海風補給站'],
    },
    'canglue': {
        'shape': 'circle', 'wall': '~', 'outer': '~', 'soft': ':', 'tree': 'O', 'accent': 'O',
        'water': '~', 'roof_pal': ['blue', 'green', 'gold', 'purple'], 'landmark_roof': 'gold',
        'theme': 'undersea_dome', 'house_names': ['玉璘珠貝水榭', '四時琉璃雅閣', '海月珊瑚亭屋', '潮音玉石居'],
    },
    'sandcastle': {
        'shape': 'open_camp', 'wall': '|', 'outer': "'", 'soft': "'", 'tree': '(', 'accent': 'w',
        'water': '~', 'roof_pal': ['brown', 'red', 'gold'], 'landmark_roof': 'gold',
        'theme': 'desert_camp', 'house_names': ['砂岩駝隊土屋', '帳環商旅涼棚', '荒野冒險者石舍', '風鈴泥磚屋'],
    },
    'sunscorch': {
        'shape': 'open_camp', 'wall': '|', 'outer': "'", 'soft': "'", 'tree': '(', 'accent': 'w',
        'water': '~', 'roof_pal': ['brown', 'red', 'gold'], 'landmark_roof': 'red',
        'theme': 'steppe_desert', 'house_names': ['赤鬃硬皮大帳', '部族勇士營帳', '荒原馴獸棚', '烈日商旅帳'],
    },
    'stilltide_oasis': {
        'shape': 'oasis_ring', 'wall': '|', 'outer': "'", 'soft': '`', 'tree': '^', 'accent': 'O',
        'water': '~', 'roof_pal': ['brown', 'green', 'blue', 'gold'], 'landmark_roof': 'blue',
        'theme': 'desert_oasis', 'house_names': ['綠洲棕櫚泥屋', '月尾部族涼舍', '清泉旅商客屋', '沙痕水畔屋'],
    },
    'longan': {
        'shape': 'canal_grid', 'wall': '=', 'outer': '`', 'soft': '`', 'tree': '^', 'accent': 'O',
        'water': '~', 'river': 'h', 'roof_pal': ['red', 'gold', 'slate', 'blue'], 'landmark_roof': 'gold',
        'theme': 'eastern_capital', 'house_names': ['大燁朱簷四合院', '御街雕樑畫棟坊', '龍安青瓦書香宅', '運河臨水茶樓'],
    },
    'pingjiang': {
        'shape': 'canal_grid', 'wall': '=', 'outer': '`', 'soft': '`', 'tree': '^', 'accent': 'O',
        'water': '~', 'river': 'cross', 'roof_pal': ['slate', 'blue', 'red', 'green'], 'landmark_roof': 'blue',
        'theme': 'water_town', 'house_names': ['水巷粉牆黛瓦宅', '萍江絲織臨河坊', '青石橋頭茶居', '竹影園林水閣'],
    },
    'quanzhou': {
        'shape': 'crescent_s', 'wall': '=', 'outer': '`', 'soft': '`', 'tree': '^', 'accent': 'w',
        'water': '~', 'roof_pal': ['red', 'blue', 'slate', 'gold'], 'landmark_roof': 'red',
        'theme': 'eastern_port', 'house_names': ['蕃坊紅磚騎樓', '市舶海商大宅', '珠船塢庫房', '炎華海客貨棧'],
    },
    'qingqiu': {
        'shape': 'open_camp', 'wall': '^', 'outer': '`', 'soft': '`', 'tree': '^', 'accent': 'O',
        'water': '~', 'roof_pal': ['red', 'brown', 'green', 'gold'], 'landmark_roof': 'red',
        'theme': 'fox_village', 'house_names': ['青丘飛簷木樓', '白樺山林狐宅', '楓下茶煙農舍', '古榆村社民居'],
    },
    'jinzhang': {
        'shape': 'circle', 'wall': 'y', 'outer': '`', 'soft': '`', 'tree': '^', 'accent': 'w',
        'water': '~', 'roof_pal': ['gold', 'brown', 'red'], 'landmark_roof': 'gold',
        'theme': 'steppe_orda', 'house_names': ['斡魯朵白氈圓帳', '媞丹千戶金飾帳', '草原工匠大帳', '牧馬貴族穹帳'],
    },
    'yinghe': {
        'shape': 'river_valley', 'wall': 'y', 'outer': '`', 'soft': '`', 'tree': '^', 'accent': 'w',
        'water': '~', 'river': 'diag', 'roof_pal': ['brown', 'red', 'gold', 'blue'], 'landmark_roof': 'gold',
        'theme': 'steppe_river', 'house_names': ['茶馬互市木棧', '鷹河氈帳貨棚', '海東馴鷹木屋', '邊貿商旅宿坊'],
    },
}

DOOR_ROOF_PREF = {
    'temple': 'gold', 'guild': 'gold', 'bank': 'slate', 'tavern': 'red', 'inn': 'blue',
    'shop': 'brown', 'smithy': 'slate', 'tailor': 'green', 'jeweler': 'purple',
    'magic': 'purple', 'brothel': 'purple', 'informant': 'slate', 'tattoo': 'green',
    'carver': 'red', 'apothecary': 'green', 'bakery': 'brown', 'butcher': 'red',
    'cobbler': 'brown', 'bathhouse': 'blue',
}

def det_hash(s: str) -> int:
    h = 2166136261
    for ch in s:
        h ^= ord(ch)
        h = (h * 16777619) & 0xffffffff
    return h


def choose_dimensions(loc_id: str, block: dict, spec: dict) -> tuple[int, int]:
    """為不同類型區塊挑選黃金尺寸，保證街道寬敞、建築舒展且有標誌性景觀空間。"""
    bid = block['id']
    n_doors = len(block.get('doors') or {})
    if block.get('zone') == 'palace':
        return 22, 16
    if block.get('zone') == 'noble':
        return 22, 16
    if bid in ('gate', 'pilgrim', 'docks', 'yujie', 'zhangshi', 'shuixiang', 'fanfang', 'avenue', 'market', 'naadam'):
        return (26, 18) if n_doors >= 6 else (24, 18)
    if n_doors >= 6:
        return 24, 18
    return 22, 16


def create_shaped_canvas(w: int, h: int, spec: dict, block: dict):
    """
    先依據城市獨特幾何輪廓建立非方塊畫布！
    回傳 (grid, interior_mask) 其中 interior_mask[y][x] 表示城市內部有效可規劃範圍。
    """
    shape = spec['shape']
    wall = spec['wall']
    outer = spec['outer']
    soft = spec['soft']
    water = spec['water']
    bid = block['id']
    is_palace = block.get('zone') == 'palace'

    grid = [[outer for _ in range(w)] for _ in range(h)]
    interior = [[False for _ in range(w)] for _ in range(h)]
    cx = (w - 1) / 2.0
    cy = (h - 1) / 2.0

    # 1) 依據外輪廓形狀雕刻城市內部區域
    for y in range(h):
        for x in range(w):
            dx = (x - cx) / (w * 0.48)
            dy = (y - cy) / (h * 0.48)
            r = math.hypot(dx, dy)

            if shape == 'circle':
                # 圓形環城／海底琉璃穹頂／古樹圓環／草原斡魯朵
                inside = r <= 0.90 and 1 <= x <= w - 2 and 1 <= y <= h - 2
                border = (0.90 < r <= 1.03) and 0 <= x <= w - 1 and 0 <= y <= h - 1
                if inside:
                    interior[y][x] = True
                    grid[y][x] = soft
                elif border:
                    grid[y][x] = wall
                else:
                    grid[y][x] = outer

            elif shape in ('crescent_se', 'crescent_s', 'crescent_e'):
                # 半月彎弧海灣港城（自然階梯弧形海岸線！）
                if shape == 'crescent_se':
                    # 東側與南側為彎弧深海灣
                    coast_y = h - 4 - int(round(max(0.0, (x - w * 0.35) / (w * 0.65)) ** 1.4 * 2.4))
                    coast_x = w - 4 - int(round(max(0.0, (y - h * 0.28) / (h * 0.72)) ** 1.4 * 2.2))
                    is_sea = (y >= coast_y) or (x >= coast_x) or (x + y >= w + h - 8)
                    is_nw_cut = (x + y <= 3)
                    if is_sea:
                        grid[y][x] = '~'
                    elif is_nw_cut:
                        grid[y][x] = outer
                    elif x == 0 or y == 0 or (x + y == 4):
                        grid[y][x] = wall
                    else:
                        interior[y][x] = True
                        grid[y][x] = soft
                elif shape == 'crescent_s':
                    # 南側半月彎弧海灣，兩側礁岩伸出成防波灣角
                    arch = math.sin(math.pi * x / max(1, w - 1))
                    coast_y = h - 3 - int(round(arch * 2.3))
                    is_sea = y >= coast_y
                    is_top_cut = (y == 0) or (x == 0 and y < 3) or (x == w - 1 and y < 3)
                    if is_sea:
                        grid[y][x] = '~'
                    elif is_top_cut or x == 0 or x == w - 1:
                        grid[y][x] = wall
                    else:
                        interior[y][x] = True
                        grid[y][x] = soft
                else:
                    # crescent_e：東側弧形海灣
                    arch = math.sin(math.pi * y / max(1, h - 1))
                    coast_x = w - 4 - int(round(arch * 1.8))
                    is_sea = x >= coast_x
                    if is_sea:
                        grid[y][x] = '~'
                    elif x == 0 or y == 0 or y == h - 1 or (x == 1 and (y <= 1 or y >= h - 2)):
                        grid[y][x] = wall
                    else:
                        interior[y][x] = True
                        grid[y][x] = soft

            elif shape == 'star_fort':
                # 六角／八角星形軍事稜堡（四角菱形切角＋角塔基座 '#' ＋護城河或雪原）
                corner = min(x + y, (w - 1 - x) + y, x + (h - 1 - y), (w - 1 - x) + (h - 1 - y))
                if corner <= 2:
                    grid[y][x] = outer
                elif corner == 3 or x == 1 or x == w - 2 or y == 1 or y == h - 2:
                    if x == 0 or x == w - 1 or y == 0 or y == h - 1:
                        grid[y][x] = outer
                    elif corner == 3:
                        grid[y][x] = '#'
                    else:
                        grid[y][x] = wall
                else:
                    interior[y][x] = True
                    grid[y][x] = soft

            elif shape == 'irregular_ridge':
                # 鋸齒梯田／山體鑿石不規則輪廓
                wobble = math.sin(x * 0.75 + 0.6) * 0.08 + math.cos(y * 0.85) * 0.08
                inside = (r + wobble) <= 0.96 and 2 <= x <= w - 3 and 2 <= y <= h - 3
                border = (0.96 < (r + wobble) <= 1.12) or (1 <= x <= w - 2 and 1 <= y <= h - 2 and not inside and (r + wobble) <= 1.14)
                if inside:
                    interior[y][x] = True
                    grid[y][x] = soft
                elif border and 0 < x < w - 1 and 0 < y < h - 1:
                    grid[y][x] = wall
                else:
                    grid[y][x] = outer

            elif shape == 'canyon':
                # 東西峭壁夾持的不規則狹長峽谷魔城
                left_wall = 2 + int(round((math.sin(y * 0.55) + 1) * 1.1))
                right_wall = w - 3 - int(round((math.cos(y * 0.5 + 0.8) + 1) * 1.1))
                if y == 0 or y == h - 1:
                    grid[y][x] = wall
                elif x < left_wall or x > right_wall:
                    grid[y][x] = outer
                elif x == left_wall or x == right_wall:
                    grid[y][x] = wall
                else:
                    interior[y][x] = True
                    grid[y][x] = soft

            elif shape == 'oasis_ring':
                # 大漠金沙無硬城牆，四周點綴風蝕巨岩，內部綠洲青草
                inside = r <= 0.96 and 1 <= x <= w - 2 and 1 <= y <= h - 2
                if inside:
                    interior[y][x] = True
                    grid[y][x] = "'" if r > 0.72 else soft
                else:
                    grid[y][x] = "'" if (x + y) % 3 != 0 else wall

            elif shape == 'marsh_isles':
                # 腐沼濕地多島吊腳村：四周泥潭與枯樹，內部由木棧橋連接多塊濕地小島
                inside = r <= 0.94 and 1 <= x <= w - 2 and 1 <= y <= h - 2
                if inside:
                    interior[y][x] = True
                    grid[y][x] = '-'
                else:
                    grid[y][x] = '>' if (x * 3 + y * 5) % 4 != 0 else '}'

            elif shape in ('river_valley', 'open_camp'):
                # 無厚石牆開放自然城鎮／村落
                wobble = math.sin(x * 0.6) * 0.06 + math.cos(y * 0.7) * 0.06
                inside = (r + wobble) <= 0.96 and 1 <= x <= w - 2 and 1 <= y <= h - 2
                if inside:
                    interior[y][x] = True
                    grid[y][x] = soft
                else:
                    grid[y][x] = outer if (x * 7 + y * 3) % 3 == 0 else wall

            else:
                # canal_grid：東方方正朱牆皇城／江南水鄉
                if x == 0 or x == w - 1 or y == 0 or y == h - 1:
                    grid[y][x] = outer if is_palace else wall
                elif is_palace and (x == 1 or x == w - 2 or y == 1 or y == h - 2):
                    grid[y][x] = wall
                else:
                    interior[y][x] = True
                    grid[y][x] = soft

    # 2) 刻畫城市標誌性水系／熔岩河／綠洲湖／沼澤潭
    mid_x = w // 2
    mid_y = h // 2
    river = spec.get('river')
    if not is_palace:
        if river == 'v':
            # 萊茵堡（萊茵河）／鐵爐堡（心火熔岩河）／熔火堡壘（岩漿河）南北穿城！
            rx = mid_x + 1 if bid != 'gate' else mid_x
            for y in range(h):
                shift = int(round(math.sin(y * 0.45) * 0.8))
                for dx in (0, 1):
                    px = rx + shift + dx
                    if 2 <= px <= w - 3:
                        grid[y][px] = water
        elif river == 'h':
            # 龍安府（龍安運河）東西橫穿街坊！
            ry = mid_y + 2
            for x in range(1, w - 1):
                if 2 <= ry <= h - 3:
                    grid[ry][x] = water
        elif river == 'cross':
            # 萍江府（江南水鄉十字運河網）
            for x in range(1, w - 1):
                grid[mid_y][x] = '~'
            for y in range(1, h - 1):
                grid[y][mid_x] = '~'
        elif river == 'diag':
            # 河谷鎮／鷹河榷場：蜿蜒清河斜穿鎮中！
            for x in range(w):
                ry = int(round(mid_y + math.sin(x * 0.28) * 1.8))
                for dy in (0, 1):
                    py = ry + dy
                    if 2 <= py <= h - 3:
                        grid[py][x] = '~'
        elif shape == 'oasis_ring':
            # 靜潮綠洲：正中彎月形碧藍綠洲泉湖！
            for y in range(mid_y - 2, mid_y + 3):
                for x in range(mid_x - 3, mid_x + 4):
                    if math.hypot((x - mid_x) / 3.2, (y - mid_y) / 2.1) <= 1.0:
                        grid[y][x] = '~'
        elif shape == 'marsh_isles':
            # 腐沼村：內部十字深泥潭把村子分成四座木屋小島，由連續木棧橋相連！
            for x in range(2, w - 2):
                grid[mid_y][x] = '>'
            for y in range(2, h - 2):
                grid[y][mid_x] = '>'
        elif spec['theme'] == 'elf_circle' and bid in ('market', 'noble'):
            # 銀月城：碧水靈溪環繞中心生命之泉！
            for y in range(mid_y - 2, mid_y + 3):
                for x in range(mid_x - 3, mid_x + 4):
                    d = math.hypot((x - mid_x) / 3.0, (y - mid_y) / 2.2)
                    if 0.65 <= d <= 1.05:
                        grid[y][x] = '~'
        elif spec['theme'] == 'undersea_dome' and bid in ('market', 'noble'):
            # 滄月闕：玉色環形水渠拱衛潮鏡台！
            for y in range(mid_y - 3, mid_y + 4):
                for x in range(mid_x - 4, mid_x + 5):
                    d = math.hypot((x - mid_x) / 4.2, (y - mid_y) / 2.9)
                    if 0.78 <= d <= 1.06:
                        grid[y][x] = '~'

    return grid, interior


def carve_roads_and_plazas(grid, interior, w: int, h: int, spec: dict, block: dict):
    """
    鋪設寬敞有層次的城鎮路網、標誌性中心花磚廣場、跨水拱橋與連續海港長棧橋！
    """
    mid_x = w // 2
    mid_y = h // 2
    shape = spec['shape']
    is_palace = block.get('zone') == 'palace'
    water_chars = {'~', '<', '>'}

    def lay(x: int, y: int, ch: str = '.'):
        if not (0 <= x < w and 0 <= y < h):
            return
        if grid[y][x] in water_chars:
            grid[y][x] = '+'
        else:
            grid[y][x] = ch

    if is_palace:
        # 莊嚴宮闕：寬闊紅毯中軸大道＋對稱前庭花磚廣場＋左右側廊
        for y in range(h - 2, 4, -1):
            lay(mid_x - 1, y, 'r')
            lay(mid_x, y, 'r')
            lay(mid_x - 2, y, ':')
            lay(mid_x + 1, y, ':')
        for y in range(mid_y - 1, mid_y + 3):
            for x in range(4, w - 4):
                if grid[y][x] not in ('r',):
                    lay(x, y, ':')
        # 側廊與花園裝飾（噴泉／火盆／樹）
        for x in (4, w - 5):
            for y in (mid_y - 2, mid_y + 3):
                if 2 <= y <= h - 3:
                    grid[y][x] = spec['accent']
        return mid_x, mid_y, set()

    # 1) 主十字幹道（2 格寬！逢水／熔岩／泥潭自動架設連續拱橋 +）
    # 計算可通行的安全範圍
    x_min, x_max = 2, w - 3
    y_min, y_max = 2, h - 3
    if shape == 'crescent_se':
        x_max = w - 6
        y_max = h - 6
    elif shape == 'crescent_s':
        y_max = h - 6
    elif shape == 'crescent_e':
        x_max = w - 6

    road_y = max(y_min + 2, min(y_max - 2, mid_y))
    road_x = max(x_min + 2, min(x_max - 2, mid_x))

    # 東西主大道（2 格寬）
    for x in range(1, w - 1):
        if shape in ('crescent_se', 'crescent_e') and x > x_max:
            continue
        if grid[road_y][x] in water_chars or interior[road_y][x]:
            lay(x, road_y, '.')
        if road_y - 1 >= 1 and (grid[road_y - 1][x] in water_chars or interior[road_y - 1][x]):
            lay(x, road_y - 1, '.')

    # 南北主大道（2 格寬）
    for y in range(1, h - 1):
        if shape in ('crescent_se', 'crescent_s') and y > y_max:
            continue
        if grid[y][road_x] in water_chars or interior[y][road_x]:
            lay(road_x, y, '.')
        if road_x - 1 >= 1 and (grid[y][road_x - 1] in water_chars or interior[y][road_x - 1]):
            lay(road_x - 1, y, '.')

    # 上下副街（讓前後排建築群都有清晰臨街大道，徹底杜絕貼牆火車廂！）
    upper_road = max(y_min + 2, road_y - 4)
    lower_road = min(y_max - 1, road_y + 4)
    for ry in (upper_road, lower_road):
        if abs(ry - road_y) >= 3:
            for x in range(x_min + 1, x_max):
                if interior[ry][x] or grid[ry][x] in water_chars:
                    lay(x, ry, ',' if spec['theme'] in ('hill_terrace', 'water_town', 'shadow_canyon') else '.')

    # 2) 中心標誌性花磚廣場（避開綠洲湖心與腐沼水心）
    if shape == 'oasis_ring':
        # 環湖林蔭步道！
        for y in range(mid_y - 3, mid_y + 4):
            for x in range(mid_x - 4, mid_x + 5):
                if 1 <= x <= w - 2 and 1 <= y <= h - 2 and grid[y][x] != '~':
                    d = math.hypot((x - mid_x) / 4.0, (y - mid_y) / 2.8)
                    if 0.85 <= d <= 1.25:
                        grid[y][x] = ':'
        # 湖邊點綴棕櫚綠樹
        for tx, ty in [(mid_x - 4, mid_y - 2), (mid_x + 4, mid_y - 2), (mid_x - 4, mid_y + 2), (mid_x + 4, mid_y + 2)]:
            if 1 <= tx <= w - 2 and 1 <= ty <= h - 2:
                grid[ty][tx] = '^'
    elif shape != 'marsh_isles':
        # 寬敞中心花磚廣場（3~5 格）＋標誌中心景觀（噴泉／篝火／敖包／玉盤）
        prx = 3 if block['id'] in ('market', 'naadam', 'yujie', 'sanctum', 'docks', 'pilgrim') else 2
        pry = 2
        for y in range(road_y - pry, road_y + pry + 1):
            for x in range(road_x - prx, road_x + prx + 1):
                if 2 <= x <= x_max - 1 and 2 <= y <= y_max - 1 and interior[y][x] and grid[y][x] not in water_chars:
                    grid[y][x] = ':'
        # 廣場正中標誌物（保留四周寬闊通行）
        if grid[road_y][road_x] == ':':
            if spec['theme'] in ('eastern_capital', 'imperial_river'):
                grid[road_y][road_x] = 'O'
                for y in range(road_y + 1, y_max + 1):
                    if grid[y][road_x] == '.':
                        grid[y][road_x] = 'r'
            elif spec['theme'] in ('steppe_orda', 'steppe_desert', 'desert_camp', 'dwarf_lava', 'demon_star', 'snow_outpost', 'bone_outpost'):
                grid[road_y][road_x] = 'w'
            elif spec['theme'] == 'tomb_city':
                grid[road_y][road_x] = ')'
            else:
                grid[road_y][road_x] = 'O'
        # 廣場四角點綴花叢／綠樹／火盆／市集攤位
        deco = 'q' if block['id'] in ('market', 'bazaar', 'chama', 'zhangshi', 'shibo', 'shifang', 'washe', 'yujie', 'naadam') else spec['tree']
        for sx, sy in [(-prx, -pry), (prx, -pry), (-prx, pry), (prx, pry)]:
            qx, qy = road_x + sx, road_y + sy
            if 2 <= qx <= x_max - 1 and 2 <= qy <= y_max - 1 and grid[qy][qx] == ':':
                grid[qy][qx] = deco

    # 3) 海港城：從彎弧海岸線連續向海面伸出 3 條不斷裂的長木棧橋（++++）＋岸邊燈塔與碼頭石道！
    pier_protected = set()
    if shape in ('crescent_se', 'crescent_s', 'crescent_e'):
        for y in range(2, h - 2):
            for x in range(2, w - 2):
                if grid[y][x] != '~' and interior[y][x]:
                    if any(0 <= x + dx < w and 0 <= y + dy < h and grid[y + dy][x + dx] == '~' for dx, dy in ((1, 0), (0, 1), (-1, 0), (0, -1))):
                        grid[y][x] = ':'
                        pier_protected.add((x, y))
        if shape in ('crescent_se', 'crescent_s'):
            for px in (max(4, road_x - 5), road_x, min(w - 6, road_x + 4)):
                if 3 <= px <= w - 4:
                    land_y = None
                    for y in range(h - 2, 2, -1):
                        if grid[y][px] != '~' and interior[y][px]:
                            land_y = y
                            break
                    if land_y is not None and land_y + 1 < h - 1 and grid[land_y + 1][px] == '~':
                        for y in range(min(road_y, land_y), max(road_y, land_y) + 1):
                            if grid[y][px] not in water_chars:
                                grid[y][px] = ':' if y >= land_y - 1 else '.'
                                pier_protected.add((px, y))
                        for dy in range(1, 4):
                            if land_y + dy < h - 1 and grid[land_y + dy][px] == '~':
                                grid[land_y + dy][px] = '+'
                                pier_protected.add((px, land_y + dy))
        if shape in ('crescent_se', 'crescent_e'):
            for py in (max(3, road_y - 3), min(h - 6, road_y + 1)):
                land_x = None
                for x in range(w - 2, 2, -1):
                    if grid[py][x] != '~' and interior[py][x]:
                        land_x = x
                        break
                if land_x is not None and land_x + 1 < w - 1 and grid[py][land_x + 1] == '~':
                    for x in range(min(road_x, land_x), max(road_x, land_x) + 1):
                        if grid[py][x] not in water_chars:
                            grid[py][x] = ':' if x >= land_x - 1 else '.'
                            pier_protected.add((x, py))
                    for dx in range(1, 4):
                        if land_x + dx < w - 1 and grid[py][land_x + dx] == '~':
                            grid[py][land_x + dx] = '+'
                            pier_protected.add((land_x + dx, py))

    # 4) 滄月闕海底圓穹：圓周四方聳立「礁光柱」發光柱！
    if spec['theme'] == 'undersea_dome':
        for bx, by in [(road_x - 6, road_y - 4), (road_x + 6, road_y - 4), (road_x - 6, road_y + 4), (road_x + 6, road_y + 4)]:
            if 2 <= bx <= w - 3 and 2 <= by <= h - 3 and interior[by][bx]:
                grid[by][bx] = 'O'

    return road_x, road_y, pier_protected


def can_place_bldg(grid, interior, occupied, cells, door_xy, w, h, allow_adj_door_front=True):
    """嚴格檢查多格連體建築：不重疊、不與其他建築四鄰黏連、不壓水／主幹道關鍵門、正門南側可通行。"""
    cset = set(cells)
    for bx, by in cells:
        if not (1 <= bx <= w - 2 and 1 <= by <= h - 2):
            return False
        if not interior[by][bx]:
            return False
        if (bx, by) in occupied:
            return False
        if grid[by][bx] in ('~', '<', '>', '+', 'E', '1', '2', '3', '4', 'O', 'w', 'r'):
            return False
        # 與其他不同建築四鄰保持 ≥ 1 格間距（絕不貼牆排成火車廂或重疊黏房！）
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            if (bx + dx, by + dy) in occupied and (bx + dx, by + dy) not in cset:
                return False
    if door_xy:
        dx, dy = door_xy
        if (dx, dy) not in cset:
            return False
        # 正門必須開在建築南面邊緣，且正前方 (dx, dy+1) 在城內且不是水／牆／其他建築
        if (dx, dy + 1) in cset:
            return False
        fy = dy + 1
        if not (1 <= fy <= h - 2 and interior[fy][dx]):
            return False
        if (dx, fy) in occupied:
            return False
        if grid[fy][dx] in ('~', '<', '>', '#', '=', '[', '/'):
            return False
    return True


def make_bldg_shapes(bw: int, bh: int, kind: str = 'rect'):
    """產生矩形、L 形或凸字形宏偉建築的相對格清單與正門相對位置。"""
    if kind == 'palace_t':
        # 5x3 凸字形宏偉宮殿／大教堂／大金帳！
        cells = [(1, 0), (2, 0), (3, 0), (0, 1), (1, 1), (2, 1), (3, 1), (4, 1), (0, 2), (1, 2), (2, 2), (3, 2), (4, 2)]
        return cells, (2, 2)
    if kind == 'grand_l':
        # 4x3 L 形豪華建築（酒館／大旅店／公會／議事廳）
        cells = [(0, 0), (1, 0), (2, 0), (0, 1), (1, 1), (2, 1), (3, 1), (0, 2), (1, 2), (2, 2), (3, 2)]
        return cells, (1, 2)
    cells = [(x, y) for y in range(bh) for x in range(bw)]
    return cells, (bw // 2, bh - 1)


def pick_roof(kind: str, spec: dict, idx: int) -> str:
    if kind in DOOR_ROOF_PREF:
        pref = DOOR_ROOF_PREF[kind]
        # 特殊地域微調（如精靈／炎華／草原）
        if spec['theme'] == 'elf_circle' and pref == 'red':
            return 'green'
        if spec['theme'] == 'steppe_orda' and pref in ('blue', 'purple'):
            return 'gold'
        return pref
    pal = spec['roof_pal']
    return pal[idx % len(pal)]


def place_gate_and_links(grid, interior, w: int, h: int, road_x: int, road_y: int, specials: list[str], spec: dict):
    """把城門 E 與跨區通道 1/2/3/4 安放在合理的城門／橋頭／邊界道路端點，並確保通往主大道。"""
    placed = {}
    water_chars = {'~', '<', '>'}

    def find_edge_spot(side: str):
        # side: 'S', 'N', 'W', 'E'
        if side == 'S':
            for y in range(h - 1, road_y, -1):
                if grid[y][road_x] not in water_chars and (interior[y][road_x] or grid[y][road_x] in (spec['wall'], '.', ':', ',')):
                    # 如果再往南就是海，退到西邊
                    if y < h - 1 and grid[y + 1][road_x] == '~':
                        return None
                    return (road_x, y)
        elif side == 'N':
            for y in range(0, road_y):
                if grid[y][road_x] not in water_chars and (interior[y][road_x] or grid[y][road_x] in (spec['wall'], '.', ':', ',')):
                    return (road_x, y)
        elif side == 'W':
            for x in range(0, road_x):
                if grid[road_y][x] not in water_chars and (interior[road_y][x] or grid[road_y][x] in (spec['wall'], '.', ':', ',')):
                    return (x, road_y)
        elif side == 'E':
            for x in range(w - 1, road_x, -1):
                if grid[road_y][x] not in water_chars and (interior[road_y][x] or grid[road_y][x] in (spec['wall'], '.', ':', ',')):
                    if x < w - 1 and grid[road_y][x + 1] == '~':
                        return None
                    return (x, road_y)
        return None

    def connect_to_hub(tx: int, ty: int):
        # 沿直線把邊緣門接到中心大道
        cx, cy = tx, ty
        while cx != road_x:
            cx += 1 if road_x > cx else -1
            if grid[cy][cx] in water_chars:
                grid[cy][cx] = '+'
            elif grid[cy][cx] not in ('E', '1', '2', '3', '4', 'r', ':', 'O', 'w'):
                grid[cy][cx] = '.'
        while cy != road_y:
            cy += 1 if road_y > cy else -1
            if grid[cy][cx] in water_chars:
                grid[cy][cx] = '+'
            elif grid[cy][cx] not in ('E', '1', '2', '3', '4', 'r', ':', 'O', 'w'):
                grid[cy][cx] = '.'

    # 決定每個門的優先方位（海港南／東臨海時自動讓出給陸路側！）
    shape = spec['shape']
    if shape == 'crescent_se':
        pref_sides = {'E': ['W', 'N'], '1': ['N', 'W'], '2': ['W', 'N'], '3': ['N', 'W'], '4': ['N', 'W']}
    elif shape == 'crescent_s':
        pref_sides = {'E': ['N', 'W', 'E'], '1': ['E', 'W', 'N'], '2': ['W', 'E', 'N'], '3': ['N', 'E'], '4': ['N', 'W']}
    elif shape == 'crescent_e':
        pref_sides = {'E': ['W', 'S', 'N'], '1': ['N', 'S', 'W'], '2': ['S', 'N', 'W'], '3': ['N', 'W'], '4': ['S', 'W']}
    else:
        pref_sides = {'E': ['S', 'W', 'N'], '1': ['E', 'N', 'W'], '2': ['W', 'N', 'E'], '3': ['N', 'E', 'W'], '4': ['N', 'S', 'E']}

    used_coords = set()
    for ch in ['E', '1', '2', '3', '4']:
        if ch not in specials:
            continue
        pos = None
        for side in pref_sides[ch]:
            cand = find_edge_spot(side)
            if cand and cand not in used_coords:
                pos = cand
                break
        if not pos:
            # 備選：同一邊緣錯開 3 格
            for side in pref_sides[ch]:
                cand = find_edge_spot(side)
                if cand:
                    for off in (-3, 3, -5, 5):
                        nx = cand[0] + (off if side in ('N', 'S') else 0)
                        ny = cand[1] + (off if side in ('W', 'E') else 0)
                        if 1 <= nx <= w - 2 and 1 <= ny <= h - 2 and (nx, ny) not in used_coords and grid[ny][nx] not in water_chars:
                            pos = (nx, ny)
                            break
                if pos:
                    break
        if not pos:
            # 最後兜底：在主大道端點找空位
            for y in range(2, h - 2):
                for x in range(2, w - 2):
                    if interior[y][x] and (x, y) not in used_coords and grid[y][x] in ('.', ':'):
                        pos = (x, y)
                        break
                if pos:
                    break
        tx, ty = pos
        used_coords.add(pos)
        placed[ch] = pos
        grid[ty][tx] = ch
        connect_to_hub(tx, ty)
        # 確保門內側至少一格乾淨通行
        for dx, dy in ((0, -1), (0, 1), (1, 0), (-1, 0)):
            nx, ny = tx + dx, ty + dy
            if 1 <= nx <= w - 2 and 1 <= ny <= h - 2 and interior[ny][nx] and grid[ny][nx] in (spec['wall'], '#', '[', '/'):
                grid[ny][nx] = '.'
    return placed


def bfs_reachable(grid, start, w, h, extra_walk=None):
    walk = set(WALKABLE_CHARS)
    if extra_walk:
        walk |= set(extra_walk)
    q = deque([start])
    seen = {start}
    while q:
        x, y = q.popleft()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < w and 0 <= ny < h and (nx, ny) not in seen and grid[ny][nx] in walk:
                seen.add((nx, ny))
                q.append((nx, ny))
    return seen


def repair_full_walkability(block: dict, legend: dict, protected_targets=None, required_points=None):
    """Connect every engine-walkable cell, carving only through non-building cells."""
    rows = [list(row) for row in block['grid']]
    h, w = len(rows), len(rows[0])
    doors = set((block.get('doors') or {}).keys())
    building_blocked = set()
    for bd in block.get('buildings', []):
        cells = bd.get('cells')
        if cells is None:
            cells = [[x + bd.get('x', 0), y + bd.get('y', 0)] for y in range(bd.get('h', 0)) for x in range(bd.get('w', 0))]
        d = bd.get('door')
        for x, y in cells:
            if not d or [x, y] != [d['x'], d['y']]:
                building_blocked.add((x, y))
    special_targets = list(protected_targets or ())
    required_points = set(required_points or ())
    protected_targets = {(target['x'], target['y']) for target in special_targets if 'x' in target and 'y' in target}

    def walkable(x, y):
        ch = rows[y][x]
        if ch.isdigit() or ch in doors:
            return True
        kind = legend.get(ch, {}).get('kind', 'wall')
        return kind not in {'wall', 'water', 'manor', 'rampart', 'tree', 'fountain', 'house', 'bldg', 'well', 'cart', 'fence', 'crate', 'plant', 'board', 'counter', 'table', 'barrel', 'fireplace', 'shelf', 'nightstand', 'bush', 'rock', 'snow_tree', 'tombstone', 'dead_tree', 'battlement', 'obsidian_rock', 'rot_stump', 'lava_pool', 'bog_mire'}

    walk = {(x, y) for y in range(h) for x in range(w) if walkable(x, y) and (x, y) not in building_blocked}
    starts = [(x, y) for x, y in walk if rows[y][x] == 'E']
    if not starts:
        starts = [(x, y) for x, y in walk if rows[y][x].isdigit()]
    if not starts and walk:
        starts = [min(walk, key=lambda p: (p[1], p[0]))]
    if not starts:
        raise ValueError(f"{block.get('id')}: no walkable start")
    start = starts[0]
    protected_targets -= walk

    def flood(seeds):
        q = deque(seeds); seen = set(seeds)
        while q:
            x, y = q.popleft()
            for nx, ny in ((x+1,y),(x-1,y),(x,y+1),(x,y-1)):
                if 0 <= nx < w and 0 <= ny < h and (nx, ny) not in seen and (nx, ny) in walk:
                    seen.add((nx, ny)); q.append((nx, ny))
        return seen

    connected = flood({start})
    repair_tiles = set()
    # Join nearest unconnected walkable island by a shortest corridor through empty terrain.
    # Building footprints and special-map target cells are immutable obstacles.
    while connected != walk:
        q = deque(sorted(connected, key=lambda p: (p[1], p[0])))
        prev = {p: None for p in connected}
        found = None
        while q and found is None:
            x, y = q.popleft()
            for nx, ny in ((x+1,y),(x-1,y),(x,y+1),(x,y-1)):
                p = (nx, ny)
                if not (0 <= nx < w and 0 <= ny < h) or p in prev or p in building_blocked:
                    continue
                prev[p] = (x, y)
                if p in walk and p not in connected:
                    found = p; break
                q.append(p)
        if found is None:
            orphaned = walk - connected
            critical = orphaned & required_points
            if critical:
                raise ValueError(f"{block.get('id')}: critical walkable targets trapped by buildings {sorted(critical)}")
            # These floor cells are physically sealed by immutable building footprints;
            # convert only non-target dead pockets to blocking courtyard greenery.
            for x, y in orphaned:
                rows[y][x] = '^'
            walk -= orphaned
            connected = flood(connected)
            continue
        path = []
        p = found
        while p is not None and p not in connected:
            path.append(p); p = prev[p]
        for x, y in path:
            if (x, y) in walk:
                continue
            rows[y][x] = '+' if rows[y][x] in ('~', '<', '>') else '.'
            walk.add((x, y))
            repair_tiles.add((x, y))
            limit = max(8, int(w * h * 0.18))
            if len(repair_tiles) > limit:
                raise ValueError(f"{block.get('id')}: connectivity repair needs {len(repair_tiles)} tiles (limit {limit})")
        connected = flood(connected)
    # If a corridor crossed a special-map wall/water target, relocate that endpoint to
    # the nearest intact boundary cell adjacent to the now-connected network.
    for target in special_targets:
        tx, ty = target.get('x'), target.get('y')
        if tx is None or ty is None:
            continue
        adjacent = any((tx+dx, ty+dy) in connected for dx, dy in ((1,0),(-1,0),(0,1),(0,-1)))
        if 0 <= tx < w and 0 <= ty < h and rows[ty][tx] in ('#', '~') and adjacent:
            continue
        candidates = []
        for y in range(h):
            for x in range(w):
                if rows[y][x] in ('#', '~') and (x, y) not in building_blocked and any((x+dx,y+dy) in connected for dx,dy in ((1,0),(-1,0),(0,1),(0,-1))):
                    candidates.append((abs(x-tx)+abs(y-ty), y, x))
        if not candidates:
            raise ValueError(f"{block.get('id')}: no valid special-map endpoint after connectivity repair")
        _, ny, nx = min(candidates)
        target['x'], target['y'] = nx, ny
    if repair_tiles:
        print(f"  connectivity: {block.get('id')} repaired {len(repair_tiles)} corridor tiles")
    block['grid'] = [''.join(row) for row in rows]


def redesign_block(loc_id: str, block: dict, spec: dict, block_landmarks: list, block_sm_conns: list):
    """重構單個室外區塊，產出全新精美的 grid、buildings、lots，並回傳地標與特殊地圖新座標。"""
    w, h = choose_dimensions(loc_id, block, spec)
    grid, interior = create_shaped_canvas(w, h, spec, block)
    road_x, road_y, pier_protected = carve_roads_and_plazas(grid, interior, w, h, spec, block)

    # 收集原本區塊內的所有功能字元（門、跨區通道、馬廄、宅地、寶箱等）
    old_grid = block['grid']
    old_chars = set(''.join(old_grid))
    doors = block.get('doors') or {}
    special_gates = [c for c in ['E', '1', '2', '3', '4'] if c in old_chars]
    has_manor = 'H' in old_chars
    has_stable = 'P' in old_chars
    has_board = ']' in old_chars
    chest_count = min(2, ''.join(old_grid).count('$'))

    gate_positions = place_gate_and_links(grid, interior, w, h, road_x, road_y, special_gates, spec)
    # Soriel's ferry marker must not be the nearest district link to the south gate.
    if loc_id == 'soriel' and block['id'] == 'pilgrim' and all(k in gate_positions for k in ('E', '1', '3')):
        ex, ey = gate_positions['E']; p1 = gate_positions['1']; p3 = gate_positions['3']
        if abs(ex-p3[0])+abs(ey-p3[1]) <= abs(ex-p1[0])+abs(ey-p1[1]):
            grid[p1[1]][p1[0]], grid[p3[1]][p3[0]] = '3', '1'
            gate_positions['1'], gate_positions['3'] = p3, p1

    occupied = set(pier_protected)
    buildings = []
    # 保護主門、中心景觀與橋面不被建築蓋住
    for gx, gy in gate_positions.values():
        occupied.add((gx, gy))
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            if 0 <= gx + dx < w and 0 <= gy + dy < h:
                occupied.add((gx + dx, gy + dy))

    # 把既有主建築清單排優（大建築優先佔據顯眼好地段！）
    door_items = []
    priority_order = {'temple': 0, 'guild': 1, 'tavern': 2, 'inn': 3, 'shop': 4, 'smithy': 5, 'brothel': 6, 'magic': 7, 'jeweler': 8, 'tailor': 9, 'carver': 10, 'tattoo': 11, 'informant': 12}
    for ch, dinfo in doors.items():
        if ch in old_chars:
            door_items.append((priority_order.get(dinfo.get('kind', ''), 20), ch, dinfo))
    door_items.sort(key=lambda t: (t[0], t[1]))

    is_palace = block.get('zone') == 'palace'
    is_noble = block.get('zone') == 'noble'

    # 找候選點：優先貼近路網北側（建築坐北朝南，正門開向大街，最有視覺儀式感！）
    def find_placement(rel_cells, rel_door, prefer_north=False, prefer_center=False):
        cands = []
        for y in range(1, h - 2):
            for x in range(1, w - 2):
                abs_cells = [(x + rx, y + ry) for rx, ry in rel_cells]
                abs_door = (x + rel_door[0], y + rel_door[1]) if rel_door else None
                if not can_place_bldg(grid, interior, occupied, abs_cells, abs_door, w, h):
                    continue
                # 評分：正門正前方是主大道或花磚廣場加高分；靠近預期方位加分
                score = 0.0
                if abs_door:
                    fx, fy = abs_door[0], abs_door[1] + 1
                    fch = grid[fy][fx]
                    if fch == ':':
                        score += 24
                    elif fch == '.':
                        score += 18
                    elif fch == ',':
                        score += 12
                    elif fch == 'r':
                        score += 22
                    # 門前不要剛好對著中心噴泉
                    if fch in ('O', 'w', '^', '{', '}'):
                        score -= 30
                dist_c = math.hypot(x - road_x, y - road_y)
                if prefer_center:
                    score -= dist_c * 2.2
                elif prefer_north:
                    score -= abs(x - road_x) * 1.4 + y * 1.8
                else:
                    # 均勻分散在四個象限，不扎堆
                    score -= abs(dist_c - 6.0) * 1.2
                # 微小確定性擾動避免死板對稱
                score += (det_hash(f"{loc_id}_{block['id']}_{x}_{y}") % 100) * 0.015
                cands.append((score, abs_cells, abs_door))
        if not cands:
            return None
        cands.sort(key=lambda t: t[0], reverse=True)
        return cands[0][1], cands[0][2]

    def commit_bldg(bid_str: str, name: str, roof: str, abs_cells, abs_door, door_ch=None):
        for bx, by in abs_cells:
            occupied.add((bx, by))
            if not abs_door or (bx, by) != abs_door:
                grid[by][bx] = '.'
        if abs_door and door_ch:
            grid[abs_door[1]][abs_door[0]] = door_ch
            # 確保正門前方是整潔道路並能連回主道
            fx, fy = abs_door[0], abs_door[1] + 1
            if grid[fy][fx] not in (':', '.', ',', 'r', '+'):
                grid[fy][fx] = '.'
            # 連一條短小路接到最近的主道
            cx, cy = fx, fy
            step = 0
            while grid[cy][cx] not in (':', 'r') and cy != road_y and cx != road_x and step < 8:
                step += 1
                if abs(cy - road_y) > 0:
                    ny = cy + (1 if road_y > cy else -1)
                    if (cx, ny) not in occupied and grid[ny][cx] not in ('~', '<', '>', '#', '=', '[', '/'):
                        cy = ny
                        if grid[cy][cx] not in ('.', ':', ',', 'r', '+', 'E', '1', '2', '3', '4') and grid[cy][cx] not in doors:
                            grid[cy][cx] = '.'
                        continue
                if abs(cx - road_x) > 0:
                    nx = cx + (1 if road_x > cx else -1)
                    if (nx, cy) not in occupied and grid[cy][nx] not in ('~', '<', '>', '#', '=', '[', '/'):
                        cx = nx
                        if grid[cy][cx] not in ('.', ':', ',', 'r', '+', 'E', '1', '2', '3', '4') and grid[cy][cx] not in doors:
                            grid[cy][cx] = '.'
                        continue
                break

        bobj = {'id': bid_str, 'name': name, 'roof': roof, 'cells': [[bx, by] for bx, by in abs_cells]}
        if abs_door:
            bobj['door'] = {'x': abs_door[0], 'y': abs_door[1]}
        buildings.append(bobj)

    # 1) 宮殿區塊：放一座宏偉 5×3 凸字形王宮主殿／金帳／宣德樓，再配對稱側殿！
    if is_palace:
        palace_titles = {
            'rhineburg': '帝國議會主殿', 'ironforge': '矮人王座石殿', 'bloodplume': '赤焰王座大殿',
            'silvermoon': '月影聖樹王殿', 'tidehaven': '七潮議會巨廳', 'canglue': '玉璘四時主殿',
            'longan': '大燁宣德正殿', 'jinzhang': '天可汗大金帳（斡魯朵）',
        }
        pname = palace_titles.get(loc_id, '王城正殿')
        rc, rd = make_bldg_shapes(5, 3, 'palace_t')
        # 居中偏北放置正殿
        ox = road_x - 2
        oy = 2
        abs_c = [(ox + rx, oy + ry) for rx, ry in rc]
        for bx, by in abs_c:
            if 1 <= bx <= w - 2 and 1 <= by <= h - 2:
                occupied.add((bx, by))
                grid[by][bx] = '.'
        buildings.append({'id': f'b_{block["id"]}_main', 'name': pname, 'roof': spec['landmark_roof'], 'cells': [[bx, by] for bx, by in abs_c]})
        # 左右對稱配殿（3×2）
        for side_i, sx in enumerate([3, w - 6]):
            sc, _ = make_bldg_shapes(3, 2, 'rect')
            res = find_placement(sc, None, prefer_north=True)
            if res:
                commit_bldg(f'b_{block["id"]}_wing_{side_i}', '王廷偏殿', spec['roof_pal'][side_i % len(spec['roof_pal'])], res[0], None)

    # 2) 放置所有功能建築（帶室內門）—— 大型設施做 L 形 / 3×3 / 3×2 精雕連體建築！
    for idx, (_, ch, dinfo) in enumerate(door_items):
        kind = dinfo.get('kind', 'shop')
        bname = dinfo.get('label') or kind
        roof = pick_roof(kind, spec, idx)
        # 按重要度嘗試建築尺幅（從大到小降級保證必能放下！）
        if kind in ('temple', 'guild'):
            try_shapes = [('palace_t', 5, 3), ('grand_l', 4, 3), ('rect', 3, 2), ('rect', 2, 2)]
        elif kind in ('tavern', 'inn', 'brothel'):
            try_shapes = [('grand_l', 4, 3), ('rect', 3, 2), ('rect', 2, 2)]
        else:
            try_shapes = [('rect', 3, 2), ('rect', 2, 2)]
        placed_ok = False
        for sk, sw, sh in try_shapes:
            rc, rd = make_bldg_shapes(sw, sh, sk)
            res = find_placement(rc, rd, prefer_north=(kind in ('temple', 'guild')), prefer_center=(kind in ('tavern', 'inn')))
            if res:
                commit_bldg(f'b_{block["id"]}_{ch}', bname, roof, res[0], res[1], door_ch=ch)
                placed_ok = True
                break
        if not placed_ok:
            # 最後兜底：找任一可達道路旁建 2×2 或 1 格門
            for y in range(2, h - 3):
                for x in range(2, w - 3):
                    if interior[y][x] and (x, y) not in occupied and grid[y][x] in ('.', ',', ':', spec['soft']) and interior[y + 1][x] and grid[y + 1][x] not in ('~', '<', '>'):
                        commit_bldg(f'b_{block["id"]}_{ch}', bname, roof, [(x, y)], (x, y), door_ch=ch)
                        placed_ok = True
                        break
                if placed_ok:
                    break

    # 3) 放置貴族大宅 / 宅地 H（連體豪宅）
    if has_manor:
        mname = spec['house_names'][0]
        mroof = spec['roof_pal'][0]
        for sk, sw, sh in [('grand_l', 4, 3), ('rect', 3, 2), ('rect', 2, 2)]:
            rc, rd = make_bldg_shapes(sw, sh, sk)
            res = find_placement(rc, rd, prefer_north=is_noble)
            if res:
                commit_bldg(f'b_{block["id"]}_manor', mname, mroof, res[0], res[1], door_ch='H')
                break

    # 4) 放置特色城鎮風貌建築與可購民宅（顯式規劃 lots，絕不擺在大馬路中央！）
    new_lots = []
    target_dec = 5 if is_noble else (2 if is_palace else 8)
    for d_i in range(target_dec):
        hname = spec['house_names'][(d_i + 1) % len(spec['house_names'])]
        hroof = spec['roof_pal'][(d_i + 1) % len(spec['roof_pal'])]
        sw, sh = (3, 2) if d_i % 2 == 0 else (2, 2)
        rc, rd = make_bldg_shapes(sw, sh, 'rect')
        res = find_placement(rc, rd)
        if not res and sw == 3:
            rc, rd = make_bldg_shapes(2, 2, 'rect')
            res = find_placement(rc, rd)
        if res:
            abs_c, abs_d = res
            commit_bldg(f'b_{block["id"]}_house_{d_i}', hname, hroof, abs_c, None)
            # 臨街民宅登記為候選待售民宅正門（稍後依 homes.json 精準配額裁剪）
            if not is_palace and len(new_lots) < 4 and abs_d:
                sx, sy = abs_d[0], abs_d[1] + 1
                if 1 <= sy <= h - 2 and grid[sy][sx] in ('.', ',', ':'):
                    grid[abs_d[1]][abs_d[0]] = '.'
                    new_lots.append({'x': abs_d[0], 'y': abs_d[1], 'street': {'x': sx, 'y': sy}, '_bldg_id': f'b_{block["id"]}_house_{d_i}'})

    # 5) 計算從入口出發的完整連通域，確保後面放的馬廄、地標、寶箱、特殊入口全部 100% 可達！
    door_chars_set = set(doors.keys()) | {'H'}
    start_pt = next(iter(gate_positions.values()), (road_x, road_y))
    reach = bfs_reachable(grid, start_pt, w, h, extra_walk=door_chars_set)

    # 若有任一門或跨區點尚未連通，自動用道路「.」或拱橋「+」修路打通！
    must_reach = list(gate_positions.values())
    for b in buildings:
        if 'door' in b:
            must_reach.append((b['door']['x'], b['door']['y']))
    for tx, ty in must_reach:
        if (tx, ty) in reach:
            continue
        # 找最近的可達點並開路連接
        best = min(reach, key=lambda p: abs(p[0] - tx) + abs(p[1] - ty))
        cx, cy = tx, ty
        while (cx, cy) != best:
            if cx != best[0]:
                cx += 1 if best[0] > cx else -1
            elif cy != best[1]:
                cy += 1 if best[1] > cy else -1
            if (cx, cy) in occupied and grid[cy][cx] not in door_chars_set:
                continue
            if grid[cy][cx] in ('~', '<', '>'):
                grid[cy][cx] = '+'
            elif grid[cy][cx] not in ('E', '1', '2', '3', '4', 'r', ':', 'O', 'w') and grid[cy][cx] not in door_chars_set:
                grid[cy][cx] = '.'
        reach = bfs_reachable(grid, start_pt, w, h, extra_walk=door_chars_set)

    # 6) 放置馬廄 P、委託告示板 ]、景觀細節（行道樹、盆栽、貨車、木箱、水井、路燈火盆、寶箱）
    def pick_walkable_spot(prefer_near=None, avoid=set()):
        cands = []
        for x, y in reach:
            if (x, y) in avoid or (x, y) in occupied:
                continue
            if grid[y][x] not in ('.', ',', ':', spec['soft']):
                continue
            # 至少 3 個鄰格可通行，避免把小巷堵死！
            n_open = sum(1 for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)) if (x + dx, y + dy) in reach)
            if n_open < 3:
                continue
            sc = 0
            if prefer_near:
                sc -= math.hypot(x - prefer_near[0], y - prefer_near[1])
            sc += (det_hash(f"{loc_id}_{block['id']}_sp_{x}_{y}") % 50) * 0.02
            cands.append((sc, (x, y)))
        if not cands:
            return None
        cands.sort(key=lambda t: t[0], reverse=True)
        return cands[0][1]

    reserved = set(gate_positions.values())
    for b in buildings:
        if 'door' in b:
            reserved.add((b['door']['x'], b['door']['y']))
            reserved.add((b['door']['x'], b['door']['y'] + 1))

    if has_stable:
        sp = pick_walkable_spot(prefer_near=gate_positions.get('E', (road_x, road_y)), avoid=reserved)
        if sp:
            grid[sp[1]][sp[0]] = 'P'
            reserved.add(sp)

    if has_board:
        bp = pick_walkable_spot(prefer_near=(road_x, road_y), avoid=reserved)
        if bp:
            grid[bp[1]][bp[0]] = ']'
            reserved.add(bp)

    # 7) 精準安置每個地標（landmarks.json）：必須落在可達的 '.' 道路上，靠近中心廣場／標誌性位置！
    updated_landmarks = {}
    for lm in block_landmarks:
        # 嚴格滿足 landmarks.spec.ts: grid[y][x] == '.' 且同區不重複且可達
        lm_cands = []
        for x, y in reach:
            if (x, y) in reserved or (x, y) in occupied:
                continue
            if grid[y][x] in ('.', ':', ',', spec['soft']):
                # 距離中心廣場越近越有儀式感
                d = math.hypot(x - road_x, y - road_y)
                lm_cands.append((d, (x, y)))
        lm_cands.sort(key=lambda t: t[0])
        chosen = lm_cands[0][1]
        grid[chosen[1]][chosen[0]] = '.'
        reserved.add(chosen)
        updated_landmarks[lm['id']] = {'x': chosen[0], 'y': chosen[1]}

    # 8) 精準安置所有特殊地圖連入本區塊的入口點（specialMaps.ts 要求該格為 wall '#' 或 water '~'，且四鄰有可達格！）
    updated_sm = {}
    for sm_key in block_sm_conns:
        sm_pos = None
        # 優先找邊界上緊鄰可達道路的城牆／岩壁／水邊
        for y in range(1, h - 1):
            for x in range(1, w - 1):
                if (x, y) in reserved or (x, y) in occupied:
                    continue
                if grid[y][x] in ('#', '~'):
                    if any((x + dx, y + dy) in reach for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                        sm_pos = (x, y)
                        break
            if sm_pos:
                break
        if not sm_pos:
            # 找不到現成 '#' 時，把城牆／邊緣可鄰接處一格改為 '#'（保持整體美觀）
            for y in range(1, h - 1):
                for x in range(1, w - 1):
                    if (x, y) in reserved or (x, y) in occupied:
                        continue
                    if grid[y][x] in (spec['wall'], '=', '[', '/', '|', '^', '{', '}'):
                        if any((x + dx, y + dy) in reach for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                            grid[y][x] = '#'
                            sm_pos = (x, y)
                            break
                if sm_pos:
                    break
        if sm_pos:
            reserved.add(sm_pos)
            updated_sm[sm_key] = {'x': sm_pos[0], 'y': sm_pos[1]}

    # 9) 精緻城鎮環境小品點綴（行道樹、盆栽、水井、貨箱、木桶、貨車、寶箱），絕不阻斷任何通道！
    # 先保護所有可達連通，每放一個不可通行裝飾前確認不破壞關鍵點連通
    if spec['theme'] in ('grand_harbor', 'eastern_port', 'harbor_east', 'ash_harbor', 'coral_harbor'):
        deco_pool = ['L', 'b', 'p', 'W', 'V', '^', 'q']
    elif spec['theme'] in ('dwarf_lava', 'molten_fort', 'demon_star'):
        deco_pool = ['w', 'L', 'b', 'V', 'p']
    elif spec['theme'] in ('tomb_city',):
        deco_pool = [')', '}', 'w', 'p']
    elif spec['theme'] in ('elf_circle', 'elf_village', 'elf_outpost', 'fox_village'):
        deco_pool = ['^', '(', 'p', 'W', 'O']
    elif spec['theme'] in ('desert_camp', 'desert_oasis', 'steppe_desert'):
        deco_pool = ['V', 'L', 'b', 'w', '(', 'W']
    elif spec['theme'] in ('steppe_orda', 'steppe_river'):
        deco_pool = ['w', 'y', 'V', 'L', 'b', '^']
    elif spec['theme'] in ('swamp_village',):
        deco_pool = ['\\', '}', 'b', 'L', 'W']
    else:
        deco_pool = ['^', 'p', 'W', 'V', 'L', 'b', 'y']

    # 在開闊草地／沙地／雪地空餘角落放置小品與林木，讓整個城鎮生機勃勃
    placed_deco = 0
    for y in range(2, h - 2):
        for x in range(2, w - 2):
            if placed_deco >= 14:
                break
            if (x, y) in reserved or (x, y) in occupied:
                continue
            if grid[y][x] != spec['soft']:
                continue
            # 遠離主要通道至少留空間，或者靠建築側邊放置盆栽／樹
            hval = det_hash(f"{loc_id}_{block['id']}_dc_{x}_{y}")
            if hval % 7 != 0:
                continue
            adj_open = sum(1 for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)) if 0 <= x + dx < w and 0 <= y + dy < h and grid[y + dy][x + dx] in WALKABLE_CHARS)
            if adj_open < 3:
                continue
            ch = deco_pool[hval % len(deco_pool)]
            # 確保這一步放置不會讓任一必達點失連
            old_c = grid[y][x]
            grid[y][x] = ch
            test_reach = bfs_reachable(grid, start_pt, w, h, extra_walk=door_chars_set)
            if all(p in test_reach for p in must_reach) and all((v['x'], v['y']) in test_reach for v in updated_landmarks.values()):
                placed_deco += 1
                reserved.add((x, y))
            else:
                grid[y][x] = old_c

    # 放回原本的寶箱（藏在安靜角落庭院裡）
    for c_i in range(chest_count):
        cp = pick_walkable_spot(prefer_near=(2 if c_i == 0 else w - 3, h - 3), avoid=reserved)
        if cp:
            old_c = grid[cp[1]][cp[0]]
            grid[cp[1]][cp[0]] = '$'
            test_reach = bfs_reachable(grid, start_pt, w, h, extra_walk=door_chars_set)
            if all(p in test_reach for p in must_reach) and all((v['x'], v['y']) in test_reach for v in updated_landmarks.values()):
                reserved.add(cp)
            else:
                grid[cp[1]][cp[0]] = old_c

    # 最後一步：保證無斷裂漂浮棧橋（任何不可達的 '+' 一律還原回水／熔岩／泥潭）並校驗 lots
    final_reach = bfs_reachable(grid, start_pt, w, h, extra_walk=door_chars_set)
    for y in range(h):
        for x in range(w):
            if grid[y][x] == '+' and (x, y) not in final_reach:
                grid[y][x] = spec['water']
    final_lots = []
    for lt in new_lots:
        st = (lt['street']['x'], lt['street']['y'])
        if st in final_reach and (lt['x'], lt['y']) not in reserved:
            final_lots.append(lt)

    new_block = dict(block)
    new_block['grid'] = [''.join(row) for row in grid]
    new_block['buildings'] = buildings
    if final_lots:
        new_block['lots'] = final_lots
    elif 'lots' in new_block:
        del new_block['lots']
    return new_block, updated_landmarks, updated_sm


def main():
    maps = json.load(open(MAPS_PATH, encoding='utf-8'))
    lm_raw = json.load(open(LANDMARKS_PATH, encoding='utf-8'))
    sm_raw = json.load(open(SPECIAL_MAPS_PATH, encoding='utf-8'))
    geo = json.load(open(os.path.join(ROOT, 'data', 'world', 'geography.json'), encoding='utf-8'))
    homes = json.load(open(os.path.join(ROOT, 'data', 'rules', 'homes.json'), encoding='utf-8'))
    loc_type_by_id = {l['id']: l['type'] for l in geo['locations']}

    # 1. 擴展 maps.json legend（保留全部既有鍵值）
    for ch, val in EXTRA_LEGEND.items():
        if ch not in maps['legend']:
            maps['legend'][ch] = val

    # 索引 landmarks 與 special_maps 的城鎮端點
    lm_list = lm_raw['landmarks'] if isinstance(lm_raw, dict) and 'landmarks' in lm_raw else lm_raw
    lm_by_area = {}
    for item in lm_list:
        if isinstance(item, dict) and 'at' in item:
            lm_by_area.setdefault(item['at']['area'], []).append(item)

    sm_by_area = {}
    for sm_id, sm_def in sm_raw.get('maps', {}).items():
        for ci, conn in enumerate(sm_def.get('connections', [])):
            to = conn.get('to') or {}
            a = to.get('area', '')
            if a and not a.startswith('sm/') and not a.startswith('dawnlight/'):
                sm_by_area.setdefault(a, []).append((sm_id, ci))

    rebuilt_blocks = 0
    updated_lm_count = 0
    updated_sm_count = 0

    for loc_id, loc_data in maps['maps'].items():
        if loc_id == 'dawnlight':
            continue
        spec = CITY_SPECS.get(loc_id)
        if not spec:
            print(f'WARN: no CITY_SPECS for {loc_id}')
            continue
        new_blocks = []
        for block in loc_data['blocks']:
            if block.get('indoor'):
                new_blocks.append(block)
                continue
            akey = f"{loc_id}/{block['id']}"
            blms = lm_by_area.get(akey, [])
            bsms = sm_by_area.get(akey, [])
            nb, ulm, usm = redesign_block(loc_id, block, spec, blms, bsms)
            new_blocks.append(nb)
            rebuilt_blocks += 1

            for item in blms:
                if item['id'] in ulm:
                    item['at']['x'] = ulm[item['id']]['x']
                    item['at']['y'] = ulm[item['id']]['y']
                    updated_lm_count += 1
            for sm_id, ci in bsms:
                if (sm_id, ci) in usm:
                    sm_raw['maps'][sm_id]['connections'][ci]['to']['x'] = usm[(sm_id, ci)]['x']
                    sm_raw['maps'][sm_id]['connections'][ci]['to']['y'] = usm[(sm_id, ci)]['y']
                    updated_sm_count += 1

        # 依 homes.json 精準配額分配待售宅地（總數嚴格等於 lots[type]，有 noble 區必含 1 處貴族宅地）
        quota = homes['lots'].get(loc_type_by_id.get(loc_id, 'town'), 2)
        noble_blocks = [b for b in new_blocks if not b.get('indoor') and b.get('zone') == 'noble' and b.get('lots')]
        town_blocks = [b for b in new_blocks if not b.get('indoor') and b.get('zone') != 'palace' and b.get('zone') != 'noble' and b.get('lots')]
        chosen_per_block = {b['id']: [] for b in new_blocks}
        rem = quota
        if noble_blocks and rem > 0:
            nb0 = noble_blocks[0]
            chosen_per_block[nb0['id']].append(nb0['lots'].pop(0))
            rem -= 1
        # 輪流從各城鎮區塊挑選臨街宅地，確保分佈均勻且總數精準匹配
        while rem > 0:
            picked_any = False
            for tb in town_blocks + noble_blocks:
                if rem <= 0:
                    break
                if tb.get('lots'):
                    chosen_per_block[tb['id']].append(tb['lots'].pop(0))
                    rem -= 1
                    picked_any = True
            if not picked_any:
                break
        for b in new_blocks:
            if b.get('indoor'):
                continue
            cl = chosen_per_block.get(b['id']) or []
            if cl:
                grows = [list(r) for r in b['grid']]
                bmap = {bd['id']: bd for bd in b.get('buildings', [])}
                clean_lots = []
                for lt in cl:
                    bid_ref = lt.pop('_bldg_id', None)
                    sx, sy = lt['street']['x'], lt['street']['y']
                    grows[sy][sx] = '.'
                    if bid_ref and bid_ref in bmap:
                        bmap[bid_ref]['door'] = {'x': lt['x'], 'y': lt['y']}
                    clean_lots.append(lt)
                b['grid'] = [''.join(r) for r in grows]
                b['lots'] = clean_lots
            elif 'lots' in b:
                del b['lots']

        # Final road-first integrity pass runs after building/lot/landmark/special placement.
        # It treats building footprints and special entrance targets as immutable, and bridges
        # all remaining walkable terrain islands into one continuous pedestrian network.
        for b in new_blocks:
            if b.get('indoor'):
                continue
            area = f"{loc_id}/{b['id']}"
            special_targets = []
            for smid, smdef in sm_raw.get('maps', {}).items():
                for conn in smdef.get('connections', []):
                    target = conn.get('to') or {}
                    if target.get('area') == area and 'x' in target and 'y' in target:
                        special_targets.append(target)
            lm_points = {(lm['at']['x'], lm['at']['y']) for lm in lm_by_area.get(area, []) if lm.get('at')}
            required = set(lm_points)
            for y, row in enumerate(b['grid']):
                for x, ch in enumerate(row):
                    if ch == 'E' or ch.isdigit() or ch in (b.get('doors') or {}):
                        required.add((x, y))
            for bd in b.get('buildings', []):
                d = bd.get('door')
                if d:
                    required.add((d['x'], d['y']))
                    required.add((d['x'], d['y'] + 1))
            for lot in b.get('lots', []):
                required.add((lot['x'], lot['y']))
                required.add((lot['street']['x'], lot['street']['y']))
            repair_full_walkability(b, maps['legend'], special_targets, required)

        loc_data['blocks'] = new_blocks

    with open(MAPS_PATH, 'w', encoding='utf-8') as f:
        json.dump(maps, f, ensure_ascii=False, indent=2)
    with open(LANDMARKS_PATH, 'w', encoding='utf-8') as f:
        json.dump(lm_raw, f, ensure_ascii=False, indent=2)
    with open(SPECIAL_MAPS_PATH, 'w', encoding='utf-8') as f:
        json.dump(sm_raw, f, ensure_ascii=False, indent=2)

    print(f'Rebuilt {rebuilt_blocks} outdoor blocks across {len(CITY_SPECS)} settlements.')
    print(f'Updated {updated_lm_count} landmark spots and {updated_sm_count} special_map endpoints.')


if __name__ == '__main__':
    main()

"""
河谷镇（rivervale）先画路、后放房城镇重构脚本。
- 严格遵循：1) 绘自然水系与绿林 -> 2) 铺主干道/石桥/广场/支路 -> 3) 沿路边工整放置建筑（正门100%面朝宽路）-> 4) 点缀路边景物 -> 5) BFS 全图连通性断言。
- 自动更新 data/world/maps.json 中 rivervale 的 bank 與 upper 两个室外街区（完整保留 9 个室内房间与所有既有 door target）。
- 自动渲染两张所见即所得的高清像素城镇全景预览图供视觉验收。
"""
import json
import os
from collections import deque
from PIL import Image

MAPS_PATH = os.path.join('data', 'world', 'maps.json')
RV_ASSETS = os.path.join('public', 'sprites', 'rivervale')


def make_grid(w: int, h: int, fill: str = '`'):
    return [[fill for _ in range(w)] for _ in range(h)]


def fill_rect(g, x0, y0, x1, y1, ch):
    for y in range(max(0, y0), min(len(g), y1 + 1)):
        for x in range(max(0, x0), min(len(g[0]), x1 + 1)):
            g[y][x] = ch


def add_building(buildings: list, g, bid: str, name: str, roof: str,
                 x0: int, y0: int, x1: int, y1: int, door_x: int, door_y: int,
                 door_ch: str | None = None, base_ch: str = '.'):
    cells = []
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            g[y][x] = base_ch
            cells.append([x, y])
    if door_ch:
        g[door_y][door_x] = door_ch
    entry = {'id': bid, 'name': name, 'roof': roof, 'cells': cells, 'door': {'x': door_x, 'y': door_y}}
    buildings.append(entry)


def check_connectivity(g, buildings, start_xy, must_reach_coords, label):
    h, w = len(g), len(g[0])
    # 模拟游戏里哪些格子不可走：建筑内部非门格、水、树、喷泉、围栏、摊位、货车、箱子、桶、公告栏
    door_set = {(b['door']['x'], b['door']['y']) for b in buildings if b.get('door')}
    bldg_set = {(cx, cy) for b in buildings for cx, cy in b['cells']}
    blocked_chars = set('~^OqyVLb](')

    def walkable(x, y):
        if not (0 <= x < w and 0 <= y < h):
            return False
        if (x, y) in bldg_set and (x, y) not in door_set:
            return False
        if g[y][x] in blocked_chars:
            return False
        return True

    # 从起点或起点相邻可走格开始 BFS
    q = deque([start_xy])
    vis = {start_xy}
    while q:
        cx, cy = q.popleft()
        for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
            if (nx, ny) not in vis and walkable(nx, ny):
                vis.add((nx, ny))
                q.append((nx, ny))

    for desc, (tx, ty) in must_reach_coords:
        if (tx, ty) not in vis:
            raise RuntimeError(f'[{label}] UNREACHABLE {desc} at ({tx},{ty})! char={g[ty][tx]}')
        # 门正下方应为宽路（确保门面朝路）
        if desc.startswith('door:'):
            below_ok = (ty + 1 < h) and walkable(tx, ty + 1) and ((tx, ty + 1) not in bldg_set)
            if not below_ok:
                raise RuntimeError(f'[{label}] {desc} at ({tx},{ty}) does NOT face an open road at ({tx},{ty+1})!')
    print(f'[{label}] BFS connectivity OK! Reachable={len(vis)}/{w*h}, verified {len(must_reach_coords)} key targets.')


def build_bank():
    """街区 1：河谷镇・河岸区（30x24）—— 先画河道、双车道石桥与主干道网，再沿路边工整放房子（绝不压河水）"""
    W, H = 30, 24
    g = make_grid(W, H, '`')

    # 1. 外围绿林边界（保留四边丰茂树带）
    for x in range(W):
        g[0][x] = '^' if x % 2 == 0 else '`'
        g[1][x] = '^' if x % 3 == 0 else '`'
        g[H - 1][x] = '^' if x % 2 == 1 else '`'
    for y in range(H):
        g[y][0] = '^' if y % 2 == 0 else '`'
        g[y][W - 1] = '^' if y % 2 == 1 else '`'

    # 2. 横贯东西的清澈河谷大河（y = 10..11，南北皆留出绿化河岸带不压屋顶！）
    fill_rect(g, 0, 10, W - 1, 11, '~')

    # 3. 先画完整路网（2 格宽主干道 + 三座无缝双车道石拱桥 + 中央喷泉广场 + 南迎宾大道）
    fill_rect(g, 14, 7, 15, 22, '.')
    fill_rect(g, 2, 7, 28, 8, '.')
    fill_rect(g, 2, 16, 27, 17, '.')
    fill_rect(g, 2, 21, 27, 21, ',')
    fill_rect(g, 13, 22, 16, 22, '.')
    fill_rect(g, 5, 7, 6, 21, ',')
    fill_rect(g, 23, 7, 24, 21, ',')
    fill_rect(g, 14, 10, 15, 11, '+')
    fill_rect(g, 5, 10, 6, 11, '+')
    fill_rect(g, 23, 10, 24, 11, '+')
    fill_rect(g, 12, 14, 17, 17, ':')
    g[22][14] = 'E'
    g[7][28] = '1'
    g[8][28] = '.'

    # 4. 在路边工整放房子（全部门面严格朝南紧贴宽路，且与河岸留足绿带绝不压水！）
    # 北岸四座核心建筑均匀排布：铁匠铺 | 河谷中立公会 | 星屑三重奏河岸舞台与后台 | 旅人裁缝铺
    buildings = []
    add_building(buildings, g, 'b_bank_f', '橋頭鐵匠鋪', 'red', 2, 4, 6, 6, 4, 6, 'f')
    add_building(buildings, g, 'b_bank_g', '河谷中立公會', 'blue', 9, 4, 13, 6, 11, 6, 'g')
    add_building(buildings, g, 'b_bank_idol_stage', '星屑三重奏的河岸舞台與後台', 'blue', 16, 4, 20, 6, 18, 6)
    add_building(buildings, g, 'b_bank_d', '旅人裁縫鋪', 'purple', 23, 4, 27, 6, 25, 6, 'd')
    # 保证银鳞旅店正门前 (20,21) 为主道路 floor('.') 以挂载地标交互
    g[21][20] = '.'

    add_building(buildings, g, 'b_bank_house_0', '石橋商旅屋', 'blue', 1, 13, 3, 15, 2, 15)
    add_building(buildings, g, 'b_bank_s', '河岸商隊雜貨', 'red', 7, 13, 11, 15, 9, 15, 's')
    add_building(buildings, g, 'b_bank_t', '渡橋旅人酒館', 'blue', 18, 13, 22, 15, 20, 15, 't')
    add_building(buildings, g, 'b_bank_house_1', '河谷紅瓦民宅', 'red', 25, 13, 27, 15, 26, 15)

    add_building(buildings, g, 'b_bank_house_2', '綠蔭農商居', 'purple', 1, 18, 3, 20, 2, 20)
    add_building(buildings, g, 'b_bank_manor', '河岸穀倉木屋', 'red', 7, 18, 11, 20, 9, 20, 'H')
    add_building(buildings, g, 'b_bank_i', '銀鱗旅店', 'red', 18, 18, 22, 20, 20, 20, 'i')
    add_building(buildings, g, 'b_bank_house_3', '河谷民宅', 'blue', 25, 18, 27, 20, 26, 20)

    # 5. 路边景观、广场喷泉、市集摊位、花箱、木桶货箱与宝箱（绝不堵路！）
    g[15][14] = 'O'
    g[14][12] = ']'
    g[14][17] = 'q'
    g[17][12] = 'q'
    g[17][17] = 'V'
    g[6][8] = ']'
    g[6][15] = 'p'
    g[6][21] = 'p'
    g[9][3] = '^'; g[9][10] = 'p'; g[9][18] = 'p'; g[9][26] = '^'
    g[12][3] = 'p'; g[12][10] = 'p'; g[12][19] = 'p'; g[12][26] = '^'
    g[6][1] = 'L'; g[6][28] = 'b'
    g[20][12] = 'p'; g[20][17] = 'p'
    g[22][8] = 'y'; g[22][9] = 'y'; g[22][20] = 'y'; g[22][21] = 'y'
    g[22][3] = '^'; g[22][11] = 'p'; g[22][18] = 'p'; g[22][26] = '^'
    g[3][2] = '$'; g[3][3] = ','
    g[3][27] = '$'; g[3][26] = ','

    must = [
        ('gate', (14, 22)),
        ('link_upper', (28, 7)),
        ('idol_backstage', (18, 7)),
        ('silverscale_inn_front', (20, 21)),
        ('old_stone_bridge', (14, 10)),
        *[(f'door:{b["id"]}', (b['door']['x'], b['door']['y'])) for b in buildings],
    ]
    check_connectivity(g, buildings, (14, 22), must, 'rivervale/bank')

    return {
        'id': 'bank',
        'name': '{town}・河岸區',
        'grid': [''.join(row) for row in g],
        'links': {'1': 'upper'},
        'doors': {
            't': {'target': 'bank_t_in', 'kind': 'tavern', 'dir': 'in', 'label': '渡橋旅人酒館'},
            'i': {'target': 'bank_i_in', 'kind': 'inn', 'dir': 'in', 'label': '銀鱗旅店'},
            'f': {'target': 'bank_f_in', 'kind': 'smithy', 'dir': 'in', 'label': '橋頭鐵匠鋪'},
            'd': {'target': 'bank_d_in', 'kind': 'tailor', 'dir': 'in', 'label': '旅人裁縫鋪'},
            's': {'target': 'bank_s_in', 'kind': 'shop', 'dir': 'in', 'label': '河岸商隊雜貨'},
            'g': {'target': 'bank_g_in', 'kind': 'guild', 'dir': 'in', 'label': '河谷中立公會'},
        },
        'buildings': buildings,
    }


def build_upper():
    """街区 2：河谷镇・议事区（28x20）—— 先画议事大道、溪流石桥与南岸花街，再沿路放祈祷堂/密信屋/马厩/暗香阁与民宅"""
    W, H = 28, 20
    g = make_grid(W, H, '`')

    # 1. 外围树林绿地
    for x in range(W):
        g[0][x] = '^' if x % 2 == 0 else '`'
        g[H - 1][x] = '^' if x % 2 == 1 else '`'
    for y in range(H):
        g[y][0] = '^' if y % 2 == 0 else '`'
        g[y][W - 1] = '^' if y % 2 == 1 else '`'

    # 2. 横穿南侧的清澈溪流（y = 12）
    fill_rect(g, 0, 12, W - 1, 12, '~')

    # 3. 先画完整路网
    # 东西主议事大道（y = 8..9，西端接 bank 出口 '1'）
    fill_rect(g, 1, 8, 25, 9, '.')
    # 中立议事广场（x = 11..16, y = 7..10）
    fill_rect(g, 11, 7, 16, 10, ':')
    # 祈祷堂参道（x = 13..14, y = 6..7）
    fill_rect(g, 13, 6, 14, 7, ':')
    # 溪北林荫步道与两座跨溪石拱桥（x = 7..8 与 x = 19..20）
    fill_rect(g, 7, 8, 8, 17, ',')
    fill_rect(g, 19, 8, 20, 17, ',')
    fill_rect(g, 7, 12, 8, 12, '+')
    fill_rect(g, 19, 12, 20, 12, '+')
    # 溪南河畔花街（y = 13 临溪步道 + y = 17..18 南花园大道）
    fill_rect(g, 2, 13, 25, 13, ',')
    fill_rect(g, 2, 17, 25, 17, '.')
    # 跨区链接（西口回河岸区）
    g[8][1] = '1'
    g[9][1] = '.'

    # 4. 在路边工整放房子（全部门面严格朝南贴紧宽路！）
    buildings = []
    # --- 议事大道北侧 ---
    add_building(buildings, g, 'b_upper_e', '中立密信屋', 'blue', 4, 5, 8, 7, 6, 7, 'e')
    add_building(buildings, g, 'b_upper_c', '流水祈禱堂', 'blue', 11, 2, 16, 5, 13, 5, 'c')
    add_building(buildings, g, 'b_upper_stable', '河谷驛站馬廄', 'blue', 19, 5, 24, 7, 21, 7, 'P')

    # --- 过溪南岸花街沿线（门开在 y=16，正对 y=17 南花园大道）---
    add_building(buildings, g, 'b_upper_house_0', '石橋商旅屋', 'blue', 2, 14, 5, 16, 4, 16)
    add_building(buildings, g, 'b_upper_house_1', '河谷紅瓦民宅', 'red', 10, 14, 13, 16, 11, 16)
    add_building(buildings, g, 'b_upper_a', '河畔暗香閣', 'purple', 18, 14, 23, 16, 20, 16, 'a')

    # --- 东西林荫小巷静谧民宅（门在 y=11，正北贴议事大道、正南可经东西桥接花街，这里让门朝向 y=11 并把 y=11 通往桥头）---
    # 改为放在 y=10..11 面向西/东桥路不如放在北侧两翼面向 y=8 议事大道！确保门正前方 y+1 是大道：
    # 调整：去掉会挡溪流的南沿，改在东西翼放 2 栋花园小筑（门面均朝 y=17）或北翼绿化！
    # 西侧/东侧草坪留作河谷林荫花园与货车/宝箱探索点，空间更通透！

    # 5. 路边景观与议事广场布景
    g[8][13] = 'O'  # 中立议事广场石雕喷泉
    g[7][11] = ']'  # 中立议事公告栏
    g[10][11] = 'p'; g[10][16] = 'p'
    g[7][9] = 'p'; g[7][18] = 'p'
    g[11][3] = '^'; g[11][5] = 'p'; g[11][10] = 'y'; g[11][11] = 'y'; g[11][15] = 'y'; g[11][16] = 'y'; g[11][22] = 'p'; g[11][25] = '^'
    g[7][25] = 'V'  # 马厩外干草货车
    g[6][25] = 'b'  # 马厩外酒桶
    g[14][15] = '^'; g[15][15] = 'p'
    g[16][16] = 'p'; g[16][24] = 'p'
    g[18][4] = 'p'; g[18][11] = 'p'; g[18][20] = 'p'
    g[18][8] = '^'; g[18][16] = '^'; g[18][24] = '^'
    # 议事区隐秘宝箱（西北树荫处，沿路可达）
    g[4][2] = '$'; g[5][2] = ','; g[6][2] = ','; g[7][2] = ','

    must = [
        ('link_bank', (1, 8)),
        ('chest_nw', (2, 4)),
        *[(f'door:{b["id"]}', (b['door']['x'], b['door']['y'])) for b in buildings],
    ]
    check_connectivity(g, buildings, (1, 8), must, 'rivervale/upper')

    return {
        'id': 'upper',
        'name': '{town}・議事區',
        'grid': [''.join(row) for row in g],
        'links': {'1': 'bank'},
        'doors': {
            'c': {'target': 'upper_c_in', 'kind': 'temple', 'dir': 'in', 'label': '流水祈禱堂'},
            'e': {'target': 'upper_n_in', 'kind': 'informant', 'dir': 'in', 'label': '中立密信屋'},
            'a': {'target': 'upper_b_in', 'kind': 'brothel', 'dir': 'in', 'label': '河畔暗香閣'},
        },
        'buildings': buildings,
    }


def render_preview(block: dict, sprite_map: dict, out_png: str):
    """所见即所得模拟渲染整座河谷镇街区（地砖 + 建筑门锚对齐 + 路边景物）！"""
    grid = block['grid']
    H, W = len(grid), len(grid[0])
    C = 44  # 每格像素
    canvas = Image.new('RGBA', (W * C, H * C), (30, 38, 28, 255))

    def load_tile(name):
        return Image.open(os.path.join(RV_ASSETS, 'tiles', f'{name}.webp')).convert('RGBA').resize((C, C), Image.Resampling.LANCZOS)

    def load_prop(name):
        return Image.open(os.path.join(RV_ASSETS, 'props', f'{name}.webp')).convert('RGBA')

    with open(os.path.join(RV_ASSETS, 'anchors.json'), 'r', encoding='utf-8') as f:
        anchors = json.load(f)

    t_stone = [load_tile(f'stone_{i}') for i in range(4)]
    t_cobble = [load_tile(f'cobble_{i}') for i in range(2)]
    t_plaza = [load_tile(f'plaza_{i}') for i in range(3)]
    t_grass = [load_tile(f'grass_{i}') for i in range(4)]
    t_water = [load_tile(f'water_{i}') for i in range(3)]
    t_bridge_ns = load_tile('bridge_ns')
    t_bridge_ns_l = load_tile('bridge_ns_l')
    t_bridge_ns_r = load_tile('bridge_ns_r')

    bldg_cells = {(cx, cy) for b in block['buildings'] for cx, cy in b['cells']}

    # 1. 铺地砖
    for y in range(H):
        for x in range(W):
            ch = grid[y][x]
            hsh = abs(x * 7 + y * 13 + x * y * 3)
            if (x, y) in bldg_cells:
                tile = t_cobble[hsh % len(t_cobble)]
            elif ch == '~':
                tile = t_water[hsh % len(t_water)]
            elif ch == '+':
                left_b = x > 0 and grid[y][x - 1] == '+'
                right_b = x + 1 < W and grid[y][x + 1] == '+'
                tile = t_bridge_ns_l if (right_b and not left_b) else (t_bridge_ns_r if (left_b and not right_b) else t_bridge_ns)
            elif ch == ':':
                tile = t_plaza[hsh % len(t_plaza)]
            elif ch in ('.', 'E', '1'):
                tile = t_stone[hsh % len(t_stone)]
            elif ch == ',':
                tile = t_cobble[hsh % len(t_cobble)]
            elif ch in ('O', ']', 'q', 'V'):
                tile = t_plaza[hsh % len(t_plaza)]
            else:
                tile = t_grass[hsh % len(t_grass)]
            canvas.alpha_composite(tile, (x * C, y * C))

    # 2. 按 Y 轴深度叠加建筑与室外景物
    overlays = []
    for b in block['buildings']:
        sp_name = sprite_map[b['id']]
        im = Image.open(os.path.join(RV_ASSETS, 'buildings', f'{sp_name}.webp')).convert('RGBA')
        xs = [c[0] for c in b['cells']]
        ys = [c[1] for c in b['cells']]
        min_x, max_x = min(xs), max(xs)
        min_y, max_y = min(ys), max(ys)
        bw = (max_x - min_x + 1) + 0.16
        bh = (max_y - min_y + 1) + 0.48
        anc = anchors[sp_name]
        aspect = anc['w'] / max(1, anc['h'])
        w_cell = min(bw, bh * aspect)
        h_cell = w_cell / aspect
        left = b['door']['x'] + 0.5 - anc['x'] * w_cell
        top = b['door']['y'] + 0.86 - anc['y'] * h_cell
        overlays.append((max_y, im.resize((int(w_cell * C), int(h_cell * C)), Image.Resampling.LANCZOS), int(left * C), int(top * C)))

    prop_chars = {
        'O': ('fountain', 1.45, 1.45, 0.10),
        '^': ('tree_0', 1.38, 1.48, 0.08),
        'q': ('stall_0', 1.25, 1.20, 0.08),
        'V': ('cart_0', 1.28, 1.12, 0.06),
        'p': ('plant_0', 0.88, 0.78, 0.04),
        'y': ('fence_0', 0.96, 0.80, 0.04),
        ']': ('board_0', 0.95, 1.05, 0.06),
        'L': ('crate_0', 0.82, 0.82, 0.04),
        'b': ('barrel_0', 0.82, 0.82, 0.04),
    }
    for y in range(H):
        for x in range(W):
            ch = grid[y][x]
            if (x, y) in bldg_cells or ch not in prop_chars:
                continue
            pname, ws, hs, fd = prop_chars[ch]
            if ch == '^':
                pname = f'tree_{(x * 5 + y * 13) % 3}'
            elif ch == 'p':
                pname = f'plant_{(x * 3 + y * 7) % 3}'
            im = load_prop(pname)
            # 保持原图比例
            asp = im.width / max(1, im.height)
            w_c = min(ws, hs * asp)
            h_c = w_c / asp
            lx = int((x + (1 - w_c) / 2) * C)
            ty = int((y + 1 + fd - h_c) * C)
            overlays.append((y, im.resize((max(1, int(w_c * C)), max(1, int(h_c * C))), Image.Resampling.LANCZOS), lx, ty))

    overlays.sort(key=lambda item: item[0])
    for _, im, lx, ty in overlays:
        canvas.alpha_composite(im, (lx, ty))

    os.makedirs(os.path.dirname(out_png), exist_ok=True)
    canvas.convert('RGB').save(out_png)
    print(f'Rendered preview -> {out_png} ({canvas.size})')


def main():
    bank = build_bank()
    upper = build_upper()

    with open(MAPS_PATH, 'r', encoding='utf-8') as f:
        maps = json.load(f)

    old_blocks = maps['maps']['rivervale']['blocks']
    indoors = [b for b in old_blocks if b.get('indoor')]
    maps['maps']['rivervale']['blocks'] = [bank, upper, *indoors]

    with open(MAPS_PATH, 'w', encoding='utf-8') as f:
        json.dump(maps, f, ensure_ascii=False, indent=2)
        f.write('\n')
    print(f'Updated data/world/maps.json rivervale: 2 rebuilt outdoor blocks + {len(indoors)} preserved indoor blocks!')

    sprite_map = {
        'b_bank_g': 'bldg_guild',
        'b_bank_t': 'bldg_tavern',
        'b_bank_i': 'bldg_inn',
        'b_bank_f': 'bldg_smithy',
        'b_bank_d': 'bldg_tailor',
        'b_bank_s': 'bldg_shop',
        'b_bank_idol_stage': 'bldg_idol_stage',
        'b_bank_manor': 'house_granary',
        'b_bank_house_0': 'house_blue_cottage',
        'b_bank_house_1': 'house_red_cottage',
        'b_bank_house_2': 'house_garden_cottage',
        'b_bank_house_3': 'house_blue_cottage',
        'b_upper_c': 'bldg_temple',
        'b_upper_e': 'bldg_informant',
        'b_upper_a': 'bldg_brothel',
        'b_upper_stable': 'bldg_stable',
        'b_upper_house_0': 'house_blue_cottage',
        'b_upper_house_1': 'house_red_cottage',
    }
    render_preview(bank, sprite_map, 'scripts/_preview/rivervale_bank_preview.png')
    render_preview(upper, sprite_map, 'scripts/_preview/rivervale_upper_preview.png')


if __name__ == '__main__':
    main()

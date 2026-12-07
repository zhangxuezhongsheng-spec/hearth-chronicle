"""
索里耶尔王都（Soriel）高密度大都市扩建与「先修路、再放房、满城民宅」重构脚本。
- 对标 3D 世界沙盘中鳞次栉比、屋瓦连片的宏伟圣城风貌：
  四大城区（pilgrim 38x28, market 40x30, sanctum 36x28, harbor 36x28）在保留宽阔白石御道、
  中央日轮喷泉广场、护城圣河与宽敞街巷的前提下，用红瓦/金黄瓦/蓝灰瓦/紫瓦连片民宅、
  双层商宅与贵族庄园装满整座王都（全城 ~190 栋高清模块化建筑！）。
- 严格遵循：1) 环城护城河与白石城墙 -> 2) 主干白石御道、双车道石桥、中央广场与街坊巷网 ->
  3) 核心功能设施、王都地标与 4 栋完整建模待售房 -> 4) 全自动街坊密集连片民宅填充 ->
  5) 全图 BFS 连通性 + 零建筑重叠 + 100% 门面朝路严格断言。
- 完整保留 19 个室内房间、全部既有 door target 与跨区 link，同步更新 landmarks.json 与 special_maps.json。
"""
import json
from collections import deque
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(r"C:\Users\ASUS\Desktop\埃隆迪亚大陆\source")
MAPS_PATH = ROOT / "data" / "world" / "maps.json"
LANDMARKS_PATH = ROOT / "data" / "world" / "landmarks.json"
SPECIAL_MAPS_PATH = ROOT / "data" / "world" / "special_maps.json"
SORIEL_ASSETS = ROOT / "public" / "sprites" / "soriel"
PREVIEW_DIR = ROOT / "scripts" / "_preview"

BUILDING_SPRITE_MAP: dict[str, str] = {}


def make_grid(w: int, h: int, fill: str = "`"):
    return [[fill for _ in range(w)] for _ in range(h)]


def fill_rect(g, x0: int, y0: int, x1: int, y1: int, ch: str):
    for y in range(max(0, y0), min(len(g), y1 + 1)):
        for x in range(max(0, x0), min(len(g[0]), x1 + 1)):
            g[y][x] = ch


def draw_walled_perimeter(g):
    h, w = len(g), len(g[0])
    fill_rect(g, 0, 0, w - 1, 0, "~")
    fill_rect(g, 0, h - 1, w - 1, h - 1, "~")
    fill_rect(g, 0, 0, 0, h - 1, "~")
    fill_rect(g, w - 1, 0, w - 1, h - 1, "~")

    fill_rect(g, 1, 1, w - 2, 1, "=")
    fill_rect(g, 1, h - 2, w - 2, h - 2, "=")
    fill_rect(g, 1, 1, 1, h - 2, "=")
    fill_rect(g, w - 2, 1, w - 2, h - 2, "=")

    for cx, cy in ((1, 1), (w - 2, 1), (1, h - 2), (w - 2, h - 2)):
        g[cy][cx] = "["


def add_building(
    buildings: list,
    occupied: set,
    g,
    bid: str,
    name: str,
    roof: str,
    sprite_name: str,
    x0: int,
    y0: int,
    w: int,
    h: int,
    door_x: int | None = None,
    door_ch: str | None = None,
    base_ch: str = ".",
):
    x1 = x0 + w - 1
    y1 = y0 + h - 1
    if door_x is None:
        door_x = x0 + (w // 2)
    door_y = y1

    cells = []
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            if (x, y) in occupied:
                raise RuntimeError(f"Building overlap on ({x},{y}) when placing {bid} ({name})")
            occupied.add((x, y))
            g[y][x] = base_ch
            cells.append([x, y])

    if door_ch:
        g[door_y][door_x] = door_ch

    BUILDING_SPRITE_MAP[bid] = sprite_name
    entry = {
        "id": bid,
        "name": name,
        "roof": roof,
        "cells": cells,
        "door": {"x": door_x, "y": door_y},
    }
    buildings.append(entry)
    return entry


# ---- 街坊连片密集民宅自动铺装器 ----
# 每种住宅款式：(sprite_name, roof_color, width, display_name_prefix)
POOL_COMMON = [
    ("house_row_red",         "red",    2, "紅瓦聯排民居"),
    ("house_row_gold",        "gold",   2, "金瓦聯排民居"),
    ("house_row_blue",        "blue",   2, "藍瓦聯排石屋"),
    ("house_row_purple",      "purple", 2, "紫瓦聯排民居"),
    ("house_pilgrim_red",     "red",    3, "朝聖紅瓦民宅"),
    ("house_gold_cottage",    "gold",   3, "暖金瓦片民宅"),
    ("house_pilgrim_blue",    "blue",   3, "白石藍瓦民宅"),
    ("house_pilgrim_purple",  "purple", 3, "紫瓦花窗民宅"),
    ("house_gold_townhouse",  "gold",   3, "金瓦雙層商宅"),
]

POOL_MARKET = [
    ("house_row_gold",        "gold",   2, "商街金瓦聯排"),
    ("house_row_red",         "red",    2, "商街紅瓦聯排"),
    ("house_row_blue",        "blue",   2, "商街白石聯排"),
    ("house_row_purple",      "purple", 2, "商街紫瓦聯排"),
    ("house_gold_townhouse",  "gold",   3, "金瓦雙層商宅"),
    ("house_pilgrim_red",     "red",    3, "繁華紅瓦商居"),
    ("house_pilgrim_blue",    "blue",   3, "繁華藍瓦商居"),
    ("house_townhouse_stone", "blue",   4, "雙層白石商宅"),
    ("house_townhouse_red",   "red",    4, "雙層紅瓦商宅"),
    ("house_courtyard_villa", "purple", 4, "集市花園宅邸"),
]

POOL_NOBLE = [
    ("house_noble_villa",     "blue",   4, "內環貴族莊園"),
    ("house_cloister_hall",   "blue",   4, "聖環修院大宅"),
    ("house_townhouse_stone", "blue",   3, "白石貴族洋房"),
    ("house_gold_townhouse",  "gold",   3, "金瓦貴族官邸"),
    ("house_courtyard_villa", "purple", 3, "聖庭花園別館"),
    ("house_row_gold",        "gold",   2, "聖殿金瓦聯排宅"),
    ("house_row_blue",        "blue",   2, "聖殿白石聯排宅"),
]

POOL_HARBOR = [
    ("house_harbor_timber",   "blue",   3, "聖河商旅木屋"),
    ("house_gold_cottage",    "gold",   3, "河岸金瓦民居"),
    ("house_pilgrim_red",     "red",    3, "渡口紅瓦民宅"),
    ("house_pilgrim_blue",    "blue",   3, "河畔藍瓦石宅"),
    ("house_pilgrim_purple",  "purple", 3, "水岸紫瓦旅居"),
    ("house_row_red",         "red",    2, "河岸紅瓦聯排"),
    ("house_row_gold",        "gold",   2, "河岸金瓦聯排"),
    ("house_row_blue",        "blue",   2, "河岸藍瓦聯排"),
    ("house_gold_townhouse",  "gold",   3, "渡口金瓦商宅"),
]


def fill_residential_strip(
    buildings: list,
    occupied: set,
    g,
    district_prefix: str,
    counter: list,
    x_start: int,
    x_end: int,
    y0: int,
    h: int,
    pool: list,
    seed_offset: int = 0,
):
    """
    沿着 [x_start..x_end] × [y0..y0+h-1] 的可建设街坊带，自动切分出连续无冲突区段，
    用红/金/蓝/紫不同宽度的联排民宅与双层商宅密密麻麻装满（左右紧贴 0 缝，绝不压路或重叠）！
    要求每栋民宅正门下方 y0+h 已经是开放道路格（'.', ',', ':'）。
    """
    y1 = y0 + h - 1
    street_y = y1 + 1
    grid_h, grid_w = len(g), len(g[0])

    def cell_free_for_house(x: int) -> bool:
        if not (2 <= x <= grid_w - 3):
            return False
        if street_y >= grid_h or g[street_y][x] not in (".", ",", ":"):
            return False
        for yy in range(y0, y1 + 1):
            if (x, yy) in occupied:
                return False
            if g[yy][x] != "`":
                return False
        return True

    # 切出全部连续可用段
    x = x_start
    while x <= x_end:
        if not cell_free_for_house(x):
            x += 1
            continue
        seg_start = x
        while x <= x_end and cell_free_for_house(x):
            x += 1
        seg_end = x - 1
        seg_len = seg_end - seg_start + 1
        if seg_len < 2:
            continue

        # 用 2/3/4 格宽的屋型把整段 seg_len 严丝合缝塞满（最多剩 0 格，绝不留大片空草皮！）
        cur = seg_start
        while cur <= seg_end:
            rem = seg_end - cur + 1
            if rem < 2:
                break
            # 按剩余宽度决定允许的房屋宽度，避免剩下尴尬的 1 格空洞
            if rem == 2:
                allowed_w = {2}
            elif rem == 3:
                allowed_w = {3}
            elif rem == 4:
                allowed_w = {2, 4}
            elif rem == 5:
                allowed_w = {2, 3}
            else:
                allowed_w = {2, 3, 4}

            cands = [p for p in pool if p[2] in allowed_w]
            if not cands:
                cands = [p for p in pool if p[2] <= rem]
            if not cands:
                break
            pick_idx = (cur * 7 + y0 * 13 + seed_offset + counter[0] * 5) % len(cands)
            sname, roof, bw, title = cands[pick_idx]
            # 若选完后刚好剩 1 格，改选 2 格宽保证完全塞满
            if rem - bw == 1:
                alt = [p for p in cands if p[2] == 2]
                if alt:
                    sname, roof, bw, title = alt[(pick_idx + 1) % len(alt)]

            idx = counter[0]
            counter[0] += 1
            bid = f"b_{district_prefix}_res_{idx}"
            add_building(buildings, occupied, g, bid, title, roof, sname, cur, y0, bw, h)
            cur += bw


def check_connectivity(g, buildings, start_xy, must_reach_coords, label):
    h, w = len(g), len(g[0])
    door_set = {(b["door"]["x"], b["door"]["y"]) for b in buildings if b.get("door")}
    bldg_set = {(cx, cy) for b in buildings for cx, cy in b["cells"]}
    blocked_chars = set("~^OqyVLb](=[#")

    def walkable(x, y):
        if not (0 <= x < w and 0 <= y < h):
            return False
        if (x, y) in bldg_set and (x, y) not in door_set:
            return False
        if g[y][x] in blocked_chars:
            return False
        return True

    if not walkable(*start_xy):
        raise RuntimeError(f"[{label}] Start point {start_xy} is not walkable! char={g[start_xy[1]][start_xy[0]]}")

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
            raise RuntimeError(f"[{label}] UNREACHABLE {desc} at ({tx},{ty})! char={g[ty][tx]}")
        if desc.startswith("door:") or desc.startswith("lot:"):
            below_ok = (ty + 1 < h) and walkable(tx, ty + 1) and ((tx, ty + 1) not in bldg_set)
            if not below_ok:
                raise RuntimeError(
                    f"[{label}] {desc} at ({tx},{ty}) does NOT face an open road at ({tx},{ty+1})! char={g[ty+1][tx] if ty+1<h else 'OOB'}"
                )
    print(f"[{label}] BFS OK! size={w}x{h}, buildings={len(buildings)}, reachable={len(vis)}/{w*h}, verified={len(must_reach_coords)} targets.")


# ==============================================================================
# 1. 外環・朝聖者區（pilgrim）：38 x 28 — 满城屋瓦 + 十字御道 + 日轮广场 + 5 排密集民宅
# ==============================================================================
def build_pilgrim():
    W, H = 38, 28
    g = make_grid(W, H, "`")
    draw_walled_perimeter(g)

    # ---- Step 1: 先修完整城郭道路网（主干 2 格白石大道 + 街坊 1 格鹅卵石巷） ----
    fill_rect(g, 18, 1, 19, H - 2, ".")          # 中央南北白石御道
    fill_rect(g, 18, 0, 19, 0, "+")              # 北护城石桥
    fill_rect(g, 18, H - 1, 19, H - 1, "+")      # 南护城石桥
    fill_rect(g, 1, 14, W - 2, 15, ".")          # 中央东西圣道
    fill_rect(g, 0, 14, 0, 15, "+")              # 西石桥
    fill_rect(g, W - 1, 14, W - 1, 15, "+")      # 东石桥

    # 横向 5 条清晰道路：北内巷 y=5、北大道 y=9、中央大道 y=14..15、南大道 y=20..21、南住宅大道 y=25
    fill_rect(g, 2, 5, W - 3, 5, ",")
    fill_rect(g, 2, 9, W - 3, 9, ".")
    fill_rect(g, 2, 20, W - 3, 21, ".")
    fill_rect(g, 2, 25, W - 3, 25, ".")          # 待售房门前必须为 '.' 街道！

    # 纵向 4 条街坊通路（环墙内巷 x=2, x=35 + 东西街坊纵巷 x=10, x=27）
    fill_rect(g, 2, 2, 2, 25, ",")
    fill_rect(g, W - 3, 2, W - 3, 25, ",")
    fill_rect(g, 10, 2, 10, 25, ".")
    fill_rect(g, 27, 2, 27, 25, ".")

    # 中央「日輪朝聖大廣場」（x=14..23, y=11..18）
    fill_rect(g, 14, 11, 23, 18, ":")
    g[14][18] = "O"
    g[14][19] = "O"
    g[12][16] = "q"
    g[12][21] = "q"
    g[17][15] = "V"
    g[17][22] = "b"
    for px, py in ((14, 11), (23, 11), (14, 18), (23, 18)):
        g[py][px] = "p"

    # 四门标记
    g[1][18] = "1"
    g[14][1] = "2"
    g[14][W - 2] = "3"
    g[H - 2][18] = "E"
    g[H - 2][19] = "."

    # ---- Step 2: 放核心功能建筑、实景澡堂与实体待售房 ----
    buildings = []
    occ = set()

    # 北大道沿街核心设施（y=6..8，门在 y=8 面对 y=9 北大道）
    add_building(buildings, occ, g, "b_pilgrim_i", "白鴿朝聖旅舍", "red", "bldg_inn", 12, 6, 5, 3, 14, "i")
    add_building(buildings, occ, g, "b_pilgrim_s", "聖徒補給行", "red", "bldg_shop", 21, 6, 5, 3, 23, "s")

    # 中央大道北侧核心设施（y=11..13，门在 y=13 面对 y=14 中央御道）
    add_building(buildings, occ, g, "b_pilgrim_e", "鐘樓耳目室", "blue", "bldg_informant", 6, 11, 3, 3, 7, "e")
    add_building(buildings, occ, g, "b_pilgrim_t", "聖泉朝聖酒館", "blue", "bldg_tavern", 28, 11, 5, 3, 30, "t")
    add_building(buildings, occ, g, "b_pilgrim_x", "誓約刻印室", "red", "bldg_carver", 24, 11, 3, 3, 25, "x")
    # 注意酒馆和刻印室正门在 y=13，y=14 正好是东西主大道 '.'

    # 南大道北侧核心设施（y=17..19，门在 y=19 面对 y=20..21 南大道）
    add_building(buildings, occ, g, "b_pilgrim_manor", "聖環朝聖宿屋", "blue", "house_townhouse_stone", 11, 17, 3, 3, 12, "H")
    bath = add_building(buildings, occ, g, "b_pilgrim_bath", "朝聖者公共澡堂", "red", "bldg_bathhouse", 23, 17, 4, 3, 25, None)
    # 澡堂门在 (25, 19)，其下方 (25, 20) 为 '.' -> 地标 lm_pilgrim_bath 正好落在这里！

    # 南住宅大道北侧（y=22..24，门在 y=24 面对 y=25 南住宅大道）-> 实体建模待售宅邸！
    lot0 = add_building(buildings, occ, g, "b_pilgrim_lot_0", "晨曦白石待售宅", "purple", "house_courtyard_villa", 12, 22, 4, 3, 14, None)

    # ---- Step 3: 用红/金/蓝/紫连片民宅装满全城所有 5 条街坊带！ ----
    res_counter = [0]
    # 排 1（北城墙下 y=2..4，面向 y=5 北内巷）
    fill_residential_strip(buildings, occ, g, "pilgrim", res_counter, 3, 17, 2, 3, POOL_COMMON, 11)
    fill_residential_strip(buildings, occ, g, "pilgrim", res_counter, 20, 34, 2, 3, POOL_COMMON, 23)
    # 排 2（北大道北侧 y=6..8，面向 y=9 北大道）
    fill_residential_strip(buildings, occ, g, "pilgrim", res_counter, 3, 17, 6, 3, POOL_COMMON, 37)
    fill_residential_strip(buildings, occ, g, "pilgrim", res_counter, 20, 34, 6, 3, POOL_COMMON, 41)
    # 排 3（中央御道北侧 y=11..13，面向 y=14）
    fill_residential_strip(buildings, occ, g, "pilgrim", res_counter, 3, 13, 11, 3, POOL_COMMON, 53)
    fill_residential_strip(buildings, occ, g, "pilgrim", res_counter, 24, 34, 11, 3, POOL_COMMON, 59)
    # 排 4（南大道北侧 y=17..19，面向 y=20）
    fill_residential_strip(buildings, occ, g, "pilgrim", res_counter, 3, 13, 17, 3, POOL_COMMON, 67)
    fill_residential_strip(buildings, occ, g, "pilgrim", res_counter, 24, 34, 17, 3, POOL_COMMON, 71)
    # 排 5（南住宅大道北侧 y=22..24，面向 y=25）
    fill_residential_strip(buildings, occ, g, "pilgrim", res_counter, 3, 17, 22, 3, POOL_COMMON, 83)
    fill_residential_strip(buildings, occ, g, "pilgrim", res_counter, 20, 34, 22, 3, POOL_COMMON, 89)

    # 少量转角绿树与花丛点缀（仅落在剩余空草格）
    for y in range(2, H - 2):
        for x in range(2, W - 2):
            if g[y][x] == "`" and (x, y) not in occ:
                if (x + y) % 3 == 0:
                    g[y][x] = "^"
                elif (x * 3 + y) % 5 == 0:
                    g[y][x] = "("

    # 2 个隐藏宝箱
    g[25][2] = "$"
    g[5][35] = "$"

    lots = [{"x": lot0["door"]["x"], "y": lot0["door"]["y"], "street": {"x": lot0["door"]["x"], "y": lot0["door"]["y"] + 1}}]

    targets = [
        ("gate:E", (18, H - 2)),
        ("link:1", (18, 1)),
        ("link:2", (1, 14)),
        ("link:3", (W - 2, 14)),
        ("chest:1", (2, 25)),
        ("chest:2", (35, 5)),
        ("landmark:bath", (bath["door"]["x"], bath["door"]["y"] + 1)),
        ("lot:0", (lot0["door"]["x"], lot0["door"]["y"])),
    ]
    for b in buildings:
        targets.append((f"door:{b['id']}", (b["door"]["x"], b["door"]["y"])))
    check_connectivity(g, buildings, (18, 22), targets, "soriel/pilgrim")

    return {
        "grid": ["".join(r) for r in g],
        "buildings": buildings,
        "lots": lots,
        "landmarks": {
            "lm_pilgrim_bath": {"x": bath["door"]["x"], "y": bath["door"]["y"] + 1},
        },
    }


# ==============================================================================
# 2. 外環・商業街（market）：40 x 30 — 黄金大集市 + 8 大商铺行会 + 满城联排商宅
# ==============================================================================
def build_market():
    W, H = 40, 30
    g = make_grid(W, H, "`")
    draw_walled_perimeter(g)

    # ---- Step 1: 先修四通八达的商业大道与黄金露天大集市 ----
    fill_rect(g, 19, 2, 20, H - 2, ".")          # 中央南北主轴
    fill_rect(g, 19, H - 1, 20, H - 1, "+")      # 南桥
    g[H - 2][19] = "1"

    # 横向 5 条商街：y=5 (北商巷), y=10 (北主商道), y=15..16 (黄金大道), y=21..22 (南主商道), y=27 (南城住宅道)
    fill_rect(g, 2, 5, W - 3, 5, ",")
    fill_rect(g, 2, 10, W - 3, 10, ".")
    fill_rect(g, 2, 15, W - 3, 16, ".")
    fill_rect(g, 2, 21, W - 3, 22, ".")
    fill_rect(g, 2, 27, W - 3, 27, ".")

    # 纵向 4 条通路
    fill_rect(g, 2, 2, 2, 27, ",")
    fill_rect(g, W - 3, 2, W - 3, 27, ",")
    fill_rect(g, 10, 2, 10, 27, ".")
    fill_rect(g, 29, 2, 29, 27, ".")

    # 中央「黃金露天集市廣場」（x=13..26, y=11..18）
    fill_rect(g, 13, 11, 26, 18, ":")
    g[15][19] = "O"
    g[15][20] = "O"
    for qx in (15, 17, 22, 24):
        g[14][qx] = "q"
    g[17][15] = "V"
    g[16][24] = "L"
    g[16][25] = "b"
    g[11][17] = "]"  # 公会门前委托公告栏

    # ---- Step 2: 放 8 大商业行会建筑 + 实体待售双层商宅 ----
    buildings = []
    occ = set()

    # 北主商道北侧（y=6..9，门在 y=9 面对 y=10 北主商道）
    add_building(buildings, occ, g, "b_market_d", "聖袍裁縫坊", "purple", "bldg_tailor", 11, 7, 4, 3, 13, "d")
    add_building(buildings, occ, g, "b_market_g", "聖環冒險者分會", "blue", "bldg_guild", 17, 6, 6, 4, 20, "g")
    add_building(buildings, occ, g, "b_market_m", "光明奧術書齋", "purple", "bldg_magic", 24, 7, 4, 3, 26, "m")

    # 黄金大道北侧东西两翼（y=12..14，门在 y=14 面对 y=15 黄金大道）
    add_building(buildings, occ, g, "b_market_f", "聖銀鐵匠鋪", "red", "bldg_smithy", 5, 12, 4, 3, 6, "f")
    add_building(buildings, occ, g, "b_market_j", "聖光珠寶行", "blue", "bldg_jeweler", 31, 12, 4, 3, 33, "j")

    # 南主商道北侧（y=18..20，门在 y=20 面对 y=21..22 南主商道）
    add_building(buildings, occ, g, "b_market_k", "聖紋繪坊", "purple", "bldg_tattoo", 6, 18, 3, 3, 7, "k")
    # 实体建模待售双层商宅（门在 (13, 20)，面向 y=21 南主商道 '.'！）
    lot0 = add_building(buildings, occ, g, "b_market_lot_0", "商街雙層待售商宅", "red", "house_townhouse_red", 11, 18, 4, 3, 13, None)
    add_building(buildings, occ, g, "b_market_t", "聖泉朝聖酒館", "blue", "bldg_tavern", 22, 18, 5, 3, 24, "t")
    add_building(buildings, occ, g, "b_market_a", "白蘭浴館", "purple", "bldg_brothel", 31, 18, 5, 3, 33, "a")

    # ---- Step 3: 用高密度联排商宅与民居装满全部 5 排街坊！ ----
    res_counter = [0]
    # 排 1（北城墙下 y=2..4，面对 y=5 北商巷）
    fill_residential_strip(buildings, occ, g, "market", res_counter, 3, 18, 2, 3, POOL_MARKET, 101)
    fill_residential_strip(buildings, occ, g, "market", res_counter, 21, 36, 2, 3, POOL_MARKET, 107)
    # 排 2（北主商道北侧 y=7..9，面对 y=10）
    fill_residential_strip(buildings, occ, g, "market", res_counter, 3, 9, 7, 3, POOL_MARKET, 113)
    fill_residential_strip(buildings, occ, g, "market", res_counter, 30, 36, 7, 3, POOL_MARKET, 127)
    # 排 3（黄金大道北侧两翼 y=12..14，面对 y=15）
    fill_residential_strip(buildings, occ, g, "market", res_counter, 3, 12, 12, 3, POOL_MARKET, 131)
    fill_residential_strip(buildings, occ, g, "market", res_counter, 27, 36, 12, 3, POOL_MARKET, 137)
    # 排 4（南主商道北侧 y=18..20，面对 y=21）
    fill_residential_strip(buildings, occ, g, "market", res_counter, 3, 18, 18, 3, POOL_MARKET, 149)
    fill_residential_strip(buildings, occ, g, "market", res_counter, 21, 36, 18, 3, POOL_MARKET, 151)
    # 排 5（南城住宅大道北侧 y=24..26，面对 y=27）
    fill_residential_strip(buildings, occ, g, "market", res_counter, 3, 18, 24, 3, POOL_MARKET, 163)
    fill_residential_strip(buildings, occ, g, "market", res_counter, 21, 36, 24, 3, POOL_MARKET, 167)

    # 剩余零星绿格点缀树木花丛
    for y in range(2, H - 2):
        for x in range(2, W - 2):
            if g[y][x] == "`" and (x, y) not in occ:
                if (x + y) % 4 == 0:
                    g[y][x] = "^"
                elif (x * 2 + y) % 5 == 0:
                    g[y][x] = "("

    g[27][2] = "$"
    g[27][37] = "$"

    lots = [{"x": lot0["door"]["x"], "y": lot0["door"]["y"], "street": {"x": lot0["door"]["x"], "y": lot0["door"]["y"] + 1}}]

    targets = [
        ("link:1", (19, H - 2)),
        ("chest:1", (2, 27)),
        ("chest:2", (37, 27)),
        ("lot:0", (lot0["door"]["x"], lot0["door"]["y"])),
    ]
    for b in buildings:
        targets.append((f"door:{b['id']}", (b["door"]["x"], b["door"]["y"])))
    check_connectivity(g, buildings, (19, 25), targets, "soriel/market")

    return {
        "grid": ["".join(r) for r in g],
        "buildings": buildings,
        "lots": lots,
    }


# ==============================================================================
# 3. 內環・聖殿區（sanctum, zone=noble）：36 x 28 — 圣环大圣堂 + 日轮圣庭 + 满城贵族华宅
# ==============================================================================
def build_sanctum():
    W, H = 36, 28
    g = make_grid(W, H, "`")
    draw_walled_perimeter(g)

    # ---- Step 1: 先修庄严对称的圣殿道路网 ----
    fill_rect(g, 2, 14, W - 2, 15, ".")          # 东西圣环御道
    fill_rect(g, W - 1, 14, W - 1, 15, "+")      # 东桥 -> pilgrim
    g[14][W - 2] = "2"

    fill_rect(g, 17, 9, 18, 25, ".")             # 南北圣轴御道
    fill_rect(g, 2, 5, 12, 5, ",")               # 西北贵族内巷
    fill_rect(g, 23, 5, W - 3, 5, ",")           # 东北贵族内巷
    fill_rect(g, 2, 9, W - 3, 9, ".")            # 大圣堂门前横圣道 '.'（地标落于此！）
    fill_rect(g, 2, 20, W - 3, 21, ".")          # 南贵族林荫大道 '.'（待售豪宅门前！）
    fill_rect(g, 2, 25, W - 3, 25, ".")          # 南庄园环道

    fill_rect(g, 2, 2, 2, 25, ",")
    fill_rect(g, W - 3, 2, W - 3, 25, ",")
    fill_rect(g, 10, 2, 10, 25, ".")
    fill_rect(g, 25, 2, 25, 25, ".")

    # 宏伟「聖環日輪大廣場」（x=13..22, y=10..16，y=9 保留 '.' 迎接圣环大圣堂正门与地标）
    fill_rect(g, 13, 10, 22, 16, ":")
    g[13][17] = "O"
    g[13][18] = "O"
    for px, py in ((14, 11), (21, 11), (14, 15), (21, 15)):
        g[py][px] = "p"

    # ---- Step 2: 放圣环大圣堂、审判回廊、贵宾馆与实体待售贵族豪宅 ----
    buildings = []
    occ = set()

    # [北中轴 C 位] 聖環大聖堂（7x5，y=4..8，正门 (17, 8) 面对 y=9 '.' 白石御道）
    cath = add_building(buildings, occ, g, "b_sanctum_c", "聖環大聖堂", "blue", "bldg_grand_cathedral", 14, 4, 7, 5, 17, "c")

    # 審判迴廊（西翼中轴 y=11..13，门 (7, 13) 面对 y=14 '.'）
    cloister = add_building(buildings, occ, g, "b_sanctum_cloister", "審判迴廊與教廷廳", "blue", "house_cloister_hall", 5, 11, 4, 3, 7, None)

    # 白鴿朝聖貴賓館（东翼中轴 y=11..13，门 (29, 13) 面对 y=14 '.'）
    add_building(buildings, occ, g, "b_sanctum_i", "白鴿朝聖貴賓館", "red", "bldg_inn", 27, 11, 5, 3, 29, "i")

    # 贵族区 40,000cc 实体建模待售豪宅（y=17..19，门 (13, 19) 面对 y=20 '.' 贵族林荫大道！）
    lot0 = add_building(buildings, occ, g, "b_sanctum_lot_0", "聖殿貴族待售莊園", "blue", "house_noble_villa", 11, 17, 5, 3, 13, None)

    # ---- Step 3: 用贵族庄园、白石修院大宅与金瓦洋房装满整个内环圣殿区！ ----
    res_counter = [0]
    # 排 1（北城墙下东西两侧 y=2..4，面对 y=5 贵族内巷）
    fill_residential_strip(buildings, occ, g, "sanctum", res_counter, 3, 12, 2, 3, POOL_NOBLE, 201)
    fill_residential_strip(buildings, occ, g, "sanctum", res_counter, 23, 32, 2, 3, POOL_NOBLE, 209)
    # 排 2（大圣堂东西两侧 y=6..8，面对 y=9 横圣道）
    fill_residential_strip(buildings, occ, g, "sanctum", res_counter, 3, 13, 6, 3, POOL_NOBLE, 211)
    fill_residential_strip(buildings, occ, g, "sanctum", res_counter, 22, 32, 6, 3, POOL_NOBLE, 223)
    # 排 3（中翼东西两侧 y=11..13，面对 y=14）
    fill_residential_strip(buildings, occ, g, "sanctum", res_counter, 3, 12, 11, 3, POOL_NOBLE, 227)
    fill_residential_strip(buildings, occ, g, "sanctum", res_counter, 23, 32, 11, 3, POOL_NOBLE, 229)
    # 排 4（贵族林荫大道北侧 y=17..19，面对 y=20）
    fill_residential_strip(buildings, occ, g, "sanctum", res_counter, 3, 16, 17, 3, POOL_NOBLE, 233)
    fill_residential_strip(buildings, occ, g, "sanctum", res_counter, 19, 32, 17, 3, POOL_NOBLE, 239)
    # 排 5（南庄园大道北侧 y=22..24，面对 y=25）
    fill_residential_strip(buildings, occ, g, "sanctum", res_counter, 3, 16, 22, 3, POOL_NOBLE, 241)
    fill_residential_strip(buildings, occ, g, "sanctum", res_counter, 19, 32, 22, 3, POOL_NOBLE, 251)

    for y in range(2, H - 2):
        for x in range(2, W - 2):
            if g[y][x] == "`" and (x, y) not in occ:
                if (x + y) % 3 == 0:
                    g[y][x] = "^"
                elif (x * 5 + y) % 4 == 0:
                    g[y][x] = "("

    g[25][2] = "$"

    lots = [{"x": lot0["door"]["x"], "y": lot0["door"]["y"], "street": {"x": lot0["door"]["x"], "y": lot0["door"]["y"] + 1}}]
    cath_front = (cath["door"]["x"], cath["door"]["y"] + 1)
    cloister_front = (cloister["door"]["x"], cloister["door"]["y"] + 1)
    belltower_exit = (cath["door"]["x"] + 3, cath["door"]["y"] + 1)

    targets = [
        ("link:2", (W - 2, 14)),
        ("chest:1", (2, 25)),
        ("landmark:cathedral", cath_front),
        ("landmark:cloister", cloister_front),
        ("belltower_exit", belltower_exit),
        ("lot:0", (lot0["door"]["x"], lot0["door"]["y"])),
    ]
    for b in buildings:
        targets.append((f"door:{b['id']}", (b["door"]["x"], b["door"]["y"])))
    check_connectivity(g, buildings, (W - 3, 14), targets, "soriel/sanctum")

    return {
        "grid": ["".join(r) for r in g],
        "buildings": buildings,
        "lots": lots,
        "landmarks": {
            "lm_holy_ring_cathedral": {"x": cath_front[0], "y": cath_front[1]},
            "lm_judgment_cloister": {"x": cloister_front[0], "y": cloister_front[1]},
        },
        "belltower_exit": {"x": belltower_exit[0], "y": belltower_exit[1]},
    }


# ==============================================================================
# 4. 外環・聖河渡口（harbor）：36 x 28 — 壮阔圣河三桥 + 南北两岸满城水岸民宅
# ==============================================================================
def build_harbor():
    W, H = 36, 28
    g = make_grid(W, H, "`")
    draw_walled_perimeter(g)

    # ---- Step 1: 绘 3 格宽圣河主航道（y=13..15）与三座双车道无缝石拱桥 ----
    fill_rect(g, 0, 13, W - 1, 15, "~")
    fill_rect(g, 0, 9, 0, 10, "+")
    fill_rect(g, 1, 9, W - 3, 10, ".")           # 北岸大道
    g[9][1] = "3"

    # 三条南北过河大道 + 双车道石拱桥
    for bx in (8, 17, 26):
        fill_rect(g, bx, 2, bx + 1, 25, ".")
        fill_rect(g, bx, 13, bx + 1, 15, "+")

    # 北岸内巷 y=5 + 环墙道 x=2, x=33
    fill_rect(g, 2, 5, W - 3, 5, ",")
    fill_rect(g, 2, 2, 2, 11, ",")
    fill_rect(g, W - 3, 2, W - 3, 11, ",")
    fill_rect(g, 2, 17, 2, 25, ",")
    fill_rect(g, W - 3, 17, W - 3, 25, ",")

    # 南岸滨水步道 y=17（留 y=16 宽翠绿河堤缓冲，屋顶绝不压河水！）、南岸大道 y=21..22、南城住宅道 y=25
    fill_rect(g, 2, 17, W - 3, 17, ",")
    fill_rect(g, 2, 21, W - 3, 22, ".")
    fill_rect(g, 2, 25, W - 3, 25, ".")

    # 渡口桥头「聖河噴泉廣場」（x=14..21, y=20..22）
    fill_rect(g, 14, 20, 21, 22, ":")
    g[21][17] = "O"
    g[21][18] = "O"

    # ---- Step 2: 放 5 大河港设施 + 实体待售临河宅邸 ----
    buildings = []
    occ = set()

    # 北岸大道沿街（y=6..8，门在 y=8 面对 y=9 北岸大道）
    add_building(buildings, occ, g, "b_harbor_stable", "聖河驛站馬廄", "blue", "bldg_stable", 3, 6, 4, 3, 5, None)
    add_building(buildings, occ, g, "b_harbor_c", "聖環河岸禮拜堂", "blue", "bldg_temple", 12, 6, 4, 3, 14, "c")
    add_building(buildings, occ, g, "b_harbor_d", "聖袍裁縫坊", "purple", "bldg_tailor", 29, 6, 4, 3, 31, "d")

    # 南岸大道北侧（y=18..20，门在 y=20 面对 y=21 南岸大道，北侧 y=16..17 绿堤步道保护河面！）
    add_building(buildings, occ, g, "b_harbor_s", "聖徒補給行", "red", "bldg_shop", 10, 18, 4, 3, 12, "s")
    add_building(buildings, occ, g, "b_harbor_t", "聖泉朝聖酒館", "blue", "bldg_tavern", 21, 18, 5, 3, 23, "t")
    # 实体建模临河待售白石宅（门在 (31, 20)，面对 y=21 '.' 南岸大道！）
    lot0 = add_building(buildings, occ, g, "b_harbor_lot_0", "聖河岸待售石砌宅", "blue", "house_townhouse_stone", 29, 18, 4, 3, 31, None)

    # ---- Step 3: 用河岸民居与商旅木屋装满南北两岸全部 4 排街坊！ ----
    res_counter = [0]
    # 北岸排 1（y=2..4，面对 y=5 北岸内巷）
    fill_residential_strip(buildings, occ, g, "harbor", res_counter, 3, 32, 2, 3, POOL_HARBOR, 307)
    # 北岸排 2（y=6..8，面对 y=9 北岸大道）
    fill_residential_strip(buildings, occ, g, "harbor", res_counter, 3, 32, 6, 3, POOL_HARBOR, 313)
    # 南岸排 1（y=18..20，面对 y=21 南岸大道）
    fill_residential_strip(buildings, occ, g, "harbor", res_counter, 3, 32, 18, 3, POOL_HARBOR, 331)
    # 南岸排 2（y=23..24，面对 y=25 南城住宅道，2 格紧凑高效率满排！）
    fill_residential_strip(buildings, occ, g, "harbor", res_counter, 3, 32, 23, 2, POOL_HARBOR, 347)

    # 滨河垂柳与码头货车木箱（留在南北两道河堤带 y=11..12 与 y=16）
    for tx, ty in ((4, 11), (12, 11), (22, 11), (31, 11), (5, 16), (13, 16), (22, 16), (31, 16)):
        if g[ty][tx] == "`" and (tx, ty) not in occ:
            g[ty][tx] = "^"
    g[11][6] = "V"
    g[11][14] = "L"
    g[11][15] = "b"
    g[11][29] = "q"
    g[16][11] = "L"
    g[16][24] = "V"
    g[16][29] = "b"

    g[25][2] = "$"
    g[10][33] = "$"

    lots = [{"x": lot0["door"]["x"], "y": lot0["door"]["y"], "street": {"x": lot0["door"]["x"], "y": lot0["door"]["y"] + 1}}]

    targets = [
        ("link:3", (1, 9)),
        ("chest:1", (2, 25)),
        ("chest:2", (33, 10)),
        ("lot:0", (lot0["door"]["x"], lot0["door"]["y"])),
    ]
    for b in buildings:
        targets.append((f"door:{b['id']}", (b["door"]["x"], b["door"]["y"])))
    check_connectivity(g, buildings, (3, 9), targets, "soriel/harbor")

    return {
        "grid": ["".join(r) for r in g],
        "buildings": buildings,
        "lots": lots,
    }


# ==============================================================================
# 所见即所得高精全景预览渲染器
# ==============================================================================
def render_district_preview(bid: str, block_data: dict, out_path: Path):
    grid = block_data["grid"]
    buildings = block_data["buildings"]
    lots = {(l["x"], l["y"]) for l in block_data.get("lots", [])}
    H, W = len(grid), len(grid[0])
    T = 40
    canvas = Image.new("RGBA", (W * T, H * T), (36, 46, 34, 255))

    anchors = json.loads((SORIEL_ASSETS / "anchors.json").read_text(encoding="utf-8"))
    tdir = SORIEL_ASSETS / "tiles"
    pdir = SORIEL_ASSETS / "props"
    bdir = SORIEL_ASSETS / "buildings"

    tile_cache = {}
    def get_tile(name: str):
        if name not in tile_cache:
            tile_cache[name] = Image.open(tdir / f"{name}.webp").convert("RGBA").resize((T, T), Image.Resampling.LANCZOS)
        return tile_cache[name]

    prop_cache = {}
    def get_prop(name: str):
        if name not in prop_cache:
            prop_cache[name] = Image.open(pdir / f"{name}.webp").convert("RGBA")
        return prop_cache[name]

    bldg_cells = {(cx, cy) for b in buildings for cx, cy in b["cells"]}

    for y in range(H):
        for x in range(W):
            ch = grid[y][x]
            hidx = abs(x * 7 + y * 13 + x * y * 3)
            if ch == "~":
                tname = f"water_{hidx % 3}"
            elif ch == "+":
                left_b = x > 0 and grid[y][x - 1] == "+"
                right_b = x + 1 < W and grid[y][x + 1] == "+"
                up_b = y > 0 and grid[y - 1][x] == "+"
                down_b = y + 1 < H and grid[y + 1][x] == "+"
                if (x == 0 or x == W - 1):
                    tname = "bridge_ew_t" if (down_b and not up_b) else ("bridge_ew_b" if (up_b and not down_b) else "bridge_ew")
                else:
                    tname = "bridge_ns_l" if (right_b and not left_b) else ("bridge_ns_r" if (left_b and not right_b) else "bridge_ns")
            elif ch == "=":
                tname = "rampart"
            elif ch == "[":
                tname = "battlement"
            elif ch == ":":
                tname = f"plaza_{hidx % 3}"
            elif ch == ",":
                tname = f"cobble_{hidx % 3}"
            elif ch in "`^(" and (x, y) not in bldg_cells:
                tname = f"grass_{hidx % 4}"
            elif (x, y) in bldg_cells:
                tname = f"cobble_{hidx % 2}"
            elif ch in "OqVbL]p":
                tname = f"plaza_{hidx % 2}" if (y > 0 and grid[y - 1][x] == ":") else f"cobble_{hidx % 2}"
            else:
                tname = f"stone_{hidx % 4}"
            canvas.alpha_composite(get_tile(tname), (x * T, y * T))

    render_items = []
    for b in buildings:
        xs = [c[0] for c in b["cells"]]
        ys = [c[1] for c in b["cells"]]
        min_x, max_x, min_y, max_y = min(xs), max(xs), min(ys), max(ys)
        bw, bh = max_x - min_x + 1, max_y - min_y + 1
        sname = BUILDING_SPRITE_MAP[b["id"]]
        anc = anchors[sname]
        aspect = anc["w"] / anc["h"]

        blocked_w = any((min_x - 1, yy) in bldg_cells for yy in range(min_y, max_y + 1))
        blocked_e = any((max_x + 1, yy) in bldg_cells for yy in range(min_y, max_y + 1))
        pad_l = 0.0 if blocked_w else 0.06
        pad_r = 0.0 if blocked_e else 0.06
        overhang = 0.78 if sname == "bldg_grand_cathedral" else (0.50 if bh <= 2 else 0.36)
        box_l, box_t = min_x - pad_l, min_y - overhang
        box_w, box_h = bw + pad_l + pad_r, bh + overhang + 0.06

        if box_w / box_h > aspect:
            sh = box_h
            sw = sh * aspect
        else:
            sw = box_w
            sh = sw / aspect
        # 若联排民宅受高度限制显得略窄，允许按宽度充满（让屋顶自然连片无黑缝！）
        if sw < bw * 0.96 and sname.startswith("house_"):
            sw = bw + pad_l + pad_r
            sh = sw / aspect

        dx = b["door"]["x"] + 0.5
        dy = b["door"]["y"] + 0.94
        left = dx - anc["x"] * sw
        top = dy - anc["y"] * sh
        im = Image.open(bdir / f"{sname}.webp").convert("RGBA")
        im_r = im.resize((max(1, int(round(sw * T))), max(1, int(round(sh * T)))), Image.Resampling.LANCZOS)
        render_items.append((max_y + 0.5, int(round(left * T)), int(round(top * T)), im_r))

    vis_fountain = set()
    for y in range(H):
        for x in range(W):
            ch = grid[y][x]
            if (x, y) in bldg_cells:
                continue
            if ch == "O":
                if (x, y) in vis_fountain: continue
                span = 1
                while x + span < W and grid[y][x + span] == "O":
                    vis_fountain.add((x + span, y))
                    span += 1
                im = get_prop("fountain")
                pw = int(T * (1.45 if span == 1 else span * 1.12))
                ph = int(pw * im.height / im.width)
                im_r = im.resize((pw, ph), Image.Resampling.LANCZOS)
                cx = int((x + span / 2) * T)
                by = int((y + 1.1) * T)
                render_items.append((y + 0.4, cx - pw // 2, by - ph, im_r))
            elif ch == "[":
                im = get_prop("rampart_tower")
                ph = int(T * 1.85)
                pw = int(ph * im.width / im.height)
                im_r = im.resize((pw, ph), Image.Resampling.LANCZOS)
                render_items.append((y + 0.6, int((x + 0.5) * T) - pw // 2, int((y + 1.05) * T) - ph, im_r))
            elif ch == "E":
                im = get_prop("city_gate")
                pw = int(T * 2.55)
                ph = int(pw * im.height / im.width)
                im_r = im.resize((pw, ph), Image.Resampling.LANCZOS)
                render_items.append((y + 0.7, int((x + 1.0) * T) - pw // 2, int((y + 1.15) * T) - ph, im_r))
            elif ch in "^(qVbLp]":
                pmap = {
                    "^": (f"tree_{(x*5+y*13)%3}", 1.38),
                    "(": (f"bush_{(x+y)%2}", 0.92),
                    "q": ("stall_0", 1.28),
                    "V": ("cart_0", 1.25),
                    "b": ("barrel_0", 0.78),
                    "L": ("crate_0", 0.78),
                    "p": (f"plant_{(x+y)%3}", 0.76),
                    "]": ("board_0", 1.05),
                }
                pname, sc = pmap[ch]
                im = get_prop(pname)
                ph = int(T * sc)
                pw = int(ph * im.width / im.height)
                im_r = im.resize((pw, ph), Image.Resampling.LANCZOS)
                render_items.append((y + 0.35, int((x + 0.5) * T) - pw // 2, int((y + 1.04) * T) - ph, im_r))

    render_items.sort(key=lambda it: it[0])
    for _, px, py, im_r in render_items:
        layer = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
        layer.paste(im_r, (px, py))
        canvas.alpha_composite(layer)

    draw = ImageDraw.Draw(canvas)
    for lx, ly in lots:
        cx, cy = int((lx + 0.5) * T), int((ly + 1.0) * T)
        draw.rounded_rectangle([cx - 26, cy - 10, cx + 26, cy + 8], radius=4, fill=(215, 165, 42, 235), outline=(60, 36, 10, 255), width=2)
        draw.text((cx - 18, cy - 7), "FOR SALE", fill=(32, 18, 6, 255))

    PREVIEW_DIR.mkdir(parents=True, exist_ok=True)
    canvas.save(out_path)
    print(f"  [preview] {out_path} ({canvas.size})")


def main():
    maps = json.loads(MAPS_PATH.read_text(encoding="utf-8"))
    soriel_blocks = maps["maps"]["soriel"]["blocks"]

    built = {
        "pilgrim": build_pilgrim(),
        "market": build_market(),
        "sanctum": build_sanctum(),
        "harbor": build_harbor(),
    }

    updated_count = 0
    for b in soriel_blocks:
        bid = b.get("id")
        if bid in built and not b.get("indoor"):
            b["grid"] = built[bid]["grid"]
            b["buildings"] = built[bid]["buildings"]
            b["lots"] = built[bid]["lots"]
            updated_count += 1
    assert updated_count == 4
    MAPS_PATH.write_text(json.dumps(maps, ensure_ascii=False, indent=2), encoding="utf-8")

    lm_data = json.loads(LANDMARKS_PATH.read_text(encoding="utf-8"))
    lm_updates = {}
    lm_updates.update(built["pilgrim"]["landmarks"])
    lm_updates.update(built["sanctum"]["landmarks"])
    lm_list = lm_data if isinstance(lm_data, list) else lm_data.get("landmarks", [])
    for item in lm_list:
        lid = item.get("id")
        if lid in lm_updates:
            item["at"]["x"] = lm_updates[lid]["x"]
            item["at"]["y"] = lm_updates[lid]["y"]
            print(f"  Synced landmark {lid} -> ({item['at']['x']}, {item['at']['y']})")
    LANDMARKS_PATH.write_text(json.dumps(lm_data, ensure_ascii=False, indent=2), encoding="utf-8")

    sm_data = json.loads(SPECIAL_MAPS_PATH.read_text(encoding="utf-8"))
    bell = sm_data["maps"].get("sm_soriel_belltower")
    if bell and bell.get("connections"):
        be = built["sanctum"]["belltower_exit"]
        bell["connections"][0]["to"]["x"] = be["x"]
        bell["connections"][0]["to"]["y"] = be["y"]
        print(f"  Synced sm_soriel_belltower exit -> soriel/sanctum ({be['x']}, {be['y']})")
    SPECIAL_MAPS_PATH.write_text(json.dumps(sm_data, ensure_ascii=False, indent=2), encoding="utf-8")

    (SORIEL_ASSETS / "building_map.json").write_text(
        json.dumps(BUILDING_SPRITE_MAP, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(f"TOTAL SORIEL BUILDINGS: {len(BUILDING_SPRITE_MAP)} (synced to building_map.json)")

    for bid, data in built.items():
        render_district_preview(bid, data, PREVIEW_DIR / f"soriel_{bid}_preview.png")


if __name__ == "__main__":
    main()

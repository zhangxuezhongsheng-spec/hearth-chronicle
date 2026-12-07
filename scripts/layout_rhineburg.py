"""
莱茵堡（Rhineburg，莱茵帝国军事王都）五大城区高密度铁血棱堡扩建与布局重构脚本。
- 严格遵循世界书「六角星形石造军事棱堡＋莱茵河穿城＋双石拱桥＋骑士学院＋帝国军械院＋法师学院＋帝国议会皇宫」设定。
- 五大室外城区全面升级扩建（保留全部 17 个既有室内房间、全部 door target、跨区 link 与全部地标/任务）：
  1. gate   (38x28) — 南端方形瓮城双门关＋莱茵河南桥＋骑士学院＆露天演武大校场＋帝国冒险者总会＋军需铁匠商街
  2. avenue (40x28) — 5 格宽凯旋阅兵大道＋双头鹰检阅台广场＋东翼帝国军械院重工堡区＋西翼帝国法师学院尖塔院落
  3. lower  (34x26) — 莱茵河西岸工坊与暗渠铁栅氛围＋红绒俱乐部＋下城舒筋按摩馆＋密集市民工坊巷
  4. noble  (34x26) — 内城哨卡御道＋深蓝瓦勋贵大宅群＋伯爵夫人沙龙＋圣辉大教堂分堂＋待售勋贵庄园
  5. palace (34x26) — 双格护城河星堡孤岛＋帝国议会皇宫主殿＋四大军团（霜盾/金狮/灰狼/白棋）参谋偏殿＋检阅大广场
- 自动产出：
  - 更新 data/world/maps.json（rhineburg 区块）
  - 更新 data/world/landmarks.json（lm_knight_academy, lm_imperial_armory, lm_wives_salon, lm_lower_massage 精确坐标）
  - 生成 public/sprites/rhineburg/building_map.json 与 prop_layout.json（给前端渲染全城军事大型景物与建筑精灵）
  - 全图 BFS 连通性＋零重叠＋100% 门面朝路严格断言
  - 输出 5 区总览俯视布局审图 scripts/_preview/rhineburg_layout_preview.png
"""
import json
from collections import deque
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(r"C:\Users\ASUS\Desktop\埃隆迪亚大陆\source")
MAPS_PATH = ROOT / "data" / "world" / "maps.json"
LANDMARKS_PATH = ROOT / "data" / "world" / "landmarks.json"
OUT_ASSETS = ROOT / "public" / "sprites" / "rhineburg"
PREVIEW_DIR = ROOT / "scripts" / "_preview"

BUILDING_SPRITE_MAP: dict[str, str] = {}
AREA_PROPS: dict[str, list[dict]] = {}


def make_grid(w: int, h: int, fill: str = "`"):
    return [[fill for _ in range(w)] for _ in range(h)]


def fill_rect(g, x0: int, y0: int, x1: int, y1: int, ch: str):
    h, w = len(g), len(g[0])
    for y in range(max(0, y0), min(h, y1 + 1)):
        for x in range(max(0, x0), min(w, x1 + 1)):
            g[y][x] = ch


def draw_star_fort_perimeter(g, moat_width: int = 1):
    """绘出莱茵堡标志性的深蓝护城河＋厚花岗岩棱堡城墙＋8 座突出斜角棱堡箭塔 ([)。"""
    h, w = len(g), len(g[0])
    for m in range(moat_width):
        fill_rect(g, m, m, w - 1 - m, m, "~")
        fill_rect(g, m, h - 1 - m, w - 1 - m, h - 1 - m, "~")
        fill_rect(g, m, m, m, h - 1 - m, "~")
        fill_rect(g, w - 1 - m, m, w - 1 - m, h - 1 - m, "~")

    wm = moat_width
    fill_rect(g, wm, wm, w - 1 - wm, wm, "=")
    fill_rect(g, wm, h - 1 - wm, w - 1 - wm, h - 1 - wm, "=")
    fill_rect(g, wm, wm, wm, h - 1 - wm, "=")
    fill_rect(g, w - 1 - wm, wm, w - 1 - wm, h - 1 - wm, "=")

    # 四角＋四边翼共 8 座沃邦棱堡角楼塔基
    mx, my = w // 2, h // 2
    bastions = [
        (wm, wm),
        (w - 1 - wm, wm),
        (wm, h - 1 - wm),
        (w - 1 - wm, h - 1 - wm),
        (mx - 8, wm),
        (mx + 8, wm),
        (wm, my - 5),
        (w - 1 - wm, my - 5),
    ]
    for bx, by in bastions:
        if 0 <= bx < w and 0 <= by < h:
            g[by][bx] = "["


def add_prop(area_key: str, sprite: str, x: float, y: float, w: float = 1.0, h: float = 1.2, z_bias: int = 0):
    AREA_PROPS.setdefault(area_key, []).append({
        "sprite": sprite,
        "left": round(x, 3),
        "top": round(y, 3),
        "width": round(w, 3),
        "height": round(h, 3),
        "zBias": z_bias,
    })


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
    base_ch: str = "#",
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
                raise RuntimeError(f"Building overlap on ({x},{y}) for {bid} ({name})")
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


# 莱茵堡高密度连片军事民居/军官宅/下城工坊自动填充款式
RESIDENTIAL_STYLES = {
    "garrison": [
        ("bldg_rh_barracks", "slate", 4, 2, "騎士團營房"),
        ("house_rh_town_navy", "blue", 3, 2, "軍官青石宅"),
        ("house_rh_row_slate", "slate", 2, 2, "衛戍家眷石屋"),
        ("house_rh_town_crimson", "red", 3, 2, "帝國商旅石宅"),
        ("house_rh_row_navy", "blue", 2, 2, "藍瓦兵士宿屋"),
    ],
    "avenue": [
        ("house_rh_town_navy", "blue", 3, 2, "帝都軍官石邸"),
        ("house_rh_town_slate", "gold", 3, 2, "皇家商紳石宅"),
        ("house_rh_town_crimson", "red", 3, 2, "鐵鷹商會宅邸"),
        ("house_rh_row_navy", "blue", 2, 2, "騎士家眷石屋"),
        ("house_rh_row_slate", "slate", 2, 2, "萊茵青岩商屋"),
    ],
    "lower": [
        ("house_rh_row_timber", "slate", 3, 2, "河岸工坊石木屋"),
        ("house_rh_row_crimson", "red", 2, 2, "下城赤瓦民居"),
        ("house_rh_row_slate", "slate", 2, 2, "下城灰岩窄宅"),
        ("house_rh_row_navy", "blue", 2, 2, "工匠家眷石屋"),
        ("house_rh_town_crimson", "red", 3, 2, "河埠貨棧樓"),
    ],
    "noble": [
        ("house_rh_villa_navy", "blue", 4, 2, "帝國勛貴藍瓦莊園"),
        ("house_rh_villa_slate", "slate", 4, 2, "將軍家眷青岩大宅"),
        ("house_rh_town_navy", "blue", 3, 2, "騎士團參謀官邸"),
        ("house_rh_town_slate", "gold", 3, 2, "帝國議員石砌府邸"),
    ],
}


def fill_residential_strip(
    buildings: list,
    occupied: set,
    g,
    prefix: str,
    counter: list[int],
    x_start: int,
    x_end: int,
    y_top: int,
    bh: int,
    palette_key: str,
    step_gap: int = 0,
):
    """在指定沿街地块自动铺满连片莱茵堡青石民宅／营房／庄园（严格保证 y_top+bh 行门前为可行走道路）。"""
    palette = RESIDENTIAL_STYLES[palette_key]
    h_grid, w_grid = len(g), len(g[0])
    x = x_start
    while x <= x_end:
        style = palette[counter[0] % len(palette)]
        sprite, roof, sw, sh, title = style
        sh = bh
        # 若剩余宽度放不下，尝试更窄款式
        if x + sw - 1 > x_end:
            narrow = [s for s in palette if x + s[2] - 1 <= x_end]
            if not narrow:
                break
            sprite, roof, sw, _, title = narrow[counter[0] % len(narrow)]
        # 检查不占用已有建筑、城墙、水道、道路，且正门前方为开放道路
        ok = True
        door_x = x + (sw // 2)
        door_y = y_top + sh - 1
        if door_y + 1 >= h_grid or g[door_y + 1][door_x] not in (".", ",", ":", "r"):
            ok = False
        if ok:
            for yy in range(y_top, y_top + sh):
                for xx in range(x, x + sw):
                    if (xx, yy) in occupied or g[yy][xx] not in ("`", ","):
                        ok = False
                        break
                if not ok:
                    break
        if ok:
            bid = f"{prefix}_house_{counter[0]}"
            counter[0] += 1
            add_building(buildings, occupied, g, bid, f"{title}", roof, sprite, x, y_top, sw, sh, door_x=door_x, base_ch="#")
            x += sw + step_gap
        else:
            x += 1


# ==============================================================================
# 1. rhineburg/gate — 城門兵營區 (38x28)
#    南端方形甕城雙門關 + 萊茵河南橋 + 騎士學院＆露天演武大校場 + 冒險者總會 + 軍需商街
# ==============================================================================
def build_gate_block(orig_doors: dict):
    W, H = 38, 28
    area_key = "rhineburg/gate"
    g = make_grid(W, H, "`")
    draw_star_fort_perimeter(g, moat_width=1)

    # 1) 萊茵河縱貫西中段 (x=10..11)
    fill_rect(g, 10, 1, 11, H - 2, "~")

    # 2) 主幹軍道與環城跑馬巡防道
    fill_rect(g, 2, 2, W - 3, 2, ",")       # 北內環馬道
    fill_rect(g, 2, 2, 2, H - 3, ",")       # 西內環馬道
    fill_rect(g, W - 3, 2, W - 3, H - 3, ",")  # 東內環馬道
    fill_rect(g, 2, H - 3, W - 3, H - 3, ",")  # 南內環馬道

    # 縱向中央軍道 (x=17..20)
    fill_rect(g, 17, 2, 20, H - 3, ".")
    # 橫向中央主軍道 (y=14..16)：西通 lower(2)，東通 avenue(1)
    fill_rect(g, 2, 14, W - 3, 16, ".")
    # 北橫向軍營大道 (y=7..8) 與南橫向商街 (y=21..22)
    fill_rect(g, 2, 7, W - 3, 8, ".")
    fill_rect(g, 2, 21, W - 3, 22, ".")
    # 校場東側支巷 (x=34) 與西側支巷 (x=6)
    fill_rect(g, 6, 3, 6, H - 4, ",")
    fill_rect(g, 34, 3, 34, H - 4, ",")

    # 3) 萊茵河上三座厚重灰岩雙軌大石拱橋
    for by in (7, 8, 14, 15, 16, 21, 22):
        g[by][10] = "+"
        g[by][11] = "+"

    # 4) 獨創「南城門方形石砌甕城檢閱庭」(x=15..22, y=23..26)
    fill_rect(g, 15, 23, 22, 25, ":")  # 甕城內廣場
    # 甕城兩側突牆與北內門關
    for wy in (23, 24, 25):
        g[wy][14] = "="
        g[wy][23] = "="
    g[23][14] = "["
    g[23][23] = "["
    # 南外城門雙軌通道 (E) + 護城河外橋
    g[26][18] = "E"
    g[26][19] = "."
    g[27][18] = "+"
    g[27][19] = "+"
    # 東西跨區城門（西2通下城，東1通帝國大道）
    g[15][1] = "2"
    g[15][0] = "+"
    g[14][0] = "+"
    g[14][1] = "."
    g[15][W - 2] = "1"
    g[15][W - 1] = "+"
    g[14][W - 1] = "+"
    g[14][W - 2] = "."

    # 5) 東翼超大「騎士學院・露天演武大校場」(x=22..33, y=9..13)
    fill_rect(g, 22, 9, 33, 13, ":")
    # 校場周邊鐵柵圍欄與南入口保留寬敞通道
    for fx in (22, 23, 24, 31, 32, 33):
        g[13][fx] = "y"
    # 校場中線留空給見習騎士列隊，左右布設演武木樁/箭靶/武器架（視覺大型道具＋功能碰撞裝飾）
    g[10][23] = "L"  # 軍械箱（可檢視）
    g[10][32] = "L"
    g[15][18] = "O"  # 十字軍道交匯處青岩噴泉
    g[22][16] = "]"  # 軍令與懸賞布告欄
    g[12][16] = "V"  # 軍需補給篷車

    # 6) 建築擺放（先核心地標與功能設施，再滿城營房民居）
    buildings: list[dict] = []
    occupied: set[tuple[int, int]] = set()
    counter = [0]

    # 騎士學院主樓（東北校場正北高台，門前即為 lm_knight_academy）
    add_building(buildings, occupied, g, "b_gate_academy", "騎士學院主樓", "blue", "bldg_rh_knight_academy", 24, 3, 5, 4, door_x=26, base_ch="#")
    knight_lm_pos = (26, 7)

    # 帝國冒險者總會（北大道西側緊鄰中軸）
    add_building(buildings, occupied, g, "b_gate_g", "帝國冒險者總會", "blue", "bldg_rh_guild", 13, 4, 4, 3, door_x=15, door_ch="g")
    # 軍團戰馬廄（校場東側）
    add_building(buildings, occupied, g, "b_gate_stable", "騎士團戰馬廄", "slate", "bldg_rh_stable", 30, 4, 4, 3, door_x=32, door_ch="P")
    # 騎士團營房長屋（東南軍營區）
    add_building(buildings, occupied, g, "b_gate_barracks_1", "第一衛戍營房", "slate", "bldg_rh_barracks", 22, 18, 4, 3, door_x=24)
    # 帝國金獅旅店（東南主街）
    add_building(buildings, occupied, g, "b_gate_i", "帝國金獅旅店", "blue", "bldg_rh_inn", 27, 18, 4, 3, door_x=29, door_ch="i")
    # 鐵鷹酒館（中軸西南主街）
    add_building(buildings, occupied, g, "b_gate_t", "鐵鷹酒館", "red", "bldg_rh_tavern", 13, 18, 4, 3, door_x=15, door_ch="t")

    # 萊茵河西岸：龍息軍械鐵匠鋪（緊貼中央主道 y=14）、皇家軍需雜貨（緊貼北大道 y=7）、皇家刻印工坊（緊貼南大道 y=21）
    add_building(buildings, occupied, g, "b_gate_f", "龍息軍械鐵匠鋪", "slate", "bldg_rh_smithy", 3, 11, 4, 3, door_x=5, door_ch="f")
    add_building(buildings, occupied, g, "b_gate_s", "皇家軍需雜貨", "steel", "bldg_rh_shop", 3, 4, 4, 3, door_x=5, door_ch="s")
    add_building(buildings, occupied, g, "b_gate_x", "皇家刻印工坊", "red", "bldg_rh_carver", 3, 18, 4, 3, door_x=5, door_ch="x")

    # 待售完整建模騎士石宅（中軸西側緊貼中央主道 y=14）
    lot_b = add_building(buildings, occupied, g, "b_gate_lot", "待售・騎士軍官石宅", "blue", "house_rh_lot_knight", 13, 12, 3, 2, door_x=14, base_ch="#")
    # 補一棟西岸營房與中軸騎士宅
    add_building(buildings, occupied, g, "b_gate_barracks_2", "西橋頭衛戍營房", "slate", "bldg_rh_barracks", 13, 9, 4, 2, door_x=15)
    fill_rect(g, 13, 11, 16, 11, ",")

    # 街坊高密度自動鋪滿軍營與石宅（全部底邊嚴格緊貼門前大道或支巷）
    fill_residential_strip(buildings, occupied, g, "b_gate", counter, 21, 23, 5, 2, "garrison")
    fill_residential_strip(buildings, occupied, g, "b_gate", counter, 7, 9, 5, 2, "garrison")
    fill_residential_strip(buildings, occupied, g, "b_gate", counter, 7, 9, 12, 2, "garrison")
    fill_residential_strip(buildings, occupied, g, "b_gate", counter, 7, 9, 19, 2, "garrison")
    fill_residential_strip(buildings, occupied, g, "b_gate", counter, 31, 33, 19, 2, "garrison")
    fill_residential_strip(buildings, occupied, g, "b_gate", counter, 3, 9, 23, 2, "garrison")
    fill_residential_strip(buildings, occupied, g, "b_gate", counter, 24, 33, 23, 2, "garrison")
    # 西岸與中軸沿途點綴軍需物資、柏樹列陣、露天軍需攤位與橋頭火盆，消除空草皮感
    g[10][3] = "V"; g[10][4] = "L"; g[10][5] = "b"
    g[17][13] = "q"; g[17][15] = "q"
    g[17][22] = "V"; g[17][25] = "L"; g[17][27] = "b"
    for tx, ty in ((3, 3), (8, 3), (12, 3), (22, 3), (34, 3), (35, 10), (35, 12), (3, 17), (35, 19), (35, 24)):
        if g[ty][tx] == "`":
            g[ty][tx] = "^"

    # 軍事視覺大道具：甕城大門、演武校場木樁/箭靶/武器架、雙頭鷹戰旗、烈焰火盆、橋頭守衛石像
    add_prop(area_key, "fortress_gate", 16.4, 24.1, 4.2, 3.0, z_bias=25)
    add_prop(area_key, "imperial_banner_navy", 15.6, 22.8, 0.9, 1.8)
    add_prop(area_key, "imperial_banner_navy", 21.5, 22.8, 0.9, 1.8)
    add_prop(area_key, "iron_brazier", 16.4, 23.2, 0.8, 1.3)
    add_prop(area_key, "iron_brazier", 20.8, 23.2, 0.8, 1.3)
    # 萊茵河主橋橋頭雙旗＋火盆
    add_prop(area_key, "imperial_banner_crimson", 12.1, 13.0, 0.8, 1.6)
    add_prop(area_key, "imperial_banner_navy", 9.1, 13.0, 0.8, 1.6)
    add_prop(area_key, "iron_brazier", 9.2, 16.4, 0.72, 1.15)
    add_prop(area_key, "iron_brazier", 12.2, 16.4, 0.72, 1.15)
    # 演武大校場軍事裝備群（雙排木樁、三組箭靶、三座武器架、雙軍旗與石像）
    add_prop(area_key, "training_dummy", 23.0, 9.4, 0.9, 1.2)
    add_prop(area_key, "training_dummy", 24.4, 9.4, 0.9, 1.2)
    add_prop(area_key, "training_dummy", 25.8, 9.4, 0.9, 1.2)
    add_prop(area_key, "archery_target", 29.0, 9.4, 1.0, 1.2)
    add_prop(area_key, "archery_target", 30.5, 9.4, 1.0, 1.2)
    add_prop(area_key, "archery_target", 32.0, 9.4, 1.0, 1.2)
    add_prop(area_key, "weapon_rack", 22.6, 11.4, 1.2, 1.1)
    add_prop(area_key, "weapon_rack", 27.4, 11.4, 1.2, 1.1)
    add_prop(area_key, "weapon_rack", 31.4, 11.4, 1.2, 1.1)
    add_prop(area_key, "imperial_banner_crimson", 23.6, 6.2, 0.85, 1.7)
    add_prop(area_key, "imperial_banner_navy", 28.6, 6.2, 0.85, 1.7)
    add_prop(area_key, "statue_sentinel", 16.2, 6.0, 0.85, 1.45)
    add_prop(area_key, "iron_brazier", 16.5, 13.4, 0.75, 1.2)
    add_prop(area_key, "iron_brazier", 20.7, 13.4, 0.75, 1.2)

    block = {
        "id": "gate",
        "name": "{town}・城門兵營區",
        "grid": ["".join(r) for r in g],
        "links": {"1": "avenue", "2": "lower"},
        "doors": orig_doors,
        "buildings": buildings,
        "lots": [{
            "x": lot_b["door"]["x"],
            "y": lot_b["door"]["y"],
            "street": {"x": lot_b["door"]["x"], "y": lot_b["door"]["y"] + 1},
            "district": "townhouse",
        }],
    }
    return block, {"lm_knight_academy": {"area": area_key, "x": knight_lm_pos[0], "y": knight_lm_pos[1]}}


# ==============================================================================
# 2. rhineburg/avenue — 帝國大道 (40x28)
#    5 格寬凱旋閱兵大道 + 雙頭鷹檢閱台廣場 + 帝國軍械院龍息鍛爐堡 + 帝國法師學院尖塔
# ==============================================================================
def build_avenue_block(orig_doors: dict):
    W, H = 40, 28
    area_key = "rhineburg/avenue"
    g = make_grid(W, H, "`")
    draw_star_fort_perimeter(g, moat_width=1)

    # 內環馬道
    fill_rect(g, 2, 2, W - 3, 2, ",")
    fill_rect(g, 2, H - 3, W - 3, H - 3, ",")
    fill_rect(g, 2, 2, 2, H - 3, ",")
    fill_rect(g, W - 3, 2, W - 3, H - 3, ",")

    # 縱貫南北 4 格寬「凱旋閱兵大道」(x=18..21)
    fill_rect(g, 18, 2, 21, H - 3, ".")
    # 橫向中央主軍道 (y=14..16)：西口 1 回城門兵營區
    fill_rect(g, 2, 14, W - 3, 16, ".")
    # 北商街 (y=8..9) 與南商街 (y=21..22)
    fill_rect(g, 2, 8, W - 3, 9, ".")
    fill_rect(g, 2, 21, W - 3, 22, ".")
    # 東西縱巷
    fill_rect(g, 10, 3, 10, H - 4, ",")
    fill_rect(g, 29, 3, 29, H - 4, ",")

    # 中央「帝國雙頭鷹凱旋檢閱廣場」(x=14..25, y=11..17)
    fill_rect(g, 14, 11, 25, 17, ":")
    g[15][19] = "O"  # 廣場南中軸噴泉
    g[11][19] = "["  # 檢閱台石基（由大型道具 parade_dais 呈現）
    g[11][20] = "["

    # 跨區城門：西 1 回 gate，北 3 通 noble
    g[15][1] = "1"
    g[15][0] = "+"
    g[14][0] = "+"
    g[14][1] = "."
    g[1][19] = "3"
    g[0][19] = "+"
    g[0][20] = "+"
    g[1][20] = "."

    # 東翼「帝國軍械院・龍息鍛爐露天裝運與試兵場」(x=30..36, y=10..13)
    fill_rect(g, 30, 10, 36, 13, ":")
    g[10][30] = "y"
    g[10][36] = "y"
    g[12][31] = "V"  # 鋼料軍需篷車
    g[12][35] = "L"  # 龍息鋼料箱
    g[11][35] = "b"  # 淬火鐵箍桶
    g[17][15] = "]"  # 帝國軍令告示板
    g[17][24] = "q"  # 閱兵道南側軍需市集攤
    g[17][26] = "q"

    buildings: list[dict] = []
    occupied: set[tuple[int, int]] = set()
    counter = [0]

    # 東翼核心：帝國軍械院・龍息鍛爐堡 (lm_imperial_armory)
    add_building(buildings, occupied, g, "b_avenue_armory", "帝國軍械院（龍息鍛爐）", "slate", "bldg_rh_imperial_armory", 31, 4, 5, 4, door_x=33)
    armory_lm_pos = (33, 8)
    # 軍械院護衛營房
    add_building(buildings, occupied, g, "b_avenue_barracks_e", "軍械院近衛營房", "slate", "bldg_rh_barracks", 31, 18, 5, 3, door_x=33)

    # 西翼核心：帝國法師學院藍灰尖塔（與騎士學院並稱雙巔峰）
    add_building(buildings, occupied, g, "b_avenue_mage_academy", "帝國法師學院", "blue", "bldg_rh_mage_academy", 4, 4, 5, 4, door_x=6)
    # 帝國聖輝大教堂（閱兵道西北側）
    add_building(buildings, occupied, g, "b_avenue_c", "帝國聖輝大教堂", "blue", "bldg_rh_temple", 12, 4, 5, 4, door_x=14, door_ch="c")
    # 冠冕珠寶閣（閱兵道東北側）
    add_building(buildings, occupied, g, "b_avenue_j", "冠冕珠寶閣", "blue", "bldg_rh_jeweler", 23, 5, 4, 3, door_x=25, door_ch="j")

    # 帝國法師秘坊（法師學院正南）
    add_building(buildings, occupied, g, "b_avenue_m", "帝國法師秘坊", "blue", "bldg_rh_magic", 4, 11, 4, 3, door_x=6, door_ch="m")
    # 帝都禮服裁縫店（西南主街）
    add_building(buildings, occupied, g, "b_avenue_d", "帝都禮服裁縫店", "steel", "bldg_rh_tailor", 12, 18, 4, 3, door_x=14, door_ch="d")
    # 軍團刺青屋（東南主街）
    add_building(buildings, occupied, g, "b_avenue_k", "軍團刺青屋", "slate", "bldg_rh_tattoo", 23, 18, 4, 3, door_x=25, door_ch="k")
    # 灰鷹情報屋（西南隱秘後巷）
    add_building(buildings, occupied, g, "b_avenue_e", "灰鷹情報屋", "slate", "bldg_rh_informant", 4, 18, 4, 3, door_x=6, door_ch="e")

    # 待售完整建模帝國大道石宅（緊貼中央主道 y=14）
    lot_b = add_building(buildings, occupied, g, "b_avenue_lot", "待售・凱旋大道石宅", "blue", "house_rh_lot_knight", 26, 12, 3, 2, door_x=27)

    # 鋪滿其餘街坊青石官宅與商宅（全部底邊緊貼門前大道／橫街）
    fill_residential_strip(buildings, occupied, g, "b_avenue", counter, 11, 13, 12, 2, "avenue")
    fill_residential_strip(buildings, occupied, g, "b_avenue", counter, 3, 9, 23, 2, "avenue")
    fill_residential_strip(buildings, occupied, g, "b_avenue", counter, 11, 17, 23, 2, "avenue")
    fill_residential_strip(buildings, occupied, g, "b_avenue", counter, 22, 28, 23, 2, "avenue")
    fill_residential_strip(buildings, occupied, g, "b_avenue", counter, 30, 36, 23, 2, "avenue")
    fill_residential_strip(buildings, occupied, g, "b_avenue", counter, 27, 28, 6, 2, "avenue")
    # 沿街點綴皇家柏樹與綠籬
    for tx, ty in ((3, 3), (9, 3), (11, 3), (22, 3), (28, 3), (36, 3), (9, 11), (9, 18), (28, 18), (36, 18)):
        if g[ty][tx] == "`":
            g[ty][tx] = "^"

    # 凱旋閱兵大道對稱戰旗＋火盆＋雙頭鷹檢閱台＋軍械院裝備架＆試兵靶
    add_prop(area_key, "parade_dais", 18.1, 9.2, 3.8, 3.0, z_bias=20)
    for fx, col in ((14.2, "navy"), (24.9, "navy"), (14.2, "crimson"), (24.9, "crimson")):
        fy = 10.6 if col == "navy" else 16.0
        add_prop(area_key, f"imperial_banner_{col}", fx, fy, 0.9, 1.8)
    for by in (4.5, 12.6, 19.2, 23.0):
        add_prop(area_key, "iron_brazier", 17.2, by, 0.72, 1.15)
        add_prop(area_key, "iron_brazier", 22.0, by, 0.72, 1.15)
    add_prop(area_key, "statue_sentinel", 17.2, 6.2, 0.85, 1.45)
    add_prop(area_key, "statue_sentinel", 22.0, 6.2, 0.85, 1.45)
    add_prop(area_key, "weapon_rack", 30.2, 9.6, 1.15, 1.05)
    add_prop(area_key, "weapon_rack", 34.4, 9.6, 1.15, 1.05)
    add_prop(area_key, "training_dummy", 32.6, 10.5, 0.9, 1.2)
    add_prop(area_key, "imperial_banner_crimson", 30.4, 6.2, 0.85, 1.7)
    add_prop(area_key, "imperial_banner_crimson", 36.0, 6.2, 0.85, 1.7)

    block = {
        "id": "avenue",
        "name": "{town}・帝國大道",
        "grid": ["".join(r) for r in g],
        "links": {"1": "gate", "3": "noble"},
        "doors": orig_doors,
        "buildings": buildings,
        "lots": [{
            "x": lot_b["door"]["x"],
            "y": lot_b["door"]["y"],
            "street": {"x": lot_b["door"]["x"], "y": lot_b["door"]["y"] + 1},
            "district": "townhouse",
        }],
    }
    return block, {"lm_imperial_armory": {"area": area_key, "x": armory_lm_pos[0], "y": armory_lm_pos[1]}}


# ==============================================================================
# 3. rhineburg/lower — 下城區 (34x26)
#    萊茵河西岸工坊碼頭＋舊下水道暗渠鐵柵＋紅絨俱樂部＋舒筋按摩館＋密集市民窄巷
# ==============================================================================
def build_lower_block(orig_doors: dict):
    W, H = 34, 26
    area_key = "rhineburg/lower"
    g = make_grid(W, H, "`")
    draw_star_fort_perimeter(g, moat_width=1)

    # 萊茵河支渠貫穿西側 (x=8..9)
    fill_rect(g, 8, 1, 9, H - 2, "~")

    # 內環巷與縱橫街網
    fill_rect(g, 2, 2, W - 3, 2, ",")
    fill_rect(g, 2, H - 3, W - 3, H - 3, ",")
    fill_rect(g, 2, 2, 2, H - 3, ",")
    fill_rect(g, W - 3, 2, W - 3, H - 3, ",")

    fill_rect(g, 2, 12, W - 3, 14, ".")     # 中央橫主街（東通 gate 2）
    fill_rect(g, 2, 6, W - 3, 7, ",")       # 北工坊街
    fill_rect(g, 2, 19, W - 3, 20, ",")     # 南酒巷
    fill_rect(g, 17, 3, 19, H - 4, ".")     # 中央縱街
    fill_rect(g, 26, 3, 26, H - 4, ",")     # 東支巷

    # 跨渠石橋
    for by in (6, 7, 12, 13, 14, 19, 20):
        g[by][8] = "+"
        g[by][9] = "+"

    # 東口 2 回城門兵營區
    g[13][W - 2] = "2"
    g[13][W - 1] = "+"
    g[12][W - 1] = "+"
    g[12][W - 2] = "."

    # 下城集市小廣場 (x=15..21, y=11..15)
    fill_rect(g, 15, 11, 21, 15, ":")
    g[13][18] = "O"
    g[11][16] = "q"  # 露天雜貨棚攤
    g[11][20] = "q"
    g[15][11] = "b"  # 河岸酒桶
    g[15][12] = "L"  # 下城貨箱

    buildings: list[dict] = []
    occupied: set[tuple[int, int]] = set()
    counter = [0]

    # 紅絨俱樂部與緊鄰的下城舒筋按摩館（完整呼應地標設定「娼館隔壁的按摩店」）
    add_building(buildings, occupied, g, "b_lower_a", "紅絨俱樂部", "red", "bldg_rh_brothel", 11, 16, 4, 3, door_x=13, door_ch="a")
    add_building(buildings, occupied, g, "b_lower_massage", "下城舒筋按摩館", "red", "bldg_rh_massage", 20, 16, 4, 3, door_x=22)
    massage_lm_pos = (22, 19)
    g[19][22] = "."

    # 帝國金獅旅店、鐵鷹酒館、帝都禮服裁縫店（全部緊貼 y=12 主街／y=11 廣場）
    add_building(buildings, occupied, g, "b_lower_t", "鐵鷹酒館（下城）", "red", "bldg_rh_tavern", 11, 9, 4, 3, door_x=13, door_ch="t")
    add_building(buildings, occupied, g, "b_lower_i", "帝國金獅旅店（下城）", "blue", "bldg_rh_inn", 21, 9, 4, 3, door_x=23, door_ch="i")
    add_building(buildings, occupied, g, "b_lower_d", "帝都禮服裁縫店（下城）", "steel", "bldg_rh_tailor", 27, 9, 4, 3, door_x=29, door_ch="d")

    # 待售下城石木雅宅（緊貼 y=12 主街）
    lot_b = add_building(buildings, occupied, g, "b_lower_lot", "待售・河岸工坊石屋", "slate", "house_rh_lot_knight", 3, 10, 3, 2, door_x=4)

    # 密集下城工坊民居鋪滿所有街區（底邊嚴格貼緊 y=6, y=19, y=23 巷道）
    fill_residential_strip(buildings, occupied, g, "b_lower", counter, 3, 7, 4, 2, "lower")
    fill_residential_strip(buildings, occupied, g, "b_lower", counter, 11, 16, 4, 2, "lower")
    fill_residential_strip(buildings, occupied, g, "b_lower", counter, 20, 30, 4, 2, "lower")
    fill_residential_strip(buildings, occupied, g, "b_lower", counter, 3, 7, 17, 2, "lower")
    fill_residential_strip(buildings, occupied, g, "b_lower", counter, 27, 30, 17, 2, "lower")
    fill_residential_strip(buildings, occupied, g, "b_lower", counter, 3, 7, 21, 2, "lower")
    fill_residential_strip(buildings, occupied, g, "b_lower", counter, 11, 16, 21, 2, "lower")
    fill_residential_strip(buildings, occupied, g, "b_lower", counter, 20, 30, 21, 2, "lower")

    # 下城暗渠鐵柵氛圍（河岸北側，呼應鐵十字軍火庫下水道）＋火盆＋酒桶
    add_prop(area_key, "sewer_grate", 8.0, 2.2, 2.0, 1.5, z_bias=10)
    add_prop(area_key, "iron_brazier", 14.8, 11.4, 0.7, 1.1)
    add_prop(area_key, "iron_brazier", 21.4, 11.4, 0.7, 1.1)
    add_prop(area_key, "imperial_banner_crimson", 10.6, 15.2, 0.8, 1.6)

    block = {
        "id": "lower",
        "name": "{town}・下城區",
        "grid": ["".join(r) for r in g],
        "links": {"2": "gate"},
        "doors": orig_doors,
        "buildings": buildings,
        "lots": [{
            "x": lot_b["door"]["x"],
            "y": lot_b["door"]["y"],
            "street": {"x": lot_b["door"]["x"], "y": lot_b["door"]["y"] + 1},
            "district": "cottage",
        }],
    }
    return block, {"lm_lower_massage": {"area": area_key, "x": massage_lm_pos[0], "y": massage_lm_pos[1]}}


# ==============================================================================
# 4. rhineburg/noble — 貴族區 (34x26)
#    內城哨卡禮儀御道＋深藍瓦勛貴大宅群＋伯爵夫人沙龍＋聖輝大教堂分堂＋待售勛貴莊園
# ==============================================================================
def build_noble_block(orig_doors: dict):
    W, H = 34, 26
    area_key = "rhineburg/noble"
    g = make_grid(W, H, "`")
    draw_star_fort_perimeter(g, moat_width=1)

    # 內環御苑巡邏道
    fill_rect(g, 2, 2, W - 3, 2, ",")
    fill_rect(g, 2, H - 3, W - 3, H - 3, ",")
    fill_rect(g, 2, 2, 2, H - 3, ",")
    fill_rect(g, W - 3, 2, W - 3, H - 3, ",")

    # 縱貫中軸 4 格寬禮儀御道 (x=15..18)：南 3 回大道，北 4 通皇宮
    fill_rect(g, 15, 2, 18, H - 3, ".")
    fill_rect(g, 16, 2, 17, H - 3, "r")  # 中央深藍金邊儀禮毯
    # 橫向勛貴林蔭大道
    fill_rect(g, 2, 8, W - 3, 9, ".")
    fill_rect(g, 2, 17, W - 3, 18, ".")
    fill_rect(g, 8, 3, 8, H - 4, ",")
    fill_rect(g, 25, 3, 25, H - 4, ",")

    # 中央勛貴噴泉庭園廣場 (x=12..21, y=11..15)
    fill_rect(g, 12, 11, 21, 15, ":")
    g[13][16] = "O"
    # 規整皇家柏樹與綠籬點綴
    for tx, ty in ((12, 11), (21, 11), (12, 15), (21, 15), (14, 21), (19, 21)):
        g[ty][tx] = "^"

    # 南 3 回 avenue，北 4 通 palace
    g[H - 2][16] = "3"
    g[H - 1][16] = "+"
    g[H - 1][17] = "+"
    g[H - 2][17] = "."
    g[1][16] = "4"
    g[0][16] = "+"
    g[0][17] = "+"
    g[1][17] = "."

    buildings: list[dict] = []
    occupied: set[tuple[int, int]] = set()
    counter = [0]

    # 帝國聖輝大教堂（貴族區東北）
    add_building(buildings, occupied, g, "b_noble_c", "帝國聖輝大教堂（內城）", "blue", "bldg_rh_temple", 20, 4, 5, 4, door_x=22, door_ch="c")
    # 伯爵夫人的沙龍（lm_wives_salon，貴族區西北雅邸）
    add_building(buildings, occupied, g, "b_noble_salon", "伯爵夫人的沙龍雅邸", "blue", "bldg_rh_salon", 9, 4, 5, 4, door_x=11)
    salon_lm_pos = (11, 8)
    # 克勞澤伯爵大宅＆將軍府邸＆近衛軍營房（底邊嚴格貼緊 y=17 橫道與 y=23 內環道）
    add_building(buildings, occupied, g, "b_noble_krause", "克勞澤伯爵府邸", "slate", "house_rh_villa_slate", 3, 14, 4, 3, door_x=5)
    add_building(buildings, occupied, g, "b_noble_general_w", "將軍勛貴官邸", "blue", "house_rh_villa_navy", 26, 14, 5, 3, door_x=28)
    add_building(buildings, occupied, g, "b_noble_guard", "內城近衛哨所營房", "slate", "bldg_rh_barracks", 3, 20, 4, 3, door_x=5)
    # 增設四棟勛貴官邸與私兵演武廳，填充中段綠地，打造森嚴貴族府邸區
    add_building(buildings, occupied, g, "b_noble_mansion_nw", "元帥家族石邸", "blue", "house_rh_town_navy", 3, 10, 4, 2, door_x=5)
    fill_rect(g, 3, 12, 7, 12, ",")
    add_building(buildings, occupied, g, "b_noble_mansion_ne", "帝國樞密官邸", "gold", "house_rh_town_slate", 26, 10, 4, 2, door_x=28)
    fill_rect(g, 26, 12, 30, 12, ",")
    # 勛貴私兵演武小庭 (x=9..11, y=11..15) 與 (x=22..24, y=11..15) 鋪廣場磚
    fill_rect(g, 9, 11, 11, 15, ":")
    fill_rect(g, 22, 11, 24, 15, ":")

    # 待售完整建模勛貴大莊園 (manor，門前 y=23 內環道)
    lot_b = add_building(buildings, occupied, g, "b_noble_lot", "待售・帝都勛貴莊園", "slate", "house_rh_lot_manor", 26, 20, 4, 3, door_x=28)

    # 鋪滿其餘勛貴府邸（底邊嚴格貼緊 y=8 橫道與 y=23 內環道）
    fill_residential_strip(buildings, occupied, g, "b_noble", counter, 3, 7, 6, 2, "noble")
    fill_residential_strip(buildings, occupied, g, "b_noble", counter, 26, 30, 6, 2, "noble")
    fill_residential_strip(buildings, occupied, g, "b_noble", counter, 9, 14, 21, 2, "noble")
    fill_residential_strip(buildings, occupied, g, "b_noble", counter, 19, 24, 21, 2, "noble")
    # 庭院對稱柏樹與鐵柵點綴
    for tx, ty in ((3, 3), (7, 3), (26, 3), (30, 3), (9, 19), (24, 19)):
        if g[ty][tx] == "`":
            g[ty][tx] = "^"

    # 禮儀御道戰旗、石像、火盆與將軍私兵演武裝備
    for by in (4.5, 11.2, 16.0, 21.8):
        add_prop(area_key, "imperial_banner_navy", 14.3, by, 0.85, 1.7)
        add_prop(area_key, "imperial_banner_navy", 19.0, by, 0.85, 1.7)
    add_prop(area_key, "statue_sentinel", 14.5, 9.2, 0.9, 1.5)
    add_prop(area_key, "statue_sentinel", 18.8, 9.2, 0.9, 1.5)
    add_prop(area_key, "iron_brazier", 14.4, 19.6, 0.72, 1.15)
    add_prop(area_key, "iron_brazier", 19.0, 19.6, 0.72, 1.15)
    add_prop(area_key, "training_dummy", 9.6, 12.2, 0.9, 1.2)
    add_prop(area_key, "weapon_rack", 22.5, 12.2, 1.15, 1.05)

    block = {
        "id": "noble",
        "name": "{town}・貴族區",
        "zone": "noble",
        "grid": ["".join(r) for r in g],
        "links": {"3": "avenue", "4": "palace"},
        "doors": orig_doors,
        "buildings": buildings,
        "lots": [{
            "x": lot_b["door"]["x"],
            "y": lot_b["door"]["y"],
            "street": {"x": lot_b["door"]["x"], "y": lot_b["door"]["y"] + 1},
            "district": "manor",
        }],
    }
    return block, {
        "lm_wives_salon": {"area": area_key, "x": salon_lm_pos[0], "y": salon_lm_pos[1]},
        "lm_krause_manor": {"area": area_key, "x": 5, "y": 17},
    }


# ==============================================================================
# 5. rhineburg/palace — 帝國議會與皇宮堡壘 (34x26)
#    雙格護城河星堡孤島＋帝國議會皇宮主殿＋四大軍團參謀偏殿（霜盾/金獅/灰狼/白棋）＋檢閱大廣場
# ==============================================================================
def build_palace_block():
    W, H = 34, 26
    area_key = "rhineburg/palace"
    g = make_grid(W, H, "`")
    # 雙格寬護城河孤島星堡！
    draw_star_fort_perimeter(g, moat_width=2)

    # 內環近衛巡防道
    fill_rect(g, 3, 3, W - 4, 3, ",")
    fill_rect(g, 3, H - 4, W - 4, H - 4, ",")
    fill_rect(g, 3, 3, 3, H - 4, ",")
    fill_rect(g, W - 4, 3, W - 4, H - 4, ",")

    # 壯闊「帝國大檢閱廣場」(x=9..24, y=10..18)
    fill_rect(g, 9, 10, 24, 18, ":")
    # 中軸 4 格寬深藍金邊御毯大道 (x=15..18)
    fill_rect(g, 15, 9, 18, H - 4, ".")
    fill_rect(g, 16, 9, 17, H - 4, "r")
    # 橫向偏殿連廊大道
    fill_rect(g, 4, 11, W - 5, 12, ".")
    fill_rect(g, 4, 19, W - 5, 20, ".")

    # 南門禮儀雙軌大石拱橋 (4 回 noble)
    g[H - 3][16] = "4"
    g[H - 3][17] = "."
    for my in (H - 2, H - 1):
        g[my][16] = "+"
        g[my][17] = "+"

    # 皇宮庭園噴泉與檢閱儀式台基
    g[15][11] = "O"
    g[15][22] = "O"
    g[13][16] = "["  # 檢閱台基座（由大型道具 parade_dais 覆蓋）
    g[13][17] = "["
    for tx, ty in ((9, 10), (24, 10), (9, 18), (24, 18)):
        g[ty][tx] = "^"

    buildings: list[dict] = []
    occupied: set[tuple[int, int]] = set()

    # 正北居中高台：帝國議會與皇宮主殿（奧托三世＆宰相艾蕾諾拉）
    add_building(buildings, occupied, g, "b_palace_main", "帝國議會皇宮主殿", "blue", "bldg_rh_citadel_palace", 14, 4, 6, 5, door_x=17)

    # 左右對稱「四大軍團參謀偏殿」（底邊嚴格貼緊 y=11 與 y=19 連廊大道）
    add_building(buildings, occupied, g, "b_palace_wing_0", "霜盾・第一軍團參謀殿", "blue", "bldg_rh_palace_wing_navy", 5, 7, 5, 4, door_x=7)
    add_building(buildings, occupied, g, "b_palace_wing_1", "金獅・第二軍團參謀殿", "red", "bldg_rh_palace_wing_crimson", 24, 7, 5, 4, door_x=26)
    add_building(buildings, occupied, g, "b_palace_wing_2", "灰狼・第三軍團參謀殿", "red", "bldg_rh_palace_wing_crimson", 5, 15, 4, 4, door_x=7)
    add_building(buildings, occupied, g, "b_palace_wing_3", "白棋・第四軍團參謀殿", "blue", "bldg_rh_palace_wing_navy", 25, 15, 4, 4, door_x=27)

    # 主殿左右護衛箭樓偏館與皇家戰馬廄
    add_building(buildings, occupied, g, "b_palace_chancery_w", "宰相府文書偏館", "blue", "house_rh_town_navy", 10, 7, 3, 2, door_x=11)
    add_building(buildings, occupied, g, "b_palace_chancery_e", "帝國軍機處偏館", "slate", "house_rh_town_slate", 21, 7, 3, 2, door_x=22)
    fill_rect(g, 10, 9, 13, 9, ":")
    fill_rect(g, 20, 9, 23, 9, ":")

    # 南翼左右皇家近衛軍營房（底邊嚴格貼緊 y=22 內環道）
    add_building(buildings, occupied, g, "b_palace_guard_w", "皇家近衛西營房", "slate", "bldg_rh_barracks", 6, 20, 5, 2, door_x=8)
    add_building(buildings, occupied, g, "b_palace_guard_e", "皇家近衛東營房", "slate", "bldg_rh_barracks", 23, 20, 5, 2, door_x=25)
    # 皇宮庭園柏樹與軍儀裝飾
    for tx, ty in ((4, 5), (29, 5), (4, 13), (29, 13), (12, 20), (21, 20)):
        if g[ty][tx] == "`":
            g[ty][tx] = "^"

    # 皇宮檢閱大廣場軍事重器與儀仗列陣
    add_prop(area_key, "fortress_gate", 14.9, 21.1, 4.2, 3.0, z_bias=25)
    add_prop(area_key, "parade_dais", 15.1, 11.2, 3.8, 3.0, z_bias=18)
    for bx in (13.4, 20.0):
        add_prop(area_key, "imperial_banner_navy", bx, 9.2, 0.9, 1.8)
        add_prop(area_key, "imperial_banner_crimson", bx, 15.6, 0.9, 1.8)
        add_prop(area_key, "iron_brazier", bx, 12.2, 0.75, 1.25)
        add_prop(area_key, "iron_brazier", bx, 18.6, 0.75, 1.25)
    for bx in (10.2, 22.8):
        add_prop(area_key, "imperial_banner_navy", bx, 11.4, 0.85, 1.7)
        add_prop(area_key, "iron_brazier", bx, 16.8, 0.72, 1.15)
    add_prop(area_key, "weapon_rack", 11.5, 20.4, 1.1, 1.0)
    add_prop(area_key, "weapon_rack", 21.3, 20.4, 1.1, 1.0)
    add_prop(area_key, "statue_sentinel", 14.3, 19.2, 0.9, 1.5)
    add_prop(area_key, "statue_sentinel", 18.9, 19.2, 0.9, 1.5)
    add_prop(area_key, "statue_sentinel", 12.8, 7.6, 0.85, 1.45)
    add_prop(area_key, "statue_sentinel", 20.2, 7.6, 0.85, 1.45)

    return {
        "id": "palace",
        "name": "{town}・{palace}",
        "zone": "palace",
        "grid": ["".join(r) for r in g],
        "links": {"4": "noble"},
        "doors": {},
        "buildings": buildings,
    }


def verify_block(block: dict):
    """嚴格驗收：零門面堵死、全功能門／跨區連接／待售房均可從入口 BFS 到達。"""
    grid = block["grid"]
    h, w = len(grid), len(grid[0])
    walkable_chars = {".", ",", ":", "+", "r", "E", "1", "2", "3", "4", "P"} | set(block.get("doors", {}).keys())

    # 1. 檢查每個建築正門前方 (door.x, door.y+1) 均開放可走
    for b in block.get("buildings", []):
        dx, dy = b["door"]["x"], b["door"]["y"]
        assert 0 <= dy + 1 < h and 0 <= dx < w, f"{block['id']} {b['id']} door out of bounds"
        front = grid[dy + 1][dx]
        assert front in (".", ",", ":", "+", "r", "E", "1", "2", "3", "4"), (
            f"{block['id']} {b['id']} ({b['name']}) door ({dx},{dy}) front cell is '{front}'"
        )

    # 2. 從第一個可行走入口出發 BFS，檢查所有門／link／待售房門前皆可到達
    starts = []
    targets = []
    for y in range(h):
        for x in range(w):
            ch = grid[y][x]
            if ch in ("E", "1", "2", "3", "4"):
                starts.append((x, y))
                targets.append((f"link:{ch}", x, y))
            elif ch in block.get("doors", {}) or ch == "P":
                targets.append((f"door:{ch}", x, y))
    for lot in block.get("lots", []):
        targets.append(("lot", lot["street"]["x"], lot["street"]["y"]))

    assert starts, f"{block['id']} has no entrance"
    vis = {starts[0]}
    q = deque([starts[0]])
    while q:
        cx, cy = q.popleft()
        for nx, ny in ((cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)):
            if 0 <= nx < w and 0 <= ny < h and (nx, ny) not in vis and grid[ny][nx] in walkable_chars:
                vis.add((nx, ny))
                q.append((nx, ny))

    for label, tx, ty in targets:
        assert (tx, ty) in vis, f"{block['id']} unreachable {label} at ({tx},{ty})"


def render_preview(blocks: list[dict]):
    COLOR = {
        "~": (34, 72, 114),
        "=": (88, 98, 112),
        "[": (52, 62, 78),
        ".": (132, 142, 156),
        ",": (106, 114, 126),
        ":": (152, 166, 186),
        "+": (166, 174, 186),
        "r": (146, 38, 44),
        "`": (74, 106, 72),
        "#": (54, 68, 96),
        "O": (76, 152, 212),
        "^": (46, 86, 52),
        "y": (60, 64, 72),
    }
    scale = 12
    pad = 16
    cols = 3
    max_w = max(len(b["grid"][0]) for b in blocks) * scale
    max_h = max(len(b["grid"]) for b in blocks) * scale + 24
    rows = (len(blocks) + cols - 1) // cols
    canvas = Image.new("RGB", (cols * (max_w + pad) + pad, rows * (max_h + pad) + pad), (20, 24, 34))
    draw = ImageDraw.Draw(canvas)
    for i, b in enumerate(blocks):
        r, c = divmod(i, cols)
        ox = pad + c * (max_w + pad)
        oy = pad + r * (max_h + pad)
        draw.text((ox, oy), f"{b['id']} ({len(b['grid'][0])}x{len(b['grid'])}, {len(b['buildings'])} bldgs)", fill=(240, 206, 112))
        gy0 = oy + 18
        for y, row in enumerate(b["grid"]):
            for x, ch in enumerate(row):
                col = COLOR.get(ch, (230, 188, 72) if ch in ("E", "1", "2", "3", "4") else (196, 84, 68))
                draw.rectangle([ox + x * scale, gy0 + y * scale, ox + (x + 1) * scale - 1, gy0 + (y + 1) * scale - 1], fill=col)
    canvas.save(PREVIEW_DIR / "rhineburg_layout_preview.png", "PNG")


def main():
    maps = json.loads(MAPS_PATH.read_text(encoding="utf-8"))
    rb = maps["maps"]["rhineburg"]
    old_by_id = {b["id"]: b for b in rb["blocks"]}
    indoor_blocks = [b for b in rb["blocks"] if b.get("indoor")]

    gate_b, lm1 = build_gate_block(old_by_id["gate"]["doors"])
    ave_b, lm2 = build_avenue_block(old_by_id["avenue"]["doors"])
    low_b, lm3 = build_lower_block(old_by_id["lower"]["doors"])
    nob_b, lm4 = build_noble_block(old_by_id["noble"]["doors"])
    pal_b = build_palace_block()

    outdoor = [gate_b, ave_b, low_b, nob_b, pal_b]
    for b in outdoor:
        verify_block(b)

    rb["blocks"] = outdoor + indoor_blocks
    MAPS_PATH.write_text(json.dumps(maps, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    # 同步更新 landmarks.json 中的萊茵堡 4 個地標座標
    lm_updates = {**lm1, **lm2, **lm3, **lm4}
    lm_data = json.loads(LANDMARKS_PATH.read_text(encoding="utf-8"))
    lm_list = lm_data["landmarks"] if isinstance(lm_data, dict) and "landmarks" in lm_data else lm_data
    updated_lms = []
    for item in lm_list:
        if item.get("id") in lm_updates:
            item["at"] = lm_updates[item["id"]]
            updated_lms.append(item["id"])
    LANDMARKS_PATH.write_text(json.dumps(lm_data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    # 寫出建築對映表與軍事大型道具清單供前端直接使用
    OUT_ASSETS.mkdir(parents=True, exist_ok=True)
    (OUT_ASSETS / "building_map.json").write_text(json.dumps(BUILDING_SPRITE_MAP, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    (OUT_ASSETS / "prop_layout.json").write_text(json.dumps(AREA_PROPS, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    render_preview(outdoor)
    total_bldgs = sum(len(b["buildings"]) for b in outdoor)
    total_props = sum(len(v) for v in AREA_PROPS.values())
    print(f"SUCCESS: 5 outdoor blocks + {len(indoor_blocks)} indoor blocks, total_buildings={total_bldgs}, custom_military_props={total_props}, landmarks_updated={updated_lms}")


if __name__ == "__main__":
    main()

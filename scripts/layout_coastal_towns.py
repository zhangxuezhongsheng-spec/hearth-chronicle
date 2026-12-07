"""
双子沿岸市井小镇——沿海渡口（Coast Ferry）与珊瑚湾镇（Coral Bay）差异化布局生成器：
严格执行「先定海域与栈桥 → 再铺蜿蜒市井道路 → 再泊亲切渡船/渔舟 → 最后沿街铺开市井木石屋」：
1. 沿海渡口（温带灰青雾海・西陆东海・孤礁老灯塔渡口）：
   - coast_ferry/ferry (34x26): 东侧大片灰青雾海 + 东北孤礁小岛矗立海伦婆婆「渡口老灯塔」(lm_ferry_lighthouse) +
     3 条参差旧木栈桥 + 5 艘渡船/渔舟 + 蜿蜒湿润卵石鱼市街 + 7 大设施 + 晒网架 + 1 栋全建模待售水手宅；
   - coast_ferry/village (32x24): 东侧静谧潮水渔澳 + 小栈桥 + 3 艘小船 + 蜿蜒海风渔村乡道 + 3 大设施 + 1 栋待售屋。
2. 珊瑚湾镇（热带翡翠浅海珊瑚礁・北陆南湾・金白沙滩采珠渔镇）：
   - coral_bay/docks (36x26): 南半部翡翠松石绿浅海（水下隐约粉珊瑚）+ 弯曲金白沙滩 + 露出水面的珊瑚小礁洲 +
     2 条浅木栈桥 + 6 艘采珠帆船/小舟 + Y字形椰林镇道 + 彩布珍珠海鲜鱼市 + 6 大设施 + 1 栋待售海屋；
   - coral_bay/town (32x24): 东南角翡翠海灵祈福浅湾 + 2 艘祈福小舟 + 金顶白石「海灵祠」(lm_sea_spirit_shrine) +
     3 大设施 + 1 栋待售白石小屋 + 热带椰林彩屋群。
"""
import json
import math
import random
from collections import deque
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(r"C:\Users\ASUS\Desktop\埃隆迪亚大陆\source")
MAPS_PATH = ROOT / "data" / "world" / "maps.json"
LM_PATH = ROOT / "data" / "world" / "landmarks.json"
OUT_CF = ROOT / "public" / "sprites" / "coast_ferry"
OUT_CB = ROOT / "public" / "sprites" / "coral_bay"
PREVIEW = ROOT / "scripts" / "_preview"

WALKABLE = set(".,:+`rE1234$q'")
DOOR_CHARS = set("itfdgsjmeackx")


class CoastalTownCanvas:
    def __init__(self, w: int, h: int, seed: int):
        self.w = w
        self.h = h
        self.rng = random.Random(seed)
        self.grid = [["`" for _ in range(w)] for _ in range(h)]
        self.buildings: list[dict] = []
        self.building_sprites: dict[str, str] = {}
        self.occupied: set[tuple[int, int]] = set()
        self.reserved: set[tuple[int, int]] = set()
        self.main_roads: set[tuple[int, int]] = set()
        self.pier_orient: dict[tuple[int, int], str] = {}

    def in_bounds(self, x: int, y: int) -> bool:
        return 0 <= x < self.w and 0 <= y < self.h

    def set_cell(self, x: int, y: int, ch: str):
        if self.in_bounds(x, y):
            self.grid[y][x] = ch

    def get_cell(self, x: int, y: int) -> str:
        return self.grid[y][x] if self.in_bounds(x, y) else "~"

    def paint_rect(self, x0: int, y0: int, x1: int, y1: int, ch: str, reserve: bool = True):
        for y in range(max(0, y0), min(self.h, y1 + 1)):
            for x in range(max(0, x0), min(self.w, x1 + 1)):
                self.grid[y][x] = ch
                if reserve:
                    self.reserved.add((x, y))
                if ch in (".", "+", "r", ":"):
                    self.main_roads.add((x, y))

    def paint_curve_road(self, pts: list[tuple[int, int]], ch: str = ".", radius: float = 1.05, reserve: bool = True):
        for i in range(len(pts) - 1):
            x0, y0 = pts[i]
            x1, y1 = pts[i + 1]
            steps = max(abs(x1 - x0), abs(y1 - y0)) * 3 + 1
            for s in range(steps + 1):
                t = s / steps
                px, py = x0 + (x1 - x0) * t, y0 + (y1 - y0) * t
                for dy in range(-2, 3):
                    for dx in range(-2, 3):
                        gx, gy = int(round(px)) + dx, int(round(py)) + dy
                        if 1 <= gx < self.w - 1 and 1 <= gy < self.h - 1 and math.hypot(gx - px, gy - py) <= radius:
                            if self.grid[gy][gx] != "~":
                                self.grid[gy][gx] = ch
                                if reserve:
                                    self.reserved.add((gx, gy))
                                if ch in (".", "+", "r", ":"):
                                    self.main_roads.add((gx, gy))

    def paint_pier_ns(self, x_left: int, y0: int, y1: int, width: int = 2):
        for y in range(y0, y1 + 1):
            for dx in range(width):
                x = x_left + dx
                if self.in_bounds(x, y):
                    self.grid[y][x] = "+"
                    self.reserved.add((x, y))
                    self.main_roads.add((x, y))
                    self.pier_orient[(x, y)] = "ns"

    def paint_pier_ew(self, x0: int, x1: int, y_top: int, height: int = 2):
        for x in range(x0, x1 + 1):
            for dy in range(height):
                y = y_top + dy
                if self.in_bounds(x, y):
                    self.grid[y][x] = "+"
                    self.reserved.add((x, y))
                    self.main_roads.add((x, y))
                    self.pier_orient[(x, y)] = "mid" if (x, y) in self.pier_orient else "ew"

    def place_boat(self, sid: str, name: str, sprite_key: str, x0: int, y0: int, sw: int, sh: int):
        cells = []
        for y in range(y0, y0 + sh):
            for x in range(x0, x0 + sw):
                assert self.in_bounds(x, y) and self.grid[y][x] == "~", f"Boat {sid} at ({x},{y}) not on water (got '{self.get_cell(x,y)}')"
                assert (x, y) not in self.occupied, f"Boat {sid} overlaps at ({x},{y})"
                self.occupied.add((x, y))
                cells.append([x, y])
        self.buildings.append({"id": sid, "name": name, "roof": "blue", "cells": cells})
        self.building_sprites[sid] = sprite_key

    def can_place_building(self, x0: int, y0: int, bw: int, bh: int, *, allow_tree: bool = False) -> bool:
        if x0 < 1 or y0 < 1 or x0 + bw > self.w - 1 or y0 + bh > self.h - 2:
            return False
        for y in range(y0, y0 + bh):
            for x in range(x0, x0 + bw):
                if (x, y) in self.occupied or (x, y) in self.reserved:
                    return False
                c = self.grid[y][x]
                if c in ("~", "+", "=", "[", "O", "E", "1", "2", "r"):
                    return False
                if not allow_tree and c == "^":
                    return False
        door_x, fy = x0 + bw // 2, y0 + bh
        if (door_x, fy) in self.occupied:
            return False
        fc = self.grid[fy][door_x]
        if fc in ("~", "^", "=", "[", "O", "H", "#", "h") or fc in DOOR_CHARS:
            return False
        for b in self.buildings:
            bd = b.get("door")
            if bd and y0 <= bd["y"] + 1 <= y0 + bh and x0 <= bd["x"] < x0 + bw:
                return False
        return True

    def place_building(
        self,
        bid: str,
        name: str,
        roof: str,
        sprite_key: str,
        x0: int,
        y0: int,
        bw: int,
        bh: int,
        *,
        door_char: str | None = None,
        has_door_coord: bool = True,
        door_dx: int | None = None,
        front_tile: str = ".",
        force: bool = False,
    ) -> dict:
        if not force:
            assert self.can_place_building(x0, y0, bw, bh, allow_tree=True), f"Cannot place {bid} at ({x0},{y0}) {bw}x{bh}"
        cells = []
        for y in range(y0, y0 + bh):
            for x in range(x0, x0 + bw):
                self.grid[y][x] = "#"
                self.occupied.add((x, y))
                cells.append([x, y])
        dx = (bw // 2) if door_dx is None else door_dx
        door_x, door_y = x0 + dx, y0 + bh - 1
        if door_char:
            self.grid[door_y][door_x] = door_char
        elif bid.endswith("_manor"):
            self.grid[door_y][door_x] = "H"
        elif has_door_coord:
            self.grid[door_y][door_x] = "h"

        if self.in_bounds(door_x, door_y + 1):
            cur = self.grid[door_y + 1][door_x]
            if cur not in ("+", "r", "1", "2", "E", "~") and cur not in DOOR_CHARS and (door_x, door_y + 1) not in self.occupied:
                self.grid[door_y + 1][door_x] = front_tile
            self.reserved.add((door_x, door_y + 1))
            if door_char:
                for ox in (-1, 1):
                    if self.in_bounds(door_x + ox, door_y + 1) and self.grid[door_y + 1][door_x + ox] != "~":
                        self.reserved.add((door_x + ox, door_y + 1))
                        if self.grid[door_y + 1][door_x + ox] in ("`", "(", "'") and (door_x + ox, door_y + 1) not in self.occupied:
                            self.grid[door_y + 1][door_x + ox] = front_tile
        entry: dict = {"id": bid, "name": name, "roof": roof, "cells": cells}
        if has_door_coord or door_char:
            entry["door"] = {"x": door_x, "y": door_y}
        self.buildings.append(entry)
        self.building_sprites[bid] = sprite_key
        return entry

    def connect_to_road(self, sx: int, sy: int, road_char: str = ",", reserve: bool = False):
        if not self.in_bounds(sx, sy):
            return
        q = deque([(sx, sy)])
        prev: dict[tuple[int, int], tuple[int, int] | None] = {(sx, sy): None}
        target = None
        while q:
            cx, cy = q.popleft()
            if (cx, cy) in self.main_roads:
                target = (cx, cy)
                break
            for nx, ny in ((cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)):
                if not self.in_bounds(nx, ny) or (nx, ny) in prev:
                    continue
                c = self.grid[ny][nx]
                if c in ("~", "O", "H", "#", "h", "^", "=", "[") or c in DOOR_CHARS or (nx, ny) in self.occupied:
                    continue
                prev[(nx, ny)] = (cx, cy)
                q.append((nx, ny))
        if target:
            cur = prev[target]
            while cur and cur != (sx, sy):
                cx, cy = cur
                if self.grid[cy][cx] in ("`", "(", "'"):
                    self.grid[cy][cx] = road_char
                if reserve:
                    self.reserved.add((cx, cy))
                cur = prev[cur]

    def populate_houses(self, prefix: str, start_idx: int, specs: list, target_count: int, *, max_x: int | None = None, max_y: int | None = None) -> int:
        placed, idx = 0, start_idx
        xlim = self.w - 3 if max_x is None else min(self.w - 3, max_x)
        ylim = self.h - 3 if max_y is None else min(self.h - 3, max_y)
        for pass_id in (0, 1):
            cands = [(x, y) for y in range(2, ylim) for x in range(2, xlim) if self.grid[y][x] in ("`", "(", "'")]
            self.rng.shuffle(cands)
            for x0, y0 in cands:
                if placed >= target_count:
                    break
                base = specs[(idx + placed) % len(specs)]
                tries = [base] + ([s for s in specs if s[0] == 2][:1] if base[0] > 2 else [])
                for bw, bh, sp, rf, nm in tries:
                    if not self.can_place_building(x0, y0, bw, bh):
                        continue
                    door_x, fy = x0 + bw // 2, y0 + bh
                    if self.grid[fy][door_x] not in (".", ",", ":", "`", "(", "'"):
                        continue
                    if pass_id == 0:
                        if not any(self.in_bounds(door_x + dx, fy + dy) and self.grid[fy + dy][door_x + dx] in (".", ",", ":", "+") for dx, dy in ((0, 0), (0, 1), (-1, 0), (1, 0))):
                            continue
                    if any((xx, y0 - 1) in self.occupied or (xx, y0 + bh) in self.occupied for xx in range(x0 - 1, x0 + bw + 1)):
                        continue
                    bid = f"{prefix}_{idx}"
                    fch = "." if self.grid[fy][door_x] == "." else ","
                    self.place_building(bid, nm, rf, sp, x0, y0, bw, bh, front_tile=fch, force=True)
                    self.connect_to_road(door_x, fy, road_char=",")
                    idx += 1
                    placed += 1
                    break
        return idx

    def sprinkle(self, tree_rate: float = 0.08, bush_rate: float = 0.16):
        for y in range(1, self.h - 1):
            for x in range(1, self.w - 1):
                if self.grid[y][x] != "`" or (x, y) in self.reserved or (x, y) in self.occupied:
                    continue
                if any(b.get("door") and b["door"]["x"] == x and b["door"]["y"] + 1 == y for b in self.buildings):
                    continue
                r = self.rng.random()
                if r < tree_rate:
                    adj_r = sum(1 for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)) if self.in_bounds(x + dx, y + dy) and self.grid[y + dy][x + dx] in (".", "+"))
                    if adj_r <= 1:
                        self.grid[y][x] = "^"
                elif r < tree_rate + bush_rate:
                    self.grid[y][x] = "("

    def verify_and_heal(self, start: tuple[int, int], must_reach: list[tuple[int, int]], label: str):
        sx, sy = start
        assert self.grid[sy][sx] in WALKABLE, f"[{label}] start {start} not walkable ({self.grid[sy][sx]})"

        def bfs():
            vis = {(sx, sy)}
            q = deque([(sx, sy)])
            while q:
                cx, cy = q.popleft()
                for nx, ny in ((cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)):
                    if self.in_bounds(nx, ny) and (nx, ny) not in vis and self.grid[ny][nx] in WALKABLE and (nx, ny) not in self.occupied:
                        vis.add((nx, ny))
                        q.append((nx, ny))
            return vis

        vis = bfs()
        for pt in must_reach:
            assert pt in vis, f"[{label}] CRITICAL: point {pt} (char={self.grid[pt[1]][pt[0]]}) NOT reachable from {start}!"
        healed = 0
        for y in range(self.h):
            for x in range(self.w):
                if self.grid[y][x] in WALKABLE and (x, y) not in self.occupied and (x, y) not in vis:
                    self.grid[y][x] = "^"
                    healed += 1
        ships = sum(1 for b in self.buildings if b["id"].startswith("b_ship_"))
        print(f"[{label}] OK: {self.w}x{self.h}, buildings={len(self.buildings)-ships}, boats={ships}, reachable={len(vis)}, healed={healed}")

    def grid_lines(self) -> list[str]:
        return ["".join(row) for row in self.grid]


# ============================================================
# 一、沿海渡口（Coast Ferry）—— 西陆东海 + 孤礁老灯塔 + 温带烟火渔村
# ============================================================
def build_coast_ferry_ferry() -> tuple[CoastalTownCanvas, list[dict], dict]:
    d = CoastalTownCanvas(34, 26, seed=901)
    # STEP 1: 先定「西陆东海」自然海岸线 + 东北孤礁灯塔小岛！
    for y in range(d.h):
        # 锯齿起伏的东岸礁石岸线（x >= shore_x 为灰青雾海 '~'）
        shore_x = 22 + int(round(1.8 * math.sin(y * 0.32)))
        for x in range(d.w):
            if x >= shore_x:
                d.grid[y][x] = "~"
            elif x >= shore_x - 2:
                d.grid[y][x] = "'"  # 湿润灰褐卵石海滩
    # 东北孤礁灯塔小岛 (x=27..31, y=4..8)！海伦婆婆守了三十年的孤岛老灯塔！
    for y in range(4, 9):
        for x in range(27, 32):
            d.grid[y][x] = "'" if (x in (27, 31) or y in (4, 8)) else "."
    # 外围海风松林（保留西官道 E 与北村路 1）
    for x in range(23):
        d.set_cell(x, 0, "^")
        d.set_cell(x, d.h - 1, "^")
    for y in range(d.h):
        d.set_cell(0, y, "^")

    # STEP 2: 焦油旧木栈桥：一条细长老栈桥连上孤礁灯塔岛，三条参差渔人栈桥伸向东海！
    d.paint_pier_ew(19, 26, 7, height=2)   # 通往孤礁老灯塔岛的老木栈桥！
    d.paint_pier_ew(19, 29, 13, height=2)  # 中央主渡口客船栈桥！
    d.paint_pier_ew(19, 27, 19, height=2)  # 南侧渔民补网卸鱼栈桥！

    # STEP 3: 先铺设蜿蜒有烟火气的市井卵石渡口路网！
    # 西门 E(0,12..13) 进来 -> 略带弯曲的湿润主街 -> 东岸鱼市小广场 -> 连接三道栈桥与北村道 1(11..12,0)
    d.paint_curve_road([(1, 13), (9, 13), (15, 14), (19, 14)], ".", radius=1.08)
    d.paint_curve_road([(11, 1), (11, 7), (12, 13), (12, 21)], ".", radius=1.05)
    d.paint_curve_road([(19, 7), (19, 14), (19, 20)], ".", radius=1.05)  # 东岸海滨观潮路
    d.paint_curve_road([(5, 7), (19, 7)], ".", radius=0.95)
    d.paint_curve_road([(5, 20), (19, 20)], ".", radius=0.95)
    d.paint_curve_road([(5, 7), (5, 20)], ",", radius=0.88)

    for y in (12, 13):
        d.set_cell(0, y, "E"); d.reserved.add((0, y))
        d.set_cell(1, y, "."); d.reserved.add((1, y))
    for x in (11, 12):
        d.set_cell(x, 0, "1"); d.reserved.add((x, 0))
        d.set_cell(x, 1, "."); d.reserved.add((x, 1))

    # STEP 4: 东海栈桥旁停泊接地气的渡海帆船、驳货渔船与小木舟（5 艘！）
    d.place_boat("b_ship_cf_0", "跨海定期渡船・晨鷗號", "ship_cf_ferry_boat", 26, 15, 4, 2)
    d.place_boat("b_ship_cf_1", "沿海漁船・鹹風號", "ship_cf_sloop_l", 25, 10, 3, 2)
    d.place_boat("b_ship_cf_2", "沿海漁船・銀鯡號", "ship_cf_sloop_r", 24, 21, 3, 2)
    d.place_boat("b_ship_cf_3", "漁民小木舟", "ship_cf_rowboat_r", 29, 19, 2, 2)
    d.place_boat("b_ship_cf_4", "守塔婆婆小舟", "ship_cf_rowboat_l", 29, 1, 2, 2)

    # STEP 5: 孤礁岛上矗立 AI 海苔老灯塔守塔石屋 + 岸上 7 大设施 + 1 栋全建模待售水手宅！
    b_lh = d.place_building("b_ferry_lighthouse", "渡口老燈塔", "blue", "bldg_cf_lighthouse", 28, 5, 3, 2, door_dx=2, front_tile=".", force=True)
    lh_lm = {"area": "coast_ferry/ferry", "x": b_lh["door"]["x"], "y": b_lh["door"]["y"] + 1}
    d.set_cell(lh_lm["x"], lh_lm["y"], "."); d.reserved.add((lh_lm["x"], lh_lm["y"]))
    # 把灯塔门口与栈桥连稳
    d.paint_rect(27, 7, 30, 8, ".")

    d.place_building("b_ferry_g", "渡口護航分會", "gold", "bldg_cf_guild", 14, 3, 4, 3, door_char="g", door_dx=2, front_tile=".", force=True)
    d.place_building("b_ferry_i", "燈塔望海旅店", "blue", "bldg_cf_inn", 14, 9, 4, 3, door_char="i", door_dx=2, front_tile=".", force=True)
    d.place_building("b_ferry_t", "海鹽水手酒館", "red", "bldg_cf_tavern", 14, 16, 4, 2, door_char="t", door_dx=2, front_tile=".", force=True)
    d.place_building("b_ferry_s", "海運補給雜貨", "brown", "bldg_cf_shop", 7, 16, 3, 2, door_char="s", door_dx=1, front_tile=".", force=True)
    d.place_building("b_ferry_f", "船釘鐵匠鋪", "slate", "bldg_cf_smithy", 7, 3, 3, 2, door_char="f", door_dx=1, front_tile=".", force=True)
    d.place_building("b_ferry_d", "帆布裁縫鋪", "green", "bldg_cf_tailor", 6, 9, 3, 2, door_char="d", door_dx=1, front_tile=".", force=True)
    d.place_building("b_ferry_k", "刺青工坊", "green", "bldg_cf_tattoo", 2, 16, 3, 2, door_char="k", door_dx=1, front_tile=".", force=True)

    b_lot = d.place_building("b_ferry_house_0", "水手石基宅", "brown", "bldg_cf_lot_house", 2, 3, 3, 3, front_tile=".", force=True)
    lot_st = {"x": b_lot["door"]["x"], "y": b_lot["door"]["y"] + 1}
    d.set_cell(lot_st["x"], lot_st["y"], ".")
    d.connect_to_road(lot_st["x"], lot_st["y"], road_char=".", reserve=True)

    for b in d.buildings:
        if b.get("door"):
            d.connect_to_road(b["door"]["x"], b["door"]["y"] + 1, road_char=".", reserve=True)

    pool = [
        (2, 2, "bldg_cf_house_moss_2", "green", "漁民曬網屋"),
        (2, 2, "bldg_cf_house_slate_2", "blue", "水手石基宅"),
        (2, 2, "bldg_cf_house_rust_2", "red", "海客歇腳屋"),
        (3, 2, "bldg_cf_house_moss_3", "green", "渡口海風木屋"),
        (3, 2, "bldg_cf_house_slate_3", "blue", "老漁夫石屋"),
    ]
    d.populate_houses("b_ferry_house", 1, pool, target_count=12, max_x=20, max_y=24)

    for b in d.buildings:
        if b.get("door"):
            d.connect_to_road(b["door"]["x"], b["door"]["y"] + 1, road_char=",")

    # 浓浓烟火气：露天鱼市木摊 q + 晒网咸鱼木架 '('（放在东岸卵石滩与屋旁！）+ 宝箱 $
    for sx, sy in ((18, 9), (18, 12), (18, 16), (13, 15), (18, 18), (15, 21)):
        if d.get_cell(sx, sy) in (".", ",", "`", "'") and (sx, sy) not in d.occupied:
            d.set_cell(sx, sy, "q")
    for nx, ny in ((21, 5), (22, 10), (21, 17), (19, 23), (10, 22)):
        if d.get_cell(nx, ny) in ("`", "'", ",") and (nx, ny) not in d.occupied and (nx, ny) not in d.reserved:
            d.set_cell(nx, ny, "(")
    chest = (21, 22)
    d.set_cell(chest[0], chest[1], "$")
    d.set_cell(21, 21, "'")
    d.set_cell(21, 20, "+")
    d.connect_to_road(chest[0], chest[1], road_char=",")

    d.sprinkle(tree_rate=0.07, bush_rate=0.14)
    d.set_cell(lot_st["x"], lot_st["y"], ".")
    d.set_cell(lh_lm["x"], lh_lm["y"], ".")

    must = [(1, 12), (11, 1), (lot_st["x"], lot_st["y"]), (lh_lm["x"], lh_lm["y"]), (29, 13), (27, 19), chest]
    for b in d.buildings:
        if b["id"] in ("b_ferry_g", "b_ferry_i", "b_ferry_t", "b_ferry_s", "b_ferry_f", "b_ferry_d", "b_ferry_k"):
            must.append((b["door"]["x"], b["door"]["y"] + 1))
    d.verify_and_heal((1, 12), must, "coast_ferry/ferry")
    return d, [{"x": b_lot["door"]["x"], "y": b_lot["door"]["y"], "street": lot_st}], lh_lm


def build_coast_ferry_village() -> tuple[CoastalTownCanvas, list[dict]]:
    d = CoastalTownCanvas(32, 24, seed=902)
    # 东侧温柔内凹潮水小渔澳 '~'
    for y in range(d.h):
        shore_x = 24 + int(round(2.5 * math.cos((y - 12) * 0.25)))
        for x in range(d.w):
            if x >= shore_x:
                d.grid[y][x] = "~"
            elif x >= shore_x - 2:
                d.grid[y][x] = "'"
    for x in range(25):
        d.set_cell(x, 0, "^")
        d.set_cell(x, d.h - 1, "^")
    for y in range(d.h):
        d.set_cell(0, y, "^")

    # 渔村小木栈桥 + 3 艘小木舟/渔船
    d.paint_pier_ew(20, 27, 11, height=2)
    d.place_boat("b_ship_cfv_0", "補網小漁船", "ship_cf_sloop_l", 26, 7, 3, 2)
    d.place_boat("b_ship_cfv_1", "村口小木舟", "ship_cf_rowboat_r", 26, 14, 2, 2)
    d.place_boat("b_ship_cfv_2", "趕海小木舟", "ship_cf_rowboat_l", 28, 17, 2, 2)

    # 蜿蜒乡道：南口 1(11..12,23) 进来顺着小坡弯向礼拜堂与渔澳栈桥
    d.paint_curve_road([(11, 22), (11, 15), (14, 11), (21, 11)], ".", radius=1.05)
    d.paint_curve_road([(5, 6), (19, 6), (20, 12), (20, 18)], ".", radius=0.95)
    d.paint_curve_road([(5, 6), (5, 18), (20, 18)], ",", radius=0.90)
    for x in (11, 12):
        d.set_cell(x, 23, "1"); d.reserved.add((x, 23))
        d.set_cell(x, 22, "."); d.reserved.add((x, 22))

    # 3 大设施 + 渡口海风庄园 + 待售屋
    d.place_building("b_village_c", "海風小禮拜堂", "gold", "bldg_cf_chapel", 10, 2, 4, 3, door_char="c", door_dx=2, front_tile=".", force=True)
    d.place_building("b_village_a", "海鷗歇腳樓", "purple", "bldg_cf_brothel", 6, 8, 4, 3, door_char="a", door_dx=2, front_tile=".", force=True)
    d.place_building("b_village_e", "渡口船務情報室", "slate", "bldg_cf_informant", 6, 14, 3, 2, door_char="e", door_dx=1, front_tile=".", force=True)
    d.place_building("b_village_manor", "渡口海風木屋", "blue", "bldg_cf_house_moss_3", 15, 14, 3, 2, front_tile=".", force=True)
    b_lot = d.place_building("b_village_house_0", "水手石基宅", "brown", "bldg_cf_lot_house", 16, 2, 3, 3, front_tile=".", force=True)
    lot_st = {"x": b_lot["door"]["x"], "y": b_lot["door"]["y"] + 1}
    d.set_cell(lot_st["x"], lot_st["y"], ".")
    d.connect_to_road(lot_st["x"], lot_st["y"], road_char=".", reserve=True)

    for b in d.buildings:
        if b.get("door"):
            d.connect_to_road(b["door"]["x"], b["door"]["y"] + 1, road_char=".", reserve=True)

    pool = [
        (2, 2, "bldg_cf_house_moss_2", "green", "漁民曬網屋"),
        (2, 2, "bldg_cf_house_slate_2", "blue", "水手石基宅"),
        (2, 2, "bldg_cf_house_rust_2", "red", "海客歇腳屋"),
        (3, 2, "bldg_cf_house_moss_3", "green", "海風木屋"),
    ]
    d.populate_houses("b_village_house", 1, pool, target_count=12, max_x=21, max_y=21)
    for b in d.buildings:
        if b.get("door"):
            d.connect_to_road(b["door"]["x"], b["door"]["y"] + 1, road_char=",")

    d.set_cell(14, 10, "O")  # 渔村古井广场
    chest = (21, 18)
    d.set_cell(chest[0], chest[1], "$")
    d.connect_to_road(chest[0], chest[1], road_char=",")
    d.sprinkle(tree_rate=0.08, bush_rate=0.18)
    d.set_cell(lot_st["x"], lot_st["y"], ".")

    must = [(11, 22), (lot_st["x"], lot_st["y"]), (27, 11), chest]
    for b in d.buildings:
        if b["id"] in ("b_village_c", "b_village_a", "b_village_e"):
            must.append((b["door"]["x"], b["door"]["y"] + 1))
    d.verify_and_heal((11, 22), must, "coast_ferry/village")
    return d, [{"x": b_lot["door"]["x"], "y": b_lot["door"]["y"], "street": lot_st}]


# ============================================================
# 二、珊瑚湾镇（Coral Bay）—— 北陆南翡翠珊瑚浅海 + 金白沙滩 + 采珠市井渔镇
# ============================================================
def build_coral_bay_docks() -> tuple[CoastalTownCanvas, list[dict]]:
    d = CoastalTownCanvas(36, 26, seed=903)
    # STEP 1: 先定「南侧清澈翡翠珊瑚浅海 '~'」+ 蜿蜒金白沙滩 ''' + 浅海珊瑚小礁洲！
    for x in range(d.w):
        # 柔美波浪形阳光沙滩海岸线（保证 y=15..16 全线宽阔细软金白沙滩，完全不同于沿海渡口的东海竖岸！）
        shore_y = 18 + int(round(1.4 * math.sin(x * 0.25)))
        for y in range(d.h):
            if y >= shore_y:
                d.grid[y][x] = "~"
            elif y >= shore_y - 3:
                d.grid[y][x] = "'"  # 宽阔细软阳光金白沙滩！
    for x in range(d.w):
        d.set_cell(x, 0, "^")
        d.set_cell(x, d.h - 1, "~")
    for y in range(18):
        d.set_cell(0, y, "^")
        d.set_cell(d.w - 1, y, "^")
    # 浅海中央露出一小块迷人白沙珊瑚礁洲 (x=17..19, y=22..23)，用小木栈梯连上水上观廊，玩家可亲步赏珊瑚！
    for y in (22, 23):
        for x in (17, 18, 19):
            d.grid[y][x] = "'"
    d.set_cell(17, 23, "(")
    d.set_cell(19, 23, "(")

    # STEP 2: 从金白沙滩伸出 2 条温暖浅木采珠栈桥 + 水上赏珊瑚连廊 + 6 艘轻巧采珠帆船与渔舟！
    d.paint_pier_ns(10, 14, 23, width=2)
    d.paint_pier_ns(24, 14, 23, width=2)
    d.paint_pier_ew(10, 25, 19, height=2)  # 浅湾水上栈桥散步廊，低头赏水下粉珊瑚！
    d.paint_pier_ns(18, 20, 22, width=1)   # 通往白沙珊瑚礁洲的 1 格小木梯！
    d.place_boat("b_ship_cb_0", "採珠帆船・粉貝號", "ship_cb_sloop_r", 13, 21, 3, 2)
    d.place_boat("b_ship_cb_1", "採珠帆船・碧珊號", "ship_cb_sloop_l", 20, 21, 3, 2)
    d.place_boat("b_ship_cb_2", "遠海補給船・白浪號", "ship_cb_sloop_r", 5, 21, 3, 2)
    d.place_boat("b_ship_cb_3", "採珠小木舟", "ship_cb_rowboat_r", 27, 21, 2, 2)
    d.place_boat("b_ship_cb_4", "淺灣漁舟", "ship_cb_rowboat_l", 17, 17, 2, 2)
    d.place_boat("b_ship_cb_5", "趕海小舟", "ship_cb_rowboat_r", 29, 23, 2, 2)

    # STEP 3: Y 字形热带椰林海风镇道（北门 E(17..18, 0) 分向西南/东南汇入热闹金白沙滩珍珠鱼市！东口 1 通往镇上！）
    d.paint_curve_road([(17, 1), (17, 7), (11, 14)], ".", radius=1.08)
    d.paint_curve_road([(18, 1), (18, 7), (24, 14)], ".", radius=1.08)
    d.paint_curve_road([(4, 14), (34, 14)], ".", radius=1.08)  # 阳光沙滩海滨鱼市大道！
    d.paint_curve_road([(4, 7), (34, 7)], ".", radius=0.98)
    d.paint_curve_road([(4, 7), (4, 14)], ",", radius=0.88)
    d.paint_curve_road([(31, 7), (31, 14)], ",", radius=0.88)

    for x in (17, 18):
        d.set_cell(x, 0, "E"); d.reserved.add((x, 0))
        d.set_cell(x, 1, "."); d.reserved.add((x, 1))
    for y in (13, 14):
        d.set_cell(35, y, "1"); d.reserved.add((35, y))
        d.set_cell(34, y, "."); d.reserved.add((34, y))

    # STEP 4: 6 大港湾设施 + 珊瑚贝壳海屋 + 全建模待售采珠小屋 (lot)！
    d.place_building("b_docks_g", "遠海船隊互助站", "gold", "bldg_cb_guild", 20, 3, 4, 3, door_char="g", door_dx=2, front_tile=".", force=True)
    d.place_building("b_docks_s", "海鹽珍珠雜貨", "brown", "bldg_cb_shop", 12, 3, 3, 2, door_char="s", door_dx=1, front_tile=".", force=True)
    d.place_building("b_docks_t", "珊瑚礁漁夫酒館", "red", "bldg_cb_tavern", 15, 10, 4, 2, door_char="t", door_dx=2, front_tile=".", force=True)
    d.place_building("b_docks_i", "貝殼海風旅店", "blue", "bldg_cb_inn", 25, 9, 4, 3, door_char="i", door_dx=2, front_tile=".", force=True)
    d.place_building("b_docks_f", "漁具鐵匠鋪", "slate", "bldg_cb_smithy", 7, 10, 3, 2, door_char="f", door_dx=1, front_tile=".", force=True)
    d.place_building("b_docks_d", "彩布裁縫小店", "green", "bldg_cb_tailor", 26, 3, 3, 2, door_char="d", door_dx=1, front_tile=".", force=True)
    d.place_building("b_docks_manor", "珊瑚貝殼海屋", "gold", "bldg_cb_manor", 6, 3, 4, 3, front_tile=".", force=True)

    b_lot = d.place_building("b_docks_house_0", "採珠漁民木宅", "brown", "bldg_cb_lot_house", 2, 9, 3, 3, front_tile=".", force=True)
    lot_st = {"x": b_lot["door"]["x"], "y": b_lot["door"]["y"] + 1}
    d.set_cell(lot_st["x"], lot_st["y"], ".")
    d.connect_to_road(lot_st["x"], lot_st["y"], road_char=".", reserve=True)

    for b in d.buildings:
        if b.get("door"):
            d.connect_to_road(b["door"]["x"], b["door"]["y"] + 1, road_char=".", reserve=True)

    pool = [
        (2, 2, "bldg_cb_house_pink_2", "red", "珊瑚貝殼海屋"),
        (2, 2, "bldg_cb_house_turq_2", "blue", "淺灣白石小屋"),
        (2, 2, "bldg_cb_house_gold_2", "gold", "採珠漁民木宅"),
        (3, 2, "bldg_cb_house_pink_3", "red", "粉珊海風居"),
        (3, 2, "bldg_cb_house_turq_3", "blue", "海風補給站"),
    ]
    d.populate_houses("b_docks_house", 1, pool, target_count=12, max_x=34, max_y=14)
    for b in d.buildings:
        if b.get("door"):
            d.connect_to_road(b["door"]["x"], b["door"]["y"] + 1, road_char=",")

    # ★ 阳光沙滩上的绚丽市井灵魂：满排 AI 彩布珍珠海螺水果摊 (`q`)！★
    for sx, sy in ((5, 15), (8, 15), (14, 15), (17, 15), (21, 15), (28, 15), (31, 15), (17, 8)):
        if d.get_cell(sx, sy) in (".", ",", "`", "'") and (sx, sy) not in d.occupied:
            d.set_cell(sx, sy, "q")
    chest = (32, 16)
    d.set_cell(chest[0], chest[1], "$")
    d.connect_to_road(chest[0], chest[1], road_char=",")

    d.sprinkle(tree_rate=0.09, bush_rate=0.18)
    d.set_cell(lot_st["x"], lot_st["y"], ".")

    must = [(17, 1), (34, 14), (lot_st["x"], lot_st["y"]), (10, 23), (24, 23), chest]
    for b in d.buildings:
        if b["id"] in ("b_docks_g", "b_docks_s", "b_docks_t", "b_docks_i", "b_docks_f", "b_docks_d"):
            must.append((b["door"]["x"], b["door"]["y"] + 1))
    d.verify_and_heal((17, 1), must, "coral_bay/docks")
    return d, [{"x": b_lot["door"]["x"], "y": b_lot["door"]["y"], "street": lot_st}]


def build_coral_bay_town() -> tuple[CoastalTownCanvas, list[dict], dict]:
    d = CoastalTownCanvas(32, 24, seed=904)
    # 东南角一弯晶莹剔透的「海灵祈福翡翠浅湾 '~'」+ 金白沙滩 '''
    for y in range(d.h):
        for x in range(d.w):
            dist = math.hypot((x - 30.0) / 1.15, (y - 22.0) / 0.95)
            if dist <= 8.2:
                d.grid[y][x] = "~"
            elif dist <= 10.2:
                d.grid[y][x] = "'"
    for x in range(d.w):
        d.set_cell(x, 0, "^")
    for y in range(d.h):
        d.set_cell(0, y, "^")
        if y < 14:
            d.set_cell(d.w - 1, y, "^")
    for x in range(22):
        d.set_cell(x, d.h - 1, "^")

    # 祈福小栈桥伸入东南海灵浅湾，停泊 2 艘祈福小木舟
    d.paint_pier_ns(23, 14, 19, width=2)
    d.place_boat("b_ship_cbt_0", "海靈祈福小舟", "ship_cb_rowboat_r", 26, 17, 2, 2)
    d.place_boat("b_ship_cbt_1", "採珠小舟", "ship_cb_rowboat_l", 26, 21, 2, 2)

    # 弧形海风镇道：西入口 1(0,12..13) 进来环抱中央海灵祠圣坪，顺弯抵东南祈福浅湾！
    d.paint_rect(12, 10, 19, 14, ".")  # 海灵祠前白石祈福广场
    d.paint_curve_road([(1, 13), (12, 13), (23, 14)], ".", radius=1.08)
    d.paint_curve_road([(6, 5), (24, 5), (25, 13)], ".", radius=0.98)
    d.paint_curve_road([(6, 6), (6, 19), (19, 19)], ",", radius=0.95)
    d.paint_curve_road([(15, 14), (15, 19)], ".", radius=0.95)

    for y in (12, 13):
        d.set_cell(0, y, "1"); d.reserved.add((0, y))
        d.set_cell(1, y, "."); d.reserved.add((1, y))

    # ★ 镇上核心灵魂：AI 精绘金顶白石「海靈祠 / 海靈祈福堂」(b_town_c) + 门前绑定 lm_sea_spirit_shrine！
    b_shrine = d.place_building("b_town_c", "海靈祈福堂", "gold", "bldg_cb_shrine", 13, 6, 5, 4, door_char="c", door_dx=2, front_tile=".", force=True)
    shrine_lm = {"area": "coral_bay/town", "x": b_shrine["door"]["x"], "y": b_shrine["door"]["y"] + 1}
    d.set_cell(shrine_lm["x"], shrine_lm["y"], "."); d.reserved.add((shrine_lm["x"], shrine_lm["y"]))

    d.place_building("b_town_a", "夕照海韻閣", "purple", "bldg_cb_brothel", 20, 8, 4, 3, door_char="a", door_dx=2, front_tile=".", force=True)
    d.place_building("b_town_e", "潮訊情報屋", "slate", "bldg_cb_informant", 7, 9, 3, 2, door_char="e", door_dx=1, front_tile=".", force=True)
    b_lot = d.place_building("b_town_house_0", "採珠漁民木宅", "brown", "bldg_cb_lot_house", 8, 2, 3, 3, front_tile=".", force=True)
    lot_st = {"x": b_lot["door"]["x"], "y": b_lot["door"]["y"] + 1}
    d.set_cell(lot_st["x"], lot_st["y"], ".")
    d.connect_to_road(lot_st["x"], lot_st["y"], road_char=".", reserve=True)

    for b in d.buildings:
        if b.get("door"):
            d.connect_to_road(b["door"]["x"], b["door"]["y"] + 1, road_char=".", reserve=True)

    pool = [
        (2, 2, "bldg_cb_house_pink_2", "red", "珊瑚貝殼海屋"),
        (2, 2, "bldg_cb_house_turq_2", "blue", "淺灣白石小屋"),
        (2, 2, "bldg_cb_house_gold_2", "gold", "採珠漁民木宅"),
        (3, 2, "bldg_cb_house_pink_3", "red", "夕照花屋"),
        (3, 2, "bldg_cb_house_turq_3", "blue", "海風菜園宅"),
    ]
    d.populate_houses("b_town_house", 1, pool, target_count=12, max_x=27, max_y=21)
    for b in d.buildings:
        if b.get("door"):
            d.connect_to_road(b["door"]["x"], b["door"]["y"] + 1, road_char=",")

    for sx, sy in ((13, 12), (18, 12), (21, 14)):
        if d.get_cell(sx, sy) in (".", ",", "`", "'") and (sx, sy) not in d.occupied and (sx, sy) != (shrine_lm["x"], shrine_lm["y"]):
            d.set_cell(sx, sy, "q")
    chest = (19, 18)
    d.set_cell(chest[0], chest[1], "$")
    d.connect_to_road(chest[0], chest[1], road_char=",")

    d.sprinkle(tree_rate=0.09, bush_rate=0.20)
    d.set_cell(lot_st["x"], lot_st["y"], ".")
    d.set_cell(shrine_lm["x"], shrine_lm["y"], ".")

    must = [(1, 12), (lot_st["x"], lot_st["y"]), (shrine_lm["x"], shrine_lm["y"]), (23, 19), chest]
    for b in d.buildings:
        if b["id"] in ("b_town_c", "b_town_a", "b_town_e"):
            must.append((b["door"]["x"], b["door"]["y"] + 1))
    d.verify_and_heal((1, 12), must, "coral_bay/town")
    return d, [{"x": b_lot["door"]["x"], "y": b_lot["door"]["y"], "street": lot_st}], shrine_lm


# ============================================================
# 高清所见即所得双镇预览渲染器
# ============================================================
def render_town_preview(town: str, dist_id: str, d: CoastalTownCanvas, assets_dir: Path, anchors: dict, out_path: Path):
    T = 38
    W, H = d.w * T, d.h * T
    img = Image.new("RGBA", (W, H), (44, 86, 98, 255))

    def load_t(nm):
        return Image.open(assets_dir / "tiles" / f"{nm}.webp").convert("RGBA").resize((T, T), Image.Resampling.LANCZOS)

    def load_p(nm):
        return Image.open(assets_dir / "props" / f"{nm}.webp").convert("RGBA")

    waters = [load_t("water_0"), load_t("water_1"), load_t("water_2")]
    stones = [load_t("stone_0"), load_t("stone_1")]
    plazas = [load_t("plaza_0")]
    alleys = [load_t("alley_0"), load_t("alley_1")]
    grasses = [load_t("grass_0"), load_t("grass_1")]
    sand = load_t("sand_0")
    p_ns_l, p_ns_r, p_ew_t, p_ew_b, p_mid = load_t("pier_ns_l"), load_t("pier_ns_r"), load_t("pier_ew_t"), load_t("pier_ew_b"), load_t("pier_mid")

    if town == "coast_ferry":
        trees = [load_p("pine_0"), load_p("pine_1")]
        bushes = [load_p("net_rack"), load_p("bush_moss"), load_p("bush_moss")]
        stall = load_p("stall_fish")
        fountain = load_p("well_ferry")
    else:
        trees = [load_p("palm_0"), load_p("palm_1")]
        bushes = [load_p("coral_bush_0"), load_p("coral_bush_1")]
        stall = load_p("pearl_stall")
        fountain = load_p("fountain_coral")

    for y in range(d.h):
        for x in range(d.w):
            c = d.grid[y][x]
            hsh = (x * 37 + y * 17) & 255
            if c == "~":
                tile = waters[hsh % 3]
            elif c == "+":
                ori = d.pier_orient.get((x, y), "ew")
                if ori == "mid":
                    tile = p_mid
                elif ori == "ns":
                    rb = x + 1 < d.w and d.grid[y][x + 1] == "+"
                    lb = x > 0 and d.grid[y][x - 1] == "+"
                    tile = p_ns_l if (rb and not lb) else (p_ns_r if (lb and not rb) else p_mid)
                else:
                    db = y + 1 < d.h and d.grid[y + 1][x] == "+"
                    ub = y > 0 and d.grid[y - 1][x] == "+"
                    tile = p_ew_t if (db and not ub) else (p_ew_b if (ub and not db) else p_mid)
            elif c == "'":
                tile = sand
            elif c in (".", "E", "1", "O"):
                tile = plazas[0] if (c == "O" or (town == "coral_bay" and dist_id == "town" and 12 <= x <= 19 and 10 <= y <= 14)) else stones[hsh % len(stones)]
            elif c in (",", "q", "$"):
                tile = alleys[hsh % len(alleys)]
            else:
                tile = grasses[hsh % len(grasses)]
            img.alpha_composite(tile, (x * T, y * T))

    b_by_y: dict[int, list[dict]] = {}
    for b in d.buildings:
        b_by_y.setdefault(max(c[1] for c in b["cells"]), []).append(b)

    for y in range(d.h):
        for x in range(d.w):
            c = d.grid[y][x]
            hsh = (x * 53 + y * 29) & 255
            if c == "^":
                tr = trees[hsh % len(trees)]
                tw = int(T * 1.45)
                th = int(tw * tr.height / tr.width)
                img.alpha_composite(tr.resize((tw, th), Image.Resampling.LANCZOS), (x * T + T // 2 - tw // 2, (y + 1) * T - th + 4))
            elif c == "(":
                sp = bushes[hsh % len(bushes)]
                is_net = (town == "coast_ferry" and hsh % len(bushes) == 0)
                pw = int(T * (1.45 if is_net else 0.92))
                ph = int(pw * sp.height / sp.width)
                img.alpha_composite(sp.resize((pw, ph), Image.Resampling.LANCZOS), (x * T + T // 2 - pw // 2, (y + 1) * T - ph + 2))
            elif c == "q":
                pw = int(T * (1.42 if town == "coral_bay" else 1.20))
                ph = int(pw * stall.height / stall.width)
                img.alpha_composite(stall.resize((pw, ph), Image.Resampling.LANCZOS), (x * T + T // 2 - pw // 2, (y + 1) * T - ph + 3))
            elif c == "O":
                pw = int(T * 1.40)
                ph = int(pw * fountain.height / fountain.width)
                img.alpha_composite(fountain.resize((pw, ph), Image.Resampling.LANCZOS), (x * T + T // 2 - pw // 2, (y + 1) * T - ph + 3))

        for b in b_by_y.get(y, []):
            sp_key = d.building_sprites[b["id"]]
            bim = Image.open(assets_dir / "buildings" / f"{sp_key}.webp").convert("RGBA")
            anc = anchors[sp_key]
            xs = [c[0] for c in b["cells"]]
            ys = [c[1] for c in b["cells"]]
            bw_cells = max(xs) - min(xs) + 1
            extra = 0.72 if sp_key.startswith("ship_") else (0.85 if sp_key in ("bldg_cf_lighthouse", "bldg_cb_shrine") else 0.45)
            tw = int((bw_cells + extra) * T)
            th = int(tw * bim.height / bim.width)
            disp = bim.resize((tw, th), Image.Resampling.LANCZOS)
            if b.get("door"):
                ax, ay = (b["door"]["x"] + 0.5) * T, (b["door"]["y"] + 1.0) * T
            else:
                ax, ay = ((min(xs) + max(xs) + 1) / 2.0) * T, (max(ys) + 1.0) * T
            img.alpha_composite(disp, (int(round(ax - tw * anc["doorAnchorX"])), int(round(ay - th * anc["doorAnchorY"]))))

    ships = sum(1 for b in d.buildings if b["id"].startswith("b_ship_"))
    draw = ImageDraw.Draw(img)
    draw.rectangle([10, 10, 470, 38], fill=(22, 34, 42, 215))
    draw.text((20, 18), f"{town} / {dist_id} ({d.w}x{d.h}, {len(d.buildings)-ships} buildings + {ships} boats)", fill=(240, 248, 250, 255))
    img.save(out_path)


def main():
    PREVIEW.mkdir(parents=True, exist_ok=True)
    cf_anc = json.loads((OUT_CF / "anchors.json").read_text(encoding="utf-8"))
    cb_anc = json.loads((OUT_CB / "anchors.json").read_text(encoding="utf-8"))

    cf_ferry, cf_ferry_lots, lh_lm = build_coast_ferry_ferry()
    cf_vil, cf_vil_lots = build_coast_ferry_village()
    cb_docks, cb_docks_lots = build_coral_bay_docks()
    cb_town, cb_town_lots, shrine_lm = build_coral_bay_town()

    (OUT_CF / "building_map.json").write_text(json.dumps({"ferry": cf_ferry.building_sprites, "village": cf_vil.building_sprites}, indent=2, ensure_ascii=False), encoding="utf-8")
    (OUT_CB / "building_map.json").write_text(json.dumps({"docks": cb_docks.building_sprites, "town": cb_town.building_sprites}, indent=2, ensure_ascii=False), encoding="utf-8")

    # 写回 data/world/maps.json（完整保留全部既有室内房间！）
    maps_raw = json.loads(MAPS_PATH.read_text(encoding="utf-8"))
    cf_by = {b["id"]: b for b in maps_raw["maps"]["coast_ferry"]["blocks"]}
    cf_by["ferry"]["grid"] = cf_ferry.grid_lines()
    cf_by["ferry"]["buildings"] = cf_ferry.buildings
    cf_by["ferry"]["lots"] = cf_ferry_lots
    cf_by["village"]["grid"] = cf_vil.grid_lines()
    cf_by["village"]["buildings"] = cf_vil.buildings
    cf_by["village"]["lots"] = cf_vil_lots

    cb_by = {b["id"]: b for b in maps_raw["maps"]["coral_bay"]["blocks"]}
    cb_by["docks"]["grid"] = cb_docks.grid_lines()
    cb_by["docks"]["buildings"] = cb_docks.buildings
    cb_by["docks"]["lots"] = cb_docks_lots
    cb_by["town"]["grid"] = cb_town.grid_lines()
    cb_by["town"]["buildings"] = cb_town.buildings
    cb_by["town"]["lots"] = cb_town_lots

    MAPS_PATH.write_text(json.dumps(maps_raw, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    # 同步 2 座室外地标到 data/world/landmarks.json
    lm_raw = json.loads(LM_PATH.read_text(encoding="utf-8"))
    for lm in lm_raw.get("landmarks", lm_raw):
        if lm.get("id") == "lm_ferry_lighthouse":
            lm["at"] = lh_lm
        elif lm.get("id") == "lm_sea_spirit_shrine":
            lm["at"] = shrine_lm
    LM_PATH.write_text(json.dumps(lm_raw, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    render_town_preview("coast_ferry", "ferry", cf_ferry, OUT_CF, cf_anc, PREVIEW / "coast_ferry_ferry_preview.png")
    render_town_preview("coast_ferry", "village", cf_vil, OUT_CF, cf_anc, PREVIEW / "coast_ferry_village_preview.png")
    render_town_preview("coral_bay", "docks", cb_docks, OUT_CB, cb_anc, PREVIEW / "coral_bay_docks_preview.png")
    render_town_preview("coral_bay", "town", cb_town, OUT_CB, cb_anc, PREVIEW / "coral_bay_town_preview.png")
    print("Twin coastal towns rebuild complete!")


if __name__ == "__main__":
    main()

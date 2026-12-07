"""
潮汐港（Tidehaven，东海群岛・半月形深水巨港）五区布局生成器：
严格遵循「先定半月海湾海域与长木栈桥 → 再铺环湾海滨大道 → 再泊满远洋商船舰队 → 最后沿路排布海港建筑群」的规划顺序！
- docks (44x32): 超大半月形深水巨港主湾 + 5 条长原木栈桥 + 11 艘泊港远洋商船 + 西岬角潮汐白石灯塔 + 深潮席渡口地标；
- lower (38x28): 东半月湾水手渔港 + 3 条木栈桥 + 6 艘红帆快船/渔船 + 珍珠珊瑚澡堂地标 + 水手街待售屋；
- market (40x28): 内港潮汐运河湾 + 4 艘驳货船 + 七潮万国露天双色篷大集市 + 7 大商馆设施 + 待售商宅；
- noble (36x28): 观海岬角富商别墅区 + 2 艘豪华宝蓝官船 + 七潮议会前广场地标 + 2 栋豪华双层海景待售庄园；
- palace (36x26): 三面环海白石半岛 + 4 艘礼仪官船 + 宝蓝金锚仪礼长毯 + 七面彩旗飘扬的「七潮议会巨厅」。
自动执行零重叠、全五区 4 向 BFS 连通校验、零孤岛、地标同步，导出 building_map.json 并渲染 5 张高清预览图。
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
ASSETS = ROOT / "public" / "sprites" / "tidehaven"
PREVIEW = ROOT / "scripts" / "_preview"

WALKABLE = set(".,:+`rE1234$q'")
DOOR_CHARS = set("itfdgsjmeackx")


class CrescentHarborDistrict:
    """支持半月形深水海湾、长原木栈桥、海上泊船实体与环湾建筑群的港口规划器。"""

    def __init__(self, w: int, h: int, seed: int):
        self.w = w
        self.h = h
        self.rng = random.Random(seed)
        # 初始全铺海岛绿地 '`'
        self.grid = [["`" for _ in range(w)] for _ in range(h)]
        self.buildings: list[dict] = []
        self.building_sprites: dict[str, str] = {}
        self.occupied: set[tuple[int, int]] = set()
        self.reserved: set[tuple[int, int]] = set()
        self.main_roads: set[tuple[int, int]] = set()
        self.pier_orient: dict[tuple[int, int], str] = {}  # 'ns' | 'ew' | 'mid'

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

    def carve_crescent_bay(self, shoreline_fn, *, beach_edge: bool = False):
        """
        根据半月弧线函数 shoreline_fn(x) -> shore_y，把 y >= shore_y 雕琢成湛蓝深水海湾 '~'，
        并沿半月岸线自动铺设宽阔的弧形贝壳白石海滨大道 '.'（真正做到「先定海域、再铺环湾大道」！）
        """
        for x in range(self.w):
            sy = shoreline_fn(x)
            for y in range(self.h):
                if y >= sy:
                    self.grid[y][x] = "~"
                elif y >= sy - 2 and 1 <= x < self.w - 1:
                    # 沿着半月海岸线贴岸铺 2 格宽弧形海滨大道 '.'！
                    self.grid[y][x] = "."
                    self.reserved.add((x, y))
                    self.main_roads.add((x, y))
                elif beach_edge and y == sy - 3 and self.rng.random() < 0.35:
                    self.grid[y][x] = "'"

    def paint_pier_ns(self, x_left: int, y0: int, y1: int, width: int = 2):
        """建一条向深海延伸的南北向原木栈桥 '+'（默认 2 格宽双车道，带系船桩）。"""
        for y in range(y0, y1 + 1):
            for dx in range(width):
                x = x_left + dx
                if self.in_bounds(x, y):
                    self.grid[y][x] = "+"
                    self.reserved.add((x, y))
                    self.main_roads.add((x, y))
                    self.pier_orient[(x, y)] = "ns"
        # 栈桥根部向上接稳海滨大道 '.'
        for dx in range(width):
            x = x_left + dx
            for ry in (y0 - 1, y0 - 2):
                if self.in_bounds(x, ry) and self.grid[ry][x] != "~":
                    self.grid[ry][x] = "."
                    self.reserved.add((x, ry))
                    self.main_roads.add((x, ry))

    def paint_pier_ew(self, x0: int, x1: int, y_top: int, height: int = 2):
        """建一条东西向横向联络原木栈桥 '+'。"""
        for x in range(x0, x1 + 1):
            for dy in range(height):
                y = y_top + dy
                if self.in_bounds(x, y):
                    self.grid[y][x] = "+"
                    self.reserved.add((x, y))
                    self.main_roads.add((x, y))
                    if (x, y) not in self.pier_orient:
                        self.pier_orient[(x, y)] = "ew"
                    else:
                        self.pier_orient[(x, y)] = "mid"

    def place_ship(self, sid: str, name: str, sprite_key: str, x0: int, y0: int, sw: int, sh: int):
        """
        在深水海湾泊位停泊一艘远洋商船/快船/官船/渔船！
        格子底层仍属海域阻挡，通过 b_ship_* 建筑实体自动享受 Y 轴立体景深与鼠标悬停船名！
        """
        cells = []
        for y in range(y0, y0 + sh):
            for x in range(x0, x0 + sw):
                assert self.in_bounds(x, y), f"Ship {sid} out of bounds at ({x},{y})"
                assert self.grid[y][x] == "~", f"Ship {sid} at ({x},{y}) must be on water '~', got '{self.grid[y][x]}'"
                assert (x, y) not in self.occupied, f"Ship {sid} overlaps at ({x},{y})"
                self.occupied.add((x, y))
                cells.append([x, y])
        self.buildings.append({
            "id": sid,
            "name": name,
            "roof": "blue",
            "cells": cells,
        })
        self.building_sprites[sid] = sprite_key

    def can_place_building(self, x0: int, y0: int, bw: int, bh: int, *, allow_tree: bool = False) -> bool:
        if x0 < 1 or y0 < 1 or x0 + bw > self.w - 1 or y0 + bh > self.h - 2:
            return False
        for y in range(y0, y0 + bh):
            for x in range(x0, x0 + bw):
                if (x, y) in self.occupied or (x, y) in self.reserved:
                    return False
                c = self.grid[y][x]
                if c in ("~", "+", "=", "[", "O", "E", "1", "2", "3", "4", "r"):
                    return False
                if not allow_tree and c == "^":
                    return False
        door_x = x0 + bw // 2
        fy = y0 + bh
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
        door_x = x0 + dx
        door_y = y0 + bh - 1
        if door_char:
            self.grid[door_y][door_x] = door_char
        elif bid.endswith("_manor"):
            self.grid[door_y][door_x] = "H"
        elif has_door_coord:
            self.grid[door_y][door_x] = "h"

        if self.in_bounds(door_x, door_y + 1):
            cur = self.grid[door_y + 1][door_x]
            if cur not in ("+", "r", "1", "2", "3", "4", "E", "~") and cur not in DOOR_CHARS and (door_x, door_y + 1) not in self.occupied:
                self.grid[door_y + 1][door_x] = front_tile
            self.reserved.add((door_x, door_y + 1))
            if door_char:
                for ox in (-1, 1):
                    if self.in_bounds(door_x + ox, door_y + 1) and self.grid[door_y + 1][door_x + ox] != "~":
                        self.reserved.add((door_x + ox, door_y + 1))
                        if self.grid[door_y + 1][door_x + ox] in ("`", "(") and (door_x + ox, door_y + 1) not in self.occupied:
                            self.grid[door_y + 1][door_x + ox] = front_tile

        entry: dict = {"id": bid, "name": name, "roof": roof, "cells": cells}
        if has_door_coord or door_char:
            entry["door"] = {"x": door_x, "y": door_y}
        self.buildings.append(entry)
        self.building_sprites[bid] = sprite_key
        return entry

    def connect_point_to_road(self, sx: int, sy: int, road_char: str = ",", reserve: bool = False):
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

    def populate_harbor_houses(
        self,
        prefix: str,
        start_idx: int,
        specs: list[tuple[int, int, str, str, str]],
        target_count: int,
        *,
        max_y: int | None = None,
    ) -> int:
        placed = 0
        idx = start_idx
        y_lim = self.h - 3 if max_y is None else min(self.h - 3, max_y)
        for pass_id in (0, 1):
            cands = []
            for y in range(2, y_lim):
                for x in range(2, self.w - 3):
                    if self.grid[y][x] in ("`", "("):
                        cands.append((x, y))
            self.rng.shuffle(cands)
            for x0, y0 in cands:
                if placed >= target_count:
                    break
                base_spec = specs[(idx + placed) % len(specs)]
                try_specs = [base_spec]
                if base_spec[0] > 2:
                    sm = [s for s in specs if s[0] == 2]
                    if sm:
                        try_specs.append(sm[(idx + placed) % len(sm)])
                for bw, bh, sp, rf, nm in try_specs:
                    if not self.can_place_building(x0, y0, bw, bh, allow_tree=False):
                        continue
                    door_x = x0 + bw // 2
                    fy = y0 + bh
                    if self.grid[fy][door_x] not in (".", ",", ":", "`", "("):
                        continue
                    if pass_id == 0:
                        adj_r = any(
                            self.in_bounds(door_x + dx, fy + dy) and self.grid[fy + dy][door_x + dx] in (".", ",", ":", "+", "r")
                            for dx, dy in ((0, 0), (0, 1), (-1, 0), (1, 0))
                        )
                        if not adj_r:
                            continue
                    if any((xx, y0 - 1) in self.occupied or (xx, y0 + bh) in self.occupied for xx in range(x0, x0 + bw)):
                        continue
                    bid = f"{prefix}_{idx}"
                    fch = "." if self.grid[fy][door_x] == "." else ","
                    self.place_building(bid, nm, rf, sp, x0, y0, bw, bh, front_tile=fch, force=True)
                    self.connect_point_to_road(door_x, fy, road_char=",")
                    idx += 1
                    placed += 1
                    break
        return idx

    def sprinkle_coastal_props(self, palm_rate: float = 0.08, bush_rate: float = 0.16):
        for y in range(1, self.h - 1):
            for x in range(1, self.w - 1):
                if self.grid[y][x] != "`" or (x, y) in self.reserved or (x, y) in self.occupied:
                    continue
                if any(b.get("door") and b["door"]["x"] == x and b["door"]["y"] + 1 == y for b in self.buildings):
                    continue
                r = self.rng.random()
                if r < palm_rate:
                    adj_r = sum(1 for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)) if self.in_bounds(x + dx, y + dy) and self.grid[y + dy][x + dx] in (".", "+", "r"))
                    if adj_r <= 1:
                        self.grid[y][x] = "^"
                elif r < palm_rate + bush_rate:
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

        vis2 = bfs()
        unr = [(x, y) for y in range(self.h) for x in range(self.w) if self.grid[y][x] in WALKABLE and (x, y) not in self.occupied and (x, y) not in vis2]
        assert not unr, f"[{label}] Unreachable remain: {unr[:5]}"
        ships_n = sum(1 for b in self.buildings if b["id"].startswith("b_ship_"))
        print(f"[{label}] OK: {self.w}x{self.h}, land_bldgs={len(self.buildings)-ships_n}, ships={ships_n}, reachable={len(vis2)}, healed={healed}")

    def grid_lines(self) -> list[str]:
        return ["".join(row) for row in self.grid]


# ============================================================
# 潮汐港五大海港城区定制构建（严格：先海湾栈桥 -> 再道路 -> 再停船 -> 再建城！）
# ============================================================

def build_docks() -> tuple[CrescentHarborDistrict, dict]:
    """
    1. 潮汐港・港區（44x32）—— 超大半月形深水巨港主湾 + 5 条长原木栈桥 + 11 艘泊港远洋大商船 + 西岬角潮汐灯塔！
    """
    d = CrescentHarborDistrict(44, 32, seed=801)

    # ===== STEP 1: 先设计超大「半月形深水海湾」海域 =====
    # 弧线方程：中央最深向北凹至 y=17，向东西两翼优雅弧弯伸展至 y=25（西岬角托起白石灯塔，东岬角护卫海湾！）
    def shore_fn(x: int) -> int:
        nx = (x - 21.5) / 18.5
        if x <= 5:
            return 27  # 西灯塔半岛巨岩岬角伸入海湾！
        if x >= 39:
            return 25  # 东防波堤岬角！
        curve = 17.2 + 8.2 * (nx * nx)
        return int(round(curve))

    d.carve_crescent_bay(shore_fn, beach_edge=True)
    # 最底行外海全蓝
    for x in range(d.w):
        d.set_cell(x, d.h - 1, "~")
        d.set_cell(x, d.h - 2, "~")
    # 西岬角灯塔外围白石防波石堤
    for y in range(18, 27):
        d.set_cell(0, y, "=")
        d.reserved.add((0, y))
    # 北边缘椰林护岸
    for x in range(d.w):
        d.set_cell(x, 0, "^")
    for y in range(0, 18):
        d.set_cell(0, y, "^")
        d.set_cell(d.w - 1, y, "^")

    # ===== STEP 2: 建 5 座伸向深水半月湾的长原木栈桥 + 横向联络栈桥！ =====
    d.paint_pier_ns(9, 20, 28, width=2)     # 1号西远洋栈桥
    d.paint_pier_ns(15, 17, 29, width=2)    # 2号中西亚大栈桥
    d.paint_pier_ns(21, 16, 29, width=2)    # 3号中央「深潮席主渡口」旗舰栈桥！
    d.paint_pier_ns(27, 17, 29, width=2)    # 4号中东远洋栈桥
    d.paint_pier_ns(33, 20, 28, width=2)    # 5号东渔商栈桥
    # 中段横向原木联络栈桥（把 5 座栈桥串成超壮观的水上码头大道，玩家可以一路沿着木栈桥看遍所有巨轮！）
    d.paint_pier_ew(9, 34, 22, height=2)

    # ===== STEP 3: 铺设环湾海滨石道与陆地主干道网 =====
    # 北侧主街 (y=8..9) + 东西贯通干道 (y=14..15) + 南北纵街连接北出口 1(21..22,0)、西入口 E(0,11)、东出口 2(43,14)
    d.paint_rect(1, 11, 42, 12, ".")
    d.paint_rect(1, 7, 42, 7, ".")
    d.paint_rect(21, 1, 22, 16, ".")  # 中轴港务大道直通北面七潮市集 1 与南面深潮席主栈桥！
    d.paint_rect(10, 7, 11, 20, ".")  # 西纵大道直通1号栈桥
    d.paint_rect(32, 7, 33, 20, ".")  # 东纵大道直通5号栈桥
    d.paint_rect(2, 12, 4, 24, ".")   # 西岬角灯塔观海大道直抵灯塔！
    d.paint_rect(38, 12, 41, 23, ".") # 东岬角观海大道

    # 开通全部出入口：西港门 E(0,11..12)、北通市集 1(21..22,0)、东通水手街 2(43,11..12)
    for y in (11, 12):
        d.set_cell(0, y, "E");  d.reserved.add((0, y))
        d.set_cell(1, y, ".");  d.reserved.add((1, y))
        d.set_cell(43, y, "2"); d.reserved.add((43, y))
        d.set_cell(42, y, "."); d.reserved.add((42, y))
    for x in (21, 22):
        d.set_cell(x, 0, "1");  d.reserved.add((x, 0))
        d.set_cell(x, 1, ".");  d.reserved.add((x, 1))

    # ===== STEP 4: 在半月湾 5 座栈桥两侧深水泊位停满 11 艘远洋大商船与快船！ =====
    # 中央主栈桥与东西栈桥之间停靠巨型三桅远洋大商船、红帆快船、七潮宝蓝官船、条纹渔船（零压栈桥、水距舒朗！）
    d.place_ship("b_ship_docks_0", "遠洋三桅大商船・金潮號", "ship_galleon_r", 17, 25, 4, 2)
    d.place_ship("b_ship_docks_1", "炎華遠洋貨輪・白鷗號", "ship_galleon_l", 23, 25, 4, 2)
    d.place_ship("b_ship_docks_2", "赭紅帆私掠快船・赤潮號", "ship_brig_r", 11, 25, 4, 2)
    d.place_ship("b_ship_docks_3", "東海香料商船・紅珊瑚號", "ship_brig_l", 29, 25, 4, 2)
    d.place_ship("b_ship_docks_4", "內灣駁貨漁船・銀浪號", "ship_sloop_r", 17, 20, 3, 2)
    d.place_ship("b_ship_docks_5", "內灣珍珠艇・碧螺號", "ship_sloop_l", 24, 20, 3, 2)
    d.place_ship("b_ship_docks_6", "七潮寶藍官艦・破浪號", "ship_caravel_s", 6, 26, 2, 3)
    d.place_ship("b_ship_docks_7", "七潮寶藍官艦・巡風號", "ship_caravel_s", 36, 25, 2, 3)
    d.place_ship("b_ship_docks_8", "近海漁商船・飛魚號", "ship_sloop_r", 11, 29, 3, 2)
    d.place_ship("b_ship_docks_9", "遠洋巨輪・翡翠風號", "ship_galleon_l", 29, 29, 4, 2)
    d.place_ship("b_ship_docks_10", "東灣私掠快船・海燕號", "ship_brig_r", 39, 28, 4, 2)

    # 深潮席渡口地标 lm_deep_tide_pier（稳稳落在中央主栈桥根部宽敞广场 '.' 上！）
    pier_lm = {"area": "tidehaven/docks", "x": 21, "y": 15}
    d.set_cell(pier_lm["x"], pier_lm["y"], "."); d.reserved.add((pier_lm["x"], pier_lm["y"]))

    # ===== STEP 5: 沿半月湾岸线放置潮汐白石灯塔 + 5 大港区设施 + 港务货栈 + 海景叠屋！ =====
    # ★ 西岬角巨岩地标：AI 精绘「潮汐白石燈塔」(b_docks_lighthouse) 俯瞰整个半月湾与 11 艘商船！
    d.place_building("b_docks_lighthouse", "潮汐白石燈塔", "blue", "bldg_th_lighthouse", 2, 22, 3, 3, door_dx=1, front_tile=".", force=True)

    # 5 大港区核心设施（全部紧邻宽阔海滨大道！）
    d.place_building("b_docks_t", "海盜朗姆酒館", "red", "bldg_th_tavern", 15, 13, 4, 2, door_char="t", door_dx=2, front_tile=".", force=True)
    d.place_building("b_docks_i", "風痕海景大旅店", "blue", "bldg_th_inn", 24, 13, 4, 2, door_char="i", door_dx=2, front_tile=".", force=True)
    d.place_building("b_docks_s", "萬國遠洋雜貨", "brown", "bldg_th_shop", 15, 8, 4, 2, door_char="s", door_dx=2, front_tile=".", force=True)
    d.place_building("b_docks_f", "船塢鐵匠工坊", "slate", "bldg_th_smithy", 6, 13, 3, 2, door_char="f", door_dx=1, front_tile=".", force=True)
    d.place_building("b_docks_x", "深潮刻印坊", "red", "bldg_th_carver", 25, 8, 3, 2, door_char="x", door_dx=1, front_tile=".", force=True)

    # 港务原木大货栈 x2 + 七潮石基海景庄园
    d.place_building("b_docks_wh_0", "深潮港務貨棧", "blue", "bldg_th_warehouse", 2, 13, 4, 2, door_dx=2, front_tile=".", force=True)
    d.place_building("b_docks_wh_1", "東堤遠洋貨棧", "blue", "bldg_th_warehouse", 35, 13, 4, 2, door_dx=2, front_tile=".", force=True)
    d.place_building("b_docks_manor", "七潮石基海景屋", "blue", "bldg_th_villa_sea", 34, 8, 4, 2, front_tile=".", force=True)

    for b in d.buildings:
        if b.get("door"):
            d.connect_point_to_road(b["door"]["x"], b["door"]["y"] + 1, road_char=".", reserve=True)

    # 岸上丰富海港民居群（北岸、东西港街）
    curated = [
        ("b_docks_house_0", "遠洋商會疊屋", "red", "bldg_th_house_2f_blue", 15, 3, 3, 3),
        ("b_docks_house_1", "風痕水手木石居", "brown", "bldg_th_house_sailor", 25, 3, 3, 3),
        ("b_docks_house_2", "珊瑚磚海商別墅", "gold", "bldg_th_villa_coral", 6, 3, 4, 3),
        ("b_docks_house_3", "海風雙層商居", "blue", "bldg_th_villa_sea", 33, 3, 4, 3),
        ("b_docks_house_4", "港西水手舍", "red", "bldg_th_house_coral", 5, 8, 3, 2),
        ("b_docks_house_5", "港東商客舍", "blue", "bldg_th_house_sailor", 29, 8, 3, 2),
        ("b_docks_house_6", "燈塔守望居", "blue", "bldg_th_row_blue", 5, 18, 2, 2),
        ("b_docks_house_7", "東堤觀海居", "red", "bldg_th_row_coral", 39, 18, 2, 2),
    ]
    next_idx = 0
    for bid, nm, rf, sp, x0, y0, bw, bh in curated:
        if d.can_place_building(x0, y0, bw, bh, allow_tree=False):
            d.place_building(bid, nm, rf, sp, x0, y0, bw, bh, front_tile=",", force=True)
            d.connect_point_to_road(x0 + bw // 2, y0 + bh, road_char=",")
            next_idx = max(next_idx, int(bid.split("_")[-1]) + 1)

    pool = [
        (2, 2, "bldg_th_row_blue", "blue", "蒼海瓦港屋"),
        (2, 2, "bldg_th_row_coral", "red", "珊瑚瓦水手屋"),
        (2, 2, "bldg_th_row_teal", "blue", "碧海商客舍"),
        (2, 2, "bldg_th_row_gold", "gold", "貝殼金商舍"),
        (3, 2, "bldg_th_house_sailor", "brown", "風痕水手木石居"),
        (3, 2, "bldg_th_house_coral", "red", "珊瑚磚海商居"),
    ]
    d.populate_harbor_houses("b_docks_house", next_idx, pool, target_count=12, max_y=16)

    for b in d.buildings:
        if b.get("door"):
            d.connect_point_to_road(b["door"]["x"], b["door"]["y"] + 1, road_char=",")

    # 码头广场海鲜摊 q、喷泉 O、宝箱 $
    d.set_cell(21, 11, "O")
    for sx, sy in ((13, 16), (19, 16), (24, 16), (30, 16), (18, 12), (24, 12)):
        if d.get_cell(sx, sy) in (".", ",", "`") and (sx, sy) not in d.occupied and (sx, sy) != (pier_lm["x"], pier_lm["y"]):
            d.set_cell(sx, sy, "q")
    chests = [(4, 25), (39, 22)]
    for cx, cy in chests:
        d.set_cell(cx, cy, "$")
        d.connect_point_to_road(cx, cy, road_char=".")

    d.sprinkle_coastal_props(palm_rate=0.09, bush_rate=0.14)
    d.set_cell(pier_lm["x"], pier_lm["y"], ".")

    must_reach = [(1, 11), (21, 1), (42, 11), (pier_lm["x"], pier_lm["y"]), (21, 29), (15, 29), (27, 29), (9, 28), (33, 28)] + chests
    for b in d.buildings:
        if b["id"] in ("b_docks_t", "b_docks_i", "b_docks_s", "b_docks_f", "b_docks_x", "b_docks_lighthouse"):
            must_reach.append((b["door"]["x"], b["door"]["y"] + 1))
    d.verify_and_heal((1, 11), must_reach, "tidehaven/docks")
    return d, pier_lm


def build_market() -> tuple[CrescentHarborDistrict, list[dict]]:
    """
    2. 潮汐港・七潮市集（40x28）—— 南半弧内港潮汐运河湾 + 4 艘驳货商船 + 七潮万国露天大集市 + 7 大设施 + 待售屋
    """
    d = CrescentHarborDistrict(40, 28, seed=802)
    # 1) 南侧内港半弧水湾 '~'（x=7..32, y>=23）+ 双原木桥进城，泊 4 艘内港驳货船！
    def shore_fn(x: int) -> int:
        if x <= 3 or x >= 36:
            return 28
        nx = (x - 19.5) / 16.5
        return int(round(22.2 + 2.8 * nx * nx))
    d.carve_crescent_bay(shore_fn)
    for x in range(1, d.w - 1):
        if 4 <= x <= 35:
            d.set_cell(x, 26, "~")
            d.set_cell(x, 27, "~")
    for x in range(d.w):
        d.set_cell(x, 0, "^")
    for y in range(d.h):
        d.set_cell(0, y, "^")
        d.set_cell(d.w - 1, y, "^")

    # 两条宽木栈桥跨过内港潮汐湾连接南门 1(19..20, 27)！
    d.paint_pier_ns(19, 21, 26, width=2)
    d.paint_pier_ns(11, 22, 26, width=2)
    d.paint_pier_ns(27, 22, 26, width=2)
    # 泊 4 艘运河驳货商船！
    d.place_ship("b_ship_mkt_0", "內港香料船・金鱗號", "ship_sloop_r", 14, 24, 3, 2)
    d.place_ship("b_ship_mkt_1", "內港絲綢船・彩雲號", "ship_sloop_l", 23, 24, 3, 2)
    d.place_ship("b_ship_mkt_2", "遠洋貨船・順風號", "ship_brig_r", 6, 25, 4, 2)
    d.place_ship("b_ship_mkt_3", "遠洋貨船・珊瑚號", "ship_brig_l", 30, 25, 4, 2)

    # 2) 中央七潮风向玫瑰露天大集市广场 + 环城商道
    d.paint_rect(12, 12, 27, 17, ".")
    d.paint_rect(4, 17, 35, 17, ".")
    d.paint_rect(4, 11, 35, 11, ".")
    d.paint_rect(4, 6, 35, 6, ".")
    d.paint_rect(19, 1, 20, 21, ".")
    d.paint_rect(7, 6, 8, 21, ".")
    d.paint_rect(31, 6, 32, 21, ".")

    for x in (19, 20):
        d.set_cell(x, 27, "1"); d.reserved.add((x, 27))
        d.set_cell(x, 26, "+"); d.reserved.add((x, 26))
        d.set_cell(x, 0, "3");  d.reserved.add((x, 0))
        d.set_cell(x, 1, ".");  d.reserved.add((x, 1))

    # 3) 7 大核心市集设施 + 1 栋全建模待售商宅 (lot)
    d.place_building("b_market_g", "七潮航海者公會", "gold", "bldg_th_guild", 12, 3, 5, 3, door_char="g", door_dx=2, front_tile=".", force=True)
    d.place_building("b_market_c", "風母與海神殿", "gold", "bldg_th_temple", 22, 3, 5, 3, door_char="c", door_dx=2, front_tile=".", force=True)
    d.place_building("b_market_m", "潮汐星象魔具店", "purple", "bldg_th_magic", 12, 8, 3, 3, door_char="m", door_dx=1, front_tile=".", force=True)
    d.place_building("b_market_j", "東海珍珠珠寶行", "purple", "bldg_th_jeweler", 24, 8, 3, 3, door_char="j", door_dx=1, front_tile=".", force=True)
    d.place_building("b_market_d", "異國絲綢裁縫", "green", "bldg_th_tailor", 3, 8, 3, 2, door_char="d", door_dx=1, front_tile=".", force=True)
    d.place_building("b_market_k", "水手海紋刺青屋", "green", "bldg_th_tattoo", 33, 8, 3, 2, door_char="k", door_dx=1, front_tile=".", force=True)
    d.place_building("b_market_e", "走私船長情報室", "slate", "bldg_th_informant", 3, 18, 3, 2, door_char="e", door_dx=1, front_tile=".", force=True)
    b_lot = d.place_building("b_market_house_0", "遠洋商會疊屋", "red", "bldg_th_lot_cottage", 22, 18, 3, 3, front_tile=".", force=True)
    lot_street = {"x": b_lot["door"]["x"], "y": b_lot["door"]["y"] + 1}
    d.set_cell(lot_street["x"], lot_street["y"], ".")
    d.connect_point_to_road(lot_street["x"], lot_street["y"], road_char=".", reserve=True)

    for b in d.buildings:
        if b.get("door"):
            d.connect_point_to_road(b["door"]["x"], b["door"]["y"] + 1, road_char=".", reserve=True)

    # 4) 丰富远洋商会叠屋与珊瑚海商居
    curated = [
        ("b_market_house_1", "風痕水手木石居", "brown", "bldg_th_house_sailor", 3, 3, 3, 2),
        ("b_market_house_2", "珊瑚磚海商別墅", "gold", "bldg_th_villa_coral", 31, 3, 4, 2),
        ("b_market_house_3", "碧海商館", "blue", "bldg_th_house_2f_blue", 14, 18, 3, 3),
        ("b_market_house_4", "珊瑚商館", "red", "bldg_th_house_coral", 33, 18, 3, 2),
    ]
    next_idx = 1
    for bid, nm, rf, sp, x0, y0, bw, bh in curated:
        if d.can_place_building(x0, y0, bw, bh, allow_tree=False):
            d.place_building(bid, nm, rf, sp, x0, y0, bw, bh, front_tile=",", force=True)
            d.connect_point_to_road(x0 + bw // 2, y0 + bh, road_char=",")
            next_idx = max(next_idx, int(bid.split("_")[-1]) + 1)

    pool = [
        (2, 2, "bldg_th_row_blue", "blue", "蒼海商鋪屋"),
        (2, 2, "bldg_th_row_coral", "red", "珊瑚商鋪屋"),
        (2, 2, "bldg_th_row_teal", "blue", "碧青絲商舍"),
        (2, 2, "bldg_th_row_gold", "gold", "貝殼金商舍"),
        (3, 2, "bldg_th_house_sailor", "brown", "遠洋商旅居"),
        (3, 2, "bldg_th_house_coral", "red", "海商疊屋"),
    ]
    d.populate_harbor_houses("b_market_house", next_idx, pool, target_count=16, max_y=21)

    for b in d.buildings:
        if b.get("door"):
            d.connect_point_to_road(b["door"]["x"], b["door"]["y"] + 1, road_char=",")

    # 露天广场 10 座海鲜异域双色篷摊海 q + 中心喷泉 O + 2 宝箱 $
    d.set_cell(19, 14, "O")
    for sx, sy in ((14, 13), (16, 13), (22, 13), (24, 13), (14, 16), (16, 16), (22, 16), (24, 16), (10, 14), (29, 14)):
        if d.get_cell(sx, sy) in (".", ",", "`") and (sx, sy) not in d.occupied:
            d.set_cell(sx, sy, "q")
    chests = [(2, 14), (37, 14)]
    for cx, cy in chests:
        d.set_cell(cx, cy, "$")
        d.connect_point_to_road(cx, cy, road_char=",")

    d.sprinkle_coastal_props(palm_rate=0.07, bush_rate=0.14)
    d.set_cell(lot_street["x"], lot_street["y"], ".")

    must_reach = [(19, 26), (19, 1), (lot_street["x"], lot_street["y"])] + chests
    for b in d.buildings:
        if b["id"] in ("b_market_g", "b_market_c", "b_market_m", "b_market_j", "b_market_d", "b_market_k", "b_market_e"):
            must_reach.append((b["door"]["x"], b["door"]["y"] + 1))
    d.verify_and_heal((19, 26), must_reach, "tidehaven/market")
    lots = [{"x": b_lot["door"]["x"], "y": b_lot["door"]["y"], "street": lot_street}]
    return d, lots


def build_lower() -> tuple[CrescentHarborDistrict, list[dict], dict]:
    """
    3. 潮汐港・水手街（38x28）—— 东半月渔港 + 3 座木栈桥 + 6 艘红帆快船/渔船 + 珍珠珊瑚澡堂 + 待售屋
    """
    d = CrescentHarborDistrict(38, 28, seed=803)
    # 1) 南侧半月东湾海域 '~'
    def shore_fn(x: int) -> int:
        nx = (x - 20.0) / 17.5
        return int(round(18.5 + 5.5 * nx * nx))
    d.carve_crescent_bay(shore_fn, beach_edge=True)
    for x in range(d.w):
        d.set_cell(x, 0, "^")
        d.set_cell(x, d.h - 1, "~")
    for y in range(18):
        d.set_cell(0, y, "^")
        d.set_cell(d.w - 1, y, "^")

    # 3 座水手渔港长木栈桥 + 横向木桥
    d.paint_pier_ns(9, 19, 26, width=2)
    d.paint_pier_ns(18, 17, 26, width=2)
    d.paint_pier_ns(27, 19, 26, width=2)
    d.paint_pier_ew(9, 28, 21, height=2)

    # 停泊 6 艘红帆海盗快船与沿海渔船！
    d.place_ship("b_ship_low_0", "海盜快船・黑珍珠號", "ship_brig_r", 12, 24, 4, 2)
    d.place_ship("b_ship_low_1", "朗姆酒船・醉鯨號", "ship_brig_l", 21, 24, 4, 2)
    d.place_ship("b_ship_low_2", "遠洋商船・海風號", "ship_galleon_r", 30, 24, 4, 2)
    d.place_ship("b_ship_low_3", "漁船・金鯛號", "ship_sloop_r", 4, 24, 3, 2)
    d.place_ship("b_ship_low_4", "駁船・浪花號", "ship_sloop_l", 13, 19, 3, 2)
    d.place_ship("b_ship_low_5", "珍珠採集艇・彩貝號", "ship_sloop_r", 22, 19, 3, 2)

    # 2) 铺路：西侧入口 2(0,11..12) 回主港区 + 东西双海滨商街
    d.paint_rect(1, 11, 35, 12, ".")
    d.paint_rect(4, 6, 33, 6, ".")
    d.paint_rect(18, 6, 19, 17, ".")
    d.paint_rect(9, 6, 10, 19, ".")
    d.paint_rect(27, 6, 28, 19, ".")
    for y in (11, 12):
        d.set_cell(0, y, "2"); d.reserved.add((0, y))
        d.set_cell(1, y, "."); d.reserved.add((1, y))

    # 3) ★ AI 精绘超级地标「珍珠珊瑚澡堂」(b_lower_pearl_bath) + 精准绑定 lm_pearl_bath！
    b_bath = d.place_building("b_lower_pearl_bath", "珍珠澡堂", "blue", "bldg_th_pearl_bath", 16, 7, 5, 3, door_dx=2, front_tile=".", force=True)
    bath_lm = {"area": "tidehaven/lower", "x": b_bath["door"]["x"], "y": b_bath["door"]["y"] + 1}
    d.set_cell(bath_lm["x"], bath_lm["y"], "."); d.reserved.add((bath_lm["x"], bath_lm["y"]))

    # 3 大水手街设施 + 1 栋全建模待售水手海景屋 (lot)
    d.place_building("b_lower_a", "珍珠珊瑚樓", "purple", "bldg_th_brothel", 4, 13, 4, 2, door_char="a", door_dx=2, front_tile=".", force=True)
    d.place_building("b_lower_t", "海盜朗姆酒館", "red", "bldg_th_tavern", 21, 13, 4, 2, door_char="t", door_dx=2, front_tile=".", force=True)
    d.place_building("b_lower_i", "風痕海景大旅店", "blue", "bldg_th_inn", 29, 8, 4, 2, door_char="i", door_dx=2, front_tile=".", force=True)
    b_lot = d.place_building("b_lower_house_0", "遠洋商會疊屋", "red", "bldg_th_lot_cottage", 11, 13, 3, 2, front_tile=".", force=True)
    lot_street = {"x": b_lot["door"]["x"], "y": b_lot["door"]["y"] + 1}
    d.set_cell(lot_street["x"], lot_street["y"], ".")
    d.connect_point_to_road(lot_street["x"], lot_street["y"], road_char=".", reserve=True)

    for b in d.buildings:
        if b.get("door"):
            d.connect_point_to_road(b["door"]["x"], b["door"]["y"] + 1, road_char=".", reserve=True)

    # 4) 丰富热闹的水手街民居
    curated = [
        ("b_lower_house_1", "風痕水手木石居", "brown", "bldg_th_house_sailor", 5, 3, 3, 2),
        ("b_lower_house_2", "珊瑚水手居", "red", "bldg_th_house_coral", 11, 3, 3, 2),
        ("b_lower_house_3", "碧海酒商舍", "blue", "bldg_th_house_2f_blue", 22, 3, 3, 2),
        ("b_lower_house_4", "東灣漁家屋", "red", "bldg_th_house_coral", 30, 13, 3, 2),
    ]
    next_idx = 1
    for bid, nm, rf, sp, x0, y0, bw, bh in curated:
        if d.can_place_building(x0, y0, bw, bh, allow_tree=False):
            d.place_building(bid, nm, rf, sp, x0, y0, bw, bh, front_tile=",", force=True)
            d.connect_point_to_road(x0 + bw // 2, y0 + bh, road_char=",")
            next_idx = max(next_idx, int(bid.split("_")[-1]) + 1)

    pool = [
        (2, 2, "bldg_th_row_coral", "red", "水手珊瑚屋"),
        (2, 2, "bldg_th_row_blue", "blue", "水手藍瓦屋"),
        (2, 2, "bldg_th_row_gold", "gold", "漁商金瓦屋"),
        (2, 2, "bldg_th_row_teal", "blue", "碧波海員居"),
    ]
    d.populate_harbor_houses("b_lower_house", next_idx, pool, target_count=12, max_y=16)

    for b in d.buildings:
        if b.get("door"):
            d.connect_point_to_road(b["door"]["x"], b["door"]["y"] + 1, road_char=",")

    for sx, sy in ((15, 16), (21, 16), (13, 11), (24, 11)):
        if d.get_cell(sx, sy) in (".", ",", "`") and (sx, sy) not in d.occupied and (sx, sy) != (bath_lm["x"], bath_lm["y"]):
            d.set_cell(sx, sy, "q")
    chest = (34, 15)
    d.set_cell(chest[0], chest[1], "$")
    d.connect_point_to_road(chest[0], chest[1], road_char=",")

    d.sprinkle_coastal_props(palm_rate=0.09, bush_rate=0.14)
    d.set_cell(lot_street["x"], lot_street["y"], ".")
    d.set_cell(bath_lm["x"], bath_lm["y"], ".")

    must_reach = [(1, 11), (lot_street["x"], lot_street["y"]), (bath_lm["x"], bath_lm["y"]), (18, 26), (9, 26), (27, 26), chest]
    for b in d.buildings:
        if b["id"] in ("b_lower_a", "b_lower_t", "b_lower_i", "b_lower_pearl_bath"):
            must_reach.append((b["door"]["x"], b["door"]["y"] + 1))
    d.verify_and_heal((1, 11), must_reach, "tidehaven/lower")
    lots = [{"x": b_lot["door"]["x"], "y": b_lot["door"]["y"], "street": lot_street}]
    return d, lots, bath_lm


def build_noble() -> tuple[CrescentHarborDistrict, list[dict], dict]:
    """
    4. 潮汐港・富商區（36x28，zone=noble）—— 观海岬角海商别墅区 + 私人海湾游艇码头 + 2 栋豪华双层待售海景庄园
    """
    d = CrescentHarborDistrict(36, 28, seed=804)
    # 1) 东西两翼深蓝海湾月牙私港 '~' + 中央白石观海大道！
    for y in range(d.h):
        for x in range(d.w):
            if x <= 4 and 6 <= y <= 22:
                d.grid[y][x] = "~"
            elif x >= d.w - 5 and 6 <= y <= 22:
                d.grid[y][x] = "~"
    for x in range(d.w):
        d.set_cell(x, 0, "^")
        d.set_cell(x, d.h - 1, "^")
    # 东西私人豪华栈桥伸入碧湾，各泊 1 艘七潮宝蓝豪华官船！
    d.paint_pier_ew(3, 6, 13, height=2)
    d.paint_pier_ew(29, 32, 13, height=2)
    d.place_ship("b_ship_nob_0", "海商私艦・碧玉號", "ship_caravel_s", 1, 16, 2, 3)
    d.place_ship("b_ship_nob_1", "海商私艦・明珠號", "ship_caravel_s", 33, 16, 2, 3)

    # 2) 铺设宽阔七潮海景大道与中央议会前广场
    d.paint_rect(14, 11, 21, 17, ".")
    d.paint_rect(17, 7, 18, 26, ".")
    d.paint_rect(13, 2, 14, 7, ".")
    d.paint_rect(21, 2, 22, 7, ".")
    d.paint_rect(13, 1, 22, 2, ".")
    d.paint_rect(6, 13, 29, 14, ".")
    d.paint_rect(7, 7, 28, 7, ".")
    d.paint_rect(7, 21, 28, 21, ".")
    d.paint_rect(9, 7, 10, 21, ".")
    d.paint_rect(25, 7, 26, 21, ".")

    for x in (17, 18):
        d.set_cell(x, 27, "3"); d.reserved.add((x, 27))
        d.set_cell(x, 26, "."); d.reserved.add((x, 26))
        d.set_cell(x, 0, "4");  d.reserved.add((x, 0))
        d.set_cell(x, 1, ".");  d.reserved.add((x, 1))

    # 七潮议会厅前广场地标 lm_seven_tides_hall (严格 '.')
    hall_lm = {"area": "tidehaven/noble", "x": 17, "y": 14}
    d.set_cell(hall_lm["x"], hall_lm["y"], "."); d.reserved.add((hall_lm["x"], hall_lm["y"]))

    # 3) 風母與海神殿 (c) + 2 栋豪华双层临海待售海商大庄园 (lots -> 40,000cc manor!)
    d.place_building("b_noble_c", "風母與海神殿", "gold", "bldg_th_temple", 15, 3, 5, 3, door_char="c", door_dx=2, front_tile=".", force=True)
    lot0 = d.place_building("b_noble_house_0", "遠洋商會疊屋", "red", "bldg_th_villa_sea", 11, 17, 4, 3, front_tile=".", force=True)
    lot0_st = {"x": lot0["door"]["x"], "y": lot0["door"]["y"] + 1}
    d.set_cell(lot0_st["x"], lot0_st["y"], ".")
    d.connect_point_to_road(lot0_st["x"], lot0_st["y"], road_char=".", reserve=True)

    lot1 = d.place_building("b_noble_house_1", "風痕水手木石居", "brown", "bldg_th_villa_coral", 20, 17, 4, 3, front_tile=".", force=True)
    lot1_st = {"x": lot1["door"]["x"], "y": lot1["door"]["y"] + 1}
    d.set_cell(lot1_st["x"], lot1_st["y"], ".")
    d.connect_point_to_road(lot1_st["x"], lot1_st["y"], road_char=".", reserve=True)

    for b in d.buildings:
        if b.get("door"):
            d.connect_point_to_road(b["door"]["x"], b["door"]["y"] + 1, road_char=".", reserve=True)

    # 4) 环绕海景大道的双层珊瑚砖海商别墅群
    curated = [
        ("b_noble_house_2", "珊瑚磚海商別墅", "gold", "bldg_th_villa_coral", 9, 3, 4, 3),
        ("b_noble_house_3", "七潮石基海景屋", "blue", "bldg_th_villa_sea", 22, 3, 4, 3),
        ("b_noble_house_4", "西灣觀海莊園", "blue", "bldg_th_villa_sea", 6, 9, 4, 3),
        ("b_noble_house_5", "東灣觀海莊園", "red", "bldg_th_villa_coral", 25, 9, 4, 3),
        ("b_noble_house_6", "南廊海商大宅", "blue", "bldg_th_villa_sea", 10, 23, 4, 3),
        ("b_noble_house_7", "南廊珊瑚大宅", "red", "bldg_th_villa_coral", 21, 23, 4, 3),
    ]
    next_idx = 2
    for bid, nm, rf, sp, x0, y0, bw, bh in curated:
        if d.can_place_building(x0, y0, bw, bh, allow_tree=False):
            d.place_building(bid, nm, rf, sp, x0, y0, bw, bh, front_tile=",", force=True)
            d.connect_point_to_road(x0 + bw // 2, y0 + bh, road_char=",")
            next_idx = max(next_idx, int(bid.split("_")[-1]) + 1)

    pool = [
        (3, 2, "bldg_th_house_2f_blue", "blue", "七潮貴族別院"),
        (3, 2, "bldg_th_house_coral", "red", "珊瑚海商宅"),
        (2, 2, "bldg_th_row_teal", "blue", "海景雅閣"),
        (2, 2, "bldg_th_row_gold", "gold", "貝殼金軒"),
    ]
    d.populate_harbor_houses("b_noble_house", next_idx, pool, target_count=10, max_y=25)

    for b in d.buildings:
        if b.get("door"):
            d.connect_point_to_road(b["door"]["x"], b["door"]["y"] + 1, road_char=",")

    d.set_cell(15, 13, "O")
    d.set_cell(20, 13, "O")
    chest = (28, 20)
    d.set_cell(chest[0], chest[1], "$")
    d.connect_point_to_road(chest[0], chest[1], road_char=".")

    d.sprinkle_coastal_props(palm_rate=0.10, bush_rate=0.16)
    d.set_cell(lot0_st["x"], lot0_st["y"], ".")
    d.set_cell(lot1_st["x"], lot1_st["y"], ".")
    d.set_cell(hall_lm["x"], hall_lm["y"], ".")

    must_reach = [(17, 26), (17, 1), (lot0_st["x"], lot0_st["y"]), (lot1_st["x"], lot1_st["y"]), (hall_lm["x"], hall_lm["y"]), (17, 6), chest]
    d.verify_and_heal((17, 26), must_reach, "tidehaven/noble")
    lots = [
        {"x": lot0["door"]["x"], "y": lot0["door"]["y"], "street": lot0_st},
        {"x": lot1["door"]["x"], "y": lot1["door"]["y"], "street": lot1_st},
    ]
    return d, lots, hall_lm


def build_palace() -> CrescentHarborDistrict:
    """
    5. 潮汐港・七潮議會巨廳（36x26，zone=palace）—— 三面环海白石议会半岛 + 4 艘礼仪大船 + 七面彩旗飘扬的「七潮議會巨廳」！
    """
    d = CrescentHarborDistrict(36, 26, seed=805)
    # 1) 三面环绕湛蓝大海 '~'，筑出雄伟的临海白石半岛！
    for y in range(d.h):
        for x in range(d.w):
            if y <= 2 or x <= 4 or x >= d.w - 5:
                d.grid[y][x] = "~"
            elif y == 3 or x == 5 or x == d.w - 6:
                d.grid[y][x] = "="  # 临海白石海堤护栏
                d.reserved.add((x, y))
    for x in range(5, d.w - 5):
        d.set_cell(x, d.h - 1, "^")

    # 左右对称仪礼栈桥伸入蔚蓝海面，停泊 4 艘七潮旗舰与礼仪商船！
    d.paint_pier_ew(3, 6, 15, height=2)
    d.paint_pier_ew(29, 32, 15, height=2)
    d.place_ship("b_ship_pal_0", "七潮總旗艦・潮汐王號", "ship_galleon_r", 0, 18, 4, 2)
    d.place_ship("b_ship_pal_1", "七潮禮儀艦・風痕號", "ship_galleon_l", 32, 18, 4, 2)
    d.place_ship("b_ship_pal_2", "護衛官艦・海鷗號", "ship_caravel_s", 1, 9, 2, 3)
    d.place_ship("b_ship_pal_3", "護衛官艦・星潮號", "ship_caravel_s", 33, 9, 2, 3)

    # 2) 中央仪礼广场 + 宝蓝金锚长毯 'r' 直通七潮议会巨厅大门！
    d.paint_rect(12, 11, 23, 18, ".")
    d.paint_rect(7, 15, 28, 16, ".")
    d.paint_rect(7, 10, 28, 10, ".")
    d.paint_rect(17, 10, 18, 24, ".")
    for y in range(10, 25):
        d.set_cell(17, y, "r"); d.reserved.add((17, y))
        d.set_cell(18, y, "r"); d.reserved.add((18, y))

    for x in (17, 18):
        d.set_cell(x, 25, "4"); d.reserved.add((x, 25))
        d.set_cell(x, 24, "r"); d.reserved.add((x, 24))

    # 3) ★ AI 精绘超级地标「七潮議會巨廳」(b_palace_main, 6x4, 七面彩旗飘扬！) + 双王廷偏殿 + 议员官邸！
    d.place_building("b_palace_main", "七潮議會巨廳", "blue", "bldg_th_council_hall", 15, 6, 6, 4, door_dx=3, front_tile="r", force=True)
    d.place_building("b_palace_wing_0", "王廷偏殿", "blue", "bldg_th_palace_wing", 9, 7, 4, 3, door_dx=2, front_tile=".", force=True)
    d.place_building("b_palace_wing_1", "王廷偏殿", "red", "bldg_th_palace_wing", 23, 7, 4, 3, door_dx=2, front_tile=".", force=True)

    curated = [
        ("b_palace_house_0", "西潮席官邸", "blue", "bldg_th_villa_sea", 7, 12, 4, 3),
        ("b_palace_house_1", "東潮席官邸", "red", "bldg_th_villa_coral", 25, 12, 4, 3),
        ("b_palace_house_2", "航海檔案館", "blue", "bldg_th_house_2f_blue", 8, 18, 3, 2),
        ("b_palace_house_3", "海貿稅務廳", "red", "bldg_th_house_coral", 25, 18, 3, 2),
        ("b_palace_house_4", "議會西衛舍", "blue", "bldg_th_row_blue", 12, 21, 2, 2),
        ("b_palace_house_5", "議會東衛舍", "blue", "bldg_th_row_teal", 22, 21, 2, 2),
    ]
    for bid, nm, rf, sp, x0, y0, bw, bh in curated:
        if d.can_place_building(x0, y0, bw, bh, allow_tree=True):
            d.place_building(bid, nm, rf, sp, x0, y0, bw, bh, front_tile=".", force=True)
            d.connect_point_to_road(x0 + bw // 2, y0 + bh, road_char=".")

    for b in d.buildings:
        if b.get("door"):
            d.connect_point_to_road(b["door"]["x"], b["door"]["y"] + 1, road_char=".")

    d.set_cell(14, 14, "O")
    d.set_cell(21, 14, "O")
    chest = (21, 11)
    d.set_cell(chest[0], chest[1], "$")
    d.connect_point_to_road(chest[0], chest[1], road_char=".")

    d.sprinkle_coastal_props(palm_rate=0.12, bush_rate=0.18)
    must_reach = [(17, 24), (18, 10), chest]
    d.verify_and_heal((17, 24), must_reach, "tidehaven/palace")
    return d


# ============================================================
# 高清所见即所得海港与舰队预览渲染器
# ============================================================
def render_preview(district_id: str, d: CrescentHarborDistrict, anchors: dict, out_path: Path):
    T = 38
    W, H = d.w * T, d.h * T
    img = Image.new("RGBA", (W, H), (28, 72, 128, 255))

    def load_t(name):
        return Image.open(ASSETS / "tiles" / f"{name}.webp").convert("RGBA").resize((T, T), Image.Resampling.LANCZOS)

    def load_p(name):
        return Image.open(ASSETS / "props" / f"{name}.webp").convert("RGBA")

    waters = [load_t("water_0"), load_t("water_1"), load_t("water_2")]
    stones = [load_t("stone_0"), load_t("stone_1"), load_t("stone_2")]
    plazas = [load_t("plaza_0"), load_t("plaza_1"), load_t("plaza_2")]
    alleys = [load_t("alley_0"), load_t("alley_1"), load_t("alley_2")]
    grasses = [load_t("grass_0"), load_t("grass_1")]
    sand = load_t("sand_0")
    seawall = load_t("seawall_0")
    carpet = load_t("carpet_0")
    p_ns_l, p_ns_r, p_ns = load_t("pier_ns_l"), load_t("pier_ns_r"), load_t("pier_ns")
    p_ew_t, p_ew_b, p_mid = load_t("pier_ew_t"), load_t("pier_ew_b"), load_t("pier_mid")

    palms = [load_p("palm_0"), load_p("palm_1"), load_p("pine_sea")]
    bush = load_p("bush_sea")
    stalls = [load_p("stall_sea_0"), load_p("stall_sea_1")]
    fountain = load_p("fountain_sea")
    gate = load_p("port_gate")

    for y in range(d.h):
        for x in range(d.w):
            c = d.grid[y][x]
            hsh = (x * 37 + y * 17) & 255
            if c == "~":
                tile = waters[hsh % 3]
            elif c == "+":
                ori = d.pier_orient.get((x, y), "ns")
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
            elif c == "=":
                tile = seawall
            elif c == "r":
                tile = carpet
            elif c == "'":
                tile = sand
            elif c in (".", "E", "1", "2", "3", "4", "O"):
                is_pl = (district_id == "market" and 12 <= x <= 27 and 12 <= y <= 17) or (district_id in ("noble", "palace") and 12 <= x <= 23 and 11 <= y <= 18)
                tile = plazas[hsh % 3] if is_pl else stones[hsh % 3]
            elif c in (",", "q", "$"):
                tile = alleys[hsh % 3]
            else:
                tile = grasses[hsh % 2]
            img.alpha_composite(tile, (x * T, y * T))

    b_by_y: dict[int, list[dict]] = {}
    for b in d.buildings:
        max_y = max(c[1] for c in b["cells"])
        b_by_y.setdefault(max_y, []).append(b)

    for y in range(d.h):
        for x in range(d.w):
            c = d.grid[y][x]
            hsh = (x * 53 + y * 29) & 255
            if c == "^":
                tr = palms[hsh % len(palms)]
                tw = int(T * 1.45)
                th = int(tw * tr.height / tr.width)
                img.alpha_composite(tr.resize((tw, th), Image.Resampling.LANCZOS), (x * T + T // 2 - tw // 2, (y + 1) * T - th + 4))
            elif c == "(":
                pw = int(T * 0.88)
                ph = int(pw * bush.height / bush.width)
                img.alpha_composite(bush.resize((pw, ph), Image.Resampling.LANCZOS), (x * T + T // 2 - pw // 2, (y + 1) * T - ph))
            elif c == "q":
                sp = stalls[((x // 2) + y) % 2]
                pw = int(T * 1.24)
                ph = int(pw * sp.height / sp.width)
                img.alpha_composite(sp.resize((pw, ph), Image.Resampling.LANCZOS), (x * T + T // 2 - pw // 2, (y + 1) * T - ph + 3))
            elif c == "O":
                pw = int(T * 1.52)
                ph = int(pw * fountain.height / fountain.width)
                img.alpha_composite(fountain.resize((pw, ph), Image.Resampling.LANCZOS), (x * T + T // 2 - pw // 2, (y + 1) * T - ph + 4))

        for b in b_by_y.get(y, []):
            sp_key = d.building_sprites[b["id"]]
            bim = Image.open(ASSETS / "buildings" / f"{sp_key}.webp").convert("RGBA")
            anc = anchors[sp_key]
            xs = [c[0] for c in b["cells"]]
            ys = [c[1] for c in b["cells"]]
            bw_cells = max(xs) - min(xs) + 1
            extra = 0.85 if sp_key.startswith("ship_") else (0.75 if sp_key in ("bldg_th_council_hall", "bldg_th_lighthouse") else 0.48)
            target_w = int((bw_cells + extra) * T)
            target_h = int(target_w * bim.height / bim.width)
            disp = bim.resize((target_w, target_h), Image.Resampling.LANCZOS)
            if b.get("door"):
                ax = (b["door"]["x"] + 0.5) * T
                ay = (b["door"]["y"] + 1.0) * T
            else:
                ax = ((min(xs) + max(xs) + 1) / 2.0) * T
                ay = (max(ys) + 1.0) * T
            px = int(round(ax - target_w * anc["doorAnchorX"]))
            py = int(round(ay - target_h * anc["doorAnchorY"]))
            img.alpha_composite(disp, (px, py))

    ships_n = sum(1 for b in d.buildings if b["id"].startswith("b_ship_"))
    draw = ImageDraw.Draw(img)
    draw.rectangle([10, 10, 490, 38], fill=(16, 36, 62, 215))
    draw.text((20, 18), f"Tidehaven / {district_id} ({d.w}x{d.h}, {len(d.buildings)-ships_n} buildings + {ships_n} ships)", fill=(232, 246, 255, 255))
    img.save(out_path)


def main():
    anchors = json.loads((ASSETS / "anchors.json").read_text(encoding="utf-8"))
    PREVIEW.mkdir(parents=True, exist_ok=True)

    d_docks, pier_lm = build_docks()
    d_market, market_lots = build_market()
    d_lower, lower_lots, bath_lm = build_lower()
    d_noble, noble_lots, hall_lm = build_noble()
    d_palace = build_palace()

    building_map = {
        "docks": d_docks.building_sprites,
        "market": d_market.building_sprites,
        "lower": d_lower.building_sprites,
        "noble": d_noble.building_sprites,
        "palace": d_palace.building_sprites,
    }
    (ASSETS / "building_map.json").write_text(json.dumps(building_map, indent=2, ensure_ascii=False), encoding="utf-8")

    # 写回 data/world/maps.json（完整保留 16 栋室内房间！）
    maps_raw = json.loads(MAPS_PATH.read_text(encoding="utf-8"))
    by_id = {b["id"]: b for b in maps_raw["maps"]["tidehaven"]["blocks"]}

    by_id["docks"]["grid"] = d_docks.grid_lines()
    by_id["docks"]["buildings"] = d_docks.buildings

    by_id["market"]["grid"] = d_market.grid_lines()
    by_id["market"]["buildings"] = d_market.buildings
    by_id["market"]["lots"] = market_lots

    by_id["lower"]["grid"] = d_lower.grid_lines()
    by_id["lower"]["buildings"] = d_lower.buildings
    by_id["lower"]["lots"] = lower_lots

    by_id["noble"]["grid"] = d_noble.grid_lines()
    by_id["noble"]["buildings"] = d_noble.buildings
    by_id["noble"]["lots"] = noble_lots

    by_id["palace"]["grid"] = d_palace.grid_lines()
    by_id["palace"]["buildings"] = d_palace.buildings

    MAPS_PATH.write_text(json.dumps(maps_raw, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    # 同步 3 座室外地标到 data/world/landmarks.json
    lm_raw = json.loads(LM_PATH.read_text(encoding="utf-8"))
    for lm in lm_raw.get("landmarks", lm_raw):
        if lm.get("id") == "lm_deep_tide_pier":
            lm["at"] = pier_lm
        elif lm.get("id") == "lm_pearl_bath":
            lm["at"] = bath_lm
        elif lm.get("id") == "lm_seven_tides_hall":
            lm["at"] = hall_lm
    LM_PATH.write_text(json.dumps(lm_raw, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    for name, dist in (("docks", d_docks), ("market", d_market), ("lower", d_lower), ("noble", d_noble), ("palace", d_palace)):
        render_preview(name, dist, anchors, PREVIEW / f"tidehaven_{name}_preview.png")

    all_b = d_docks.buildings + d_market.buildings + d_lower.buildings + d_noble.buildings + d_palace.buildings
    ships_tot = sum(1 for b in all_b if b["id"].startswith("b_ship_"))
    print(f"Tidehaven crescent harbor rebuild complete! Total entities={len(all_b)} (buildings={len(all_b)-ships_tot}, docked_ships={ships_tot})")


if __name__ == "__main__":
    main()

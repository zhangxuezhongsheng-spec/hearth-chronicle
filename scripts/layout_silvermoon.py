"""
银月城（Silvermoon）林冠精灵主城四区布局生成器（v2 精修高密斜道版）：
- 非矩形有机林冠轮廓（无石墙，由多层古树/紫藤林与发光月溪自然围合出新月、八瓣星泉、双弧星环与圣莲王庭）。
- 锐利优雅的 45° 斜向星瓣主干道与环廊（2格宽阶梯连贯，4向与斜向行走均丝滑通畅）。
- 建筑群沿斜向道路呈阶梯错落排布（95~115 栋四色系精灵树屋、功能商坊、树冠大庄园与宏伟月影王殿），
  全部 4 栋待售住宅（lots）均为完整建模建筑且 street 严格为 '.'。
- 自动执行零重叠、全区 4 向 BFS 连通、零孤岛、地标/特殊图坐标同步，
  导出 public/sprites/silvermoon/building_map.json，并渲染 4 张所见即所得高清预览图。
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
SP_PATH = ROOT / "data" / "world" / "special_maps.json"
ASSETS = ROOT / "public" / "sprites" / "silvermoon"
PREVIEW = ROOT / "scripts" / "_preview"

WALKABLE = set(".,:+`rE1234$q")
DOOR_CHARS = set("itfdgsjmeackx")


class OrganicDistrict:
    """支持有机林冠轮廓、斜向宽道、弯月溪流与沿斜道阶梯排布精灵建筑的画布工具。"""

    def __init__(self, w: int, h: int, seed: int):
        self.w = w
        self.h = h
        self.rng = random.Random(seed)
        self.grid = [["^" for _ in range(w)] for _ in range(h)]
        self.buildings: list[dict] = []
        self.building_sprites: dict[str, str] = {}
        self.occupied: set[tuple[int, int]] = set()
        self.reserved: set[tuple[int, int]] = set()
        self.main_roads: set[tuple[int, int]] = set()
        self.bridge_orient: dict[tuple[int, int], str] = {}  # 'ns' or 'ew'

    def in_bounds(self, x: int, y: int) -> bool:
        return 0 <= x < self.w and 0 <= y < self.h

    def set_cell(self, x: int, y: int, ch: str):
        if self.in_bounds(x, y):
            self.grid[y][x] = ch

    def get_cell(self, x: int, y: int) -> str:
        if not self.in_bounds(x, y):
            return "^"
        return self.grid[y][x]

    def carve_organic_glade(self, shape_fn, base_char: str = "`"):
        cx = (self.w - 1) / 2.0
        cy = (self.h - 1) / 2.0
        rx = self.w / 2.0 - 1.15
        ry = self.h / 2.0 - 1.15
        for y in range(self.h):
            for x in range(self.w):
                if x == 0 or x == self.w - 1 or y == 0 or y == self.h - 1:
                    self.grid[y][x] = "^"
                    continue
                nx = (x - cx) / rx
                ny = (y - cy) / ry
                val = shape_fn(nx, ny)
                if val <= 1.0:
                    self.grid[y][x] = base_char
                elif val <= 1.10 and self.rng.random() < 0.25:
                    self.grid[y][x] = "("
                else:
                    self.grid[y][x] = "^"

    def paint_disk(self, cx: float, cy: float, rx: float, ry: float, ch: str, reserve: bool = True):
        for y in range(max(1, int(cy - ry - 1)), min(self.h - 1, int(cy + ry + 2))):
            for x in range(max(1, int(cx - rx - 1)), min(self.w - 1, int(cx + rx + 2))):
                if ((x - cx) / max(0.1, rx)) ** 2 + ((y - cy) / max(0.1, ry)) ** 2 <= 1.0:
                    self.grid[y][x] = ch
                    if reserve:
                        self.reserved.add((x, y))
                    if ch in (".", "+", "r", ":"):
                        self.main_roads.add((x, y))

    def paint_diag_road(self, x0: int, y0: int, x1: int, y1: int, ch: str = ".", radius: float = 1.08, reserve: bool = True):
        """
        绘制锐利清秀的 45°/任意角度斜向林荫石道。
        radius ~ 1.05..1.12 保证恰好 2 格宽、每步对角线均有 4 向共享砖格，斜向形态一眼可辨！
        """
        steps = max(abs(x1 - x0), abs(y1 - y0)) * 3 + 1
        for i in range(steps + 1):
            t = i / steps
            px = x0 + (x1 - x0) * t
            py = y0 + (y1 - y0) * t
            for dy in range(-2, 3):
                for dx in range(-2, 3):
                    gx = int(round(px)) + dx
                    gy = int(round(py)) + dy
                    if 1 <= gx < self.w - 1 and 1 <= gy < self.h - 1:
                        if math.hypot(gx - px, gy - py) <= radius:
                            self.grid[gy][gx] = ch
                            if reserve:
                                self.reserved.add((gx, gy))
                            if ch in (".", "+", "r", ":"):
                                self.main_roads.add((gx, gy))

    def paint_curve_water(self, pts: list[tuple[float, float]], half_w: float = 0.88):
        for i in range(len(pts) - 1):
            x0, y0 = pts[i]
            x1, y1 = pts[i + 1]
            steps = int(math.hypot(x1 - x0, y1 - y0) * 4) + 1
            for s in range(steps + 1):
                t = s / steps
                px = x0 + (x1 - x0) * t
                py = y0 + (y1 - y0) * t
                for dy in range(-2, 3):
                    for dx in range(-2, 3):
                        gx = int(round(px)) + dx
                        gy = int(round(py)) + dy
                        if 1 <= gx < self.w - 1 and 1 <= gy < self.h - 1:
                            if math.hypot(gx - px, gy - py) <= half_w:
                                self.grid[gy][gx] = "~"

    def paint_bridge_ns(self, x_left: int, y0: int, y1: int):
        for y in range(y0, y1 + 1):
            for x in (x_left, x_left + 1):
                if self.in_bounds(x, y):
                    self.grid[y][x] = "+"
                    self.reserved.add((x, y))
                    self.main_roads.add((x, y))
                    self.bridge_orient[(x, y)] = "ns"

    def paint_bridge_ew(self, x0: int, x1: int, y_top: int):
        for x in range(x0, x1 + 1):
            for y in (y_top, y_top + 1):
                if self.in_bounds(x, y):
                    self.grid[y][x] = "+"
                    self.reserved.add((x, y))
                    self.main_roads.add((x, y))
                    self.bridge_orient[(x, y)] = "ew"

    def can_place_building(self, x0: int, y0: int, bw: int, bh: int, *, allow_overwrite_tree: bool = False) -> bool:
        if x0 < 1 or y0 < 1 or x0 + bw > self.w - 1 or y0 + bh > self.h - 2:
            return False
        for y in range(y0, y0 + bh):
            for x in range(x0, x0 + bw):
                if (x, y) in self.occupied or (x, y) in self.reserved:
                    return False
                c = self.grid[y][x]
                if c in ("~", "+", "O", "E", "1", "2", "3", "r"):
                    return False
                if not allow_overwrite_tree and c == "^":
                    return False
        door_x = x0 + bw // 2
        fy = y0 + bh
        if (door_x, fy) in self.occupied:
            return False
        fc = self.grid[fy][door_x]
        if fc in ("~", "^", "O", "H", "#", "h") or fc in DOOR_CHARS:
            return False
        # 绝不堵住正上方建筑的门！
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
            assert self.can_place_building(x0, y0, bw, bh, allow_overwrite_tree=True), (
                f"Cannot place {bid} at ({x0},{y0}) {bw}x{bh}"
            )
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
        elif bid.endswith("_stable"):
            self.grid[door_y][door_x] = "P"
        elif has_door_coord:
            self.grid[door_y][door_x] = "h"

        if self.in_bounds(door_x, door_y + 1):
            cur = self.grid[door_y + 1][door_x]
            if cur not in ("+", "r", "1", "2", "3", "E") and cur not in DOOR_CHARS and (door_x, door_y + 1) not in self.occupied:
                self.grid[door_y + 1][door_x] = front_tile
            self.reserved.add((door_x, door_y + 1))
            if door_char:
                for ox in (-1, 1):
                    if self.in_bounds(door_x + ox, door_y + 1):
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
                if c in ("~", "O", "H", "#", "h", "P", "^") or c in DOOR_CHARS or (nx, ny) in self.occupied:
                    continue
                prev[(nx, ny)] = (cx, cy)
                q.append((nx, ny))
        if target:
            cur = prev[target]
            while cur and cur != (sx, sy):
                cx, cy = cur
                if self.grid[cy][cx] in ("`", "("):
                    self.grid[cy][cx] = road_char
                if reserve:
                    self.reserved.add((cx, cy))
                cur = prev[cur]

    def auto_populate_staggered_houses(
        self,
        prefix: str,
        start_idx: int,
        specs: list[tuple[int, int, str, str, str]],
        target_count: int,
    ) -> int:
        """
        高密度沿斜道与有机林缘阶梯排布精灵树屋：
        - 优先寻找门前正对斜道 '.' 或步石 ':' 的错落位置，其次邻近林缘空地（自动铺步石连入斜道）
        - 允许左右相邻或斜向阶梯错开（形成迷人的斜向屋顶天际线！），同时严格保证南北向至少 1 格屋顶呼吸缝、绝不堵门！
        """
        placed = 0
        idx = start_idx

        for pass_id in (0, 1):
            cands = []
            for y in range(2, self.h - 3):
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
                    sm_specs = [s for s in specs if s[0] == 2]
                    if sm_specs:
                        try_specs.append(sm_specs[(idx + placed) % len(sm_specs)])

                for bw, bh, sprite_key, roof, hname in try_specs:
                    if not self.can_place_building(x0, y0, bw, bh, allow_overwrite_tree=False):
                        continue
                    door_x = x0 + bw // 2
                    fy = y0 + bh
                    if self.grid[fy][door_x] not in (".", ",", ":", "`", "("):
                        continue
                    if pass_id == 0:
                        adj_road = any(
                            self.in_bounds(door_x + dx, fy + dy) and self.grid[fy + dy][door_x + dx] in (".", ",", ":", "+", "r")
                            for dx, dy in ((0, 0), (0, 1), (-1, 0), (1, 0), (-1, 1), (1, 1))
                        )
                        if not adj_road:
                            continue
                    vertical_clash = False
                    for xx in range(x0, x0 + bw):
                        if (xx, y0 - 1) in self.occupied or (xx, y0 + bh) in self.occupied:
                            vertical_clash = True
                            break
                    if vertical_clash:
                        continue
                    bid = f"{prefix}_{idx}"
                    front_ch = "." if self.grid[fy][door_x] == "." else ","
                    self.place_building(
                        bid, hname, roof, sprite_key, x0, y0, bw, bh,
                        door_char=None, has_door_coord=True, front_tile=front_ch, force=True,
                    )
                    self.connect_point_to_road(door_x, fy, road_char=",")
                    idx += 1
                    placed += 1
                    break
        return idx

    def sprinkle_forest_props(self, flower_rate: float = 0.25, tree_pocket_rate: float = 0.05):
        for y in range(2, self.h - 2):
            for x in range(2, self.w - 2):
                if self.grid[y][x] != "`" or (x, y) in self.reserved or (x, y) in self.occupied:
                    continue
                adj_door_front = any(
                    b.get("door") and b["door"]["x"] == x and b["door"]["y"] + 1 == y
                    for b in self.buildings
                )
                if adj_door_front:
                    continue
                r = self.rng.random()
                if r < tree_pocket_rate:
                    adj_road = sum(
                        1 for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))
                        if self.grid[y + dy][x + dx] in (".", "+", "r", ":")
                    )
                    if adj_road == 0:
                        self.grid[y][x] = "^"
                elif r < tree_pocket_rate + flower_rate:
                    self.grid[y][x] = "("

    def verify_and_heal_connectivity(self, start: tuple[int, int], must_reach: list[tuple[int, int]], label: str):
        sx, sy = start
        assert self.grid[sy][sx] in WALKABLE, f"[{label}] start {start} not walkable ({self.grid[sy][sx]})"

        def bfs():
            vis = {(sx, sy)}
            q = deque([(sx, sy)])
            while q:
                cx, cy = q.popleft()
                for nx, ny in ((cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)):
                    if self.in_bounds(nx, ny) and (nx, ny) not in vis and self.grid[ny][nx] in WALKABLE:
                        vis.add((nx, ny))
                        q.append((nx, ny))
            return vis

        vis = bfs()
        for pt in must_reach:
            assert pt in vis, f"[{label}] CRITICAL: point {pt} (char={self.grid[pt[1]][pt[0]]}) NOT reachable from {start}!"

        healed = 0
        for y in range(self.h):
            for x in range(self.w):
                if self.grid[y][x] in WALKABLE and (x, y) not in vis:
                    self.grid[y][x] = "^"
                    healed += 1

        vis2 = bfs()
        unreachable = [
            (x, y) for y in range(self.h) for x in range(self.w)
            if self.grid[y][x] in WALKABLE and (x, y) not in vis2
        ]
        assert not unreachable, f"[{label}] Unreachable walkable cells remain: {unreachable[:5]}"
        print(f"[{label}] OK: {self.w}x{self.h}, buildings={len(self.buildings)}, reachable={len(vis2)}, healed_pockets={healed}")

    def grid_lines(self) -> list[str]:
        return ["".join(row) for row in self.grid]


# ============================================================
# 四大城区定制构建函数（v2 高密斜道精修版）
# ============================================================

def build_gate() -> tuple[OrganicDistrict, list[dict]]:
    """
    1. 銀月城・林門（38x28）—— 新月叶脉林门 + 锐利 45° 菱形林荫星环 + 弯月溪三桥 + 30+ 阶梯树屋
    """
    d = OrganicDistrict(38, 28, seed=107)
    def glade_fn(nx, ny):
        ang = math.atan2(ny, nx)
        r = math.hypot(nx * 0.95, ny * 0.99)
        petal = 0.08 * math.cos(4 * ang - 0.5) + 0.03 * math.sin(3 * ang)
        return r + petal
    d.carve_organic_glade(glade_fn, base_char="`")

    # 1) 弯月荧光溪横贯中庭偏南
    d.paint_curve_water([(2, 16.5), (10, 17.5), (19, 15.8), (28, 17.5), (35, 16.2)], half_w=0.90)

    # 2) 锐利 45° 菱形斜向林荫主干道
    d.paint_disk(18.5, 22.8, 2.7, 2.1, ".")
    d.paint_disk(18.5, 9.5, 2.8, 2.0, ".")
    d.paint_disk(18.5, 2.0, 2.2, 1.2, ".")
    d.paint_diag_road(18, 26, 18, 22, ".", radius=1.08)
    d.paint_diag_road(19, 26, 19, 22, ".", radius=1.08)
    # 西斜菱环 + 环抱会堂汇入北门
    d.paint_diag_road(17, 22, 8, 14, ".", radius=1.10)
    d.paint_diag_road(8, 14, 14, 7, ".", radius=1.10)
    d.paint_diag_road(14, 7, 17, 2, ".", radius=1.08)
    # 东斜菱环 + 环抱会堂汇入北门
    d.paint_diag_road(20, 22, 29, 14, ".", radius=1.10)
    d.paint_diag_road(29, 14, 23, 7, ".", radius=1.10)
    d.paint_diag_road(23, 7, 20, 2, ".", radius=1.08)
    # 中轴线 + 东西细花径
    d.paint_diag_road(18, 20, 18, 10, ".", radius=0.95)
    d.paint_diag_road(19, 20, 19, 10, ".", radius=0.95)
    d.paint_diag_road(9, 13, 28, 13, ",", radius=0.85)
    # 外侧四角斜向民宅支路
    d.paint_diag_road(8, 14, 4, 10, ",", radius=0.85)
    d.paint_diag_road(29, 14, 33, 10, ",", radius=0.85)
    d.paint_diag_road(8, 18, 4, 21, ",", radius=0.85)
    d.paint_diag_road(29, 18, 33, 21, ",", radius=0.85)

    # 3) 三座精灵暖木雕花桥最后铺上，清晰横跨发光月溪！
    d.paint_bridge_ns(11, 16, 18)
    d.paint_bridge_ns(18, 15, 17)
    d.paint_bridge_ns(25, 16, 18)

    # 4) 南花藤拱门 E 与北市集通道 1
    for x in (18, 19):
        d.set_cell(x, 27, "E"); d.reserved.add((x, 27))
        d.set_cell(x, 26, "."); d.reserved.add((x, 26))
        d.set_cell(x, 0, "1");  d.reserved.add((x, 0))
        d.set_cell(x, 1, ".");  d.reserved.add((x, 1))

    # 5) 6 大核心设施 + 林冠马厩 + 银叶大庄园 + 全建模待售小筑 (lot)
    d.place_building("b_gate_g", "森衛遊俠會堂", "gold", "bldg_elf_guild", 16, 5, 5, 3, door_char="g", door_dx=2, front_tile=".", force=True)
    d.place_building("b_gate_manor", "銀葉林蔭樹屋", "green", "bldg_elf_villa_em", 9, 4, 4, 3, front_tile=".", force=True)
    b_lot = d.place_building("b_gate_house_0", "月光精靈雅舍", "gold", "bldg_elf_cottage_lot", 25, 5, 3, 2, front_tile=".", force=True)
    lot_street = {"x": b_lot["door"]["x"], "y": b_lot["door"]["y"] + 1}
    d.set_cell(lot_street["x"], lot_street["y"], ".")
    d.connect_point_to_road(lot_street["x"], lot_street["y"], road_char=".", reserve=True)
    for b in d.buildings:
        if b.get("door"):
            d.connect_point_to_road(b["door"]["x"], b["door"]["y"] + 1, road_char=".", reserve=True)

    d.place_building("b_gate_s", "林間靈草雜貨", "brown", "bldg_elf_shop", 11, 10, 4, 2, door_char="s", door_dx=2, front_tile=".", force=True)
    d.place_building("b_gate_f", "秘銀弓箭工坊", "slate", "bldg_elf_bowyer", 22, 10, 4, 2, door_char="f", door_dx=2, front_tile=".", force=True)
    d.place_building("b_gate_i", "銀葉樹冠旅舍", "blue", "bldg_elf_inn", 7, 19, 5, 3, door_char="i", door_dx=2, front_tile=".", force=True)
    d.place_building("b_gate_t", "月露精靈酒館", "green", "bldg_elf_tavern", 23, 19, 4, 2, door_char="t", door_dx=2, front_tile=".", force=True)
    d.place_building("b_gate_d", "月光織葉裁縫", "green", "bldg_elf_tailor", 29, 10, 3, 2, door_char="d", door_dx=1, front_tile=".", force=True)
    d.place_building("b_gate_stable", "林冠白馬驛廄", "green", "bldg_elf_stable", 3, 12, 4, 2, front_tile=",", force=True)
    for b in d.buildings:
        if b.get("door"):
            d.connect_point_to_road(b["door"]["x"], b["door"]["y"] + 1, road_char=".", reserve=True)

    # 6) 沿 45° 斜道阶梯排布的明星树屋群（左右阶梯拾级而上！）
    curated = [
        # 西北斜阶梯
        ("b_gate_house_1", "銀月晴嵐居", "blue", "bldg_elf_house_mo_sm", 6, 7, 2, 2),
        ("b_gate_house_2", "紫藤微風舍", "purple", "bldg_elf_house_wi_sm", 4, 9, 2, 2),
        ("b_gate_house_3", "白石花庭宅", "green", "bldg_elf_house_em_md", 12, 1, 3, 2),
        # 东北斜阶梯
        ("b_gate_house_4", "紫藤林蔭舍", "purple", "bldg_elf_house_wi_md", 23, 1, 3, 2),
        ("b_gate_house_5", "秋葉微風居", "gold", "bldg_elf_house_au_sm", 29, 6, 2, 2),
        ("b_gate_house_6", "翡翠小樹屋", "green", "bldg_elf_house_em_sm", 32, 8, 2, 2),
        # 西南与东侧溪畔斜阶梯
        ("b_gate_house_7", "金葉巡林宅", "gold", "bldg_elf_house_au_md", 28, 19, 3, 2),
        ("b_gate_house_8", "月影花語居", "blue", "bldg_elf_house_mo_sm", 14, 19, 2, 2),
        ("b_gate_house_9", "紫藤星露舍", "purple", "bldg_elf_house_wi_sm", 21, 22, 2, 2),
        ("b_gate_house_10", "翠葉小築", "green", "bldg_elf_house_em_sm", 13, 23, 2, 2),
        ("b_gate_house_11", "銀月花庭舍", "blue", "bldg_elf_house_mo_sm", 24, 23, 2, 2),
        ("b_gate_house_12", "秋風歌詠居", "gold", "bldg_elf_house_au_sm", 5, 22, 2, 2),
        ("b_gate_house_13", "紫藤溪畔舍", "purple", "bldg_elf_house_wi_sm", 31, 21, 2, 2),
        ("b_gate_house_14", "翠冠東軒", "green", "bldg_elf_house_em_sm", 32, 13, 2, 2),
    ]
    next_idx = 1
    for bid, nm, rf, sp, x0, y0, bw, bh in curated:
        if d.can_place_building(x0, y0, bw, bh, allow_overwrite_tree=False):
            d.place_building(bid, nm, rf, sp, x0, y0, bw, bh, front_tile=",", force=True)
            d.connect_point_to_road(x0 + bw // 2, y0 + bh, road_char=",")
            next_idx = int(bid.split("_")[-1]) + 1

    house_pool = [
        (2, 2, "bldg_elf_house_em_sm", "green", "銀葉小樹屋"),
        (2, 2, "bldg_elf_house_mo_sm", "blue", "銀月精靈舍"),
        (2, 2, "bldg_elf_house_wi_sm", "purple", "紫藤花語居"),
        (2, 2, "bldg_elf_house_au_sm", "gold", "金葉林蔭居"),
        (3, 2, "bldg_elf_house_em_md", "green", "翠冠花庭宅"),
        (3, 2, "bldg_elf_house_mo_md", "blue", "月光白石居"),
        (3, 2, "bldg_elf_house_wi_md", "purple", "紫藤雅舍"),
        (3, 2, "bldg_elf_house_au_md", "gold", "秋風歌詠居"),
    ]
    d.auto_populate_staggered_houses("b_gate_house", next_idx, house_pool, target_count=16)

    for b in d.buildings:
        if b.get("door"):
            d.connect_point_to_road(b["door"]["x"], b["door"]["y"] + 1, road_char=",")

    d.set_cell(18, 22, "O")
    for sx, sy in ((15, 22), (22, 22), (15, 9), (22, 9)):
        if d.get_cell(sx, sy) in (".", ",", "`") and (sx, sy) not in d.occupied:
            d.set_cell(sx, sy, "q")
    chests = [(4, 15), (33, 11)]
    for cx, cy in chests:
        d.set_cell(cx, cy, "$")
        d.connect_point_to_road(cx, cy, road_char=",")

    d.sprinkle_forest_props(flower_rate=0.26, tree_pocket_rate=0.05)
    d.set_cell(lot_street["x"], lot_street["y"], ".")

    must_reach = [(18, 26), (19, 26), (18, 1), (19, 1), (lot_street["x"], lot_street["y"])] + chests
    for b in d.buildings:
        if b["id"] in ("b_gate_g", "b_gate_i", "b_gate_t", "b_gate_f", "b_gate_d", "b_gate_s"):
            must_reach.append((b["door"]["x"], b["door"]["y"] + 1))
    d.verify_and_heal_connectivity((18, 26), must_reach, "silvermoon/gate")

    lots = [{"x": b_lot["door"]["x"], "y": b_lot["door"]["y"], "street": lot_street}]
    return d, lots


def build_market() -> tuple[OrganicDistrict, list[dict], dict]:
    """
    2. 銀月城・月光市集（38x28）—— 八瓣星泉水城 + 中心生命之泉岛 + 45° 星瓣斜道 + 30+ 商坊树屋
    """
    d = OrganicDistrict(38, 28, seed=209)
    def glade_fn(nx, ny):
        ang = math.atan2(ny, nx)
        r = math.hypot(nx * 0.94, ny * 0.98)
        petal = 0.08 * math.cos(6 * ang) + 0.03 * math.sin(4 * ang)
        return r + petal
    d.carve_organic_glade(glade_fn, base_char="`")

    # 1) 生命之泉圣岛环岛月水 '~'
    cx, cy = 18.5, 14.0
    for y in range(2, d.h - 2):
        for x in range(2, d.w - 2):
            dist = math.hypot((x - cx) / 1.24, (y - cy) / 0.94)
            if 4.3 <= dist <= 5.7:
                d.grid[y][x] = "~"

    # 2) 中央叶纹广场 + 锐利 45° 四方星瓣斜道 + 八角外环商道
    d.paint_disk(cx, cy, 4.2, 3.3, ".")
    d.paint_diag_road(18, 26, 18, 19, ".", radius=1.08)
    d.paint_diag_road(19, 26, 19, 19, ".", radius=1.08)
    d.paint_diag_road(18, 9, 18, 1, ".", radius=1.08)
    d.paint_diag_road(19, 9, 19, 1, ".", radius=1.08)
    # 45° 四射星瓣主斜道（NW / NE / SW / SE）
    d.paint_diag_road(13, 10, 7, 5, ".", radius=1.08)
    d.paint_diag_road(24, 10, 30, 5, ".", radius=1.08)
    d.paint_diag_road(13, 18, 7, 22, ".", radius=1.08)
    d.paint_diag_road(24, 18, 30, 22, ".", radius=1.08)
    # 外星环斜折串联（八角形而非矩形！）
    d.paint_diag_road(7, 5, 4, 13, ".", radius=1.05)
    d.paint_diag_road(4, 13, 7, 22, ".", radius=1.05)
    d.paint_diag_road(30, 5, 33, 13, ".", radius=1.05)
    d.paint_diag_road(33, 13, 30, 22, ".", radius=1.05)
    d.paint_diag_road(7, 22, 17, 25, ".", radius=1.05)
    d.paint_diag_road(30, 22, 20, 25, ".", radius=1.05)
    d.paint_diag_road(7, 5, 17, 3, ".", radius=1.05)
    d.paint_diag_road(30, 5, 20, 3, ".", radius=1.05)
    # 东西桥外接通道
    d.paint_diag_road(5, 13, 11, 13, ".", radius=0.98)
    d.paint_diag_road(26, 13, 32, 13, ".", radius=0.98)

    # 3) 4 座精灵雕花木桥（清晰分明南北向与东西向！）
    d.paint_bridge_ns(18, 8, 10)
    d.paint_bridge_ns(18, 18, 20)
    d.paint_bridge_ew(11, 13, 13)
    d.paint_bridge_ew(24, 26, 13)

    # 4) 南入口 1 与北入口 2
    for x in (18, 19):
        d.set_cell(x, 27, "1"); d.reserved.add((x, 27))
        d.set_cell(x, 26, "."); d.reserved.add((x, 26))
        d.set_cell(x, 0, "2");  d.reserved.add((x, 0))
        d.set_cell(x, 1, ".");  d.reserved.add((x, 1))

    # 5) 生命之泉 O + 地标 lm_spring_of_life (严格 '.')
    d.set_cell(18, 13, "O"); d.reserved.add((18, 13))
    d.set_cell(19, 13, "O"); d.reserved.add((19, 13))
    spring_lm = {"area": "silvermoon/market", "x": 18, "y": 15}
    d.set_cell(spring_lm["x"], spring_lm["y"], "."); d.reserved.add((spring_lm["x"], spring_lm["y"]))

    # 6) 5 大核心设施 + 全建模商区待售小筑 (lot)
    d.place_building("b_market_c", "月輝自然神殿", "gold", "bldg_elf_temple", 21, 2, 5, 3, door_char="c", door_dx=2, front_tile=".", force=True)
    d.place_building("b_market_a", "花霧雅閣", "purple", "bldg_elf_brothel", 8, 6, 5, 3, door_char="a", door_dx=2, front_tile=".", force=True)
    d.place_building("b_market_m", "自然奧術聖齋", "purple", "bldg_elf_magic", 25, 6, 4, 3, door_char="m", door_dx=2, front_tile=".", force=True)
    d.place_building("b_market_j", "星露珠寶樹屋", "purple", "bldg_elf_jeweler", 28, 10, 3, 2, door_char="j", door_dx=1, front_tile=".", force=True)
    d.place_building("b_market_e", "風葉耳目亭", "slate", "bldg_elf_informant", 8, 17, 3, 2, door_char="e", door_dx=1, front_tile=".", force=True)
    b_lot = d.place_building("b_market_house_0", "月光精靈雅舍", "gold", "bldg_elf_cottage_lot", 26, 17, 3, 2, front_tile=".", force=True)
    lot_street = {"x": b_lot["door"]["x"], "y": b_lot["door"]["y"] + 1}
    d.set_cell(lot_street["x"], lot_street["y"], ".")
    d.connect_point_to_road(lot_street["x"], lot_street["y"], road_char=".", reserve=True)
    for b in d.buildings:
        if b.get("door"):
            d.connect_point_to_road(b["door"]["x"], b["door"]["y"] + 1, road_char=".", reserve=True)

    # 7) 沿八角星环阶梯排布丰富的精灵商舍与树屋
    curated = [
        ("b_market_house_1", "銀月水岸大宅", "blue", "bldg_elf_villa_mo", 12, 2, 4, 3),
        ("b_market_house_2", "紫藤香坊舍", "purple", "bldg_elf_house_wi_sm", 6, 10, 2, 2),
        ("b_market_house_3", "翠葉西軒", "green", "bldg_elf_house_em_sm", 2, 11, 2, 2),
        ("b_market_house_4", "金葉花閣", "gold", "bldg_elf_house_au_sm", 2, 15, 2, 2),
        ("b_market_house_5", "秋陽商客舍", "gold", "bldg_elf_house_au_md", 12, 21, 3, 2),
        ("b_market_house_6", "星露雅居", "blue", "bldg_elf_house_mo_md", 22, 21, 3, 2),
        ("b_market_house_7", "紫藤東軒", "purple", "bldg_elf_house_wi_sm", 34, 11, 2, 2),
        ("b_market_house_8", "翡翠露台居", "green", "bldg_elf_house_em_sm", 34, 15, 2, 2),
        ("b_market_house_9", "銀月小閣", "blue", "bldg_elf_house_mo_sm", 30, 7, 2, 2),
        ("b_market_house_10", "金葉書舍", "gold", "bldg_elf_house_au_sm", 5, 19, 2, 2),
        ("b_market_house_11", "紫藤星舍", "purple", "bldg_elf_house_wi_sm", 30, 19, 2, 2),
        ("b_market_house_12", "翠冠北舍", "green", "bldg_elf_house_em_sm", 27, 2, 2, 2),
        ("b_market_house_13", "銀月北舍", "blue", "bldg_elf_house_mo_sm", 9, 2, 2, 2),
    ]
    next_idx = 1
    for bid, nm, rf, sp, x0, y0, bw, bh in curated:
        if d.can_place_building(x0, y0, bw, bh, allow_overwrite_tree=False):
            d.place_building(bid, nm, rf, sp, x0, y0, bw, bh, front_tile=",", force=True)
            d.connect_point_to_road(x0 + bw // 2, y0 + bh, road_char=",")
            next_idx = int(bid.split("_")[-1]) + 1

    house_pool = [
        (2, 2, "bldg_elf_house_em_sm", "green", "翡翠靈草舍"),
        (2, 2, "bldg_elf_house_mo_sm", "blue", "月露小築"),
        (2, 2, "bldg_elf_house_wi_sm", "purple", "紫藤星舍"),
        (2, 2, "bldg_elf_house_au_sm", "gold", "金葉商舍"),
        (3, 2, "bldg_elf_house_em_md", "green", "翠影花庭宅"),
        (3, 2, "bldg_elf_house_mo_md", "blue", "銀月水畔居"),
        (3, 2, "bldg_elf_house_wi_md", "purple", "紫藤花閣"),
        (3, 2, "bldg_elf_house_au_md", "gold", "琥珀林間居"),
    ]
    d.auto_populate_staggered_houses("b_market_house", next_idx, house_pool, target_count=18)

    for b in d.buildings:
        if b.get("door"):
            d.connect_point_to_road(b["door"]["x"], b["door"]["y"] + 1, road_char=",")

    for sx, sy in ((15, 13), (16, 15), (21, 15), (22, 13), (15, 24), (22, 24)):
        if d.get_cell(sx, sy) in (".", ",", "`") and (sx, sy) not in d.occupied:
            d.set_cell(sx, sy, "q")

    chests = [(4, 8), (33, 18)]
    for cx0, cy0 in chests:
        d.set_cell(cx0, cy0, "$")
        d.connect_point_to_road(cx0, cy0, road_char=",")

    d.sprinkle_forest_props(flower_rate=0.25, tree_pocket_rate=0.05)
    d.set_cell(lot_street["x"], lot_street["y"], ".")
    d.set_cell(spring_lm["x"], spring_lm["y"], ".")

    must_reach = [(18, 26), (18, 1), (lot_street["x"], lot_street["y"]), (spring_lm["x"], spring_lm["y"])] + chests
    for b in d.buildings:
        if b["id"] in ("b_market_c", "b_market_a", "b_market_m", "b_market_j", "b_market_e"):
            must_reach.append((b["door"]["x"], b["door"]["y"] + 1))
    d.verify_and_heal_connectivity((18, 26), must_reach, "silvermoon/market")

    lots = [{"x": b_lot["door"]["x"], "y": b_lot["door"]["y"], "street": lot_street}]
    return d, lots, spring_lm


def build_noble() -> tuple[OrganicDistrict, list[dict], dict, dict]:
    """
    3. 銀月城・樹冠區（36x28）—— 双弧新月星环 + 圣树与神殿疏朗分层 + 2 栋豪华双层待售树冠庄园
    """
    d = OrganicDistrict(36, 28, seed=311)
    def glade_fn(nx, ny):
        ang = math.atan2(ny, nx)
        r = math.hypot(nx * 0.94, ny * 0.98)
        petal = 0.07 * math.cos(5 * ang + 0.4)
        return r + petal
    d.carve_organic_glade(glade_fn, base_char="`")

    # 1) 东西对称月镜弯池 '~'
    d.paint_curve_water([(3, 11), (5, 14), (3, 17)], half_w=0.95)
    d.paint_curve_water([(32, 11), (30, 14), (32, 17)], half_w=0.95)

    # 2) 中央「月輝之母」圣树圆广场 + 锐利 45° 菱形星环贵宅大道
    cx, cy = 17.5, 14.5
    d.paint_disk(cx, cy, 3.8, 3.2, ".")
    d.paint_disk(17.5, 2.5, 2.5, 1.4, ".")
    # 菱形四条 45° 宽斜道
    d.paint_diag_road(17, 24, 8, 15, ".", radius=1.08)
    d.paint_diag_road(8, 15, 13, 8, ".", radius=1.08)
    d.paint_diag_road(13, 8, 16, 3, ".", radius=1.08)
    d.paint_diag_road(18, 24, 27, 15, ".", radius=1.08)
    d.paint_diag_road(27, 15, 22, 8, ".", radius=1.08)
    d.paint_diag_road(22, 8, 19, 3, ".", radius=1.08)
    # 南北轴线 + 东西连廊
    d.paint_diag_road(17, 26, 17, 17, ".", radius=1.08)
    d.paint_diag_road(18, 26, 18, 17, ".", radius=1.08)
    d.paint_diag_road(17, 4, 17, 1, ".", radius=1.08)
    d.paint_diag_road(18, 4, 18, 1, ".", radius=1.08)
    d.paint_diag_road(9, 15, 26, 15, ".", radius=1.00)

    # 3) 打开南入口 2 与北入口 3
    for x in (17, 18):
        d.set_cell(x, 27, "2"); d.reserved.add((x, 27))
        d.set_cell(x, 26, "."); d.reserved.add((x, 26))
        d.set_cell(x, 0, "3");  d.reserved.add((x, 0))
        d.set_cell(x, 1, ".");  d.reserved.add((x, 1))

    # 4) 中央「月輝之母」圣树 O 在 y=14，同时保护圣树与北方神殿之间的神圣中轴视线（绝不插杂宅！）
    d.set_cell(17, 14, "O"); d.reserved.add((17, 14))
    d.set_cell(18, 14, "O"); d.reserved.add((18, 14))
    for ry in range(9, 14):
        for rx in range(14, 22):
            d.reserved.add((rx, ry))
    d.paint_diag_road(17, 12, 17, 9, ".", radius=0.95)
    d.paint_diag_road(18, 12, 18, 9, ".", radius=0.95)
    mother_lm = {"area": "silvermoon/noble", "x": 17, "y": 16}
    dream_exit = {"area": "silvermoon/noble", "x": 18, "y": 16}
    d.set_cell(mother_lm["x"], mother_lm["y"], "."); d.reserved.add((mother_lm["x"], mother_lm["y"]))
    d.set_cell(dream_exit["x"], dream_exit["y"], "."); d.reserved.add((dream_exit["x"], dream_exit["y"]))

    # 5) 3 大核心设施（神殿上移至 y=5，与月母圣树层次分明、互不遮挡！）
    d.place_building("b_noble_c", "月輝自然神殿", "gold", "bldg_elf_temple", 15, 5, 5, 3, door_char="c", door_dx=2, front_tile=".", force=True)
    d.place_building("b_noble_k", "光藤紋身館", "purple", "bldg_elf_tattoo", 10, 10, 3, 2, door_char="k", door_dx=1, front_tile=".", force=True)
    d.place_building("b_noble_x", "銀月刻印齋", "blue", "bldg_elf_carver", 22, 10, 3, 2, door_char="x", door_dx=1, front_tile=".", force=True)

    # 2 栋豪华双层待售树冠庄园 (lots -> 自动 40,000cc manor!)
    lot0 = d.place_building("b_noble_house_0", "月光精靈雅舍", "blue", "bldg_elf_villa_mo", 8, 18, 4, 3, front_tile=".", force=True)
    lot0_st = {"x": lot0["door"]["x"], "y": lot0["door"]["y"] + 1}
    d.set_cell(lot0_st["x"], lot0_st["y"], ".")
    d.connect_point_to_road(lot0_st["x"], lot0_st["y"], road_char=".")

    lot1 = d.place_building("b_noble_house_1", "古樹歌詠居", "purple", "bldg_elf_villa_wi", 23, 18, 4, 3, front_tile=".", force=True)
    lot1_st = {"x": lot1["door"]["x"], "y": lot1["door"]["y"] + 1}
    d.set_cell(lot1_st["x"], lot1_st["y"], ".")
    d.connect_point_to_road(lot1_st["x"], lot1_st["y"], road_char=".", reserve=True)
    for b in d.buildings:
        if b.get("door"):
            d.connect_point_to_road(b["door"]["x"], b["door"]["y"] + 1, road_char=".", reserve=True)

    # 6) 环绕星环的贵族树冠大宅与精舍群
    curated = [
        ("b_noble_house_2", "銀葉公爵樹邸", "green", "bldg_elf_villa_em", 9, 3, 4, 3),
        ("b_noble_house_3", "星冠月影豪宅", "blue", "bldg_elf_villa_mo", 22, 3, 4, 3),
        ("b_noble_house_4", "紫藤長老別院", "purple", "bldg_elf_villa_wi", 4, 7, 4, 3),
        ("b_noble_house_5", "翠微詠唱大宅", "green", "bldg_elf_villa_em", 27, 7, 4, 3),
        ("b_noble_house_6", "白石花庭宅", "blue", "bldg_elf_house_mo_md", 13, 19, 3, 2),
        ("b_noble_house_7", "紫藤星露居", "purple", "bldg_elf_house_wi_md", 19, 19, 3, 2),
        ("b_noble_house_8", "月影花冠宅", "green", "bldg_elf_house_em_md", 11, 23, 3, 2),
        ("b_noble_house_9", "金葉儀禮舍", "gold", "bldg_elf_house_au_md", 21, 23, 3, 2),
        ("b_noble_house_10", "銀月近衛閣", "blue", "bldg_elf_house_mo_sm", 6, 13, 2, 2),
        ("b_noble_house_11", "紫藤侍從舍", "purple", "bldg_elf_house_wi_sm", 27, 13, 2, 2),
        ("b_noble_house_12", "翡翠湖畔舍", "green", "bldg_elf_house_em_sm", 5, 20, 2, 2),
        ("b_noble_house_13", "秋葉貴客軒", "gold", "bldg_elf_house_au_sm", 28, 20, 2, 2),
    ]
    next_idx = 2
    for bid, nm, rf, sp, x0, y0, bw, bh in curated:
        if d.can_place_building(x0, y0, bw, bh, allow_overwrite_tree=False):
            d.place_building(bid, nm, rf, sp, x0, y0, bw, bh, front_tile=",", force=True)
            d.connect_point_to_road(x0 + bw // 2, y0 + bh, road_char=",")
            next_idx = int(bid.split("_")[-1]) + 1

    house_pool = [
        (3, 2, "bldg_elf_house_mo_md", "blue", "銀月貴族雅舍"),
        (3, 2, "bldg_elf_house_wi_md", "purple", "紫藤花庭居"),
        (3, 2, "bldg_elf_house_em_md", "green", "翡翠樹冠宅"),
        (2, 2, "bldg_elf_house_mo_sm", "blue", "星輝小閣"),
        (2, 2, "bldg_elf_house_wi_sm", "purple", "紫藤精舍"),
        (2, 2, "bldg_elf_house_au_sm", "gold", "金葉雅軒"),
    ]
    d.auto_populate_staggered_houses("b_noble_house", next_idx, house_pool, target_count=14)

    for b in d.buildings:
        if b.get("door"):
            d.connect_point_to_road(b["door"]["x"], b["door"]["y"] + 1, road_char=",")

    chest = (17, 2)
    d.set_cell(chest[0], chest[1], "$")
    d.connect_point_to_road(chest[0], chest[1], road_char=".")

    d.sprinkle_forest_props(flower_rate=0.28, tree_pocket_rate=0.05)
    d.set_cell(lot0_st["x"], lot0_st["y"], ".")
    d.set_cell(lot1_st["x"], lot1_st["y"], ".")
    d.set_cell(mother_lm["x"], mother_lm["y"], ".")
    d.set_cell(dream_exit["x"], dream_exit["y"], ".")

    must_reach = [
        (17, 26), (17, 1),
        (lot0_st["x"], lot0_st["y"]), (lot1_st["x"], lot1_st["y"]),
        (mother_lm["x"], mother_lm["y"]), (dream_exit["x"], dream_exit["y"]),
        chest,
    ]
    for b in d.buildings:
        if b["id"] in ("b_noble_c", "b_noble_k", "b_noble_x"):
            must_reach.append((b["door"]["x"], b["door"]["y"] + 1))
    d.verify_and_heal_connectivity((17, 26), must_reach, "silvermoon/noble")

    lots = [
        {"x": lot0["door"]["x"], "y": lot0["door"]["y"], "street": lot0_st},
        {"x": lot1["door"]["x"], "y": lot1["door"]["y"], "street": lot1_st},
    ]
    return d, lots, mother_lm, dream_exit


def build_palace() -> OrganicDistrict:
    """
    4. 銀月城・月影聖樹王殿（34x26）—— 盛开圣莲花瓣王庭 + 一气呵成翡翠金纹长毯 + 对称清澈弯月圣池 + 15+ 栋王庭殿阁
    """
    d = OrganicDistrict(34, 26, seed=413)
    def glade_fn(nx, ny):
        ang = math.atan2(ny, nx)
        r = math.hypot(nx * 0.94, ny * 0.98)
        petal = 0.08 * math.cos(5 * ang - math.pi / 2)
        return r + petal
    d.carve_organic_glade(glade_fn, base_char="`")

    # 1) 中央星莲王庭广场 + 四条锐利 45° 斜向仪礼花廊（先铺路，再留出整片清澈圣池！）
    d.paint_disk(16.5, 13.0, 4.4, 3.3, ".")
    d.paint_diag_road(16, 24, 16, 8, ".", radius=1.08)
    d.paint_diag_road(17, 24, 17, 8, ".", radius=1.08)
    # 翡翠金纹仪礼长毯 r 从南入口一气呵成直通王殿台阶！
    for y in range(8, 25):
        d.set_cell(16, y, "r"); d.reserved.add((16, y))
        d.set_cell(17, y, "r"); d.reserved.add((17, y))

    # 45° 斜向仪礼花廊环抱圣殿
    d.paint_diag_road(13, 12, 6, 8, ".", radius=1.05)
    d.paint_diag_road(20, 12, 27, 8, ".", radius=1.05)
    d.paint_diag_road(13, 15, 7, 21, ".", radius=1.05)
    d.paint_diag_road(20, 15, 26, 21, ".", radius=1.05)
    # 左右花廊南北贯通
    d.paint_diag_road(6, 9, 6, 20, ",", radius=0.92)
    d.paint_diag_road(27, 9, 27, 20, ",", radius=0.92)

    # 2) 左右对称的清澈完整「新月护殿圣池」'~'（坐落在西南/东南仪礼绿洲内，不被任何路切碎！）
    d.paint_curve_water([(10, 17.5), (11, 20.0), (13, 22.0)], half_w=0.95)
    d.paint_curve_water([(23, 17.5), (22, 20.0), (20, 22.0)], half_w=0.95)
    # 两座精致东西向精灵雕花木桥优雅跨越护殿圣池，连入翡翠红毯大道！
    d.paint_bridge_ew(10, 13, 19)
    d.paint_bridge_ew(20, 23, 19)
    # 桥西/桥东步石连入斜向花廊
    d.paint_diag_road(7, 19, 9, 19, ",", radius=0.85)
    d.paint_diag_road(24, 19, 26, 19, ",", radius=0.85)
    d.paint_diag_road(14, 19, 15, 19, ".", radius=0.85)
    d.paint_diag_road(18, 19, 19, 19, ".", radius=0.85)

    # 3) 打开南入口 3（回树冠区）
    for x in (16, 17):
        d.set_cell(x, 25, "3"); d.reserved.add((x, 25))
        d.set_cell(x, 24, "r"); d.reserved.add((x, 24))

    # 4) 宏伟核心王殿 + 对称斜翼双偏殿
    d.place_building("b_palace_main", "月影聖樹王殿", "gold", "bldg_elf_palace_main", 14, 4, 6, 4, door_dx=3, front_tile="r", force=True)
    d.place_building("b_palace_wing_0", "王廷偏殿", "blue", "bldg_elf_palace_wing", 8, 6, 4, 3, door_dx=2, front_tile=".", force=True)
    d.place_building("b_palace_wing_1", "王廷偏殿", "blue", "bldg_elf_palace_wing", 22, 6, 4, 3, door_dx=2, front_tile=".", force=True)

    # 5) 环绕王庭莲瓣的对称王室祭司阁、圣树近卫楼、林冠宾客轩与仪礼花亭（14 栋精修对称建筑！）
    curated = [
        ("b_palace_house_0", "月影祭司大閣", "purple", "bldg_elf_villa_wi", 2, 10, 4, 3),
        ("b_palace_house_1", "星輝近衛樹樓", "blue", "bldg_elf_villa_mo", 28, 10, 4, 3),
        ("b_palace_house_2", "聖樹書庫小樓", "green", "bldg_elf_house_em_md", 2, 15, 3, 2),
        ("b_palace_house_3", "花霧詠唱亭閣", "purple", "bldg_elf_house_wi_md", 29, 15, 3, 2),
        ("b_palace_house_4", "銀葉王室別軒", "blue", "bldg_elf_house_mo_sm", 9, 13, 2, 2),
        ("b_palace_house_5", "紫藤儀禮小閣", "purple", "bldg_elf_house_wi_sm", 23, 13, 2, 2),
        ("b_palace_house_6", "翠冠南衛舍", "green", "bldg_elf_house_em_sm", 4, 21, 2, 2),
        ("b_palace_house_7", "金葉南衛舍", "gold", "bldg_elf_house_au_sm", 28, 21, 2, 2),
        ("b_palace_house_8", "星露貴賓軒", "blue", "bldg_elf_house_mo_sm", 12, 22, 2, 2),
        ("b_palace_house_9", "月華貴賓軒", "purple", "bldg_elf_house_wi_sm", 20, 22, 2, 2),
        ("b_palace_house_10", "北林歌詠亭", "green", "bldg_elf_house_em_sm", 6, 3, 2, 2),
        ("b_palace_house_11", "北林星語亭", "blue", "bldg_elf_house_mo_sm", 26, 3, 2, 2),
    ]
    for bid, nm, rf, sp, x0, y0, bw, bh in curated:
        if d.can_place_building(x0, y0, bw, bh, allow_overwrite_tree=True):
            d.place_building(bid, nm, rf, sp, x0, y0, bw, bh, front_tile=",", force=True)
            d.connect_point_to_road(x0 + bw // 2, y0 + bh, road_char=",")

    for b in d.buildings:
        if b.get("door"):
            d.connect_point_to_road(b["door"]["x"], b["door"]["y"] + 1, road_char=",")

    # 中央广场对称双水晶月泉 O + 王庭花坛宝箱 $（绝不压红毯！）
    d.set_cell(13, 13, "O")
    d.set_cell(20, 13, "O")
    chest = (20, 9)
    d.set_cell(chest[0], chest[1], "$")
    d.connect_point_to_road(chest[0], chest[1], road_char=".")

    d.sprinkle_forest_props(flower_rate=0.34, tree_pocket_rate=0.04)

    must_reach = [(16, 24), (17, 24), (17, 8), chest]
    d.verify_and_heal_connectivity((16, 24), must_reach, "silvermoon/palace")
    return d


# ============================================================
# 高清所见即所得预览图渲染器
# ============================================================
def render_preview(district_id: str, d: OrganicDistrict, anchors: dict, out_path: Path):
    T = 40
    W, H = d.w * T, d.h * T
    img = Image.new("RGBA", (W, H), (34, 62, 42, 255))

    def load_t(name):
        return Image.open(ASSETS / "tiles" / f"{name}.webp").convert("RGBA").resize((T, T), Image.Resampling.LANCZOS)

    def load_p(name):
        return Image.open(ASSETS / "props" / f"{name}.webp").convert("RGBA")

    stones = [load_t("stone_0"), load_t("stone_1"), load_t("stone_2")]
    plazas = [load_t("plaza_0"), load_t("plaza_1"), load_t("plaza_2")]
    alleys = [load_t("alley_0"), load_t("alley_1"), load_t("alley_2")]
    grasses = [load_t("grass_0"), load_t("grass_1"), load_t("grass_2"), load_t("grass_3")]
    waters = [load_t("water_0"), load_t("water_1")]
    carpet = load_t("carpet_0")
    br_ns_l, br_ns_r = load_t("bridge_ns_l"), load_t("bridge_ns_r")
    br_ew_t, br_ew_b = load_t("bridge_ew_t"), load_t("bridge_ew_b")

    trees = [load_p("tree_emerald_0"), load_p("tree_emerald_1"), load_p("tree_wisteria"), load_p("tree_moon_pine")]
    bush = load_p("bush_flower")
    mush = load_p("mushroom_glow")
    fountain = load_p("fountain_moon")
    mother_tree = load_p("mother_tree")
    archway = load_p("archway_vine")
    stall = load_p("stall_elf")

    for y in range(d.h):
        for x in range(d.w):
            c = d.grid[y][x]
            hsh = (x * 37 + y * 17) & 255
            if c == "~":
                tile = waters[hsh % 2]
            elif c == "+":
                ori = d.bridge_orient.get((x, y))
                if ori == "ns":
                    right_b = x < d.w - 1 and d.grid[y][x + 1] == "+"
                    tile = br_ns_l if right_b else br_ns_r
                else:
                    down_b = y < d.h - 1 and d.grid[y + 1][x] == "+"
                    tile = br_ew_t if down_b else br_ew_b
            elif c == "r":
                tile = carpet
            elif c in (".", ":", "E", "1", "2", "3", "O"):
                cx, cy = d.w / 2.0, d.h / 2.0
                if c == ":" or math.hypot(x - cx, y - cy) < 5.0:
                    tile = plazas[hsh % 3]
                else:
                    tile = stones[hsh % 3]
            elif c in (",", "q", "$"):
                tile = alleys[hsh % 3]
            else:
                tile = grasses[hsh % 4]
            img.alpha_composite(tile, (x * T, y * T))

    b_by_y: dict[int, list[dict]] = {}
    for b in d.buildings:
        max_y = max(c[1] for c in b["cells"])
        b_by_y.setdefault(max_y, []).append(b)

    o_visited = set()
    for y in range(d.h):
        for x in range(d.w):
            c = d.grid[y][x]
            hsh = (x * 53 + y * 29) & 255
            if c == "^":
                tr = trees[hsh % len(trees)]
                tw = int(T * 1.48)
                th = int(tw * tr.height / tr.width)
                tim = tr.resize((tw, th), Image.Resampling.LANCZOS)
                img.alpha_composite(tim, (x * T + T // 2 - tw // 2, (y + 1) * T - th + 4))
            elif c == "(":
                sp = mush if (hsh % 5 == 0) else bush
                pw = int(T * 0.88)
                ph = int(pw * sp.height / sp.width)
                pim = sp.resize((pw, ph), Image.Resampling.LANCZOS)
                img.alpha_composite(pim, (x * T + T // 2 - pw // 2, (y + 1) * T - ph))
            elif c == "q":
                pw = int(T * 1.15)
                ph = int(pw * stall.height / stall.width)
                pim = stall.resize((pw, ph), Image.Resampling.LANCZOS)
                img.alpha_composite(pim, (x * T + T // 2 - pw // 2, (y + 1) * T - ph + 2))
            elif c == "O" and (x, y) not in o_visited:
                o_visited.add((x, y))
                if x + 1 < d.w and d.grid[y][x + 1] == "O":
                    o_visited.add((x + 1, y))
                    cx_px = (x + 1) * T
                    sp = mother_tree if district_id == "noble" else fountain
                    pw = int(T * (3.6 if district_id == "noble" else 2.2))
                else:
                    cx_px = x * T + T // 2
                    sp = fountain
                    pw = int(T * 1.65)
                ph = int(pw * sp.height / sp.width)
                pim = sp.resize((pw, ph), Image.Resampling.LANCZOS)
                img.alpha_composite(pim, (cx_px - pw // 2, (y + 1) * T - ph + 6))

        for b in b_by_y.get(y, []):
            sp_key = d.building_sprites[b["id"]]
            bim = Image.open(ASSETS / "buildings" / f"{sp_key}.webp").convert("RGBA")
            anc = anchors[sp_key]
            xs = [c[0] for c in b["cells"]]
            ys = [c[1] for c in b["cells"]]
            bw_cells = max(xs) - min(xs) + 1
            target_w = int((bw_cells + 0.55) * T)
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

    if district_id == "gate":
        aw = int(T * 3.0)
        ah = int(aw * archway.height / archway.width)
        aim = archway.resize((aw, ah), Image.Resampling.LANCZOS)
        img.alpha_composite(aim, (19 * T - aw // 2, 27 * T - ah + 14))

    draw = ImageDraw.Draw(img)
    draw.rectangle([10, 10, 440, 38], fill=(16, 36, 24, 210))
    draw.text((20, 18), f"Silvermoon / {district_id} ({d.w}x{d.h}, {len(d.buildings)} buildings)", fill=(232, 250, 224, 255))
    img.save(out_path)


def main():
    anchors = json.loads((ASSETS / "anchors.json").read_text(encoding="utf-8"))
    PREVIEW.mkdir(parents=True, exist_ok=True)

    d_gate, gate_lots = build_gate()
    d_market, market_lots, spring_lm = build_market()
    d_noble, noble_lots, mother_lm, dream_exit = build_noble()
    d_palace = build_palace()

    building_map = {
        "gate": d_gate.building_sprites,
        "market": d_market.building_sprites,
        "noble": d_noble.building_sprites,
        "palace": d_palace.building_sprites,
    }
    (ASSETS / "building_map.json").write_text(
        json.dumps(building_map, indent=2, ensure_ascii=False), encoding="utf-8"
    )

    maps_raw = json.loads(MAPS_PATH.read_text(encoding="utf-8"))
    blocks = maps_raw["maps"]["silvermoon"]["blocks"]
    by_id = {b["id"]: b for b in blocks}

    by_id["gate"]["grid"] = d_gate.grid_lines()
    by_id["gate"]["buildings"] = d_gate.buildings
    by_id["gate"]["lots"] = gate_lots

    by_id["market"]["grid"] = d_market.grid_lines()
    by_id["market"]["buildings"] = d_market.buildings
    by_id["market"]["lots"] = market_lots

    by_id["noble"]["grid"] = d_noble.grid_lines()
    by_id["noble"]["buildings"] = d_noble.buildings
    by_id["noble"]["lots"] = noble_lots

    by_id["palace"]["grid"] = d_palace.grid_lines()
    by_id["palace"]["buildings"] = d_palace.buildings

    MAPS_PATH.write_text(json.dumps(maps_raw, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    lm_raw = json.loads(LM_PATH.read_text(encoding="utf-8"))
    for lm in lm_raw.get("landmarks", lm_raw):
        if lm.get("id") == "lm_spring_of_life":
            lm["at"] = spring_lm
        elif lm.get("id") == "lm_moonlight_mother":
            lm["at"] = mother_lm
    LM_PATH.write_text(json.dumps(lm_raw, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    sp_raw = json.loads(SP_PATH.read_text(encoding="utf-8"))
    dream = sp_raw["maps"].get("sm_sorian_dream")
    if dream and dream.get("connections"):
        for conn in dream["connections"]:
            if conn.get("to", {}).get("area") == "silvermoon/noble":
                conn["to"] = dream_exit
    SP_PATH.write_text(json.dumps(sp_raw, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    render_preview("gate", d_gate, anchors, PREVIEW / "silvermoon_gate_preview.png")
    render_preview("market", d_market, anchors, PREVIEW / "silvermoon_market_preview.png")
    render_preview("noble", d_noble, anchors, PREVIEW / "silvermoon_noble_preview.png")
    render_preview("palace", d_palace, anchors, PREVIEW / "silvermoon_palace_preview.png")

    total_b = len(d_gate.buildings) + len(d_market.buildings) + len(d_noble.buildings) + len(d_palace.buildings)
    print(f"Silvermoon v2 complete! Total buildings={total_b} (gate={len(d_gate.buildings)}, market={len(d_market.buildings)}, noble={len(d_noble.buildings)}, palace={len(d_palace.buildings)})")


if __name__ == "__main__":
    main()

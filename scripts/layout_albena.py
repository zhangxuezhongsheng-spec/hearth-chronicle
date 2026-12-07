"""
阿尔贝纳（Albena，奥德联邦・七议席阶梯山城）三区立体阶梯布局生成器：
- 忠实再现世界书「依山修筑的不规则多边形梯田城」：
  每区由南（山脚）向北（山巅）划分 3 级清晰阶梯台地，台地之间由拱券石砌挡土墙 '=' (rampart)
  与观景灯柱石墩 '[' (battlement) 严密分隔，仅通过正面仪式大石阶与之字形盘山石阶 '+' (stairs)
  拾级而上；河畔区临水 '+' 自动呈现双车道暖金石拱桥！
- 融入 4 栋 AI 精绘超级地标建筑（风誓塔、黄金骰子赌场、联邦酿酒交易所、河畔画室）、全部 13 栋功能设施、
  3 栋全建模待售山城雅宅 (lots) 以及近百栋孔雀铜绿/赤陶/宝蓝/暖金四色系阶梯山城连片商宅与酒坊屋。
- 自动执行零重叠、全区 4 向 BFS 连通（验证所有台地必须经由石阶 100% 互通）、零孤岛、4 座室外地标坐标同步，
  导出 public/sprites/albena/building_map.json，并渲染 3 张高清所见即所得预览图。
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
ASSETS = ROOT / "public" / "sprites" / "albena"
PREVIEW = ROOT / "scripts" / "_preview"

WALKABLE = set(".,:+`rE1234$q")
DOOR_CHARS = set("itfdgsjmeackx")


class TerracedHillDistrict:
    """支持不规则多边形山城外缘、多层拱券挡土墙、之字形石阶与密集阶梯建筑群的布局器。"""

    def __init__(self, w: int, h: int, seed: int):
        self.w = w
        self.h = h
        self.rng = random.Random(seed)
        # 初始全铺山丘柏树林 '^'
        self.grid = [["^" for _ in range(w)] for _ in range(h)]
        self.buildings: list[dict] = []
        self.building_sprites: dict[str, str] = {}
        self.occupied: set[tuple[int, int]] = set()
        self.reserved: set[tuple[int, int]] = set()
        self.main_roads: set[tuple[int, int]] = set()
        self.tier_y_walls: list[int] = []  # 记录所有阶梯挡土墙所在的 y 行，用于台地高程微光渲染

    def in_bounds(self, x: int, y: int) -> bool:
        return 0 <= x < self.w and 0 <= y < self.h

    def set_cell(self, x: int, y: int, ch: str):
        if self.in_bounds(x, y):
            self.grid[y][x] = ch

    def get_cell(self, x: int, y: int) -> str:
        return self.grid[y][x] if self.in_bounds(x, y) else "^"

    def carve_hillside_polygon(self, margin_fn, base_char: str = "`"):
        """
        雕琢「依山修筑的不规则多边形梯田城」轮廓：
        山脚较宽、向北随海拔阶梯微微收束并带有不规则折边，外侧留出天然意大利柏树林 '^' 与葡萄园花灌木 '('！
        """
        for y in range(1, self.h - 1):
            ml, mr = margin_fn(y)
            for x in range(1, self.w - 1):
                if ml <= x <= self.w - 1 - mr:
                    self.grid[y][x] = base_char
                elif (ml - 1 <= x < ml or self.w - 1 - mr < x <= self.w - mr) and self.rng.random() < 0.28:
                    self.grid[y][x] = "("
                else:
                    self.grid[y][x] = "^"

    def paint_rect(self, x0: int, y0: int, x1: int, y1: int, ch: str, reserve: bool = True):
        for y in range(max(1, y0), min(self.h - 1, y1 + 1)):
            for x in range(max(1, x0), min(self.w - 1, x1 + 1)):
                self.grid[y][x] = ch
                if reserve:
                    self.reserved.add((x, y))
                if ch in (".", "+", "r", ":"):
                    self.main_roads.add((x, y))

    def paint_terrace_wall(self, y: int, x0: int, x1: int, stair_gaps: list[tuple[int, int]], *, stair_depth: int = 2):
        """
        在指定 y 行筑起一整道「文艺复兴拱券挡土墙 '='」，两侧镶嵌观景石墩 '['，
        并在每个 stair_gaps=(gx0, gx1) 缺口处铺设立体上坡石阶 '+'（向下延伸 stair_depth 格）！
        同时在挡墙上方 y-1 铺设观景石板露台大道 '.'，挡墙下方 y+1..y+stair_depth 接稳下层石道！
        """
        self.tier_y_walls.append(y)
        gap_xs = set()
        pillar_xs = set()
        for gx0, gx1 in stair_gaps:
            for gx in range(gx0, gx1 + 1):
                gap_xs.add(gx)
            pillar_xs.add(gx0 - 1)
            pillar_xs.add(gx1 + 1)

        for x in range(max(1, x0), min(self.w - 1, x1 + 1)):
            if x in gap_xs:
                # 铺设宽阔立体上坡石阶 '+'（覆盖挡墙行 y 与下方一格 y+1，极具拾级而上的仪式感！）
                for sy in range(y, min(self.h - 1, y + stair_depth)):
                    self.grid[sy][x] = "+"
                    self.reserved.add((x, sy))
                    self.main_roads.add((x, sy))
                # 阶梯顶与阶梯底必铺石板路 '.' 确保 100% 畅通
                if y - 1 >= 1:
                    self.grid[y - 1][x] = "."
                    self.reserved.add((x, y - 1))
                    self.main_roads.add((x, y - 1))
                if y + stair_depth < self.h - 1:
                    self.grid[y + stair_depth][x] = "."
                    self.reserved.add((x, y + stair_depth))
                    self.main_roads.add((x, y + stair_depth))
            elif x in pillar_xs:
                self.grid[y][x] = "["
                self.reserved.add((x, y))
            else:
                if self.grid[y][x] != "^":
                    self.grid[y][x] = "="
                    self.reserved.add((x, y))

        # 挡土墙紧邻上方一行铺成全景山城观景回廊大道 '.'，让玩家沿着护栏俯瞰下层屋顶！
        for x in range(max(2, x0 + 1), min(self.w - 2, x1)):
            if self.grid[y - 1][x] not in ("^", "~", "#", "H", "h"):
                self.grid[y - 1][x] = "."
                self.reserved.add((x, y - 1))
                self.main_roads.add((x, y - 1))

    def paint_river_band(self, pts: list[tuple[float, float]], half_w: float = 1.05):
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
                        gx, gy = int(round(px)) + dx, int(round(py)) + dy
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
            # 桥头南北接路
        for x in (x_left, x_left + 1):
            for by in (y0 - 1, y1 + 1):
                if self.in_bounds(x, by):
                    self.grid[by][x] = "."
                    self.reserved.add((x, by))
                    self.main_roads.add((x, by))

    def can_place_building(self, x0: int, y0: int, bw: int, bh: int, *, allow_overwrite_tree: bool = False) -> bool:
        if x0 < 2 or y0 < 1 or x0 + bw > self.w - 2 or y0 + bh > self.h - 2:
            return False
        for y in range(y0, y0 + bh):
            for x in range(x0, x0 + bw):
                if (x, y) in self.occupied or (x, y) in self.reserved:
                    return False
                c = self.grid[y][x]
                if c in ("~", "+", "=", "[", "O", "E", "1", "2", "3", "r"):
                    return False
                if not allow_overwrite_tree and c == "^":
                    return False
        door_x = x0 + bw // 2
        fy = y0 + bh
        if (door_x, fy) in self.occupied:
            return False
        fc = self.grid[fy][door_x]
        if fc in ("~", "^", "=", "[", "O", "H", "#", "h", "P") or fc in DOOR_CHARS:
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
                if c in ("~", "O", "H", "#", "h", "^", "=", "[") or c in DOOR_CHARS or (nx, ny) in self.occupied:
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

    def populate_terrace_houses(
        self,
        prefix: str,
        start_idx: int,
        y_bands: list[tuple[int, int]],
        specs: list[tuple[int, int, str, str, str]],
        target_count: int,
    ) -> int:
        """
        沿每一级阶梯台地的观景大道与坡道整齐错落地铺满山城联排商宅与酒坊屋，
        绝不跨越挡土墙 '='、绝不堵住石阶 '+' 与任何设施门口！
        """
        placed = 0
        idx = start_idx
        for pass_id in (0, 1):
            cands = []
            for yb0, yb1 in y_bands:
                for y in range(yb0, yb1 + 1):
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
                    sm_list = [s for s in specs if s[0] == 2]
                    if sm_list:
                        try_specs.append(sm_list[(idx + placed) % len(sm_list)])
                for bw, bh, sp, rf, nm in try_specs:
                    if not self.can_place_building(x0, y0, bw, bh, allow_overwrite_tree=False):
                        continue
                    door_x = x0 + bw // 2
                    fy = y0 + bh
                    if self.grid[fy][door_x] not in (".", ",", ":", "`", "("):
                        continue
                    if pass_id == 0:
                        adj_road = any(
                            self.in_bounds(door_x + dx, fy + dy) and self.grid[fy + dy][door_x + dx] in (".", ",", ":", "+", "r")
                            for dx, dy in ((0, 0), (0, 1), (-1, 0), (1, 0))
                        )
                        if not adj_road:
                            continue
                    # 防止南北向贴脸堵屋顶，允许东西紧邻形成文艺复兴联排山城天际线！
                    clash_v = any(
                        (xx, y0 - 1) in self.occupied or (xx, y0 + bh) in self.occupied
                        for xx in range(x0, x0 + bw)
                    )
                    if clash_v:
                        continue
                    bid = f"{prefix}_{idx}"
                    front_ch = "." if self.grid[fy][door_x] == "." else ","
                    self.place_building(bid, nm, rf, sp, x0, y0, bw, bh, front_tile=front_ch, force=True)
                    self.connect_point_to_road(door_x, fy, road_char=",")
                    idx += 1
                    placed += 1
                    break
        return idx

    def sprinkle_hillside_props(self, vine_rate: float = 0.22, cypress_rate: float = 0.06):
        """在剩余山城坡地上点缀葡萄藤架 '(' 与修长意大利柏树 '^'。"""
        for y in range(2, self.h - 2):
            for x in range(2, self.w - 2):
                if self.grid[y][x] != "`" or (x, y) in self.reserved or (x, y) in self.occupied:
                    continue
                adj_door = any(
                    b.get("door") and b["door"]["x"] == x and b["door"]["y"] + 1 == y
                    for b in self.buildings
                )
                if adj_door:
                    continue
                r = self.rng.random()
                if r < cypress_rate:
                    adj_r = sum(
                        1 for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))
                        if self.grid[y + dy][x + dx] in (".", "+", "r", ":")
                    )
                    if adj_r == 0:
                        self.grid[y][x] = "^"
                elif r < cypress_rate + vine_rate:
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
        unr = [(x, y) for y in range(self.h) for x in range(self.w) if self.grid[y][x] in WALKABLE and (x, y) not in vis2]
        assert not unr, f"[{label}] Unreachable remain: {unr[:5]}"
        print(f"[{label}] OK: {self.w}x{self.h}, buildings={len(self.buildings)}, tiers={len(self.tier_y_walls)+1}, reachable={len(vis2)}, healed={healed}")

    def grid_lines(self) -> list[str]:
        return ["".join(row) for row in self.grid]


# ============================================================
# 阿尔贝纳三大阶梯城区定制构建
# ============================================================

def build_gate() -> tuple[TerracedHillDistrict, list[dict]]:
    """
    1. 阿爾貝納・城門區（38x30）—— 三阶山脚迎宾梯田城 + 之字盘山石阶 + 联邦公会顶台
    """
    d = TerracedHillDistrict(38, 30, seed=501)
    # 依山阶梯微微收束的不规则多边形轮廓（底部宽阔、中层优雅折收、山顶凝练）
    def margin_fn(y: int) -> tuple[int, int]:
        if y <= 9:
            return (4 + (9 - y) // 4, 4 + (9 - y) // 4)
        if y <= 19:
            return (3, 3)
        return (2, 2)
    d.carve_hillside_polygon(margin_fn, base_char="`")

    # 主干路网：
    # 1) 第一阶（山脚迎宾台 y=22..28）：南城门 E(18..19, 29) -> 迎宾喷泉广场 -> 东西迎宾大道
    d.paint_rect(17, 25, 20, 28, ".")
    d.paint_rect(5, 27, 32, 27, ".")
    d.paint_rect(5, 23, 32, 23, ".")
    d.paint_rect(8, 22, 9, 27, ".")
    d.paint_rect(28, 22, 29, 27, ".")

    # 2) 挡土墙 #1 (y=20)：中央宽石阶(18..19) + 西侧盘山阶(8..9) + 东侧盘山阶(28..29)
    d.paint_terrace_wall(20, 3, 34, [(8, 9), (18, 19), (28, 29)], stair_depth=2)

    # 3) 第二阶（中腰工坊与葡萄梯田台 y=12..19）：全横贯观景石板大道 y=19 + 东西中街 y=14 + 左右纵廊
    d.paint_rect(5, 14, 32, 14, ".")
    d.paint_rect(12, 12, 13, 19, ".")
    d.paint_rect(24, 12, 25, 19, ".")
    d.paint_rect(18, 14, 19, 19, ".")

    # 4) 挡土墙 #2 (y=10)：之字形错位双宽石阶（刻意错开中轴，在 x=12..13 与 x=24..25 盘山登顶！）
    d.paint_terrace_wall(10, 4, 33, [(12, 13), (24, 25)], stair_depth=2)

    # 5) 第三阶（顶层联邦公会高台 y=2..9）：观景台大道 y=9 + 通往北门 1(18..19, 0) 的顶阶双弧阶梯道
    d.paint_rect(12, 2, 13, 9, ".")
    d.paint_rect(24, 2, 25, 9, ".")
    d.paint_rect(12, 2, 25, 3, ".")
    d.paint_rect(18, 1, 19, 3, ".")

    # 6) 南城门 E 与北通市集 1
    for x in (18, 19):
        d.set_cell(x, 29, "E"); d.reserved.add((x, 29))
        d.set_cell(x, 28, "."); d.reserved.add((x, 28))
        d.set_cell(x, 0, "1");  d.reserved.add((x, 0))
        d.set_cell(x, 1, ".");  d.reserved.add((x, 1))

    # 7) 放置 6 大功能设施 + 丘陵庄园 + 待售雅宅 (lot)
    # 顶台正中威严俯瞰：聯邦冒險者公會 (g)，保护左右门前宽阔观景视野！
    d.place_building("b_gate_g", "聯邦冒險者公會", "gold", "bldg_al_guild", 16, 5, 5, 3, door_char="g", door_dx=2, front_tile=".", force=True)
    for rx in range(14, 23):
        d.reserved.add((rx, 8))
        d.reserved.add((rx, 7))
    # 顶台西翼观景位：全建模待售山城雅宅 (lot, street='.')
    b_lot = d.place_building("b_gate_house_0", "七議聯邦民宅", "brown", "bldg_al_lot_house", 8, 5, 3, 3, front_tile=".", force=True)
    lot_street = {"x": b_lot["door"]["x"], "y": b_lot["door"]["y"] + 1}
    d.set_cell(lot_street["x"], lot_street["y"], ".")
    d.connect_point_to_road(lot_street["x"], lot_street["y"], road_char=".", reserve=True)

    # 中台西翼：絲錦裁縫工坊 (d) & 中台正中：丘陵階梯商屋 (manor, 4格双层观景豪宅！) & 中台东翼：聯邦精工鐵匠鋪 (f)
    d.place_building("b_gate_d", "絲錦裁縫工坊", "green", "bldg_al_tailor", 6, 15, 3, 2, door_char="d", door_dx=1, front_tile=".", force=True)
    d.place_building("b_gate_manor", "丘陵階梯商屋", "red", "bldg_al_villa_patina", 16, 15, 4, 3, front_tile=".", force=True)
    d.place_building("b_gate_f", "聯邦精工鐵匠鋪", "slate", "bldg_al_smithy", 28, 15, 3, 2, door_char="f", door_dx=1, front_tile=".", force=True)

    # 山脚第一阶迎宾商街：七議席商旅店 (i)、自由之風酒館 (t)、盟約刻印鋪 (x)
    d.place_building("b_gate_i", "七議席商旅店", "blue", "bldg_al_inn", 11, 24, 4, 2, door_char="i", door_dx=2, front_tile=".", force=True)
    d.place_building("b_gate_t", "自由之風酒館", "red", "bldg_al_tavern", 22, 24, 4, 2, door_char="t", door_dx=2, front_tile=".", force=True)
    d.place_building("b_gate_x", "盟約刻印鋪", "red", "bldg_al_carver", 4, 24, 3, 2, door_char="x", door_dx=1, front_tile=".", force=True)

    for b in d.buildings:
        if b.get("door"):
            d.connect_point_to_road(b["door"]["x"], b["door"]["y"] + 1, road_char=".", reserve=True)

    # 8) 三层台地密排文艺复兴山城联排商宅与酒坊屋（形成封面级层叠屋顶海！）
    curated = [
        # 顶台东翼观景大宅与联排
        ("b_gate_house_1", "山巔觀景大宅", "blue", "bldg_al_villa_terra", 27, 5, 4, 3),
        ("b_gate_house_2", "孔雀頂小樓", "green", "bldg_al_row_patina_2", 6, 5, 2, 3),
        ("b_gate_house_3", "赤陶高臺舍", "red", "bldg_al_row_terra_2", 31, 5, 2, 3),
        # 中台葡萄阶梯商宅
        ("b_gate_house_4", "山腰酒坊屋", "gold", "bldg_al_house_winery", 8, 11, 3, 2),
        ("b_gate_house_5", "石階旅商居", "blue", "bldg_al_house_cobalt", 26, 11, 3, 2),
        ("b_gate_house_6", "銅綠聯排樓", "green", "bldg_al_row_patina_1", 15, 11, 2, 2),
        ("b_gate_house_7", "赤陶聯排樓", "red", "bldg_al_row_terra_1", 17, 11, 2, 2),
        ("b_gate_house_8", "寶藍聯排樓", "blue", "bldg_al_row_cobalt_1", 20, 11, 2, 2),
        ("b_gate_house_9", "琥珀聯排樓", "gold", "bldg_al_row_amber_1", 22, 11, 2, 2),
        ("b_gate_house_10", "東崖商居", "green", "bldg_al_row_patina_2", 32, 15, 2, 3),
        ("b_gate_house_11", "西崖商居", "red", "bldg_al_row_terra_2", 4, 15, 2, 3),
        # 山脚第一阶迎宾联排
        ("b_gate_house_12", "南門釀酒坊", "gold", "bldg_al_house_winery", 30, 24, 3, 2),
        ("b_gate_house_13", "銅綠迎賓舍", "green", "bldg_al_house_patina", 11, 21, 3, 2),
        ("b_gate_house_14", "赤陶迎賓舍", "red", "bldg_al_house_terra", 23, 21, 3, 2),
    ]
    next_idx = 1
    for bid, nm, rf, sp, x0, y0, bw, bh in curated:
        if d.can_place_building(x0, y0, bw, bh, allow_overwrite_tree=False):
            d.place_building(bid, nm, rf, sp, x0, y0, bw, bh, front_tile=",", force=True)
            d.connect_point_to_road(x0 + bw // 2, y0 + bh, road_char=",")
            next_idx = int(bid.split("_")[-1]) + 1

    house_pool = [
        (2, 2, "bldg_al_row_patina_1", "green", "孔雀瓦階梯屋"),
        (2, 2, "bldg_al_row_terra_1", "red", "赤陶瓦山腰居"),
        (2, 2, "bldg_al_row_cobalt_1", "blue", "寶藍聯邦商舍"),
        (2, 2, "bldg_al_row_amber_1", "gold", "琥珀酒坊小樓"),
        (3, 2, "bldg_al_house_patina", "green", "石階旅商居"),
        (3, 2, "bldg_al_house_terra", "red", "丘陵階梯商屋"),
        (3, 2, "bldg_al_house_winery", "gold", "山腰酒坊屋"),
    ]
    d.populate_terrace_houses("b_gate_house", next_idx, [(4, 7), (11, 17), (21, 26)], house_pool, target_count=16)

    for b in d.buildings:
        if b.get("door"):
            d.connect_point_to_road(b["door"]["x"], b["door"]["y"] + 1, road_char=",")

    # 迎宾喷泉 O、双色商摊 q、迎宾酒车 V、2 宝箱 $
    d.set_cell(18, 25, "O")
    for sx, sy in ((15, 25), (21, 25), (15, 19), (22, 19)):
        if d.get_cell(sx, sy) in (".", ",", "`") and (sx, sy) not in d.occupied:
            d.set_cell(sx, sy, "q")
    chests = [(5, 19), (32, 9)]
    for cx, cy in chests:
        d.set_cell(cx, cy, "$")
        d.connect_point_to_road(cx, cy, road_char=",")

    d.sprinkle_hillside_props(vine_rate=0.22, cypress_rate=0.06)
    d.set_cell(lot_street["x"], lot_street["y"], ".")

    must_reach = [(18, 28), (18, 1), (lot_street["x"], lot_street["y"])] + chests
    for b in d.buildings:
        if b["id"] in ("b_gate_g", "b_gate_i", "b_gate_t", "b_gate_f", "b_gate_d", "b_gate_x"):
            must_reach.append((b["door"]["x"], b["door"]["y"] + 1))
    d.verify_and_heal((18, 28), must_reach, "albena/gate")

    lots = [{"x": b_lot["door"]["x"], "y": b_lot["door"]["y"], "street": lot_street}]
    return d, lots


def build_market() -> tuple[TerracedHillDistrict, list[dict], dict, dict]:
    """
    2. 阿爾貝納・聯邦市集（40x30）—— 三阶繁华自由集市棚海 + 黄金骰子赌场 + 酿酒交易所 + 魔导珠宝高台
    """
    d = TerracedHillDistrict(40, 30, seed=602)
    def margin_fn(y: int) -> tuple[int, int]:
        if y <= 8:
            return (4, 4)
        if y <= 19:
            return (2, 2)
        return (3, 3)
    d.carve_hillside_polygon(margin_fn, base_char="`")

    # 1) 第一阶（下层市集街 y=22..28）：南入口 1(19..20, 29) -> 下阶商业横街
    d.paint_rect(19, 24, 20, 28, ".")
    d.paint_rect(5, 27, 34, 27, ".")
    d.paint_rect(5, 23, 34, 23, ".")
    d.paint_rect(10, 22, 11, 27, ".")
    d.paint_rect(28, 22, 29, 27, ".")

    # 2) 挡土墙 #1 (y=20)：左右两座宽大盘山石阶 (10..11 & 28..29) 登上自由集市主广场！
    d.paint_terrace_wall(20, 3, 36, [(10, 11), (28, 29)], stair_depth=2)

    # 3) 第二阶（自由集市露天大广场 & 黄金骰子主台 y=11..19）：
    #    中央超大暖金大理石自由集市露天广场 (x=12..27, y=15..19)！
    d.paint_rect(12, 15, 27, 19, ".")
    d.paint_rect(4, 19, 35, 19, ".")
    d.paint_rect(4, 15, 35, 15, ".")
    d.paint_rect(7, 11, 8, 19, ".")
    d.paint_rect(31, 11, 32, 19, ".")

    # 挡土墙 #2 (y=9)：左右双盘山宽石阶 (7..8 & 31..32) 环抱黄金骰子赌场宝蓝金穹顶，彻底避免中央穹顶遮挡楼梯！
    d.paint_terrace_wall(9, 4, 35, [(7, 8), (31, 32)], stair_depth=2)

    # 5) 第三阶（山巅魔导与珠宝高台 y=2..8）：观景回廊 y=8 + 顶台双翼连廊 -> 北门 2(19..20, 0) 登河畔风誓塔！
    d.paint_rect(6, 8, 33, 8, ".")
    d.paint_rect(14, 2, 15, 8, ".")
    d.paint_rect(24, 2, 25, 8, ".")
    d.paint_rect(14, 2, 25, 3, ".")
    d.paint_rect(19, 1, 20, 3, ".")

    # 6) 南入口 1 与北入口 2
    for x in (19, 20):
        d.set_cell(x, 29, "1"); d.reserved.add((x, 29))
        d.set_cell(x, 28, "."); d.reserved.add((x, 28))
        d.set_cell(x, 0, "2");  d.reserved.add((x, 0))
        d.set_cell(x, 1, ".");  d.reserved.add((x, 1))

    # 7) 核心地标建筑 + 6 大功能设施 + 全建模市集待售雅宅 (lot)
    # ★ 第二阶正中C位：AI 精绘超级地标「黃金骰子賭場」+ 门前精准绑定 lm_golden_dice！
    b_dice = d.place_building("b_market_dice", "黃金骰子賭場", "blue", "bldg_golden_dice", 17, 11, 5, 3, door_dx=2, front_tile=".", force=True)
    dice_lm = {"area": "albena/market", "x": b_dice["door"]["x"], "y": b_dice["door"]["y"] + 1}
    d.set_cell(dice_lm["x"], dice_lm["y"], "."); d.reserved.add((dice_lm["x"], dice_lm["y"]))
    # ★ 自由集市广场正中：lm_free_market（严格落在 '.' 上，四周密布双色遮阳篷摊海！）
    free_lm = {"area": "albena/market", "x": 19, "y": 17}
    d.set_cell(free_lm["x"], free_lm["y"], "."); d.reserved.add((free_lm["x"], free_lm["y"]))

    # 第二阶左翼：自由聯邦商行 (s) + AI 精绘「白鸛幣聯邦釀酒交易所」
    d.place_building("b_market_s", "自由聯邦商行", "brown", "bldg_al_shop", 11, 11, 4, 3, door_char="s", door_dx=2, front_tile=".", force=True)
    d.place_building("b_market_winery", "白鸛幣釀酒交易所", "green", "bldg_winery_exchange", 3, 12, 4, 3, door_dx=2, front_tile=".", force=True)
    # 第二阶右翼：金玫瑰會館 (a)
    d.place_building("b_market_a", "金玫瑰會館", "purple", "bldg_al_brothel", 24, 11, 4, 3, door_char="a", door_dx=2, front_tile=".", force=True)

    # 第三阶山巅高台：魔導商館 (m)、聯邦珠寶交易所 (j)、全建模待售山城雅宅 (lot，置于东翼宽阔观景位，让中轴留给黄金骰子穹顶！)
    d.place_building("b_market_m", "魔導商館", "purple", "bldg_al_magic", 10, 4, 3, 3, door_char="m", door_dx=1, front_tile=".", force=True)
    d.place_building("b_market_j", "聯邦珠寶交易所", "purple", "bldg_al_jeweler", 26, 4, 3, 3, door_char="j", door_dx=1, front_tile=".", force=True)
    b_lot = d.place_building("b_market_house_0", "七議聯邦民宅", "brown", "bldg_al_lot_house", 22, 4, 3, 3, front_tile=".", force=True)
    # 保护黄金骰子穹顶正后方 (x=17..21, y=4..8) 开阔广场视野，绝不插杂宅遮挡穹顶！
    for ry in range(4, 9):
        for rx in range(16, 22):
            d.reserved.add((rx, ry))
    lot_street = {"x": b_lot["door"]["x"], "y": b_lot["door"]["y"] + 1}
    d.set_cell(lot_street["x"], lot_street["y"], ".")
    d.connect_point_to_road(lot_street["x"], lot_street["y"], road_char=".", reserve=True)

    # 第一阶下集市街：契書情報屋 (e) 与 風誓刺青館 (k)
    d.place_building("b_market_e", "契書情報屋", "slate", "bldg_al_informant", 13, 24, 3, 2, door_char="e", door_dx=1, front_tile=".", force=True)
    d.place_building("b_market_k", "風誓刺青館", "green", "bldg_al_tattoo", 23, 24, 3, 2, door_char="k", door_dx=1, front_tile=".", force=True)

    for b in d.buildings:
        if b.get("door"):
            d.connect_point_to_road(b["door"]["x"], b["door"]["y"] + 1, road_char=".", reserve=True)

    # 8) 三层阶梯连片商宅与酒坊屋
    curated = [
        ("b_market_house_1", "魔導街雙層宅", "blue", "bldg_al_row_patina_2", 5, 4, 2, 3),
        ("b_market_house_2", "珠寶街雙層宅", "red", "bldg_al_row_terra_2", 33, 4, 2, 3),
        ("b_market_house_3", "東廊釀酒商館", "gold", "bldg_al_house_winery", 33, 12, 3, 2),
        ("b_market_house_4", "市集西聯排", "green", "bldg_al_row_patina_1", 4, 16, 2, 2),
        ("b_market_house_5", "市集東聯排", "red", "bldg_al_row_terra_1", 34, 16, 2, 2),
        ("b_market_house_6", "下街酒商大宅", "blue", "bldg_al_villa_patina", 5, 24, 4, 2),
        ("b_market_house_7", "下街商旅大宅", "red", "bldg_al_villa_terra", 30, 24, 4, 2),
        ("b_market_house_8", "階下銅綠居", "green", "bldg_al_row_patina_1", 13, 21, 2, 2),
        ("b_market_house_9", "階下赤陶居", "red", "bldg_al_row_terra_1", 15, 21, 2, 2),
        ("b_market_house_10", "階下寶藍居", "blue", "bldg_al_row_cobalt_1", 23, 21, 2, 2),
        ("b_market_house_11", "階下琥珀居", "gold", "bldg_al_row_amber_1", 25, 21, 2, 2),
    ]
    next_idx = 1
    for bid, nm, rf, sp, x0, y0, bw, bh in curated:
        if d.can_place_building(x0, y0, bw, bh, allow_overwrite_tree=False):
            d.place_building(bid, nm, rf, sp, x0, y0, bw, bh, front_tile=",", force=True)
            d.connect_point_to_road(x0 + bw // 2, y0 + bh, road_char=",")
            next_idx = int(bid.split("_")[-1]) + 1

    house_pool = [
        (2, 2, "bldg_al_row_patina_1", "green", "孔雀瓦商宅"),
        (2, 2, "bldg_al_row_terra_1", "red", "赤陶瓦商宅"),
        (2, 2, "bldg_al_row_cobalt_1", "blue", "寶藍瓦商宅"),
        (2, 2, "bldg_al_row_amber_1", "gold", "琥珀瓦酒居"),
        (3, 2, "bldg_al_house_patina", "green", "石階旅商居"),
        (3, 2, "bldg_al_house_terra", "red", "丘陵階梯商屋"),
    ]
    d.populate_terrace_houses("b_market_house", next_idx, [(4, 6), (12, 17), (21, 26)], house_pool, target_count=16)

    for b in d.buildings:
        if b.get("door"):
            d.connect_point_to_road(b["door"]["x"], b["door"]["y"] + 1, road_char=",")

    # ★ 自由集市招牌景观：广场上绚丽热闹的 10 座双色帆布遮阳篷摊海 (`q`)！
    for sx, sy in ((14, 16), (16, 16), (22, 16), (24, 16), (14, 18), (16, 18), (22, 18), (24, 18), (16, 26), (22, 26)):
        if d.get_cell(sx, sy) in (".", ",", "`") and (sx, sy) not in d.occupied and (sx, sy) not in ((free_lm["x"], free_lm["y"]), (dice_lm["x"], dice_lm["y"])):
            d.set_cell(sx, sy, "q")

    d.set_cell(19, 18, "O")  # 集市广场中心喷泉
    chests = [(4, 27), (35, 19)]
    for cx, cy in chests:
        d.set_cell(cx, cy, "$")
        d.connect_point_to_road(cx, cy, road_char=",")

    d.sprinkle_hillside_props(vine_rate=0.20, cypress_rate=0.05)
    d.set_cell(lot_street["x"], lot_street["y"], ".")
    d.set_cell(free_lm["x"], free_lm["y"], ".")
    d.set_cell(dice_lm["x"], dice_lm["y"], ".")

    must_reach = [(19, 28), (19, 1), (lot_street["x"], lot_street["y"]), (free_lm["x"], free_lm["y"]), (dice_lm["x"], dice_lm["y"])] + chests
    for b in d.buildings:
        if b["id"] in ("b_market_s", "b_market_a", "b_market_m", "b_market_j", "b_market_k", "b_market_e", "b_market_dice"):
            must_reach.append((b["door"]["x"], b["door"]["y"] + 1))
    d.verify_and_heal((19, 28), must_reach, "albena/market")

    lots = [{"x": b_lot["door"]["x"], "y": b_lot["door"]["y"], "street": lot_street}]
    return d, lots, free_lm, dice_lm


def build_river() -> tuple[TerracedHillDistrict, list[dict], dict, dict]:
    """
    3. 阿爾貝納・河畔區（38x30）—— 碧藍山谷河與雙暖金石拱橋 + 河畔畫室 + 和風神殿中臺 + 最高峰風誓塔聖巔！
    """
    d = TerracedHillDistrict(38, 30, seed=703)
    # 越往风誓塔山巅越凝练雄伟的不规则多边形山峰轮廓！
    def margin_fn(y: int) -> tuple[int, int]:
        if y <= 8:
            return (5 + (8 - y) // 3, 5 + (8 - y) // 3)
        if y <= 17:
            return (3, 3)
        return (2, 2)
    d.carve_hillside_polygon(margin_fn, base_char="`")

    # 1) 南麓山谷碧蓝河道 '~' 平缓优美穿城而过（y=24..25，北岸艺术漫步道笔直开阔！）
    d.paint_river_band([(2, 24.8), (12, 24.8), (19, 24.8), (26, 24.8), (35, 24.8)], half_w=0.95)

    # 2) 两座双车道暖金石拱桥跨河（自动被识别为临水石拱桥而非楼梯！）
    d.paint_bridge_ns(12, 23, 26)
    d.paint_bridge_ns(24, 23, 26)
    # 南岸迎客道（接南入口 2）与北岸河滨艺术漫步道
    d.paint_rect(12, 27, 25, 28, ".")
    d.paint_rect(5, 27, 32, 27, ".")
    d.paint_rect(5, 22, 32, 22, ".")
    d.paint_rect(10, 19, 11, 22, ".")
    d.paint_rect(26, 19, 27, 22, ".")

    # 3) 挡土墙 #1 (y=18)：河岸双宽石阶 (10..11 & 26..27) 拾级登上「和風神殿中臺」！
    d.paint_terrace_wall(18, 3, 34, [(10, 11), (26, 27)], stair_depth=2)

    # 4) 第二阶（和风神殿与河景贵宅中台 y=12..17）：观景大道 y=17 + 中轴广场 y=13..17
    d.paint_rect(5, 17, 32, 17, ".")
    d.paint_rect(14, 13, 23, 17, ".")
    d.paint_rect(17, 11, 20, 17, ".")

    # 5) 挡土墙 #2 (y=11)：正中 4 格超宽白金仪式大石阶 (17..20) 直冲全城最高峰「風誓塔聖巔」！
    d.paint_terrace_wall(11, 5, 32, [(17, 20)], stair_depth=2)

    # 6) 第三阶（风誓塔山巅圣坛 y=2..10）：风誓塔下移至 y=5..8 让孔雀铜绿高耸尖顶 100% 完整屹立画幅之内！
    d.paint_rect(7, 10, 30, 10, ".")
    d.paint_rect(15, 8, 22, 10, ".")
    for y in range(9, 11):
        d.set_cell(17, y, "r"); d.reserved.add((17, y))
        d.set_cell(20, y, "r"); d.reserved.add((20, y))
        d.set_cell(18, y, "."); d.reserved.add((18, y))
        d.set_cell(19, y, "."); d.reserved.add((19, y))

    # 7) 南入口 2（回联邦市集）
    for x in (18, 19):
        d.set_cell(x, 29, "2"); d.reserved.add((x, 29))
        d.set_cell(x, 28, "."); d.reserved.add((x, 28))

    # 8) ★ 超级地标与核心设施 ★
    # 最高峰正中：AI 精绘超级地标「風誓塔」(y=5..8，塔尖完全落在画幅内巍峨耸立！)
    b_tower = d.place_building("b_river_windoath", "風誓塔", "gold", "bldg_windoath_tower", 17, 5, 4, 4, door_dx=2, front_tile=".", force=True)
    tower_lm = {"area": "albena/river", "x": b_tower["door"]["x"], "y": b_tower["door"]["y"] + 1}
    d.set_cell(tower_lm["x"], tower_lm["y"], "."); d.reserved.add((tower_lm["x"], tower_lm["y"]))
    # 保护塔顶四周空旷天际线
    for ry in range(1, 9):
        for rx in range(15, 23):
            d.reserved.add((rx, ry))

    # 中台西翼：和風神殿 (c, 5格双层孔雀铜绿白金大殿！)
    d.place_building("b_river_c", "和風神殿", "gold", "bldg_al_temple", 8, 13, 5, 3, door_char="c", door_dx=2, front_tile=".", force=True)
    # 中台东翼：全建模河畔观景待售雅宅 (lot, street='.')
    b_lot = d.place_building("b_river_house_0", "七議聯邦民宅", "brown", "bldg_al_lot_house", 25, 13, 3, 3, front_tile=".", force=True)
    lot_street = {"x": b_lot["door"]["x"], "y": b_lot["door"]["y"] + 1}
    d.set_cell(lot_street["x"], lot_street["y"], ".")
    d.connect_point_to_road(lot_street["x"], lot_street["y"], road_char=".", reserve=True)

    # 河畔北岸绝美临水C位：AI 精绘「河畔的畫室」(b_river_atelier) + 门前精准绑定 lm_nude_atelier！
    b_art = d.place_building("b_river_atelier", "河畔的畫室", "red", "bldg_atelier", 17, 19, 4, 3, door_dx=2, front_tile=".", force=True)
    atelier_lm = {"area": "albena/river", "x": b_art["door"]["x"], "y": b_art["door"]["y"] + 1}
    d.set_cell(atelier_lm["x"], atelier_lm["y"], "."); d.reserved.add((atelier_lm["x"], atelier_lm["y"]))

    for b in d.buildings:
        if b.get("door"):
            d.connect_point_to_road(b["door"]["x"], b["door"]["y"] + 1, road_char=".", reserve=True)

    # 9) 三层山巅议会大宅、中台神殿贵宅与河畔艺术家小屋
    curated = [
        # 顶阶风誓塔左右议员大宅（对称巍峨！）
        ("b_river_house_1", "七議席西議館", "blue", "bldg_al_villa_patina", 10, 6, 4, 3),
        ("b_river_house_2", "七議席東議館", "red", "bldg_al_villa_terra", 24, 6, 4, 3),
        ("b_river_house_3", "山巔西觀樓", "green", "bldg_al_row_patina_2", 7, 7, 2, 3),
        ("b_river_house_4", "山巔東觀樓", "blue", "bldg_al_row_terra_2", 29, 7, 2, 3),
        # 中台河景贵宅
        ("b_river_house_5", "和風祭司舍", "green", "bldg_al_house_patina", 4, 14, 3, 2),
        ("b_river_house_6", "河景酒坊閣", "gold", "bldg_al_house_winery", 29, 14, 3, 2),
        ("b_river_house_7", "中臺寶藍樓", "blue", "bldg_al_row_cobalt_1", 14, 14, 2, 2),
        ("b_river_house_8", "中臺琥珀樓", "gold", "bldg_al_row_amber_1", 22, 14, 2, 2),
        # 河岸艺术街区小屋
        ("b_river_house_9", "畫家水畔居", "red", "bldg_al_house_terra", 6, 19, 3, 2),
        ("b_river_house_10", "詩人水畔居", "blue", "bldg_al_house_cobalt", 29, 19, 3, 2),
        ("b_river_house_11", "南岸渡口酒館屋", "gold", "bldg_al_house_winery", 6, 26, 3, 2),
        ("b_river_house_12", "南岸渡口商居", "green", "bldg_al_house_patina", 28, 26, 3, 2),
    ]
    next_idx = 1
    for bid, nm, rf, sp, x0, y0, bw, bh in curated:
        if d.can_place_building(x0, y0, bw, bh, allow_overwrite_tree=False):
            d.place_building(bid, nm, rf, sp, x0, y0, bw, bh, front_tile=",", force=True)
            d.connect_point_to_road(x0 + bw // 2, y0 + bh, road_char=",")
            next_idx = int(bid.split("_")[-1]) + 1

    house_pool = [
        (2, 2, "bldg_al_row_patina_1", "green", "孔雀瓦河畔屋"),
        (2, 2, "bldg_al_row_terra_1", "red", "赤陶瓦藝術屋"),
        (2, 2, "bldg_al_row_cobalt_1", "blue", "寶藍山腰居"),
        (2, 2, "bldg_al_row_amber_1", "gold", "琥珀觀河居"),
    ]
    d.populate_terrace_houses("b_river_house", next_idx, [(5, 7), (12, 15), (19, 21), (26, 27)], house_pool, target_count=10)

    for b in d.buildings:
        if b.get("door"):
            d.connect_point_to_road(b["door"]["x"], b["door"]["y"] + 1, road_char=",")

    # 中台观景双喷泉 O + 山巅圣坛宝箱 $
    d.set_cell(15, 16, "O")
    d.set_cell(22, 16, "O")
    chest = (28, 10)
    d.set_cell(chest[0], chest[1], "$")
    d.connect_point_to_road(chest[0], chest[1], road_char=".")

    d.sprinkle_hillside_props(vine_rate=0.22, cypress_rate=0.07)
    d.set_cell(lot_street["x"], lot_street["y"], ".")
    d.set_cell(tower_lm["x"], tower_lm["y"], ".")
    d.set_cell(atelier_lm["x"], atelier_lm["y"], ".")

    must_reach = [(18, 28), (lot_street["x"], lot_street["y"]), (tower_lm["x"], tower_lm["y"]), (atelier_lm["x"], atelier_lm["y"]), chest]
    for b in d.buildings:
        if b["id"] in ("b_river_c", "b_river_windoath", "b_river_atelier"):
            must_reach.append((b["door"]["x"], b["door"]["y"] + 1))
    d.verify_and_heal((18, 28), must_reach, "albena/river")

    lots = [{"x": b_lot["door"]["x"], "y": b_lot["door"]["y"], "street": lot_street}]
    return d, lots, tower_lm, atelier_lm


# ============================================================
# 高清所见即所得阶梯山城预览渲染器
# ============================================================
def render_preview(district_id: str, d: TerracedHillDistrict, anchors: dict, out_path: Path):
    T = 40
    W, H = d.w * T, d.h * T
    img = Image.new("RGBA", (W, H), (54, 68, 44, 255))

    def load_t(name):
        return Image.open(ASSETS / "tiles" / f"{name}.webp").convert("RGBA").resize((T, T), Image.Resampling.LANCZOS)

    def load_p(name):
        return Image.open(ASSETS / "props" / f"{name}.webp").convert("RGBA")

    stones = [load_t("stone_0"), load_t("stone_1"), load_t("stone_2")]
    plazas = [load_t("plaza_0"), load_t("plaza_1"), load_t("plaza_2")]
    alleys = [load_t("alley_0"), load_t("alley_1"), load_t("alley_2")]
    grasses = [load_t("grass_0"), load_t("grass_1"), load_t("grass_2")]
    waters = [load_t("water_0"), load_t("water_1")]
    carpet = load_t("carpet_0")
    tw0, tw1 = load_t("terrace_wall_0"), load_t("terrace_wall_1")
    tpil = load_t("terrace_pillar")
    st_l, st_r, st_s = load_t("stairs_ns_l"), load_t("stairs_ns_r"), load_t("stairs_ns")
    br_l, br_r = load_t("bridge_ns_l"), load_t("bridge_ns_r")

    trees = [load_p("cypress_0"), load_p("cypress_1"), load_p("tree_olive")]
    vine = load_p("vine_trellis")
    bush = load_p("bush_wisteria")
    tents = [load_p("stall_tent_0"), load_p("stall_tent_1")]
    fountain = load_p("fountain_albena")
    city_gate = load_p("city_gate_albena")

    # 1. 地面与立体挡土墙 / 石阶 / 拱桥层
    for y in range(d.h):
        for x in range(d.w):
            c = d.grid[y][x]
            hsh = (x * 37 + y * 17) & 255
            if c == "~":
                tile = waters[hsh % 2]
            elif c == "=":
                tile = tw0 if (x % 2 == 0) else tw1
            elif c == "[":
                tile = tpil
            elif c == "+":
                # 邻近水域 -> 暖金石拱桥；否则 -> 立体上坡 7 级石台阶！
                near_water = any(
                    d.in_bounds(x + dx, y + dy) and d.grid[y + dy][x + dx] == "~"
                    for dx in (-1, 0, 1) for dy in (-1, 0, 1)
                )
                right_p = x + 1 < d.w and d.grid[y][x + 1] == "+"
                left_p = x > 0 and d.grid[y][x - 1] == "+"
                if near_water:
                    tile = br_l if right_p and not left_p else br_r
                else:
                    if right_p and not left_p:
                        tile = st_l
                    elif left_p and not right_p:
                        tile = st_r
                    else:
                        tile = st_s
            elif c == "r":
                tile = carpet
            elif c in (".", "E", "1", "2", "O"):
                # 自由集市广场或风誓塔高台用暖金花砖广场
                if (district_id == "market" and 12 <= x <= 27 and 15 <= y <= 19) or (district_id == "river" and y <= 9):
                    tile = plazas[hsh % 3]
                else:
                    tile = stones[hsh % 3]
            elif c in (",", "q", "$"):
                tile = alleys[hsh % 3]
            else:
                tile = grasses[hsh % 3]
            img.alpha_composite(tile, (x * T, y * T))

    # 2. 按 Y 轴深度叠放建筑、意大利柏树、葡萄架、自由集市双色篷与喷泉
    b_by_y: dict[int, list[dict]] = {}
    for b in d.buildings:
        max_y = max(c[1] for c in b["cells"])
        b_by_y.setdefault(max_y, []).append(b)

    for y in range(d.h):
        for x in range(d.w):
            c = d.grid[y][x]
            hsh = (x * 53 + y * 29) & 255
            if c == "^":
                tr = trees[hsh % len(trees)]
                is_cyp = (hsh % len(trees)) < 2
                tw = int(T * (0.95 if is_cyp else 1.38))
                th = int(tw * tr.height / tr.width)
                tim = tr.resize((tw, th), Image.Resampling.LANCZOS)
                img.alpha_composite(tim, (x * T + T // 2 - tw // 2, (y + 1) * T - th + 4))
            elif c == "(":
                sp = vine if (hsh % 3 != 0) else bush
                pw = int(T * (1.10 if sp is vine else 0.85))
                ph = int(pw * sp.height / sp.width)
                img.alpha_composite(sp.resize((pw, ph), Image.Resampling.LANCZOS), (x * T + T // 2 - pw // 2, (y + 1) * T - ph + 2))
            elif c == "q":
                sp = tents[((x // 2) + y) % 2]
                pw = int(T * 1.25)
                ph = int(pw * sp.height / sp.width)
                img.alpha_composite(sp.resize((pw, ph), Image.Resampling.LANCZOS), (x * T + T // 2 - pw // 2, (y + 1) * T - ph + 3))
            elif c == "O":
                pw = int(T * 1.55)
                ph = int(pw * fountain.height / fountain.width)
                img.alpha_composite(fountain.resize((pw, ph), Image.Resampling.LANCZOS), (x * T + T // 2 - pw // 2, (y + 1) * T - ph + 4))

        for b in b_by_y.get(y, []):
            sp_key = d.building_sprites[b["id"]]
            bim = Image.open(ASSETS / "buildings" / f"{sp_key}.webp").convert("RGBA")
            anc = anchors[sp_key]
            xs = [c[0] for c in b["cells"]]
            ys = [c[1] for c in b["cells"]]
            bw_cells = max(xs) - min(xs) + 1
            extra = 0.72 if sp_key == "bldg_windoath_tower" else 0.45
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

    # 3. 城门区南城门暖金石拱门地标
    if district_id == "gate":
        gw = int(T * 2.8)
        gh = int(gw * city_gate.height / city_gate.width)
        img.alpha_composite(city_gate.resize((gw, gh), Image.Resampling.LANCZOS), (19 * T - gw // 2, 29 * T - gh + 16))

    draw = ImageDraw.Draw(img)
    draw.rectangle([10, 10, 470, 38], fill=(44, 30, 18, 215))
    draw.text((20, 18), f"Albena / {district_id} ({d.w}x{d.h}, {len(d.buildings)} buildings, {len(d.tier_y_walls)+1} terraces)", fill=(252, 238, 206, 255))
    img.save(out_path)


def main():
    anchors = json.loads((ASSETS / "anchors.json").read_text(encoding="utf-8"))
    PREVIEW.mkdir(parents=True, exist_ok=True)

    d_gate, gate_lots = build_gate()
    d_market, market_lots, free_lm, dice_lm = build_market()
    d_river, river_lots, tower_lm, atelier_lm = build_river()

    building_map = {
        "gate": d_gate.building_sprites,
        "market": d_market.building_sprites,
        "river": d_river.building_sprites,
    }
    (ASSETS / "building_map.json").write_text(json.dumps(building_map, indent=2, ensure_ascii=False), encoding="utf-8")

    # 写回 data/world/maps.json（13 栋室内房间原封不动保留！）
    maps_raw = json.loads(MAPS_PATH.read_text(encoding="utf-8"))
    by_id = {b["id"]: b for b in maps_raw["maps"]["albena"]["blocks"]}

    by_id["gate"]["grid"] = d_gate.grid_lines()
    by_id["gate"]["buildings"] = d_gate.buildings
    by_id["gate"]["lots"] = gate_lots

    by_id["market"]["grid"] = d_market.grid_lines()
    by_id["market"]["buildings"] = d_market.buildings
    by_id["market"]["lots"] = market_lots

    by_id["river"]["grid"] = d_river.grid_lines()
    by_id["river"]["buildings"] = d_river.buildings
    by_id["river"]["lots"] = river_lots

    MAPS_PATH.write_text(json.dumps(maps_raw, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    # 同步 4 座室外地标到 data/world/landmarks.json
    lm_raw = json.loads(LM_PATH.read_text(encoding="utf-8"))
    for lm in lm_raw.get("landmarks", lm_raw):
        if lm.get("id") == "lm_free_market":
            lm["at"] = free_lm
        elif lm.get("id") == "lm_golden_dice":
            lm["at"] = dice_lm
        elif lm.get("id") == "lm_windoath_tower":
            lm["at"] = tower_lm
        elif lm.get("id") == "lm_nude_atelier":
            lm["at"] = atelier_lm
    LM_PATH.write_text(json.dumps(lm_raw, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    render_preview("gate", d_gate, anchors, PREVIEW / "albena_gate_preview.png")
    render_preview("market", d_market, anchors, PREVIEW / "albena_market_preview.png")
    render_preview("river", d_river, anchors, PREVIEW / "albena_river_preview.png")

    tot = len(d_gate.buildings) + len(d_market.buildings) + len(d_river.buildings)
    print(f"Albena terraced city rebuild complete! Total buildings={tot} (gate={len(d_gate.buildings)}, market={len(d_market.buildings)}, river={len(d_river.buildings)})")


if __name__ == "__main__":
    main()

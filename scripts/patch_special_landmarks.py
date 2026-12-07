"""
统一布置并校准已重绘城镇的特殊地标建筑模型与精确门前坐标：
1. dawnlight/gate：将 3 栋无功能装饰民宅升级为专属像素特殊地标建筑（保留全部待售宅地与商店）：
   - b_odd_tower       (怪人之塔)         box=(3,3)..(5,5)   door=(4,5)   -> lm_odd_tower       at (4,6)
   - b_healers_academy (治癒者學院)        box=(8,3)..(11,5)  door=(9,5)   -> lm_healers_academy at (9,6)
   - b_maid_cafe       (會員制女僕咖啡廳)  box=(26,20)..(28,21) door=(27,21) -> lm_maid_cafe     at (27,22)
2. rivervale/bank：同步对齐 3 处河谷镇地标至新布局：
   - lm_idol_backstage (星屑三重奏的後台) -> (18,7)（正对 b_bank_idol_stage 河岸舞台与后台！）
   - lm_silverscale_inn (銀鱗旅店)        -> (20,21)（正对 b_bank_i 银鳞旅店大门！）
   - lm_old_stone_bridge (舊石橋)         -> (14,10)（正立于河谷中央旧石桥桥面！）
3. rhineburg/noble：同步对齐克劳泽伯爵府至已建好的 b_noble_krause 府邸大门：
   - lm_krause_manor   (克勞澤伯爵府)     -> (5,17)（正对 b_noble_krause 府邸大门！）
"""
import json
from collections import deque
from pathlib import Path

ROOT = Path(r"C:\Users\ASUS\Desktop\埃隆迪亚大陆\source")
MAPS_PATH = ROOT / "data" / "world" / "maps.json"
LM_PATH = ROOT / "data" / "world" / "landmarks.json"


def rect_cells(x0: int, y0: int, x1: int, y1: int) -> list[list[int]]:
    return [[x, y] for y in range(y0, y1 + 1) for x in range(x0, x1 + 1)]


def verify_dawnlight_bfs(blk: dict, targets: list[tuple[str, tuple[int, int]]]):
    grid = blk["grid"]
    h, w = len(grid), len(grid[0])
    bldgs = blk["buildings"]
    doors = {(b["door"]["x"], b["door"]["y"]) for b in bldgs if b.get("door")}
    bcells = {(cx, cy) for b in bldgs for cx, cy in b["cells"]}
    blocked = set("~=#^OqyVLb](")

    def ok(x: int, y: int) -> bool:
        if not (0 <= x < w and 0 <= y < h):
            return False
        if (x, y) in bcells and (x, y) not in doors:
            return False
        return grid[y][x] not in blocked

    start = (15, 29)
    q = deque([start])
    vis = {start}
    while q:
        cx, cy = q.popleft()
        for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
            if (nx, ny) not in vis and ok(nx, ny):
                vis.add((nx, ny))
                q.append((nx, ny))

    for name, pt in targets:
        if pt not in vis:
            raise RuntimeError(f"[dawnlight/gate] {name} at {pt} is NOT reachable! tile={grid[pt[1]][pt[0]]!r}")
    print(f"[dawnlight/gate] BFS OK: reachable={len(vis)}/{w*h}, verified {len(targets)} landmark doors.")


def main():
    maps = json.loads(MAPS_PATH.read_text(encoding="utf-8"))
    dl_gate = next(b for b in maps["maps"]["dawnlight"]["blocks"] if b["id"] == "gate")
    g = [list(row) for row in dl_gate["grid"]]

    # 1. 在 dawnlight/gate 中升级 3 处无功能装饰民宅为专属地标建筑
    replacements = {
        "b_nw_1": {
            "id": "b_odd_tower",
            "name": "怪人之塔",
            "roof": "purple",
            "cells": rect_cells(3, 3, 5, 5),
            "door": {"x": 4, "y": 5},
        },
        "b_nw_2": {
            "id": "b_healers_academy",
            "name": "治癒者學院",
            "roof": "blue",
            "cells": rect_cells(8, 3, 10, 5),
            "door": {"x": 9, "y": 5},
        },
        "b_east_row2": {
            "id": "b_maid_cafe",
            "name": "會員制女僕咖啡廳",
            "roof": "red",
            "cells": rect_cells(26, 20, 28, 21),
            "door": {"x": 27, "y": 21},
        },
    }
    # 兼容幂等重跑（若已替换为新 id 也直接覆盖更新）
    by_new_id = {v["id"]: v for v in replacements.values()}
    new_bldgs = []
    for b in dl_gate["buildings"]:
        bid = b["id"]
        if bid in replacements:
            new_bldgs.append(replacements[bid])
        elif bid in by_new_id:
            new_bldgs.append(by_new_id[bid])
        else:
            new_bldgs.append(b)
    dl_gate["buildings"] = new_bldgs

    # 断言全图建筑零重叠
    seen_cells: dict[tuple[int, int], str] = {}
    for b in dl_gate["buildings"]:
        for cx, cy in b["cells"]:
            if (cx, cy) in seen_cells:
                raise RuntimeError(f"[dawnlight/gate] OVERLAP at ({cx},{cy}): {seen_cells[(cx,cy)]} vs {b['id']}")
            seen_cells[(cx, cy)] = b["id"]

    # 清理 3 座新地标基底与门前（保证底格为铺地且正门朝向宽主干道）
    for spec in replacements.values():
        for cx, cy in spec["cells"]:
            if g[cy][cx] in ("p", "L", "W", "b", "$", "^"):
                g[cy][cx] = ","
        dx, dy = spec["door"]["x"], spec["door"]["y"]
        g[dy][dx] = ","
        # 门前一步为宽敞主干道
        if g[dy + 1][dx] != ".":
            g[dy + 1][dx] = "."

    dl_gate["grid"] = ["".join(row) for row in g]
    verify_dawnlight_bfs(
        dl_gate,
        [
            ("b_odd_tower_front", (4, 6)),
            ("b_healers_academy_front", (9, 6)),
            ("b_maid_cafe_front", (27, 22)),
        ],
    )

    # 1.5 确保莱茵堡下城区按摩店门口 (22, 19) 为主路 floor('.') 以正确挂载 lm_lower_massage 地标
    rh_lower = next(b for b in maps["maps"]["rhineburg"]["blocks"] if b["id"] == "lower")
    rh_g = [list(row) for row in rh_lower["grid"]]
    rh_g[19][22] = "."
    rh_lower["grid"] = ["".join(row) for row in rh_g]

    MAPS_PATH.write_text(json.dumps(maps, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    # 2. 精准更新 data/world/landmarks.json 中的 7 处特殊地标坐标
    lm_doc = json.loads(LM_PATH.read_text(encoding="utf-8"))
    updates = {
        "lm_idol_backstage": {"area": "rivervale/bank", "x": 18, "y": 7},
        "lm_silverscale_inn": {"area": "rivervale/bank", "x": 20, "y": 21},
        "lm_old_stone_bridge": {"area": "rivervale/bank", "x": 14, "y": 9},
        "lm_odd_tower": {"area": "dawnlight/gate", "x": 4, "y": 6},
        "lm_healers_academy": {"area": "dawnlight/gate", "x": 9, "y": 6},
        "lm_maid_cafe": {"area": "dawnlight/gate", "x": 27, "y": 22},
        "lm_krause_manor": {"area": "rhineburg/noble", "x": 5, "y": 17},
    }
    hit = []
    for lm in lm_doc["landmarks"]:
        lid = lm.get("id")
        if lid in updates:
            lm["at"] = updates[lid]
            hit.append(lid)
    assert set(hit) == set(updates), f"Missing landmarks: {set(updates) - set(hit)}"
    LM_PATH.write_text(json.dumps(lm_doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("Updated landmarks:", hit)


if __name__ == "__main__":
    main()

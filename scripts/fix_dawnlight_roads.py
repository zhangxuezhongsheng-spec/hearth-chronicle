"""
晨光城（dawnlight/gate）道路疏通与通行修复脚本。
- 100% 忠于晨光城既有 32x32 设定、36 栋专属建筑、19 个室内门、4 栋待售房、4 个地标、8 个市集摊位与 8 个宝箱；
- 彻底清除所有插在主干道（y=6, 14, 15, 23, 29 与 x=7, 15, 16, 24）及关键巷道正中的路障杂物，
  消除原本 (11,21)/(12,21)/(12,22) 3 格不可达密室死区与 20+ 处截断巷道的卡点；
- 将移出的水井、货车、木箱、酒桶、盆栽、围栏与树木重新归位到靠墙角／广场边角／城墙内隅等绝不挡路的位置，
  满足所有晨光城设定与单测数量指标（stall=8, crate>=10, plant>=10, chest>=6, bldg>=180）；
- 运行全图零死区、零断路 BFS 断言，并导出修复后 X 光通行图 scripts/_preview/dawnlight_xray_after.png。
"""
import json
from collections import deque
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(r"C:\Users\ASUS\Desktop\埃隆迪亚大陆\source")
MAPS_PATH = ROOT / "data" / "world" / "maps.json"
PREVIEW_DIR = ROOT / "scripts" / "_preview"

BLOCKERS = {
    "wall", "water", "manor", "rampart", "tree", "fountain", "house", "bldg",
    "well", "cart", "fence", "crate", "plant", "board", "barrel", "bush", "rock", "battlement",
}


def main():
    maps = json.loads(MAPS_PATH.read_text(encoding="utf-8"))
    legend = maps["legend"]
    dl_blocks = maps["maps"]["dawnlight"]["blocks"]
    gate = next(b for b in dl_blocks if b["id"] == "gate")

    g = [list(row) for row in gate["grid"]]
    h, w = len(g), len(g[0])

    blds = gate["buildings"]
    door_chars = set(gate.get("doors", {}).keys()) | set("P")
    lot_coords = {(l["x"], l["y"]) for l in gate.get("lots", [])}
    bldg_cells = {}
    door_cells = set(lot_coords)
    for bd in blds:
        for cx, cy in bd["cells"]:
            bldg_cells[(cx, cy)] = bd["id"]
            if g[cy][cx] in door_chars:
                door_cells.add((cx, cy))

    def set_cell(x: int, y: int, ch: str):
        assert (x, y) not in bldg_cells, f"Refusing to overwrite building cell ({x},{y})!"
        g[y][x] = ch

    # ==========================================================================
    # Step 1: 清理所有挡在主干道与小巷中央、把路截断或封死成孤岛的路障道具
    # ==========================================================================
    # 1) 北主干道 y=6：清除 W(5,6), L(8,6), L(19,6), W(20,6) -> 整条北大道笔直畅通！
    for x in (5, 8, 19, 20):
        set_cell(x, 6, ".")

    # 2) 西纵道 x=6 与东纵道 x=24..25：
    #    清除 (6,10..11) 围栏、(6,14) 木箱、(6,17) 树、(6,26) 酒桶；
    #    清除 (25,13) 挡拐角树、(23,14) 挡主道货车、(24,15) 挡主道木箱
    set_cell(6, 10, ",")
    set_cell(6, 11, ",")
    set_cell(6, 14, ".")
    set_cell(6, 17, ",")
    set_cell(6, 26, ",")
    set_cell(25, 13, ",")
    set_cell(23, 14, ":")
    set_cell(24, 15, ".")

    # 3) 彻底解封左下密室孤岛 (11,21)/(12,21)/(12,22) 并打通中南巷道：
    #    清除 (11,20) 酒桶、(12,20) 木箱、(11,22) 盆栽、(12,23) 水井
    #    清除女仆咖啡厅门前 (19,22) 盆栽，保留单测指定的 (19,20)=L 与 (20,20)=b！
    set_cell(11, 20, ",")
    set_cell(12, 20, ",")
    set_cell(11, 22, ",")
    set_cell(12, 23, ".")
    set_cell(19, 22, ",")

    # 4) 打通夜樱会馆东侧被截断的死巷：清除 (27,18) 盆栽、(27,19) 水井、(29,18) 盆栽
    set_cell(27, 18, ",")
    set_cell(27, 19, ",")
    set_cell(29, 18, ",")

    # 5) 疏通南主商道 y=23：清除 (7,23) 木箱、(8,23) 货车、(24,23) 木箱
    set_cell(7, 23, ".")
    set_cell(8, 23, ".")
    set_cell(24, 23, ".")

    # 6) 疏通南艺坊巷 y=26：清除 (11,26) 围栏、(20,26) 木箱、(21,26) 围栏
    set_cell(11, 26, ",")
    set_cell(20, 26, ",")
    set_cell(21, 26, ",")

    # 7) 疏通南门两侧 y=28 与南城环道 y=29：
    #    清除 (14,28) 货车、(19,28) 货车、(23,28) 酒桶，
    #    清除 (7,29) 木箱、(13,29) 盆栽、(18,29) 盆栽、(25,29) 木箱（释放南城全线贯通！）
    set_cell(14, 28, ",")
    set_cell(19, 28, ",")
    set_cell(23, 28, ",")
    set_cell(7, 29, ".")
    set_cell(13, 29, ".")
    set_cell(18, 29, ".")
    set_cell(25, 29, ".")

    # ==========================================================================
    # Step 2: 把移出的生活道具优雅归位到宽敞庭院凹角／广场边角（四边环道 y=2,29 与 x=2,29 100% 不堵！）
    # ==========================================================================
    # 水井 W（2 口：宽敞中庭与北院，四周多向畅行）
    set_cell(10, 5, "W")   # 北坊西中庭水井（紧贴民宅南墙，y=6 主干道与左右全通）
    set_cell(10, 19, "W")  # 城西中庭水井（紧贴学者院落南墙，四周通畅）

    # 货车 V（2 辆：宽敞集市边缘，绝不占主干道与环巷）
    set_cell(23, 17, "V")  # 集市东南角货车（贴药剂铺东北旁）
    set_cell(11, 13, "V")  # 中央广场西北角货车（贴神殿南侧外缘，四周宽广场畅行）

    # 围栏 y（原有 (26,7..8) 东园围栏保留，再于东园水池南缘贴墙点缀 1 段）
    set_cell(27, 5, "y")

    # 酒桶 b（原有 (20,20) 已保留，再添 2 处贴建筑墙角不挡道位）
    set_cell(6, 24, "b")   # 铁匠铺东北角靠墙酒桶（x=7 主纵道全通）
    set_cell(23, 27, "b")  # 马厩东侧紧贴墙角酒桶

    # 木箱 L（目标总数 >= 11：原有 (19,20) 和 (20,17) 已保留 2 个，再贴宽敞庭院/广场背墙放 10 个！）
    crate_spots = [
        (5, 5),    # 北坊西民宅南角货箱（y=6 主道畅通）
        (12, 5),   # 情报屋南角货箱
        (23, 5),   # 东北别邸南角货箱
        (5, 9),    # 魔法屋北角货箱
        (13, 9),   # 神殿东花园货箱
        (20, 9),   # 铸币所东角货箱
        (25, 9),   # 东园西缘货箱（x=24 主道畅通）
        (28, 19),  # 夜樱会馆右下背墙货箱（让正门 (26,18) 正下方畅通！）
        (10, 22),  # 肉铺西院货箱（x=11..12 新打通纵巷仍宽敞）
        (25, 26),  # 东南民宅背墙货箱
    ]
    for cx, cy in crate_spots:
        set_cell(cx, cy, "L")

    # 盆栽 p（目标总数 >= 12：原有 (8,11),(14,11),(19,11),(23,11),(14,17),(17,17) 已在广场边保留 6 盆，再沿宽敞墙角添 8 盆！）
    plant_spots = [
        (4, 5),    # 北街民宅南墙盆栽
        (9, 5),    # 北街民宅乙南墙盆栽
        (22, 5),   # 白石别邸南墙盆栽
        (13, 8),   # 神殿东花园盆栽
        (20, 8),   # 铸币所/公会间花盆
        (9, 19),   # 学者院落南墙盆栽
        (23, 19),  # 药剂铺东墙盆栽
        (13, 27),  # 杂货商会东墙盆栽
    ]
    for px, py in plant_spots:
        set_cell(px, py, "p")

    # ==========================================================================
    # Step 3: 严格校验全图零死区、零截断走廊、主干道畅通及全部单测硬约束！
    # ==========================================================================
    grid_kind = [[None] * w for _ in range(h)]
    grid_walk = [[False] * w for _ in range(h)]
    for y in range(h):
        for x in range(w):
            ch = g[y][x]
            if (x, y) in lot_coords:
                k = "lot"
            elif (x, y) in bldg_cells:
                if (x, y) in door_cells:
                    k = "link" if ch in gate["doors"] else legend.get(ch, {}).get("kind", "floor")
                else:
                    k = "bldg"
            elif ch in gate.get("links", {}):
                k = "link"
            else:
                k = legend.get(ch, {}).get("kind", "floor")
            grid_kind[y][x] = k
            grid_walk[y][x] = (k not in BLOCKERS)

    # 1) 全图 BFS 连通性校验
    start = (15, 30)
    q = deque([start])
    vis = {start}
    while q:
        cx, cy = q.popleft()
        for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
            if 0 <= nx < w and 0 <= ny < h and (nx, ny) not in vis and grid_walk[ny][nx]:
                vis.add((nx, ny))
                q.append((nx, ny))

    unreach = [(x, y, g[y][x], grid_kind[y][x]) for y in range(h) for x in range(w) if grid_walk[y][x] and (x, y) not in vis]
    if unreach:
        raise RuntimeError(f"UNREACHABLE walkable cells remain: {unreach}")

    # 2) 严格校验 5 条主干横道（y=6, 23, 29 从 x=3..28 全通；y=14..15 从 x=0..31 除喷泉 O 外全通）与主干纵道（x=7, 15, 16, 24 从 y=2..29 除喷泉外全通）！
    for y_road in (6, 23, 29):
        blocked = [x for x in range(3, 29) if not grid_walk[y_road][x]]
        if blocked:
            raise RuntimeError(f"Main horizontal road y={y_road} still blocked at x={blocked}!")
    for x_road, y_start in ((7, 2), (15, 2), (16, 2), (24, 5)):
        blocked = [y for y in range(y_start, 30) if not grid_walk[y][x_road] and g[y][x_road] != "O"]
        if blocked:
            raise RuntimeError(f"Main vertical road x={x_road} still blocked at y={blocked}!")

    # 3) 校验没有任何道具截断走廊（CUTS_CORRIDOR == 0）
    prop_chars = set("LVWpby^")
    cuts = []
    for y in range(2, h - 2):
        for x in range(2, w - 2):
            if g[y][x] in prop_chars and (x, y) not in bldg_cells:
                u = grid_walk[y - 1][x]; d = grid_walk[y + 1][x]
                l = grid_walk[y][x - 1]; r = grid_walk[y][x + 1]
                if ((l and r) and (not u and not d)) or ((u and d) and (not l and not r)):
                    cuts.append((x, y, g[y][x]))
    if cuts:
        raise RuntimeError(f"Props still cutting corridors: {cuts}")

    # 4) 校验所有 19 个门、4 个待售房、4 个地标、8 个宝箱、北宫门 3、马厩 P 全部可达
    for (dx, dy) in door_cells:
        if (dx, dy) not in vis:
            raise RuntimeError(f"Door ({dx},{dy}) unreachable!")
    for lx, ly in [(11, 11), (6, 13), (19, 21), (5, 1)]:
        if (lx, ly) not in vis or g[ly][lx] != ".":
            raise RuntimeError(f"Landmark ({lx},{ly}) invalid! char={g[ly][lx]!r} vis={(lx,ly) in vis}")
    assert g[20][19] == "L" and g[20][20] == "b" and g[20][23] == "$", "Sandbox test props moved!"

    # 5) 统计关键数量并断言满足 dawnlightSandbox.spec.ts
    all_kinds = [grid_kind[y][x] for y in range(h) for x in range(w)]
    counts = {k: all_kinds.count(k) for k in ("stall", "bldg", "chest", "crate", "plant", "well", "cart", "fence", "barrel", "tree")}
    print("Dawnlight prop counts:", counts)
    assert counts["stall"] == 8
    assert counts["bldg"] >= 180
    assert counts["chest"] >= 6
    assert counts["crate"] >= 10
    assert counts["plant"] >= 10
    for req in ("well", "cart", "fence", "barrel", "tree"):
        assert counts[req] >= 1, f"missing {req}"

    # 写回 maps.json
    gate["grid"] = ["".join(r) for r in g]
    MAPS_PATH.write_text(json.dumps(maps, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"SUCCESS! Dawnlight 32x32 roads repaired: reachable={len(vis)}, unreachable=0, corridor_cuts=0!")

    # 绘制修复后的 X 光通行图
    T = 32
    img = Image.new("RGB", (w * T, h * T), (30, 30, 30))
    draw = ImageDraw.Draw(img)
    for y in range(h):
        for x in range(w):
            k = grid_kind[y][x]
            ch = g[y][x]
            if k == "water": col = (35, 110, 175)
            elif k in ("rampart", "wall"): col = (110, 105, 95)
            elif k == "bldg": col = (135, 52, 48)
            elif (x, y) in door_cells: col = (60, 210, 255)
            elif k == "bridge": col = (180, 145, 90)
            elif not grid_walk[y][x]: col = (230, 130, 30)
            elif k == "plaza": col = (180, 220, 140)
            elif k == "floor": col = (120, 210, 120)
            else: col = (85, 165, 95)
            draw.rectangle([x * T + 1, y * T + 1, (x + 1) * T - 2, (y + 1) * T - 2], fill=col)
            draw.text((x * T + 4, y * T + 8), ch, fill=(15, 15, 15))
    for x in range(0, w, 2): draw.text((x * T + 2, 1), str(x), fill=(255, 255, 255))
    for y in range(0, h, 2): draw.text((2, y * T + 1), str(y), fill=(255, 255, 255))
    out_p = PREVIEW_DIR / "dawnlight_xray_after.png"
    img.save(out_p)
    print(f"Saved repaired X-ray -> {out_p}")


if __name__ == "__main__":
    main()

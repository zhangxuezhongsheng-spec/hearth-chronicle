"""
潮汐港（Tidehaven，东海群岛・半月形深水巨港）专属海港与远洋舰队像素资产构建器。
1. 从刚生成的 2 张 2x2 深藏青背景像素图集中，使用四边外部 BFS 泛洪无损抠出：
   - 4 艘远洋商船（三桅远洋大商船、赭红帆快船、七潮宝蓝帆官船、沿海双帆条纹驳货渔船），
     导出左右镜像共 7 款停泊朝向供半月湾栈桥左右泊位停满商船！
   - 3 座海港超级地标（潮汐白石灯塔、七潮议会巨厅、珍珠珊瑚澡堂）。
   同步归档进 public/sprites/modular/medieval/ 并更新 manifest.json (至 510 件)。
2. 拼装全部海港功能设施、港务货栈、海景商宅、水手木石居与珊瑚砖海商别墅（总计 32 套建筑/船舰精灵）。
3. 精绘潮汐港专属深蔚蓝海面、浸海原木栈桥（带系船桩与缆绳）、抗浪白石海堤、珊瑚石道、海岛椰树与海鲜市集棚。
"""
import json
from collections import deque
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(r"C:\Users\ASUS\Desktop\埃隆迪亚大陆\source")
BRAIN = Path(r"C:\Users\ASUS\.dsh\agy-accounts\acc_1795834794090_w1xev\.gemini\antigravity-cli\brain\65f7be47-b359-4737-bf59-27f1b9d06f3d")
MED = ROOT / "public" / "sprites" / "modular" / "medieval"
ELF = ROOT / "public" / "sprites" / "modular" / "elf"
OUT = ROOT / "public" / "sprites" / "tidehaven"
PREVIEW = ROOT / "scripts" / "_preview"

SHIPS_SHEET = BRAIN / "merchant_ships_spritesheet_v3_1796390655875.jpg"
LANDMARKS_SHEET = BRAIN / "tidehaven_harbor_landmarks_sheet_1796390601476.jpg"


def load_med(cat: str, name: str) -> Image.Image:
    return Image.open(MED / cat / f"{name}.webp").convert("RGBA")


def load_elf(cat: str, name: str) -> Image.Image:
    return Image.open(ELF / cat / f"{name}.webp").convert("RGBA")


def resize_px(im: Image.Image, w: int, h: int) -> Image.Image:
    return im.resize((w, h), Image.Resampling.LANCZOS)


def trim_alpha(im: Image.Image, pad: int = 2) -> Image.Image:
    bbox = im.getbbox()
    if not bbox:
        return im
    x0, y0, x1, y1 = bbox
    w, h = im.size
    return im.crop((max(0, x0 - pad), max(0, y0 - pad), min(w, x1 + pad), min(h, y1 + pad)))


def extract_navy_bg_piece(im: Image.Image, tol: float = 42.0) -> Image.Image:
    """四边外部 BFS 泛洪去背（仅从画布边缘向内清除深藏青背景，严密保护宝蓝帆布与深蓝屋瓦）。"""
    rgba = im.convert("RGBA")
    arr = np.array(rgba, dtype=np.int16)
    h, w, _ = arr.shape
    border = np.concatenate([arr[0, :, :3], arr[h - 1, :, :3], arr[:, 0, :3], arr[:, w - 1, :3]], axis=0)
    bg = np.median(border, axis=0)
    diff = arr[:, :, :3] - bg[None, None, :]
    dist = np.sqrt(np.sum(diff * diff, axis=2))
    is_bg = (dist <= tol) & (arr[:, :, 2] >= arr[:, :, 0] - 4)
    vis = np.zeros((h, w), dtype=bool)
    q = deque()
    for x in range(w):
        if is_bg[0, x]: vis[0, x] = True; q.append((x, 0))
        if is_bg[h - 1, x]: vis[h - 1, x] = True; q.append((x, h - 1))
    for y in range(h):
        if is_bg[y, 0] and not vis[y, 0]: vis[y, 0] = True; q.append((0, y))
        if is_bg[y, w - 1] and not vis[y, w - 1]: vis[y, w - 1] = True; q.append((w - 1, y))
    while q:
        cx, cy = q.popleft()
        for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
            if 0 <= nx < w and 0 <= ny < h and not vis[ny, nx] and is_bg[ny, nx]:
                vis[ny, nx] = True
                q.append((nx, ny))
    out = arr.copy()
    out[vis, 3] = 0
    soft = (dist <= tol + 22.0) & (arr[:, :, 2] > arr[:, :, 0] + 6) & (~vis)
    pad = np.pad(vis, 1, mode="constant", constant_values=True)
    adj = pad[:-2, 1:-1] | pad[2:, 1:-1] | pad[1:-1, :-2] | pad[1:-1, 2:]
    out[soft & adj, 3] = 0
    return trim_alpha(Image.fromarray(out.astype(np.uint8), "RGBA"), pad=2)


def extract_ai_assets_to_modular() -> tuple[dict[str, Image.Image], dict[str, Image.Image]]:
    """无损抠出 4 艘商船 + 3 座正视角超级海港地标，全部归档进 modular/medieval/ 并更新 manifest.json。"""
    mf_path = ROOT / "public" / "sprites" / "modular" / "manifest.json"
    mf = json.loads(mf_path.read_text(encoding="utf-8"))
    existing = {(it["style"], it["category"], it["name"]) for it in mf["items"]}

    def archive(cat: str, name: str, im: Image.Image):
        im.save(MED / cat / f"{name}.webp", "WEBP", quality=92)
        if ("medieval", cat, name) not in existing:
            mf["items"].append({
                "style": "medieval",
                "category": cat,
                "name": name,
                "path": f"sprites/modular/medieval/{cat}/{name}.webp",
            })
            existing.add(("medieval", cat, name))

    # 1. 4 艘商船
    sh = Image.open(SHIPS_SHEET).convert("RGBA")
    sw, shh = sh.size
    mx, my = sw // 2, shh // 2
    ship_quads = {
        "ship_galleon": (0, 0, mx, my),
        "ship_brigantine": (mx, 0, sw, my),
        "ship_caravel": (0, my, mx, shh),
        "ship_sloop": (mx, my, sw, shh),
    }
    ships = {}
    for name, box in ship_quads.items():
        piece = extract_navy_bg_piece(sh.crop(box))
        tw = 300 if name == "ship_caravel" else (340 if name == "ship_sloop" else 420)
        if piece.width > tw:
            piece = resize_px(piece, tw, int(round(piece.height * tw / piece.width)))
        ships[name] = piece
        archive("special", name, piece)

    # 2. 3 座超级正视角海港地标（跳过右下角带侧偏的旧货栈，货栈改用纯正视角拼装）
    lm = Image.open(LANDMARKS_SHEET).convert("RGBA")
    lw, lh = lm.size
    lmx, lmy = lw // 2, lh // 2
    lm_quads = {
        "tidehaven_lighthouse": (0, 0, lmx, lmy),
        "seven_tides_hall": (lmx, 0, lw, lmy),
        "pearl_bathhouse": (0, lmy, lmx, lh),
    }
    landmarks = {}
    for name, box in lm_quads.items():
        piece = extract_navy_bg_piece(lm.crop(box))
        tw = 300 if name == "tidehaven_lighthouse" else (440 if name == "seven_tides_hall" else 380)
        if piece.width > tw:
            piece = resize_px(piece, tw, int(round(piece.height * tw / piece.width)))
        landmarks[name] = piece
        archive("reference_buildings", name, piece)

    mf["total"] = len(mf["items"])
    mf_path.write_text(json.dumps(mf, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return ships, landmarks


# ---------- 潮汐港专属海风调色板 ----------
def tint_sea_roof(im: Image.Image, mode: str) -> Image.Image:
    """
    潮汐港四大海港屋顶色系：
    - slate_blue: 苍海蓝灰瓦（海风侵蚀的经典港城蓝瓦）
    - coral_red: 珊瑚赭红瓦（温暖东海商馆与海盗酒馆）
    - teal_sea: 深海碧青瓦（海神殿、珍珠珠宝、海商别墅）
    - sand_gold: 贝壳暖金瓦（远洋商行与富商宅邸）
    """
    arr = np.array(im.convert("RGBA"), dtype=np.float32)
    r, g, b, a = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2], arr[:, :, 3]
    if mode == "slate_blue":
        mask = (a > 10) & (b > r + 4) & (b > 55)
        nr = np.clip(r * 0.86 + 6, 0, 255)
        ng = np.clip(g * 1.02 + 12, 0, 255)
        nb = np.clip(b * 1.14 + 18, 0, 255)
    elif mode == "teal_sea":
        mask = (a > 10) & (b > r + 4) & (b > 55)
        nr = np.clip(r * 0.56 + 10, 0, 255)
        ng = np.clip(b * 0.96 + 22, 0, 255)
        nb = np.clip(b * 1.04 + 20, 0, 255)
    elif mode == "coral_red":
        mask = (a > 10) & (r > b + 14) & (r > 65)
        nr = np.clip(r * 1.12 + 16, 0, 255)
        ng = np.clip(g * 1.08 + 14, 0, 255)
        nb = np.clip(b * 1.04 + 10, 0, 255)
    elif mode == "sand_gold":
        mask = (a > 10) & (r > b + 14) & (r > 65)
        nr = np.clip(r * 1.18 + 20, 0, 255)
        ng = np.clip(g * 1.48 + 30, 0, 255)
        nb = np.clip(b * 0.84 + 8, 0, 255)
    else:
        return im.copy()
    arr[:, :, 0] = np.where(mask, nr, r)
    arr[:, :, 1] = np.where(mask, ng, g)
    arr[:, :, 2] = np.where(mask, nb, b)
    return Image.fromarray(arr.astype(np.uint8), "RGBA")


def shell_white_stone(im: Image.Image) -> Image.Image:
    """清爽贝壳白石（带微冷海风高光）。"""
    arr = np.array(im.convert("RGBA"), dtype=np.float32)
    r, g, b, a = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2], arr[:, :, 3]
    sat = np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b)
    m = (a > 10) & (sat < 44) & (r > 60)
    arr[:, :, 0] = np.where(m, np.clip(r * 1.08 + 10, 0, 255), r)
    arr[:, :, 1] = np.where(m, np.clip(g * 1.10 + 12, 0, 255), g)
    arr[:, :, 2] = np.where(m, np.clip(b * 1.12 + 14, 0, 255), b)
    return Image.fromarray(arr.astype(np.uint8), "RGBA")


def make_palm_tree(variant: int = 0) -> Image.Image:
    """精绘东海群岛海风椰子树（弯曲木干+翠绿羽状椰叶+椰果，浓郁海岛港城氛围！）。"""
    W, H = 84, 96
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    cx = W // 2
    d.ellipse([cx - 16, H - 14, cx + 16, H - 3], fill=(20, 32, 42, 85))
    # 微微弯曲的棕褐环纹椰树干
    lean = 6 if variant == 0 else -6
    pts = [(cx, H - 8), (cx + lean // 2, H - 28), (cx + lean, H - 48), (cx + lean, 34)]
    for i in range(len(pts) - 1):
        d.line([pts[i], pts[i + 1]], fill=(54, 34, 18, 255), width=11)
        d.line([pts[i], pts[i + 1]], fill=(142, 98, 56, 255), width=7)
    tx, ty = pts[-1]
    # 椰子果串
    for ox, oy in ((-5, 3), (3, 4), (-1, 6)):
        d.ellipse([tx + ox - 4, ty + oy - 4, tx + ox + 4, ty + oy + 4], fill=(108, 66, 30, 255), outline=(44, 26, 12, 255))
    # 6 片优雅舒展的羽状椰叶
    fronds = [(-32, -8), (-28, -22), (-10, -28), (12, -28), (28, -20), (32, -6)]
    for fx, fy in fronds:
        mx, my = tx + fx // 2, ty + fy // 2 - 6
        ex, ey = tx + fx, ty + fy + 8
        poly = [(tx, ty), (mx - 4, my - 5), (ex, ey), (mx + 4, my + 5)]
        d.polygon(poly, fill=(44, 118, 56, 255), outline=(22, 52, 28, 255))
        d.line([(tx, ty), (mx, my - 2), (ex, ey)], fill=(108, 178, 86, 255), width=2)
    return trim_alpha(im, pad=2)


def make_sea_stall(stripe_rgb: tuple[int, int, int]) -> Image.Image:
    """海鲜与远洋异域货摊（蓝白/珊瑚红白条纹遮阳篷+货箱）。"""
    W, H = 92, 84
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([8, H - 14, W - 8, H - 3], radius=6, fill=(24, 30, 40, 88))
    base = resize_px(load_med("signs_props", "prop_base_07"), 78, 52)
    im.alpha_composite(base, (7, 26))
    cream = (248, 246, 238, 255)
    col = (*stripe_rgb, 255)
    out = (36, 34, 46, 255)
    d.polygon([(12, 10), (W - 12, 10), (W - 4, 38), (4, 38)], fill=cream, outline=out)
    for i in range(7):
        xt0, xt1 = 12 + (W - 24) * i / 7, 12 + (W - 24) * (i + 1) / 7
        xb0, xb1 = 4 + (W - 8) * i / 7, 4 + (W - 8) * (i + 1) / 7
        c = col if i % 2 == 0 else cream
        d.polygon([(xt0, 11), (xt1, 11), (xb1, 37), (xb0, 37)], fill=c)
        d.chord([int(xb0), 33, int(xb1), 43], 0, 180, fill=c, outline=out)
    d.line([(12, 10), (W - 12, 10), (W - 4, 38), (4, 38), (12, 10)], fill=out, width=2)
    return trim_alpha(im, pad=2)


def build_tidehaven_tiles(tile_dir: Path):
    tile_dir.mkdir(parents=True, exist_ok=True)
    T = 64

    def save_t(im: Image.Image, name: str):
        im.resize((T, T), Image.Resampling.LANCZOS).save(tile_dir / f"{name}.webp", "WEBP", quality=92)

    def shift_tint(im: Image.Image, dr: int, dg: int, db: int) -> Image.Image:
        arr = np.array(im.convert("RGBA"), dtype=np.int16)
        arr[:, :, 0] = np.clip(arr[:, :, 0] + dr, 0, 255)
        arr[:, :, 1] = np.clip(arr[:, :, 1] + dg, 0, 255)
        arr[:, :, 2] = np.clip(arr[:, :, 2] + db, 0, 255)
        return Image.fromarray(arr.astype(np.uint8), "RGBA")

    # 1. 湛蓝深海与海浪波纹 (water_0/1/2) —— 深沉大气的东海深水港！
    w_base = load_med("roads", "water_river")
    arr = np.array(w_base, dtype=np.float32)
    arr[:, :, 0] = np.clip(arr[:, :, 0] * 0.42 + 8, 0, 255)
    arr[:, :, 1] = np.clip(arr[:, :, 1] * 0.78 + 26, 0, 255)
    arr[:, :, 2] = np.clip(arr[:, :, 2] * 1.06 + 44, 0, 255)
    w0 = Image.fromarray(arr.astype(np.uint8), "RGBA")
    # 轻微画几笔温柔海浪白光纹
    wd = ImageDraw.Draw(w0)
    for lx, ly in ((10, 16), (38, 32), (16, 50)):
        wd.arc([lx, ly, lx + 16, ly + 6], 180, 360, fill=(176, 226, 248, 120), width=2)
    w1 = Image.fromarray(np.roll(np.array(w0), 18, axis=1), "RGBA")
    w2 = Image.fromarray(np.roll(np.array(w0), 22, axis=0), "RGBA")
    save_t(w0, "water_0")
    save_t(w1, "water_1")
    save_t(w2, "water_2")

    # 2. ★ 海港灵魂：浸海厚原木栈桥码头 (pier_ns_l/r, pier_ew_t/b, pier_mid) ★
    plank_raw = shift_tint(load_med("floors", "floor_base_01").resize((T, T), Image.Resampling.LANCZOS), -8, -12, -16)

    def make_pier_ns(side: str) -> Image.Image:
        im = plank_raw.copy()
        d = ImageDraw.Draw(im)
        # 横向木板缝隙与钉头
        for y in range(0, T, 10):
            d.line([(0, y), (T - 1, y)], fill=(48, 32, 18, 220), width=1)
        if side in ("l", "single"):
            d.rectangle([0, 0, 7, T - 1], fill=(82, 54, 30, 255), outline=(38, 24, 14, 255))
            # 粗圆木系船桩 (bollard) + 缠绕麻绳
            for py in (14, 48):
                d.ellipse([1, py - 5, 11, py + 5], fill=(124, 88, 52, 255), outline=(42, 26, 14, 255), width=2)
                d.ellipse([3, py - 3, 9, py + 3], fill=(176, 134, 86, 255))
        if side in ("r", "single"):
            d.rectangle([T - 8, 0, T - 1, T - 1], fill=(82, 54, 30, 255), outline=(38, 24, 14, 255))
            for py in (14, 48):
                d.ellipse([T - 12, py - 5, T - 2, py + 5], fill=(124, 88, 52, 255), outline=(42, 26, 14, 255), width=2)
                d.ellipse([T - 10, py - 3, T - 4, py + 3], fill=(176, 134, 86, 255))
        return im

    def make_pier_ew(side: str) -> Image.Image:
        im = plank_raw.rotate(90)
        d = ImageDraw.Draw(im)
        for x in range(0, T, 10):
            d.line([(x, 0), (x, T - 1)], fill=(48, 32, 18, 220), width=1)
        if side == "t":
            d.rectangle([0, 0, T - 1, 7], fill=(82, 54, 30, 255), outline=(38, 24, 14, 255))
            for px in (14, 48):
                d.ellipse([px - 5, 1, px + 5, 11], fill=(124, 88, 52, 255), outline=(42, 26, 14, 255), width=2)
        elif side == "b":
            d.rectangle([0, T - 8, T - 1, T - 1], fill=(82, 54, 30, 255), outline=(38, 24, 14, 255))
            for px in (14, 48):
                d.ellipse([px - 5, T - 12, px + 5, T - 2], fill=(124, 88, 52, 255), outline=(42, 26, 14, 255), width=2)
        return im

    save_t(make_pier_ns("l"), "pier_ns_l")
    save_t(make_pier_ns("r"), "pier_ns_r")
    save_t(make_pier_ns("single"), "pier_ns")
    save_t(make_pier_ew("t"), "pier_ew_t")
    save_t(make_pier_ew("b"), "pier_ew_b")
    save_t(plank_raw, "pier_mid")

    # 3. 贝壳白石海滨大道、七潮广场、珊瑚卵石巷、海岛草坪与暖金沙滩
    st = shell_white_stone(load_med("floors", "floor_base_06"))
    save_t(st, "stone_0")
    save_t(shift_tint(st, -4, 2, 6), "stone_1")
    save_t(shift_tint(st, 4, 2, -2), "stone_2")

    save_t(shell_white_stone(load_med("floors", "floor_base_05")), "plaza_0")
    save_t(shell_white_stone(load_elf("floors", "floor_05")), "plaza_1")
    save_t(shell_white_stone(load_med("floors", "floor_ext_05")), "plaza_2")

    save_t(shell_white_stone(load_med("roads", "road_base_01")), "alley_0")
    save_t(shell_white_stone(load_med("roads", "road_base_02")), "alley_1")
    save_t(shell_white_stone(load_med("roads", "road_ext_02")), "alley_2")

    save_t(shift_tint(load_med("roads", "road_base_05"), -4, 6, 4), "grass_0")
    save_t(shift_tint(load_med("roads", "road_base_06"), -2, 8, 4), "grass_1")
    save_t(shift_tint(load_med("roads", "road_base_03"), 8, 4, -6), "sand_0")

    # 4. 抗浪海滨石堤护墙 (seawall_0) 与系缆石墩 (seawall_pillar)
    sw = shell_white_stone(load_med("special", "rampart_wall").resize((T, T), Image.Resampling.LANCZOS))
    save_t(sw, "seawall_0")
    save_t(shell_white_stone(load_med("special", "rampart_tower").resize((T, T), Image.Resampling.LANCZOS)), "seawall_pillar")

    # 5. 七潮深海宝蓝金锚仪礼毯 (carpet_0)
    rug = Image.new("RGBA", (T, T), (24, 72, 138, 255))
    rd = ImageDraw.Draw(rug)
    rd.rectangle([0, 0, 5, T - 1], fill=(232, 192, 84, 255))
    rd.rectangle([T - 6, 0, T - 1, T - 1], fill=(232, 192, 84, 255))
    for cy in (16, 48):
        rd.ellipse([22, cy - 8, 42, cy + 8], outline=(244, 212, 114, 255), width=2)
        rd.ellipse([29, cy - 3, 35, cy + 3], fill=(142, 224, 248, 255))
    save_t(rug, "carpet_0")


def assemble_sea_building(
    cols: int,
    roof_mode: str,
    wall_style: str,
    door_name: str,
    win_name: str,
    *,
    stories: int = 1,
    balcony_lamp: bool = False,
    banner: Image.Image | None = None,
    center_sign: Image.Image | None = None,
    upper_accent: Image.Image | None = None,
    left_prop: Image.Image | None = None,
    right_prop: Image.Image | None = None,
    awning_color: tuple[int, int, int] | None = None,
    flower_boxes: bool = True,
    palm_flank: bool = False,
) -> tuple[Image.Image, dict]:
    T = 64
    pad_x = 46 if palm_flank else 36
    pad_top = 52 if stories >= 2 else 42
    pad_bot = 22
    floor_h = int(T * 1.04)
    total_wall_h = floor_h * stories
    roof_h = int(T * 1.32)

    W = cols * T + pad_x * 2
    H = pad_top + roof_h + total_wall_h + pad_bot
    canvas = Image.new("RGBA", (W, H), (0, 0, 0, 0))

    if roof_mode in ("slate_blue", "teal_sea"):
        rl = tint_sea_roof(resize_px(load_med("roofs", "roof_base_07"), T, T), roof_mode)
        rm = tint_sea_roof(resize_px(load_med("roofs", "roof_base_08"), T, T), roof_mode)
        rr = tint_sea_roof(resize_px(load_med("roofs", "roof_base_09"), T, T), roof_mode)
        rg = tint_sea_roof(load_med("roofs", "roof_base_13"), roof_mode)
    else:
        rl = tint_sea_roof(resize_px(load_med("roofs", "roof_base_00"), T, T), roof_mode)
        rm = tint_sea_roof(resize_px(load_med("roofs", "roof_base_01"), T, T), roof_mode)
        rr = tint_sea_roof(resize_px(load_med("roofs", "roof_base_02"), T, T), roof_mode)
        rg = tint_sea_roof(load_med("roofs", "roof_base_06"), roof_mode)

    def wall_set(st: str):
        if st == "shell_stone":
            return (
                shell_white_stone(resize_px(load_med("walls", "wall_base_04"), T, floor_h)),
                shell_white_stone(resize_px(load_med("walls", "wall_base_05"), T, floor_h)),
                shell_white_stone(resize_px(load_med("walls", "wall_base_06"), T, floor_h)),
            )
        if st == "port_timber":
            return (
                resize_px(load_med("walls", "wall_base_00"), T, floor_h),
                resize_px(load_med("walls", "wall_base_02"), T, floor_h),
                resize_px(load_med("walls", "wall_base_01"), T, floor_h),
            )
        return (
            shell_white_stone(resize_px(load_med("walls", "wall_base_01"), T, floor_h)),
            shell_white_stone(resize_px(load_med("walls", "wall_base_04"), T, floor_h)),
            shell_white_stone(resize_px(load_med("walls", "wall_base_05"), T, floor_h)),
        )

    wall_y_top = pad_top + roof_h - 12
    base_y = wall_y_top + total_wall_h

    shadow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle(
        [pad_x - 10, base_y - 10, pad_x + cols * T + 10, base_y + 12],
        radius=10,
        fill=(18, 26, 38, 92),
    )
    canvas.alpha_composite(shadow)

    for st in range(stories):
        fy = wall_y_top + st * floor_h
        ws = "shell_stone" if (stories >= 2 and st == stories - 1 and wall_style != "port_timber") else wall_style
        wp, wa, wc = wall_set(ws)
        for c in range(cols):
            wx = pad_x + c * T
            canvas.alpha_composite(wa if (c == 0 or c == cols - 1) else (wc if c % 2 == 1 else wp), (wx, fy))

    d = ImageDraw.Draw(canvas)
    for st in range(1, stories):
        by = wall_y_top + st * floor_h - 5
        d.rectangle([pad_x - 3, by, pad_x + cols * T + 3, by + 7], fill=(96, 114, 134, 255), outline=(42, 48, 62, 255))
        d.line([(pad_x - 2, by + 1), (pad_x + cols * T + 2, by + 1)], fill=(224, 236, 248, 255), width=2)

    r_over = 8
    tile_w = int(round((cols * T + r_over * 2) / cols))
    for row in range(2):
        ry = pad_top + row * int(T * 0.56)
        for c in range(cols):
            rx = pad_x - r_over + c * tile_w
            src = rl if c == 0 else (rr if c == cols - 1 else rm)
            canvas.alpha_composite(resize_px(src, tile_w + 2, T), (rx, ry))

    door_cx = pad_x + (cols * T) // 2
    gw = int(T * (2.10 if cols >= 5 else (1.78 if cols >= 3 else 1.48)))
    gh = int(gw * rg.height / rg.width)
    canvas.alpha_composite(resize_px(rg, gw, gh), (door_cx - gw // 2, pad_top - 10))

    win_im = resize_px(load_med("windows", win_name), 34, 44)
    ground_y = wall_y_top + (stories - 1) * floor_h
    for st in range(stories):
        fy = wall_y_top + st * floor_h
        for c in range(cols):
            cx = pad_x + c * T + T // 2
            if st == stories - 1 and abs(cx - door_cx) < int(T * 0.60):
                continue
            if st == 0 and upper_accent is not None and abs(cx - door_cx) < int(T * 0.55):
                continue
            canvas.alpha_composite(win_im, (cx - 17, fy + 10))

    if upper_accent is not None:
        aw = int(T * 0.85)
        ah = int(aw * upper_accent.height / upper_accent.width)
        canvas.alpha_composite(resize_px(upper_accent, aw, ah), (door_cx - aw // 2, wall_y_top + max(2, (floor_h - ah) // 2)))

    door_src = load_med("doors", door_name)
    dw = 48 if cols >= 3 else 44
    dh = min(int(dw * door_src.height / door_src.width), floor_h - 2)
    canvas.alpha_composite(resize_px(door_src, dw, dh), (door_cx - dw // 2, base_y - dh + 2))

    if awning_color is not None and cols >= 3:
        ax0, ay0, ax1, ay1 = pad_x + 4, ground_y + 2, pad_x + T + 4, ground_y + 22
        for k in range(5):
            sx0 = ax0 + (ax1 - ax0) * k / 5
            sx1 = ax0 + (ax1 - ax0) * (k + 1) / 5
            col = (*awning_color, 255) if k % 2 == 0 else (248, 246, 238, 255)
            d.rectangle([sx0, ay0, sx1, ay1], fill=col)
        d.rectangle([ax0, ay0, ax1, ay1], outline=(42, 40, 50, 255), width=2)

    if banner is not None and cols >= 3:
        bh = 44
        bw = max(18, int(bh * banner.width / banner.height))
        bi = resize_px(banner, bw, bh)
        off = int(T * 0.64)
        canvas.alpha_composite(bi, (door_cx - off - bw // 2, ground_y + 8))
        canvas.alpha_composite(bi, (door_cx + off - bw // 2, ground_y + 8))

    if center_sign is not None:
        sh = 32
        sw = max(24, int(sh * center_sign.width / center_sign.height))
        canvas.alpha_composite(resize_px(center_sign, sw, sh), (door_cx - sw // 2, ground_y - 20))

    if flower_boxes:
        fb = resize_px(load_med("nature", "nat_base_00"), 34, 22)
        canvas.alpha_composite(fb, (pad_x + 8, base_y - 20))
        canvas.alpha_composite(fb, (pad_x + cols * T - 42, base_y - 20))

    if balcony_lamp:
        lamp = resize_px(load_med("signs_props", "prop_base_12"), 24, 38)
        canvas.alpha_composite(lamp, (door_cx - int(T * 0.56) - 12, base_y - 38))
        canvas.alpha_composite(lamp, (door_cx + int(T * 0.56) - 12, base_y - 38))

    if palm_flank:
        pm = resize_px(make_palm_tree(0), 46, 56)
        canvas.alpha_composite(pm, (pad_x - 32, base_y - 54))
        canvas.alpha_composite(pm.transpose(Image.Transpose.FLIP_LEFT_RIGHT), (pad_x + cols * T - 14, base_y - 54))

    if left_prop is not None:
        ph = min(44, left_prop.height)
        pw = int(ph * left_prop.width / left_prop.height)
        canvas.alpha_composite(resize_px(left_prop, pw, ph), (pad_x - pw // 2 + 6, base_y - ph + 4))
    if right_prop is not None:
        ph = min(44, right_prop.height)
        pw = int(ph * right_prop.width / right_prop.height)
        canvas.alpha_composite(resize_px(right_prop, pw, ph), (pad_x + cols * T - pw // 2 - 6, base_y - ph + 4))

    bbox = canvas.getbbox()
    x0, y0, x1, y1 = bbox
    cx0, cy0, cx1, cy1 = max(0, x0 - 2), max(0, y0 - 2), min(W, x1 + 2), min(H, y1 + 2)
    trimmed = canvas.crop((cx0, cy0, cx1, cy1))
    tw, th = trimmed.size
    return trimmed, {
        "doorAnchorX": round((door_cx - cx0) / tw, 4),
        "doorAnchorY": round((base_y - cy0) / th, 4),
        "width": tw,
        "height": th,
    }


def build_tidehaven_props(prop_dir: Path):
    prop_dir.mkdir(parents=True, exist_ok=True)

    def save_p(im: Image.Image, name: str):
        trim_alpha(im, pad=2).save(prop_dir / f"{name}.webp", "WEBP", quality=92)

    save_p(make_palm_tree(0), "palm_0")
    save_p(make_palm_tree(1), "palm_1")
    save_p(load_med("nature", "nat_base_08"), "pine_sea")
    save_p(make_sea_stall((38, 108, 178)), "stall_sea_0")
    save_p(make_sea_stall((198, 86, 62)), "stall_sea_1")
    save_p(shell_white_stone(load_med("special", "fountain_stone")), "fountain_sea")
    save_p(shell_white_stone(load_med("special", "city_gate")), "port_gate")
    save_p(load_elf("furniture", "furn_12"), "barrel_rum")
    save_p(load_med("nature", "nat_ext_13"), "crate_port")
    save_p(load_med("nature", "nat_ext_15"), "cart_port")
    save_p(load_med("nature", "nat_base_00"), "flowerbox_0")
    save_p(load_med("nature", "nat_base_03"), "bush_sea")
    save_p(load_med("special", "spec_ext_06"), "notice_board")
    save_p(load_med("nature", "nat_ext_09"), "fence_port")


def main():
    bldg_dir = OUT / "buildings"
    bldg_dir.mkdir(parents=True, exist_ok=True)
    PREVIEW.mkdir(parents=True, exist_ok=True)

    ships, landmarks = extract_ai_assets_to_modular()
    anchors: dict[str, dict] = {}
    built: list[tuple[str, Image.Image, dict]] = []

    def reg(key: str, im: Image.Image, anc: dict):
        im.save(bldg_dir / f"{key}.webp", "WEBP", quality=92)
        anchors[key] = anc
        built.append((key, im, anc))

    # ========== 1. 7 款停泊商船舰队（4 原创远洋船 + 3 镜像泊位朝向！） ==========
    ship_entries = [
        ("ship_galleon_r", ships["ship_galleon"]),
        ("ship_galleon_l", ships["ship_galleon"].transpose(Image.Transpose.FLIP_LEFT_RIGHT)),
        ("ship_brig_l", ships["ship_brigantine"]),
        ("ship_brig_r", ships["ship_brigantine"].transpose(Image.Transpose.FLIP_LEFT_RIGHT)),
        ("ship_caravel_s", ships["ship_caravel"]),
        ("ship_sloop_l", ships["ship_sloop"]),
        ("ship_sloop_r", ships["ship_sloop"].transpose(Image.Transpose.FLIP_LEFT_RIGHT)),
    ]
    for key, im in ship_entries:
        reg(key, im, {"doorAnchorX": 0.50, "doorAnchorY": 0.90, "width": im.width, "height": im.height})

    # ========== 2. 3 座 AI 精绘超级海港地标 ==========
    im = landmarks["tidehaven_lighthouse"]
    reg("bldg_th_lighthouse", im, {"doorAnchorX": 0.50, "doorAnchorY": 0.95, "width": im.width, "height": im.height})
    im = landmarks["seven_tides_hall"]
    reg("bldg_th_council_hall", im, {"doorAnchorX": 0.50, "doorAnchorY": 0.95, "width": im.width, "height": im.height})
    im = landmarks["pearl_bathhouse"]
    reg("bldg_th_pearl_bath", im, {"doorAnchorX": 0.50, "doorAnchorY": 0.94, "width": im.width, "height": im.height})

    # ========== 3. 全套海港功能设施 + 港务货栈 + 王廷偏殿 ==========
    ban_blue = load_med("signs_props", "banner_ext_01")
    ban_red = load_med("signs_props", "prop_base_08")
    ban_gold = load_med("signs_props", "banner_ext_02")
    sign_mug = load_med("signs_props", "prop_base_00")
    sign_anvil = load_med("signs_props", "prop_base_01")
    sign_bag = load_med("signs_props", "prop_base_03")
    sign_pot = load_med("signs_props", "prop_base_02")
    barrels = load_elf("furniture", "furn_12")
    crates = load_med("nature", "nat_ext_13")
    stained = load_elf("special", "spec_03")

    facilities = [
        ("bldg_th_tavern", 4, "coral_red", "port_timber", "door_base_02", "win_base_01", 1, True, ban_red, sign_mug, None, barrels, barrels, (198, 86, 62), False),
        ("bldg_th_inn", 4, "slate_blue", "shell_stone", "door_base_01", "win_base_01", 2, True, ban_blue, None, None, crates, barrels, (38, 108, 178), True),
        ("bldg_th_shop", 4, "sand_gold", "mixed", "door_base_02", "win_base_02", 1, False, None, sign_bag, None, crates, crates, (38, 108, 178), False),
        ("bldg_th_smithy", 3, "slate_blue", "port_timber", "door_base_00", "win_base_00", 1, False, None, sign_anvil, None, crates, barrels, None, False),
        ("bldg_th_carver", 3, "teal_sea", "shell_stone", "door_base_01", "win_base_03", 1, True, None, None, None, crates, None, None, False),
        ("bldg_th_guild", 5, "slate_blue", "shell_stone", "door_base_02", "win_base_01", 2, True, ban_blue, None, None, crates, load_med("special", "spec_ext_06"), None, True),
        ("bldg_th_temple", 5, "teal_sea", "shell_stone", "door_base_01", "win_base_03", 2, True, ban_gold, None, stained, None, None, None, True),
        ("bldg_th_magic", 3, "teal_sea", "shell_stone", "door_base_01", "win_base_03", 2, True, None, sign_pot, stained, None, None, None, False),
        ("bldg_th_jeweler", 3, "coral_red", "shell_stone", "door_base_02", "win_base_02", 2, True, None, None, None, None, None, (46, 152, 162), False),
        ("bldg_th_tailor", 3, "coral_red", "mixed", "door_base_03", "win_base_02", 1, False, ban_red, None, None, None, None, (198, 86, 62), False),
        ("bldg_th_tattoo", 3, "slate_blue", "port_timber", "door_base_03", "win_base_00", 1, True, ban_red, None, None, barrels, None, None, False),
        ("bldg_th_informant", 3, "slate_blue", "port_timber", "door_base_00", "win_base_03", 1, False, None, None, None, barrels, crates, None, False),
        ("bldg_th_brothel", 4, "coral_red", "shell_stone", "door_base_03", "win_base_01", 2, True, ban_red, None, None, None, None, None, True),
        ("bldg_th_warehouse", 4, "slate_blue", "port_timber", "door_base_02", "win_base_00", 2, False, None, sign_bag, None, crates, barrels, None, False),
        ("bldg_th_palace_wing", 4, "slate_blue", "shell_stone", "door_base_01", "win_base_03", 2, True, ban_blue, None, None, None, None, None, True),
    ]
    for key, cols, rm, ws, dn, wn, st, lp, bn, sg, ua, lpr, rpr, awn, pm in facilities:
        im, anc = assemble_sea_building(
            cols, rm, ws, dn, wn,
            stories=st, balcony_lamp=lp, banner=bn, center_sign=sg, upper_accent=ua,
            left_prop=lpr, right_prop=rpr, awning_color=awn, palm_flank=pm,
        )
        reg(key, im, anc)

    # ========== 4. 10 款海港联排叠屋、水手木石居、海商别墅与待售屋 ==========
    houses = [
        ("bldg_th_row_blue", 2, "slate_blue", "shell_stone", "door_base_01", "win_base_02", 1, False, None, False),
        ("bldg_th_row_coral", 2, "coral_red", "port_timber", "door_base_00", "win_base_01", 1, False, None, False),
        ("bldg_th_row_teal", 2, "teal_sea", "shell_stone", "door_base_01", "win_base_03", 1, False, None, False),
        ("bldg_th_row_gold", 2, "sand_gold", "mixed", "door_base_00", "win_base_02", 1, False, None, False),
        ("bldg_th_house_sailor", 3, "slate_blue", "port_timber", "door_base_01", "win_base_01", 1, False, (38, 108, 178), False),
        ("bldg_th_house_coral", 3, "coral_red", "shell_stone", "door_base_02", "win_base_02", 1, False, (198, 86, 62), False),
        ("bldg_th_house_2f_blue", 3, "slate_blue", "shell_stone", "door_base_01", "win_base_02", 2, True, None, False),
        ("bldg_th_lot_cottage", 3, "teal_sea", "shell_stone", "door_base_02", "win_base_02", 2, True, (38, 108, 178), False),
        ("bldg_th_villa_sea", 4, "teal_sea", "shell_stone", "door_base_02", "win_base_03", 2, True, None, True),
        ("bldg_th_villa_coral", 4, "coral_red", "shell_stone", "door_base_02", "win_base_01", 2, True, None, True),
    ]
    for key, cols, rm, ws, dn, wn, st, lp, awn, pm in houses:
        im, anc = assemble_sea_building(
            cols, rm, ws, dn, wn,
            stories=st, balcony_lamp=lp, awning_color=awn, palm_flank=pm,
        )
        reg(key, im, anc)

    (OUT / "anchors.json").write_text(json.dumps(anchors, indent=2, ensure_ascii=False), encoding="utf-8")
    build_tidehaven_tiles(OUT / "tiles")
    build_tidehaven_props(OUT / "props")

    # 渲染审计大图 scripts/_preview/tidehaven_kit_audit.png
    cols_n = 5
    cell_w, cell_h = 310, 215
    rows_n = (len(built) + cols_n - 1) // cols_n
    audit = Image.new("RGBA", (cols_n * cell_w + 40, rows_n * cell_h + 230), (226, 238, 246, 255))
    draw = ImageDraw.Draw(audit)
    for idx, (key, im, anc) in enumerate(built):
        r, c = divmod(idx, cols_n)
        cx, cy = 20 + c * cell_w, 20 + r * cell_h
        bg = (42, 92, 146, 255) if key.startswith("ship_") else (206, 224, 238, 255)
        draw.rectangle([cx + 4, cy + 4, cx + cell_w - 6, cy + cell_h - 6], fill=bg, outline=(96, 132, 162, 255))
        sc = min((cell_w - 24) / im.width, (cell_h - 36) / im.height, 1.0)
        nw, nh = max(1, int(im.width * sc)), max(1, int(im.height * sc))
        disp = resize_px(im, nw, nh)
        px = cx + (cell_w - nw) // 2
        py = cy + cell_h - 12 - nh
        audit.alpha_composite(disp, (px, py))
        ax = px + int(nw * anc["doorAnchorX"])
        ay = py + int(nh * anc["doorAnchorY"])
        draw.line([(ax - 7, ay), (ax + 7, ay)], fill=(235, 36, 36, 255), width=2)
        draw.line([(ax, ay - 7), (ax, ay + 7)], fill=(235, 36, 36, 255), width=2)
        tcol = (242, 248, 255, 255) if key.startswith("ship_") else (24, 42, 62, 255)
        draw.text((cx + 10, cy + 8), f"{key} ({im.width}x{im.height})", fill=tcol)

    py0 = rows_n * cell_h + 24
    tx = 24
    for tn in ("water_0", "pier_ns_l", "pier_ns_r", "pier_ew_t", "pier_ew_b", "pier_mid", "stone_0", "plaza_1", "alley_0", "sand_0", "seawall_0", "carpet_0"):
        tim = Image.open(OUT / "tiles" / f"{tn}.webp").convert("RGBA")
        audit.alpha_composite(tim, (tx, py0))
        draw.text((tx, py0 + 68), tn[:10], fill=(24, 42, 62, 255))
        tx += 76

    px = 24
    for pn in ("palm_0", "palm_1", "stall_sea_0", "stall_sea_1", "fountain_sea", "port_gate", "barrel_rum", "crate_port"):
        pim = Image.open(OUT / "props" / f"{pn}.webp").convert("RGBA")
        sc = min(92 / pim.width, 96 / pim.height, 1.0)
        dp = resize_px(pim, max(1, int(pim.width * sc)), max(1, int(pim.height * sc)))
        audit.alpha_composite(dp, (px, py0 + 190 - dp.height))
        draw.text((px, py0 + 194), pn[:12], fill=(24, 42, 62, 255))
        px += max(dp.width, 82) + 14

    out_audit = PREVIEW / "tidehaven_kit_audit.png"
    audit.save(out_audit)
    print(f"Built {len(built)} Tidehaven ships & buildings + piers + tiles -> {out_audit}")


if __name__ == "__main__":
    main()

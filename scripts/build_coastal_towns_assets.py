"""
双子沿岸市井小镇——沿海渡口（Coast Ferry）与珊瑚湾镇（Coral Bay）差异化像素资产构建器：
1. 从刚生成的 2x2 深藏青背景图集无损抠出 4 件专属市井像素素材并归档进 modular/medieval/ (manifest 升至 514 件)：
   - ferry_lighthouse_cottage（沿海渡口海苔老灯塔与守塔石屋）
   - coral_sea_shrine（珊瑚湾金顶白石海灵祠）
   - fisherman_net_boat（渔民晒网晒咸鱼木架与小木舟，并额外提取独立小木舟）
   - coral_pearl_stall（珊瑚湾彩布珍珠海螺水果摊）
2. 分别生成两套气质截然不同的沿岸市井素材包：
   - public/sprites/coast_ferry/：温带灰青雾海 + 粗粝焦油旧木栈桥 + 青灰粗石海苔瓦/铁灰瓦/旧砖红瓦渡口木石屋 + 晒网架 + 海风冷杉 + 小渡船/渔舟
   - public/sprites/coral_bay/：热带翡翠松石绿浅海（带水下彩珊瑚斑影！）+ 阳光金白沙滩 + 暖浅木栈桥 + 粉珊瑚/松石绿/暖金顶白灰泥采珠渔民屋 + 彩布珍珠摊 + 热带椰树 + 珊瑚花丛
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
TH_DIR = ROOT / "public" / "sprites" / "tidehaven"
OUT_CF = ROOT / "public" / "sprites" / "coast_ferry"
OUT_CB = ROOT / "public" / "sprites" / "coral_bay"
PREVIEW = ROOT / "scripts" / "_preview"

SEASIDE_SHEET = BRAIN / "seaside_town_spritesheet_ortho_1796392643903.jpg"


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


def extract_navy_bg(im: Image.Image, tol: float = 42.0) -> Image.Image:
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


def extract_seaside_pieces_to_modular() -> dict[str, Image.Image]:
    sh = Image.open(SEASIDE_SHEET).convert("RGBA")
    w, h = sh.size
    mx, my = w // 2, h // 2
    quads = {
        "ferry_lighthouse_cottage": ("reference_buildings", (0, 0, mx, my), 360),
        "coral_sea_shrine": ("reference_buildings", (mx, 0, w, my), 380),
        "fisherman_net_boat": ("special", (0, my, mx, h), 240),
        "coral_pearl_stall": ("special", (mx, my, w, h), 220),
    }
    mf_path = ROOT / "public" / "sprites" / "modular" / "manifest.json"
    mf = json.loads(mf_path.read_text(encoding="utf-8"))
    existing = {(it["style"], it["category"], it["name"]) for it in mf["items"]}
    res = {}
    for name, (cat, box, tw) in quads.items():
        piece = extract_navy_bg(sh.crop(box))
        if piece.width > tw:
            piece = resize_px(piece, tw, int(round(piece.height * tw / piece.width)))
        res[name] = piece
        piece.save(MED / cat / f"{name}.webp", "WEBP", quality=92)
        if ("medieval", cat, name) not in existing:
            mf["items"].append({
                "style": "medieval",
                "category": cat,
                "name": name,
                "path": f"sprites/modular/medieval/{cat}/{name}.webp",
            })
            existing.add(("medieval", cat, name))
    mf["total"] = len(mf["items"])
    mf_path.write_text(json.dumps(mf, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    # 额外从左下 fisherman_net_boat 下半部精准抠出纯净独立小渔舟 (rowboat) 供浅湾泊船使用！
    nb = res["fisherman_net_boat"]
    nw, nh = nb.size
    boat_crop = nb.crop((int(nw * 0.26), int(nh * 0.66), int(nw * 0.87), nh)).copy()
    # 清除左上角极少许可能挨边的鱼筐/木桩孤立像素（只保留最大连通块 = 小木舟主体！）
    ba = np.array(boat_crop)
    mask = ba[:, :, 3] > 20
    bh, bw = mask.shape
    lbl = np.zeros((bh, bw), dtype=np.int32)
    cur = 0
    best_lbl, best_cnt = 0, 0
    for y in range(bh):
        for x in range(bw):
            if mask[y, x] and lbl[y, x] == 0:
                cur += 1
                q = deque([(x, y)])
                lbl[y, x] = cur
                cnt = 0
                while q:
                    cx, cy = q.popleft()
                    cnt += 1
                    for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
                        if 0 <= nx < bw and 0 <= ny < bh and mask[ny, nx] and lbl[ny, nx] == 0:
                            lbl[ny, nx] = cur
                            q.append((nx, ny))
                if cnt > best_cnt:
                    best_cnt = cnt
                    best_lbl = cur
    ba[lbl != best_lbl, 3] = 0
    res["rowboat"] = trim_alpha(Image.fromarray(ba, "RGBA"), pad=2)
    return res


# ---------- 差异化调色函数 ----------
def tint_roof(im: Image.Image, mode: str) -> Image.Image:
    arr = np.array(im.convert("RGBA"), dtype=np.float32)
    r, g, b, a = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2], arr[:, :, 3]
    if mode == "moss_brown":  # 沿海渡口：长满海苔的暗褐绿老瓦
        m = (a > 10) & (r > b + 12) & (r > 58)
        nr, ng, nb = np.clip(r * 0.72 + 10, 0, 255), np.clip(r * 0.78 + 22, 0, 255), np.clip(b * 0.65 + 8, 0, 255)
    elif mode == "weathered_slate":  # 沿海渡口：风蚀铁灰冷石板瓦
        m = (a > 10) & (b > r + 2) & (b > 52)
        nr, ng, nb = np.clip(r * 0.92 + 6, 0, 255), np.clip(g * 0.96 + 8, 0, 255), np.clip(b * 0.90 + 6, 0, 255)
    elif mode == "rust_red":  # 沿海渡口：海风氧化旧铁锈红瓦
        m = (a > 10) & (r > b + 14) & (r > 62)
        nr, ng, nb = np.clip(r * 0.92, 0, 255), np.clip(g * 0.84, 0, 255), np.clip(b * 0.80, 0, 255)
    elif mode == "coral_pink":  # 珊瑚湾：明丽粉珊瑚瓦！
        m = (a > 10) & (r > b + 14) & (r > 62)
        nr, ng, nb = np.clip(r * 1.18 + 30, 0, 255), np.clip(g * 1.16 + 26, 0, 255), np.clip(b * 1.38 + 38, 0, 255)
    elif mode == "turquoise":  # 珊瑚湾：热带明快松石碧蓝瓦！
        m = (a > 10) & (b > r + 4) & (b > 55)
        nr, ng, nb = np.clip(r * 0.50 + 18, 0, 255), np.clip(b * 1.12 + 38, 0, 255), np.clip(b * 1.14 + 34, 0, 255)
    elif mode == "sun_gold":  # 珊瑚湾：热带阳光明黄贝壳瓦！
        m = (a > 10) & (r > b + 14) & (r > 62)
        nr, ng, nb = np.clip(r * 1.22 + 24, 0, 255), np.clip(g * 1.62 + 40, 0, 255), np.clip(b * 0.86 + 10, 0, 255)
    else:
        return im.copy()
    arr[:, :, 0] = np.where(m, nr, r)
    arr[:, :, 1] = np.where(m, ng, g)
    arr[:, :, 2] = np.where(m, nb, b)
    return Image.fromarray(arr.astype(np.uint8), "RGBA")


def tint_wall(im: Image.Image, style: str) -> Image.Image:
    arr = np.array(im.convert("RGBA"), dtype=np.float32)
    r, g, b, a = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2], arr[:, :, 3]
    if style == "moss_grey":  # 沿海渡口：粗粝湿润青灰海石墙
        m = a > 10
        arr[:, :, 0] = np.where(m, np.clip(r * 0.86, 0, 255), r)
        arr[:, :, 1] = np.where(m, np.clip(g * 0.90 + 4, 0, 255), g)
        arr[:, :, 2] = np.where(m, np.clip(b * 0.94 + 6, 0, 255), b)
    elif style == "coral_stucco":  # 珊瑚湾：暖亮阳光白贝壳灰泥墙
        sat = np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b)
        m = (a > 10) & (sat < 48) & (r > 58)
        arr[:, :, 0] = np.where(m, np.clip(r * 1.18 + 22, 0, 255), r)
        arr[:, :, 1] = np.where(m, np.clip(g * 1.14 + 18, 0, 255), g)
        arr[:, :, 2] = np.where(m, np.clip(b * 1.08 + 14, 0, 255), b)
    return Image.fromarray(arr.astype(np.uint8), "RGBA")


def assemble_folk_building(
    cols: int,
    roof_mode: str,
    wall_tint: str,
    base_wall: str,
    door_name: str,
    win_name: str,
    *,
    stories: int = 1,
    sign: Image.Image | None = None,
    awning_rgb: tuple[int, int, int] | None = None,
    left_prop: Image.Image | None = None,
    right_prop: Image.Image | None = None,
    flower_boxes: bool = True,
    chimney: bool = False,
) -> tuple[Image.Image, dict]:
    T = 64
    pad_x, pad_top, pad_bot = 34, (48 if stories >= 2 else 40), 20
    floor_h = int(T * 1.02)
    total_wall_h = floor_h * stories
    roof_h = int(T * 1.30)
    W, H = cols * T + pad_x * 2, pad_top + roof_h + total_wall_h + pad_bot
    canvas = Image.new("RGBA", (W, H), (0, 0, 0, 0))

    if roof_mode in ("weathered_slate", "turquoise"):
        rl = tint_roof(resize_px(load_med("roofs", "roof_base_07"), T, T), roof_mode)
        rm = tint_roof(resize_px(load_med("roofs", "roof_base_08"), T, T), roof_mode)
        rr = tint_roof(resize_px(load_med("roofs", "roof_base_09"), T, T), roof_mode)
        rg = tint_roof(load_med("roofs", "roof_base_13"), roof_mode)
    else:
        rl = tint_roof(resize_px(load_med("roofs", "roof_base_00"), T, T), roof_mode)
        rm = tint_roof(resize_px(load_med("roofs", "roof_base_01"), T, T), roof_mode)
        rr = tint_roof(resize_px(load_med("roofs", "roof_base_02"), T, T), roof_mode)
        rg = tint_roof(load_med("roofs", "roof_base_06"), roof_mode)

    if base_wall == "stone":
        ws = [tint_wall(resize_px(load_med("walls", f"wall_base_0{i}"), T, floor_h), wall_tint) for i in (4, 5, 6)]
    elif base_wall == "timber":
        ws = [tint_wall(resize_px(load_med("walls", f"wall_base_0{i}"), T, floor_h), wall_tint) for i in (0, 1, 2)]
    else:
        ws = [tint_wall(resize_px(load_med("walls", f"wall_base_0{i}"), T, floor_h), wall_tint) for i in (1, 4, 5)]

    wall_y_top = pad_top + roof_h - 12
    base_y = wall_y_top + total_wall_h

    shadow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle([pad_x - 8, base_y - 10, pad_x + cols * T + 8, base_y + 11], radius=9, fill=(22, 26, 30, 88))
    canvas.alpha_composite(shadow)

    for st in range(stories):
        fy = wall_y_top + st * floor_h
        for c in range(cols):
            canvas.alpha_composite(ws[1 if (c == 0 or c == cols - 1) else (c % 2) * 2], (pad_x + c * T, fy))

    d = ImageDraw.Draw(canvas)
    r_over = 8
    tile_w = int(round((cols * T + r_over * 2) / cols))
    for row in range(2):
        ry = pad_top + row * int(T * 0.56)
        for c in range(cols):
            src = rl if c == 0 else (rr if c == cols - 1 else rm)
            canvas.alpha_composite(resize_px(src, tile_w + 2, T), (pad_x - r_over + c * tile_w, ry))

    door_cx = pad_x + (cols * T) // 2
    gw = int(T * (1.80 if cols >= 3 else 1.46))
    gh = int(gw * rg.height / rg.width)
    canvas.alpha_composite(resize_px(rg, gw, gh), (door_cx - gw // 2, pad_top - 10))

    if chimney:
        ch = resize_px(load_med("signs_props", "prop_base_14"), 28, 44)
        canvas.alpha_composite(ch, (pad_x + cols * T - 38, pad_top - 18))

    win_im = resize_px(load_med("windows", win_name), 32, 42)
    ground_y = wall_y_top + (stories - 1) * floor_h
    for st in range(stories):
        fy = wall_y_top + st * floor_h
        for c in range(cols):
            cx = pad_x + c * T + T // 2
            if st == stories - 1 and abs(cx - door_cx) < int(T * 0.60):
                continue
            canvas.alpha_composite(win_im, (cx - 16, fy + 10))

    door_src = load_med("doors", door_name)
    dw = 46 if cols >= 3 else 42
    dh = min(int(dw * door_src.height / door_src.width), floor_h - 2)
    canvas.alpha_composite(resize_px(door_src, dw, dh), (door_cx - dw // 2, base_y - dh + 2))

    if awning_rgb is not None and cols >= 3:
        ax0, ay0, ax1, ay1 = pad_x + 4, ground_y + 2, pad_x + T + 4, ground_y + 22
        for k in range(5):
            sx0, sx1 = ax0 + (ax1 - ax0) * k / 5, ax0 + (ax1 - ax0) * (k + 1) / 5
            col = (*awning_rgb, 255) if k % 2 == 0 else (250, 246, 236, 255)
            d.rectangle([sx0, ay0, sx1, ay1], fill=col)
        d.rectangle([ax0, ay0, ax1, ay1], outline=(48, 36, 28, 255), width=2)

    if sign is not None:
        sh = 30
        sw = max(22, int(sh * sign.width / sign.height))
        canvas.alpha_composite(resize_px(sign, sw, sh), (door_cx - sw // 2, ground_y - 20))

    if flower_boxes:
        fb = resize_px(load_med("nature", "nat_base_00"), 32, 20)
        canvas.alpha_composite(fb, (pad_x + 8, base_y - 19))
        canvas.alpha_composite(fb, (pad_x + cols * T - 40, base_y - 19))

    if left_prop is not None:
        ph = min(42, left_prop.height)
        pw = int(ph * left_prop.width / left_prop.height)
        canvas.alpha_composite(resize_px(left_prop, pw, ph), (pad_x - pw // 2 + 6, base_y - ph + 4))
    if right_prop is not None:
        ph = min(42, right_prop.height)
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


def make_coral_bush(variant: int = 0) -> Image.Image:
    """珊瑚湾专属海岸彩珊瑚与热带花丛。"""
    im = Image.new("RGBA", (54, 46), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.ellipse([6, 32, 48, 44], fill=(24, 52, 54, 70))
    col_a = (242, 114, 134, 255) if variant == 0 else (76, 198, 192, 255)
    col_b = (255, 174, 186, 255) if variant == 0 else (156, 236, 228, 255)
    out = (64, 34, 42, 255) if variant == 0 else (26, 68, 72, 255)
    # 珊瑚枝丫
    branches = [(26, 36, 14, 16), (26, 36, 26, 10), (26, 36, 39, 17), (18, 26, 10, 22), (34, 26, 44, 23)]
    for x0, y0, x1, y1 in branches:
        d.line([(x0, y0), (x1, y1)], fill=out, width=9)
    for x0, y0, x1, y1 in branches:
        d.line([(x0, y0), (x1, y1)], fill=col_a, width=5)
        d.ellipse([x1 - 4, y1 - 4, x1 + 4, y1 + 4], fill=col_b, outline=out)
    # 几颗白珍珠点缀
    for px, py in ((20, 34), (30, 35)):
        d.ellipse([px - 3, py - 3, px + 3, py + 3], fill=(252, 248, 244, 255), outline=(120, 134, 148, 255))
    return trim_alpha(im, pad=2)


# ============================================================
# 1. 构建 沿海渡口（Coast Ferry）温带海风老渡口套件
# ============================================================
def build_coast_ferry_kit(pieces: dict[str, Image.Image]):
    bdir, tdir, pdir = OUT_CF / "buildings", OUT_CF / "tiles", OUT_CF / "props"
    for p in (bdir, tdir, pdir):
        p.mkdir(parents=True, exist_ok=True)
    T = 64

    def save_t(im, name):
        im.resize((T, T), Image.Resampling.LANCZOS).save(tdir / f"{name}.webp", "WEBP", quality=92)

    def shift(im, dr, dg, db):
        a = np.array(im.convert("RGBA"), dtype=np.int16)
        a[:, :, 0] = np.clip(a[:, :, 0] + dr, 0, 255)
        a[:, :, 1] = np.clip(a[:, :, 1] + dg, 0, 255)
        a[:, :, 2] = np.clip(a[:, :, 2] + db, 0, 255)
        return Image.fromarray(a.astype(np.uint8), "RGBA")

    # 温带灰青雾海（与潮汐港的深蓝、珊瑚湾的翡翠绿鲜明区分！）
    w = load_med("roads", "water_river")
    arr = np.array(w, dtype=np.float32)
    arr[:, :, 0] = np.clip(arr[:, :, 0] * 0.56 + 22, 0, 255)
    arr[:, :, 1] = np.clip(arr[:, :, 1] * 0.78 + 34, 0, 255)
    arr[:, :, 2] = np.clip(arr[:, :, 2] * 0.84 + 38, 0, 255)
    w0 = Image.fromarray(arr.astype(np.uint8), "RGBA")
    wd = ImageDraw.Draw(w0)
    for lx, ly in ((10, 18), (36, 40)):
        wd.arc([lx, ly, lx + 18, ly + 6], 180, 360, fill=(214, 228, 232, 115), width=2)
    save_t(w0, "water_0")
    save_t(Image.fromarray(np.roll(np.array(w0), 16, axis=1), "RGBA"), "water_1")
    save_t(Image.fromarray(np.roll(np.array(w0), 20, axis=0), "RGBA"), "water_2")

    # 焦油饱经海风的暗褐粗糙旧木栈桥
    plank = shift(load_med("floors", "floor_base_01").resize((T, T), Image.Resampling.LANCZOS), -24, -26, -24)
    for nm, side in (("pier_ns_l", "l"), ("pier_ns_r", "r"), ("pier_ns", "s"), ("pier_mid", "m")):
        im = plank.copy()
        d = ImageDraw.Draw(im)
        for y in range(0, T, 9):
            d.line([(0, y), (T - 1, y)], fill=(38, 26, 18, 220), width=1)
        if side in ("l", "s"):
            d.rectangle([0, 0, 6, T - 1], fill=(64, 46, 30, 255))
            d.ellipse([0, 26, 10, 36], fill=(98, 72, 48, 255), outline=(34, 22, 14, 255), width=2)
        if side in ("r", "s"):
            d.rectangle([T - 7, 0, T - 1, T - 1], fill=(64, 46, 30, 255))
            d.ellipse([T - 11, 26, T - 1, 36], fill=(98, 72, 48, 255), outline=(34, 22, 14, 255), width=2)
        save_t(im, nm)
    save_t(Image.open(tdir / "pier_ns_l.webp").rotate(-90), "pier_ew_t")
    save_t(Image.open(tdir / "pier_ns_r.webp").rotate(-90), "pier_ew_b")

    # 湿润青灰卵石渡口路 + 苔草坪 + 碎石潮汐卵石滩
    save_t(shift(load_med("roads", "road_base_01"), -8, -4, 4), "stone_0")
    save_t(shift(load_med("roads", "road_base_02"), -6, -2, 4), "stone_1")
    save_t(shift(load_med("roads", "road_ext_02"), -8, -4, 4), "stone_2")
    save_t(shift(load_med("floors", "floor_base_04"), -6, -2, 4), "plaza_0")
    save_t(shift(load_med("roads", "road_base_00"), -10, -6, 2), "alley_0")
    save_t(shift(load_med("roads", "road_base_01"), -12, -8, 0), "alley_1")
    save_t(shift(load_med("roads", "road_base_05"), -12, -4, -6), "grass_0")
    save_t(shift(load_med("roads", "road_base_06"), -14, -6, -4), "grass_1")
    save_t(shift(load_med("roads", "road_base_03"), -18, -14, -8), "sand_0")  # 灰褐碎石卵石滩
    save_t(shift(load_med("special", "rampart_wall"), -18, -14, -10), "seawall_0")

    # 道具（含 AI 晒网咸鱼木架！）
    trim_alpha(pieces["fisherman_net_boat"], pad=2).save(pdir / "net_rack.webp", "WEBP", quality=92)
    load_med("nature", "nat_base_08").save(pdir / "pine_0.webp", "WEBP", quality=92)
    load_med("nature", "nat_base_07").save(pdir / "pine_1.webp", "WEBP", quality=92)
    load_med("nature", "nat_base_03").save(pdir / "bush_moss.webp", "WEBP", quality=92)
    Image.open(ROOT / "public" / "sprites" / "soriel" / "props" / "stall_0.webp").save(pdir / "stall_fish.webp", "WEBP", quality=92)
    load_elf("furniture", "furn_12").save(pdir / "barrel_salt.webp", "WEBP", quality=92)
    load_med("nature", "nat_ext_13").save(pdir / "crate_fish.webp", "WEBP", quality=92)
    load_med("nature", "nat_ext_15").save(pdir / "cart_fish.webp", "WEBP", quality=92)
    load_med("special", "spec_ext_06").save(pdir / "board_ferry.webp", "WEBP", quality=92)
    load_med("special", "fountain_stone").save(pdir / "well_ferry.webp", "WEBP", quality=92)

    # 建筑 + 小渡船与渔舟
    anchors = {}
    built = []

    def reg(k, im, anc):
        im.save(bdir / f"{k}.webp", "WEBP", quality=92)
        anchors[k] = anc
        built.append((k, im, anc))

    # AI 渡口海苔老灯塔守塔石屋（门位于右下石屋中偏右 x=0.61）
    lh = pieces["ferry_lighthouse_cottage"]
    reg("bldg_cf_lighthouse", lh, {"doorAnchorX": 0.62, "doorAnchorY": 0.94, "width": lh.width, "height": lh.height})

    # 接地气的沿海渡口小船与渡船（不放大型三桅战舰！）
    rb = pieces["rowboat"]
    reg("ship_cf_rowboat_r", rb, {"doorAnchorX": 0.50, "doorAnchorY": 0.85, "width": rb.width, "height": rb.height})
    reg("ship_cf_rowboat_l", rb.transpose(Image.Transpose.FLIP_LEFT_RIGHT), {"doorAnchorX": 0.50, "doorAnchorY": 0.85, "width": rb.width, "height": rb.height})
    sloop = Image.open(TH_DIR / "buildings" / "ship_sloop_r.webp").convert("RGBA")
    reg("ship_cf_sloop_r", sloop, {"doorAnchorX": 0.50, "doorAnchorY": 0.88, "width": sloop.width, "height": sloop.height})
    reg("ship_cf_sloop_l", sloop.transpose(Image.Transpose.FLIP_LEFT_RIGHT), {"doorAnchorX": 0.50, "doorAnchorY": 0.88, "width": sloop.width, "height": sloop.height})
    brig = Image.open(TH_DIR / "buildings" / "ship_brig_r.webp").convert("RGBA")
    reg("ship_cf_ferry_boat", brig, {"doorAnchorX": 0.50, "doorAnchorY": 0.90, "width": brig.width, "height": brig.height})

    mug = load_med("signs_props", "prop_base_00")
    anv = load_med("signs_props", "prop_base_01")
    bag = load_med("signs_props", "prop_base_03")
    barrels = load_elf("furniture", "furn_12")
    crates = load_med("nature", "nat_ext_13")

    specs = [
        ("bldg_cf_tavern", 4, "moss_brown", "moss_grey", "timber", "door_base_02", "win_base_01", 1, mug, (132, 68, 52), barrels, barrels, True),
        ("bldg_cf_inn", 4, "weathered_slate", "moss_grey", "mixed", "door_base_01", "win_base_01", 2, None, (72, 102, 128), crates, barrels, True),
        ("bldg_cf_guild", 4, "weathered_slate", "moss_grey", "stone", "door_base_02", "win_base_01", 2, None, None, crates, load_med("special", "spec_ext_06"), True),
        ("bldg_cf_smithy", 3, "rust_red", "moss_grey", "stone", "door_base_00", "win_base_00", 1, anv, None, crates, barrels, True),
        ("bldg_cf_shop", 3, "moss_brown", "moss_grey", "timber", "door_base_02", "win_base_02", 1, bag, (92, 114, 78), crates, crates, False),
        ("bldg_cf_tailor", 3, "rust_red", "moss_grey", "timber", "door_base_03", "win_base_02", 1, None, (148, 76, 62), None, None, False),
        ("bldg_cf_tattoo", 3, "weathered_slate", "moss_grey", "timber", "door_base_03", "win_base_00", 1, None, None, barrels, None, False),
        ("bldg_cf_chapel", 4, "weathered_slate", "moss_grey", "stone", "door_base_01", "win_base_03", 2, None, None, None, None, False),
        ("bldg_cf_brothel", 4, "rust_red", "moss_grey", "mixed", "door_base_03", "win_base_01", 2, None, (152, 62, 74), None, None, True),
        ("bldg_cf_informant", 3, "moss_brown", "moss_grey", "stone", "door_base_00", "win_base_03", 1, None, None, barrels, crates, False),
        # 渔民晒网屋、水手石基宅与待售屋
        ("bldg_cf_house_moss_2", 2, "moss_brown", "moss_grey", "timber", "door_base_00", "win_base_01", 1, None, None, barrels, None, True),
        ("bldg_cf_house_slate_2", 2, "weathered_slate", "moss_grey", "stone", "door_base_01", "win_base_02", 1, None, None, None, crates, False),
        ("bldg_cf_house_rust_2", 2, "rust_red", "moss_grey", "timber", "door_base_00", "win_base_01", 1, None, None, None, None, True),
        ("bldg_cf_house_moss_3", 3, "moss_brown", "moss_grey", "mixed", "door_base_01", "win_base_02", 1, None, None, barrels, crates, True),
        ("bldg_cf_house_slate_3", 3, "weathered_slate", "moss_grey", "stone", "door_base_02", "win_base_01", 1, None, (72, 102, 128), None, None, True),
        ("bldg_cf_lot_house", 3, "moss_brown", "moss_grey", "stone", "door_base_02", "win_base_02", 2, None, (92, 114, 78), barrels, None, True),
    ]
    for k, cols, rm, wt, bw, dn, wn, st, sg, awn, lp, rp, ch in specs:
        im, anc = assemble_folk_building(cols, rm, wt, bw, dn, wn, stories=st, sign=sg, awning_rgb=awn, left_prop=lp, right_prop=rp, chimney=ch)
        reg(k, im, anc)

    (OUT_CF / "anchors.json").write_text(json.dumps(anchors, indent=2, ensure_ascii=False), encoding="utf-8")
    render_audit(built, tdir, pdir, ("water_0", "pier_ns_l", "stone_0", "grass_0", "sand_0"), ("net_rack", "pine_0", "stall_fish", "cart_fish"), PREVIEW / "coast_ferry_kit_audit.png", (214, 224, 224, 255))
    print(f"Built Coast Ferry kit: {len(built)} sprites")


# ============================================================
# 2. 构建 珊瑚湾镇（Coral Bay）热带翡翠浅海珊瑚渔镇套件
# ============================================================
def build_coral_bay_kit(pieces: dict[str, Image.Image]):
    bdir, tdir, pdir = OUT_CB / "buildings", OUT_CB / "tiles", OUT_CB / "props"
    for p in (bdir, tdir, pdir):
        p.mkdir(parents=True, exist_ok=True)
    T = 64

    def save_t(im, name):
        im.resize((T, T), Image.Resampling.LANCZOS).save(tdir / f"{name}.webp", "WEBP", quality=92)

    def shift(im, dr, dg, db):
        a = np.array(im.convert("RGBA"), dtype=np.int16)
        a[:, :, 0] = np.clip(a[:, :, 0] + dr, 0, 255)
        a[:, :, 1] = np.clip(a[:, :, 1] + dg, 0, 255)
        a[:, :, 2] = np.clip(a[:, :, 2] + db, 0, 255)
        return Image.fromarray(a.astype(np.uint8), "RGBA")

    # ★ 热带清澈翡翠松石绿浅海 + 水下彩珊瑚斑影（100% 呼应 coral_bay.webp 画卷！）★
    w = load_med("roads", "water_river")
    arr = np.array(w, dtype=np.float32)
    arr[:, :, 0] = np.clip(arr[:, :, 0] * 0.36 + 18, 0, 255)
    arr[:, :, 1] = np.clip(arr[:, :, 1] * 1.18 + 52, 0, 255)
    arr[:, :, 2] = np.clip(arr[:, :, 2] * 1.06 + 44, 0, 255)
    w0 = Image.fromarray(arr.astype(np.uint8), "RGBA")
    wd = ImageDraw.Draw(w0)
    # 浅海透光涟漪
    for lx, ly in ((8, 16), (34, 38), (18, 52)):
        wd.arc([lx, ly, lx + 18, ly + 7], 180, 360, fill=(214, 254, 248, 128), width=2)
    # 带水下粉珊瑚与翡翠礁斑的浅海水砖 (water_1 / water_2)！
    w1 = w0.copy()
    d1 = ImageDraw.Draw(w1)
    d1.ellipse([14, 18, 44, 44], fill=(42, 168, 148, 110))
    d1.ellipse([20, 24, 34, 36], fill=(224, 128, 142, 95))  # 水下隐约粉珊瑚！
    w2 = w0.copy()
    d2 = ImageDraw.Draw(w2)
    d2.ellipse([18, 14, 48, 42], fill=(56, 182, 142, 105))
    d2.ellipse([26, 22, 38, 34], fill=(238, 198, 112, 90))  # 水下浅金礁斑！
    save_t(w0, "water_0")
    save_t(w1, "water_1")
    save_t(w2, "water_2")

    # 温暖阳光浅原木热带栈桥
    plank = shift(load_med("floors", "floor_base_00").resize((T, T), Image.Resampling.LANCZOS), 22, 16, 4)
    for nm, side in (("pier_ns_l", "l"), ("pier_ns_r", "r"), ("pier_ns", "s"), ("pier_mid", "m")):
        im = plank.copy()
        d = ImageDraw.Draw(im)
        for y in range(0, T, 10):
            d.line([(0, y), (T - 1, y)], fill=(122, 86, 48, 210), width=1)
        if side in ("l", "s"):
            d.rectangle([0, 0, 6, T - 1], fill=(154, 112, 64, 255))
            d.ellipse([0, 26, 10, 36], fill=(198, 156, 98, 255), outline=(88, 58, 28, 255), width=2)
        if side in ("r", "s"):
            d.rectangle([T - 7, 0, T - 1, T - 1], fill=(154, 112, 64, 255))
            d.ellipse([T - 11, 26, T - 1, 36], fill=(198, 156, 98, 255), outline=(88, 58, 28, 255), width=2)
        save_t(im, nm)
    save_t(Image.open(tdir / "pier_ns_l.webp").rotate(-90), "pier_ew_t")
    save_t(Image.open(tdir / "pier_ns_r.webp").rotate(-90), "pier_ew_b")

    # 阳光细软金白沙滩 + 暖白贝壳石道 + 热带亮绿草坪
    save_t(shift(load_med("roads", "road_base_03"), 28, 24, 12), "sand_0")
    save_t(shift(load_med("roads", "road_base_04"), 24, 20, 10), "sand_1")
    save_t(shift(load_med("floors", "floor_base_06"), 18, 16, 12), "stone_0")
    save_t(shift(load_med("floors", "floor_base_06"), 22, 14, 14), "stone_1")
    save_t(shift(load_med("floors", "floor_base_05"), 18, 16, 12), "plaza_0")
    save_t(shift(load_elf("floors", "floor_05"), 14, 10, 8), "plaza_1")
    save_t(shift(load_med("roads", "road_base_01"), 16, 14, 8), "alley_0")
    save_t(shift(load_med("roads", "road_base_02"), 16, 12, 8), "alley_1")
    save_t(shift(load_med("roads", "road_base_05"), 6, 14, 4), "grass_0")
    save_t(shift(load_med("roads", "road_base_06"), 10, 16, 4), "grass_1")

    # 道具（含 AI 彩布珍珠海鲜果摊 + 珊瑚丛 + 椰子树！）
    trim_alpha(pieces["coral_pearl_stall"], pad=2).save(pdir / "pearl_stall.webp", "WEBP", quality=92)
    Image.open(TH_DIR / "props" / "palm_0.webp").save(pdir / "palm_0.webp", "WEBP", quality=92)
    Image.open(TH_DIR / "props" / "palm_1.webp").save(pdir / "palm_1.webp", "WEBP", quality=92)
    make_coral_bush(0).save(pdir / "coral_bush_0.webp", "WEBP", quality=92)
    make_coral_bush(1).save(pdir / "coral_bush_1.webp", "WEBP", quality=92)
    load_elf("furniture", "furn_12").save(pdir / "barrel_coral.webp", "WEBP", quality=92)
    load_med("nature", "nat_ext_13").save(pdir / "crate_pearl.webp", "WEBP", quality=92)
    load_med("special", "fountain_stone").save(pdir / "fountain_coral.webp", "WEBP", quality=92)
    load_med("special", "spec_ext_06").save(pdir / "board_coral.webp", "WEBP", quality=92)

    anchors = {}
    built = []

    def reg(k, im, anc):
        im.save(bdir / f"{k}.webp", "WEBP", quality=92)
        anchors[k] = anc
        built.append((k, im, anc))

    # AI 金顶白石海灵祠（正南拱门居中！）
    shrine = pieces["coral_sea_shrine"]
    reg("bldg_cb_shrine", shrine, {"doorAnchorX": 0.50, "doorAnchorY": 0.94, "width": shrine.width, "height": shrine.height})

    # 轻巧采珠小帆船与渔舟
    rb = pieces["rowboat"]
    reg("ship_cb_rowboat_r", rb, {"doorAnchorX": 0.50, "doorAnchorY": 0.85, "width": rb.width, "height": rb.height})
    reg("ship_cb_rowboat_l", rb.transpose(Image.Transpose.FLIP_LEFT_RIGHT), {"doorAnchorX": 0.50, "doorAnchorY": 0.85, "width": rb.width, "height": rb.height})
    sloop = Image.open(TH_DIR / "buildings" / "ship_sloop_r.webp").convert("RGBA")
    reg("ship_cb_sloop_r", sloop, {"doorAnchorX": 0.50, "doorAnchorY": 0.88, "width": sloop.width, "height": sloop.height})
    reg("ship_cb_sloop_l", sloop.transpose(Image.Transpose.FLIP_LEFT_RIGHT), {"doorAnchorX": 0.50, "doorAnchorY": 0.88, "width": sloop.width, "height": sloop.height})

    mug = load_med("signs_props", "prop_base_00")
    anv = load_med("signs_props", "prop_base_01")
    bag = load_med("signs_props", "prop_base_03")
    barrels = load_elf("furniture", "furn_12")
    crates = load_med("nature", "nat_ext_13")
    cbush = make_coral_bush(0)

    specs = [
        ("bldg_cb_tavern", 4, "coral_pink", "coral_stucco", "mixed", "door_base_02", "win_base_01", 1, mug, (232, 108, 126), barrels, cbush, False),
        ("bldg_cb_inn", 4, "turquoise", "coral_stucco", "stone", "door_base_01", "win_base_02", 2, None, (58, 186, 178), cbush, barrels, False),
        ("bldg_cb_guild", 4, "sun_gold", "coral_stucco", "stone", "door_base_02", "win_base_01", 2, None, (58, 186, 178), crates, load_med("special", "spec_ext_06"), False),
        ("bldg_cb_shop", 3, "sun_gold", "coral_stucco", "mixed", "door_base_02", "win_base_02", 1, bag, (232, 108, 126), crates, cbush, False),
        ("bldg_cb_smithy", 3, "turquoise", "coral_stucco", "stone", "door_base_00", "win_base_00", 1, anv, None, crates, barrels, False),
        ("bldg_cb_tailor", 3, "coral_pink", "coral_stucco", "stone", "door_base_03", "win_base_02", 1, None, (236, 114, 138), cbush, cbush, False),
        ("bldg_cb_brothel", 4, "coral_pink", "coral_stucco", "stone", "door_base_03", "win_base_01", 2, None, (236, 114, 138), cbush, cbush, False),
        ("bldg_cb_informant", 3, "turquoise", "coral_stucco", "mixed", "door_base_00", "win_base_03", 1, None, None, barrels, crates, False),
        # 粉珊瑚/松石绿/明黄采珠渔民屋与待售屋
        ("bldg_cb_house_pink_2", 2, "coral_pink", "coral_stucco", "stone", "door_base_01", "win_base_02", 1, None, None, cbush, None, False),
        ("bldg_cb_house_turq_2", 2, "turquoise", "coral_stucco", "stone", "door_base_00", "win_base_03", 1, None, None, None, cbush, False),
        ("bldg_cb_house_gold_2", 2, "sun_gold", "coral_stucco", "mixed", "door_base_01", "win_base_02", 1, None, None, None, None, False),
        ("bldg_cb_house_pink_3", 3, "coral_pink", "coral_stucco", "stone", "door_base_02", "win_base_02", 1, None, (232, 108, 126), cbush, None, False),
        ("bldg_cb_house_turq_3", 3, "turquoise", "coral_stucco", "stone", "door_base_01", "win_base_02", 1, None, (58, 186, 178), None, barrels, False),
        ("bldg_cb_manor", 4, "sun_gold", "coral_stucco", "stone", "door_base_02", "win_base_02", 2, None, (232, 108, 126), cbush, cbush, False),
        ("bldg_cb_lot_house", 3, "coral_pink", "coral_stucco", "stone", "door_base_02", "win_base_02", 2, None, (58, 186, 178), cbush, None, False),
    ]
    for k, cols, rm, wt, bw, dn, wn, st, sg, awn, lp, rp, ch in specs:
        im, anc = assemble_folk_building(cols, rm, wt, bw, dn, wn, stories=st, sign=sg, awning_rgb=awn, left_prop=lp, right_prop=rp, chimney=ch)
        reg(k, im, anc)

    (OUT_CB / "anchors.json").write_text(json.dumps(anchors, indent=2, ensure_ascii=False), encoding="utf-8")
    render_audit(built, tdir, pdir, ("water_0", "water_1", "sand_0", "pier_ns_l", "stone_0"), ("pearl_stall", "palm_0", "coral_bush_0", "coral_bush_1"), PREVIEW / "coral_bay_kit_audit.png", (236, 246, 242, 255))
    print(f"Built Coral Bay kit: {len(built)} sprites")


def render_audit(built, tdir, pdir, tnames, pnames, out_path, bg_col):
    cols_n, cw, ch = 5, 290, 200
    rows_n = (len(built) + cols_n - 1) // cols_n
    im = Image.new("RGBA", (cols_n * cw + 40, rows_n * ch + 180), bg_col)
    d = ImageDraw.Draw(im)
    for idx, (k, sp, anc) in enumerate(built):
        r, c = divmod(idx, cols_n)
        cx, cy = 20 + c * cw, 20 + r * ch
        d.rectangle([cx + 4, cy + 4, cx + cw - 6, cy + ch - 6], fill=(46, 102, 118, 255) if k.startswith("ship_") else (244, 240, 232, 255), outline=(140, 152, 158, 255))
        sc = min((cw - 24) / sp.width, (ch - 36) / sp.height, 1.0)
        nw, nh = max(1, int(sp.width * sc)), max(1, int(sp.height * sc))
        px, py = cx + (cw - nw) // 2, cy + ch - 12 - nh
        im.alpha_composite(resize_px(sp, nw, nh), (px, py))
        ax, ay = px + int(nw * anc["doorAnchorX"]), py + int(nh * anc["doorAnchorY"])
        d.line([(ax - 6, ay), (ax + 6, ay)], fill=(230, 36, 36, 255), width=2)
        d.line([(ax, ay - 6), (ax, ay + 6)], fill=(230, 36, 36, 255), width=2)
        d.text((cx + 10, cy + 8), k, fill=(240, 248, 252, 255) if k.startswith("ship_") else (36, 44, 48, 255))
    py0 = rows_n * ch + 22
    tx = 24
    for tn in tnames:
        im.alpha_composite(Image.open(tdir / f"{tn}.webp").convert("RGBA"), (tx, py0))
        d.text((tx, py0 + 68), tn[:10], fill=(36, 44, 48, 255))
        tx += 76
    px = tx + 24
    for pn in pnames:
        pim = Image.open(pdir / f"{pn}.webp").convert("RGBA")
        sc = min(92 / pim.width, 96 / pim.height, 1.0)
        dp = resize_px(pim, max(1, int(pim.width * sc)), max(1, int(pim.height * sc)))
        im.alpha_composite(dp, (px, py0 + 96 - dp.height))
        d.text((px, py0 + 100), pn[:12], fill=(36, 44, 48, 255))
        px += max(dp.width, 84) + 14
    im.save(out_path)


def main():
    PREVIEW.mkdir(parents=True, exist_ok=True)
    pieces = extract_seaside_pieces_to_modular()
    build_coast_ferry_kit(pieces)
    build_coral_bay_kit(pieces)


if __name__ == "__main__":
    main()

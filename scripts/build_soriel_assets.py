"""
索里耶尔王都（Soriel）模块化像素素材提取、建筑拼装与城镇资产打包器。
1. 从最新生成的 4 张同画风像素图集中，使用「四边外部 BFS 泛洪」无损抠出 10 件王都缺失建筑与城防组件，
   同步归档进 public/sprites/modular/medieval/ 并更新 manifest.json。
2. 基于 public/sprites/modular/medieval/ 的独立散件，程序化拼装 8 款风格迥异的王都民宅/双层商宅/修院宅邸，
   连同贵族庄园豪宅与全部 15 栋商业/教廷/公共设施建筑，统一导出至 public/sprites/soriel/buildings/。
3. 导出王都专属高清地砖（白石大道、日轮广场、圣河、双向双车道无缝石桥、汉白玉垛口城墙）与路边景物，
   生成精确门锚文件 public/sprites/soriel/anchors.json，并渲染可视化审计图 scripts/_preview/soriel_kit_audit.png。
"""
import json
import math
import os
from collections import deque
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(r"C:\Users\ASUS\Desktop\埃隆迪亚大陆\source")
BRAIN = Path(r"C:\Users\ASUS\.dsh\agy-accounts\acc_1795834794090_w1xev\.gemini\antigravity-cli\brain\65f7be47-b359-4737-bf59-27f1b9d06f3d")
MOD = ROOT / "public" / "sprites" / "modular" / "medieval"
OUT = ROOT / "public" / "sprites" / "soriel"
PREVIEW = ROOT / "scripts" / "_preview"

GEN_SHEETS = {
    "batch1": BRAIN / "capital_magic_jeweler_spritesheet_front_1796382906173.jpg",
    "batch2": BRAIN / "medieval_workshops_spritesheet_1796382884725.png",
    "batch3": BRAIN / "capital_landmarks_spritesheet_1796382914176.png",
    "batch4": BRAIN / "medieval_city_bathhouse_rampart_spritesheet_ortho_1796382947452.jpg",
}


def load_mod(cat: str, name: str) -> Image.Image:
    return Image.open(MOD / cat / f"{name}.webp").convert("RGBA")


def resize_px(im: Image.Image, w: int, h: int) -> Image.Image:
    return im.resize((w, h), Image.Resampling.LANCZOS)


def trim_alpha(im: Image.Image, pad: int = 2) -> Image.Image:
    bbox = im.getbbox()
    if not bbox:
        return im
    x0, y0, x1, y1 = bbox
    w, h = im.size
    return im.crop((max(0, x0 - pad), max(0, y0 - pad), min(w, x1 + pad), min(h, y1 + pad)))


def extract_navy_bg_piece(im: Image.Image, tol: float = 44.0) -> Image.Image:
    """
    从平涂深藏青背景（约 #1e2230）中，仅从画布四边发起外部 BFS 泛洪去背。
    绝不伤及建筑内部白石墙、蓝瓦屋顶或暖灯窗；并对贴边 1px 蓝灰抗锯齿做温和去边。
    """
    rgba = im.convert("RGBA")
    arr = np.array(rgba, dtype=np.int16)
    h, w, _ = arr.shape
    # 取四周边角中位数作为精确背景色
    border_px = np.concatenate([
        arr[0, :, :3], arr[h - 1, :, :3], arr[:, 0, :3], arr[:, w - 1, :3]
    ], axis=0)
    bg = np.median(border_px, axis=0)

    diff = arr[:, :, :3] - bg[None, None, :]
    dist = np.sqrt(np.sum(diff * diff, axis=2))
    # 深藏青背景特征：接近 bg 色，且蓝色分量 >= 红色分量
    is_bg_cand = (dist <= tol) & (arr[:, :, 2] >= arr[:, :, 0] - 4)

    vis = np.zeros((h, w), dtype=bool)
    q = deque()
    for x in range(w):
        if is_bg_cand[0, x]:
            vis[0, x] = True; q.append((x, 0))
        if is_bg_cand[h - 1, x]:
            vis[h - 1, x] = True; q.append((x, h - 1))
    for y in range(h):
        if is_bg_cand[y, 0] and not vis[y, 0]:
            vis[y, 0] = True; q.append((0, y))
        if is_bg_cand[y, w - 1] and not vis[y, w - 1]:
            vis[y, w - 1] = True; q.append((w - 1, y))

    while q:
        cx, cy = q.popleft()
        for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
            if 0 <= nx < w and 0 <= ny < h and not vis[ny, nx] and is_bg_cand[ny, nx]:
                vis[ny, nx] = True
                q.append((nx, ny))

    out = arr.copy()
    out[vis, 3] = 0

    # 温和清理外轮廓紧邻 1px 的蓝灰 JPEG 抗锯齿杂边
    soft_bg = (dist <= tol + 24.0) & (arr[:, :, 2] > arr[:, :, 0] + 6) & (~vis)
    padded_vis = np.pad(vis, 1, mode="constant", constant_values=True)
    adj_bg = (
        padded_vis[:-2, 1:-1] | padded_vis[2:, 1:-1] |
        padded_vis[1:-1, :-2] | padded_vis[1:-1, 2:]
    )
    halo = soft_bg & adj_bg
    out[halo, 3] = 0

    res = Image.fromarray(out.astype(np.uint8), "RGBA")
    return trim_alpha(res, pad=2)


def tint_roof_gold(im: Image.Image) -> Image.Image:
    """将经典红瓦像素散件精准调色为 3D 大世界同款温暖金黄/琥珀瓦片，保留深棕描边与瓦片明暗细节。"""
    arr = np.array(im.convert("RGBA"), dtype=np.float32)
    r, g, b, a = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2], arr[:, :, 3]
    # 仅对偏红/暖橘的瓦片像素调金黄，保留深色描边与木梁
    is_red_tile = (a > 0) & (r > b + 16) & (r > 78)
    nr = np.clip(r * 1.16 + 18, 0, 255)
    ng = np.clip(g * 1.48 + 34, 0, 255)
    nb = np.clip(b * 0.78 + 4, 0, 255)
    arr[:, :, 0] = np.where(is_red_tile, nr, r)
    arr[:, :, 1] = np.where(is_red_tile, ng, g)
    arr[:, :, 2] = np.where(is_red_tile, nb, b)
    return Image.fromarray(arr.astype(np.uint8), "RGBA")


def extract_new_soriel_modular_pieces():
    """把 4 批新生成的王都像素素材精准抠图并收入 public/sprites/modular/medieval/（已存在则秒跳过）。"""
    specs = [
        # (sheet_key, frac_box (x0,y0,x1,y1), mod_cat, name)
        ("batch1", (0.02, 0.02, 0.49, 0.96), "reference_buildings", "magic"),
        ("batch1", (0.51, 0.02, 0.98, 0.96), "reference_buildings", "jeweler"),
        ("batch2", (0.02, 0.02, 0.50, 0.96), "reference_buildings", "carver"),
        ("batch2", (0.52, 0.02, 0.98, 0.96), "reference_buildings", "tattoo"),
        ("batch3", (0.02, 0.01, 0.49, 0.98), "reference_buildings", "grand_cathedral"),
        ("batch3", (0.51, 0.05, 0.98, 0.98), "reference_buildings", "noble_villa"),
        ("batch4", (0.01, 0.05, 0.305, 0.92), "reference_buildings", "bathhouse"),
        ("batch4", (0.305, 0.25, 0.535, 0.90), "special", "rampart_wall"),
        ("batch4", (0.535, 0.12, 0.680, 0.90), "special", "rampart_tower"),
        ("batch4", (0.680, 0.10, 0.990, 0.90), "special", "city_gate"),
    ]
    extracted = []
    for skey, (fx0, fy0, fx1, fy1), cat, name in specs:
        dst_dir = MOD / cat
        dst_dir.mkdir(parents=True, exist_ok=True)
        dst = dst_dir / f"{name}.webp"
        if dst.exists():
            im_ex = Image.open(dst)
            extracted.append((cat, name, im_ex.size))
            continue
        src = Image.open(GEN_SHEETS[skey]).convert("RGBA")
        w, h = src.size
        crop = src.crop((int(w * fx0), int(h * fy0), int(w * fx1), int(h * fy1)))
        piece = extract_navy_bg_piece(crop)
        piece.save(dst, "WEBP", quality=93, method=6)
        extracted.append((cat, name, piece.size))
        print(f"  [modular+] medieval/{cat}/{name}.webp -> {piece.size}")

    # 同步更新 manifest.json
    mf_path = ROOT / "public" / "sprites" / "modular" / "manifest.json"
    mf = json.loads(mf_path.read_text(encoding="utf-8"))
    existing = {(it["style"], it["category"], it["name"]) for it in mf["items"]}
    for cat, name, (pw, ph) in extracted:
        key = ("medieval", cat, name)
        rel = f"sprites/modular/medieval/{cat}/{name}.webp"
        if key not in existing:
            mf["items"].append({
                "style": "medieval",
                "category": cat,
                "name": name,
                "path": rel,
                "w": pw,
                "h": ph,
            })
        else:
            for it in mf["items"]:
                if (it["style"], it["category"], it["name"]) == key:
                    it["w"], it["h"], it["path"] = pw, ph, rel
    mf["total"] = len(mf["items"])
    mf_path.write_text(json.dumps(mf, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Updated modular manifest.json -> total={mf['total']}")


def isolate_ref_building(name: str, crop_box_frac=None, strip_lawn_frame=True) -> Image.Image:
    """复用河谷镇成熟的参考图剥边算法：干净剥离示例图外围展台草地与石板框，保留紧凑建筑主体。"""
    im = load_mod("reference_buildings", name)
    w, h = im.size
    if crop_box_frac:
        fx0, fy0, fx1, fy1 = crop_box_frac
        im = im.crop((int(w * fx0), int(h * fy0), int(w * fx1), int(h * fy1)))
    if strip_lawn_frame:
        arr = np.array(im, dtype=np.int16)
        hh, ww, _ = arr.shape
        r, g, b, a = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2], arr[:, :, 3]
        is_grass = (a > 0) & (g > r + 14) & (g > b + 18) & (g > 115) & (r < 175)
        sat = np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b)
        bright = (r + g + b) // 3
        is_cobble_rim = (a > 0) & (bright > 148) & (sat < 26)
        cand = (a == 0) | is_grass | is_cobble_rim

        vis = np.zeros((hh, ww), dtype=bool)
        q = deque()
        for x in range(ww):
            if cand[0, x]: vis[0, x] = True; q.append((x, 0))
            if cand[hh - 1, x]: vis[hh - 1, x] = True; q.append((x, hh - 1))
        for y in range(hh):
            if cand[y, 0] and not vis[y, 0]: vis[y, 0] = True; q.append((0, y))
            if cand[y, ww - 1] and not vis[y, ww - 1]: vis[y, ww - 1] = True; q.append((ww - 1, y))
        while q:
            cx, cy = q.popleft()
            for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
                if 0 <= nx < ww and 0 <= ny < hh and not vis[ny, nx] and cand[ny, nx]:
                    vis[ny, nx] = True
                    q.append((nx, ny))
        arr[vis, 3] = 0
        im = Image.fromarray(arr.astype(np.uint8), "RGBA")
    return trim_alpha(im, pad=2)


def assemble_modular_house(
    cols: int,
    roof_color: str,
    wall_style: str,
    door_name: str,
    win_left: str,
    win_right: str,
    *,
    stories: int = 1,
    chimney: bool = True,
    left_prop: tuple | None = None,
    right_prop: tuple | None = None,
    flower_left: bool = False,
    flower_right: bool = False,
    awning: bool = False,
    banner: tuple | None = None,
    sign: tuple | None = None,
) -> tuple[Image.Image, dict]:
    """
    升级版王都模块化像素建筑拼装引擎：
    支持单层民宅（stories=1）与双层王都联排商宅/修院大宅（stories=2），
    全程使用 public/sprites/modular/medieval/ 独立散件像素对齐拼装，返回图像与精确门锚。
    """
    T = 64
    pad_x = 42
    pad_top = 48
    pad_bot = 24
    floor_h = int(T * 1.06)
    total_wall_h = floor_h * stories
    roof_h = int(T * 1.46)

    W = cols * T + pad_x * 2
    H = pad_top + roof_h + total_wall_h + pad_bot
    canvas = Image.new("RGBA", (W, H), (0, 0, 0, 0))

    if roof_color == "red":
        r_mid = resize_px(load_mod("roofs", "roof_base_01"), T, T)
        r_left = resize_px(load_mod("roofs", "roof_base_00"), T, T)
        r_right = resize_px(load_mod("roofs", "roof_base_02"), T, T)
        r_gable = load_mod("roofs", "roof_base_06")
    elif roof_color == "gold":
        r_mid = tint_roof_gold(resize_px(load_mod("roofs", "roof_base_01"), T, T))
        r_left = tint_roof_gold(resize_px(load_mod("roofs", "roof_base_00"), T, T))
        r_right = tint_roof_gold(resize_px(load_mod("roofs", "roof_base_02"), T, T))
        r_gable = tint_roof_gold(load_mod("roofs", "roof_base_06"))
    elif roof_color == "blue":
        r_mid = resize_px(load_mod("roofs", "roof_base_08"), T, T)
        r_left = resize_px(load_mod("roofs", "roof_base_07"), T, T)
        r_right = resize_px(load_mod("roofs", "roof_base_09"), T, T)
        r_gable = load_mod("roofs", "roof_base_13")
    else:  # purple
        r_mid = resize_px(load_mod("roofs", "roof_ext_15"), T, T)
        r_left = resize_px(load_mod("roofs", "roof_ext_14"), T, T)
        r_right = resize_px(load_mod("roofs", "roof_ext_16"), T, T)
        r_gable = load_mod("roofs", "roof_ext_20")

    def wall_set(style: str):
        if style == "timber":
            return (
                resize_px(load_mod("walls", "wall_base_00"), T, floor_h),
                resize_px(load_mod("walls", "wall_base_01"), T, floor_h),
                resize_px(load_mod("walls", "wall_base_02"), T, floor_h),
            )
        if style == "stone":
            return (
                resize_px(load_mod("walls", "wall_base_04"), T, floor_h),
                resize_px(load_mod("walls", "wall_base_05"), T, floor_h),
                resize_px(load_mod("walls", "wall_base_06"), T, floor_h),
            )
        # mixed
        return (
            resize_px(load_mod("walls", "wall_base_01"), T, floor_h),
            resize_px(load_mod("walls", "wall_base_04"), T, floor_h),
            resize_px(load_mod("walls", "wall_base_02"), T, floor_h),
        )

    wall_y_top = pad_top + roof_h - 10
    base_y = wall_y_top + total_wall_h

    # 柔和接地阴影
    shadow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle(
        [pad_x - 10, base_y - 10, pad_x + cols * T + 10, base_y + 11],
        radius=10,
        fill=(24, 20, 16, 92),
    )
    canvas.alpha_composite(shadow)

    # 逐层拼外墙（若双层，一层偏厚石砌、二层半木或同白石）
    for st in range(stories):
        fy = wall_y_top + st * floor_h
        st_style = "stone" if (stories == 2 and st == 1 and wall_style != "timber") else wall_style
        wp, wa, wc = wall_set(st_style)
        for c in range(cols):
            wx = pad_x + c * T
            if st_style == "mixed" and (c == 0 or c == cols - 1):
                tile = wa
            elif c == 0 or c == cols - 1:
                tile = wc
            else:
                tile = wp if (c + st) % 2 == 0 else wa
            canvas.alpha_composite(tile, (wx, fy))
        # 层间木梁/石檐分界线
        if st > 0:
            beam = Image.new("RGBA", (cols * T + 4, 6), (72, 48, 30, 235))
            canvas.alpha_composite(beam, (pad_x - 2, fy - 3))

    # 双排屋顶瓦片
    roof_y_top = pad_top
    roof_y_bot = pad_top + int(T * 0.56)
    for row_y in (roof_y_top, roof_y_bot):
        for c in range(cols):
            rx = pad_x + c * T
            rt = r_left if c == 0 else (r_right if c == cols - 1 else r_mid)
            canvas.alpha_composite(rt, (rx, row_y))

    # 居中人字山墙
    center_x = pad_x + (cols * T) // 2
    gable_w = int(T * (2.15 if cols >= 4 else (1.95 if cols == 3 else 1.58)))
    gable_h = int(gable_w * r_gable.height / max(1, r_gable.width))
    gable_im = resize_px(r_gable, gable_w, gable_h)
    gable_x = center_x - gable_w // 2
    gable_y = roof_y_top - 10
    fill_wall = resize_px(
        load_mod("walls", "wall_base_04" if wall_style == "stone" else "wall_base_00"),
        int(gable_w * 0.68), int(gable_h * 0.62)
    )
    canvas.alpha_composite(fill_wall, (center_x - fill_wall.width // 2, gable_y + int(gable_h * 0.34)))
    canvas.alpha_composite(gable_im, (gable_x, gable_y))

    if chimney:
        ch = load_mod("signs_props", "prop_base_12")
        ch_h = int(T * (1.24 if cols == 2 else 1.38))
        ch_w = int(ch_h * ch.width / max(1, ch.height))
        canvas.alpha_composite(resize_px(ch, ch_w, ch_h), (pad_x + (cols - 1) * T + (0 if cols == 2 else 4), roof_y_top - int(ch_h * 0.48)))

    # 底层正门
    ground_y = base_y - floor_h
    door_im = load_mod("doors", door_name)
    d_h = int(floor_h * 0.88)
    d_w = int(d_h * door_im.width / max(1, door_im.height))
    door_im = resize_px(door_im, d_w, d_h)
    door_x = center_x - d_w // 2
    door_y = base_y - d_h + 2
    canvas.alpha_composite(door_im, (door_x, door_y))

    def paste_win(wname: str, cx: int, fy: int, scale: float = 0.62):
        wi = load_mod("windows", wname)
        wh = int(floor_h * scale)
        ww = int(wh * wi.width / max(1, wi.height))
        canvas.alpha_composite(resize_px(wi, ww, wh), (cx - ww // 2, fy + int(floor_h * 0.22)))

    if cols == 2:
        # 2 格宽紧凑窄联排：底层门左/右放小花窗或紧致单窗，二层双窗满排
        left_cx = pad_x + int(T * 0.46)
        right_cx = pad_x + cols * T - int(T * 0.46)
        if stories >= 2:
            upper_y = wall_y_top
            paste_win(win_left, left_cx, upper_y, 0.56)
            paste_win(win_right, right_cx, upper_y, 0.56)
        else:
            paste_win(win_left, pad_x + int(T * 0.34), ground_y, 0.46)
            paste_win(win_right, pad_x + cols * T - int(T * 0.34), ground_y, 0.46)
    else:
        left_cx = pad_x + int(T * 0.62)
        right_cx = pad_x + cols * T - int(T * 0.62)
        # 底层左右窗
        paste_win(win_left, left_cx, ground_y)
        paste_win(win_right, right_cx, ground_y)
        # 若双层：二层排满三扇暖灯花窗
        if stories >= 2:
            upper_y = wall_y_top
            paste_win(win_right, left_cx, upper_y, 0.60)
            paste_win(win_left, right_cx, upper_y, 0.60)
            paste_win("win_base_01", center_x, upper_y, 0.60)

    if sign:
        si = load_mod(sign[0], sign[1])
        sh = 36
        sw = int(sh * si.width / max(1, si.height))
        canvas.alpha_composite(resize_px(si, sw, sh), (center_x - sw // 2, gable_y + int(gable_h * 0.56)))

    if banner:
        bi = load_mod(banner[0], banner[1])
        bh = 50
        bw = int(bh * bi.width / max(1, bi.height))
        bi_r = resize_px(bi, bw, bh)
        canvas.alpha_composite(bi_r, (door_x - bw - 6, ground_y + 10))
        canvas.alpha_composite(bi_r, (door_x + d_w + 6, ground_y + 10))

    if awning:
        aw = load_mod("signs_props", "prop_base_06")
        aw_w = int(T * 1.12)
        aw_h = int(aw_w * aw.height / max(1, aw.width))
        canvas.alpha_composite(resize_px(aw, aw_w, aw_h), (pad_x - 6, base_y - aw_h + 7))

    if flower_left:
        fl = load_mod("nature", "nat_ext_00")
        fw = 50
        fh = int(fw * fl.height / max(1, fl.width))
        canvas.alpha_composite(resize_px(fl, fw, fh), (left_cx - fw // 2, base_y - fh + 6))
    if flower_right:
        fr = load_mod("nature", "nat_ext_01")
        fw = 50
        fh = int(fw * fr.height / max(1, fr.width))
        canvas.alpha_composite(resize_px(fr, fw, fh), (right_cx - fw // 2, base_y - fh + 6))

    if left_prop:
        lp = load_mod(left_prop[0], left_prop[1])
        lh = left_prop[2]
        lw = int(lh * lp.width / max(1, lp.height))
        canvas.alpha_composite(resize_px(lp, lw, lh), (max(4, pad_x - lw + 10), base_y - lh + 6))
    if right_prop:
        rp = load_mod(right_prop[0], right_prop[1])
        rh = right_prop[2]
        rw = int(rh * rp.width / max(1, rp.height))
        canvas.alpha_composite(resize_px(rp, rw, rh), (min(W - rw - 4, pad_x + cols * T - 10), base_y - rh + 6))

    bbox = canvas.getbbox()
    x0, y0, x1, y1 = bbox
    tx0, ty0 = max(0, x0 - 2), max(0, y0 - 2)
    trimmed = canvas.crop((tx0, ty0, min(W, x1 + 2), min(H, y1 + 2)))
    door_cx = (center_x - tx0) / trimmed.width
    door_cy = (base_y - ty0) / trimmed.height
    return trimmed, {
        "x": round(door_cx, 3),
        "y": round(min(0.96, door_cy), 3),
        "w": trimmed.width,
        "h": trimmed.height,
    }


def make_seamless_bridge_halves(bridge_ns: Image.Image, bridge_ew: Image.Image, out_tiles: Path):
    """制作南北与东西双向双车道无缝石拱桥左右/上下半桥，消除中间护栏割裂。"""
    S = 64
    b_ns = resize_px(bridge_ns, S, S)
    b_ns.save(out_tiles / "bridge_ns.webp", "WEBP", quality=92, method=6)

    # 左右半桥（无中栏）
    left_half = Image.new("RGBA", (S, S))
    left_half.paste(b_ns.crop((0, 0, 44, S)), (0, 0))
    road_strip = b_ns.crop((22, 0, 42, S))
    left_half.paste(road_strip, (44, 0))
    left_half.save(out_tiles / "bridge_ns_l.webp", "WEBP", quality=92, method=6)

    right_half = Image.new("RGBA", (S, S))
    right_half.paste(road_strip, (0, 0))
    right_half.paste(b_ns.crop((20, 0, S, S)), (20, 0))
    right_half.save(out_tiles / "bridge_ns_r.webp", "WEBP", quality=92, method=6)

    b_ew = resize_px(bridge_ew, S, S)
    b_ew.save(out_tiles / "bridge_ew.webp", "WEBP", quality=92, method=6)

    top_half = Image.new("RGBA", (S, S))
    top_half.paste(b_ew.crop((0, 0, S, 44)), (0, 0))
    road_h = b_ew.crop((0, 22, S, 42))
    top_half.paste(road_h, (0, 44))
    top_half.save(out_tiles / "bridge_ew_t.webp", "WEBP", quality=92, method=6)

    bot_half = Image.new("RGBA", (S, S))
    bot_half.paste(road_h, (0, 0))
    bot_half.paste(b_ew.crop((0, 20, S, S)), (0, 20))
    bot_half.save(out_tiles / "bridge_ew_b.webp", "WEBP", quality=92, method=6)


def export_soriel_tiles_and_props():
    tdir = OUT / "tiles"
    pdir = OUT / "props"
    tdir.mkdir(parents=True, exist_ok=True)
    pdir.mkdir(parents=True, exist_ok=True)
    S = 64

    def save_tile(cat: str, src_name: str, dst_name: str):
        im = load_mod(cat, src_name)
        w, h = im.size
        # 裁去最外 4% 防黑边，保证无缝拼铺
        m = max(1, int(min(w, h) * 0.04))
        im = im.crop((m, m, w - m, h - m))
        resize_px(im, S, S).save(tdir / f"{dst_name}.webp", "WEBP", quality=92, method=6)

    # 王都明亮白石大道方砖
    save_tile("floors", "floor_base_06", "stone_0")
    save_tile("floors", "floor_ext_06", "stone_1")
    save_tile("floors", "floor_base_05", "stone_2")
    save_tile("floors", "floor_ext_05", "stone_3")

    # 日轮广场暖白拼花石砖
    save_tile("roads", "road_base_01", "plaza_0")
    save_tile("roads", "road_ext_01", "plaza_1")
    save_tile("floors", "floor_base_04", "plaza_2")

    # 街坊小巷暖褐石板
    save_tile("roads", "road_base_00", "cobble_0")
    save_tile("roads", "road_base_02", "cobble_1")
    save_tile("roads", "road_ext_00", "cobble_2")

    # 绿地草坪与花草坪
    save_tile("roads", "road_base_05", "grass_0")
    save_tile("roads", "road_base_06", "grass_1")
    save_tile("roads", "road_ext_05", "grass_2")
    save_tile("roads", "road_ext_06", "grass_3")

    # 木栈桥/室内地板
    save_tile("floors", "floor_base_00", "wood_0")
    save_tile("floors", "floor_base_01", "wood_1")

    # 圣河水砖（3 种微偏移）
    water = load_mod("roads", "water_river")
    wm = max(2, int(min(water.size) * 0.05))
    water = water.crop((wm, wm, water.width - wm, water.height - wm))
    w64 = resize_px(water, S, S)
    w64.save(tdir / "water_0.webp", "WEBP", quality=92, method=6)
    Image.fromarray(np.roll(np.array(w64), 16, axis=1)).save(tdir / "water_1.webp", "WEBP", quality=92, method=6)
    Image.fromarray(np.roll(np.array(w64), 32, axis=1)).save(tdir / "water_2.webp", "WEBP", quality=92, method=6)

    # 双向无缝石拱桥
    make_seamless_bridge_halves(load_mod("roads", "bridge_ns"), load_mod("roads", "bridge_ew"), tdir)

    # 汉白玉圣城城墙地砖（从新生成的 rampart_wall.webp 生成无缝平铺版 + 垛口版）
    rw = load_mod("special", "rampart_wall")
    # 铺满 64x64 含顶部垛口
    rw_tile = Image.new("RGBA", (S, S), (218, 206, 184, 255))
    rw_scaled = resize_px(rw, S, S)
    rw_tile.alpha_composite(rw_scaled)
    rw_tile.save(tdir / "rampart.webp", "WEBP", quality=93, method=6)

    # 城垛纯墙体砖（用于城垛 '[' 或望塔底砖）
    batt = resize_px(rw.crop((4, int(rw.height * 0.25), rw.width - 4, rw.height - 4)), S, S)
    batt.save(tdir / "battlement.webp", "WEBP", quality=93, method=6)

    # 景物道具 props
    def save_prop(cat: str, src_name: str, dst_name: str, max_side: int = 128):
        im = trim_alpha(load_mod(cat, src_name), pad=2)
        scale = min(1.0, max_side / max(im.width, im.height))
        if scale < 1.0:
            im = resize_px(im, max(1, int(im.width * scale)), max(1, int(im.height * scale)))
        im.save(pdir / f"{dst_name}.webp", "WEBP", quality=92, method=6)

    save_prop("nature", "nat_base_06", "tree_0", 128)
    save_prop("nature", "nat_base_07", "tree_1", 128)
    save_prop("nature", "nat_base_08", "tree_2", 128)
    save_prop("nature", "nat_ext_04", "bush_0", 96)
    save_prop("nature", "nat_base_04", "bush_1", 96)
    save_prop("nature", "nat_base_00", "plant_0", 84)
    save_prop("nature", "nat_base_01", "plant_1", 84)
    save_prop("nature", "nat_base_03", "plant_2", 84)
    save_prop("nature", "nat_ext_07", "fence_0", 80)
    save_prop("nature", "nat_ext_08", "fence_1", 80)
    save_prop("nature", "nat_ext_12", "crate_0", 84)
    save_prop("nature", "nat_ext_13", "barrel_0", 84)
    save_prop("nature", "nat_ext_15", "cart_0", 128)
    save_prop("signs_props", "prop_base_06", "stall_0", 128)
    save_prop("special", "fountain_stone", "fountain", 180)
    save_prop("special", "spec_ext_06", "board_0", 112)
    save_prop("special", "spec_ext_00", "statue_angel", 128)
    save_prop("special", "rampart_tower", "rampart_tower", 180)
    save_prop("special", "city_gate", "city_gate", 260)


def build_all_soriel_buildings() -> dict:
    bdir = OUT / "buildings"
    bdir.mkdir(parents=True, exist_ok=True)
    anchors = {}

    def save_bldg(out_name: str, im: Image.Image, door_x_frac: float, door_y_frac: float, target_w: int = 380):
        scale = target_w / max(1, im.width)
        nw = target_w
        nh = max(1, int(round(im.height * scale)))
        im_r = resize_px(im, nw, nh)
        im_r.save(bdir / f"{out_name}.webp", "WEBP", quality=93, method=6)
        anchors[out_name] = {
            "x": round(door_x_frac, 3),
            "y": round(door_y_frac, 3),
            "w": nw,
            "h": nh,
        }
        print(f"  [bldg] {out_name}.webp ({nw}x{nh}) anchor=({door_x_frac:.3f}, {door_y_frac:.3f})")

    # ---- A. 新生成王都专属宏伟地标与特色店（已经纯净无框！） ----
    # 精确测量每张新生成图的正门 X/Y 位置（结合刚才目检的构图）
    new_specs = [
        ("bldg_grand_cathedral", "grand_cathedral", 0.500, 0.940, 480),
        ("house_noble_villa",    "noble_villa",     0.500, 0.945, 420),
        ("bldg_magic",           "magic",           0.435, 0.955, 380),
        ("bldg_jeweler",         "jeweler",         0.560, 0.955, 380),
        ("bldg_carver",          "carver",          0.630, 0.955, 360),
        ("bldg_tattoo",          "tattoo",          0.575, 0.955, 340),
        ("bldg_bathhouse",       "bathhouse",       0.430, 0.955, 380),
    ]
    for out_name, mod_name, ax, ay, tw in new_specs:
        im = trim_alpha(load_mod("reference_buildings", mod_name), pad=2)
        save_bldg(out_name, im, ax, ay, tw)

    # ---- B. 模块化库既有核心功能建筑（与河谷镇同一套高精清理流程） ----
    ref_specs = [
        ("bldg_guild",     "guild",     (0.06, 0.04, 0.94, 0.92), True,  0.50, 0.92, 380),
        ("bldg_tavern",    "tavern",    (0.05, 0.04, 0.95, 0.92), True,  0.47, 0.92, 380),
        ("bldg_inn",       "inn",       (0.06, 0.04, 0.94, 0.92), True,  0.52, 0.92, 380),
        ("bldg_smithy",    "smithy",    (0.05, 0.04, 0.95, 0.92), True,  0.35, 0.92, 380),
        ("bldg_shop",      "shop",      (0.06, 0.04, 0.94, 0.92), True,  0.55, 0.92, 380),
        ("bldg_temple",    "temple",    (0.08, 0.02, 0.92, 0.92), False, 0.50, 0.92, 380),
        ("bldg_brothel",   "brothel",   (0.05, 0.04, 0.95, 0.92), True,  0.50, 0.92, 380),
        ("bldg_stable",    "stable",    (0.05, 0.04, 0.95, 0.92), True,  0.50, 0.92, 380),
        ("bldg_tailor",    "tailor",    None,                     False, 0.51, 0.91, 380),
        ("bldg_informant", "informant", None,                     False, 0.48, 0.91, 380),
    ]
    for out_name, mod_name, crop_f, strip_f, ax, ay, tw in ref_specs:
        im = isolate_ref_building(mod_name, crop_f, strip_f)
        if out_name == "bldg_temple":
            # 清除原图集右上角「教堂」棕色牌匾文字残留
            arr = np.array(im)
            hh, ww = arr.shape[:2]
            arr[:int(hh * 0.24), int(ww * 0.62):, 3] = 0
            im = trim_alpha(Image.fromarray(arr, "RGBA"), pad=2)
        save_bldg(out_name, im, ax, ay, tw)

    # ---- C. 程序化模块化拼装 8 款风格迥异的王都民宅 / 双层联排商宅 / 修院宅邸 / 待售房！ ----
    modular_houses = [
        # 1. 红瓦半木朝圣民居（3列单层）
        ("house_pilgrim_red", dict(
            cols=3, stories=1, roof_color="red", wall_style="timber",
            door_name="door_base_00", win_left="win_base_01", win_right="win_base_02",
            chimney=True, flower_left=True, flower_right=True,
            left_prop=("nature", "nat_ext_13", 40),
        )),
        # 2. 蓝瓦白石市民宅（3列单层）
        ("house_pilgrim_blue", dict(
            cols=3, stories=1, roof_color="blue", wall_style="stone",
            door_name="door_base_01", win_left="win_base_02", win_right="win_base_01",
            chimney=True, flower_left=True, flower_right=True,
            right_prop=("nature", "nat_base_03", 44),
        )),
        # 3. 紫瓦暖灯小旅居（3列单层）
        ("house_pilgrim_purple", dict(
            cols=3, stories=1, roof_color="purple", wall_style="mixed",
            door_name="door_base_03", win_left="win_base_01", win_right="win_base_03",
            chimney=False, flower_left=True, flower_right=True,
        )),
        # 4. 河岸木构商旅屋（3列单层，配木箱酒桶）
        ("house_harbor_timber", dict(
            cols=3, stories=1, roof_color="blue", wall_style="timber",
            door_name="door_base_02", win_left="win_base_01", win_right="win_base_00",
            chimney=True, left_prop=("nature", "nat_ext_12", 44), right_prop=("nature", "nat_ext_13", 42),
        )),
        # 5. 王都双层白石商宅（4列双层，大都市高大联排感！）
        ("house_townhouse_stone", dict(
            cols=4, stories=2, roof_color="blue", wall_style="mixed",
            door_name="door_base_01", win_left="win_base_01", win_right="win_base_02",
            chimney=True, flower_left=True, flower_right=True,
            banner=("signs_props", "prop_base_07"),
        )),
        # 6. 王都双层红瓦繁华商宅（4列双层+市集雨棚）
        ("house_townhouse_red", dict(
            cols=4, stories=2, roof_color="red", wall_style="timber",
            door_name="door_base_02", win_left="win_base_02", win_right="win_base_01",
            chimney=True, awning=True, flower_right=True,
            right_prop=("nature", "nat_ext_13", 44),
        )),
        # 7. 中产花园石砌宅邸（4列双层紫蓝顶+双花箱，最适合商业街/朝圣区/渡口的待售宅邸 lot！）
        ("house_courtyard_villa", dict(
            cols=4, stories=2, roof_color="purple", wall_style="mixed",
            door_name="door_base_01", win_left="win_base_02", win_right="win_base_02",
            chimney=True, flower_left=True, flower_right=True,
            left_prop=("nature", "nat_base_03", 46), right_prop=("nature", "nat_base_03", 46),
        )),
        # 8. 圣环白石修院大宅 / 审判回廊翼殿（4列双层纯白石+蓝瓦+圣旗立架）
        ("house_cloister_hall", dict(
            cols=4, stories=2, roof_color="blue", wall_style="stone",
            door_name="door_base_02", win_left="win_base_01", win_right="win_base_01",
            chimney=False, flower_left=True, flower_right=True,
            banner=("signs_props", "prop_base_07"),
            left_prop=("signs_props", "prop_base_11", 58), right_prop=("signs_props", "prop_base_11", 58),
        )),
        # 9. 暖金黄瓦朝圣民居（3列单层，呼应 3D 大世界红/黄/蓝屋顶海洋！）
        ("house_gold_cottage", dict(
            cols=3, stories=1, roof_color="gold", wall_style="timber",
            door_name="door_base_00", win_left="win_base_01", win_right="win_base_02",
            chimney=True, flower_left=True, flower_right=True,
            right_prop=("nature", "nat_base_03", 40),
        )),
        # 10. 暖金黄瓦双层王都商宅（3列双层）
        ("house_gold_townhouse", dict(
            cols=3, stories=2, roof_color="gold", wall_style="mixed",
            door_name="door_base_01", win_left="win_base_02", win_right="win_base_01",
            chimney=True, flower_left=True, flower_right=True,
        )),
        # 11. 紧凑联排红瓦双层窄屋（2列双层，欧洲王都连片街坊神器！）
        ("house_row_red", dict(
            cols=2, stories=2, roof_color="red", wall_style="timber",
            door_name="door_base_00", win_left="win_base_01", win_right="win_base_02",
            chimney=True, flower_left=False, flower_right=False,
        )),
        # 12. 紧凑联排金黄瓦双层窄屋（2列双层）
        ("house_row_gold", dict(
            cols=2, stories=2, roof_color="gold", wall_style="mixed",
            door_name="door_base_01", win_left="win_base_02", win_right="win_base_01",
            chimney=False, flower_left=False, flower_right=False,
        )),
        # 13. 紧凑联排蓝瓦白石双层窄屋（2列双层）
        ("house_row_blue", dict(
            cols=2, stories=2, roof_color="blue", wall_style="stone",
            door_name="door_base_02", win_left="win_base_01", win_right="win_base_01",
            chimney=True, flower_left=False, flower_right=False,
        )),
        # 14. 紧凑联排紫瓦双层窄屋（2列双层）
        ("house_row_purple", dict(
            cols=2, stories=2, roof_color="purple", wall_style="timber",
            door_name="door_base_03", win_left="win_base_02", win_right="win_base_03",
            chimney=False, flower_left=False, flower_right=False,
        )),
    ]
    for name, kwargs in modular_houses:
        im, anc = assemble_modular_house(**kwargs)
        im.save(bdir / f"{name}.webp", "WEBP", quality=93, method=6)
        anchors[name] = anc
        print(f"  [modular-house] {name}.webp ({anc['w']}x{anc['h']}) anchor=({anc['x']}, {anc['y']})")

    (OUT / "anchors.json").write_text(json.dumps(anchors, ensure_ascii=False, indent=2), encoding="utf-8")
    return anchors


def render_kit_audit(anchors: dict):
    """渲染全部索里耶尔建筑素材＋门锚十字准星审校图，供视觉逐一核验。"""
    PREVIEW.mkdir(parents=True, exist_ok=True)
    bdir = OUT / "buildings"
    names = list(anchors.keys())
    cols = 5
    rows = math.ceil(len(names) / cols)
    cell_w, cell_h = 260, 230
    sheet = Image.new("RGBA", (cols * cell_w + 40, rows * cell_h + 100), (34, 42, 54, 255))
    draw = ImageDraw.Draw(sheet)

    for idx, name in enumerate(names):
        r, c = divmod(idx, cols)
        ox = 20 + c * cell_w
        oy = 50 + r * cell_h
        draw.rounded_rectangle([ox + 6, oy + 6, ox + cell_w - 6, oy + cell_h - 6], radius=10, fill=(48, 58, 72, 255), outline=(85, 100, 120, 255))
        im = Image.open(bdir / f"{name}.webp").convert("RGBA")
        max_w, max_h = cell_w - 30, cell_h - 56
        sc = min(max_w / im.width, max_h / im.height, 1.0)
        nw, nh = max(1, int(im.width * sc)), max(1, int(im.height * sc))
        im_r = resize_px(im, nw, nh)
        px = ox + (cell_w - nw) // 2
        py = oy + cell_h - 32 - nh
        sheet.alpha_composite(im_r, (px, py))

        # 绿色十字准星标注 doorAnchor
        anc = anchors[name]
        ax = int(px + anc["x"] * nw)
        ay = int(py + anc["y"] * nh)
        draw.line([(ax - 10, ay), (ax + 10, ay)], fill=(80, 255, 110, 255), width=2)
        draw.line([(ax, ay - 10), (ax, ay + 10)], fill=(80, 255, 110, 255), width=2)
        draw.ellipse([ax - 4, ay - 4, ax + 4, ay + 4], outline=(255, 255, 255, 255), width=1)
        draw.text((ox + 14, oy + cell_h - 24), f"{name} ({anc['w']}x{anc['h']})", fill=(235, 240, 248, 255))

    out_path = PREVIEW / "soriel_kit_audit.png"
    sheet.save(out_path)
    print(f"Rendered kit audit sheet -> {out_path} ({sheet.size})")


def main():
    print("=== Step 1: Extracting 10 new Soriel pieces into modular medieval library ===")
    extract_new_soriel_modular_pieces()
    print("=== Step 2: Exporting Soriel terrain tiles & street props ===")
    export_soriel_tiles_and_props()
    print("=== Step 3: Building 25 Soriel landmark/commercial/residential/for-sale sprites ===")
    anchors = build_all_soriel_buildings()
    print("=== Step 4: Rendering visual door-anchor audit sheet ===")
    render_kit_audit(anchors)
    print("DONE! Soriel asset kit is ready.")


if __name__ == "__main__":
    main()

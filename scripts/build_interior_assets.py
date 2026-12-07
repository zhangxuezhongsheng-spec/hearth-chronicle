"""Build Stardew-Valley-style orthographic interior assets for ALL 345 settlement buildings:
1) 8 regional cultural tile packs (floor, wall_face, wall_top, carpet) + sanctum & bathhouse water
   -> public/assets/interior_tiles/*.png (128x128 seamless)
2) 30 building-specific orthographic pixel-art props (bar counter, tavern table, wine rack,
   inn counter, nightstand, guild quest board, guild counter, weapon display, temple altar,
   east altar, church pew, shop counter, goods shelf, tailor mannequin, fabric shelf,
   jewel display, crystal ball table, potion shelf, bank counter, gold vault pile,
   velvet sofa, vanity mirror, herb shelf, bakery display, butcher block, boot rack,
   bath tub bucket, tattoo chair, intel desk, supply crate)
   -> public/assets/interior_props/*.png (128x128 transparent)
3) Visual QA contact sheets -> scripts/_preview/interior_tiles_audit.png & interior_props_audit.png
"""

from __future__ import annotations

from collections import deque
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont

ARTIFACTS_DIR = Path(
    r"C:\Users\ASUS\.dsh\agy-accounts\acc_1795834794090_w1xev\.gemini\antigravity-cli\brain\65f7be47-b359-4737-bf59-27f1b9d06f3d"
)
ROOT = Path(r"C:\Users\ASUS\Desktop\埃隆迪亚大陆\source")
HOME_TILES = ROOT / "public" / "assets" / "home_tiles"
TILES_OUT = ROOT / "public" / "assets" / "interior_tiles"
PROPS_OUT = ROOT / "public" / "assets" / "interior_props"
PREVIEW = ROOT / "scripts" / "_preview"

# 5 native AI 16-bit Stardew orthographic prop sheets (20 flagship building props!)
# (filename, bg_key, inset_px, [(slug, cn_name), ...])
AI_PROP_SHEETS: list[tuple[str, str, int, list[tuple[str, str]]]] = [
    (
        "medieval_rpg_props_2x2_sheet_1796472102815.jpg",
        "green",
        0,
        [
            ("bar_counter", "酒館吧台"),
            ("tavern_table", "橡木酒桌"),
            ("quest_board", "懸賞委託板"),
            ("temple_altar", "聖堂祭壇"),
        ],
    ),
    (
        "medieval_furniture_spritesheet_1796472157876.jpg",
        "green",
        12,
        [
            ("wine_rack", "酒館酒架"),
            ("inn_counter", "旅店前台"),
            ("guild_counter", "公會接待台"),
            ("weapon_display", "兵器盔甲架"),
        ],
    ),
    (
        "rpg_furniture_spritesheet_2x2_1796472168326.jpg",
        "green",
        0,
        [
            ("church_pew", "聖堂長椅"),
            ("east_altar", "東方香案"),
            ("shop_counter", "雜貨櫃台"),
            ("goods_shelf", "雜貨滿架"),
        ],
    ),
    (
        "medieval_shop_props_2x2_sheet_v2_1796472186462.jpg",
        "magenta",
        0,
        [
            ("tailor_mannequin", "禮服人台"),
            ("fabric_shelf", "絲綢布匹架"),
            ("jewel_display", "珠寶陳列櫃"),
            ("crystal_ball_table", "水晶球占卜台"),
        ],
    ),
    (
        "medieval_furniture_spritesheet_2x2_v2_1796472266875.jpg",
        "green",
        0,
        [
            ("potion_shelf", "魔藥卷軸架"),
            ("bank_counter", "錢莊帳房台"),
            ("gold_vault_pile", "金庫金幣堆"),
            ("velvet_sofa", "絲絨貴妃椅"),
        ],
    ),
]


def chroma_key_quad(img: Image.Image, bg_key: str) -> Image.Image:
    rgba = np.array(img.convert("RGBA"), dtype=np.float32)
    r, g, b = rgba[..., 0], rgba[..., 1], rgba[..., 2]
    h, w = r.shape
    if bg_key == "green":
        dom = g - np.maximum(r, b)
        strong = (g > 135) & (dom > 64)
        soft = (g > 65) & (dom > 18)
    else:
        dom = np.minimum(r, b) - g
        strong = (r > 135) & (b > 135) & (dom > 64)
        soft = (r > 65) & (b > 65) & (dom > 18)

    bg = strong.copy()
    bg[0, :] |= soft[0, :]
    bg[-1, :] |= soft[-1, :]
    bg[:, 0] |= soft[:, 0]
    bg[:, -1] |= soft[:, -1]

    q: deque[tuple[int, int]] = deque()
    ys, xs = np.nonzero(bg)
    for y, x in zip(ys.tolist(), xs.tolist()):
        q.append((y, x))
    while q:
        cy, cx = q.popleft()
        for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
            if 0 <= ny < h and 0 <= nx < w and not bg[ny, nx] and soft[ny, nx]:
                bg[ny, nx] = True
                q.append((ny, nx))

    alpha = np.where(bg, 0.0, 255.0)
    pad = np.pad(bg, 1, mode="constant", constant_values=True)
    adj1 = (
        pad[:-2, 1:-1] | pad[2:, 1:-1] | pad[1:-1, :-2] | pad[1:-1, 2:]
        | pad[:-2, :-2] | pad[:-2, 2:] | pad[2:, :-2] | pad[2:, 2:]
    ) & (~bg)
    pad2 = np.pad(bg | adj1, 1, mode="constant", constant_values=True)
    adj2 = (pad2[:-2, 1:-1] | pad2[2:, 1:-1] | pad2[1:-1, :-2] | pad2[1:-1, 2:]) & (~bg) & (~adj1)
    edge = adj1 | adj2

    r_out, g_out, b_out = r.copy(), g.copy(), b.copy()
    if bg_key == "green":
        spill = edge & (g_out > np.maximum(r_out, b_out))
        g_out = np.where(spill, np.minimum(g_out, np.maximum(r_out, b_out) * 0.96), g_out)
        alpha = np.where(adj1 & (dom > 8), np.clip(255.0 - (dom - 8.0) * 14.0, 0.0, 255.0), alpha)
    else:
        spill = edge & (np.minimum(r_out, b_out) > g_out)
        r_out = np.where(spill & (r_out > g_out + 12), np.minimum(r_out, np.maximum(g_out * 1.05, r_out - dom * 0.75)), r_out)
        b_out = np.where(spill & (b_out > g_out + 12), np.minimum(b_out, np.maximum(g_out * 1.05, b_out - dom * 0.75)), b_out)
        alpha = np.where(adj1 & (dom > 8), np.clip(255.0 - (dom - 8.0) * 14.0, 0.0, 255.0), alpha)

    out = np.clip(np.stack([r_out, g_out, b_out, alpha], axis=-1), 0, 255).astype(np.uint8)
    sprite = Image.fromarray(out, mode="RGBA")
    arr = np.array(sprite)
    mask = arr[..., 3] > 28
    if not mask.any():
        return Image.new("RGBA", (128, 128), (0, 0, 0, 0))
    ys, xs = np.nonzero(mask)
    cropped = sprite.crop((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))
    cw, ch = cropped.size
    scale = min(118.0 / cw, 118.0 / ch)
    nw, nh = max(1, int(round(cw * scale))), max(1, int(round(ch * scale)))
    resized = cropped.resize((nw, nh), Image.Resampling.LANCZOS)
    rarr = np.array(resized)
    a = rarr[..., 3]
    a[a < 18] = 0
    a[a > 240] = 255
    rarr[..., 3] = a
    resized = Image.fromarray(rarr, mode="RGBA")
    canvas = Image.new("RGBA", (128, 128), (0, 0, 0, 0))
    ox = (128 - nw) // 2
    oy = max(4, min(128 - nh - 4, int(round((128 - nh) * 0.65))))
    canvas.alpha_composite(resized, (ox, oy))
    return canvas


# ==============================================================================
# PART 1: 8 REGIONAL CULTURAL INTERIOR TILE PACKS + SANCTUM + BATHHOUSE WATER
# ==============================================================================

def remap_hsv_like(img: Image.Image, target_rgb: tuple[int, int, int], sat_scale: float = 1.0, val_scale: float = 1.0, contrast: float = 1.0) -> Image.Image:
    """Recolor a textured pixel-art tile cleanly while preserving all wood grain / stone seams."""
    arr = np.array(img.convert("RGB"), dtype=np.float32) / 255.0
    lum = 0.299 * arr[..., 0] + 0.587 * arr[..., 1] + 0.114 * arr[..., 2]
    mean_l = float(lum.mean()) or 0.5
    rel = (lum - mean_l) * contrast + mean_l
    norm = np.clip(rel / max(mean_l, 0.05), 0.15, 1.85) * val_scale

    tr, tg, tb = [c / 255.0 for c in target_rgb]
    out = np.stack([tr * norm, tg * norm, tb * norm], axis=-1)
    if sat_scale != 1.0:
        ol = 0.299 * out[..., 0] + 0.587 * out[..., 1] + 0.114 * out[..., 2]
        out = ol[..., None] + (out - ol[..., None]) * sat_scale
    out = np.clip(out * 255.0, 0, 255).astype(np.uint8)
    return Image.fromarray(out, mode="RGB").convert("RGBA")


def build_patterned_carpet(
    base_rgb: tuple[int, int, int],
    trim_rgb: tuple[int, int, int],
    accent_rgb: tuple[int, int, int],
    motif: str = "diamond",
) -> Image.Image:
    """Create a rich 64x64 -> 128x128 woven pixel carpet tile with fine fabric texture and border."""
    im = Image.new("RGBA", (64, 64), (*base_rgb, 255))
    arr = np.array(im, dtype=np.int16)
    # Subtle woven cloth texture
    for y in range(64):
        for x in range(64):
            delta = 5 if ((x + y) % 2 == 0) else -4
            if y % 4 == 0:
                delta -= 3
            arr[y, x, :3] = np.clip(arr[y, x, :3] + delta, 0, 255)
    im = Image.fromarray(arr.astype(np.uint8), mode="RGBA")
    d = ImageDraw.Draw(im)
    dark_base = tuple(max(0, c - 36) for c in base_rgb) + (255,)
    trim = (*trim_rgb, 255)
    acc = (*accent_rgb, 255)

    # Outer frame & inner woven trim
    d.rectangle([0, 0, 63, 63], outline=dark_base, width=2)
    d.rectangle([3, 3, 60, 60], outline=trim, width=2)
    d.rectangle([6, 6, 57, 57], outline=dark_base, width=1)

    if motif == "diamond":
        d.polygon([(32, 13), (51, 32), (32, 51), (13, 32)], outline=trim)
        d.polygon([(32, 19), (45, 32), (32, 45), (19, 32)], outline=acc)
        for cx, cy in ((11, 11), (52, 11), (11, 52), (52, 52)):
            d.rectangle([cx - 2, cy - 2, cx + 2, cy + 2], fill=trim)
            d.point((cx, cy), fill=acc)
    elif motif == "vine":
        for i in range(10, 54, 8):
            d.rectangle([i, 8, i + 3, 10], fill=trim)
            d.rectangle([i, 53, i + 3, 55], fill=trim)
            d.rectangle([8, i, 10, i + 3], fill=trim)
            d.rectangle([53, i, 55, i + 3], fill=trim)
        d.ellipse([21, 21, 42, 42], outline=trim, width=2)
        d.ellipse([27, 27, 36, 36], outline=acc, width=1)
    elif motif == "steppe":
        for off in (12, 22):
            d.rectangle([off, off, 63 - off, 63 - off], outline=trim, width=1)
        for x in range(12, 52, 6):
            d.point((x, 10), fill=acc)
            d.point((x, 53), fill=acc)
        d.polygon([(32, 24), (40, 32), (32, 40), (24, 32)], fill=acc, outline=trim)
    elif motif == "wave":
        for y in (12, 50):
            for x in range(10, 54, 8):
                d.arc([x, y - 2, x + 7, y + 4], 0, 180, fill=trim)
        d.rectangle([20, 20, 43, 43], outline=trim, width=1)
        d.polygon([(32, 24), (39, 32), (32, 39), (25, 32)], outline=acc)

    return im.resize((128, 128), Image.Resampling.NEAREST)


def build_bath_water_tile() -> Image.Image:
    """Create a bright Stardew-style steaming turquoise bathhouse pool water tile (128x128)."""
    im = Image.new("RGBA", (64, 64), (72, 166, 192, 255))
    d = ImageDraw.Draw(im)
    # Subtle underwater ceramic tile grid
    for y in range(0, 64, 16):
        d.line([(0, y), (63, y)], fill=(58, 144, 170, 255))
    for x in range(0, 64, 16):
        d.line([(x, 0), (x, 63)], fill=(58, 144, 170, 255))
    # Gentle light ripples & warm steam highlights
    ripples = [(6, 10, 18), (34, 8, 14), (18, 26, 20), (42, 34, 15), (8, 46, 16), (30, 54, 22)]
    for rx, ry, rl in ripples:
        d.line([(rx, ry), (rx + rl, ry)], fill=(138, 214, 232, 255))
        d.line([(rx + 2, ry + 1), (rx + rl - 3, ry + 1)], fill=(184, 236, 246, 255))
    return im.resize((128, 128), Image.Resampling.NEAREST)


def build_sanctum_marble_floor(base_stone: Image.Image) -> Image.Image:
    """Warm ivory & champagne checkerboard marble floor tile (128x128)."""
    im = Image.new("RGBA", (64, 64), (214, 204, 186, 255))
    d = ImageDraw.Draw(im)
    tile_a = (218, 208, 190, 255)
    tile_b = (196, 184, 162, 255)
    grout = (150, 138, 118, 255)
    hi = (232, 224, 208, 255)
    for gy in range(2):
        for gx in range(2):
            x0, y0 = gx * 32, gy * 32
            col = tile_a if (gx + gy) % 2 == 0 else tile_b
            d.rectangle([x0, y0, x0 + 31, y0 + 31], fill=col, outline=grout)
            d.line([(x0 + 2, y0 + 2), (x0 + 29, y0 + 2)], fill=hi)
            d.line([(x0 + 2, y0 + 2), (x0 + 2, y0 + 29)], fill=hi)
            # Subtle marble vein
            d.line([(x0 + 7, y0 + 10), (x0 + 14, y0 + 17), (x0 + 22, y0 + 19)], fill=(184, 174, 156, 255))
    _ = base_stone
    return im.resize((128, 128), Image.Resampling.NEAREST)


def decorate_wall_face(base_wall: Image.Image, kind: str) -> Image.Image:
    """Customize wall_face textures per region while preserving crisp Stardew lighting & trim."""
    if kind == "elf":
        im = remap_hsv_like(base_wall, (206, 212, 190), sat_scale=0.68, val_scale=0.92, contrast=0.88)
        d = ImageDraw.Draw(im)
        # Silver-wood crown & birch wainscoting baseboard (preserving soft plaster grain)
        d.rectangle([0, 0, 127, 10], fill=(138, 152, 130, 255))
        d.line([(0, 10), (127, 10)], fill=(74, 90, 70, 255))
        d.rectangle([0, 88, 127, 123], fill=(176, 168, 144, 255))
        for px in (6, 46, 86):
            d.rectangle([px, 94, px + 34, 117], fill=(164, 156, 132, 255), outline=(124, 118, 98, 255), width=2)
        d.rectangle([0, 86, 127, 90], fill=(122, 132, 108, 255))
        d.rectangle([0, 123, 127, 127], fill=(64, 78, 58, 255))
        vine = (64, 118, 60, 255)
        leaf = (92, 152, 78, 255)
        for vx in (18, 56, 98):
            d.line([(vx, 10), (vx + 4, 26), (vx - 2, 40)], fill=vine, width=2)
            for lx, ly in ((vx - 4, 18), (vx + 6, 24), (vx - 4, 34), (vx + 3, 40)):
                d.ellipse([lx - 3, ly - 2, lx + 3, ly + 2], fill=leaf, outline=(44, 78, 42, 255))
        return im

    if kind == "north":
        im = remap_hsv_like(base_wall, (112, 118, 128), sat_scale=0.65, val_scale=1.0, contrast=1.05)
        d = ImageDraw.Draw(im)
        # Iron top lintel + engraved warm bronze geometric frieze band
        d.rectangle([0, 0, 127, 12], fill=(66, 70, 80, 255))
        d.line([(0, 12), (127, 12)], fill=(38, 40, 48, 255))
        d.rectangle([0, 56, 127, 72], fill=(146, 106, 56, 255))
        d.line([(0, 56), (127, 56)], fill=(64, 46, 26, 255))
        d.line([(0, 72), (127, 72)], fill=(64, 46, 26, 255))
        for rx in range(6, 124, 16):
            d.rectangle([rx, 60, rx + 8, 68], outline=(218, 174, 96, 255), width=2)
        d.rectangle([0, 118, 127, 127], fill=(56, 60, 68, 255))
        return im

    if kind == "sanctum":
        im = remap_hsv_like(base_wall, (210, 200, 180), sat_scale=0.55, val_scale=0.92, contrast=0.84)
        d = ImageDraw.Draw(im)
        d.rectangle([0, 0, 127, 12], fill=(192, 158, 90, 255))
        d.line([(0, 12), (127, 12)], fill=(122, 98, 52, 255))
        for px in (12, 60, 108):
            d.rectangle([px, 14, px + 8, 92], fill=(224, 214, 194, 255), outline=(162, 150, 128, 255))
        d.rectangle([0, 92, 127, 123], fill=(194, 184, 164, 255))
        d.line([(0, 92), (127, 92)], fill=(184, 148, 76, 255), width=3)
        d.rectangle([0, 123, 127, 127], fill=(118, 106, 88, 255))
        return im

    if kind == "desert":
        im = remap_hsv_like(base_wall, (224, 202, 164), sat_scale=0.95, val_scale=1.04, contrast=0.85)
        d = ImageDraw.Draw(im)
        d.rectangle([0, 0, 127, 10], fill=(104, 68, 38, 255))
        d.line([(0, 10), (127, 10)], fill=(58, 36, 20, 255))
        # Turquoise & ochre mosaic ceramic tile wainscoting along bottom third
        d.rectangle([0, 86, 127, 123], fill=(54, 146, 152, 255))
        d.line([(0, 86), (127, 86)], fill=(196, 146, 62, 255), width=3)
        for tx in range(0, 128, 16):
            for ty in (92, 108):
                d.polygon([(tx + 8, ty), (tx + 14, ty + 6), (tx + 8, ty + 12), (tx + 2, ty + 6)], fill=(214, 168, 78, 255), outline=(34, 96, 104, 255))
        d.rectangle([0, 123, 127, 127], fill=(74, 52, 32, 255))
        return im

    if kind == "steppe":
        im = remap_hsv_like(base_wall, (214, 198, 168), sat_scale=0.8, val_scale=1.02, contrast=0.85)
        d = ImageDraw.Draw(im)
        d.rectangle([0, 0, 127, 10], fill=(92, 56, 32, 255))
        # Crimson & gold woven nomadic tapestry band across middle
        d.rectangle([0, 32, 127, 78], fill=(142, 42, 38, 255))
        d.rectangle([0, 30, 127, 34], fill=(216, 172, 74, 255))
        d.rectangle([0, 76, 127, 80], fill=(216, 172, 74, 255))
        for rx in range(8, 124, 24):
            d.polygon([(rx + 8, 40), (rx + 18, 55), (rx + 8, 70), (rx - 2, 55)], outline=(232, 190, 92, 255), width=2)
        d.rectangle([0, 118, 127, 127], fill=(74, 46, 28, 255))
        return im

    if kind == "demon":
        im = remap_hsv_like(base_wall, (74, 60, 82), sat_scale=0.9, val_scale=0.92, contrast=1.08)
        d = ImageDraw.Draw(im)
        d.rectangle([0, 0, 127, 10], fill=(42, 30, 48, 255))
        # Dark crimson banner trim & obsidian plinth
        d.rectangle([28, 10, 98, 76], fill=(108, 24, 34, 255), outline=(176, 128, 58, 255), width=2)
        d.polygon([(46, 30), (63, 20), (80, 30), (63, 62)], outline=(212, 162, 78, 255), width=2)
        d.rectangle([0, 118, 127, 127], fill=(34, 24, 40, 255))
        return im

    if kind == "maritime":
        im = remap_hsv_like(base_wall, (206, 210, 202), sat_scale=0.45, val_scale=0.92, contrast=0.84)
        d = ImageDraw.Draw(im)
        d.rectangle([0, 0, 127, 10], fill=(56, 98, 134, 255))
        d.line([(0, 10), (127, 10)], fill=(34, 62, 88, 255))
        d.rectangle([0, 88, 127, 123], fill=(68, 114, 148, 255))
        d.rectangle([0, 86, 127, 90], fill=(158, 178, 190, 255))
        for px in range(16, 128, 16):
            d.line([(px, 90), (px, 123)], fill=(48, 84, 114, 255), width=2)
        d.rectangle([0, 123, 127, 127], fill=(34, 58, 82, 255))
        return im

    return base_wall


def build_regional_tiles() -> dict[str, dict[str, Image.Image]]:
    TILES_OUT.mkdir(parents=True, exist_ok=True)

    wood_base = Image.open(HOME_TILES / "wood_floor.png").convert("RGBA")
    wall_face_base = Image.open(HOME_TILES / "wall_face.png").convert("RGBA")
    wall_top_base = Image.open(HOME_TILES / "wall_top.png").convert("RGBA")
    cellar_floor_base = Image.open(HOME_TILES / "cellar_floor.png").convert("RGBA")
    cellar_wall_base = Image.open(HOME_TILES / "cellar_wall_face.png").convert("RGBA")

    east_atlas = Image.open(PREVIEW / "east_tiles_raw.png").convert("RGBA")
    ew, eh = east_atlas.size
    ehw, ehh = ew // 2, eh // 2
    inset = 6
    east_floor = east_atlas.crop((inset, inset, ehw - inset, ehh - inset)).resize((128, 128), Image.Resampling.LANCZOS)
    east_wall_face = east_atlas.crop((ehw + inset, inset, ew - inset, ehh - inset)).resize((128, 128), Image.Resampling.LANCZOS)
    east_wall_top = east_atlas.crop((inset, ehh + inset, ehw - inset, eh - inset)).resize((128, 128), Image.Resampling.LANCZOS)
    east_carpet = east_atlas.crop((ehw + inset, ehh + inset, ew - inset, eh - inset)).resize((128, 128), Image.Resampling.LANCZOS)

    packs: dict[str, dict[str, Image.Image]] = {
        "central": {
            "floor": wood_base,
            "wall_face": wall_face_base,
            "wall_top": wall_top_base,
            "carpet": build_patterned_carpet((144, 46, 48), (218, 178, 88), (186, 86, 74), "diamond"),
        },
        "elf": {
            "floor": remap_hsv_like(wood_base, (214, 208, 186), sat_scale=0.55, val_scale=1.08, contrast=0.78),
            "wall_face": decorate_wall_face(wall_face_base, "elf"),
            "wall_top": remap_hsv_like(wall_top_base, (48, 72, 54), sat_scale=0.95, val_scale=1.05, contrast=0.95),
            "carpet": build_patterned_carpet((62, 114, 82), (206, 222, 198), (138, 192, 144), "vine"),
        },
        "east": {
            "floor": east_floor,
            "wall_face": east_wall_face,
            "wall_top": east_wall_top,
            "carpet": east_carpet,
        },
        "steppe": {
            "floor": remap_hsv_like(wood_base, (186, 154, 110), sat_scale=0.8, val_scale=1.02, contrast=0.72),
            "wall_face": decorate_wall_face(wall_face_base, "steppe"),
            "wall_top": remap_hsv_like(wall_top_base, (86, 56, 36), sat_scale=0.9, val_scale=1.08, contrast=0.95),
            "carpet": build_patterned_carpet((156, 52, 42), (226, 182, 84), (204, 112, 58), "steppe"),
        },
        "north": {
            "floor": remap_hsv_like(cellar_floor_base, (112, 118, 128), sat_scale=0.65, val_scale=1.0, contrast=1.05),
            "wall_face": decorate_wall_face(cellar_wall_base, "north"),
            "wall_top": remap_hsv_like(wall_top_base, (66, 72, 82), sat_scale=0.45, val_scale=1.05, contrast=1.0),
            "carpet": build_patterned_carpet((54, 78, 118), (212, 174, 88), (104, 136, 182), "diamond"),
        },
        "sanctum": {
            "floor": build_sanctum_marble_floor(cellar_floor_base),
            "wall_face": decorate_wall_face(wall_face_base, "sanctum"),
            "wall_top": remap_hsv_like(wall_top_base, (132, 122, 104), sat_scale=0.55, val_scale=1.18, contrast=0.85),
            "carpet": build_patterned_carpet((158, 44, 52), (236, 202, 108), (232, 224, 204), "diamond"),
        },
        "desert": {
            "floor": remap_hsv_like(cellar_floor_base, (196, 152, 104), sat_scale=0.92, val_scale=1.04, contrast=0.82),
            "wall_face": decorate_wall_face(wall_face_base, "desert"),
            "wall_top": remap_hsv_like(wall_top_base, (118, 78, 48), sat_scale=0.9, val_scale=1.12, contrast=0.92),
            "carpet": build_patterned_carpet((46, 124, 130), (224, 178, 78), (202, 104, 58), "steppe"),
        },
        "demon": {
            "floor": remap_hsv_like(cellar_floor_base, (82, 68, 92), sat_scale=0.85, val_scale=0.92, contrast=1.08),
            "wall_face": decorate_wall_face(cellar_wall_base, "demon"),
            "wall_top": remap_hsv_like(wall_top_base, (46, 34, 56), sat_scale=0.85, val_scale=0.95, contrast=1.0),
            "carpet": build_patterned_carpet((112, 28, 42), (208, 158, 74), (156, 56, 74), "diamond"),
        },
        "maritime": {
            "floor": remap_hsv_like(wood_base, (194, 166, 126), sat_scale=0.72, val_scale=1.08, contrast=0.82),
            "wall_face": decorate_wall_face(wall_face_base, "maritime"),
            "wall_top": remap_hsv_like(wall_top_base, (52, 82, 108), sat_scale=0.85, val_scale=1.08, contrast=0.95),
            "carpet": build_patterned_carpet((56, 108, 146), (222, 208, 168), (118, 176, 208), "wave"),
        },
    }

    for theme, tiles in packs.items():
        for part, im in tiles.items():
            im.save(TILES_OUT / f"{theme}_{part}.png", optimize=True)
            print(f"[tile ] {theme}_{part}.png")

    bath_water = build_bath_water_tile()
    bath_water.save(TILES_OUT / "bath_water.png", optimize=True)
    print("[tile ] bath_water.png")

    return packs


# ==============================================================================
# PART 2: 30 BUILDING-SPECIFIC STARDEW ORTHOGRAPHIC PIXEL PROPS (32x32 -> 128x128)
# ==============================================================================

OUT = (42, 28, 20, 255)
W_DK = (82, 50, 30, 255)
W_MD = (128, 82, 46, 255)
W_LT = (168, 114, 66, 255)
W_HI = (204, 150, 96, 255)
RW_DK = (86, 30, 28, 255)
RW_MD = (134, 46, 40, 255)
RW_LT = (176, 68, 56, 255)
ST_DK = (92, 92, 98, 255)
ST_MD = (142, 140, 144, 255)
ST_LT = (196, 192, 186, 255)
ST_HI = (232, 228, 218, 255)
IR_DK = (60, 66, 76, 255)
IR_MD = (102, 112, 126, 255)
IR_HI = (164, 174, 190, 255)
GLD_DK = (158, 114, 38, 255)
GLD_MD = (218, 172, 64, 255)
GLD_HI = (248, 224, 126, 255)
RED_DK = (118, 26, 34, 255)
RED_MD = (176, 44, 52, 255)
RED_HI = (224, 86, 86, 255)
BLU_MD = (62, 112, 184, 255)
BLU_HI = (128, 184, 242, 255)
GRN_DK = (48, 98, 52, 255)
GRN_MD = (82, 152, 76, 255)
GRN_HI = (138, 206, 114, 255)
PRP_DK = (76, 42, 108, 255)
PRP_MD = (124, 72, 168, 255)
PRP_HI = (182, 134, 228, 255)
CRM = (238, 226, 196, 255)
CRM_DK = (196, 180, 146, 255)
WHT = (248, 246, 240, 255)
AMB = (228, 156, 54, 255)


def new_px() -> tuple[Image.Image, ImageDraw.ImageDraw]:
    im = Image.new("RGBA", (32, 32), (0, 0, 0, 0))
    return im, ImageDraw.Draw(im)


def finish_px(im: Image.Image) -> Image.Image:
    arr = np.array(im)
    op = arr[..., 3] > 0
    pad = np.pad(op, 1, mode="constant", constant_values=False)
    border = (pad[:-2, 1:-1] | pad[2:, 1:-1] | pad[1:-1, :-2] | pad[1:-1, 2:]) & (~op)
    arr[border] = OUT
    return Image.fromarray(arr, mode="RGBA").resize((128, 128), Image.Resampling.NEAREST)


def draw_bar_counter() -> Image.Image:
    im, d = new_px()
    d.rectangle([2, 10, 29, 26], fill=W_MD)
    d.rectangle([2, 9, 29, 14], fill=W_LT)
    d.line([(3, 9), (28, 9)], fill=W_HI)
    d.rectangle([2, 24, 29, 26], fill=W_DK)
    for x in (6, 15, 24):
        d.rectangle([x, 16, x + 5, 22], fill=W_DK, outline=W_LT)
    # Brass ale tap + foaming beer mugs
    d.rectangle([14, 5, 17, 11], fill=GLD_MD)
    d.point((15, 6), fill=GLD_HI)
    for mx in (6, 22):
        d.rectangle([mx, 8, mx + 3, 12], fill=AMB)
        d.rectangle([mx, 7, mx + 3, 8], fill=WHT)
    return finish_px(im)


def draw_tavern_table() -> Image.Image:
    im, d = new_px()
    # Left & right stools
    for sx in (3, 25):
        d.rectangle([sx, 14, sx + 3, 19], fill=W_LT)
        d.rectangle([sx + 1, 19, sx + 2, 23], fill=W_DK)
    # Table legs & tabletop
    d.rectangle([9, 20, 11, 26], fill=W_DK)
    d.rectangle([20, 20, 22, 26], fill=W_DK)
    d.rectangle([7, 9, 24, 21], fill=W_MD)
    d.rectangle([8, 10, 23, 18], fill=W_LT)
    d.line([(8, 10), (23, 10)], fill=W_HI)
    d.rectangle([7, 19, 24, 21], fill=W_DK)
    # Two foaming mugs + glowing candle
    d.rectangle([10, 12, 12, 15], fill=AMB); d.rectangle([10, 11, 12, 12], fill=WHT)
    d.rectangle([19, 13, 21, 16], fill=AMB); d.rectangle([19, 12, 21, 13], fill=WHT)
    d.rectangle([15, 11, 16, 14], fill=WHT); d.point((15, 10), fill=GLD_HI); d.point((16, 10), fill=AMB)
    return finish_px(im)


def draw_wine_rack() -> Image.Image:
    im, d = new_px()
    d.rectangle([4, 4, 27, 27], fill=W_DK)
    d.rectangle([5, 4, 26, 7], fill=W_LT)
    for sy in (8, 15, 22):
        d.rectangle([6, sy + 4, 25, sy + 5], fill=W_MD)
        cols = [RED_MD, GRN_MD, AMB, RED_DK, GLD_MD, GRN_DK]
        for i, bx in enumerate(range(7, 25, 3)):
            col = cols[(i + sy) % len(cols)]
            d.rectangle([bx, sy, bx + 1, sy + 3], fill=col)
            d.point((bx, sy - 1), fill=W_HI)
    return finish_px(im)


def draw_inn_counter() -> Image.Image:
    im, d = new_px()
    d.rectangle([3, 10, 28, 26], fill=W_MD)
    d.rectangle([3, 9, 28, 14], fill=W_LT)
    d.line([(4, 9), (27, 9)], fill=W_HI)
    d.rectangle([3, 24, 28, 26], fill=W_DK)
    # Guest register book + feather quill + brass service bell
    d.rectangle([7, 9, 15, 13], fill=CRM, outline=W_DK)
    d.line([(11, 9), (11, 13)], fill=CRM_DK)
    d.line([(15, 9), (18, 5)], fill=WHT)
    d.rectangle([21, 10, 24, 12], fill=GLD_MD)
    d.rectangle([22, 9, 23, 10], fill=GLD_HI)
    return finish_px(im)


def draw_nightstand() -> Image.Image:
    im, d = new_px()
    d.rectangle([8, 11, 23, 26], fill=W_MD)
    d.rectangle([8, 10, 23, 15], fill=W_LT)
    d.line([(9, 10), (22, 10)], fill=W_HI)
    d.rectangle([10, 17, 21, 20], fill=W_DK, outline=W_LT)
    d.point((15, 18), fill=GLD_HI)
    d.rectangle([10, 22, 21, 25], fill=W_DK, outline=W_LT)
    d.point((15, 23), fill=GLD_HI)
    # Warm bedside candle
    d.rectangle([14, 7, 17, 11], fill=WHT)
    d.rectangle([13, 11, 18, 12], fill=GLD_MD)
    d.rectangle([15, 5, 16, 6], fill=GLD_HI)
    return finish_px(im)


def draw_quest_board() -> Image.Image:
    im, d = new_px()
    # Sturdy wooden legs
    d.rectangle([6, 22, 8, 28], fill=W_DK)
    d.rectangle([23, 22, 25, 28], fill=W_DK)
    # Outer frame & cork board
    d.rectangle([4, 4, 27, 23], fill=W_MD)
    d.rectangle([6, 6, 25, 21], fill=(162, 122, 74, 255))
    d.line([(5, 4), (26, 4)], fill=W_HI)
    # Pinned parchment bounty flyers with red wax seals
    for px, py, pw, ph in ((7, 7, 5, 6), (14, 7, 5, 5), (20, 8, 4, 6), (8, 15, 5, 5), (15, 14, 6, 6)):
        d.rectangle([px, py, px + pw, py + ph], fill=CRM, outline=CRM_DK)
        d.line([(px + 1, py + 2), (px + pw - 1, py + 2)], fill=W_DK)
        d.line([(px + 1, py + 4), (px + pw - 2, py + 4)], fill=W_DK)
        d.point((px + pw // 2, py + 1), fill=RED_MD)
    return finish_px(im)


def draw_guild_counter() -> Image.Image:
    im, d = new_px()
    d.rectangle([2, 10, 29, 26], fill=W_MD)
    d.rectangle([2, 9, 29, 14], fill=W_LT)
    d.line([(3, 9), (28, 9)], fill=W_HI)
    # Crimson guild crest banner draped on front
    d.polygon([(12, 14), (19, 14), (19, 23), (15, 26), (12, 23)], fill=RED_MD, outline=GLD_MD)
    d.rectangle([14, 17, 17, 20], fill=GLD_HI)
    # Parchment & wax stamp on desk
    d.rectangle([6, 10, 11, 13], fill=CRM)
    d.rectangle([21, 9, 24, 12], fill=RED_HI)
    return finish_px(im)


def draw_weapon_display() -> Image.Image:
    im, d = new_px()
    d.rectangle([5, 24, 26, 27], fill=W_DK)
    d.rectangle([6, 8, 8, 25], fill=W_MD)
    d.rectangle([23, 8, 25, 25], fill=W_MD)
    d.rectangle([6, 11, 25, 13], fill=W_LT)
    # Two upright steel swords + round shield
    for sx in (10, 21):
        d.rectangle([sx, 5, sx + 1, 19], fill=IR_HI)
        d.rectangle([sx - 1, 19, sx + 2, 20], fill=GLD_MD)
        d.rectangle([sx, 20, sx + 1, 23], fill=W_DK)
    d.ellipse([12, 12, 19, 21], fill=IR_MD, outline=GLD_MD)
    d.point((15, 16), fill=GLD_HI)
    return finish_px(im)


def draw_temple_altar() -> Image.Image:
    im, d = new_px()
    # Marble altar plinth & table
    d.rectangle([4, 11, 27, 26], fill=ST_LT)
    d.rectangle([4, 10, 27, 15], fill=ST_HI)
    d.rectangle([4, 24, 27, 26], fill=ST_MD)
    # White & gold altar cloth runner
    d.rectangle([10, 11, 21, 24], fill=WHT)
    d.rectangle([12, 15, 19, 22], outline=GLD_MD)
    d.rectangle([15, 16, 16, 21], fill=GLD_HI)
    d.rectangle([13, 18, 18, 19], fill=GLD_HI)
    # Golden chalice + twin candles
    d.rectangle([14, 7, 17, 11], fill=GLD_MD)
    d.point((15, 7), fill=GLD_HI)
    for cx in (7, 24):
        d.rectangle([cx, 7, cx + 1, 11], fill=WHT)
        d.point((cx, 5), fill=GLD_HI)
    return finish_px(im)


def draw_east_altar() -> Image.Image:
    im, d = new_px()
    # Rosewood carved altar table
    d.rectangle([4, 12, 27, 26], fill=RW_MD)
    d.rectangle([3, 10, 28, 14], fill=RW_LT)
    d.rectangle([5, 20, 8, 26], fill=RW_DK)
    d.rectangle([23, 20, 26, 26], fill=RW_DK)
    d.rectangle([9, 15, 22, 20], fill=RW_DK, outline=GLD_MD)
    # Bronze incense burner + twin red candles + spirit tablet
    d.rectangle([13, 8, 18, 12], fill=GLD_MD)
    d.point((15, 6), fill=CRM)
    d.rectangle([14, 4, 17, 8], fill=RW_DK, outline=GLD_HI)
    for cx in (7, 24):
        d.rectangle([cx, 7, cx + 1, 11], fill=RED_HI)
        d.point((cx, 5), fill=GLD_HI)
    return finish_px(im)


def draw_church_pew() -> Image.Image:
    im, d = new_px()
    d.rectangle([4, 10, 27, 24], fill=W_MD)
    d.rectangle([4, 9, 27, 14], fill=W_LT)
    d.line([(5, 9), (26, 9)], fill=W_HI)
    d.rectangle([5, 15, 26, 20], fill=W_HI)
    d.rectangle([4, 21, 27, 24], fill=W_DK)
    # Red velvet pew cushion strip
    d.rectangle([6, 16, 25, 19], fill=RED_MD)
    d.line([(6, 16), (25, 16)], fill=RED_HI)
    return finish_px(im)


def draw_shop_counter() -> Image.Image:
    im, d = new_px()
    d.rectangle([2, 10, 29, 26], fill=W_MD)
    d.rectangle([2, 9, 29, 14], fill=W_LT)
    d.line([(3, 9), (28, 9)], fill=W_HI)
    d.rectangle([2, 24, 29, 26], fill=W_DK)
    # Brass balance scale + coin box
    d.rectangle([10, 5, 11, 11], fill=GLD_MD)
    d.line([(7, 6), (14, 6)], fill=GLD_HI)
    d.rectangle([6, 8, 8, 9], fill=GLD_MD)
    d.rectangle([13, 8, 15, 9], fill=GLD_MD)
    d.rectangle([20, 9, 26, 13], fill=W_DK, outline=GLD_MD)
    d.point((23, 11), fill=GLD_HI)
    return finish_px(im)


def draw_goods_shelf() -> Image.Image:
    im, d = new_px()
    d.rectangle([4, 4, 27, 27], fill=W_DK)
    d.rectangle([5, 4, 26, 7], fill=W_LT)
    # 3 loaded rows: sacks, jars, bread, ropes
    d.rectangle([6, 12, 25, 13], fill=W_MD)
    d.rectangle([6, 19, 25, 20], fill=W_MD)
    d.rectangle([6, 25, 25, 26], fill=W_MD)
    d.rectangle([7, 8, 11, 11], fill=CRM); d.rectangle([13, 8, 17, 11], fill=AMB); d.rectangle([19, 8, 24, 11], fill=GRN_MD)
    d.rectangle([7, 14, 10, 18], fill=RED_MD); d.rectangle([12, 15, 18, 18], fill=CRM_DK); d.rectangle([20, 14, 24, 18], fill=BLU_MD)
    d.rectangle([7, 21, 13, 24], fill=W_LT); d.rectangle([15, 21, 19, 24], fill=AMB); d.rectangle([21, 21, 24, 24], fill=CRM)
    return finish_px(im)


def draw_tailor_mannequin() -> Image.Image:
    im, d = new_px()
    # Wooden tripod stand
    d.rectangle([15, 21, 16, 26], fill=W_DK)
    d.line([(11, 27), (20, 27)], fill=W_MD, width=2)
    # Elegant crimson & gold medieval dress on torso form
    d.rectangle([14, 6, 17, 9], fill=W_LT)
    d.polygon([(12, 10), (19, 10), (18, 16), (13, 16)], fill=RED_MD)
    d.polygon([(13, 16), (18, 16), (22, 23), (9, 23)], fill=RED_HI)
    d.line([(13, 16), (18, 16)], fill=GLD_HI)
    d.line([(10, 22), (21, 22)], fill=GLD_MD)
    return finish_px(im)


def draw_fabric_shelf() -> Image.Image:
    im, d = new_px()
    d.rectangle([4, 4, 27, 27], fill=W_DK)
    d.rectangle([5, 4, 26, 7], fill=W_LT)
    bolls = [
        (8, [RED_MD, RED_HI, BLU_MD, BLU_HI]),
        (15, [GRN_MD, GRN_HI, GLD_MD, GLD_HI]),
        (21, [PRP_MD, PRP_HI, CRM, WHT]),
    ]
    for y, cols in bolls:
        d.rectangle([6, y + 4, 25, y + 5], fill=W_MD)
        d.rectangle([7, y, 15, y + 3], fill=cols[0])
        d.line([(7, y), (15, y)], fill=cols[1])
        d.rectangle([17, y, 24, y + 3], fill=cols[2])
        d.line([(17, y), (24, y)], fill=cols[3])
    return finish_px(im)


def draw_jewel_display() -> Image.Image:
    im, d = new_px()
    d.rectangle([4, 9, 27, 26], fill=W_MD)
    d.rectangle([5, 24, 26, 26], fill=W_DK)
    # Glass-topped velvet showcase
    d.rectangle([5, 8, 26, 19], fill=PRP_DK, outline=GLD_MD)
    d.rectangle([7, 10, 24, 17], fill=PRP_MD)
    # Sparkling gems & gold necklace
    d.rectangle([9, 12, 11, 14], fill=RED_HI); d.point((9, 12), fill=WHT)
    d.rectangle([15, 11, 17, 13], fill=BLU_HI); d.point((15, 11), fill=WHT)
    d.rectangle([20, 13, 22, 15], fill=GLD_HI); d.point((20, 13), fill=WHT)
    d.arc([12, 14, 19, 18], 0, 180, fill=GLD_HI)
    return finish_px(im)


def draw_crystal_ball_table() -> Image.Image:
    im, d = new_px()
    d.rectangle([6, 13, 25, 26], fill=PRP_DK)
    d.rectangle([7, 14, 24, 24], fill=PRP_MD)
    d.line([(7, 23), (24, 23)], fill=GLD_MD)
    # Glowing crystal orb on brass cradle
    d.rectangle([13, 15, 18, 18], fill=GLD_MD)
    d.ellipse([11, 7, 20, 16], fill=BLU_MD, outline=PRP_HI)
    d.ellipse([13, 9, 17, 13], fill=BLU_HI)
    d.point((14, 10), fill=WHT)
    return finish_px(im)


def draw_potion_shelf() -> Image.Image:
    im, d = new_px()
    d.rectangle([4, 4, 27, 27], fill=W_DK)
    d.rectangle([5, 4, 26, 7], fill=W_LT)
    rows = [
        (8, [BLU_HI, RED_HI, PRP_HI, GRN_HI]),
        (15, [AMB, BLU_MD, PRP_MD, RED_MD]),
        (21, [CRM, CRM, CRM, GLD_MD]),  # Rolled magic scrolls on bottom shelf
    ]
    for y, cols in rows:
        d.rectangle([6, y + 4, 25, y + 5], fill=W_MD)
        for i, col in enumerate(cols):
            bx = 7 + i * 5
            d.rectangle([bx, y + 1, bx + 2, y + 3], fill=col)
            d.point((bx + 1, y), fill=WHT)
    return finish_px(im)


def draw_bank_counter() -> Image.Image:
    im, d = new_px()
    d.rectangle([2, 13, 29, 26], fill=ST_MD)
    d.rectangle([2, 12, 29, 16], fill=ST_HI)
    # Iron teller security grille bars
    d.rectangle([3, 5, 28, 7], fill=GLD_MD)
    for bx in range(4, 29, 4):
        d.rectangle([bx, 6, bx, 13], fill=IR_DK)
    # Small pile of gold coins on marble ledge
    d.rectangle([13, 12, 18, 14], fill=GLD_MD)
    d.point((15, 12), fill=GLD_HI)
    return finish_px(im)


def draw_gold_vault_pile() -> Image.Image:
    im, d = new_px()
    # Open iron-bound coffer overflowing with gold bars & coins
    d.rectangle([5, 13, 26, 26], fill=W_DK, outline=IR_MD)
    d.polygon([(7, 14), (15, 7), (24, 14), (25, 19), (6, 19)], fill=GLD_MD)
    for gx, gy in ((10, 13), (15, 9), (19, 12), (13, 15), (18, 16), (11, 17)):
        d.rectangle([gx, gy, gx + 2, gy + 1], fill=GLD_HI)
    return finish_px(im)


def draw_velvet_sofa() -> Image.Image:
    im, d = new_px()
    # Curved crimson velvet couch with gilded wooden trim
    d.rectangle([4, 9, 27, 23], fill=RED_DK)
    d.rectangle([6, 8, 25, 15], fill=RED_MD)
    d.line([(7, 8), (24, 8)], fill=GLD_MD)
    d.rectangle([6, 15, 25, 21], fill=RED_HI)
    d.rectangle([3, 13, 6, 22], fill=RED_MD)
    d.rectangle([25, 13, 28, 22], fill=RED_MD)
    d.rectangle([5, 23, 7, 26], fill=GLD_DK)
    d.rectangle([24, 23, 26, 26], fill=GLD_DK)
    return finish_px(im)


def draw_vanity_mirror() -> Image.Image:
    im, d = new_px()
    # Oval gilded mirror above wooden dressing table
    d.ellipse([10, 4, 21, 14], fill=BLU_HI, outline=GLD_MD, width=2)
    d.line([(13, 7), (15, 11)], fill=WHT)
    d.rectangle([6, 14, 25, 21], fill=W_LT)
    d.rectangle([7, 21, 9, 26], fill=W_DK)
    d.rectangle([22, 21, 24, 26], fill=W_DK)
    d.rectangle([8, 13, 10, 16], fill=RED_HI)  # Perfume bottle
    d.rectangle([21, 13, 23, 16], fill=PRP_HI)
    return finish_px(im)


def draw_herb_shelf() -> Image.Image:
    im, d = new_px()
    d.rectangle([4, 4, 27, 27], fill=W_DK)
    d.rectangle([5, 4, 26, 7], fill=W_LT)
    # Apothecary drawers + hanging dried herbs
    for y in (9, 15, 21):
        for x in (6, 13, 20):
            d.rectangle([x, y, x + 5, y + 4], fill=W_MD, outline=W_DK)
            d.point((x + 2, y + 2), fill=GLD_HI)
    for hx in (8, 16, 23):
        d.rectangle([hx, 6, hx + 2, 10], fill=GRN_MD)
        d.point((hx + 1, 7), fill=GRN_HI)
    return finish_px(im)


def draw_bakery_display() -> Image.Image:
    im, d = new_px()
    d.rectangle([4, 8, 27, 26], fill=W_MD)
    d.rectangle([5, 9, 26, 19], fill=W_DK)
    # Golden bread loaves, baguettes, pastries
    for lx in (7, 13, 20):
        d.ellipse([lx, 10, lx + 5, 13], fill=AMB, outline=W_DK)
        d.line([(lx + 1, 11), (lx + 4, 11)], fill=GLD_HI)
    for lx in (7, 14, 20):
        d.rectangle([lx, 15, lx + 4, 18], fill=GLD_MD)
        d.point((lx + 2, 16), fill=WHT)
    d.rectangle([4, 20, 27, 26], fill=W_LT)
    return finish_px(im)


def draw_butcher_block() -> Image.Image:
    im, d = new_px()
    d.rectangle([7, 19, 10, 27], fill=W_DK)
    d.rectangle([21, 19, 24, 27], fill=W_DK)
    d.rectangle([5, 9, 26, 20], fill=CRM_DK)
    d.rectangle([6, 9, 25, 15], fill=CRM)
    # Raw ham cut + steel cleaver
    d.ellipse([8, 10, 15, 15], fill=RED_HI, outline=RED_DK)
    d.point((11, 12), fill=WHT)
    d.rectangle([18, 10, 23, 14], fill=IR_HI)
    d.rectangle([22, 13, 24, 17], fill=W_DK)
    return finish_px(im)


def draw_boot_rack() -> Image.Image:
    im, d = new_px()
    d.rectangle([4, 6, 27, 26], fill=W_DK)
    d.rectangle([5, 6, 26, 8], fill=W_LT)
    for sy in (14, 23):
        d.rectangle([6, sy, 25, sy + 1], fill=W_MD)
    # Pairs of leather boots
    for bx in (7, 14, 21):
        d.rectangle([bx, 9, bx + 2, 13], fill=W_LT)
        d.rectangle([bx, 12, bx + 4, 13], fill=W_LT)
        d.rectangle([bx, 17, bx + 2, 22], fill=RW_MD)
        d.rectangle([bx, 21, bx + 4, 22], fill=RW_MD)
    return finish_px(im)


def draw_bath_tub_bucket() -> Image.Image:
    im, d = new_px()
    # Cedar bath bucket + iron bands + folded white towels
    d.ellipse([6, 12, 18, 25], fill=W_MD, outline=W_DK)
    d.ellipse([8, 13, 16, 19], fill=BLU_HI)
    d.rectangle([19, 15, 26, 24], fill=WHT, outline=CRM_DK)
    d.line([(19, 18), (26, 18)], fill=CRM_DK)
    d.line([(19, 21), (26, 21)], fill=CRM_DK)
    return finish_px(im)


def draw_tattoo_chair() -> Image.Image:
    im, d = new_px()
    d.rectangle([8, 8, 21, 24], fill=W_DK)
    d.rectangle([10, 9, 19, 16], fill=RED_DK)
    d.rectangle([10, 16, 19, 22], fill=RED_MD)
    # Ink tray on side stand
    d.rectangle([22, 12, 27, 21], fill=W_MD)
    d.point((23, 14), fill=BLU_HI)
    d.point((25, 14), fill=RED_HI)
    d.point((24, 16), fill=PRP_HI)
    return finish_px(im)


def draw_intel_desk() -> Image.Image:
    im, d = new_px()
    d.rectangle([4, 10, 27, 25], fill=W_DK)
    d.rectangle([5, 10, 26, 19], fill=W_MD)
    # Secret map + sealed letter + warm brass oil lamp
    d.rectangle([7, 12, 16, 17], fill=CRM, outline=CRM_DK)
    d.point((11, 14), fill=RED_MD)
    d.rectangle([18, 14, 22, 17], fill=WHT); d.point((20, 15), fill=RED_HI)
    d.rectangle([21, 8, 24, 12], fill=GLD_MD); d.point((22, 9), fill=GLD_HI)
    return finish_px(im)


def draw_supply_crate() -> Image.Image:
    im, d = new_px()
    d.rectangle([6, 10, 25, 26], fill=W_MD)
    d.rectangle([6, 23, 25, 26], fill=W_DK)
    d.rectangle([7, 11, 24, 18], fill=W_DK)
    # Red apples & grain sack peeking out
    for ax, ay in ((9, 12), (13, 11), (11, 15)):
        d.ellipse([ax, ay, ax + 3, ay + 3], fill=RED_HI, outline=RED_DK)
    d.rectangle([16, 11, 23, 17], fill=CRM, outline=CRM_DK)
    d.line([(6, 19), (25, 19)], fill=W_LT, width=2)
    return finish_px(im)


PROP_DRAWERS: list[tuple[str, str, callable]] = [
    ("bar_counter", "酒館吧台", draw_bar_counter),
    ("tavern_table", "橡木酒桌", draw_tavern_table),
    ("wine_rack", "酒館酒架", draw_wine_rack),
    ("inn_counter", "旅店前台", draw_inn_counter),
    ("nightstand", "暖燭床頭櫃", draw_nightstand),
    ("quest_board", "懸賞委託板", draw_quest_board),
    ("guild_counter", "公會接待台", draw_guild_counter),
    ("weapon_display", "兵器盔甲架", draw_weapon_display),
    ("temple_altar", "聖堂祭壇", draw_temple_altar),
    ("east_altar", "東方香案", draw_east_altar),
    ("church_pew", "聖堂長椅", draw_church_pew),
    ("shop_counter", "雜貨櫃台", draw_shop_counter),
    ("goods_shelf", "雜貨滿架", draw_goods_shelf),
    ("tailor_mannequin", "禮服人台", draw_tailor_mannequin),
    ("fabric_shelf", "絲綢布匹架", draw_fabric_shelf),
    ("jewel_display", "珠寶陳列櫃", draw_jewel_display),
    ("crystal_ball_table", "水晶球占卜台", draw_crystal_ball_table),
    ("potion_shelf", "魔藥卷軸架", draw_potion_shelf),
    ("bank_counter", "錢莊帳房台", draw_bank_counter),
    ("gold_vault_pile", "金庫金幣堆", draw_gold_vault_pile),
    ("velvet_sofa", "絲絨貴妃椅", draw_velvet_sofa),
    ("vanity_mirror", "雕花梳妝台", draw_vanity_mirror),
    ("herb_shelf", "草藥百子櫃", draw_herb_shelf),
    ("bakery_display", "麵包甜品架", draw_bakery_display),
    ("butcher_block", "原木切肉墩", draw_butcher_block),
    ("boot_rack", "手工皮靴架", draw_boot_rack),
    ("bath_tub_bucket", "澡堂木浴桶", draw_bath_tub_bucket),
    ("tattoo_chair", "匠師刺青椅", draw_tattoo_chair),
    ("intel_desk", "暗巷密信桌", draw_intel_desk),
    ("supply_crate", "補給木貨箱", draw_supply_crate),
]


def main() -> None:
    PROPS_OUT.mkdir(parents=True, exist_ok=True)
    PREVIEW.mkdir(parents=True, exist_ok=True)

    packs = build_regional_tiles()

    font = None
    for cand in (r"C:\Windows\Fonts\msyh.ttc", r"C:\Windows\Fonts\simhei.ttf", r"C:\Windows\Fonts\arial.ttf"):
        if Path(cand).exists():
            try:
                font = ImageFont.truetype(cand, 13)
                break
            except Exception:
                pass
    if font is None:
        font = ImageFont.load_default()

    # Audit 1: Regional tile packs (9 themes x 4 tiles)
    themes = list(packs.keys())
    tw, th = 4 * 144 + 32, len(themes) * 148 + 32
    tile_audit = Image.new("RGBA", (tw, th), (24, 20, 16, 255))
    td = ImageDraw.Draw(tile_audit)
    part_labels = [("floor", "地板"), ("wall_face", "立面牆"), ("wall_top", "牆頂"), ("carpet", "地毯")]
    for r, theme in enumerate(themes):
        y0 = 16 + r * 148
        for c, (pk, pl) in enumerate(part_labels):
            x0 = 16 + c * 144
            tile_audit.alpha_composite(packs[theme][pk], (x0 + 8, y0 + 2))
            td.rectangle([x0 + 8, y0 + 126, x0 + 136, y0 + 144], fill=(18, 14, 10, 220))
            td.text((x0 + 72, y0 + 135), f"{theme}・{pl}", fill=(244, 224, 180, 255), font=font, anchor="mm")
    tile_audit.save(PREVIEW / "interior_tiles_audit.png")

    # Build 20 flagship AI props + 10 supplemental props & audit sheet
    built_props: dict[str, tuple[str, Image.Image]] = {}

    for filename, bg_key, inset_px, entries in AI_PROP_SHEETS:
        src = ARTIFACTS_DIR / filename
        if not src.exists():
            raise FileNotFoundError(f"Missing AI prop sheet: {src}")
        sheet = Image.open(src).convert("RGBA")
        sw, sh = sheet.size
        hw, hh = sw // 2, sh // 2
        boxes = [
            (inset_px, inset_px, hw - inset_px, hh - inset_px),
            (hw + inset_px, inset_px, sw - inset_px, hh - inset_px),
            (inset_px, hh + inset_px, hw - inset_px, sh - inset_px),
            (hw + inset_px, hh + inset_px, sw - inset_px, sh - inset_px),
        ]
        for box, (slug, cn) in zip(boxes, entries):
            im = chroma_key_quad(sheet.crop(box), bg_key)
            im.save(PROPS_OUT / f"{slug}.png", optimize=True)
            built_props[slug] = (cn, im)
            print(f"[ai-p ] {slug:20s} ({cn}) <- {filename}")

    for slug, cn, fn in PROP_DRAWERS:
        if slug in built_props:
            continue
        im = fn()
        im.save(PROPS_OUT / f"{slug}.png", optimize=True)
        built_props[slug] = (cn, im)
        print(f"[proc ] {slug:20s} ({cn})")

    cols, rows = 6, 5
    pw, ph = cols * 144 + 32, rows * 156 + 32
    wood_bg = packs["central"]["floor"]
    prop_audit = Image.new("RGBA", (pw, ph), (112, 74, 44, 255))
    for by in range(0, ph, 128):
        for bx in range(0, pw, 128):
            prop_audit.alpha_composite(wood_bg, (bx, by))
    pd = ImageDraw.Draw(prop_audit)

    for idx, (slug, cn, _fn) in enumerate(PROP_DRAWERS):
        _cn, im = built_props[slug]
        r, c = idx // cols, idx % cols
        x0, y0 = 16 + c * 144, 16 + r * 156
        pd.rectangle([x0 + 4, y0 + 4, x0 + 140, y0 + 150], outline=(64, 42, 24, 180))
        prop_audit.alpha_composite(im, (x0 + 8, y0 + 4))
        pd.rectangle([x0 + 8, y0 + 132, x0 + 136, y0 + 150], fill=(20, 14, 10, 215))
        pd.text((x0 + 72, y0 + 141), cn, fill=(244, 224, 180, 255), font=font, anchor="mm")

    prop_audit.save(PREVIEW / "interior_props_audit.png")
    print(f"\nDone: {len(packs)*4 + 1} regional tiles + {len(built_props)} interior props built.")


if __name__ == "__main__":
    main()

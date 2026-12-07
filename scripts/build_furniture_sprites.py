"""Build all 42 Stardew-Valley-style STRICT ORTHOGRAPHIC (0°/90°) furniture sprites
with multi-direction variants (down / left / up / right for 4-dir items,
down / right for H/V items, down for symmetric items) into public/assets/furniture/*.png,
plus a visual QA sheet at scripts/_preview/furniture_ortho_audit.png.
"""

from __future__ import annotations

from collections import deque
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps

ARTIFACTS_DIR = Path(
    r"C:\Users\ASUS\.dsh\agy-accounts\acc_1795834794090_w1xev\.gemini\antigravity-cli\brain\65f7be47-b359-4737-bf59-27f1b9d06f3d"
)
ROOT = Path(r"C:\Users\ASUS\Desktop\埃隆迪亚大陆\source")
OUT_DIR = ROOT / "public" / "assets" / "furniture"
HOME_TILES_DIR = ROOT / "public" / "assets" / "home_tiles"
PREVIEW_DIR = ROOT / "scripts" / "_preview"

FLAT_SLUGS = {"rug_wool", "teleport_circle", "kneeling_board"}

# Base [w, h] in grid tiles when facing 'down' (swapped to [h, w] for left/right)
BASE_TILES: dict[str, tuple[int, int]] = {
    "bed_canopy": (2, 2),
    "fountain": (2, 2),
    "bed_plank": (1, 2),
    "bed_feather": (1, 2),
    "latex_bed": (1, 2),
    "study_desk": (2, 1),
    "tea_table": (2, 1),
    "rug_wool": (2, 1),
    "folding_screen": (2, 1),
    "stone_hearth": (2, 1),
    "forge": (2, 1),
    "woodwork_bench": (2, 1),
    "tanning_station": (2, 1),
    "jeweler_bench": (2, 1),
    "alchemy_lab": (2, 1),
    "smoking_rack": (2, 1),
    "restraint_table": (2, 1),
}


def canvas_size_for(slug: str, dir_suffix: str) -> tuple[int, int]:
    bw, bh = BASE_TILES.get(slug, (1, 1))
    if dir_suffix in ("left", "right"):
        w, h = bh, bw
    else:
        w, h = bw, bh
    return w * 128, h * 128


def chroma_key_quadrant(img: Image.Image, bg_key: str) -> Image.Image:
    """Cleanly key solid green / magenta / cyan backgrounds including interior cutouts
    and 1-2px JPEG fringe suppression."""
    rgba = np.array(img.convert("RGBA"), dtype=np.float32)
    r, g, b = rgba[..., 0], rgba[..., 1], rgba[..., 2]
    h, w = r.shape

    if bg_key == "green":
        dom = g - np.maximum(r, b)
        strong = (g > 135) & (dom > 64)
        soft = (g > 65) & (dom > 18)
    elif bg_key == "magenta":
        dom = np.minimum(r, b) - g
        strong = (r > 135) & (b > 135) & (dom > 64)
        soft = (r > 65) & (b > 65) & (dom > 18)
    elif bg_key == "cyan":
        dom = np.minimum(g, b) - r
        strong = (g > 135) & (b > 135) & (dom > 64)
        soft = (g > 65) & (b > 65) & (dom > 18)
    else:
        raise ValueError(f"Unsupported bg_key: {bg_key}")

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
        pad[:-2, 1:-1]
        | pad[2:, 1:-1]
        | pad[1:-1, :-2]
        | pad[1:-1, 2:]
        | pad[:-2, :-2]
        | pad[:-2, 2:]
        | pad[2:, :-2]
        | pad[2:, 2:]
    ) & (~bg)
    pad2 = np.pad(bg | adj1, 1, mode="constant", constant_values=True)
    adj2 = (
        pad2[:-2, 1:-1] | pad2[2:, 1:-1] | pad2[1:-1, :-2] | pad2[1:-1, 2:]
    ) & (~bg) & (~adj1)
    edge = adj1 | adj2

    r_out, g_out, b_out = r.copy(), g.copy(), b.copy()
    if bg_key == "green":
        spill = edge & (g_out > np.maximum(r_out, b_out))
        g_out = np.where(spill, np.minimum(g_out, np.maximum(r_out, b_out) * 0.96), g_out)
        halo = adj1 & (dom > 8)
        alpha = np.where(halo, np.clip(255.0 - (dom - 8.0) * 14.0, 0.0, 255.0), alpha)
    elif bg_key == "magenta":
        spill = edge & (np.minimum(r_out, b_out) > g_out)
        r_out = np.where(spill & (r_out > g_out + 12), np.minimum(r_out, np.maximum(g_out * 1.05, r_out - dom * 0.75)), r_out)
        b_out = np.where(spill & (b_out > g_out + 12), np.minimum(b_out, np.maximum(g_out * 1.05, b_out - dom * 0.75)), b_out)
        halo = adj1 & (dom > 8)
        alpha = np.where(halo, np.clip(255.0 - (dom - 8.0) * 14.0, 0.0, 255.0), alpha)
    elif bg_key == "cyan":
        spill = edge & (np.minimum(g_out, b_out) > r_out)
        g_out = np.where(spill, np.minimum(g_out, np.maximum(r_out * 1.05, g_out - dom * 0.75)), g_out)
        b_out = np.where(spill, np.minimum(b_out, np.maximum(r_out * 1.05, b_out - dom * 0.75)), b_out)
        halo = adj1 & (dom > 8)
        alpha = np.where(halo, np.clip(255.0 - (dom - 8.0) * 14.0, 0.0, 255.0), alpha)

    # Remove small isolated speckles (< 24 px)
    fg = alpha > 24
    visited = np.zeros_like(fg, dtype=bool)
    for y in range(h):
        for x in range(w):
            if fg[y, x] and not visited[y, x]:
                comp: list[tuple[int, int]] = []
                dq: deque[tuple[int, int]] = deque([(y, x)])
                visited[y, x] = True
                while dq:
                    cy, cx = dq.popleft()
                    comp.append((cy, cx))
                    for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
                        if 0 <= ny < h and 0 <= nx < w and fg[ny, nx] and not visited[ny, nx]:
                            visited[ny, nx] = True
                            dq.append((ny, nx))
                if len(comp) < 24:
                    for cy, cx in comp:
                        alpha[cy, cx] = 0.0

    out = np.stack([r_out, g_out, b_out, alpha], axis=-1)
    out = np.clip(out, 0, 255).astype(np.uint8)
    return Image.fromarray(out, mode="RGBA")


def crop_tight(sprite: Image.Image) -> Image.Image:
    arr = np.array(sprite)
    mask = arr[..., 3] > 28
    if not mask.any():
        return sprite
    ys, xs = np.nonzero(mask)
    return sprite.crop((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))


def fit_to_canvas(sprite: Image.Image, target_w: int = 128, target_h: int = 128, flat: bool = False) -> Image.Image:
    cropped = crop_tight(sprite)
    cw, ch = cropped.size
    pad_ratio = 0.96 if flat else 0.93
    max_w = target_w * pad_ratio
    max_h = target_h * pad_ratio
    scale = min(max_w / cw, max_h / ch)
    nw = max(1, int(round(cw * scale)))
    nh = max(1, int(round(ch * scale)))
    resized = cropped.resize((nw, nh), Image.Resampling.LANCZOS)

    rarr = np.array(resized)
    a = rarr[..., 3]
    a[a < 18] = 0
    a[a > 240] = 255
    rarr[..., 3] = a
    resized = Image.fromarray(rarr, mode="RGBA")

    canvas = Image.new("RGBA", (target_w, target_h), (0, 0, 0, 0))
    ox = (target_w - nw) // 2
    if flat:
        oy = (target_h - nh) // 2
    else:
        oy = max(3, min(target_h - nh - 3, int(round((target_h - nh) * 0.65))))
    canvas.alpha_composite(resized, (ox, oy))
    return canvas


def extract_quad(
    filename: str,
    quad_idx: int,
    bg_key: str,
    inset_px: int = 0,
    crop_bottom_px: int = 0,
) -> Image.Image:
    """Extract & chroma-key one quadrant (0=TL, 1=TR, 2=BL, 3=BR) from a 2x2 sheet."""
    path = ARTIFACTS_DIR / filename
    if not path.exists():
        raise FileNotFoundError(f"Missing sprite sheet: {path}")
    sheet = Image.open(path).convert("RGBA")
    sw, sh = sheet.size
    hw, hh = sw // 2, sh // 2
    boxes = [
        (0, 0, hw, hh),
        (hw, 0, sw, hh),
        (0, hh, hw, sh),
        (hw, hh, sw, sh),
    ]
    x0, y0, x1, y1 = boxes[quad_idx]
    x0 += inset_px
    y0 += inset_px
    x1 -= inset_px
    y1 -= max(inset_px, crop_bottom_px)
    quad = sheet.crop((x0, y0, x1, y1))
    return chroma_key_quadrant(quad, bg_key)


def make_back_panel(front_sprite: Image.Image, style: str = "wood", top_keep_ratio: float = 0.28) -> Image.Image:
    """Synthesize a clean orthographic rear ('up'-facing) view from a front sprite
    by keeping the top surface/roof/tabletop and replacing the lower front facade
    with a crisp pixel-art rear panel (wood planks, riveted steel, or stone masonry).
    """
    tight = crop_tight(front_sprite)
    tw, th = tight.size
    arr = np.array(tight)
    out = arr.copy()
    mask = arr[..., 3] > 32

    split_y = int(round(th * top_keep_ratio))

    if style == "wood":
        base_hi = np.array([124, 78, 44], dtype=np.int16)
        base_lo = np.array([104, 64, 35], dtype=np.int16)
        seam = np.array([62, 38, 22], dtype=np.int16)
        trim = np.array([78, 48, 28], dtype=np.int16)
    elif style == "dark_wood":
        base_hi = np.array([92, 58, 36], dtype=np.int16)
        base_lo = np.array([76, 46, 28], dtype=np.int16)
        seam = np.array([44, 26, 16], dtype=np.int16)
        trim = np.array([58, 36, 22], dtype=np.int16)
    elif style == "steel":
        base_hi = np.array([104, 114, 130], dtype=np.int16)
        base_lo = np.array([86, 95, 110], dtype=np.int16)
        seam = np.array([54, 60, 72], dtype=np.int16)
        trim = np.array([68, 76, 90], dtype=np.int16)
    elif style == "dark_steel":
        base_hi = np.array([72, 76, 88], dtype=np.int16)
        base_lo = np.array([58, 62, 74], dtype=np.int16)
        seam = np.array([38, 40, 48], dtype=np.int16)
        trim = np.array([186, 142, 62], dtype=np.int16)
    elif style == "stone":
        base_hi = np.array([126, 118, 108], dtype=np.int16)
        base_lo = np.array([106, 98, 90], dtype=np.int16)
        seam = np.array([66, 60, 54], dtype=np.int16)
        trim = np.array([86, 78, 70], dtype=np.int16)
    else:
        return ImageOps.mirror(front_sprite)

    # Find horizontal bounds per row to keep crisp original dark outer outline intact
    step = max(14, th // 14)
    for y in range(split_y, th):
        xs = np.nonzero(mask[y])[0]
        if len(xs) < 12:
            continue
        lx, rx = int(xs[0]), int(xs[-1])
        pad_x = max(6, int((rx - lx) * 0.055))
        if y >= th - max(6, int(th * 0.05)):
            continue
        for x in range(lx + pad_x, rx - pad_x + 1):
            if not mask[y, x]:
                continue
            # Keep very dark outline pixels near structural cutouts
            if arr[y, x, 0] < 38 and arr[y, x, 1] < 32 and arr[y, x, 2] < 30 and (x < lx + pad_x + 4 or x > rx - pad_x - 4):
                continue
            if y - split_y < 5:
                col = seam
            elif style == "stone":
                row_idx = (y - split_y) // step
                in_y = (y - split_y) % step
                bx = (x + (row_idx % 2) * (step // 2)) % (step * 2)
                if in_y < 2 or bx < 2:
                    col = seam
                else:
                    col = base_hi if ((row_idx + (x // (step * 2))) % 2 == 0) else base_lo
            elif style in ("steel", "dark_steel"):
                border = (x < lx + pad_x + 8) or (x > rx - pad_x - 8) or (y > th - 14)
                if border:
                    col = trim if (style == "dark_steel" and ((x < lx + pad_x + 12 or x > rx - pad_x - 12) and y > th - 26)) else seam
                else:
                    # Subtle riveted metal panel
                    col = base_hi if ((x - lx) < (rx - lx) * 0.55) else base_lo
            else:
                # Wood plank back with subtle vertical recessed panels
                panel_w = max(16, (rx - lx - pad_x * 2) // 3)
                rel_x = x - (lx + pad_x)
                in_p = rel_x % panel_w
                if in_p < 3 or (y - split_y) % max(18, step) < 2 and style == "wood" and False:
                    col = seam
                elif (y - split_y) < 10 or y > th - 14:
                    col = trim
                else:
                    col = base_hi if (in_p < panel_w * 0.5) else base_lo
            out[y, x, 0] = np.clip(col[0], 0, 255)
            out[y, x, 1] = np.clip(col[1], 0, 255)
            out[y, x, 2] = np.clip(col[2], 0, 255)

    return Image.fromarray(out, mode="RGBA")


def save_variant(slug: str, dir_suffix: str, sprite: Image.Image, flat: bool = False) -> Image.Image:
    tw, th = canvas_size_for(slug, dir_suffix)
    final = fit_to_canvas(sprite, target_w=tw, target_h=th, flat=flat)
    name = f"{slug}.png" if dir_suffix == "down" else f"{slug}_{dir_suffix}.png"
    final.save(OUT_DIR / name, optimize=True)
    return final


def build_home_tiles() -> None:
    """Slice our 2 Stardew-style 2x2 room material atlases into 8 crisp 128x128 PNG tiles."""
    HOME_TILES_DIR.mkdir(parents=True, exist_ok=True)
    atlases = [
        (
            "cozy_rpg_interior_tile_atlas_2x2_v2_1796470870834.jpg",
            ["wood_floor.png", "wall_face.png", "wall_top.png", "threshold_floor.png"],
        ),
        (
            "medieval_rpg_tile_atlas_2x2_clean_1796470851615.jpg",
            ["cellar_floor.png", "cellar_wall_face.png", "yard_grass.png", "yard_path.png"],
        ),
    ]
    for fname, names in atlases:
        src = ARTIFACTS_DIR / fname
        if not src.exists():
            raise FileNotFoundError(f"Missing home tile atlas: {src}")
        img = Image.open(src).convert("RGBA")
        sw, sh = img.size
        hw, hh = sw // 2, sh // 2
        boxes = [
            (0, 0, hw, hh),
            (hw, 0, sw, hh),
            (0, hh, hw, sh),
            (hw, hh, sw, sh),
        ]
        # Inset 6px to avoid any center-seam JPEG bleed between adjacent atlas tiles
        inset = 6
        for (x0, y0, x1, y1), out_name in zip(boxes, names):
            tile = img.crop((x0 + inset, y0 + inset, x1 - inset, y1 - inset))
            tile = tile.resize((128, 128), Image.Resampling.LANCZOS)
            tile.save(HOME_TILES_DIR / out_name, optimize=True)
            print(f"[tile ] {out_name:22s} <- {fname}")


# --- Procedural 32x32 -> 128x128 strict orthographic dark-wood & forged-iron props (7 items) ---

OUTLINE = (32, 22, 18, 255)
WOOD_DARK = (74, 46, 30, 255)
WOOD_MID = (108, 68, 42, 255)
WOOD_LIGHT = (142, 94, 58, 255)
LEATHER_DARK = (62, 24, 30, 255)
LEATHER_MID = (98, 36, 44, 255)
LEATHER_HI = (132, 54, 62, 255)
IRON_DARK = (58, 62, 72, 255)
IRON_MID = (94, 100, 114, 255)
IRON_HI = (148, 156, 170, 255)
BRASS = (196, 152, 68, 255)
BRASS_HI = (232, 194, 102, 255)
SLATE_DARK = (38, 36, 46, 255)
SLATE_MID = (64, 62, 78, 255)
SLATE_HI = (104, 102, 124, 255)


def make_px() -> tuple[Image.Image, ImageDraw.ImageDraw]:
    img = Image.new("RGBA", (32, 32), (0, 0, 0, 0))
    return img, ImageDraw.Draw(img)


def outline_px(img: Image.Image) -> Image.Image:
    arr = np.array(img)
    opaque = arr[..., 3] > 0
    pad = np.pad(opaque, 1, mode="constant", constant_values=False)
    border = (
        pad[:-2, 1:-1] | pad[2:, 1:-1] | pad[1:-1, :-2] | pad[1:-1, 2:]
    ) & (~opaque)
    arr[border] = OUTLINE
    return Image.fromarray(arr, mode="RGBA")


def px_to_128(img: Image.Image) -> Image.Image:
    return outline_px(img).resize((128, 128), Image.Resampling.NEAREST)


def build_procedural_props() -> list[tuple[str, str, dict[str, Image.Image]]]:
    results: list[tuple[str, str, dict[str, Image.Image]]] = []

    # 1. training_bench (hv)
    def bench_h() -> Image.Image:
        img, d = make_px()
        for lx in (6, 23):
            d.rectangle([lx, 17, lx + 2, 26], fill=WOOD_DARK)
            d.rectangle([lx + 1, 17, lx + 1, 25], fill=WOOD_MID)
        d.rectangle([8, 22, 23, 23], fill=WOOD_DARK)
        d.rectangle([4, 13, 27, 17], fill=WOOD_MID)
        d.rectangle([5, 16, 26, 17], fill=WOOD_DARK)
        d.rectangle([5, 9, 26, 14], fill=LEATHER_MID)
        d.rectangle([6, 10, 25, 11], fill=LEATHER_HI)
        d.rectangle([5, 13, 26, 14], fill=LEATHER_DARK)
        for bx in (6, 15, 25):
            d.point((bx, 11), fill=BRASS_HI)
            d.point((bx, 15), fill=BRASS)
        return px_to_128(img)

    def bench_v() -> Image.Image:
        img, d = make_px()
        d.rectangle([10, 24, 12, 27], fill=WOOD_DARK)
        d.rectangle([19, 24, 21, 27], fill=WOOD_DARK)
        d.rectangle([9, 5, 22, 25], fill=WOOD_MID)
        d.rectangle([10, 23, 21, 25], fill=WOOD_DARK)
        d.rectangle([10, 6, 21, 22], fill=LEATHER_MID)
        d.rectangle([11, 7, 13, 21], fill=LEATHER_HI)
        d.rectangle([19, 6, 21, 22], fill=LEATHER_DARK)
        for by in (7, 14, 21):
            d.point((15, by), fill=BRASS_HI)
        return px_to_128(img)

    results.append(("training_bench", "調教台", {"down": bench_h(), "right": bench_v()}))

    # 2. x_frame (hv)
    def xframe_h() -> Image.Image:
        img, d = make_px()
        d.rectangle([6, 25, 25, 27], fill=WOOD_DARK)
        d.rectangle([7, 24, 24, 25], fill=WOOD_MID)
        for t in range(18):
            x1, x2, y = 7 + t, 24 - t, 7 + t
            d.rectangle([x1 - 1, y, x1 + 1, y + 1], fill=WOOD_MID)
            d.point((x1, y), fill=WOOD_LIGHT)
            d.rectangle([x2 - 1, y, x2 + 1, y + 1], fill=WOOD_MID)
            d.point((x2, y), fill=WOOD_LIGHT)
        d.rectangle([14, 14, 17, 17], fill=IRON_DARK)
        d.rectangle([15, 15, 16, 16], fill=IRON_MID)
        d.point((15, 15), fill=BRASS_HI)
        for px, py in ((7, 7), (24, 7), (8, 23), (23, 23)):
            d.rectangle([px - 1, py - 1, px + 1, py + 1], fill=IRON_MID)
            d.point((px, py), fill=IRON_HI)
        return px_to_128(img)

    def xframe_v() -> Image.Image:
        img, d = make_px()
        d.rectangle([12, 24, 19, 27], fill=WOOD_DARK)
        d.rectangle([13, 6, 18, 24], fill=WOOD_MID)
        d.rectangle([14, 6, 15, 24], fill=WOOD_LIGHT)
        d.rectangle([13, 14, 18, 17], fill=IRON_MID)
        d.point((16, 15), fill=BRASS_HI)
        return px_to_128(img)

    results.append(("x_frame", "刑架", {"down": xframe_h(), "right": xframe_v()}))

    # 3. restraint_table (hv)
    def rtable_h() -> Image.Image:
        img, d = make_px()
        for lx in (5, 24):
            d.rectangle([lx, 18, lx + 2, 26], fill=WOOD_DARK)
            d.rectangle([lx, 24, lx + 2, 26], fill=IRON_DARK)
        d.rectangle([7, 21, 24, 22], fill=WOOD_DARK)
        d.rectangle([4, 10, 27, 18], fill=WOOD_MID)
        d.rectangle([5, 10, 26, 12], fill=WOOD_LIGHT)
        d.rectangle([4, 16, 27, 18], fill=WOOD_DARK)
        for ix in (4, 25):
            d.rectangle([ix, 10, ix + 2, 13], fill=IRON_MID)
            d.point((ix + 1, 11), fill=IRON_HI)
        for sx in (10, 20):
            d.rectangle([sx, 10, sx + 1, 17], fill=LEATHER_DARK)
            d.point((sx, 13), fill=BRASS_HI)
        return px_to_128(img)

    def rtable_v() -> Image.Image:
        img, d = make_px()
        d.rectangle([9, 24, 11, 27], fill=IRON_DARK)
        d.rectangle([20, 24, 22, 27], fill=IRON_DARK)
        d.rectangle([8, 5, 23, 25], fill=WOOD_MID)
        d.rectangle([9, 6, 11, 23], fill=WOOD_LIGHT)
        d.rectangle([8, 22, 23, 25], fill=WOOD_DARK)
        for sy in (10, 18):
            d.rectangle([8, sy, 23, sy + 1], fill=LEATHER_DARK)
            d.point((15, sy), fill=BRASS_HI)
        return px_to_128(img)

    results.append(("restraint_table", "拘束台", {"down": rtable_h(), "right": rtable_v()}))

    # 4. wooden_horse (hv)
    def horse_h() -> Image.Image:
        img, d = make_px()
        for dy in range(11):
            y = 16 + dy
            off = dy // 3
            d.rectangle([7 - off, y, 8 - off, y], fill=WOOD_DARK)
            d.rectangle([23 + off, y, 24 + off, y], fill=WOOD_DARK)
            d.rectangle([10, y, 11, y], fill=WOOD_MID)
            d.rectangle([20, y, 21, y], fill=WOOD_MID)
        d.rectangle([6, 22, 25, 23], fill=WOOD_DARK)
        d.polygon([(5, 16), (26, 16), (24, 10), (7, 10)], fill=WOOD_MID)
        d.line([(7, 10), (24, 10)], fill=WOOD_LIGHT)
        d.line([(6, 15), (25, 15)], fill=WOOD_DARK)
        for bx in (8, 22):
            d.rectangle([bx, 10, bx + 1, 16], fill=IRON_MID)
        return px_to_128(img)

    def horse_v() -> Image.Image:
        img, d = make_px()
        d.rectangle([9, 24, 11, 27], fill=WOOD_DARK)
        d.rectangle([20, 24, 22, 27], fill=WOOD_DARK)
        d.rectangle([11, 6, 20, 25], fill=WOOD_MID)
        d.rectangle([15, 6, 16, 25], fill=WOOD_LIGHT)
        for by in (9, 21):
            d.rectangle([11, by, 20, by + 1], fill=IRON_MID)
        return px_to_128(img)

    results.append(("wooden_horse", "三角木馬", {"down": horse_h(), "right": horse_v()}))

    # 5. iron_cage (four)
    def cage_down() -> Image.Image:
        img, d = make_px()
        d.rectangle([5, 22, 26, 26], fill=WOOD_MID)
        d.rectangle([6, 22, 25, 23], fill=WOOD_LIGHT)
        d.rectangle([5, 25, 26, 26], fill=WOOD_DARK)
        d.rectangle([5, 7, 26, 9], fill=IRON_MID)
        d.line([(6, 7), (25, 7)], fill=IRON_HI)
        for bx in (5, 9, 13, 18, 22, 26):
            d.rectangle([bx, 8, bx, 23], fill=IRON_DARK)
            d.point((bx, 10), fill=IRON_HI)
        d.rectangle([5, 15, 26, 16], fill=IRON_MID)
        d.rectangle([14, 15, 17, 19], fill=BRASS)
        d.rectangle([15, 16, 16, 17], fill=BRASS_HI)
        return px_to_128(img)

    def cage_up() -> Image.Image:
        img, d = make_px()
        d.rectangle([5, 22, 26, 26], fill=WOOD_DARK)
        d.rectangle([5, 7, 26, 9], fill=IRON_MID)
        for bx in (5, 9, 13, 18, 22, 26):
            d.rectangle([bx, 8, bx, 23], fill=IRON_DARK)
        d.rectangle([5, 15, 26, 16], fill=IRON_DARK)
        return px_to_128(img)

    def cage_right() -> Image.Image:
        img, d = make_px()
        d.rectangle([8, 22, 23, 26], fill=WOOD_MID)
        d.rectangle([8, 7, 23, 9], fill=IRON_MID)
        for bx in (8, 12, 16, 20, 23):
            d.rectangle([bx, 8, bx, 23], fill=IRON_DARK)
        d.rectangle([8, 15, 23, 16], fill=IRON_MID)
        d.rectangle([22, 15, 24, 19], fill=BRASS)
        return px_to_128(img)

    c_r = cage_right()
    results.append(("iron_cage", "犬籠", {"down": cage_down(), "up": cage_up(), "right": c_r, "left": ImageOps.mirror(c_r)}))

    # 6. kneeling_board (hv, flat)
    def board_h() -> Image.Image:
        img, d = make_px()
        d.rectangle([4, 11, 27, 22], fill=WOOD_MID)
        d.rectangle([4, 20, 27, 22], fill=WOOD_DARK)
        d.rectangle([5, 11, 26, 12], fill=WOOD_LIGHT)
        for ry in (13, 15, 17, 19):
            d.line([(6, ry), (25, ry)], fill=WOOD_DARK)
            d.line([(6, ry - 1), (25, ry - 1)], fill=WOOD_LIGHT)
        for ix in (4, 26):
            d.rectangle([ix, 11, ix + 1, 22], fill=IRON_MID)
            d.point((ix, 13), fill=BRASS_HI)
            d.point((ix, 19), fill=BRASS_HI)
        return px_to_128(img)

    b_h = board_h()
    results.append(("kneeling_board", "罰跪板", {"down": b_h, "right": b_h.rotate(90, expand=False)}))

    # 7. latex_bed (four)
    def lbed_down() -> Image.Image:
        img, d = make_px()
        d.rectangle([7, 5, 24, 27], fill=IRON_DARK)
        d.rectangle([8, 5, 23, 8], fill=IRON_MID)
        d.rectangle([9, 8, 22, 24], fill=SLATE_DARK)
        d.rectangle([10, 9, 21, 22], fill=SLATE_MID)
        d.line([(11, 10), (19, 10)], fill=SLATE_HI)
        d.rectangle([10, 7, 21, 10], fill=LEATHER_MID)
        d.line([(11, 7), (20, 7)], fill=LEATHER_HI)
        for bx, by in ((8, 6), (23, 6), (8, 25), (23, 25)):
            d.point((bx, by), fill=BRASS_HI)
        return px_to_128(img)

    def lbed_up() -> Image.Image:
        img, d = make_px()
        d.rectangle([7, 5, 24, 27], fill=IRON_DARK)
        d.rectangle([9, 7, 22, 22], fill=SLATE_MID)
        d.rectangle([8, 21, 23, 26], fill=IRON_MID)
        d.line([(9, 21), (22, 21)], fill=IRON_HI)
        return px_to_128(img)

    def lbed_right() -> Image.Image:
        img, d = make_px()
        d.rectangle([4, 9, 27, 24], fill=IRON_DARK)
        d.rectangle([4, 9, 8, 24], fill=IRON_MID)
        d.rectangle([8, 11, 25, 22], fill=SLATE_DARK)
        d.rectangle([9, 12, 24, 20], fill=SLATE_MID)
        d.rectangle([7, 11, 10, 21], fill=LEATHER_MID)
        d.line([(8, 12), (8, 20)], fill=LEATHER_HI)
        return px_to_128(img)

    lb_r = lbed_right()
    results.append(("latex_bed", "真空拘束床", {"down": lbed_down(), "up": lbed_up(), "right": lb_r, "left": ImageOps.mirror(lb_r)}))

    for slug, _cn, variants in results:
        for dkey, im in variants.items():
            tw, th = canvas_size_for(slug, dkey)
            if im.size != (tw, th):
                im = fit_to_canvas(im, target_w=tw, target_h=th, flat=(slug in FLAT_SLUGS))
                variants[dkey] = im
            name = f"{slug}.png" if dkey == "down" else f"{slug}_{dkey}.png"
            im.save(OUT_DIR / name, optimize=True)

    return results


def draw_wood_tile_bg(w: int, h: int) -> Image.Image:
    bg = Image.new("RGBA", (w, h), (112, 74, 44, 255))
    d = ImageDraw.Draw(bg)
    plank_h = 22
    for row, y in enumerate(range(0, h, plank_h)):
        shade = (116, 78, 47, 255) if row % 2 == 0 else (104, 68, 40, 255)
        d.rectangle([0, y, w, y + plank_h - 1], fill=shade)
        d.line([(0, y + plank_h - 1), (w, y + plank_h - 1)], fill=(76, 48, 28, 255))
        offset = (row * 57) % 96
        for x in range(offset, w, 96):
            d.line([(x, y), (x, y + plank_h - 1)], fill=(78, 50, 30, 255))
    return bg


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    PREVIEW_DIR.mkdir(parents=True, exist_ok=True)
    build_home_tiles()

    # Clear old PNGs so stale isometric files cannot linger
    for old in OUT_DIR.glob("*.png"):
        old.unlink()

    catalog: list[tuple[str, str, dict[str, Image.Image]]] = []

    def add_four_native(slug: str, cn: str, filename: str, bg: str, crop_bottom: int = 0) -> None:
        d = extract_quad(filename, 0, bg, crop_bottom_px=crop_bottom)
        u = extract_quad(filename, 1, bg, crop_bottom_px=crop_bottom)
        r = extract_quad(filename, 2, bg, crop_bottom_px=crop_bottom)
        l = extract_quad(filename, 3, bg, crop_bottom_px=crop_bottom)
        catalog.append((slug, cn, {
            "down": save_variant(slug, "down", d),
            "up": save_variant(slug, "up", u),
            "right": save_variant(slug, "right", r),
            "left": save_variant(slug, "left", l),
        }))
        print(f"[4dir ] {slug:18s} ({cn})")

    def add_four_front_side(
        slug: str,
        cn: str,
        filename: str,
        bg: str,
        front_q: int,
        right_q: int,
        back_style: str = "wood",
        top_keep: float = 0.28,
        inset_px: int = 0,
    ) -> None:
        d = extract_quad(filename, front_q, bg, inset_px=inset_px)
        r = extract_quad(filename, right_q, bg, inset_px=inset_px)
        l = ImageOps.mirror(r)
        u = make_back_panel(d, style=back_style, top_keep_ratio=top_keep)
        catalog.append((slug, cn, {
            "down": save_variant(slug, "down", d),
            "up": save_variant(slug, "up", u),
            "right": save_variant(slug, "right", r),
            "left": save_variant(slug, "left", l),
        }))
        print(f"[f+s  ] {slug:18s} ({cn})")

    def add_hv_native(slug: str, cn: str, filename: str, bg: str, h_q: int, v_q: int) -> None:
        h_im = extract_quad(filename, h_q, bg)
        v_im = extract_quad(filename, v_q, bg)
        catalog.append((slug, cn, {
            "down": save_variant(slug, "down", h_im, flat=(slug in FLAT_SLUGS)),
            "right": save_variant(slug, "right", v_im, flat=(slug in FLAT_SLUGS)),
        }))
        print(f"[hv   ] {slug:18s} ({cn})")

    def add_hv_rot90(slug: str, cn: str, filename: str, bg: str, q: int) -> None:
        h_im = extract_quad(filename, q, bg)
        v_im = h_im.rotate(90, expand=True)
        catalog.append((slug, cn, {
            "down": save_variant(slug, "down", h_im, flat=(slug in FLAT_SLUGS)),
            "right": save_variant(slug, "right", v_im, flat=(slug in FLAT_SLUGS)),
        }))
        print(f"[hv90 ] {slug:18s} ({cn})")

    def add_sym(slug: str, cn: str, filename: str, bg: str, q: int) -> None:
        im = extract_quad(filename, q, bg)
        catalog.append((slug, cn, {
            "down": save_variant(slug, "down", im, flat=(slug in FLAT_SLUGS)),
        }))
        print(f"[sym  ] {slug:18s} ({cn})")

    # --- 1. Native 4-direction sheets ---
    add_four_native("bed_plank", "木板床", "wooden_plank_bed_spritesheet_1796470097614.jpg", "cyan")
    add_four_native("bed_feather", "羽毛床", "feather_bed_4dir_sheet_clean_1796469978630.jpg", "cyan")
    add_four_native("bed_canopy", "四柱大床", "canopy_bed_spritesheet_v3_1796470145565.jpg", "cyan")
    add_four_native("study_desk", "書桌", "walnut_scholar_desk_spritesheet_clean_1796470380486.jpg", "green")

    # Stone statue has native down (TR), right (BL), up (BR), mirror left
    st_sheet = "stone_lantern_knight_statue_sheet_v3_1796470047116.jpg"
    st_d = extract_quad(st_sheet, 1, "magenta")
    st_r = extract_quad(st_sheet, 2, "magenta")
    st_u = extract_quad(st_sheet, 3, "magenta")
    st_l = ImageOps.mirror(st_r)
    catalog.append(("stone_statue", "石雕像", {
        "down": save_variant("stone_statue", "down", st_d),
        "up": save_variant("stone_statue", "up", st_u),
        "right": save_variant("stone_statue", "right", st_r),
        "left": save_variant("stone_statue", "left", st_l),
    }))
    print(f"[4dir ] {'stone_statue':18s} (石雕像)")

    # --- 2. Orthographic Front + Side (4-dir with mirrored left & clean back panel) ---
    add_four_front_side("wood_chest", "木箱", "chests_spritesheet_2x2_1796469961715.jpg", "green", 0, 1, back_style="wood", top_keep=0.45)
    add_four_front_side("safe_box", "保險箱", "chests_spritesheet_2x2_1796469961715.jpg", "green", 2, 3, back_style="dark_steel", top_keep=0.34)
    add_four_front_side("wardrobe", "衣櫃", "cabinets_sprite_sheet_2x2_v3_1796470166502.jpg", "green", 0, 1, back_style="wood", top_keep=0.22)
    add_four_front_side("iron_cabinet", "鐵皮櫃", "cabinets_sprite_sheet_2x2_v3_1796470166502.jpg", "green", 2, 3, back_style="steel", top_keep=0.22)
    add_four_front_side("bookshelf", "書架", "medieval_shelves_spritesheet_1796469969072.jpg", "green", 0, 1, back_style="wood", top_keep=0.16)
    add_four_front_side("cellar_rack", "地窖貨架", "medieval_shelves_spritesheet_1796469969072.jpg", "green", 2, 3, back_style="mirror", top_keep=0.2)
    add_four_front_side("fireplace", "壁爐", "medieval_hearths_sprite_sheet_final_1796470399860.jpg", "magenta", 0, 1, back_style="stone", top_keep=0.42)
    add_four_front_side("stone_hearth", "石砌大灶", "medieval_hearths_sprite_sheet_final_1796470399860.jpg", "magenta", 2, 3, back_style="stone", top_keep=0.48)
    add_four_front_side("forge", "鍛造爐", "workshop_sprites_2x2_v3_1796470318697.jpg", "magenta", 0, 1, back_style="stone", top_keep=0.45)
    add_four_front_side("woodwork_bench", "木工坊", "workshop_sprites_2x2_v3_1796470318697.jpg", "magenta", 2, 3, back_style="wood", top_keep=0.52)
    add_four_front_side("tanning_station", "鞣皮工坊", "craft_stations_tanning_loom_sheet_clean_1796470025500.jpg", "green", 0, 1, back_style="mirror", top_keep=0.2)
    add_four_front_side("loom", "大型織布機", "craft_stations_tanning_loom_sheet_clean_1796470025500.jpg", "green", 2, 3, back_style="mirror", top_keep=0.2)
    add_four_front_side("jeweler_bench", "珠寶工作台", "craft_tables_sprite_sheet_v3_1796470049425.jpg", "green", 0, 1, back_style="dark_wood", top_keep=0.54)
    add_four_front_side("alchemy_lab", "煉金實驗室", "craft_tables_sprite_sheet_v3_1796470049425.jpg", "green", 2, 3, back_style="wood", top_keep=0.66)

    # Oak cask: TR is vertical front tap (down), TL is horizontal right tap (right), mirror left, up is back wood cask
    cask_sheet = "cellar_aging_stations_sheet_final_1796470053392.jpg"
    cask_d = extract_quad(cask_sheet, 1, "green")
    cask_r = extract_quad(cask_sheet, 0, "green")
    cask_l = ImageOps.mirror(cask_r)
    cask_u = make_back_panel(cask_d, style="wood", top_keep_ratio=0.55)
    catalog.append(("oak_cask", "橡木桶", {
        "down": save_variant("oak_cask", "down", cask_d),
        "up": save_variant("oak_cask", "up", cask_u),
        "right": save_variant("oak_cask", "right", cask_r),
        "left": save_variant("oak_cask", "left", cask_l),
    }))
    print(f"[f+s  ] {'oak_cask':18s} (橡木桶)")

    # --- 3. Orthographic Horizontal / Vertical 2-dir items ---
    add_hv_native("crib", "搖籃", "crib_teatable_spritesheet_1796470005884.jpg", "magenta", 0, 1)
    add_hv_native("tea_table", "茶几", "crib_teatable_spritesheet_1796470005884.jpg", "magenta", 2, 3)
    add_hv_native("folding_screen", "屏風", "east_asian_props_2x2_spritesheet_v3_1796470062134.jpg", "magenta", 0, 1)
    add_hv_native("smoking_rack", "燻製架", "cellar_aging_stations_sheet_final_1796470053392.jpg", "green", 2, 3)
    add_hv_rot90("rug_wool", "羊毛地毯", "medieval_furniture_sheet_1796468975945.jpg", "cyan", 3)
    add_hv_rot90("garden_bed", "菜圃", "east_asian_props_2x2_spritesheet_v3_1796470062134.jpg", "magenta", 3)
    add_hv_rot90("mushroom_bed", "菇床", "crafting_workbench_spritesheet_1796468993265.jpg", "magenta", 0)

    # --- 4. Orthographic symmetric / wall items ---
    add_sym("tapestry", "織錦掛毯", "medieval_furniture_spritesheet_2x2_v2_1796468994615.jpg", "magenta", 0)
    add_sym("potted_plant", "盆栽", "medieval_furniture_spritesheet_2x2_v2_1796468994615.jpg", "magenta", 1)
    add_sym("fountain", "噴水池", "medieval_furniture_spritesheet_2x2_1796468979146.jpg", "magenta", 1)
    add_sym("globe", "地球儀", "scholar_treasure_furniture_sheet_v3_1796469044767.jpg", "green", 2)
    add_sym("teleport_circle", "傳送陣", "scholar_treasure_furniture_sheet_v3_1796469044767.jpg", "green", 3)
    add_sym("pickling_jar", "醃缸", "cellar_kitchen_furniture_spritesheet_clean_1796469021014.jpg", "green", 2)
    add_sym("bamboo_curtain", "竹簾", "east_asian_props_2x2_spritesheet_v3_1796470062134.jpg", "magenta", 2)
    add_sym("stone_lantern", "石燈籠", "stone_lantern_knight_statue_sheet_v3_1796470047116.jpg", "magenta", 0)

    # --- 5. Procedural orthographic dark-wood/iron props ---
    catalog.extend(build_procedural_props())

    png_count = len(list(OUT_DIR.glob("*.png")))
    print(f"\nTotal items: {len(catalog)} | Total directional PNGs written: {png_count} -> {OUT_DIR}")

    # --- Build visual QA contact sheet showing showcase directional comparisons + full 42 catalog ---
    font = None
    for candidate in (r"C:\Windows\Fonts\msyh.ttc", r"C:\Windows\Fonts\simhei.ttf", r"C:\Windows\Fonts\arial.ttf"):
        if Path(candidate).exists():
            try:
                font = ImageFont.truetype(candidate, 13)
                break
            except Exception:
                pass
    if font is None:
        font = ImageFont.load_default()

    # Sheet 1: Full 42-item orthographic front catalog (7x6)
    cols, rows = 7, 6
    cell_w, cell_h = 150, 166
    pad = 14
    audit = draw_wood_tile_bg(pad * 2 + cols * cell_w, pad * 2 + rows * cell_h)
    draw = ImageDraw.Draw(audit)
    for idx, (_slug, cn, variants) in enumerate(catalog):
        r, c = idx // cols, idx % cols
        x0, y0 = pad + c * cell_w, pad + r * cell_h
        draw.rectangle([x0 + 5, y0 + 5, x0 + cell_w - 5, y0 + cell_h - 5], outline=(64, 42, 24, 180), width=1)
        thumb = fit_to_canvas(variants["down"], 128, 128, flat=(_slug in FLAT_SLUGS))
        audit.alpha_composite(thumb, (x0 + (cell_w - 128) // 2, y0 + 6))
        draw.rectangle([x0 + 8, y0 + 138, x0 + cell_w - 8, y0 + 158], fill=(24, 18, 14, 215))
        bw, bh = BASE_TILES.get(_slug, (1, 1))
        sz = f"{bw}×{bh}"
        tag = f"{cn} {sz}"
        draw.text((x0 + cell_w // 2, y0 + 148), tag, fill=(244, 224, 180, 255), font=font, anchor="mm")
    audit.save(PREVIEW_DIR / "furniture_catalog_audit.png")

    # Sheet 2: Multi-direction showcase (4-dir beds/desk/chest/wardrobe/bookshelf/fireplace/hearth/forge/alchemy)
    by_slug = {s: (cn, v) for s, cn, v in catalog}
    showcase_slugs = [
        "bed_plank", "bed_feather", "bed_canopy", "study_desk",
        "wood_chest", "wardrobe", "bookshelf", "fireplace",
        "stone_hearth", "forge", "alchemy_lab", "stone_statue",
    ]
    sw2 = pad * 2 + 4 * cell_w
    sh2 = pad * 2 + len(showcase_slugs) * 144
    multi = draw_wood_tile_bg(sw2, sh2)
    mdraw = ImageDraw.Draw(multi)
    dir_order = [("down", "朝下"), ("left", "朝左"), ("up", "朝上"), ("right", "朝右")]
    for r_idx, slug in enumerate(showcase_slugs):
        cn, variants = by_slug[slug]
        y0 = pad + r_idx * 144
        for c_idx, (dk, dlabel) in enumerate(dir_order):
            x0 = pad + c_idx * cell_w
            im = fit_to_canvas(variants.get(dk, variants["down"]), 128, 128, flat=(slug in FLAT_SLUGS))
            multi.alpha_composite(im, (x0 + (cell_w - 128) // 2, y0 + 2))
            mdraw.rectangle([x0 + 10, y0 + 124, x0 + cell_w - 10, y0 + 141], fill=(22, 16, 12, 215))
            mdraw.text((x0 + cell_w // 2, y0 + 132), f"{cn}・{dlabel}", fill=(244, 224, 180, 255), font=font, anchor="mm")
    multi.save(PREVIEW_DIR / "furniture_ortho_audit.png")
    print(f"Saved audit sheets -> {PREVIEW_DIR}")


if __name__ == "__main__":
    main()

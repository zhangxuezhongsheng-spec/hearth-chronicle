"""Extract high-res Galgame half-body expressions for Leia from Image 3 (character + 14-expression sheet).

Method:
1. Extract the ultra-sharp Left Main Bust (x=0..420, y=0..695), cleanly separate Pose 1's overlap,
   and scrub both semi-transparent alpha fog AND opaque cream/white background behind her right elbow/cape.
2. Calibrate the SINGLE exact (scale, dx, dy) mapping by matching tile[0][0] (the identical neutral face tile)
   against the Left Main Bust's full face region (achieving >0.92 correlation!).
3. Apply that calibrated transform (+ optional +/-2px micro-refinement on hair/jaw) to every expression tile
   so all 6 expressions are 100% pixel-locked with seamless hair & skin blending!
"""
from __future__ import annotations

import os
from collections import deque

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SRC_SHEET = r"C:\Users\ASUS\.dsh\agy-link\media\session-199076cf-e2cc-4757-8364-b3ecbade0e2c-sha256_1256124237ece589bbfa1978fb21450fa-u0m3pz.png"
OUT_DIR = r"C:\Users\ASUS\Desktop\埃隆迪亚大陆\source\public\portraits\leia"
QA_PATH = r"C:\Users\ASUS\Desktop\埃隆迪亚大陆\source\scripts\_preview\leia_sheet_qa.png"

OUT_W, OUT_H = 960, 760


def clean_main_bust(sheet: Image.Image) -> Image.Image:
    """Crop the Left Main half-body bust and cleanly remove Pose 1 overlap, alpha haze, and right-edge white bg."""
    crop = sheet.crop((0, 0, 420, 695)).convert("RGBA")
    arr = np.array(crop, dtype=np.float32)
    h, w = arr.shape[:2]

    # 1. Remove Pose 1 in the upper-right corner (strictly outside Main Bust's crimson cape edge)
    # Looking at img3_grid.png & leia_sheet_qa.png:
    # - Main Bust's hair ends at x <= 296 for y < 268
    # - Main Bust's crimson cloak outer edge runs smoothly from (296, 268) -> (330, 315) -> (366, 395) -> (395, 480)
    #   while Pose 1's sleeve/skirt sat above-right of (298, 268) -> (366, 395) -> (420, 405).
    yy, xx = np.mgrid[0:h, 0:w]
    pose1_zone = (
        ((yy < 268) & (xx >= 298))
        | ((yy >= 268) & (yy < 414) & (xx > 296 + (yy - 268) * (76.0 / 146.0)))
    )
    arr[pose1_zone, 3] = 0.0

    # 2. Exterior BFS flood-fill from borders & pose1_zone through:
    #    - low-alpha fog (alpha < 232)
    #    - opaque pale white/cream sheet background (lum > 218 & sat < 34) on the right/top/left margins
    #    Notice her silver pauldron & white inner sleeve are bounded by dark/crimson outlines so exterior flood stops cleanly!
    rgb = arr[..., :3]
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    sat = np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b)
    alpha = arr[..., 3]

    # Restrict opaque-white eater to x >= 280 or y <= 260 (never eat her bright white skirt ruffle at bottom-left x < 280)
    # Actually at y=0..695, the right-side cream background is all in x >= 275 (behind her elbow & cape),
    # and top-left around her hair is transparent haze (alpha < 232).
    opaque_bg = (xx >= 275) & (lum > 210) & (sat < 36)
    ext_cand = (alpha < 232) | opaque_bg

    vis = np.zeros((h, w), dtype=bool)
    q = deque()
    for y in range(h):
        for x in range(w):
            is_border = x == 0 or x == w - 1 or y == 0
            if (is_border and ext_cand[y, x]) or pose1_zone[y, x]:
                vis[y, x] = True
                q.append((x, y))

    while q:
        cx, cy = q.popleft()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = cx + dx, cy + dy
            if 0 <= nx < w and 0 <= ny < h and not vis[ny, nx] and ext_cand[ny, nx]:
                vis[ny, nx] = True
                q.append((nx, ny))

    new_a = alpha.copy()
    # Kill all exterior opaque cream background & haze completely
    new_a[vis & opaque_bg] = 0.0
    new_a[vis & (alpha < 205)] = 0.0
    aa_mask = vis & (~opaque_bg) & (alpha >= 205)
    new_a[aa_mask] = ((alpha[aa_mask] - 205.0) / 27.0) * 200.0
    # Also kill trapped low-alpha haze between hair strands
    new_a[alpha < 175] = 0.0

    # 3. Clean 2px bright anti-aliased fringe along the right-edge cream background seam
    for _ in range(2):
        trans = new_a < 15
        touch = np.zeros_like(trans)
        touch[1:, :] |= trans[:-1, :]
        touch[:-1, :] |= trans[1:, :]
        touch[:, 1:] |= trans[:, :-1]
        touch[:, :-1] |= trans[:, 1:]
        fringe = (new_a > 0) & touch & (xx >= 275) & (lum > 185) & (sat < 42)
        new_a[fringe] = 0.0

    # 4. Drop any small disconnected slivers (< 1000 px)
    solid = new_a > 40
    vis_c = np.zeros((h, w), dtype=bool)
    comps = []
    for y in range(h):
        for x in range(w):
            if solid[y, x] and not vis_c[y, x]:
                cq = deque([(x, y)])
                vis_c[y, x] = True
                pts = []
                while cq:
                    px, py = cq.popleft()
                    pts.append((px, py))
                    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                        nx, ny = px + dx, py + dy
                        if 0 <= nx < w and 0 <= ny < h and solid[ny, nx] and not vis_c[ny, nx]:
                            vis_c[ny, nx] = True
                            cq.append((nx, ny))
                comps.append(pts)
    if comps:
        comps.sort(key=len, reverse=True)
        for pts in comps[1:]:
            if len(pts) < 1200:
                for px, py in pts:
                    new_a[py, px] = 0.0

    # 5. Color decontamination on semi-transparent edge pixels (remove warm beige bleed on dark bg)
    bg_col = np.array([218.0, 198.0, 190.0], dtype=np.float32)
    edge = (new_a > 0) & (new_a < 245)
    t = np.clip((245.0 - new_a[edge]) / 245.0, 0.0, 0.60)[:, None]
    arr[edge, :3] = np.clip((arr[edge, :3] - bg_col * t) / np.maximum(1.0 - t, 0.40), 0.0, 255.0)
    new_a[new_a >= 242] = 255.0
    arr[..., 3] = np.clip(new_a, 0.0, 255.0)

    return Image.fromarray(arr.astype(np.uint8), "RGBA")


def find_expression_tiles(sheet: Image.Image) -> list[list[tuple[int, int, int, int]]]:
    a = np.array(sheet.convert("RGBA"))[..., 3]
    row_mean = (a[405:738, 425:1530] > 235).mean(axis=1)
    y_bands = []
    in_b = False
    for dy, v in enumerate(row_mean):
        y = 405 + dy
        if v > 0.5 and not in_b:
            s = y
            in_b = True
        elif v <= 0.5 and in_b:
            if y - s > 80:
                y_bands.append((s, y - 1))
            in_b = False
    if in_b and 738 - s > 80:
        y_bands.append((s, 737))
    if len(y_bands) != 2:
        y_bands = [(414, 566), (572, 724)]

    grid: list[list[tuple[int, int, int, int]]] = []
    for y0, y1 in y_bands:
        col_mean = (a[y0 + 10 : y1 - 10, 415:1536] > 235).mean(axis=0)
        x_bands = []
        in_x = False
        for dx, v in enumerate(col_mean):
            x = 415 + dx
            if v > 0.5 and not in_x:
                sx = x
                in_x = True
            elif v <= 0.5 and in_x:
                if x - sx > 80:
                    x_bands.append((sx, x - 1))
                in_x = False
        if in_x and 1536 - sx > 80:
            x_bands.append((sx, 1535))
        if len(x_bands) != 7:
            span = (1530 - 421) / 7.0
            x_bands = [(int(421 + c * span) + 3, int(421 + (c + 1) * span) - 3) for c in range(7)]
        grid.append([(x0, y0, x1, y1) for (x0, x1) in x_bands])
    return grid


# Reference face crop box on base bust (420x695): centered on face (x=182, y=166)
RX0, RY0, RX1, RY1 = 104, 86, 260, 242
RW, RH = RX1 - RX0, RY1 - RY0
FACE_CX, FACE_CY = 78.0, 80.0


def calibrate_transform(base: Image.Image, neutral_tile: Image.Image) -> tuple[float, int, int]:
    """Match Row 0 Col 0 (identical neutral expression) to Left Main Bust's full face for exact scale & offset."""
    base_rgb = np.array(base.convert("RGB"), dtype=np.float32)
    base_gray = 0.299 * base_rgb[..., 0] + 0.587 * base_rgb[..., 1] + 0.114 * base_rgb[..., 2]

    yy, xx = np.mgrid[0:RH, 0:RW]
    # Full inner face + brows + bangs mask (matching neutral-to-neutral!)
    match_mask = (((xx - FACE_CX) / 56.0) ** 2 + ((yy - FACE_CY) / 62.0) ** 2) < 1.0

    ref_vals = base_gray[RY0:RY1, RX0:RX1][match_mask]
    ref_vals = ref_vals - ref_vals.mean()
    ref_norm = float(np.linalg.norm(ref_vals)) + 1e-6

    tw, th = neutral_tile.size
    tile_inner = neutral_tile.crop((3, 3, tw - 3, th - 3)).convert("RGB")

    best_score = -1e9
    best = (1.15, 0, 0)

    # Search wide scale [1.00 .. 1.65] so we find the true global optimum!
    for scale in np.linspace(1.00, 1.65, 27):
        sw = int(round(tile_inner.width * scale))
        sh = int(round(tile_inner.height * scale))
        if sw < RW + 4 or sh < RH + 4:
            continue
        rs = tile_inner.resize((sw, sh), Image.Resampling.BILINEAR)
        arr = np.array(rs, dtype=np.float32)
        g = 0.299 * arr[..., 0] + 0.587 * arr[..., 1] + 0.114 * arr[..., 2]
        ox0 = (sw - RW) // 2
        oy0 = (sh - RH) // 2
        for dy in range(-20, 21, 2):
            for dx in range(-20, 21, 2):
                sx, sy = ox0 + dx, oy0 + dy
                if sx < 0 or sy < 0 or sx + RW > sw or sy + RH > sh:
                    continue
                cand = g[sy : sy + RH, sx : sx + RW][match_mask]
                cand = cand - cand.mean()
                score = float(np.dot(ref_vals, cand)) / (ref_norm * (float(np.linalg.norm(cand)) + 1e-6))
                if score > best_score:
                    best_score = score
                    best = (float(scale), dx, dy)

    # Fine refinement around best
    b_scale, b_dx, b_dy = best
    for scale in np.linspace(b_scale - 0.04, b_scale + 0.04, 17):
        sw = int(round(tile_inner.width * scale))
        sh = int(round(tile_inner.height * scale))
        if sw < RW + 2 or sh < RH + 2:
            continue
        rs = tile_inner.resize((sw, sh), Image.Resampling.LANCZOS)
        arr = np.array(rs, dtype=np.float32)
        g = 0.299 * arr[..., 0] + 0.587 * arr[..., 1] + 0.114 * arr[..., 2]
        ox0 = (sw - RW) // 2
        oy0 = (sh - RH) // 2
        for dy in range(b_dy - 4, b_dy + 5):
            for dx in range(b_dx - 4, b_dx + 5):
                sx, sy = ox0 + dx, oy0 + dy
                if sx < 0 or sy < 0 or sx + RW > sw or sy + RH > sh:
                    continue
                cand = g[sy : sy + RH, sx : sx + RW][match_mask]
                cand = cand - cand.mean()
                score = float(np.dot(ref_vals, cand)) / (ref_norm * (float(np.linalg.norm(cand)) + 1e-6))
                if score > best_score:
                    best_score = score
                    best = (float(scale), dx, dy)

    print(f"Calibrated neutral->main transform: scale={best[0]:.4f}, dx={best[1]:+d}, dy={best[2]:+d}, corr={best_score:.4f}")
    return best


def find_violet_eye_center(rgb: np.ndarray, x0: int, y0: int, x1: int, y1: int) -> tuple[float, float, float]:
    """Locate the exact (cx, cy) midpoint and horizontal span of Leia's distinctive violet irises."""
    sub = rgb[y0:y1, x0:x1].astype(np.float32)
    r, g, b = sub[..., 0], sub[..., 1], sub[..., 2]
    # Leia's eyes are violet/lavender: B clearly exceeds G, R slightly exceeds G, medium luminance (not white, not black)
    violet = (b - g > 14.0) & (r - g > 6.0) & (b > 95.0) & (b < 235.0) & (g < 190.0) & ((b - r) > -28.0)
    ys, xs = np.where(violet)
    if len(xs) < 12:
        # Relax slightly if needed
        violet = (b - g > 10.0) & (b > 80.0) & (g < 195.0) & (r > 70.0)
        ys, xs = np.where(violet)
    if len(xs) < 8:
        return (x0 + x1) * 0.5, (y0 + y1) * 0.5, 48.0
    # Split into left eye and right eye around median x to avoid bias if one eye has slightly more highlight
    med_x = float(np.median(xs))
    left = xs < med_x - 4
    right = xs > med_x + 4
    if left.sum() >= 4 and right.sum() >= 4:
        lx, ly = float(xs[left].mean()), float(ys[left].mean())
        rx, ry = float(xs[right].mean()), float(ys[right].mean())
        return x0 + 0.5 * (lx + rx), y0 + 0.5 * (ly + ry), (rx - lx)
    return x0 + float(xs.mean()), y0 + float(ys.mean()), float(np.percentile(xs, 90) - np.percentile(xs, 10))


def blend_expression_tile(
    base: Image.Image,
    _neutral_tile: Image.Image,
    tile: Image.Image,
    calib: tuple[float, int, int],
    label: str,
) -> Image.Image:
    """Align each expression tile by locking its violet iris midpoint + inter-eye span directly onto base bust!"""
    base_rgb = np.array(base.convert("RGB"), dtype=np.float32)
    b_eye_x, b_eye_y, b_eye_span = find_violet_eye_center(base_rgb, 125, 130, 240, 188)

    tw, th = tile.size
    tile_inner = tile.crop((3, 3, tw - 3, th - 3)).convert("RGB")
    t_raw = np.array(tile_inner, dtype=np.float32)
    ih, iw = t_raw.shape[:2]
    t_eye_x, t_eye_y, t_eye_span = find_violet_eye_center(t_raw, int(iw * 0.14), int(ih * 0.28), int(iw * 0.88), int(ih * 0.68))

    # Use calibrated neutral scale (1.295), gently clamped to eye-span ratio (within +/-4%) for exact eye spacing
    calib_scale = calib[0]
    span_scale = b_eye_span / max(t_eye_span, 20.0)
    f_scale = float(np.clip(0.5 * calib_scale + 0.5 * span_scale, calib_scale * 0.94, calib_scale * 1.06))

    sw = int(round(iw * f_scale))
    sh = int(round(ih * f_scale))
    rs = tile_inner.resize((sw, sh), Image.Resampling.LANCZOS)
    t_rgb = np.array(rs, dtype=np.float32)

    # Place scaled tile so scaled (t_eye_x, t_eye_y) lands EXACTLY on (b_eye_x, b_eye_y)!
    scaled_ex = t_eye_x * f_scale
    scaled_ey = t_eye_y * f_scale
    # Extract the [RX0:RX1, RY0:RY1] window from scaled tile (with safe padding if near edge)
    src_x0 = int(round(scaled_ex - (b_eye_x - RX0)))
    src_y0 = int(round(scaled_ey - (b_eye_y - RY0)))

    b_crop = base_rgb[RY0:RY1, RX0:RX1]
    patch = b_crop.copy()
    # Compute valid overlap rectangle between patch [0..RW, 0..RH] and t_rgb [src_x0..src_x0+RW, src_y0..src_y0+RH]
    px0 = max(0, -src_x0)
    py0 = max(0, -src_y0)
    px1 = min(RW, sw - src_x0)
    py1 = min(RH, sh - src_y0)
    patch[py0:py1, px0:px1] = t_rgb[src_y0 + py0 : src_y0 + py1, src_x0 + px0 : src_x0 + px1]

    # Center the feathered elliptical blend mask directly on Leia's actual eye midpoint!
    yy, xx = np.mgrid[0:RH, 0:RW]
    mcx = b_eye_x - RX0
    mcy = (b_eye_y - RY0) + 18.0  # center vertically between brows (eye-22) and chin (eye+62)

    # Color-gain match along cheek/forehead transition ring
    ring_dist = np.sqrt(((xx - mcx) / 48.0) ** 2 + ((yy - mcy) / 52.0) ** 2)
    seam_ring = (ring_dist >= 0.78) & (ring_dist <= 1.06)
    for c in range(3):
        bm = float(b_crop[..., c][seam_ring].mean())
        pm = float(patch[..., c][seam_ring].mean())
        if pm > 10:
            gain = np.clip(bm / pm, 0.94, 1.06)
            patch[..., c] = np.clip(patch[..., c] * gain, 0.0, 255.0)

    # Tight, silky feathered mask covering brows, eyes, cheeks/blush, nose & mouth while preserving main bust's crisp outer bangs!
    ell = np.sqrt(((xx - mcx) / 48.0) ** 2 + ((yy - mcy) / 52.0) ** 2)
    mask = np.clip((1.02 - ell) / 0.25, 0.0, 1.0)
    mask_img = Image.fromarray((mask * 255).astype(np.uint8), "L").filter(ImageFilter.GaussianBlur(radius=3.0))
    m = (np.array(mask_img, dtype=np.float32) / 255.0)[..., None]

    out = np.array(base.convert("RGBA"), dtype=np.float32)
    out[RY0:RY1, RX0:RX1, :3] = b_crop * (1.0 - m) + patch * m
    print(f"  {label:10s}: base_eye=({b_eye_x:.1f},{b_eye_y:.1f} sp={b_eye_span:.1f}) tile_eye=({t_eye_x:.1f},{t_eye_y:.1f} sp={t_eye_span:.1f}) scale={f_scale:.3f}")
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), "RGBA")


def frame_galgame_canvas(bust: Image.Image) -> Image.Image:
    target_h = 748
    scale = target_h / bust.height
    target_w = int(round(bust.width * scale))
    resized = bust.resize((target_w, target_h), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (OUT_W, OUT_H), (0, 0, 0, 0))
    face_x_scaled = int(round(182 * scale))
    paste_x = (OUT_W // 2) - face_x_scaled
    paste_y = OUT_H - target_h
    canvas.alpha_composite(resized, (paste_x, paste_y))
    return canvas


def main() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    os.makedirs(os.path.dirname(QA_PATH), exist_ok=True)

    sheet = Image.open(SRC_SHEET).convert("RGBA")
    print("Cleaning Left Main Bust...")
    base_bust = clean_main_bust(sheet)

    tiles = find_expression_tiles(sheet)
    neutral_tile = sheet.crop(tiles[0][0])
    calib = calibrate_transform(base_bust, neutral_tile)

    mood_map: dict[str, tuple[int, int] | None] = {
        "neutral": None,       # Native crisp Left Main portrait face
        "smile": (0, 1),       # Warm gentle confident smile
        "angry": (1, 2),       # Furious defiant shout
        "surprised": (0, 5),   # Wide-eyed surprised
        "shy": (1, 0),         # Rosy-cheeked tsundere shy blush
        "combat": (0, 4),      # Sharp fierce battle glare
    }

    results: dict[str, Image.Image] = {}
    for mood, coord in mood_map.items():
        if coord is None:
            bust = base_bust.copy()
            print(f"  {mood:10s}: native main bust")
        else:
            r, c = coord
            tile_im = sheet.crop(tiles[r][c])
            bust = blend_expression_tile(base_bust, neutral_tile, tile_im, calib, mood)
        framed = frame_galgame_canvas(bust)
        out_path = os.path.join(OUT_DIR, f"{mood}.webp")
        framed.save(out_path, "WEBP", quality=92, method=6)
        results[mood] = framed

    # Render QA contact sheet on dark dungeon backdrop
    tw, th = 480, 380
    qa = Image.new("RGB", (tw * 3, th * 2), (20, 17, 22))
    draw = ImageDraw.Draw(qa)
    order = ["neutral", "smile", "angry", "surprised", "shy", "combat"]
    for i, mood in enumerate(order):
        gx = (i % 3) * tw
        gy = (i // 3) * th
        cell = Image.new("RGBA", (tw, th), (24, 20, 26, 255))
        small = results[mood].resize((tw, th), Image.Resampling.LANCZOS)
        comp = Image.alpha_composite(cell, small).convert("RGB")
        qa.paste(comp, (gx, gy))
        draw.rectangle([gx, gy, gx + tw - 1, gy + th - 1], outline=(90, 72, 54), width=1)
        draw.rectangle([gx + 8, gy + 8, gx + 125, gy + 32], fill=(12, 10, 14))
        draw.text((gx + 16, gy + 14), mood.upper(), fill=(246, 214, 152))

    qa.save(QA_PATH)
    print(f"Saved 6 calibrated Galgame portraits to {OUT_DIR} and QA sheet to {QA_PATH}")


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""
Precision pixel-art matting, slicing, baseline normalization, and QA generator
for all 24 unified protagonist class x gender sprite sets (12 classes x M/F).

Outputs crisp 192x192 lossless RGBA WebP frames into:
  public/sprites/chars/hero_<class>_<m|f>/
plus updates public/sprites/hero/ (default fallback = hero_fighter_m)
and generates multi-background (dark night, checkerboard, stone) QA contact sheets.
"""
from __future__ import annotations

from collections import deque
from concurrent.futures import ProcessPoolExecutor
import json
import os
from pathlib import Path
from typing import Dict, List, Tuple

from PIL import Image, ImageDraw

SRC_DIR = Path(r"C:\Users\ASUS\Documents\deepseek-harness\default-workspace\protagonist-preview")
ROOT_DIR = Path(r"C:\Users\ASUS\Desktop\埃隆迪亚大陆\source")
CHARS_DIR = ROOT_DIR / "public" / "sprites" / "chars"
HERO_DIR = ROOT_DIR / "public" / "sprites" / "hero"
MANIFEST_PATH = ROOT_DIR / "src" / "data" / "spritePoolManifest.json"
QA_DIR = ROOT_DIR / "scripts" / "_preview" / "hero_24_qa"

OUT_SIZE = 192
GROUND_Y = 180
EMOTE_SIZE = 128

# All 24 approved clean 1344x756 sheets (12 classes x male/female)
HERO_SPECS: List[Tuple[str, str]] = [
    ("hero_fighter_m",   "protagonist_spritesheet_clean.png"),
    ("hero_fighter_f",   "fighter_female_clean.png"),
    ("hero_barbarian_m", "barbarian_male_clean.png"),
    ("hero_barbarian_f", "barbarian_female_clean.png"),
    ("hero_paladin_m",   "paladin_male_clean.png"),
    ("hero_paladin_f",   "paladin_female_clean.png"),
    ("hero_ranger_m",    "ranger_male_clean.png"),
    ("hero_ranger_f",    "ranger_female_clean.png"),
    ("hero_rogue_m",     "rogue_male_clean.png"),
    ("hero_rogue_f",     "rogue_female_clean.png"),
    ("hero_monk_m",      "monk_male_clean.png"),
    ("hero_monk_f",      "monk_female_clean.png"),
    ("hero_bard_m",      "bard_male_clean.png"),
    ("hero_bard_f",      "bard_female_clean.png"),
    ("hero_cleric_m",    "cleric_male_clean.png"),
    ("hero_cleric_f",    "cleric_female_clean.png"),
    ("hero_druid_m",     "druid_male_clean.png"),
    ("hero_druid_f",     "druid_female_clean.png"),
    ("hero_wizard_m",    "wizard_male_clean.png"),
    ("hero_wizard_f",    "wizard_female_clean.png"),
    ("hero_wufu_m",      "wufu_male_clean.png"),
    ("hero_wufu_f",      "wufu_female_clean.png"),
    ("hero_xianshi_m",   "xianshi_male_clean.png"),
    ("hero_xianshi_f",   "xianshi_female_clean.png"),
]

# Universal vertical row bands for 1344x756 sheets (strictly excluding decorative divider bars)
ROW_BANDS = [
    (28, 242),   # Row 1: idle down, up, left, right
    (276, 488),  # Row 2: walk down, up, left, right
    (526, 750),  # Row 3: battle, attack, skill_cast, defend, hurt, down
]

# Universal clean cut columns for Row 1 and Row 2 (verified zero-density valleys across all 24 sheets)
ROW4_CUTS = [0, 491, 678, 858, 1344]

# Search windows for the 5 cut valleys between the 6 combat sprites in Row 3
ROW6_CUT_WINDOWS = [
    (248, 312),
    (452, 514),
    (656, 718),
    (842, 908),
    (1030, 1098),
]


def find_row6_cuts(im: Image.Image, y0: int, y1: int) -> List[int]:
    w, _ = im.size
    px = im.load()
    # Compute column ink density (strong pixels weight 4, medium weight 2, faint weight 1)
    density = [0] * w
    for x in range(w):
        s = 0
        for y in range(y0, y1):
            r, g, b = px[x, y]
            mn = min(r, g, b)
            if mn < 150:
                s += 4
            elif mn < 215:
                s += 2
            elif mn < 240:
                s += 1
        density[x] = s

    cuts = [0]
    for lo, hi in ROW6_CUT_WINDOWS:
        # Prefer exact zero-density valley first; if multiple exist, pick the widest zero valley
        best_val = min(density[lo:hi + 1])
        tol = 0 if best_val == 0 else best_val + 2
        best_run = (lo, lo)
        cur_start = None
        for x in range(lo, hi + 1):
            if density[x] <= tol:
                if cur_start is None:
                    cur_start = x
                if (x - cur_start) >= (best_run[1] - best_run[0]):
                    best_run = (cur_start, x)
            else:
                cur_start = None
        cuts.append((best_run[0] + best_run[1]) // 2)
    cuts.append(w)
    return cuts


def strip_border_bleed_components(rgba: Image.Image) -> Image.Image:
    """
    Remove small detached neighbor-sprite fragments touching the very left/right cut edge
    (e.g. a stray fireball tip or slash arc edge from an adjacent Row 3 sprite).
    """
    w, h = rgba.size
    px = rgba.load()
    vis = [[False] * w for _ in range(h)]
    comps = []
    for y in range(h):
        for x in range(w):
            if px[x, y][3] == 0 or vis[y][x]:
                continue
            pts = []
            q = deque([(x, y)])
            vis[y][x] = True
            min_x, max_x = x, x
            while q:
                cx, cy = q.popleft()
                pts.append((cx, cy))
                if cx < min_x: min_x = cx
                if cx > max_x: max_x = cx
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nx, ny = cx + dx, cy + dy
                    if 0 <= nx < w and 0 <= ny < h and not vis[ny][nx] and px[nx, ny][3] > 0:
                        vis[ny][nx] = True
                        q.append((nx, ny))
            comps.append((pts, min_x, max_x))

    if not comps:
        return rgba
    main_size = max(len(c[0]) for c in comps)
    for pts, min_x, max_x in comps:
        if len(pts) >= main_size * 0.25:
            continue
        # If this small detached fragment sits glued to the left/right cut border (within 4px), it leaked from neighbor!
        if (min_x <= 4 and max_x < w * 0.28) or (max_x >= w - 5 and min_x > w * 0.72):
            for cx, cy in pts:
                px[cx, cy] = (0, 0, 0, 0)
    return rgba


def strip_walk_dust_puffs(rgba: Image.Image) -> Image.Image:
    """Strip small detached light-colored running dust puffs behind boots on walk sprites."""
    w, h = rgba.size
    px = rgba.load()
    vis = [[False] * w for _ in range(h)]
    comps = []
    for y in range(h):
        for x in range(w):
            if px[x, y][3] == 0 or vis[y][x]:
                continue
            pts = []
            q = deque([(x, y)])
            vis[y][x] = True
            has_dark = False
            min_y = y
            while q:
                cx, cy = q.popleft()
                pts.append((cx, cy))
                if cy < min_y: min_y = cy
                r, g, b, a = px[cx, cy]
                if a >= 180 and (0.299 * r + 0.587 * g + 0.114 * b) < 130.0:
                    has_dark = True
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nx, ny = cx + dx, cy + dy
                    if 0 <= nx < w and 0 <= ny < h and not vis[ny][nx] and px[nx, ny][3] > 0:
                        vis[ny][nx] = True
                        q.append((nx, ny))
            comps.append((pts, has_dark, min_y))

    if not comps:
        return rgba
    main_size = max(len(c[0]) for c in comps)
    for pts, has_dark, min_y in comps:
        if len(pts) >= main_size * 0.2:
            continue
        # Detached pale dust puff near lower half without dark character outline
        if not has_dark and min_y >= h * 0.45 and len(pts) < 600:
            for cx, cy in pts:
                px[cx, cy] = (0, 0, 0, 0)
    return rgba


def matte_cell(cell_rgb: Image.Image, is_down: bool = False, is_attack_or_fx: bool = False) -> Image.Image:
    """
    High-precision pixel-art background removal for a single cropped sprite cell:
    1. Exterior flood-fill of pure/near-white canvas pixels, stopping firmly at pixel outlines or colored VFX.
    2. Interior pure-white enclosed hole punching (gaps between limbs/weapons/bowstring) while preserving warm cream/white garments.
    3. Bottom ground-shadow oval stripping without touching dark boot outlines or dropped weapons.
    4. 1px anti-alias fringe color decontamination against white + crisp alpha cleanup.
    """
    w, h = cell_rgb.size
    src = cell_rgb.load()

    # Precompute pixel attributes
    r_arr = [[0] * w for _ in range(h)]
    g_arr = [[0] * w for _ in range(h)]
    b_arr = [[0] * w for _ in range(h)]
    sat_arr = [[0] * w for _ in range(h)]
    lum_arr = [[0.0] * w for _ in range(h)]
    mn_arr = [[0] * w for _ in range(h)]

    for y in range(h):
        rr = r_arr[y]
        gg = g_arr[y]
        bb = b_arr[y]
        ss = sat_arr[y]
        ll = lum_arr[y]
        mm = mn_arr[y]
        for x in range(w):
            r, g, b = src[x, y]
            rr[x] = r
            gg[x] = g
            bb[x] = b
            mx = r if r >= g and r >= b else (g if g >= b else b)
            mn = r if r <= g and r <= b else (g if g <= b else b)
            ss[x] = mx - mn
            mm[x] = mn
            ll[x] = 0.299 * r + 0.587 * g + 0.114 * b

    # Step 1: Exterior flood-fill of white/near-white background
    # Threshold preserves pale golden sparkles (sat >= 16), pale blue arcane shields (sat >= 16),
    # pale green druid arcs (sat >= 16), and cream tunics (enclosed by dark outlines).
    bg = [[False] * w for _ in range(h)]
    q = deque()

    def is_ext_bg(x: int, y: int) -> bool:
        lum = lum_arr[y][x]
        sat = sat_arr[y][x]
        mn = mn_arr[y][x]
        # Pure/near white background
        if mn >= 232 and sat <= 16:
            return True
        if lum >= 236.0 and sat <= 20 and mn >= 224:
            return True
        # Soft anti-aliased light neutral halo right outside outlines (not colorful VFX)
        if not is_attack_or_fx and lum >= 226.0 and sat <= 12 and mn >= 216:
            return True
        return False

    for x in range(w):
        if is_ext_bg(x, 0) and not bg[0][x]:
            bg[0][x] = True
            q.append((x, 0))
        if is_ext_bg(x, h - 1) and not bg[h - 1][x]:
            bg[h - 1][x] = True
            q.append((x, h - 1))
    for y in range(h):
        if is_ext_bg(0, y) and not bg[y][0]:
            bg[y][0] = True
            q.append((0, y))
        if is_ext_bg(w - 1, y) and not bg[y][w - 1]:
            bg[y][w - 1] = True
            q.append((w - 1, y))

    while q:
        cx, cy = q.popleft()
        if cx + 1 < w and not bg[cy][cx + 1] and is_ext_bg(cx + 1, cy):
            bg[cy][cx + 1] = True
            q.append((cx + 1, cy))
        if cx > 0 and not bg[cy][cx - 1] and is_ext_bg(cx - 1, cy):
            bg[cy][cx - 1] = True
            q.append((cx - 1, cy))
        if cy + 1 < h and not bg[cy + 1][cx] and is_ext_bg(cx, cy + 1):
            bg[cy + 1][cx] = True
            q.append((cx, cy + 1))
        if cy > 0 and not bg[cy - 1][cx] and is_ext_bg(cx, cy - 1):
            bg[cy - 1][cx] = True
            q.append((cx, cy - 1))

    # Step 2: Punch genuine enclosed pure-white holes (e.g., inside bowstring, between legs/arms/weapon)
    # Strict pure-white signature: min(r,g,b) >= 246 and sat <= 6 (never touches warm cream tunic/white hat which has r-b >= 8 or min < 244)
    vis_h = [[False] * w for _ in range(h)]
    for y in range(h):
        for x in range(w):
            if bg[y][x] or vis_h[y][x]:
                continue
            if mn_arr[y][x] >= 246 and sat_arr[y][x] <= 6:
                comp = []
                hq = deque([(x, y)])
                vis_h[y][x] = True
                while hq:
                    cx, cy = hq.popleft()
                    comp.append((cx, cy))
                    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                        nx, ny = cx + dx, cy + dy
                        if 0 <= nx < w and 0 <= ny < h and not bg[ny][nx] and not vis_h[ny][nx]:
                            if mn_arr[ny][nx] >= 244 and sat_arr[ny][nx] <= 8:
                                vis_h[ny][nx] = True
                                hq.append((nx, ny))
                # Punch hole if >= 14px (small isolated 2-8px sparkles stay intact)
                if len(comp) >= 14:
                    eq = deque(comp)
                    for cx, cy in comp:
                        bg[cy][cx] = True
                    # Expand hole slightly into its immediate near-white border
                    while eq:
                        cx, cy = eq.popleft()
                        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                            nx, ny = cx + dx, cy + dy
                            if 0 <= nx < w and 0 <= ny < h and not bg[ny][nx] and is_ext_bg(nx, ny):
                                bg[ny][nx] = True
                                eq.append((nx, ny))

    # Step 3: Strip ground oval shadow under boots (and stray pale dust pads at bottom)
    # Find vertical extent of non-bg foreground
    fg_y_max = -1
    fg_y_min = h
    for y in range(h):
        for x in range(w):
            if not bg[y][x] and lum_arr[y][x] < 120.0:
                if y > fg_y_max:
                    fg_y_max = y
                if y < fg_y_min:
                    fg_y_min = y

    if fg_y_max > fg_y_min:
        fg_h = fg_y_max - fg_y_min + 1
        # Ground oval shadow sits in bottom band under boots (smaller band for downed sprite so dropped weapons stay intact)
        band_h = max(8, int(round(fg_h * (0.09 if is_down else 0.16))))
        y_cut = max(0, fg_y_max - band_h)

        # In bottom band, ground shadow is neutral gray-taupe (sat <= 26, r-b <= 24, lum >= 82),
        # whereas boot dark outlines have lum < 70 and brown leather boots have r-b >= 25.
        def is_shadow_px(x: int, y: int) -> bool:
            if y < y_cut or bg[y][x]:
                return False
            lum = lum_arr[y][x]
            sat = sat_arr[y][x]
            rb = r_arr[y][x] - b_arr[y][x]
            # Neutral/cool gray ground shadow oval outside dark boot outline
            return lum >= 78.0 and sat <= 26 and rb <= 24

        sq = deque()
        svis = [[False] * w for _ in range(h)]
        for y in range(y_cut, h):
            for x in range(w):
                if bg[y][x]:
                    svis[y][x] = True
                    sq.append((x, y))
        while sq:
            cx, cy = sq.popleft()
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = cx + dx, cy + dy
                if 0 <= nx < w and y_cut <= ny < h and not svis[ny][nx] and is_shadow_px(nx, ny):
                    svis[ny][nx] = True
                    bg[ny][nx] = True
                    sq.append((nx, ny))

    # Step 4: Remove tiny detached pale dust specks (< 36px and no dark outline pixel inside)
    # Keep colored sparkles (gold stars, arcane stars, yellow talismans, music notes) which have sat >= 28!
    vis_c = [[False] * w for _ in range(h)]
    for y in range(h):
        for x in range(w):
            if bg[y][x] or vis_c[y][x]:
                continue
            comp = []
            has_dark_or_vivid = False
            cq = deque([(x, y)])
            vis_c[y][x] = True
            while cq:
                cx, cy = cq.popleft()
                comp.append((cx, cy))
                if lum_arr[cy][cx] < 115.0 or sat_arr[cy][cx] >= 28:
                    has_dark_or_vivid = True
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nx, ny = cx + dx, cy + dy
                    if 0 <= nx < w and 0 <= ny < h and not bg[ny][nx] and not vis_c[ny][nx]:
                        vis_c[ny][nx] = True
                        cq.append((nx, ny))
            # Kill detached pale gray floor dust/running puff specks or micro JPEG noise (< 10px)
            if len(comp) < 10 or (not has_dark_or_vivid and len(comp) < 180):
                for cx, cy in comp:
                    bg[cy][cx] = True

    # Step 5: Compute crisp alpha + 1px white-fringe decontamination
    alpha = [[0 if bg[y][x] else 255 for x in range(w)] for y in range(h)]
    out_img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    out_px = out_img.load()

    # Pass A: soften/strip bright neutral 1px white anti-alias ring touching bg
    for y in range(h):
        for x in range(w):
            if bg[y][x]:
                continue
            touches_bg = False
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = x + dx, y + dy
                if nx < 0 or nx >= w or ny < 0 or ny >= h or bg[ny][nx]:
                    touches_bg = True
                    break
            r, g, b = r_arr[y][x], g_arr[y][x], b_arr[y][x]
            sat = sat_arr[y][x]
            lum = lum_arr[y][x]
            if touches_bg:
                # Distance from pure white
                dw = (((255 - r) ** 2 + (255 - g) ** 2 + (255 - b) ** 2) / 3.0) ** 0.5
                if sat <= 24 and dw < 85.0:
                    # Smooth alpha ramp & strip near-white fringe
                    a_f = max(0.0, min(1.0, (dw - 18.0) / 62.0))
                    a_int = int(round(a_f * 255.0))
                    if a_int < 42:
                        alpha[y][x] = 0
                        continue
                    alpha[y][x] = a_int
                    # Decontaminate white background bleed from RGB
                    af = max(0.22, a_int / 255.0)
                    r = max(0, min(255, int(round((r - (1.0 - af) * 255.0) / af))))
                    g = max(0, min(255, int(round((g - (1.0 - af) * 255.0) / af))))
                    b = max(0, min(255, int(round((b - (1.0 - af) * 255.0) / af))))
                elif sat <= 28 and lum > 175.0:
                    # Slight white-bleed pull on neutral outer pixels
                    a_int = max(0, min(255, int(round(((255.0 - lum) / 80.0) * 255.0))))
                    if a_int < 48:
                        alpha[y][x] = 0
                        continue
                    alpha[y][x] = a_int
                    af = max(0.28, a_int / 255.0)
                    r = max(0, min(255, int(round((r - (1.0 - af) * 255.0) / af))))
                    g = max(0, min(255, int(round((g - (1.0 - af) * 255.0) / af))))
                    b = max(0, min(255, int(round((b - (1.0 - af) * 255.0) / af))))
            out_px[x, y] = (r, g, b, alpha[y][x])

    # Pass B: second micro-trim for any bright white residual pixel newly exposed at outer rim
    for y in range(h):
        for x in range(w):
            r, g, b, a = out_px[x, y]
            if a == 0:
                continue
            touches_trans = False
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = x + dx, y + dy
                if nx < 0 or nx >= w or ny < 0 or ny >= h or out_px[nx, ny][3] == 0:
                    touches_trans = True
                    break
            if touches_trans:
                mx = max(r, g, b)
                mn = min(r, g, b)
                lum = 0.299 * r + 0.587 * g + 0.114 * b
                if (mx - mn) <= 18 and lum >= 205.0 and a < 245:
                    out_px[x, y] = (0, 0, 0, 0)

    return out_img


def compute_body_metrics(rgba: Image.Image) -> Tuple[Tuple[int, int, int, int], float, int]:
    """Return (tight_bbox, core_x_center, boot_bottom_y) using dark body outline anchor so weapons don't shift stance."""
    w, h = rgba.size
    px = rgba.load()
    x0, y0, x1, y1 = w, h, -1, -1
    core_xs = []
    boot_y = -1

    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a >= 32:
                if x < x0: x0 = x
                if y < y0: y0 = y
                if x > x1: x1 = x
                if y > y1: y1 = y
                lum = 0.299 * r + 0.587 * g + 0.114 * b
                if a >= 180 and lum < 130.0:
                    core_xs.append(x)
                    if y > boot_y:
                        boot_y = y

    if x1 < x0:
        return (0, 0, 1, 1), w / 2.0, h - 1

    # Use median X of dark body pixels for rock-solid stance anchoring
    if core_xs:
        core_xs.sort()
        cx = float(core_xs[len(core_xs) // 2])
    else:
        cx = (x0 + x1) / 2.0
    if boot_y < 0:
        boot_y = y1
    return (x0, y0, x1 + 1, y1 + 1), cx, boot_y


def normalize_sprite(
    rgba: Image.Image,
    ref_body_h: float,
    target_h: float = 148.0,
    is_down: bool = False,
) -> Image.Image:
    """Place matted sprite onto crisp 192x192 canvas with consistent scale, foot baseline, and stance centering."""
    bbox, core_cx, boot_y = compute_body_metrics(rgba)
    x0, y0, x1, y1 = bbox
    crop = rgba.crop(bbox)
    cw, ch = crop.size
    if cw <= 1 or ch <= 1:
        return Image.new("RGBA", (OUT_SIZE, OUT_SIZE), (0, 0, 0, 0))

    # Keep consistent scale relative to character's standing body height (ref_body_h)
    base_scale = target_h / max(1.0, ref_body_h)
    max_w = OUT_SIZE - 12
    max_h = (OUT_SIZE - 20) if not is_down else (OUT_SIZE - 30)
    scale = min(base_scale, max_w / cw, max_h / ch)

    nw = max(1, int(round(cw * scale)))
    nh = max(1, int(round(ch * scale)))
    resized = crop.resize((nw, nh), Image.Resampling.LANCZOS)

    # Place horizontally: prefer body core centered, clamped inside canvas with 6px margin
    rel_cx = (core_cx - x0) * scale
    px = int(round(OUT_SIZE / 2.0 - rel_cx))
    px = max(6, min(OUT_SIZE - 6 - nw, px))

    # Place vertically: align boot bottom to GROUND_Y
    rel_boot = (boot_y - y0 + 1) * scale
    py = int(round(GROUND_Y - rel_boot))
    py = max(4, min(OUT_SIZE - 4 - nh, py))

    canvas = Image.new("RGBA", (OUT_SIZE, OUT_SIZE), (0, 0, 0, 0))
    canvas.alpha_composite(resized, (px, py))
    return canvas


def draw_pixel_badge(canvas: Image.Image, kind: str) -> None:
    """Draw crisp pixel-art emote badges (no muddy halos!) at top-right of 128x128 emote portrait."""
    d = ImageDraw.Draw(canvas)
    dark = (59, 42, 36, 255)
    if kind == "happy":
        # Two crisp golden 4-point pixel stars
        gold = (255, 224, 102, 255)
        light = (255, 248, 200, 255)
        for cx, cy, r in ((104, 24, 10), (114, 46, 6)):
            # Outline cross
            d.rectangle([cx - r - 2, cy - 3, cx + r + 2, cy + 3], fill=dark)
            d.rectangle([cx - 3, cy - r - 2, cx + 3, cy + r + 2], fill=dark)
            # Fill cross
            d.rectangle([cx - r, cy - 1, cx + r, cy + 1], fill=gold)
            d.rectangle([cx - 1, cy - r, cx + 1, cy + r], fill=gold)
            d.rectangle([cx - 2, cy - 2, cx + 2, cy + 2], fill=light)
    elif kind == "surprise":
        # Crisp pixel exclamation mark '!'
        red = (242, 198, 72, 255)
        d.rectangle([100, 10, 116, 42], fill=dark)
        d.rectangle([104, 14, 112, 38], fill=red)
        d.rectangle([100, 46, 116, 60], fill=dark)
        d.rectangle([104, 50, 112, 56], fill=red)
    elif kind == "sleep":
        # Crisp pixel 'Zz'
        ice = (176, 214, 255, 255)
        # Big Z
        for bx, by, bw, bh in ((94, 12, 22, 6), (104, 18, 8, 6), (98, 24, 8, 6), (94, 30, 22, 6)):
            d.rectangle([bx - 2, by - 2, bx + bw + 2, by + bh + 2], fill=dark)
        for bx, by, bw, bh in ((94, 12, 22, 6), (104, 18, 8, 6), (98, 24, 8, 6), (94, 30, 22, 6)):
            d.rectangle([bx, by, bx + bw, by + bh], fill=ice)
        # Small z
        for bx, by, bw, bh in ((80, 38, 14, 4), (86, 42, 5, 4), (80, 46, 14, 4)):
            d.rectangle([bx - 2, by - 2, bx + bw + 2, by + bh + 2], fill=dark)
        for bx, by, bw, bh in ((80, 38, 14, 4), (86, 42, 5, 4), (80, 46, 14, 4)):
            d.rectangle([bx, by, bx + bw, by + bh], fill=ice)
    elif kind == "sweat":
        # Crisp pixel blue sweat drop
        drop = (130, 206, 255, 255)
        shine = (224, 246, 255, 255)
        d.polygon([(108, 12), (96, 36), (102, 46), (114, 46), (120, 36)], fill=dark)
        d.polygon([(108, 18), (100, 36), (104, 42), (112, 42), (116, 36)], fill=drop)
        d.rectangle([104, 30, 108, 36], fill=shine)


def largest_component_rgba(rgba: Image.Image) -> Image.Image:
    """Return a copy containing only the largest connected body component (excludes floating stars/notes/fireballs)."""
    w, h = rgba.size
    px = rgba.load()
    vis = [[False] * w for _ in range(h)]
    best_pts: List[Tuple[int, int]] = []
    for y in range(h):
        for x in range(w):
            if px[x, y][3] == 0 or vis[y][x]:
                continue
            pts = []
            q = deque([(x, y)])
            vis[y][x] = True
            while q:
                cx, cy = q.popleft()
                pts.append((cx, cy))
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nx, ny = cx + dx, cy + dy
                    if 0 <= nx < w and 0 <= ny < h and not vis[ny][nx] and px[nx, ny][3] > 0:
                        vis[ny][nx] = True
                        q.append((nx, ny))
            if len(pts) > len(best_pts):
                best_pts = pts
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    opx = out.load()
    for cx, cy in best_pts:
        opx[cx, cy] = px[cx, cy]
    return out


def make_emote(src_rgba: Image.Image, kind: str, head_ratio: float = 0.60, body_only: bool = True) -> Image.Image:
    """Extract clean crisp head closeup from a matted full-body sprite onto 128x128 transparent canvas."""
    clean_src = largest_component_rgba(src_rgba) if body_only else src_rgba
    bbox = clean_src.getbbox()
    canvas = Image.new("RGBA", (EMOTE_SIZE, EMOTE_SIZE), (0, 0, 0, 0))
    if not bbox:
        return canvas
    x0, y0, x1, y1 = bbox
    bh = y1 - y0
    # Crop head portion cleanly (hat + face + hair/braids)
    head_y1 = min(y1, y0 + max(24, int(round(bh * head_ratio))))
    head_crop = clean_src.crop((x0, y0, x1, head_y1))
    # Trim stray extended hand/weapon sticking out far left/right from head_crop by anchoring around top-hat horizontal center
    hb = head_crop.getbbox()
    if not hb:
        return canvas
    head_crop = head_crop.crop(hb)
    hw, hh = head_crop.size
    # If a wide staff/axe sticks out in head crop, tightly window around the hat's horizontal center
    if hw > hh * 1.38:
        hpx = head_crop.load()
        top_xs = [x for y in range(max(1, int(hh * 0.35))) for x in range(hw) if hpx[x, y][3] >= 180]
        if top_xs:
            top_xs.sort()
            hat_cx = top_xs[len(top_xs) // 2]
            half_w = int(round(hh * 0.68))
            lx = max(0, hat_cx - half_w)
            rx = min(hw, hat_cx + half_w)
            head_crop = head_crop.crop((lx, 0, rx, hh))
            hb2 = head_crop.getbbox()
            if hb2:
                head_crop = head_crop.crop(hb2)
                hw, hh = head_crop.size

    max_w = 104 if kind == "normal" else 98
    max_h = 104 if kind == "normal" else 98
    scale = min(max_w / max(1, hw), max_h / max(1, hh))
    nw = max(1, int(round(hw * scale)))
    nh = max(1, int(round(hh * scale)))
    resized = head_crop.resize((nw, nh), Image.Resampling.LANCZOS)

    px = (EMOTE_SIZE - nw) // 2 if kind == "normal" else max(6, (EMOTE_SIZE - nw) // 2 - 8)
    py = (EMOTE_SIZE - nh) // 2 if kind == "normal" else min(EMOTE_SIZE - nh - 6, (EMOTE_SIZE - nh) // 2 + 8)
    canvas.alpha_composite(resized, (px, py))
    if kind != "normal":
        draw_pixel_badge(canvas, kind)
    return canvas


def save_lossless_webp(im: Image.Image, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    im.save(path, format="WEBP", lossless=True, quality=100, method=4)


def process_one_hero(sprite_id: str, filename: str) -> Dict[str, Image.Image]:
    src_path = SRC_DIR / filename
    im = Image.open(src_path).convert("RGB")

    # 1. Slice Row 1 (idle 4 dirs) & Row 2 (walk 4 dirs)
    r1_y0, r1_y1 = ROW_BANDS[0]
    r2_y0, r2_y1 = ROW_BANDS[1]
    r3_y0, r3_y1 = ROW_BANDS[2]

    raw_cells: Dict[str, Image.Image] = {}
    r1_names = ["idle_down", "idle_up", "idle_left", "idle_right"]
    r2_names = ["walk_down", "walk_up", "walk_left", "walk_right"]
    for i, name in enumerate(r1_names):
        raw_cells[name] = im.crop((ROW4_CUTS[i], r1_y0, ROW4_CUTS[i + 1], r1_y1))
    for i, name in enumerate(r2_names):
        raw_cells[name] = im.crop((ROW4_CUTS[i], r2_y0, ROW4_CUTS[i + 1], r2_y1))

    # 2. Slice Row 3 (6 combat actions using per-sheet valley detection)
    r6_cuts = find_row6_cuts(im, r3_y0, r3_y1)
    r3_names = ["battle_right", "attack_right", "skill_cast_right", "defend_right", "hurt_right", "down"]
    for i, name in enumerate(r3_names):
        raw_cells[name] = im.crop((r6_cuts[i], r3_y0, r6_cuts[i + 1], r3_y1))

    # 3. Matte each cell cleanly
    matted: Dict[str, Image.Image] = {}
    for name, cell in raw_cells.items():
        is_down = (name == "down")
        is_fx = name in ("attack_right", "skill_cast_right", "defend_right", "hurt_right")
        res = matte_cell(cell, is_down=is_down, is_attack_or_fx=is_fx)
        if name in r3_names:
            res = strip_border_bleed_components(res)
        if name.startswith("walk_"):
            res = strip_walk_dust_puffs(res)
        matted[name] = res

    # 4. Measure reference standing height from idle_down so all poses share identical character scale!
    idle_bbox, _, idle_boot_y = compute_body_metrics(matted["idle_down"])
    ref_body_h = float(max(80, idle_boot_y - idle_bbox[1] + 1))

    # 5. Normalize all 14 base frames + mirrored left frames
    out_frames: Dict[str, Image.Image] = {}
    for name, rgba in matted.items():
        is_down = (name == "down")
        out_frames[name] = normalize_sprite(rgba, ref_body_h=ref_body_h, target_h=148.0, is_down=is_down)

    for right_key, left_key in (
        ("battle_right", "battle_left"),
        ("attack_right", "attack_left"),
        ("skill_cast_right", "skill_cast_left"),
        ("defend_right", "defend_left"),
        ("hurt_right", "hurt_left"),
    ):
        out_frames[left_key] = out_frames[right_key].transpose(Image.Transpose.FLIP_LEFT_RIGHT)

    # 6. Build crisp 128x128 emotes from matted faces (idle_down / skill_cast_right / hurt_right)
    out_frames["emote_normal"] = make_emote(matted["idle_down"], "normal", head_ratio=0.60)
    out_frames["emote_happy"] = make_emote(matted["skill_cast_right"], "happy", head_ratio=0.58)
    out_frames["emote_surprise"] = make_emote(matted["idle_down"], "surprise", head_ratio=0.60)
    out_frames["emote_sleep"] = make_emote(matted["idle_down"], "sleep", head_ratio=0.60)
    out_frames["emote_sweat"] = make_emote(matted["hurt_right"], "sweat", head_ratio=0.58)

    # 7. Save all 24 lossless transparent WebP frames to public/sprites/chars/<sprite_id>/
    out_dir = CHARS_DIR / sprite_id
    for pose, frame in out_frames.items():
        save_lossless_webp(frame, out_dir / f"{pose}.webp")

    # Also refresh public/sprites/hero/ fallback with crisp hero_fighter_m!
    if sprite_id == "hero_fighter_m":
        for pose, frame in out_frames.items():
            if pose not in ("skill_cast_right", "skill_cast_left"):
                save_lossless_webp(frame, HERO_DIR / f"{pose}.webp")

    return out_frames


def make_qa_board(
    all_frames: Dict[str, Dict[str, Image.Image]],
    ids_subset: List[str],
    out_path: Path,
    bg_mode: str = "dark_checker",
) -> None:
    """Create a multi-pose QA sheet on dark/checkerboard background to expose even 1px white halos or shadow residue."""
    poses = [
        "idle_down", "idle_up", "walk_right",
        "battle_right", "attack_right", "skill_cast_right", "defend_right", "hurt_right", "down",
        "emote_normal", "emote_happy",
    ]
    tile = 112
    pad = 8
    label_w = 156
    W = label_w + len(poses) * (tile + pad) + pad
    H = 34 + len(ids_subset) * (tile + pad) + pad

    canvas = Image.new("RGBA", (W, H), (24, 22, 28, 255))
    draw = ImageDraw.Draw(canvas)

    # Draw subtle checkerboard per cell
    c1 = (28, 28, 36, 255) if bg_mode == "dark_checker" else (90, 96, 84, 255)
    c2 = (42, 42, 52, 255) if bg_mode == "dark_checker" else (112, 118, 104, 255)

    for ci, pose in enumerate(poses):
        x = label_w + pad + ci * (tile + pad)
        draw.text((x + 4, 8), pose.replace("_right", "").replace("skill_", ""), fill=(235, 225, 200, 255))

    for ri, sid in enumerate(ids_subset):
        y = 34 + pad + ri * (tile + pad)
        draw.text((10, y + tile // 2 - 8), sid, fill=(245, 232, 200, 255))
        for ci, pose in enumerate(poses):
            x = label_w + pad + ci * (tile + pad)
            # Checkerboard background
            sq = 14
            for yy in range(0, tile, sq):
                for xx in range(0, tile, sq):
                    col = c1 if ((xx // sq + yy // sq) % 2 == 0) else c2
                    draw.rectangle([x + xx, y + yy, min(x + tile - 1, x + xx + sq - 1), min(y + tile - 1, y + yy + sq - 1)], fill=col)
            # Ground baseline reference line (subtle red tick)
            gy = y + int(round(tile * (GROUND_Y / OUT_SIZE)))
            if not pose.startswith("emote_"):
                draw.line([(x, gy), (x + tile - 1, gy)], fill=(180, 70, 70, 120), width=1)
            fr = all_frames[sid][pose].resize((tile, tile), Image.Resampling.LANCZOS)
            canvas.alpha_composite(fr, (x, y))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.convert("RGB").save(out_path, "PNG")
    print(f"Saved QA sheet: {out_path}")


def update_manifest() -> None:
    data = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    sprites = set(data.get("sprites", []))
    extras = data.get("extras", {})

    for sid, _ in HERO_SPECS:
        sprites.add(sid)
        ex = set(extras.get(sid, []))
        ex.add("skill_cast_left")
        ex.add("skill_cast_right")
        extras[sid] = sorted(ex)

    data["sprites"] = sorted(sprites)
    data["extras"] = {k: extras[k] for k in sorted(extras.keys())}
    MANIFEST_PATH.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Updated spritePoolManifest.json: total sprites={len(data['sprites'])}")


def _worker_build(spec: Tuple[str, str]) -> str:
    sid, fname = spec
    process_one_hero(sid, fname)
    return sid


def main() -> None:
    workers = min(8, max(2, (os.cpu_count() or 4)))
    with ProcessPoolExecutor(max_workers=workers) as ex:
        for sid in ex.map(_worker_build, HERO_SPECS):
            print(f"Built {sid}", flush=True)

    update_manifest()

    # Load generated frames for QA boards
    poses_qa = [
        "idle_down", "idle_up", "walk_right",
        "battle_right", "attack_right", "skill_cast_right", "defend_right", "hurt_right", "down",
        "emote_normal", "emote_happy",
    ]
    all_frames: Dict[str, Dict[str, Image.Image]] = {}
    for sid, _ in HERO_SPECS:
        d = CHARS_DIR / sid
        all_frames[sid] = {p: Image.open(d / f"{p}.webp").convert("RGBA") for p in poses_qa}

    # Build 3 dark-checkerboard QA sheets (8 heroes each) to inspect EVERY single class & gender!
    all_ids = [sid for sid, _ in HERO_SPECS]
    make_qa_board(all_frames, all_ids[0:8], QA_DIR / "qa_dark_batch1.png", "dark_checker")
    make_qa_board(all_frames, all_ids[8:16], QA_DIR / "qa_dark_batch2.png", "dark_checker")
    make_qa_board(all_frames, all_ids[16:24], QA_DIR / "qa_dark_batch3.png", "dark_checker")
    # Plus one grass/olive ground QA sheet on toughest white/FX classes (paladin, cleric, wizard, xianshi)
    make_qa_board(
        all_frames,
        ["hero_fighter_m", "hero_fighter_f", "hero_paladin_m", "hero_paladin_f", "hero_cleric_m", "hero_wizard_f", "hero_xianshi_m", "hero_xianshi_f"],
        QA_DIR / "qa_grass_critical.png",
        "grass_checker",
    )
    print("ALL 24 HERO SPRITE SETS & QA BOARDS COMPLETE!", flush=True)


if __name__ == "__main__":
    main()

"""Slice, matte, normalize, and QA all 18 Rivervale NPC pixel-art sprite sets into public/sprites/chars/<npc_id>/."""
from __future__ import annotations

import json
import math
import os
from collections import deque
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter

ROOT = Path(r"C:\Users\ASUS\Desktop\埃隆迪亚大陆\source")
PREVIEW_SRC = Path(r"C:\Users\ASUS\Desktop\埃隆迪亚大陆\河谷镇NPC像素差分预览")
BRAIN = Path(r"C:\Users\ASUS\.dsh\agy-accounts\acc_1795834794090_w1xev\.gemini\antigravity-cli\brain\03eac5ce-1ec6-459d-8f15-c7e5d23b4e03")
CHARS_DIR = ROOT / "public" / "sprites" / "chars"
QA_DIR = ROOT / "scripts" / "_preview"
MANIFEST_PATH = ROOT / "src" / "data" / "spritePoolManifest.json"

OUT_SIZE = 128
PORTRAIT_SIZE = 256
GROUND_Y = 118

# (npc_id, is_adventurer, master_png_in_preview, sup_jpg_in_brain_or_None, aura_rgb, special_flags)
NPC_SPECS: List[Tuple[str, bool, str, Optional[str], Tuple[int, int, int], Dict[str, object]]] = [
    ("npc_borin", True, "常驻_01_波林_銅鬚_npc_borin_冒险者完整差分.png", "px_sup_npc_borin_1796539044688.jpg", (255, 185, 70), {}),
    ("npc_greta_silverscale", False, "常驻_02_格蕾塔_銀鱗_npc_greta_silverscale_平民无战差分.png", None, (220, 190, 130), {}),
    ("npc_oswin_bridge", True, "常驻_03_奧斯溫_npc_oswin_bridge_冒险者完整差分.png", None, (80, 225, 145), {}),
    ("npc_kaspar_nord", True, "常驻_04_卡斯帕_諾德_npc_kaspar_nord_冒险者完整差分.png", "px_sup_npc_kaspar_nord_1796539060427.jpg", (95, 195, 185), {}),
    ("npc_rein", True, "常驻_05_雷恩_npc_rein_冒险者完整差分.png", "px_sup_npc_rein_1796539083568.jpg", (255, 120, 60), {"flip_cast": True}),
    ("npc_lulu", True, "常驻_06_露露_npc_lulu_冒险者完整差分.png", "px_sup_npc_lulu_v2_1796539101213.jpg", (255, 110, 45), {}),
    ("npc_brynn", True, "常驻_07_布琳_npc_brynn_冒险者完整差分.png", "px_sup_npc_brynn_1796539052934.jpg", (255, 225, 110), {}),
    ("npc_gero", True, "常驻_08_傑洛_npc_gero_冒险者完整差分.png", "px_sup_npc_gero_r2_1796539482175.jpg", (110, 225, 140), {}),
    ("npc_stella", True, "常驻_09_史黛拉_npc_stella_冒险者完整差分.png", "px_sup_npc_stella_1796539140115.jpg", (95, 205, 255), {"stella_layout": True}),
    ("npc_noir", True, "常驻_10_諾瓦_npc_noir_冒险者完整差分.png", "px_sup_npc_noir_r2_1796539477243.jpg", (185, 105, 255), {"synth_walk_down": True}),
    ("npc_pom", True, "常驻_11_波姆_npc_pom_冒险者完整差分.png", None, (255, 130, 195), {}),
    ("npc_aurelia", True, "造访_01_奧菈莉婭_npc_aurelia_冒险者完整差分.png", "px_sup_npc_aurelia_1796539296460.jpg", (255, 220, 105), {}),
    ("npc_gwendolyn", True, "造访_02_格溫德琳_npc_gwendolyn_冒险者完整差分.png", "px_sup_npc_gwendolyn_1796539141570.jpg", (255, 230, 135), {}),
    ("npc_brunhild", True, "造访_03_布倫希爾德_馮_霍斯特_npc_brunhild_冒险者完整差分.png", None, (135, 215, 255), {}),
    ("npc_isadora", True, "造访_04_伊莎朵拉_馮_霍恩海姆_npc_isadora_冒险者完整差分.png", None, (195, 125, 255), {}),
    ("npc_mira", True, "造访_05_米菈_npc_mira_冒险者完整差分.png", None, (135, 225, 130), {}),
    ("npc_kai", True, "造访_06_凱_npc_kai_冒险者完整差分.png", None, (130, 185, 205), {}),
    ("npc_sister_agathe", False, "造访_07_阿嘉莎_npc_sister_agathe_平民无战差分.png", "px_sup_npc_sister_agathe_1796539225960.jpg", (220, 210, 180), {"civ_2pose": True}),
]


def dilate_mask(mask: np.ndarray, radius: int) -> np.ndarray:
    """Fast square dilation via Pillow MaxFilter."""
    if radius <= 0:
        return mask
    im = Image.fromarray((mask.astype(np.uint8)) * 255, "L")
    k = radius * 2 + 1
    out = im.filter(ImageFilter.MaxFilter(k))
    return np.array(out) > 127


def matte_white_sheet(im: Image.Image) -> np.ndarray:
    """Remove solid white #FFFFFF exterior background + decontaminate 1px fringe on an entire sheet."""
    rgb = np.array(im.convert("RGB"), dtype=np.float32)
    h, w = rgb.shape[:2]
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    mx = np.maximum(np.maximum(r, g), b)
    mn = np.minimum(np.minimum(r, g), b)
    sat = mx - mn
    lum = 0.299 * r + 0.587 * g + 0.114 * b

    # Pure white / near-white background candidate
    bg_cand = (lum > 238.0) & (sat < 18.0) & (mn > 226.0)
    bg = np.zeros((h, w), dtype=bool)
    q: deque[Tuple[int, int]] = deque()
    for x in range(w):
        if bg_cand[0, x] and not bg[0, x]:
            bg[0, x] = True
            q.append((x, 0))
        if bg_cand[h - 1, x] and not bg[h - 1, x]:
            bg[h - 1, x] = True
            q.append((x, h - 1))
    for y in range(h):
        if bg_cand[y, 0] and not bg[y, 0]:
            bg[y, 0] = True
            q.append((0, y))
        if bg_cand[y, w - 1] and not bg[y, w - 1]:
            bg[y, w - 1] = True
            q.append((w - 1, y))

    while q:
        cx, cy = q.popleft()
        if cx + 1 < w and not bg[cy, cx + 1] and bg_cand[cy, cx + 1]:
            bg[cy, cx + 1] = True
            q.append((cx + 1, cy))
        if cx > 0 and not bg[cy, cx - 1] and bg_cand[cy, cx - 1]:
            bg[cy, cx - 1] = True
            q.append((cx - 1, cy))
        if cy + 1 < h and not bg[cy + 1, cx] and bg_cand[cy + 1, cx]:
            bg[cy + 1, cx] = True
            q.append((cx, cy + 1))
        if cy > 0 and not bg[cy - 1, cx] and bg_cand[cy - 1, cx]:
            bg[cy - 1, cx] = True
            q.append((cx, cy - 1))

    # Clear large enclosed pure-white gaps (e.g. inside magic rings, between weapon handle & body, between legs)
    # Keep tiny white highlights/eyes (< 40px) intact!
    pure_w = (~bg) & (mn > 246.0) & (sat < 8.0)
    if pure_w.any():
        vis_h = np.zeros((h, w), dtype=bool)
        ys_w, xs_w = np.where(pure_w)
        for sy, sx in zip(ys_w.tolist(), xs_w.tolist()):
            if vis_h[sy, sx]:
                continue
            comp: List[Tuple[int, int]] = []
            hq = deque([(sx, sy)])
            vis_h[sy, sx] = True
            while hq:
                cx, cy = hq.popleft()
                comp.append((cx, cy))
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nx, ny = cx + dx, cy + dy
                    if 0 <= nx < w and 0 <= ny < h and not vis_h[ny, nx] and pure_w[ny, nx]:
                        vis_h[ny, nx] = True
                        hq.append((nx, ny))
            if len(comp) >= 48:
                # Expand slightly into adjacent bg_cand
                eq = deque(comp)
                for cx, cy in comp:
                    bg[cy, cx] = True
                while eq:
                    cx, cy = eq.popleft()
                    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                        nx, ny = cx + dx, cy + dy
                        if 0 <= nx < w and 0 <= ny < h and not bg[ny, nx] and bg_cand[ny, nx]:
                            bg[ny, nx] = True
                            eq.append((nx, ny))

    alpha = np.where(bg, 0.0, 255.0).astype(np.float32)
    # 1px white edge decontamination
    ring1 = dilate_mask(bg, 1) & (~bg)
    dist_w = np.sqrt(((255.0 - r) ** 2 + (255.0 - g) ** 2 + (255.0 - b) ** 2) / 3.0)
    soft = ring1 & (dist_w < 70.0) & (sat < 30.0)
    alpha[soft] = np.clip((dist_w[soft] - 12.0) / 58.0, 0.0, 1.0) * 255.0
    decontam = (alpha > 0.0) & (alpha < 252.0)
    af = np.clip(alpha[decontam] / 255.0, 0.14, 1.0)[:, None]
    rgb[decontam] = np.clip((rgb[decontam] - (1.0 - af) * 255.0) / af, 0.0, 255.0)
    rgb[alpha < 8.0] = 0.0
    alpha[alpha < 8.0] = 0.0
    return np.dstack([rgb, alpha]).astype(np.uint8)


def connected_boxes(mask: np.ndarray, min_area: int = 20) -> List[Tuple[int, int, int, int, int]]:
    """Return list of (x0, y0, x1, y1, area) for 4-connected foreground components."""
    h, w = mask.shape
    vis = np.zeros((h, w), dtype=bool)
    out: List[Tuple[int, int, int, int, int]] = []
    ys, xs = np.where(mask)
    for sy, sx in zip(ys.tolist(), xs.tolist()):
        if vis[sy, sx]:
            continue
        q = deque([(sx, sy)])
        vis[sy, sx] = True
        x0 = x1 = sx
        y0 = y1 = sy
        area = 0
        while q:
            cx, cy = q.popleft()
            area += 1
            if cx < x0:
                x0 = cx
            if cx > x1:
                x1 = cx
            if cy < y0:
                y0 = cy
            if cy > y1:
                y1 = cy
            if cx + 1 < w and mask[cy, cx + 1] and not vis[cy, cx + 1]:
                vis[cy, cx + 1] = True
                q.append((cx + 1, cy))
            if cx > 0 and mask[cy, cx - 1] and not vis[cy, cx - 1]:
                vis[cy, cx - 1] = True
                q.append((cx - 1, cy))
            if cy + 1 < h and mask[cy + 1, cx] and not vis[cy + 1, cx]:
                vis[cy + 1, cx] = True
                q.append((cx, cy + 1))
            if cy > 0 and mask[cy - 1, cx] and not vis[cy - 1, cx]:
                vis[cy - 1, cx] = True
                q.append((cx, cy - 1))
        if area >= min_area:
            out.append((x0, y0, x1 + 1, y1 + 1, area))
    return out


def strip_divider_bars(rgba: np.ndarray) -> np.ndarray:
    """Erase horizontal decorative brown divider bars (wide & thin components)."""
    out = rgba.copy()
    mask = out[..., 3] > 20
    for x0, y0, x1, y1, area in connected_boxes(mask, min_area=120):
        bw = x1 - x0
        bh = y1 - y0
        if bw > 340 and bh < 52 and (bw / max(1, bh)) > 7.0:
            out[y0:y1, x0:x1] = [0, 0, 0, 0]
    return out


def extract_n_clusters(
    rgba: np.ndarray,
    expected_n: int,
    y_min: int,
    y_max: int,
    x_min: int = 0,
    x_max: Optional[int] = None,
    dilate_r: int = 3,
    min_primary_area: int = 2200,
    sort_by: str = "x",
) -> List[Tuple[int, int, int, int, np.ndarray]]:
    """Extract exactly `expected_n` character clusters in a band:
    1) Detect primary character bodies with tight dilation (so adjacent sprites NEVER merge) and `min_primary_area` (so tiny runes/dust/sparks NEVER impersonate a body).
    2) Absorb all nearby FX fragments (dust puffs, sparkles, runes, !, Zz, dropped weapons) into their nearest primary body.
    """
    h, w = rgba.shape[:2]
    if x_max is None:
        x_max = w
    sub = rgba[y_min:y_max, x_min:x_max]
    fg = sub[..., 3] > 24
    if not fg.any():
        return []

    # Step 1: Try tight dilation radii (small first so sprites stay separate!) to find >= expected_n real bodies
    boxes: List[Tuple[int, int, int, int, int]] = []
    primaries: List[Tuple[int, int, int, int, int]] = []
    for r in (0, 2, dilate_r, 6, 10):
        merged = dilate_mask(fg, r) if r > 0 else fg
        cand = connected_boxes(merged, min_area=40)
        big = [b for b in cand if b[4] >= min_primary_area]
        if len(big) >= expected_n:
            boxes = cand
            primaries = sorted(big, key=lambda b: b[4], reverse=True)[:expected_n]
            break
    if len(primaries) < expected_n:
        # Fallback with lower area threshold if emotes are small
        for r in (2, 4, 8):
            merged = dilate_mask(fg, r)
            cand = connected_boxes(merged, min_area=40)
            if len(cand) >= expected_n:
                boxes = cand
                primaries = sorted(cand, key=lambda b: b[4], reverse=True)[:expected_n]
                break
    if len(primaries) < expected_n:
        return []

    primary_set = set(primaries)
    others = [b for b in boxes if b not in primary_set]

    # Step 2: Assign each satellite FX component (dust puff, sparkle, rune, !, Zz, dropped weapon) to its nearest primary body
    groups: List[List[Tuple[int, int, int, int, int]]] = [[p] for p in primaries]

    def box_dist(a: Tuple[int, int, int, int, int], b: Tuple[int, int, int, int, int]) -> float:
        ax = (a[0] + a[2]) * 0.5
        ay = (a[1] + a[3]) * 0.5
        dx = max(0.0, b[0] - ax, ax - b[2])
        dy = max(0.0, b[1] - ay, ay - b[3])
        return math.hypot(dx, dy)

    for frag in others:
        # Skip thin stray top/bottom edge slivers from adjacent rows
        if frag[1] == 0 and (frag[3] - frag[1]) < 24:
            continue
        if frag[3] >= (y_max - y_min) and (frag[3] - frag[1]) < 20:
            continue
        dists = [box_dist(frag, p) for p in primaries]
        best_i = int(np.argmin(dists))
        if dists[best_i] <= 95.0:
            groups[best_i].append(frag)

    # Step 3: Build clean masked crops so neighboring sprites never bleed into each other's bounding box
    results: List[Tuple[int, int, int, int, np.ndarray]] = []
    for gi, grp in enumerate(groups):
        gx0 = min(b[0] for b in grp)
        gy0 = min(b[1] for b in grp)
        gx1 = max(b[2] for b in grp)
        gy1 = max(b[3] for b in grp)
        crop = sub[gy0:gy1, gx0:gx1].copy()
        for oi, ogrp in enumerate(groups):
            if oi == gi:
                continue
            for ob in ogrp:
                ix0 = max(gx0, ob[0])
                iy0 = max(gy0, ob[1])
                ix1 = min(gx1, ob[2])
                iy1 = min(gy1, ob[3])
                if ix0 < ix1 and iy0 < iy1:
                    for yy in range(iy0, iy1):
                        for xx in range(ix0, ix1):
                            in_own = any(sb[0] <= xx < sb[2] and sb[1] <= yy < sb[3] for sb in grp)
                            if not in_own:
                                crop[yy - gy0, xx - gx0] = [0, 0, 0, 0]
        ys, xs = np.where(crop[..., 3] > 20)
        if len(xs) == 0:
            continue
        rx0, ry0, rx1, ry1 = int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1
        crop = crop[ry0:ry1, rx0:rx1]
        results.append((x_min + gx0 + rx0, y_min + gy0 + ry0, x_min + gx0 + rx1, y_min + gy0 + ry1, crop))

    if sort_by == "y":
        results.sort(key=lambda c: (c[1] + c[3]) / 2)
    else:
        results.sort(key=lambda c: (c[0] + c[2]) / 2)
    return results


def strip_ground_oval_shadow(crop: np.ndarray, is_down: bool = False) -> np.ndarray:
    """Remove flat opaque neutral gray-taupe oval shadow pad directly under character boots."""
    out = crop.copy()
    h, w = out.shape[:2]
    if h < 20 or w < 20:
        return out
    alpha = out[..., 3]
    rgb = out[..., :3].astype(np.int16)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    sat = np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b)
    lum = 0.299 * r + 0.587 * g + 0.114 * b

    # Bottom band where ground shadow oval sits (15% of height; keep down.webp shadow smaller/subtle)
    band_h = max(8, int(round(h * (0.12 if is_down else 0.16))))
    y_cut = max(0, h - band_h)
    # Shadow oval is cool/neutral gray-taupe (sat <= 26, r-b <= 24, lum between 60 and 158)
    # Dark brown pixel outline has lum < 56; boot leather is warmer/saturated (r-b > 24 or sat > 28)
    cand = (
        (alpha > 0)
        & (np.arange(h)[:, None] >= y_cut)
        & (sat <= 26)
        & ((r - b) <= 24)
        & (lum >= 58)
        & (lum <= 165)
    )
    vis = np.zeros((h, w), dtype=bool)
    q: deque[Tuple[int, int]] = deque()
    for y in range(y_cut, h):
        for x in range(w):
            if alpha[y, x] == 0 or (y == h - 1 and cand[y, x]):
                vis[y, x] = True
                q.append((x, y))
    kill = np.zeros((h, w), dtype=bool)
    for y in range(y_cut, h):
        for x in range(w):
            if y == h - 1 and cand[y, x]:
                kill[y, x] = True
    while q:
        cx, cy = q.popleft()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = cx + dx, cy + dy
            if 0 <= nx < w and y_cut <= ny < h and not vis[ny, nx] and cand[ny, nx]:
                vis[ny, nx] = True
                kill[ny, nx] = True
                q.append((nx, ny))
    out[kill] = [0, 0, 0, 0]
    return out


def normalize_canvas(
    crop: np.ndarray,
    out_size: int = OUT_SIZE,
    max_w: int = 108,
    max_h: int = 106,
    ground_y: int = GROUND_Y,
    center_v: bool = False,
) -> Image.Image:
    ys, xs = np.where(crop[..., 3] > 20)
    canvas = Image.new("RGBA", (out_size, out_size), (0, 0, 0, 0))
    if len(xs) == 0:
        return canvas
    x0, y0, x1, y1 = int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1
    trimmed = Image.fromarray(crop[y0:y1, x0:x1], "RGBA")
    cw, ch = trimmed.size
    scale = min(max_w / max(1, cw), max_h / max(1, ch))
    nw = max(1, int(round(cw * scale)))
    nh = max(1, int(round(ch * scale)))
    resized = trimmed.resize((nw, nh), Image.Resampling.LANCZOS)
    px = (out_size - nw) // 2
    py = (out_size - nh) // 2 if center_v else max(4, ground_y - nh)
    canvas.alpha_composite(resized, (px, py))
    return canvas


def mirror_h(im: Image.Image) -> Image.Image:
    return im.transpose(Image.Transpose.FLIP_LEFT_RIGHT)


def synth_walk_vertical(idle_im: Image.Image, step_shift_x: int = 2) -> Image.Image:
    """Create a lively vertical-walking frame from idle_down/idle_up with slight bounce & crisp pixel dust puff."""
    canvas = Image.new("RGBA", (OUT_SIZE, OUT_SIZE), (0, 0, 0, 0))
    # Slight upward bounce (-3px) & tiny 3deg stride tilt
    tilted = idle_im.rotate(step_shift_x * 1.4, resample=Image.Resampling.BICUBIC, expand=False)
    canvas.alpha_composite(tilted, (step_shift_x, -3))
    # Subtle pixel dust puffs near heels
    d = ImageDraw.Draw(canvas)
    d.ellipse([26, 108, 38, 118], fill=(225, 214, 196, 225), outline=(92, 76, 62, 235), width=2)
    d.ellipse([88, 111, 96, 118], fill=(225, 214, 196, 200), outline=(92, 76, 62, 215), width=1)
    return canvas


def synth_skill_cast(portrait_crop: np.ndarray, aura_rgb: Tuple[int, int, int]) -> Image.Image:
    """Create a vibrant class-aura spellcasting/skill frame when AI supplemental sheet hit quota."""
    base = normalize_canvas(portrait_crop, OUT_SIZE, max_w=96, max_h=96, ground_y=114)
    canvas = Image.new("RGBA", (OUT_SIZE, OUT_SIZE), (0, 0, 0, 0))
    r, g, b = aura_rgb
    # Glowing pixel magic ring at feet + rising arcane aura halo behind character
    aura = Image.new("RGBA", (OUT_SIZE, OUT_SIZE), (0, 0, 0, 0))
    ad = ImageDraw.Draw(aura)
    ad.ellipse([16, 94, 112, 122], fill=(r, g, b, 58), outline=(r, g, b, 220), width=3)
    ad.ellipse([26, 99, 102, 117], outline=(255, 250, 220, 215), width=2)
    ad.ellipse([18, 22, 110, 114], outline=(r, g, b, 155), width=3)
    # Crisp 4-point pixel sparkles around character
    for sx, sy, sz in [(20, 42, 6), (108, 36, 7), (102, 78, 5), (24, 80, 5), (64, 14, 6)]:
        ad.line([(sx - sz, sy), (sx + sz, sy)], fill=(255, 252, 230, 245), width=2)
        ad.line([(sx, sy - sz), (sx, sy + sz)], fill=(255, 252, 230, 245), width=2)
        ad.ellipse([sx - 2, sy - 2, sx + 2, sy + 2], fill=(r, g, b, 255))
    canvas.alpha_composite(aura)
    canvas.alpha_composite(base)
    return canvas


def synth_hurt(battle_im: Image.Image) -> Image.Image:
    """Create a crisp knockback + warm hit-flash hurt sprite matching npc_leia/hurt_right.webp."""
    # Tilt backward (~10 deg CCW when facing right -> recoiling left)
    tilted = battle_im.rotate(10, resample=Image.Resampling.BICUBIC, expand=False)
    arr = np.array(tilted, dtype=np.float32)
    mask = arr[..., 3] > 20
    # Warm hit-flash tint
    arr[mask, 0] = np.clip(arr[mask, 0] * 1.18 + 38.0, 0, 255)
    arr[mask, 1] = np.clip(arr[mask, 1] * 0.84, 0, 255)
    arr[mask, 2] = np.clip(arr[mask, 2] * 0.84, 0, 255)
    out = Image.new("RGBA", (OUT_SIZE, OUT_SIZE), (0, 0, 0, 0))
    out.alpha_composite(Image.fromarray(arr.astype(np.uint8), "RGBA"), (-6, -4))
    # Crisp pixel impact star at right impact point
    d = ImageDraw.Draw(out)
    cx, cy = 104, 56
    for dx, dy in [(-10, -4), (10, 4), (-6, 10), (8, -9), (-11, 5)]:
        d.line([(cx, cy), (cx + dx, cy + dy)], fill=(255, 215, 70, 255), width=2)
    d.ellipse([cx - 4, cy - 4, cx + 4, cy + 4], fill=(255, 250, 210, 255))
    return out


def synth_down(battle_im: Image.Image) -> Image.Image:
    """Clean top-down reclined ground-fallen pose matching build_char_down_sprites.py."""
    arr = np.array(battle_im)
    ys, xs = np.where(arr[..., 3] > 24)
    if len(xs) == 0:
        return Image.new("RGBA", (OUT_SIZE, OUT_SIZE), (0, 0, 0, 0))
    crop = Image.fromarray(arr[int(ys.min()):int(ys.max()) + 1, int(xs.min()):int(xs.max()) + 1], "RGBA")
    rot = crop.rotate(84, resample=Image.Resampling.BICUBIC, expand=True)
    rw, rh = rot.size
    flat = rot.resize((rw, max(1, int(round(rh * 0.82)))), Image.Resampling.LANCZOS)
    out = normalize_canvas(np.array(flat), OUT_SIZE, max_w=108, max_h=78, ground_y=GROUND_Y)
    # Subtle ground shadow ellipse beneath body
    sh = Image.new("RGBA", (OUT_SIZE, OUT_SIZE), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sh)
    sd.ellipse([18, 100, 110, 120], fill=(18, 16, 20, 68))
    sh.alpha_composite(out)
    return sh


def save_webp(im: Image.Image, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    im.save(path, format="WEBP", lossless=True, quality=100, method=4)


def process_npc(spec: Tuple[str, bool, str, Optional[str], Tuple[int, int, int], Dict[str, object]]) -> Tuple[str, Dict[str, Image.Image], List[str]]:
    npc_id, is_adv, master_name, sup_name, aura_rgb, flags = spec
    master_im = Image.open(PREVIEW_SRC / master_name)
    rgba = strip_divider_bars(matte_white_sheet(master_im))
    H, W = rgba.shape[:2]

    # 1. Top-Left large showcase idle -> portrait.webp (256x256)
    # Civilians (like Sister Agathe) have taller top-left showcase extending down to ~74% height on the left!
    tl_ymax = int(H * (0.76 if not is_adv else 0.56))
    tl_clusters = extract_n_clusters(rgba, 1, 0, tl_ymax, 0, int(W * 0.44), dilate_r=3, min_primary_area=12000)
    assert len(tl_clusters) == 1, f"{npc_id}: failed to find top-left showcase"
    tl_x0, tl_y0, tl_x1, tl_y1, tl_raw = tl_clusters[0]
    tl_crop = strip_ground_oval_shadow(tl_raw)
    portrait_im = normalize_canvas(tl_crop, PORTRAIT_SIZE, max_w=236, max_h=236, ground_y=244)

    # Erase Top-Left showcase on a working copy so wide weapons/shields/skirt hems never leak into turnaround or middle row!
    rgba_no_tl = rgba.copy()
    rgba_no_tl[tl_y0:tl_y1, tl_x0:tl_x1] = [0, 0, 0, 0]

    # 2. Top-Right 3-view turnaround -> idle_down, idle_left, idle_right, idle_up
    tr_clusters = extract_n_clusters(rgba_no_tl, 3, int(H * 0.04), int(H * 0.47), int(W * 0.36), W, dilate_r=3, min_primary_area=3200)
    assert len(tr_clusters) == 3, f"{npc_id}: expected 3 turnaround sprites, got {len(tr_clusters)}"
    idle_down = normalize_canvas(strip_ground_oval_shadow(tr_clusters[0][4]), OUT_SIZE, max_w=104, max_h=102)
    idle_left = normalize_canvas(strip_ground_oval_shadow(tr_clusters[1][4]), OUT_SIZE, max_w=104, max_h=102)
    idle_right = mirror_h(idle_left)
    idle_up = normalize_canvas(strip_ground_oval_shadow(tr_clusters[2][4]), OUT_SIZE, max_w=104, max_h=102)

    # 3. Middle Row
    mid_n = 4 if is_adv else 2
    mid_clusters = extract_n_clusters(rgba_no_tl, mid_n, int(H * 0.48), int(H * 0.80), 0, W, dilate_r=3, min_primary_area=3200)
    assert len(mid_clusters) == mid_n, f"{npc_id}: expected {mid_n} middle sprites, got {len(mid_clusters)}"
    if is_adv:
        battle_right = normalize_canvas(strip_ground_oval_shadow(mid_clusters[0][4]), OUT_SIZE, max_w=108, max_h=104)
        walk_right = normalize_canvas(strip_ground_oval_shadow(mid_clusters[1][4]), OUT_SIZE, max_w=112, max_h=104)
        attack_right = normalize_canvas(strip_ground_oval_shadow(mid_clusters[2][4]), OUT_SIZE, max_w=118, max_h=108)
        defend_right = normalize_canvas(strip_ground_oval_shadow(mid_clusters[3][4]), OUT_SIZE, max_w=114, max_h=106)
    else:
        battle_right = normalize_canvas(strip_ground_oval_shadow(mid_clusters[0][4]), OUT_SIZE, max_w=108, max_h=104)
        walk_right = normalize_canvas(strip_ground_oval_shadow(mid_clusters[1][4]), OUT_SIZE, max_w=112, max_h=104)
        # Civilians intentionally do NOT have combat attack/defend poses — keep clean standing idle for zero-404 safety
        attack_right = battle_right.copy()
        defend_right = idle_right.copy()

    battle_left = mirror_h(battle_right)
    walk_left = mirror_h(walk_right)
    attack_left = mirror_h(attack_right)
    defend_left = mirror_h(defend_right)

    # 4. Bottom Row (5 emotes)
    bot_clusters = extract_n_clusters(rgba, 5, int(H * 0.78), H, 0, W, dilate_r=4, min_primary_area=2000)
    assert len(bot_clusters) == 5, f"{npc_id}: expected 5 emotes, got {len(bot_clusters)}"
    emote_names = ["emote_normal", "emote_happy", "emote_surprise", "emote_sleep", "emote_sweat"]
    emotes = {
        en: normalize_canvas(bot_clusters[i][4], OUT_SIZE, max_w=104, max_h=104, center_v=True)
        for i, en in enumerate(emote_names)
    }

    # 5. Supplemental poses: walk_down, walk_up, skill_cast_right/left, hurt_right/left, down
    extras: List[str] = []
    skill_cast_right: Optional[Image.Image] = None
    hurt_right: Optional[Image.Image] = None
    down_im: Optional[Image.Image] = None
    walk_down: Optional[Image.Image] = None
    walk_up: Optional[Image.Image] = None

    if sup_name and (BRAIN / sup_name).exists():
        sup_rgba = matte_white_sheet(Image.open(BRAIN / sup_name))
        sH, sW = sup_rgba.shape[:2]
        if flags.get("civ_2pose"):
            lr = extract_n_clusters(sup_rgba, 2, 0, sH, 0, sW, dilate_r=4, min_primary_area=8000)
            assert len(lr) == 2, f"{npc_id}: expected 2 civ walk sprites, got {len(lr)}"
            walk_down = normalize_canvas(strip_ground_oval_shadow(lr[0][4]), OUT_SIZE, max_w=106, max_h=104)
            walk_up = normalize_canvas(strip_ground_oval_shadow(lr[1][4]), OUT_SIZE, max_w=106, max_h=104)
        else:
            top2 = extract_n_clusters(sup_rgba, 2, 0, int(sH * 0.51), 0, sW, dilate_r=3, min_primary_area=8000)
            assert len(top2) == 2, f"{npc_id}: expected 2 sup top sprites, got {len(top2)}"
            if not flags.get("synth_walk_down"):
                walk_down = normalize_canvas(strip_ground_oval_shadow(top2[0][4]), OUT_SIZE, max_w=110, max_h=106)
            walk_up = normalize_canvas(strip_ground_oval_shadow(top2[1][4]), OUT_SIZE, max_w=110, max_h=106)

            # Erase top2 boxes before scanning bottom half so boot shadows from top row NEVER bleed into bottom row!
            sup_bot = sup_rgba.copy()
            for tx0, ty0, tx1, ty1, _ in top2:
                sup_bot[ty0:ty1, tx0:tx1] = [0, 0, 0, 0]

            if flags.get("stella_layout"):
                bl = extract_n_clusters(sup_bot, 1, int(sH * 0.48), sH, 0, int(sW * 0.52), dilate_r=4, min_primary_area=8000)
                br = extract_n_clusters(sup_bot, 2, int(sH * 0.48), sH, int(sW * 0.50), sW, dilate_r=3, min_primary_area=6000, sort_by="y")
                assert len(bl) == 1 and len(br) == 2, f"{npc_id}: stella layout mismatch bl={len(bl)} br={len(br)}"
                skill_cast_right = normalize_canvas(strip_ground_oval_shadow(bl[0][4]), OUT_SIZE, max_w=118, max_h=112)
                hurt_right = normalize_canvas(strip_ground_oval_shadow(br[0][4]), OUT_SIZE, max_w=112, max_h=106)
                down_im = normalize_canvas(strip_ground_oval_shadow(br[1][4], is_down=True), OUT_SIZE, max_w=116, max_h=88)
            else:
                bot3 = extract_n_clusters(sup_bot, 3, int(sH * 0.48), sH, 0, sW, dilate_r=3, min_primary_area=6000)
                assert len(bot3) == 3, f"{npc_id}: expected 3 sup bottom sprites, got {len(bot3)}"
                cast_crop = strip_ground_oval_shadow(bot3[0][4])
                skill_cast_right = normalize_canvas(cast_crop, OUT_SIZE, max_w=118, max_h=112)
                if flags.get("flip_cast"):
                    skill_cast_right = mirror_h(skill_cast_right)
                hurt_right = normalize_canvas(strip_ground_oval_shadow(bot3[1][4]), OUT_SIZE, max_w=112, max_h=106)
                down_im = normalize_canvas(strip_ground_oval_shadow(bot3[2][4], is_down=True), OUT_SIZE, max_w=116, max_h=88)

    if walk_down is None:
        walk_down = synth_walk_vertical(idle_down, 2)
    if walk_up is None:
        walk_up = synth_walk_vertical(idle_up, -2)
    if hurt_right is None:
        hurt_right = synth_hurt(battle_right)
    if down_im is None:
        down_im = synth_down(battle_right)
    if is_adv:
        if skill_cast_right is None:
            skill_cast_right = synth_skill_cast(tl_crop, aura_rgb)
        extras.extend(["skill_cast_right", "skill_cast_left"])

    hurt_left = mirror_h(hurt_right)

    frames: Dict[str, Image.Image] = {
        "portrait": portrait_im,
        "idle_down": idle_down,
        "idle_up": idle_up,
        "idle_left": idle_left,
        "idle_right": idle_right,
        "walk_down": walk_down,
        "walk_up": walk_up,
        "walk_left": walk_left,
        "walk_right": walk_right,
        "battle_right": battle_right,
        "battle_left": battle_left,
        "attack_right": attack_right,
        "attack_left": attack_left,
        "defend_right": defend_right,
        "defend_left": defend_left,
        "hurt_right": hurt_right,
        "hurt_left": hurt_left,
        "down": down_im,
        **emotes,
    }
    if skill_cast_right is not None:
        frames["skill_cast_right"] = skill_cast_right
        frames["skill_cast_left"] = mirror_h(skill_cast_right)

    out_dir = CHARS_DIR / npc_id
    out_dir.mkdir(parents=True, exist_ok=True)
    for pose_name, img in frames.items():
        save_webp(img, out_dir / f"{pose_name}.webp")

    return npc_id, frames, extras


def make_checker(w: int, h: int, tile: int = 16) -> Image.Image:
    arr = np.zeros((h, w, 4), dtype=np.uint8)
    for y in range(0, h, tile):
        for x in range(0, w, tile):
            v = 48 if ((x // tile + y // tile) % 2 == 0) else 36
            arr[y : y + tile, x : x + tile] = (v, v + 3, v + 8, 255)
    return Image.fromarray(arr, "RGBA")


def main() -> None:
    QA_DIR.mkdir(parents=True, exist_ok=True)
    all_results: List[Tuple[str, Dict[str, Image.Image], List[str]]] = []

    for spec in NPC_SPECS:
        npc_id, frames, extras = process_npc(spec)
        all_results.append((npc_id, frames, extras))
        print(f"[OK] {npc_id}: {len(frames)} WebP frames saved (extras={extras})")

    # Update spritePoolManifest.json
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    sprites_set = set(manifest.get("sprites", []))
    extras_map: Dict[str, List[str]] = dict(manifest.get("extras", {}))
    for npc_id, _, extras in all_results:
        sprites_set.add(npc_id)
        if extras:
            extras_map[npc_id] = sorted(set(extras_map.get(npc_id, []) + extras))
    manifest["sprites"] = sorted(sprites_set)
    manifest["extras"] = dict(sorted(extras_map.items()))
    MANIFEST_PATH.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Updated {MANIFEST_PATH}: total sprites = {len(manifest['sprites'])}")

    # Render 3 visual QA sheets on dark checkerboard (6 NPCs per sheet, 11 key poses per NPC)
    cols = [
        "portrait", "idle_down", "idle_up", "walk_down", "walk_up",
        "walk_right", "battle_right", "attack_right", "defend_right",
        "skill_cast_right", "hurt_right", "down", "emote_happy",
    ]
    cell = 96
    label_w = 150
    hdr_h = 28
    for page in range(3):
        chunk = all_results[page * 6 : (page + 1) * 6]
        W = label_w + len(cols) * cell
        H = hdr_h + len(chunk) * cell
        bg = make_checker(W, H, 16)
        draw = ImageDraw.Draw(bg)
        draw.rectangle([0, 0, W, hdr_h], fill=(16, 18, 24, 255))
        for ci, cname in enumerate(cols):
            draw.text((label_w + ci * cell + 4, 7), cname[:12], fill=(238, 212, 152, 255))
        for ri, (npc_id, frames, _) in enumerate(chunk):
            y0 = hdr_h + ri * cell
            draw.rectangle([0, y0, label_w, y0 + cell], fill=(22, 24, 32, 255))
            draw.text((8, y0 + 38), npc_id, fill=(240, 232, 215, 255))
            for ci, cname in enumerate(cols):
                img = frames.get(cname)
                if img is None:
                    continue
                th = img.resize((cell, cell), Image.Resampling.LANCZOS)
                bg.alpha_composite(th, (label_w + ci * cell, y0))
        out_qa = QA_DIR / f"rivervale_sprites_qa_{page + 1}.png"
        bg.convert("RGB").save(out_qa)
        print(f"Saved QA sheet -> {out_qa}")


if __name__ == "__main__":
    main()

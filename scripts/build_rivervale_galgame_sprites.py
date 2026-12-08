#!/usr/bin/env python3
"""
Slice, white-matte, upscale/sharpen, and archive all 8 Rivervale special NPC Galgame sprite sets
(8 NPCs x 18 RGBA transparent WebP variants = 144 files) into:
  public/sprites/galgame/<npcId>/<variantId>.webp
and generate 6x3 dark-backdrop QA sheets in scripts/_preview/rivervale_galgame_qa/.
"""
from __future__ import annotations

import os
import sys
from collections import deque
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUT_ROOT = ROOT / "public" / "sprites" / "galgame"
QA_DIR = ROOT / "scripts" / "_preview" / "rivervale_galgame_qa"

# Each entry: (npcId, source_sheet_path, mid_rows_count, col_counts_by_row, variant_map)
# variant_map maps variantId -> ("full",) or (row_name, col_idx)
# row_name in ("top", "mid0", "mid1", "mid2", "bot")
NPC_CONFIGS: List[dict] = [
    {
        "npc_id": "npc_greta_silverscale",
        "name": "格蕾塔・銀鱗",
        "src": r"C:\Users\ASUS\.dsh\agy-link\media\session-aa3c4e4d-e71c-40cc-9562-9f2ee41b4c6f-sha256_33aad8e9d0eaa9d8646f61d48fcdc0b05-h2vndr.png",
        "mid_rows": 3,
        "cols": {"top": 8, "mid0": 8, "mid1": 8, "mid2": 8, "bot": 8},
        "map": {
            "default": ("full",),
            "smile": ("top", 0),
            "smug": ("top", 3),
            "happy": ("bot", 0),
            "tease": ("top", 2),
            "surprised": ("bot", 7),
            "tender": ("bot", 5),
            "invite": ("top", 1),
            "wink": ("top", 6),
            "drink": ("top", 5),
            "proud": ("bot", 3),
            "sleepy": ("bot", 6),
            "blush": ("mid1", 6),
            "blush_shy": ("mid1", 5),
            "gentle": ("mid0", 7),
            "angry": ("mid1", 2),
            "pout": ("mid2", 1),
            "sad": ("mid2", 2),
        },
    },
    {
        "npc_id": "npc_oswin_bridge",
        "name": "奧斯溫",
        "src": r"C:\Users\ASUS\.dsh\agy-link\media\session-aa3c4e4d-e71c-40cc-9562-9f2ee41b4c6f-sha256_1a3b4bea7e2712ff0e048b20956299637-1gt6kab.png",
        "mid_rows": 3,
        "cols": {"top": 8, "mid0": 8, "mid1": 8, "mid2": 8, "bot": 8},
        "map": {
            "default": ("full",),
            "smile": ("top", 2),
            "smug": ("top", 0),
            "happy": ("bot", 6),
            "tease": ("top", 3),
            "surprised": ("top", 7),
            "tender": ("bot", 1),
            "invite": ("bot", 2),
            "wink": ("top", 5),
            "drink": ("bot", 0),
            "proud": ("bot", 5),
            "sleepy": ("bot", 7),
            "blush": ("mid0", 2),
            "blush_shy": ("mid0", 3),
            "gentle": ("mid0", 5),
            "angry": ("mid1", 1),
            "pout": ("mid1", 0),
            "sad": ("mid2", 5),
        },
    },
    {
        "npc_id": "npc_kaspar_nord",
        "name": "卡斯帕・諾德",
        "src": r"C:\Users\ASUS\.dsh\agy-link\media\session-aa3c4e4d-e71c-40cc-9562-9f2ee41b4c6f-sha256_4f1f3ea955f8c114fb8d7824fd6e97307-jec8r1.png",
        "mid_rows": 3,
        "cols": {"top": 7, "mid0": 7, "mid1": 8, "mid2": 8, "bot": 8},
        "map": {
            "default": ("full",),
            "smile": ("top", 2),
            "smug": ("top", 0),
            "happy": ("top", 4),
            "tease": ("top", 3),
            "surprised": ("top", 6),
            "tender": ("bot", 4),
            "invite": ("top", 1),
            "wink": ("top", 5),
            "drink": ("bot", 6),
            "proud": ("bot", 5),
            "sleepy": ("bot", 7),
            "blush": ("mid1", 6),
            "blush_shy": ("mid1", 7),
            "gentle": ("mid0", 5),
            "angry": ("mid2", 7),
            "pout": ("mid1", 4),
            "sad": ("mid2", 0),
        },
    },
    {
        "npc_id": "npc_brunhild",
        "name": "布倫希爾德",
        "src": r"C:\Users\ASUS\.dsh\agy-link\media\session-aa3c4e4d-e71c-40cc-9562-9f2ee41b4c6f-sha256_4be0556e125dbeec602e6e77fda6148a1-w5j2le.png",
        "mid_rows": 2,
        "cols": {"top": 7, "mid0": 8, "mid1": 8, "bot": 8},
        "map": {
            "default": ("full",),
            "smile": ("top", 6),
            "smug": ("top", 1),
            "happy": ("bot", 0),
            "tease": ("top", 5),
            "surprised": ("bot", 2),
            "tender": ("bot", 7),
            "invite": ("top", 4),
            "wink": ("top", 2),
            "drink": ("bot", 4),
            "proud": ("top", 0),
            "sleepy": ("bot", 6),
            "blush": ("mid0", 5),
            "blush_shy": ("mid1", 0),
            "gentle": ("mid1", 7),
            "angry": ("mid1", 1),
            "pout": ("mid1", 3),
            "sad": ("mid1", 2),
        },
    },
    {
        "npc_id": "npc_isadora",
        "name": "伊莎朵拉",
        "src": r"C:\Users\ASUS\.dsh\agy-link\media\session-aa3c4e4d-e71c-40cc-9562-9f2ee41b4c6f-sha256_f1963746cfa0aebf633a09843ca360914-18l2mto.png",
        "mid_rows": 3,
        "cols": {"top": 8, "mid0": 8, "mid1": 8, "mid2": 8, "bot": 8},
        "map": {
            "default": ("full",),
            "smile": ("top", 6),
            "smug": ("top", 0),
            "happy": ("top", 5),
            "tease": ("top", 3),
            "surprised": ("bot", 6),
            "tender": ("bot", 7),
            "invite": ("top", 2),
            "wink": ("bot", 5),
            "drink": ("bot", 2),
            "proud": ("top", 1),
            "sleepy": ("bot", 3),
            "blush": ("mid2", 0),
            "blush_shy": ("mid2", 1),
            "gentle": ("mid2", 6),
            "angry": ("mid1", 3),
            "pout": ("mid1", 6),
            "sad": ("mid2", 7),
        },
    },
    {
        "npc_id": "npc_mira",
        "name": "米菈",
        "src": r"C:\Users\ASUS\.dsh\agy-link\media\session-aa3c4e4d-e71c-40cc-9562-9f2ee41b4c6f-sha256_4c8a30dee4b65453e8c2a0c7cf811163f-157ixmo.png",
        "mid_rows": 3,
        "cols": {"top": 7, "mid0": 7, "mid1": 7, "mid2": 7, "bot": 8},
        "map": {
            "default": ("full",),
            "smile": ("top", 1),
            "smug": ("bot", 5),
            "happy": ("top", 0),
            "tease": ("top", 4),
            "surprised": ("bot", 3),
            "tender": ("bot", 4),
            "invite": ("top", 0),
            "wink": ("top", 6),
            "drink": ("bot", 0),
            "proud": ("bot", 7),
            "sleepy": ("bot", 6),
            "blush": ("mid1", 4),
            "blush_shy": ("mid1", 5),
            "gentle": ("mid0", 4),
            "angry": ("mid1", 1),
            "pout": ("mid2", 0),
            "sad": ("mid1", 6),
        },
    },
    {
        "npc_id": "npc_kai",
        "name": "凱",
        "src": r"C:\Users\ASUS\.dsh\agy-link\media\session-aa3c4e4d-e71c-40cc-9562-9f2ee41b4c6f-sha256_364452dbf33363e54ed1fa39e94b2673d-x2s90m.png",
        "mid_rows": 3,
        "cols": {"top": 7, "mid0": 7, "mid1": 7, "mid2": 7, "bot": 7},
        "map": {
            "default": ("full",),
            "smile": ("bot", 4),
            "smug": ("top", 0),
            "happy": ("top", 3),
            "tease": ("top", 2),
            "surprised": ("top", 4),
            "tender": ("bot", 5),
            "invite": ("top", 1),
            "wink": ("bot", 1),
            "drink": ("bot", 0),
            "proud": ("bot", 2),
            "sleepy": ("bot", 6),
            "blush": ("mid1", 5),
            "blush_shy": ("mid2", 5),
            "gentle": ("mid2", 2),
            "angry": ("mid1", 2),
            "pout": ("mid2", 3),
            "sad": ("mid2", 1),
        },
    },
    {
        "npc_id": "npc_sister_agathe",
        "name": "阿嘉莎",
        "src": r"C:\Users\ASUS\.dsh\agy-link\media\session-aa3c4e4d-e71c-40cc-9562-9f2ee41b4c6f-sha256_20220951190c49cf4e2aaa6970a9fc6a0-127lhgi.png",
        "mid_rows": 3,
        "cols": {"top": 8, "mid0": 8, "mid1": 8, "mid2": 8, "bot": 8},
        "map": {
            "default": ("full",),
            "smile": ("top", 0),
            "smug": ("top", 4),
            "happy": ("top", 1),
            "tease": ("top", 3),
            "surprised": ("bot", 4),
            "tender": ("bot", 1),
            "invite": ("top", 2),
            "wink": ("bot", 5),
            "drink": ("bot", 0),
            "proud": ("bot", 3),
            "sleepy": ("bot", 6),
            "blush": ("mid1", 6),
            "blush_shy": ("mid1", 7),
            "gentle": ("mid0", 7),
            "angry": ("mid2", 6),
            "pout": ("mid2", 3),
            "sad": ("mid2", 1),
        },
    },
]

VARIANT_ORDER = [
    "default", "smile", "smug", "happy", "tease", "surprised",
    "tender", "invite", "wink", "drink", "proud", "sleepy",
    "blush", "blush_shy", "gentle", "angry", "pout", "sad",
]


def is_white_bg_mask(rgb: np.ndarray) -> np.ndarray:
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    sat = np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b)
    return (lum > 236.0) & (sat < 18.0)


def find_left_split(arr: np.ndarray) -> int:
    """Find the vertical white valley separating the left full-body standing art from the right grid."""
    h, w, _ = arr.shape
    non_white = ~is_white_bg_mask(arr.astype(np.float32))
    # Search in x in [17%, 26%] of width, evaluating rows 12%..88%
    x0 = int(w * 0.17)
    x1 = int(w * 0.26)
    col_density = non_white[int(h * 0.12):int(h * 0.88), x0:x1].mean(axis=0)
    best_rel = int(np.argmin(col_density))
    return x0 + best_rel


def find_row_bands(right_arr: np.ndarray, expected_rows: int) -> List[Tuple[int, int]]:
    """Find horizontal non-white bands on the right side of the sheet."""
    h, w, _ = right_arr.shape
    non_white = ~is_white_bg_mask(right_arr.astype(np.float32))
    row_density = non_white.mean(axis=1)
    # Try progressively slightly looser thresholds until we get expected_rows cleanly
    for thr in (0.04, 0.08, 0.12, 0.18, 0.25):
        active = row_density > thr
        bands: List[Tuple[int, int]] = []
        in_b = False
        b0 = 0
        for y, flag in enumerate(active):
            if flag and not in_b:
                in_b = True
                b0 = y
            elif not flag and in_b:
                in_b = False
                if y - b0 >= int(h * 0.08):
                    bands.append((b0, y))
        if in_b and h - b0 >= int(h * 0.08):
            bands.append((b0, h))
        if len(bands) == expected_rows:
            return bands
    # Fallback: split using valley minima around expected proportions
    if expected_rows == 5:
        ratios = [(0.0, 0.23), (0.23, 0.38), (0.38, 0.53), (0.53, 0.68), (0.68, 1.0)]
    else:
        ratios = [(0.0, 0.35), (0.35, 0.51), (0.51, 0.67), (0.67, 1.0)]
    return [(int(round(a * h)), int(round(b * h))) for a, b in ratios]


def find_col_slices(band_arr: np.ndarray, n_cols: int, is_closeup: bool) -> List[Tuple[int, int]]:
    """Split a horizontal band into n_cols slices by finding local white-column minima near expected boundaries."""
    h, w, _ = band_arr.shape
    non_white = ~is_white_bg_mask(band_arr.astype(np.float32))
    col_density = non_white.mean(axis=0)
    # Trim leading/trailing pure white margins
    xs = np.where(col_density > 0.03)[0]
    lx = int(xs[0]) if len(xs) else 0
    rx = int(xs[-1]) + 1 if len(xs) else w
    span = rx - lx
    step = span / float(n_cols)
    cuts = [lx]
    for i in range(1, n_cols):
        est = lx + int(round(i * step))
        win = max(6, int(step * 0.16))
        s0 = max(lx + 4, est - win)
        s1 = min(rx - 4, est + win + 1)
        if s1 > s0:
            best = s0 + int(np.argmin(col_density[s0:s1]))
        else:
            best = est
        cuts.append(best)
    cuts.append(rx)
    pad = 2 if is_closeup else 1
    return [(max(0, cuts[i] + pad), min(w, cuts[i + 1] - pad)) for i in range(n_cols)]


def remove_white_bg(rgb_im: Image.Image, *, keep_square: bool = False) -> Image.Image:
    """Clean white background via exterior BFS + soft 1.5px fringe decontamination."""
    rgb = np.array(rgb_im.convert("RGB"), dtype=np.float32)
    h, w, _ = rgb.shape
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    sat = np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b)

    if keep_square:
        # Closeup portrait tiles have rectangular backgrounds inside white grid borders:
        # trim outer white grid frame and keep crisp rounded-free RGBA portrait, removing pure white corners if any
        non_w = (lum < 238.0) | (sat > 16.0)
        ys, xs = np.where(non_w)
        if len(xs) > 0:
            x0, y0, x1, y1 = int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1
            rgb = rgb[y0:y1, x0:x1]
            h, w, _ = rgb.shape
            r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
            lum = 0.299 * r + 0.587 * g + 0.114 * b
            sat = np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b)

    bg_cand = (lum > 234.0) & (sat < 22.0)
    vis = np.zeros((h, w), dtype=bool)
    q: deque[Tuple[int, int]] = deque()
    for x in range(w):
        for y in (0, h - 1):
            if bg_cand[y, x] and not vis[y, x]:
                vis[y, x] = True
                q.append((y, x))
    for y in range(1, h - 1):
        for x in (0, w - 1):
            if bg_cand[y, x] and not vis[y, x]:
                vis[y, x] = True
                q.append((y, x))

    while q:
        cy, cx = q.popleft()
        if cy > 0 and not vis[cy - 1, cx] and bg_cand[cy - 1, cx]:
            vis[cy - 1, cx] = True
            q.append((cy - 1, cx))
        if cy + 1 < h and not vis[cy + 1, cx] and bg_cand[cy + 1, cx]:
            vis[cy + 1, cx] = True
            q.append((cy + 1, cx))
        if cx > 0 and not vis[cy, cx - 1] and bg_cand[cy, cx - 1]:
            vis[cy, cx - 1] = True
            q.append((cy, cx - 1))
        if cx + 1 < w and not vis[cy, cx + 1] and bg_cand[cy, cx + 1]:
            vis[cy, cx + 1] = True
            q.append((cy, cx + 1))

    alpha = np.where(vis, 0.0, 255.0)
    out_rgb = rgb.copy()

    # Soften 2px white anti-aliased fringe touching transparent background
    for _ in range(2):
        trans = alpha < 20.0
        padded = np.pad(trans, 1, mode="constant", constant_values=True)
        touch = padded[:-2, 1:-1] | padded[2:, 1:-1] | padded[1:-1, :-2] | padded[1:-1, 2:]
        fringe = (~trans) & touch & (lum > 205.0) & (sat < 36.0)
        if not fringe.any():
            break
        a_ratio = np.clip((242.0 - lum[fringe]) / 42.0, 0.0, 1.0)
        alpha[fringe] = np.minimum(alpha[fringe], a_ratio * 255.0)
        # Decontaminate white halo slightly
        a_safe = np.maximum(a_ratio[:, None], 0.25)
        out_rgb[fringe] = np.clip((out_rgb[fringe] - 255.0 * (1.0 - a_safe)) / a_safe, 0.0, 255.0)

    rgba = np.dstack([out_rgb, alpha]).astype(np.uint8)
    # Trim transparent margins
    ys, xs = np.where(rgba[..., 3] > 20)
    if len(xs) > 0:
        rgba = rgba[int(ys.min()):int(ys.max()) + 1, int(xs.min()):int(xs.max()) + 1]
    return Image.fromarray(rgba, mode="RGBA")


def upscale_clean(im: Image.Image, target_h: int) -> Image.Image:
    """Multi-step Lanczos progressive upscale + anime-lineart dual-stage sharpening (RGB only, clean alpha)."""
    if im.height <= 0:
        return im
    cur = im
    # Progressive 1.5x steps avoid soft halos when upscaling 648x486 sources to fullscreen HD
    while cur.height * 1.5 < target_h:
        nw = max(1, int(round(cur.width * 1.5)))
        nh = max(1, int(round(cur.height * 1.5)))
        cur = cur.resize((nw, nh), Image.Resampling.LANCZOS)
        r, g, b, a = cur.split()
        rgb = Image.merge("RGB", (r, g, b)).filter(ImageFilter.UnsharpMask(radius=0.8, percent=45, threshold=3))
        r2, g2, b2 = rgb.split()
        cur = Image.merge("RGBA", (r2, g2, b2, a))

    if cur.height < target_h:
        scale = target_h / float(cur.height)
        nw = max(1, int(round(cur.width * scale)))
        nh = max(1, int(round(cur.height * scale)))
        cur = cur.resize((nw, nh), Image.Resampling.LANCZOS)

    # Final crisp lineart & micro-contrast restoration on RGB only
    r, g, b, a = cur.split()
    rgb = Image.merge("RGB", (r, g, b))
    rgb = ImageEnhance.Contrast(rgb).enhance(1.04)
    rgb = ImageEnhance.Color(rgb).enhance(1.03)
    rgb = rgb.filter(ImageFilter.UnsharpMask(radius=1.8, percent=42, threshold=4))
    rgb = rgb.filter(ImageFilter.UnsharpMask(radius=0.85, percent=92, threshold=2))
    r2, g2, b2 = rgb.split()
    return Image.merge("RGBA", (r2, g2, b2, a))


POSE_IDS = {"smile", "smug", "happy", "tease", "surprised"}


def build_one_npc(cfg: dict) -> str:
    npc_id = cfg["npc_id"]
    src_im = Image.open(cfg["src"]).convert("RGB")
    arr = np.array(src_im)
    h, w, _ = arr.shape

    split_x = find_left_split(arr)
    left_im = src_im.crop((0, 0, split_x, h))
    right_arr = arr[:, split_x:, :]

    row_names = ["top", "mid0", "mid1", "mid2", "bot"] if cfg["mid_rows"] == 3 else ["top", "mid0", "mid1", "bot"]
    row_bands = find_row_bands(right_arr, len(row_names))

    row_cells: Dict[str, List[Image.Image]] = {}
    for rname, (y0, y1) in zip(row_names, row_bands):
        band_arr = right_arr[y0:y1, :, :]
        n_cols = cfg["cols"][rname]
        is_close = rname.startswith("mid")
        xs = find_col_slices(band_arr, n_cols, is_closeup=is_close)
        cells = []
        for (x0, x1) in xs:
            cells.append(src_im.crop((split_x + x0, y0, split_x + x1, y1)))
        row_cells[rname] = cells

    out_dir = OUT_ROOT / npc_id
    out_dir.mkdir(parents=True, exist_ok=True)

    saved: Dict[str, Image.Image] = {}
    for vid in VARIANT_ORDER:
        spec = cfg["map"][vid]
        if spec[0] == "full":
            raw = left_im
            is_close = False
            target_h = 1380
        else:
            rname, cidx = spec
            raw = row_cells[rname][cidx]
            is_close = rname.startswith("mid")
            target_h = 560 if is_close else (1080 if vid in POSE_IDS else 860)

        cleaned = remove_white_bg(raw, keep_square=is_close)
        final_im = upscale_clean(cleaned, target_h)
        final_im.save(out_dir / f"{vid}.webp", format="WEBP", quality=92, method=4)
        saved[vid] = final_im

    # Render 6x3 dark QA sheet
    QA_DIR.mkdir(parents=True, exist_ok=True)
    cw, ch = 220, 260
    qa = Image.new("RGB", (cw * 6, ch * 3), (24, 22, 28))
    draw = ImageDraw.Draw(qa)
    for idx, vid in enumerate(VARIANT_ORDER):
        gx = (idx % 6) * cw
        gy = (idx // 6) * ch
        cell = Image.new("RGBA", (cw, ch), (32, 29, 38, 255))
        im = saved[vid]
        s = min((cw - 14) / max(1, im.width), (ch - 34) / max(1, im.height))
        nw, nh = max(1, int(round(im.width * s))), max(1, int(round(im.height * s)))
        thumb = im.resize((nw, nh), Image.Resampling.LANCZOS)
        px = (cw - nw) // 2
        py = ch - nh - 6
        cell.alpha_composite(thumb, (px, py))
        qa.paste(cell.convert("RGB"), (gx, gy))
        draw.rectangle([gx, gy, gx + cw - 1, gy + ch - 1], outline=(78, 72, 90), width=1)
        draw.rectangle([gx + 4, gy + 4, gx + 108, gy + 22], fill=(16, 14, 20))
        draw.text((gx + 8, gy + 7), vid, fill=(248, 218, 150))

    qa_path = QA_DIR / f"{npc_id}_qa.png"
    qa.save(qa_path)
    return f"[{npc_id}] HD OK: full={saved['default'].size} half={saved['smile'].size} bust={saved['invite'].size} close={saved['blush'].size}"


def main() -> None:
    only = {x.strip() for x in sys.argv[2].split(",") if x.strip()} if len(sys.argv) > 2 and sys.argv[1] == "--only" else None
    cfgs = [c for c in NPC_CONFIGS if only is None or c["npc_id"] in only]
    workers = min(8, os.cpu_count() or 4, max(1, len(cfgs)))
    with ProcessPoolExecutor(max_workers=workers) as ex:
        for msg in ex.map(build_one_npc, cfgs):
            print(msg, flush=True)
    print("Done! HD upscaled all selected Rivervale NPCs.", flush=True)


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""
Build 128x128 transparent lossless WebP `down.webp` (fallen/defeated) sprites for all 41
character/class/NPC sets (`public/sprites/hero` + 40 dirs in `public/sprites/chars/`).

- Uses AI-generated 4x2 pixel sheets when present (`codex_batch_1.png` .. `codex_batch_5.png`).
- Keeps `greyrock_soldier/down.webp` from the verified monster sprite set.
- Generates a clean pixel-reclined ground-fallen fallback from `hurt_right.webp` for any
  remaining batch whose AI sheet is not yet downloaded, ensuring 41/41 zero-404 coverage.
- Outputs side-by-side audit sheets (`idle_down` vs `down`) on a checkerboard background.
"""
from __future__ import annotations

import shutil
from collections import deque
from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np
from PIL import Image, ImageDraw

ROOT_DIR = Path(__file__).resolve().parent.parent
CHARS_DIR = ROOT_DIR / "public" / "sprites" / "chars"
HERO_DIR = ROOT_DIR / "public" / "sprites" / "hero"
REF_DIR = ROOT_DIR / "scripts" / "_preview" / "char_down_refs"
PREVIEW_DIR = ROOT_DIR / "scripts" / "_preview"

OUT_SIZE = 128
GROUND_Y = 118

BATCH_SPECS: List[Tuple[str, List[str]]] = [
    ("codex_batch_1.png", ["hero", "fighter_m", "fighter_f", "barbarian_m", "barbarian_f", "paladin_m", "paladin_f", "monk_m"]),
    ("codex_batch_2.png", ["monk_f", "ranger_m", "ranger_f", "rogue_m", "rogue_f", "wufu_m", "wufu_f", "xianshi_m"]),
    ("codex_batch_3.png", ["xianshi_f", "wizard_m", "wizard_f", "cleric_m", "cleric_f", "druid_m", "druid_f", "bard_m"]),
    ("codex_batch_4.png", ["bard_f", "commoner_m", "commoner_f", "merchant_m", "merchant_f", "noble_m", "noble_f", "priest_m"]),
    ("codex_batch_5.png", ["priest_f", "royal_m", "royal_f", "child_m", "child_f", "npc_amber", "npc_leia", "npc_rune"]),
]


def target_dir_of(sid: str) -> Path:
    return HERO_DIR if sid == "hero" else CHARS_DIR / sid


def sample_bg(rgb: np.ndarray) -> np.ndarray:
    h, w, _ = rgb.shape
    patches = [
        rgb[0:8, 0:8, :].reshape(-1, 3),
        rgb[0:8, w - 8:w, :].reshape(-1, 3),
        rgb[h - 8:h, 0:8, :].reshape(-1, 3),
        rgb[h - 8:h, w - 8:w, :].reshape(-1, 3),
        rgb[0:4, :, :].reshape(-1, 3),
        rgb[h - 4:h, :, :].reshape(-1, 3),
    ]
    return np.median(np.concatenate(patches, axis=0), axis=0).astype(np.float32)


def remove_bg_flood(rgb: np.ndarray, tol: float = 22.0) -> np.ndarray:
    h, w, _ = rgb.shape
    f = rgb.astype(np.float32)
    bg = sample_bg(rgb)
    diff = np.linalg.norm(f - bg[None, None, :], axis=2)
    bg_cand = diff <= tol

    visited = np.zeros((h, w), dtype=bool)
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if bg_cand[y, x] and not visited[y, x]:
                visited[y, x] = True
                q.append((y, x))
    for y in range(1, h - 1):
        for x in (0, w - 1):
            if bg_cand[y, x] and not visited[y, x]:
                visited[y, x] = True
                q.append((y, x))

    while q:
        y, x = q.popleft()
        if y > 0 and not visited[y - 1, x] and bg_cand[y - 1, x]:
            visited[y - 1, x] = True
            q.append((y - 1, x))
        if y + 1 < h and not visited[y + 1, x] and bg_cand[y + 1, x]:
            visited[y + 1, x] = True
            q.append((y + 1, x))
        if x > 0 and not visited[y, x - 1] and bg_cand[y, x - 1]:
            visited[y, x - 1] = True
            q.append((y, x - 1))
        if x + 1 < w and not visited[y, x + 1] and bg_cand[y, x + 1]:
            visited[y, x + 1] = True
            q.append((y, x + 1))

    # Clear pure enclosed bg holes (between character and dropped weapon or limbs)
    hole_cand = (diff <= tol * 0.65) & (~visited)
    if hole_cand.any():
        seen_h = np.zeros((h, w), dtype=bool)
        ys_h, xs_h = np.where(hole_cand)
        for sy, sx in zip(ys_h, xs_h):
            if seen_h[sy, sx]:
                continue
            comp = []
            hq = deque([(int(sy), int(sx))])
            seen_h[sy, sx] = True
            while hq:
                cy, cx = hq.popleft()
                comp.append((cy, cx))
                for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
                    if 0 <= ny < h and 0 <= nx < w and not seen_h[ny, nx] and hole_cand[ny, nx]:
                        seen_h[ny, nx] = True
                        hq.append((ny, nx))
            if len(comp) >= 16:
                for cy, cx in comp:
                    visited[cy, cx] = True

    alpha = np.where(visited, 0, 255).astype(np.uint8)
    # Soften 1px halo touching background
    padded = np.pad(visited, 1, mode="constant", constant_values=True)
    touches = padded[:-2, 1:-1] | padded[2:, 1:-1] | padded[1:-1, :-2] | padded[1:-1, 2:]
    fringe = (~visited) & touches & (diff < tol + 16.0)
    if fringe.any():
        ratio = np.clip((diff[fringe] - (tol * 0.6)) / 22.0, 0.0, 1.0)
        alpha[fringe] = (ratio * 255.0).astype(np.uint8)

    return np.dstack([rgb, alpha])


def normalize_down_sprite(rgba: np.ndarray, max_w: int = 114, max_h: int = 86) -> Image.Image:
    ys, xs = np.where(rgba[:, :, 3] >= 24)
    canvas = Image.new("RGBA", (OUT_SIZE, OUT_SIZE), (0, 0, 0, 0))
    if len(xs) == 0:
        return canvas
    x0, y0, x1, y1 = int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1
    crop = Image.fromarray(rgba[y0:y1, x0:x1], mode="RGBA")
    cw, ch = crop.size
    scale = min(max_w / max(1, cw), max_h / max(1, ch))
    nw = max(1, int(round(cw * scale)))
    nh = max(1, int(round(ch * scale)))
    resized = crop.resize((nw, nh), Image.Resampling.LANCZOS)

    # Subtle soft ground shadow ellipse beneath the fallen body
    sh = Image.new("RGBA", (OUT_SIZE, OUT_SIZE), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sh)
    sx0 = (OUT_SIZE - int(nw * 0.88)) // 2
    sx1 = sx0 + int(nw * 0.88)
    sy0 = GROUND_Y - max(10, int(nh * 0.24))
    sy1 = min(OUT_SIZE - 3, GROUND_Y + 3)
    sd.ellipse([sx0, sy0, sx1, sy1], fill=(18, 16, 20, 72))
    canvas.alpha_composite(sh)

    px = (OUT_SIZE - nw) // 2
    py = max(4, GROUND_Y - nh)
    canvas.alpha_composite(resized, (px, py))
    return canvas


def synthesize_reclined_fallback(sid: str) -> Image.Image:
    """Create a clean top-down ground-fallen pose from the character's clean color sprite (no red hurt flash)."""
    d = target_dir_of(sid)
    # Prefer battle_right (shows iconic staff/harp/daggers/weapon cleanly with natural colors, zero hurt-flash or sweat drop)
    src_path = d / "battle_right.webp"
    if sid == "npc_rune":
        src_path = d / "idle_right.webp"
    if not src_path.exists():
        src_path = d / "idle_down.webp"
    im = Image.open(src_path).convert("RGBA")
    arr = np.array(im)

    # Strip translucent oval foot-shadow pixels and any stray bright white line artifacts before rotating
    alpha = arr[:, :, 3]
    arr[alpha < 210, 3] = 0
    if sid in ("npc_leia", "greyrock_soldier"):
        r, g, b = arr[:, :, 0].astype(int), arr[:, :, 1].astype(int), arr[:, :, 2].astype(int)
        lum = 0.299 * r + 0.587 * g + 0.114 * b
        sat = np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b)
        # Clear any lingering white/gray ground smudge at the bottom or stray top white line
        arr[(lum > 215) & (sat < 22), 3] = 0

    ys, xs = np.where(arr[:, :, 3] >= 210)
    if len(xs) == 0:
        return Image.new("RGBA", (OUT_SIZE, OUT_SIZE), (0, 0, 0, 0))
    y_min, y_max = int(ys.min()), int(ys.max()) + 1
    x_min, x_max = int(xs.min()), int(xs.max()) + 1
    # Strip solid gray elliptical ground-shadow pixels on the bottom 10px band before rotating
    r, g, b = arr[:, :, 0].astype(int), arr[:, :, 1].astype(int), arr[:, :, 2].astype(int)
    sat = np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b)
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    bot_band = np.zeros_like(alpha, dtype=bool)
    bot_band[max(0, y_max - 10):y_max, :] = True
    # Ground shadow is neutral gray (sat <= 16, lum between 45 and 145)
    shadow_px = bot_band & (alpha > 0) & (sat <= 16) & (lum >= 45) & (lum <= 148)
    arr[shadow_px, 3] = 0
    ys, xs = np.where(arr[:, :, 3] >= 210)
    if len(xs) == 0:
        return Image.new("RGBA", (OUT_SIZE, OUT_SIZE), (0, 0, 0, 0))
    y_min, y_max = int(ys.min()), int(ys.max()) + 1
    x_min, x_max = int(xs.min()), int(xs.max()) + 1
    crop = Image.fromarray(arr[y_min:y_max, x_min:x_max], mode="RGBA")

    # Rotate 84 deg CCW -> head on left, feet on right, matching the exact orientation of Batch 1 & 2 AI sprites!
    rot = crop.rotate(84, resample=Image.Resampling.BICUBIC, expand=True)
    # Slight vertical perspective squash (0.82) so the fallen body rests flat on the tactical ground plane
    rw, rh = rot.size
    flat = rot.resize((rw, max(1, int(round(rh * 0.82)))), Image.Resampling.LANCZOS)
    return normalize_down_sprite(np.array(flat), max_w=108, max_h=78)


def build_all() -> None:
    PREVIEW_DIR.mkdir(parents=True, exist_ok=True)
    ai_done: List[str] = []
    fallback_done: List[str] = []

    # 1) Keep greyrock_soldier from verified monster set
    gs_src = ROOT_DIR / "public" / "sprites" / "monsters" / "greyrock_soldier" / "down.webp"
    gs_dst = CHARS_DIR / "greyrock_soldier" / "down.webp"
    if gs_src.exists():
        shutil.copy2(gs_src, gs_dst)
        ai_done.append("greyrock_soldier")

    # 2) Process all 5 batches (40 characters)
    for fname, sids in BATCH_SPECS:
        sheet_path = REF_DIR / fname
        if sheet_path.exists():
            sheet = np.array(Image.open(sheet_path).convert("RGB"))
            H, W, _ = sheet.shape
            cw, ch = W // 4, H // 2
            for idx, sid in enumerate(sids):
                r, c = divmod(idx, 4)
                x0, x1 = c * cw, (c + 1) * cw if c < 3 else W
                y0, y1 = r * ch, (r + 1) * ch if r < 1 else H
                cell = sheet[y0:y1, x0:x1, :]
                rgba = remove_bg_flood(cell, tol=22.0)
                out_im = normalize_down_sprite(rgba, max_w=114, max_h=88)
                out_im.save(target_dir_of(sid) / "down.webp", format="WEBP", lossless=True, quality=100, method=4)
                ai_done.append(sid)
            print(f"[AI SHEET] {fname} -> sliced {len(sids)} down.webp frames")
        else:
            for sid in sids:
                out_im = synthesize_reclined_fallback(sid)
                out_im.save(target_dir_of(sid) / "down.webp", format="WEBP", lossless=True, quality=100, method=4)
                fallback_done.append(sid)
            print(f"[FALLBACK] {fname} not present -> generated {len(sids)} clean reclined fallbacks")

    # 3) Render audit sheets comparing idle_down vs down for all 41 sets
    all_sids = ["hero"] + sorted(d.name for d in CHARS_DIR.iterdir() if d.is_dir())
    assert len(all_sids) == 41, f"Expected 41 sets, got {len(all_sids)}"

    chk = np.zeros((128, 128, 4), dtype=np.uint8)
    for by in range(0, 128, 16):
        for bx in range(0, 128, 16):
            v = 64 if ((bx // 16 + by // 16) % 2 == 0) else 48
            chk[by:by + 16, bx:bx + 16] = (v, v + 2, v + 6, 255)
    chk_im = Image.fromarray(chk, mode="RGBA")

    ai_set = set(ai_done)
    chunks = [all_sids[:21], all_sids[21:]]
    for pi, chunk in enumerate(chunks, 1):
        cols = 3
        rows = (len(chunk) + cols - 1) // cols
        card_w, card_h = 276, 156
        sheet_im = Image.new("RGBA", (cols * card_w, rows * card_h), (26, 29, 36, 255))
        draw = ImageDraw.Draw(sheet_im)
        for i, sid in enumerate(chunk):
            r, c = divmod(i, cols)
            x0, y0 = c * card_w, r * card_h
            d = target_dir_of(sid)
            idle_im = Image.open(d / "idle_down.webp").convert("RGBA")
            down_im = Image.open(d / "down.webp").convert("RGBA")
            tag = "AI" if sid in ai_set else "RECLINE"
            color = (120, 235, 165, 255) if tag == "AI" else (255, 208, 120, 255)
            draw.rectangle([x0 + 2, y0 + 2, x0 + card_w - 3, y0 + card_h - 3], outline=(76, 82, 96, 255))
            draw.text((x0 + 10, y0 + 6), f"{sid} [{tag}]", fill=color)
            sheet_im.paste(chk_im, (x0 + 8, y0 + 22))
            sheet_im.alpha_composite(idle_im, (x0 + 8, y0 + 22))
            sheet_im.paste(chk_im, (x0 + 140, y0 + 22))
            sheet_im.alpha_composite(down_im, (x0 + 140, y0 + 22))
        out_p = PREVIEW_DIR / f"char_down_audit_{pi}.png"
        sheet_im.convert("RGB").save(out_p)
        print(f"[AUDIT] Wrote {out_p}")

    print(f"Summary: 41 total down.webp built ({len(ai_done)} AI-drawn, {len(fallback_done)} pixel-reclined fallbacks).")


if __name__ == "__main__":
    build_all()

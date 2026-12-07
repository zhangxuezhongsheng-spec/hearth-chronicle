"""Studio-grade white-background matting & Galgame half-body framing for Leia's 6 final expressions.

Features:
1. Exterior pure-white flood-fill + targeted trapped-white pocket removal between hair curls & neck hair.
2. True alpha matting & white-background color decontamination on the 2px boundary ring (eliminates white/gray halo on dark backgrounds!).
3. Clean Galgame upper-body framing (head down to hips/sword crossguard, complete unclipped hair & crimson cloak on left, right, and top) -> 960x760 transparent WebP.
4. Outputs both a 6-panel QA contact sheet and a 1:1 zoomed close-up of `angry` on dark dungeon background.
"""
from __future__ import annotations

import os
from collections import deque

import numpy as np
from PIL import Image, ImageDraw

BRAIN = r"C:\Users\ASUS\.dsh\agy-accounts\acc_1795834794090_w1xev\.gemini\antigravity-cli\brain\03eac5ce-1ec6-459d-8f15-c7e5d23b4e03"
SOURCES: dict[str, str] = {
    "neutral": os.path.join(BRAIN, "leia_neutral_v3_1796530188176.jpg"),
    "smile": os.path.join(BRAIN, "leia_smile_1796530262701.jpg"),
    "angry": os.path.join(BRAIN, "leia_angry_v1_1796530935770.jpg"),
    "surprised": os.path.join(BRAIN, "leia_surprised_v2_1796530315847.jpg"),
    "shy": os.path.join(BRAIN, "leia_shy_v1_1796530266006.jpg"),
    "combat": os.path.join(BRAIN, "leia_combat_v1_1796530261366.jpg"),
}

OUT_DIR = r"C:\Users\ASUS\Desktop\埃隆迪亚大陆\source\public\portraits\leia"
QA_SHEET = r"C:\Users\ASUS\Desktop\埃隆迪亚大陆\source\scripts\_preview\leia_final_qa.png"
QA_CLOSEUP = r"C:\Users\ASUS\Desktop\埃隆迪亚大陆\source\scripts\_preview\leia_final_angry_closeup.png"

OUT_W, OUT_H = 960, 760


def matte_white_bg(im: Image.Image) -> Image.Image:
    """Remove pure white background + trapped hair pockets with clean anti-halo color decontamination."""
    # Pad top/left/right by 24px of pure white so border flood-fill cleanly reaches every exterior edge
    pad = 24
    pw, ph = im.width + pad * 2, im.height + pad
    padded = Image.new("RGB", (pw, ph), (255, 255, 255))
    padded.paste(im.convert("RGB"), (pad, pad))

    rgb = np.array(padded, dtype=np.float32)
    h, w = rgb.shape[:2]
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    mx = np.maximum(np.maximum(r, g), b)
    mn = np.minimum(np.minimum(r, g), b)
    sat = mx - mn
    lum = 0.299 * r + 0.587 * g + 0.114 * b

    # 1. Exterior BFS flood-fill through near-pure white (stops strictly at dark anime lineart & warm hair/skin/cloak)
    bg_cand = (lum > 240.0) & (sat < 16.0) & (mn > 232.0)
    bg = np.zeros((h, w), dtype=bool)
    q = deque()
    for x in range(w):
        if bg_cand[0, x]:
            bg[0, x] = True
            q.append((x, 0))
    for y in range(h):
        if bg_cand[y, 0] and not bg[y, 0]:
            bg[y, 0] = True
            q.append((0, y))
        if bg_cand[y, w - 1] and not bg[y, w - 1]:
            bg[y, w - 1] = True
            q.append((w - 1, y))

    while q:
        cx, cy = q.popleft()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = cx + dx, cy + dy
            if 0 <= nx < w and 0 <= ny < h and not bg[ny, nx] and bg_cand[ny, nx]:
                bg[ny, nx] = True
                q.append((nx, ny))

    # 2. Remove enclosed pure-white pockets trapped inside flowing hair curls & neck hair wisps
    #    Protect inner face/eyes (center x in [0.40..0.60], y in [0.10..0.24]) and white sleeves/skirt/collar (below y=0.22 inside torso)
    #    Pure white background inside hair curls has mn > 247 & sat < 8, whereas white sleeves/collar/eyes are warm/shaded (< 246 or smaller/shaded).
    yy, xx = np.mgrid[0:h, 0:w]
    pure_white = (~bg) & (mn > 247.0) & (sat < 8.0)
    # Protect face/eyes ellipse & inner collar/armor/skirt zone where real white clothing exists
    in_eyes = (xx > w * 0.40) & (xx < w * 0.60) & (yy > h * 0.11) & (yy < h * 0.23)
    in_clothing = (yy > h * 0.25) & (xx > w * 0.26) & (xx < w * 0.78)
    # Specifically allow hair-gap pockets: anywhere outside eyes & outside central clothing (i.e. flowing hair left/right, top bow loop, neck hair sides)
    pocket_zone = pure_white & (~in_eyes) & (~in_clothing)
    # Also allow tiny pure-white gaps right beside the neck hair (y in [0.18..0.28], x in [0.35..0.65], outside dark collar center [0.43..0.57])
    neck_hair_gap = pure_white & (yy > h * 0.16) & (yy < h * 0.29) & ((xx < w * 0.44) | (xx > w * 0.56)) & (xx > w * 0.34) & (xx < w * 0.66)
    pocket_seeds = pocket_zone | neck_hair_gap

    # Flood-fill from pocket seeds through soft white (bg_cand)
    pq = deque()
    ys_p, xs_p = np.where(pocket_seeds)
    for y, x in zip(ys_p.tolist(), xs_p.tolist()):
        if not bg[y, x]:
            bg[y, x] = True
            pq.append((x, y))
    while pq:
        cx, cy = pq.popleft()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = cx + dx, cy + dy
            if 0 <= nx < w and 0 <= ny < h and not bg[ny, nx] and bg_cand[ny, nx]:
                if not in_eyes[ny, nx] and not in_clothing[ny, nx]:
                    bg[ny, nx] = True
                    pq.append((nx, ny))

    # 3. Soft 2-ring anti-aliased matting + white color decontamination on boundary pixels!
    #    Ring 1 = pixels directly touching bg; Ring 2 = pixels touching Ring 1
    alpha = np.where(bg, 0.0, 255.0).astype(np.float32)

    def dilate4(m: np.ndarray) -> np.ndarray:
        out = m.copy()
        out[1:, :] |= m[:-1, :]
        out[:-1, :] |= m[1:, :]
        out[:, 1:] |= m[:, :-1]
        out[:, :-1] |= m[:, 1:]
        return out

    ring1 = dilate4(bg) & (~bg)
    ring2 = dilate4(bg | ring1) & (~(bg | ring1))

    # For boundary pixels blended with white background:
    # A pixel C = a * F + (1 - a) * 255 has brightness pulled toward 255.
    # For neutral/light edge pixels on ring1 & ring2, estimate alpha from distance to white (255,255,255)
    dist_white = np.sqrt(((255.0 - r) ** 2 + (255.0 - g) ** 2 + (255.0 - b) ** 2) / 3.0)

    # Ring 1: smooth alpha ramp for pixels close to white (dist_white < 95)
    r1_a = np.clip((dist_white - 10.0) / 85.0, 0.0, 1.0)
    # Never fade genuinely dark/saturated outline pixels (dist_white >= 95 -> alpha 1.0)
    alpha[ring1] = r1_a[ring1] * 255.0

    # Ring 2: only gently soften very bright pale halo pixels (dist_white < 42 & sat < 28)
    r2_soft = ring2 & (dist_white < 42.0) & (sat < 28.0)
    alpha[r2_soft] = np.clip((dist_white[r2_soft] - 6.0) / 36.0, 0.15, 1.0) * 255.0

    # True white un-premultiplication (color decontamination) on all semi-transparent edge pixels!
    # F = (C - (1 - a) * 255) / a -> completely removes white fringe when composited on dark dungeon bg!
    decontam = (alpha > 0.0) & (alpha < 252.0)
    a_frac = np.clip(alpha[decontam] / 255.0, 0.12, 1.0)[:, None]
    rgb[decontam] = np.clip((rgb[decontam] - (1.0 - a_frac) * 255.0) / a_frac, 0.0, 255.0)

    # Zero out rgb on fully transparent pixels for clean WebP compression
    rgb[alpha < 2.0] = 0.0
    alpha[alpha < 2.0] = 0.0

    rgba = np.dstack([rgb, alpha]).astype(np.uint8)
    # Remove the padding we added on left/right/top
    rgba = rgba[pad:, pad : pad + im.width]
    return Image.fromarray(rgba, "RGBA")


def crop_and_frame_galgame(matted: Image.Image) -> Image.Image:
    """Frame upper-body Galgame portrait (head to upper thighs/hips, unclipped left/right/top) onto 960x760."""
    # Crop from top (y=0) down to 72% height (just below gloved hand & golden sword crossguard, showing full cape width cleanly)
    w, h = matted.size
    crop_h = int(round(h * 0.72))
    bust = matted.crop((0, 0, w, crop_h))

    # Scale so bust fits comfortably inside 960x760 with ~22px headroom at top and bottom flush at 760
    target_h = OUT_H - 22
    scale = min(target_h / bust.height, (OUT_W - 40) / bust.width)
    nw = int(round(bust.width * scale))
    nh = int(round(bust.height * scale))
    resized = bust.resize((nw, nh), Image.Resampling.LANCZOS)

    canvas = Image.new("RGBA", (OUT_W, OUT_H), (0, 0, 0, 0))
    paste_x = (OUT_W - nw) // 2
    paste_y = OUT_H - nh
    canvas.alpha_composite(resized, (paste_x, paste_y))
    return canvas


def main() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    os.makedirs(os.path.dirname(QA_SHEET), exist_ok=True)

    framed_all: dict[str, Image.Image] = {}
    for mood, src_path in SOURCES.items():
        if not os.path.exists(src_path):
            raise FileNotFoundError(f"Missing generated source for {mood}: {src_path}")
        im = Image.open(src_path)
        matted = matte_white_bg(im)
        framed = crop_and_frame_galgame(matted)
        out_path = os.path.join(OUT_DIR, f"{mood}.webp")
        framed.save(out_path, "WEBP", quality=93, method=6)
        framed_all[mood] = framed
        print(f"Saved {mood:10s} -> {out_path} ({os.path.getsize(out_path):,} bytes)")

    # 1. Render 6-panel QA sheet on dark dungeon backdrop
    tw, th = 480, 380
    qa = Image.new("RGB", (tw * 3, th * 2), (20, 17, 22))
    draw = ImageDraw.Draw(qa)
    order = ["neutral", "smile", "angry", "surprised", "shy", "combat"]
    for i, mood in enumerate(order):
        gx, gy = (i % 3) * tw, (i // 3) * th
        cell = Image.new("RGBA", (tw, th), (24, 21, 24, 255))
        small = framed_all[mood].resize((tw, th), Image.Resampling.LANCZOS)
        comp = Image.alpha_composite(cell, small).convert("RGB")
        qa.paste(comp, (gx, gy))
        draw.rectangle([gx, gy, gx + tw - 1, gy + th - 1], outline=(90, 74, 56), width=1)
        draw.rectangle([gx + 8, gy + 8, gx + 125, gy + 32], fill=(12, 10, 14))
        draw.text((gx + 16, gy + 14), mood.upper(), fill=(246, 214, 152))
    qa.save(QA_SHEET)

    # 2. Render 1:1 close-up of `angry` on dark dungeon grid backdrop (matching user's screenshot!)
    bg = Image.new("RGBA", (OUT_W, OUT_H), (22, 20, 22, 255))
    bdraw = ImageDraw.Draw(bg)
    for y in range(0, OUT_H, 48):
        bdraw.line([(0, y), (OUT_W, y)], fill=(34, 30, 32, 255), width=1)
    for x in range(0, OUT_W, 92):
        bdraw.line([(x, 0), (x, OUT_H)], fill=(34, 30, 32, 255), width=1)
    closeup = Image.alpha_composite(bg, framed_all["angry"]).convert("RGB")
    closeup.save(QA_CLOSEUP)
    print(f"Saved QA sheet: {QA_SHEET}")
    print(f"Saved 1:1 angry close-up: {QA_CLOSEUP}")


if __name__ == "__main__":
    main()

"""Matte Rune's 2 Galgame half-body portraits and the Cave Boss portrait cleanly onto transparent WebPs."""
from __future__ import annotations

import os
from collections import deque

import numpy as np
from PIL import Image, ImageDraw

BRAIN = r"C:\Users\ASUS\.dsh\agy-accounts\acc_1795834794090_w1xev\.gemini\antigravity-cli\brain\03eac5ce-1ec6-459d-8f15-c7e5d23b4e03"
RUNE_SOURCES = {
    "neutral": os.path.join(BRAIN, "rune_neutral_v2_1796531557871.jpg"),
    "serious": os.path.join(BRAIN, "rune_serious_v1_1796532102626.jpg"),
}
BOSS_SOURCE = os.path.join(BRAIN, "bonebreaker_cave_troll_boss_1796531511864.jpg")

RUNE_OUT_DIR = r"C:\Users\ASUS\Desktop\埃隆迪亚大陆\source\public\portraits\rune"
BOSS_OUT_PATH = r"C:\Users\ASUS\Desktop\埃隆迪亚大陆\source\public\sprites\bosses\cave_bonebreaker_troll\portrait.webp"
QA_PATH = r"C:\Users\ASUS\Desktop\埃隆迪亚大陆\source\scripts\_preview\rune_and_boss_qa.png"


def matte_white(im: Image.Image, allow_bottom_seed: bool = False) -> Image.Image:
    pad = 24
    pw, ph = im.width + pad * 2, im.height + pad * (2 if allow_bottom_seed else 1)
    padded = Image.new("RGB", (pw, ph), (255, 255, 255))
    padded.paste(im.convert("RGB"), (pad, pad))

    rgb = np.array(padded, dtype=np.float32)
    h, w = rgb.shape[:2]
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    mx = np.maximum(np.maximum(r, g), b)
    mn = np.minimum(np.minimum(r, g), b)
    sat = mx - mn
    lum = 0.299 * r + 0.587 * g + 0.114 * b

    bg_cand = (lum > 240.0) & (sat < 16.0) & (mn > 232.0)
    bg = np.zeros((h, w), dtype=bool)
    q = deque()
    for x in range(w):
        if bg_cand[0, x]:
            bg[0, x] = True
            q.append((x, 0))
        if allow_bottom_seed and bg_cand[h - 1, x] and not bg[h - 1, x]:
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
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = cx + dx, cy + dy
            if 0 <= nx < w and 0 <= ny < h and not bg[ny, nx] and bg_cand[ny, nx]:
                bg[ny, nx] = True
                q.append((nx, ny))

    # Also remove enclosed pure-white background gaps (boss crystals everywhere outside face;
    # for character portraits only in outer hair strand pockets so eyes & metallic armor highlights stay 100% solid!)
    pure_white = (~bg) & (mn > 249.0) & (sat < 6.0)
    ys_p, xs_p = np.where(pure_white)
    pq = deque()
    for y, x in zip(ys_p.tolist(), xs_p.tolist()):
        if allow_bottom_seed:
            if w * 0.34 < x < w * 0.62 and h * 0.24 < y < h * 0.44:
                continue
        else:
            # Only outer left hair-strand gap in upper head band; protect face, eyes, and right pauldron highlights
            if not (y < h * 0.30 and x < w * 0.44):
                continue
        if not bg[y, x]:
            bg[y, x] = True
            pq.append((x, y))
    while pq:
        cx, cy = pq.popleft()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = cx + dx, cy + dy
            if 0 <= nx < w and 0 <= ny < h and not bg[ny, nx] and bg_cand[ny, nx]:
                bg[ny, nx] = True
                pq.append((nx, ny))

    def dilate4(m: np.ndarray) -> np.ndarray:
        out = m.copy()
        out[1:, :] |= m[:-1, :]
        out[:-1, :] |= m[1:, :]
        out[:, 1:] |= m[:, :-1]
        out[:, :-1] |= m[:, 1:]
        return out

    alpha = np.where(bg, 0.0, 255.0).astype(np.float32)
    ring1 = dilate4(bg) & (~bg)
    ring2 = dilate4(bg | ring1) & (~(bg | ring1))
    dist_white = np.sqrt(((255.0 - r) ** 2 + (255.0 - g) ** 2 + (255.0 - b) ** 2) / 3.0)
    alpha[ring1] = np.clip((dist_white[ring1] - 10.0) / 85.0, 0.0, 1.0) * 255.0
    r2_soft = ring2 & (dist_white < 42.0) & (sat < 28.0)
    alpha[r2_soft] = np.clip((dist_white[r2_soft] - 6.0) / 36.0, 0.15, 1.0) * 255.0

    decontam = (alpha > 0.0) & (alpha < 252.0)
    a_frac = np.clip(alpha[decontam] / 255.0, 0.12, 1.0)[:, None]
    rgb[decontam] = np.clip((rgb[decontam] - (1.0 - a_frac) * 255.0) / a_frac, 0.0, 255.0)
    rgb[alpha < 2.0] = 0.0
    alpha[alpha < 2.0] = 0.0

    rgba = np.dstack([rgb, alpha]).astype(np.uint8)
    rgba = rgba[pad : pad + im.height, pad : pad + im.width]
    return Image.fromarray(rgba, "RGBA")


def main() -> None:
    os.makedirs(RUNE_OUT_DIR, exist_ok=True)
    os.makedirs(os.path.dirname(BOSS_OUT_PATH), exist_ok=True)
    os.makedirs(os.path.dirname(QA_PATH), exist_ok=True)

    runes = {}
    for mood, path in RUNE_SOURCES.items():
        matted = matte_white(Image.open(path), allow_bottom_seed=False)
        # Crop waist-up (~80% height) & frame to 960x760 matching Leia portraits
        w, h = matted.size
        bust = matted.crop((0, 0, w, int(round(h * 0.80))))
        target_h = 738
        scale = min(target_h / bust.height, 920 / bust.width)
        nw, nh = int(round(bust.width * scale)), int(round(bust.height * scale))
        resized = bust.resize((nw, nh), Image.Resampling.LANCZOS)
        canvas = Image.new("RGBA", (960, 760), (0, 0, 0, 0))
        canvas.alpha_composite(resized, ((960 - nw) // 2, 760 - nh))
        out = os.path.join(RUNE_OUT_DIR, f"{mood}.webp")
        canvas.save(out, "WEBP", quality=93, method=6)
        runes[mood] = canvas
        print(f"Saved Rune {mood} -> {out}")

    # Cave Boss portrait -> 768x768 transparent WebP
    boss_matted = matte_white(Image.open(BOSS_SOURCE), allow_bottom_seed=True)
    boss_matted.thumbnail((740, 740), Image.Resampling.LANCZOS)
    boss_canvas = Image.new("RGBA", (768, 768), (0, 0, 0, 0))
    boss_canvas.alpha_composite(boss_matted, ((768 - boss_matted.width) // 2, 768 - boss_matted.height - 8))
    boss_canvas.save(BOSS_OUT_PATH, "WEBP", quality=92, method=6)
    print(f"Saved Cave Boss -> {BOSS_OUT_PATH}")

    # QA sheet on dark backdrop
    qa = Image.new("RGB", (480 * 3, 420), (18, 20, 26))
    draw = ImageDraw.Draw(qa)
    items = [("RUNE NEUTRAL", runes["neutral"]), ("RUNE SERIOUS", runes["serious"]), ("CAVE BOSS", boss_canvas)]
    for i, (label, img) in enumerate(items):
        cell = Image.new("RGBA", (480, 420), (22, 24, 32, 255))
        th = img.copy()
        th.thumbnail((460, 396), Image.Resampling.LANCZOS)
        cell.alpha_composite(th, ((480 - th.width) // 2, 420 - th.height))
        qa.paste(cell.convert("RGB"), (i * 480, 0))
        draw.rectangle([i * 480 + 8, 8, i * 480 + 165, 32], fill=(10, 12, 16))
        draw.text((i * 480 + 16, 14), label, fill=(240, 212, 152))
    qa.save(QA_PATH)
    print(f"Saved QA -> {QA_PATH}")


if __name__ == "__main__":
    main()

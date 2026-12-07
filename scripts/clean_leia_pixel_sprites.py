"""Clean white floor pads, stray top border lines, and exterior white/pink halos from npc_leia pixel sprites."""
from __future__ import annotations

import glob
import os
from collections import deque

import numpy as np
from PIL import Image, ImageDraw

SPRITE_DIR = r"C:\Users\ASUS\Desktop\埃隆迪亚大陆\source\public\sprites\chars\npc_leia"
QA_PATH = r"C:\Users\ASUS\Desktop\埃隆迪亚大陆\source\scripts\_preview\npc_leia_sprites_after.png"


def connected_components(mask: np.ndarray) -> list[list[tuple[int, int]]]:
    h, w = mask.shape
    vis = np.zeros((h, w), dtype=bool)
    comps: list[list[tuple[int, int]]] = []
    for y in range(h):
        for x in range(w):
            if not mask[y, x] or vis[y, x]:
                continue
            q = deque([(x, y)])
            vis[y, x] = True
            pts = []
            while q:
                cx, cy = q.popleft()
                pts.append((cx, cy))
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nx, ny = cx + dx, cy + dy
                    if 0 <= nx < w and 0 <= ny < h and mask[ny, nx] and not vis[ny, nx]:
                        vis[ny, nx] = True
                        q.append((nx, ny))
            comps.append(pts)
    return comps


def clean_sprite(path: str) -> Image.Image:
    name = os.path.basename(path)
    im = Image.open(path).convert("RGBA")
    arr = np.array(im, dtype=np.uint8)
    h, w = arr.shape[:2]

    # 1. Remove faint stray alpha dust and thin horizontal slice artifacts near top/bottom edges
    arr[arr[..., 3] < 24] = [0, 0, 0, 0]
    comps = connected_components(arr[..., 3] > 0)
    for pts in comps:
        xs = [p[0] for p in pts]
        ys = [p[1] for p in pts]
        bw = max(xs) - min(xs) + 1
        bh = max(ys) - min(ys) + 1
        # Kill thin horizontal border lines (<= 4px tall) near top/bottom edge, or tiny dust (< 10px)
        if (bh <= 4 and (min(ys) < 12 or max(ys) > h - 10)) or len(pts) < 8:
            for x, y in pts:
                arr[y, x] = [0, 0, 0, 0]

    # 2. Identify dark pixel-art outline vs bright exterior halo / floor pad
    rgb = arr[..., :3].astype(np.int16)
    alpha = arr[..., 3]
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    mx = np.maximum(np.maximum(r, g), b)
    mn = np.minimum(np.minimum(r, g), b)
    sat = mx - mn
    lum = (0.299 * r + 0.587 * g + 0.114 * b)

    is_hurt = name.startswith("hurt_")
    is_attack = name.startswith("attack_")
    is_sweat = name == "emote_sweat.webp"

    if is_hurt:
        # Red-tinted hurt sprites: exterior background is pale pink/salmon (lum > 115, r > 180, g > 105, b > 105)
        # while the character outline is dark crimson (lum < 95).
        halo_cand = (alpha > 0) & (
            ((r > 180) & (g > 105) & (b > 105))
            | ((lum > 165) & (sat < 45))
            | (alpha < 140)
        )
    elif is_sweat:
        # Preserve pale-blue sweat drop (b - r >= 8) while stripping pure neutral white rim
        halo_cand = (alpha > 0) & (
            ((lum > 215) & (sat < 14))
            | ((alpha < 140) & (lum > 170) & (sat < 16))
        )
    else:
        # Standard sprites: exterior background/white rim/gray-white ground pad under boots.
        # Stop strictly at the dark brown/black outline (lum < 88) or saturated character colors (armor/cape/skin).
        # Note: Keep gray-blue helmet steel (inside dark outline!) untouched by only flood-filling from OUTSIDE!
        halo_cand = (alpha > 0) & (
            # White / light gray outer fringe & white ground pad border
            ((lum > 180) & (sat < 38))
            # Soft anti-aliased light neutral edge
            | ((alpha < 170) & (lum > 135) & (sat < 42))
            # Grayish-brown translucent floor shadow plate under boots (low saturation, low-mid brightness, below boots)
            | ((sat < 26) & (lum > 85) & (lum < 185))
        )
        # Protect attack slash arc on attack_left/right (it sits at mid-body y < 0.78*h with a gray border)
        if is_attack:
            # Only let the mid-gray shadow eater run below y = 84% of character height; above that, only strip pure bright white > 228
            slash_zone = np.zeros((h, w), dtype=bool)
            slash_zone[: int(h * 0.80), :] = True
            halo_cand = np.where(
                slash_zone,
                (alpha > 0) & (((lum > 232) & (sat < 18)) | ((alpha < 120) & (lum > 175) & (sat < 28))),
                halo_cand,
            )

    # Exterior BFS flood-fill starting from all transparent pixels (and image border)
    vis = np.zeros((h, w), dtype=bool)
    q = deque()
    for y in range(h):
        for x in range(w):
            if alpha[y, x] == 0 or (
                (x == 0 or x == w - 1 or y == 0 or y == h - 1) and halo_cand[y, x]
            ):
                vis[y, x] = True
                q.append((x, y))

    kill = np.zeros((h, w), dtype=bool)
    while q:
        cx, cy = q.popleft()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = cx + dx, cy + dy
            if 0 <= nx < w and 0 <= ny < h and not vis[ny, nx]:
                if halo_cand[ny, nx]:
                    vis[ny, nx] = True
                    kill[ny, nx] = True
                    q.append((nx, ny))

    arr[kill] = [0, 0, 0, 0]

    # 3. Second pass: clean the dark-gray shadow core underneath the boots that was enclosed inside the white ground pad!
    # Find the boot bottom outline: on standing/battle/walk/portrait sprites, the ugly oval shadow pad sits in the bottom
    # ~14% of the bounding box and has low saturation (sat < 28) & no bright skin/gold/red armor.
    if not name.startswith("emote_") and name != "down.webp":
        ys_nz = np.where(arr[..., 3] > 0)[0]
        if len(ys_nz):
            y_bot = int(ys_nz.max())
            # Flood from bottom-most exposed edge through the low-sat shadow oval directly under boots
            rgb2 = arr[..., :3].astype(np.int16)
            a2 = arr[..., 3]
            r2, g2, b2 = rgb2[..., 0], rgb2[..., 1], rgb2[..., 2]
            sat2 = np.maximum(np.maximum(r2, g2), b2) - np.minimum(np.minimum(r2, g2), b2)
            lum2 = 0.299 * r2 + 0.587 * g2 + 0.114 * b2
            # Shadow band: bottom 14px (or 26px for 256px portrait)
            band = 26 if h >= 200 else 13
            y_cut = max(0, y_bot - band)
            if is_hurt:
                shadow_cand = (a2 > 0) & (np.arange(h)[:, None] >= y_cut) & (r2 > 140) & (g2 > 65) & (b2 > 65)
            else:
                # Boot leather is warm brown (r - b >= 22); shadow pad is cool/neutral gray-taupe (r - b < 22 and lum > 62)
                shadow_cand = (
                    (a2 > 0)
                    & (np.arange(h)[:, None] >= y_cut)
                    & ((r2 - b2) < 22)
                    & (sat2 < 30)
                    & (lum2 > 62)
                )
            vis2 = np.zeros((h, w), dtype=bool)
            q2 = deque()
            for y in range(y_cut, h):
                for x in range(w):
                    if a2[y, x] == 0:
                        vis2[y, x] = True
                        q2.append((x, y))
            kill2 = np.zeros((h, w), dtype=bool)
            while q2:
                cx, cy = q2.popleft()
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nx, ny = cx + dx, cy + dy
                    if 0 <= nx < w and y_cut <= ny < h and not vis2[ny, nx] and shadow_cand[ny, nx]:
                        vis2[ny, nx] = True
                        kill2[ny, nx] = True
                        q2.append((nx, ny))
            arr[kill2] = [0, 0, 0, 0]

    # 4. Final 1px edge de-fringe: any remaining edge pixel touching transparency with bright neutral white tint -> soften/strip
    for _ in range(2):
        a = arr[..., 3]
        trans = a == 0
        touch = np.zeros_like(trans)
        touch[1:, :] |= trans[:-1, :]
        touch[:-1, :] |= trans[1:, :]
        touch[:, 1:] |= trans[:, :-1]
        touch[:, :-1] |= trans[:, 1:]
        rgb3 = arr[..., :3].astype(np.int16)
        r3, g3, b3 = rgb3[..., 0], rgb3[..., 1], rgb3[..., 2]
        sat3 = np.maximum(np.maximum(r3, g3), b3) - np.minimum(np.minimum(r3, g3), b3)
        lum3 = 0.299 * r3 + 0.587 * g3 + 0.114 * b3
        if is_hurt:
            fringe = (a > 0) & touch & (r3 > 195) & (g3 > 115) & (b3 > 115)
        else:
            fringe = (a > 0) & touch & (lum3 > 195) & (sat3 < 28)
            if is_attack:
                fringe &= (np.arange(h)[:, None] >= int(h * 0.80)) | (lum3 > 238)
        arr[fringe] = [0, 0, 0, 0]

    # 5. Clean any tiny orphaned islands left behind (< 8 px)
    for pts in connected_components(arr[..., 3] > 0):
        if len(pts) < 8:
            for x, y in pts:
                arr[y, x] = [0, 0, 0, 0]

    return Image.fromarray(arr, "RGBA")


def main() -> None:
    files = sorted(glob.glob(os.path.join(SPRITE_DIR, "*.webp")))
    cols = 6
    cell = 150
    rows = (len(files) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * cell, rows * cell), (32, 36, 44))
    draw = ImageDraw.Draw(sheet)

    for i, p in enumerate(files):
        cleaned = clean_sprite(p)
        cleaned.save(p, "WEBP", lossless=True, quality=100, method=6)
        thumb = cleaned.copy()
        thumb.thumbnail((128, 128), Image.NEAREST)
        x = (i % cols) * cell + (cell - thumb.width) // 2
        y = (i // cols) * cell + 4
        sheet.paste(thumb, (x, y), thumb)
        draw.text(
            ((i % cols) * cell + 4, (i // cols) * cell + 132),
            os.path.basename(p).replace(".webp", ""),
            fill=(220, 220, 200),
        )
    os.makedirs(os.path.dirname(QA_PATH), exist_ok=True)
    sheet.save(QA_PATH)
    print(f"Cleaned {len(files)} npc_leia sprites -> QA sheet at {QA_PATH}")


if __name__ == "__main__":
    main()

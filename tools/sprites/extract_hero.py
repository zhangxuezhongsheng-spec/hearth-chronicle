#!/usr/bin/env python3
from collections import deque
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

SRC = Path(r"C:\Users\ASUS\.dsh\agy-link\media\session-9bceef99-6a22-495c-b4a3-5af58ca250ee-sha256_68f1512773cf0e6b89b307caa2ea2900e-88crr7.png")
SOURCE_DIR = Path(__file__).resolve().parents[2]
ROOT_DIR = SOURCE_DIR.parent
OUT_DIR = SOURCE_DIR / "public" / "sprites" / "hero"
PREVIEW_PATH = ROOT_DIR / "_previews" / "hero-sprites-sheet.png"

CANVAS = 128
FOOT_Y = 116


def extract_clean_sprite(
    img: Image.Image,
    box: tuple[int, int, int, int],
    *,
    remove_shadow_bottom: int = 0,
    clear_rects: list[tuple[int, int, int, int]] | None = None,
    clear_interior_white: bool = False,
) -> Image.Image:
    sub = img.crop(box).convert("RGB")
    arr = np.asarray(sub, dtype=np.float32)
    h, w, _ = arr.shape

    if clear_rects:
        for rx0, ry0, rx1, ry1 in clear_rects:
            arr[max(0, ry0):min(h, ry1), max(0, rx0):min(w, rx1)] = 255.0

    mx = arr.max(axis=2)
    mn = arr.min(axis=2)
    lum = arr.mean(axis=2)
    sat = np.where(mx > 1e-3, (mx - mn) / np.maximum(mx, 1.0), 0.0)

    bg_cand = (lum > 176.0) & (sat < 0.13)
    if remove_shadow_bottom > 0:
        sh_y = max(0, h - remove_shadow_bottom)
        soft_shadow = (lum > 110.0) & (sat < 0.15)
        bg_cand[sh_y:, :] |= soft_shadow[sh_y:, :]

    visited = np.zeros((h, w), dtype=bool)
    q: deque[tuple[int, int]] = deque()
    for x in range(w):
        if bg_cand[0, x]:
            visited[0, x] = True
            q.append((0, x))
        if bg_cand[h - 1, x]:
            visited[h - 1, x] = True
            q.append((h - 1, x))
    for y in range(h):
        if bg_cand[y, 0] and not visited[y, 0]:
            visited[y, 0] = True
            q.append((y, 0))
        if bg_cand[y, w - 1] and not visited[y, w - 1]:
            visited[y, w - 1] = True
            q.append((y, w - 1))

    while q:
        cy, cx = q.popleft()
        for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
            if 0 <= ny < h and 0 <= nx < w and not visited[ny, nx] and bg_cand[ny, nx]:
                visited[ny, nx] = True
                q.append((ny, nx))

    alpha = np.where(visited, 0, 255).astype(np.uint8)

    for _ in range(3):
        pad = np.pad(alpha == 0, 1, mode="constant", constant_values=True)
        near_bg = pad[:-2, 1:-1] | pad[2:, 1:-1] | pad[1:-1, :-2] | pad[1:-1, 2:]
        fringe = (alpha > 0) & near_bg & (lum > 142.0) & (sat < 0.16)
        alpha[fringe] = 0

    if clear_interior_white:
        pure_white = (alpha > 0) & (lum > 224.0) & (sat < 0.07)
        pure_white[: int(h * 0.42), int(w * 0.22) : int(w * 0.78)] = False
        vis2 = np.zeros((h, w), dtype=bool)
        for y in range(h):
            for x in range(w):
                if pure_white[y, x] and not vis2[y, x]:
                    comp = [(y, x)]
                    vis2[y, x] = True
                    q2 = deque([(y, x)])
                    while q2:
                        cy, cx = q2.popleft()
                        for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
                            if 0 <= ny < h and 0 <= nx < w and pure_white[ny, nx] and not vis2[ny, nx]:
                                vis2[ny, nx] = True
                                comp.append((ny, nx))
                                q2.append((ny, nx))
                    if len(comp) >= 12:
                        for cy, cx in comp:
                            alpha[cy, cx] = 0

    rgba = np.dstack([arr.astype(np.uint8), alpha])
    im = Image.fromarray(rgba, mode="RGBA")
    bbox = im.getbbox()
    return im.crop(bbox) if bbox else im


def trim_feet_shadow(im: Image.Image) -> Image.Image:
    arr = np.asarray(im, dtype=np.float32).copy()
    h, w, _ = arr.shape
    alpha = arr[:, :, 3]
    rgb = arr[:, :, :3]
    mx = rgb.max(axis=2)
    mn = rgb.min(axis=2)
    sat = np.where(mx > 1e-3, (mx - mn) / np.maximum(mx, 1.0), 0.0)
    lum = rgb.mean(axis=2)

    scan_start = int(h * 0.78)
    for y in range(h - 1, scan_start - 1, -1):
        row_a = alpha[y] > 0
        if not np.any(row_a):
            continue
        is_shoe_or_outline = row_a & ((sat > 0.17) | (lum < 56.0))
        if np.sum(is_shoe_or_outline) < 4:
            alpha[y, :] = 0
        else:
            xs = np.where(is_shoe_or_outline)[0]
            x_lo, x_hi = max(0, xs.min() - 2), min(w - 1, xs.max() + 2)
            for x in range(w):
                if (x < x_lo or x > x_hi) and alpha[y, x] > 0 and sat[y, x] < 0.16 and lum[y, x] > 65:
                    alpha[y, x] = 0
            if y < h - 10 and np.sum(is_shoe_or_outline) > 16:
                break

    arr[:, :, 3] = alpha
    out = Image.fromarray(arr.astype(np.uint8), mode="RGBA")
    bbox = out.getbbox()
    return out.crop(bbox) if bbox else out


def keep_main_components(im: Image.Image, min_area: int = 80) -> Image.Image:
    arr = np.asarray(im).copy()
    h, w, _ = arr.shape
    a = arr[:, :, 3] > 20
    vis = np.zeros((h, w), dtype=bool)
    for y in range(h):
        for x in range(w):
            if a[y, x] and not vis[y, x]:
                comp = [(y, x)]
                vis[y, x] = True
                q = deque([(y, x)])
                while q:
                    cy, cx = q.popleft()
                    for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
                        if 0 <= ny < h and 0 <= nx < w and a[ny, nx] and not vis[ny, nx]:
                            vis[ny, nx] = True
                            comp.append((ny, nx))
                            q.append((ny, nx))
                if len(comp) < min_area:
                    for cy, cx in comp:
                        arr[cy, cx, 3] = 0
    out = Image.fromarray(arr, mode="RGBA")
    bbox = out.getbbox()
    return out.crop(bbox) if bbox else out


def place_on_canvas(sprite: Image.Image, target_h: int, *, add_shadow: bool = True, x_offset: int = 0) -> Image.Image:
    scale = target_h / max(1, sprite.height)
    new_w = max(1, int(round(sprite.width * scale)))
    new_h = max(1, int(round(sprite.height * scale)))
    if new_w > CANVAS - 6:
        scale2 = (CANVAS - 6) / new_w
        new_w = CANVAS - 6
        new_h = max(1, int(round(new_h * scale2)))

    resized = sprite.resize((new_w, new_h), Image.Resampling.NEAREST)
    canvas = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))
    if add_shadow:
        sh = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))
        d = ImageDraw.Draw(sh)
        sw = min(int(new_w * 0.62), 68)
        sx0 = CANVAS // 2 - sw // 2 + x_offset
        d.ellipse([sx0, FOOT_Y - 7, sx0 + sw, FOOT_Y + 5], fill=(28, 20, 16, 95))
        canvas.alpha_composite(sh)

    px = (CANVAS - new_w) // 2 + x_offset
    py = FOOT_Y - new_h
    canvas.alpha_composite(resized, (px, py))
    return canvas


def draw_pixel_dust(canvas: Image.Image) -> Image.Image:
    px_layer = Image.new("RGBA", (32, 32), (0, 0, 0, 0))
    d = ImageDraw.Draw(px_layer)
    for cx, cy, r in [(5, 26, 2), (2, 24, 1), (8, 27, 1)]:
        d.rectangle([cx - r, cy - r, cx + r, cy + r], fill=(246, 236, 220, 215))
    d.point((4, 28), fill=(186, 166, 146, 175))
    d.point((6, 28), fill=(186, 166, 146, 175))
    out = canvas.copy()
    out.alpha_composite(px_layer.resize((CANVAS, CANVAS), Image.Resampling.NEAREST))
    return out


def draw_pixel_slash(canvas: Image.Image) -> Image.Image:
    # 在 32x32 網格繪製連貫、俐落、帶像素光暈的彎月斬擊劍弧
    px_layer = Image.new("RGBA", (32, 32), (0, 0, 0, 0))
    d = ImageDraw.Draw(px_layer)
    # 內外弧線像素填充（連貫不間斷）
    arc_rows = [
        (12, 24, 25, (255, 248, 228, 175)),
        (13, 25, 27, (255, 252, 240, 220)),
        (14, 26, 28, (255, 252, 242, 240)),
        (15, 27, 29, (255, 252, 244, 245)),
        (16, 27, 30, (255, 252, 244, 250)),
        (17, 28, 30, (255, 254, 246, 255)),
        (18, 28, 30, (255, 254, 246, 255)),
        (19, 28, 30, (255, 254, 246, 255)),
        (20, 27, 30, (255, 252, 244, 250)),
        (21, 27, 29, (255, 252, 242, 245)),
        (22, 26, 29, (255, 250, 238, 240)),
        (23, 25, 28, (255, 248, 232, 230)),
        (24, 23, 27, (245, 238, 226, 215)),
        (25, 21, 25, (238, 230, 218, 195)),
    ]
    for y, x0, x1, col in arc_rows:
        for x in range(x0, x1 + 1):
            d.point((x, y), fill=col)
    # 內側淡淡劍氣餘韻
    for y, x in [(16, 26), (17, 27), (18, 27), (19, 27), (20, 26), (21, 26), (22, 25), (23, 24)]:
        d.point((x, y), fill=(224, 216, 206, 150))
    out = canvas.copy()
    out.alpha_composite(px_layer.resize((CANVAS, CANVAS), Image.Resampling.NEAREST))
    return out


def make_step_bob_frame(base_canvas: Image.Image, tilt_deg: float = 3.2, dy: int = -4) -> Image.Image:
    rot = base_canvas.rotate(tilt_deg, resample=Image.Resampling.NEAREST, expand=False, center=(CANVAS // 2, FOOT_Y - 12))
    out = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))
    out.alpha_composite(rot, (0, dy))
    return out


def make_hurt_frame(ready_canvas: Image.Image) -> Image.Image:
    tilted = ready_canvas.rotate(10, resample=Image.Resampling.NEAREST, expand=False, center=(CANVAS // 2, FOOT_Y))
    arr = np.asarray(tilted, dtype=np.float32)
    mask = arr[:, :, 3] > 20
    arr[mask, 0] = np.clip(arr[mask, 0] * 1.24 + 30, 0, 255)
    arr[mask, 1] = np.clip(arr[mask, 1] * 0.84, 0, 255)
    arr[mask, 2] = np.clip(arr[mask, 2] * 0.84, 0, 255)
    out = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))
    out.alpha_composite(Image.fromarray(arr.astype(np.uint8), mode="RGBA"), (-5, -2))

    drop = Image.new("RGBA", (32, 32), (0, 0, 0, 0))
    d = ImageDraw.Draw(drop)
    for x, y in [(24, 5), (23, 6), (25, 6), (22, 7), (26, 7), (22, 8), (26, 8), (23, 9), (24, 9), (25, 9)]:
        d.point((x, y), fill=(68, 56, 52, 255))
    for x, y in [(24, 6), (23, 7), (24, 7), (25, 7), (23, 8), (24, 8), (25, 8)]:
        d.point((x, y), fill=(196, 224, 246, 255))
    d.point((23, 7), fill=(255, 255, 255, 255))
    out.alpha_composite(drop.resize((CANVAS, CANVAS), Image.Resampling.NEAREST))
    return out


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    img = Image.open(SRC).convert("RGB")

    battle_raw = extract_clean_sprite(
        img, (92, 112, 405, 515), remove_shadow_bottom=34,
        clear_rects=[(0, 0, 82, 54)], clear_interior_white=True,
    )
    battle_raw = keep_main_components(trim_feet_shadow(battle_raw), min_area=120)
    battle_right = place_on_canvas(battle_raw, 102)
    battle_left = battle_right.transpose(Image.Transpose.FLIP_LEFT_RIGHT)

    idle_down_raw = keep_main_components(trim_feet_shadow(extract_clean_sprite(img, (446, 140, 608, 344), remove_shadow_bottom=26)))
    idle_left_raw = keep_main_components(trim_feet_shadow(extract_clean_sprite(img, (625, 140, 776, 344), remove_shadow_bottom=26)))
    idle_up_raw = keep_main_components(trim_feet_shadow(extract_clean_sprite(img, (796, 140, 946, 344), remove_shadow_bottom=26)))

    idle_down = place_on_canvas(idle_down_raw, 96)
    idle_left = place_on_canvas(idle_left_raw, 96)
    idle_right = idle_left.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    idle_up = place_on_canvas(idle_up_raw, 96)

    ready_r_raw = keep_main_components(trim_feet_shadow(extract_clean_sprite(img, (74, 548, 224, 728), remove_shadow_bottom=26)))
    walk_r_raw = keep_main_components(trim_feet_shadow(extract_clean_sprite(img, (295, 548, 456, 728), remove_shadow_bottom=26, clear_interior_white=True)))
    attack_r_raw = keep_main_components(trim_feet_shadow(extract_clean_sprite(img, (542, 548, 720, 728), remove_shadow_bottom=26, clear_interior_white=True)))
    defend_r_raw = keep_main_components(trim_feet_shadow(extract_clean_sprite(img, (778, 548, 946, 728), remove_shadow_bottom=26, clear_interior_white=True)))

    ready_right = place_on_canvas(ready_r_raw, 96)
    walk_right = draw_pixel_dust(place_on_canvas(walk_r_raw, 94, x_offset=4))
    walk_left = walk_right.transpose(Image.Transpose.FLIP_LEFT_RIGHT)

    attack_right = draw_pixel_slash(place_on_canvas(attack_r_raw, 92, x_offset=-6))
    attack_left = attack_right.transpose(Image.Transpose.FLIP_LEFT_RIGHT)

    defend_right = place_on_canvas(defend_r_raw, 96, x_offset=2)
    defend_left = defend_right.transpose(Image.Transpose.FLIP_LEFT_RIGHT)

    walk_down = make_step_bob_frame(idle_down, tilt_deg=-3.5, dy=-4)
    walk_up = make_step_bob_frame(idle_up, tilt_deg=3.5, dy=-4)

    hurt_right = make_hurt_frame(ready_right)
    hurt_left = hurt_right.transpose(Image.Transpose.FLIP_LEFT_RIGHT)

    emotes = {
        "emote_normal": keep_main_components(extract_clean_sprite(img, (122, 804, 258, 916)), min_area=40),
        "emote_happy": keep_main_components(extract_clean_sprite(img, (282, 782, 424, 916)), min_area=20),
        "emote_surprise": keep_main_components(extract_clean_sprite(img, (436, 782, 576, 916)), min_area=20),
        "emote_sleep": keep_main_components(extract_clean_sprite(img, (592, 782, 744, 916)), min_area=20),
        "emote_sweat": keep_main_components(extract_clean_sprite(img, (748, 788, 886, 916)), min_area=20),
    }

    poses: dict[str, Image.Image] = {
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
    }

    for name, frame in poses.items():
        (OUT_DIR / f"{name}.webp").write_bytes(b"")
        frame.save(OUT_DIR / f"{name}.webp", "WEBP", lossless=True, quality=100)

    for name, em in emotes.items():
        em_canvas = Image.new("RGBA", (96, 96), (0, 0, 0, 0))
        scale = min(84 / max(1, em.width), 84 / max(1, em.height))
        nw, nh = max(1, int(round(em.width * scale))), max(1, int(round(em.height * scale)))
        em_r = em.resize((nw, nh), Image.Resampling.NEAREST)
        em_canvas.alpha_composite(em_r, ((96 - nw) // 2, (96 - nh) // 2))
        em_canvas.save(OUT_DIR / f"{name}.webp", "WEBP", lossless=True, quality=100)

    all_items = list(poses.items()) + [(k, Image.open(OUT_DIR / f"{k}.webp")) for k in emotes.keys()]
    cols = 7
    rows = (len(all_items) + cols - 1) // cols
    cw, ch = 152, 166
    sheet = Image.new("RGBA", (cols * cw + 20, rows * ch + 20), (36, 30, 26, 255))
    draw = ImageDraw.Draw(sheet)
    for i, (name, im) in enumerate(all_items):
        r, c = divmod(i, cols)
        ox, oy = 10 + c * cw, 10 + r * ch
        draw.rectangle([ox + 4, oy + 22, ox + cw - 4, oy + 92], fill=(104, 92, 76, 255))
        draw.rectangle([ox + 4, oy + 92, ox + cw - 4, oy + ch - 4], fill=(82, 126, 74, 255))
        draw.rectangle([ox + 4, oy + 22, ox + cw - 4, oy + ch - 4], outline=(180, 152, 104, 255), width=1)
        draw.text((ox + 8, oy + 5), name, fill=(244, 224, 184, 255))
        px = ox + (cw - im.width) // 2
        py = oy + 22 + (ch - 26 - im.height) // 2
        sheet.alpha_composite(im.convert("RGBA"), (px, py))

    PREVIEW_PATH.parent.mkdir(parents=True, exist_ok=True)
    sheet.convert("RGB").save(PREVIEW_PATH)
    print(f"Rebuilt all {len(all_items)} clean hero sprites -> {OUT_DIR}")


if __name__ == "__main__":
    main()


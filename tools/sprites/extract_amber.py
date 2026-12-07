#!/usr/bin/env python3
"""
特殊角色「琥珀（npc_amber）」專屬高清像素差分切圖腳本（tools/sprites/extract_amber.py）

從老大提供的琥珀多動作設定圖精準提取全部 34 幀透明無損 WebP：
- 21 幀標準基礎差分：
  idle_down/up/left/right（原圖原生四視圖！）、walk_down/up/left/right、
  battle_right/left、attack_right/left（大弧白斬）、defend_right/left（雙匕交叉招架）、
  hurt_right/left、emote_normal/happy/surprise/sleep/sweat
- 13 幀琥珀專屬技能／特技／表情差分：
  attack_thrust_right/left（前踏疾刺：快刺／偷襲／暗殺／突擊）
  attack_flurry_right/left（雙匕三連刃閃＋金星：連環刺／暴擊／靈魂收割）
  skill_stealth_right/left（低姿蓄勢伺機：機巧動作／閃避本能／增益）
  roll_start_right/left、roll_air_right/left、roll_land_right/left（三幀連貫前滾翻：脫離／花俏步法／影步／閃避 Miss！）
  emote_smirk（得意壞笑金星頭標）
"""

from __future__ import annotations

import json
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

SOURCE_DIR = Path(__file__).resolve().parents[2]
ROOT_DIR = SOURCE_DIR.parent
SRC = ROOT_DIR / "_sprite_sheets_raw" / "special" / "npc_amber.png"
OUT_DIR = SOURCE_DIR / "public" / "sprites" / "chars" / "npc_amber"
MANIFEST_PATH = SOURCE_DIR / "src" / "data" / "spritePoolManifest.json"
CHECK_PATH = ROOT_DIR / "_previews" / "sprite_checks" / "npc_amber_check.png"

CANVAS = 128
FOOT_Y = 116
EMOTE_SIZE = 96

BASE_POSES = [
    "idle_down", "idle_up", "idle_left", "idle_right",
    "walk_down", "walk_up", "walk_left", "walk_right",
    "battle_right", "battle_left",
    "attack_right", "attack_left",
    "defend_right", "defend_left",
    "hurt_right", "hurt_left",
    "emote_normal", "emote_happy", "emote_surprise", "emote_sleep", "emote_sweat",
]


def _bg_dist(arr: np.ndarray, bg_rgb: np.ndarray) -> np.ndarray:
    return np.abs(arr - bg_rgb[None, None, :]).max(axis=2)


def extract_amber_crop(
    img: Image.Image,
    box: tuple[int, int, int, int],
    bg_rgb: np.ndarray,
    *,
    remove_shadow_bottom: int = 20,
    clear_rects: list[tuple[int, int, int, int]] | None = None,
    keep_soft_effects: bool = False,
    clean_grey_overlay: bool = False,
) -> Image.Image:
    sub = img.crop(box).convert("RGB")
    arr = np.asarray(sub, dtype=np.float32).copy()
    h, w, _ = arr.shape

    if clear_rects:
        for rx0, ry0, rx1, ry1 in clear_rects:
            arr[max(0, ry0):min(h, ry1), max(0, rx0):min(w, rx1)] = bg_rgb

    mx = arr.max(axis=2)
    mn = arr.min(axis=2)
    lum = arr.mean(axis=2)
    sat = np.where(mx > 1e-3, (mx - mn) / np.maximum(mx, 1.0), 0.0)
    dist = _bg_dist(arr, bg_rgb)

    # 暖淺米白背景候選（相對原圖底色距離小＋低飽和高亮）
    bg_thresh = 24.0 if keep_soft_effects else 32.0
    bg_cand = (dist < bg_thresh) | ((lum > 232.0) & (sat < 0.08))

    # 針對第 2 排第 5 個右緣淡淡的半透明灰圓翻頁箭頭：只把描邊外的低飽和中淺灰也納入外部背景
    if clean_grey_overlay:
        right_zone = np.zeros((h, w), dtype=bool)
        right_zone[int(h * 0.35):, int(w * 0.72):] = True
        grey_wm = right_zone & (lum > 142.0) & (lum < 236.0) & (sat < 0.11)
        bg_cand |= grey_wm

    if remove_shadow_bottom > 0:
        sh_y = max(0, h - remove_shadow_bottom)
        soft_shadow = (lum > 118.0) & (sat < 0.17)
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

    # 僅清除大塊封閉的粉米白底色空洞（必須嚴格吻合底色且面積 >= 60，絕不傷及銀白刀鋒、煙塵與牙齒高光）
    pink_bg = (arr[:, :, 0] - arr[:, :, 1] >= 7.0) & (arr[:, :, 0] - arr[:, :, 2] >= 9.0)
    bg_hole = (alpha > 0) & (dist < 10.0) & (lum > 238.0) & pink_bg
    vis_h = np.zeros((h, w), dtype=bool)
    for y in range(h):
        for x in range(w):
            if bg_hole[y, x] and not vis_h[y, x]:
                comp = [(y, x)]
                vis_h[y, x] = True
                qh = deque([(y, x)])
                while qh:
                    cy, cx = qh.popleft()
                    for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
                        if 0 <= ny < h and 0 <= nx < w and bg_hole[ny, nx] and not vis_h[ny, nx]:
                            vis_h[ny, nx] = True
                            comp.append((ny, nx))
                            qh.append((ny, nx))
                if len(comp) >= 60:
                    for cy, cx in comp:
                        alpha[cy, cx] = 0

    # 溫和去除緊貼背景的 2-3px 淺粉白毛邊
    fringe_dist = 40.0 if keep_soft_effects else 54.0
    for _ in range(3):
        pad = np.pad(alpha == 0, 1, mode="constant", constant_values=True)
        near_bg = pad[:-2, 1:-1] | pad[2:, 1:-1] | pad[1:-1, :-2] | pad[1:-1, 2:]
        fringe = (alpha > 0) & near_bg & ((dist < fringe_dist) | ((lum > 186.0) & (sat < 0.13)))
        alpha[fringe] = 0

    rgba = np.dstack([arr.astype(np.uint8), alpha])
    im = Image.fromarray(rgba, mode="RGBA")
    bbox = im.getbbox()
    return im.crop(bbox) if bbox else im


def trim_feet_shadow(im: Image.Image) -> Image.Image:
    arr = np.asarray(im, dtype=np.float32).copy()
    h, w, _ = arr.shape
    if h < 16 or w < 16:
        return im
    alpha = arr[:, :, 3]
    rgb = arr[:, :, :3]
    mx = rgb.max(axis=2)
    mn = rgb.min(axis=2)
    lum = rgb.mean(axis=2)
    sat = np.where(mx > 1e-3, (mx - mn) / np.maximum(mx, 1.0), 0.0)

    scan_start = int(h * 0.80)
    for y in range(h - 1, scan_start - 1, -1):
        row_a = alpha[y] > 0
        if not np.any(row_a):
            continue
        is_shoe_or_outline = row_a & ((sat > 0.19) | (lum < 72.0))
        if np.sum(is_shoe_or_outline) < 6:
            alpha[y, :] = 0
        else:
            xs = np.where(is_shoe_or_outline)[0]
            x_lo, x_hi = max(0, int(xs.min()) - 2), min(w - 1, int(xs.max()) + 2)
            for x in range(w):
                if (x < x_lo or x > x_hi) and alpha[y, x] > 0 and sat[y, x] < 0.18 and lum[y, x] > 70.0:
                    alpha[y, x] = 0
            if y < h - 8 and np.sum(is_shoe_or_outline) > 14:
                break

    arr[:, :, 3] = alpha
    out = Image.fromarray(arr.astype(np.uint8), mode="RGBA")
    bbox = out.getbbox()
    return out.crop(bbox) if bbox else out


def keep_components(im: Image.Image, min_area: int = 18, only_main: bool = False) -> Image.Image:
    arr = np.asarray(im).copy()
    h, w, _ = arr.shape
    a = arr[:, :, 3] > 20
    vis = np.zeros((h, w), dtype=bool)
    comps: list[list[tuple[int, int]]] = []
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
                comps.append(comp)
    if not comps:
        return im
    largest = max(comps, key=len)
    for comp in comps:
        if len(comp) < min_area or (only_main and comp is not largest and len(comp) < len(largest) * 0.12):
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
        sw = min(int(new_w * 0.58), 66)
        sx0 = CANVAS // 2 - sw // 2 + x_offset
        d.ellipse([sx0, FOOT_Y - 7, sx0 + sw, FOOT_Y + 5], fill=(28, 20, 16, 90))
        canvas.alpha_composite(sh)
    px = (CANVAS - new_w) // 2 + x_offset
    py = FOOT_Y - new_h
    canvas.alpha_composite(resized, (px, py))
    return canvas


def make_step_bob(base_canvas: Image.Image, tilt_deg: float, dy: int = -4) -> Image.Image:
    rot = base_canvas.rotate(tilt_deg, resample=Image.Resampling.NEAREST, expand=False, center=(CANVAS // 2, FOOT_Y - 12))
    out = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))
    out.alpha_composite(rot, (0, dy))
    return out


def make_hurt(ready_canvas: Image.Image) -> Image.Image:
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


def place_emote(em: Image.Image) -> Image.Image:
    canvas = Image.new("RGBA", (EMOTE_SIZE, EMOTE_SIZE), (0, 0, 0, 0))
    scale = min(84 / max(1, em.width), 84 / max(1, em.height))
    nw, nh = max(1, int(round(em.width * scale))), max(1, int(round(em.height * scale)))
    r = em.resize((nw, nh), Image.Resampling.NEAREST)
    canvas.alpha_composite(r, ((EMOTE_SIZE - nw) // 2, (EMOTE_SIZE - nh) // 2))
    return canvas


def make_sweat_emote(base_surprise_raw: Image.Image) -> Image.Image:
    canvas = place_emote(base_surprise_raw)
    drop = Image.new("RGBA", (24, 24), (0, 0, 0, 0))
    d = ImageDraw.Draw(drop)
    for x, y in [(19, 3), (18, 4), (20, 4), (17, 5), (21, 5), (17, 6), (21, 6), (18, 7), (19, 7), (20, 7)]:
        d.point((x, y), fill=(58, 44, 42, 255))
    for x, y in [(19, 4), (18, 5), (19, 5), (20, 5), (18, 6), (19, 6), (20, 6)]:
        d.point((x, y), fill=(166, 212, 246, 255))
    d.point((18, 5), fill=(255, 255, 255, 255))
    canvas.alpha_composite(drop.resize((EMOTE_SIZE, EMOTE_SIZE), Image.Resampling.NEAREST))
    return canvas


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    img = Image.open(SRC).convert("RGB")
    bg_rgb = np.asarray(img.getpixel((10, 10)), dtype=np.float32)

    # 1. 左上大立繪 -> battle_right / battle_left（雙匕霸氣待戰）
    hero_raw = keep_components(
        trim_feet_shadow(
            extract_amber_crop(img, (15, 32, 385, 385), bg_rgb, remove_shadow_bottom=26, clear_rects=[(0, 0, 110, 115)])
        ),
        min_area=80,
        only_main=True,
    )
    battle_right = place_on_canvas(hero_raw, 100)
    battle_left = battle_right.transpose(Image.Transpose.FLIP_LEFT_RIGHT)

    # 2. 右上原生四視圖（連右側都不用翻，髮卡方向完全忠實原畫！）
    idle_down_raw = keep_components(trim_feet_shadow(extract_amber_crop(img, (392, 92, 534, 318), bg_rgb)), min_area=50, only_main=True)
    idle_left_raw = keep_components(trim_feet_shadow(extract_amber_crop(img, (542, 92, 680, 318), bg_rgb)), min_area=50, only_main=True)
    idle_up_raw = keep_components(trim_feet_shadow(extract_amber_crop(img, (690, 92, 822, 318), bg_rgb)), min_area=50, only_main=True)
    idle_right_raw = keep_components(trim_feet_shadow(extract_amber_crop(img, (826, 92, 972, 318), bg_rgb)), min_area=50, only_main=True)

    idle_down = place_on_canvas(idle_down_raw, 96)
    idle_left = place_on_canvas(idle_left_raw, 96)
    idle_up = place_on_canvas(idle_up_raw, 96)
    idle_right = place_on_canvas(idle_right_raw, 96)

    walk_down = make_step_bob(idle_down, -3.5, -4)
    walk_up = make_step_bob(idle_up, 3.5, -4)

    # 3. 第 2 排戰鬥核心動作
    walk_r_raw = keep_components(trim_feet_shadow(extract_amber_crop(img, (175, 392, 368, 558), bg_rgb, keep_soft_effects=True)), min_area=18)
    thrust_r_raw = keep_components(trim_feet_shadow(extract_amber_crop(img, (412, 400, 582, 558), bg_rgb, keep_soft_effects=True)), min_area=18)
    slash_r_raw = keep_components(trim_feet_shadow(extract_amber_crop(img, (590, 398, 792, 558), bg_rgb, keep_soft_effects=True)), min_area=18)
    flurry_r_raw = keep_components(trim_feet_shadow(extract_amber_crop(img, (796, 396, 974, 558), bg_rgb, keep_soft_effects=True, clean_grey_overlay=True)), min_area=18)

    # 4. 第 3 排進階特技與三幀翻滾動作
    ready_r_raw = keep_components(trim_feet_shadow(extract_amber_crop(img, (20, 582, 166, 728), bg_rgb)), min_area=40, only_main=True)
    defend_r_raw = keep_components(trim_feet_shadow(extract_amber_crop(img, (176, 584, 336, 728), bg_rgb, keep_soft_effects=True)), min_area=18)
    stealth_r_raw = keep_components(trim_feet_shadow(extract_amber_crop(img, (344, 584, 476, 728), bg_rgb, keep_soft_effects=True)), min_area=18)
    roll_start_r_raw = keep_components(trim_feet_shadow(extract_amber_crop(img, (498, 594, 662, 728), bg_rgb, keep_soft_effects=True)), min_area=18)
    roll_air_r_raw = keep_components(trim_feet_shadow(extract_amber_crop(img, (664, 592, 816, 728), bg_rgb, keep_soft_effects=True)), min_area=18)
    roll_land_r_raw = keep_components(trim_feet_shadow(extract_amber_crop(img, (818, 586, 976, 728), bg_rgb, keep_soft_effects=True)), min_area=18)

    walk_right = place_on_canvas(walk_r_raw, 94)
    walk_left = walk_right.transpose(Image.Transpose.FLIP_LEFT_RIGHT)

    attack_right = place_on_canvas(slash_r_raw, 96)
    attack_left = attack_right.transpose(Image.Transpose.FLIP_LEFT_RIGHT)

    attack_thrust_right = place_on_canvas(thrust_r_raw, 94)
    attack_thrust_left = attack_thrust_right.transpose(Image.Transpose.FLIP_LEFT_RIGHT)

    attack_flurry_right = place_on_canvas(flurry_r_raw, 96)
    attack_flurry_left = attack_flurry_right.transpose(Image.Transpose.FLIP_LEFT_RIGHT)

    defend_right = place_on_canvas(defend_r_raw, 96)
    defend_left = defend_right.transpose(Image.Transpose.FLIP_LEFT_RIGHT)

    skill_stealth_right = place_on_canvas(stealth_r_raw, 94)
    skill_stealth_left = skill_stealth_right.transpose(Image.Transpose.FLIP_LEFT_RIGHT)

    roll_start_right = place_on_canvas(roll_start_r_raw, 90)
    roll_start_left = roll_start_right.transpose(Image.Transpose.FLIP_LEFT_RIGHT)

    roll_air_right = place_on_canvas(roll_air_r_raw, 94)
    roll_air_left = roll_air_right.transpose(Image.Transpose.FLIP_LEFT_RIGHT)

    roll_land_right = place_on_canvas(roll_land_r_raw, 94)
    roll_land_left = roll_land_right.transpose(Image.Transpose.FLIP_LEFT_RIGHT)

    ready_right = place_on_canvas(ready_r_raw, 96)
    hurt_right = make_hurt(ready_right)
    hurt_left = hurt_right.transpose(Image.Transpose.FLIP_LEFT_RIGHT)

    # 5. 底排 5 表情 + 合成 emote_sweat
    em_norm_raw = keep_components(extract_amber_crop(img, (54, 812, 224, 946), bg_rgb, remove_shadow_bottom=0, keep_soft_effects=True), min_area=16)
    em_happy_raw = keep_components(extract_amber_crop(img, (246, 804, 418, 946), bg_rgb, remove_shadow_bottom=0, keep_soft_effects=True), min_area=16)
    em_smirk_raw = keep_components(extract_amber_crop(img, (426, 804, 584, 946), bg_rgb, remove_shadow_bottom=0, keep_soft_effects=True), min_area=16)
    em_surp_raw = keep_components(extract_amber_crop(img, (594, 804, 756, 946), bg_rgb, remove_shadow_bottom=0, keep_soft_effects=True), min_area=16)
    em_sleep_raw = keep_components(extract_amber_crop(img, (766, 810, 962, 946), bg_rgb, remove_shadow_bottom=0, keep_soft_effects=True), min_area=16)
    # 額外做一個去掉上方驚嘆紋的乾淨臉底來疊冷汗滴
    em_sweat_base = keep_components(extract_amber_crop(img, (594, 804, 756, 946), bg_rgb, remove_shadow_bottom=0, clear_rects=[(0, 0, 162, 42)], keep_soft_effects=True), min_area=20, only_main=True)

    frames: dict[str, Image.Image] = {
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
        "emote_normal": place_emote(em_norm_raw),
        "emote_happy": place_emote(em_happy_raw),
        "emote_surprise": place_emote(em_surp_raw),
        "emote_sleep": place_emote(em_sleep_raw),
        "emote_sweat": make_sweat_emote(em_sweat_base),
        # 琥珀專屬技能動作與表情擴展幀
        "attack_thrust_right": attack_thrust_right,
        "attack_thrust_left": attack_thrust_left,
        "attack_flurry_right": attack_flurry_right,
        "attack_flurry_left": attack_flurry_left,
        "skill_stealth_right": skill_stealth_right,
        "skill_stealth_left": skill_stealth_left,
        "roll_start_right": roll_start_right,
        "roll_start_left": roll_start_left,
        "roll_air_right": roll_air_right,
        "roll_air_left": roll_air_left,
        "roll_land_right": roll_land_right,
        "roll_land_left": roll_land_left,
        "emote_smirk": place_emote(em_smirk_raw),
    }

    for name, im in frames.items():
        im.save(OUT_DIR / f"{name}.webp", "WEBP", lossless=True, quality=100)

    # 更新 spritePoolManifest.json（支援 extras 記錄專屬擴展幀）
    chars_root = SOURCE_DIR / "public" / "sprites" / "chars"
    ids: list[str] = []
    extras: dict[str, list[str]] = {}
    base_set = set(BASE_POSES)
    for d in sorted(chars_root.iterdir()):
        if d.is_dir() and all((d / f"{p}.webp").exists() for p in BASE_POSES):
            ids.append(d.name)
            ex = sorted(p.stem for p in d.glob("*.webp") if p.stem not in base_set)
            if ex:
                extras[d.name] = ex

    payload = {
        "version": 1,
        "poses": BASE_POSES,
        "sprites": ids,
        "extras": extras,
    }
    MANIFEST_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    # 產生全 34 幀質檢拼圖
    CHECK_PATH.parent.mkdir(parents=True, exist_ok=True)
    items = list(frames.items())
    cols = 7
    rows = (len(items) + cols - 1) // cols
    cw, ch = 152, 166
    sheet = Image.new("RGBA", (cols * cw + 20, rows * ch + 20), (34, 28, 26, 255))
    draw = ImageDraw.Draw(sheet)
    for i, (name, im) in enumerate(items):
        r, c = divmod(i, cols)
        ox, oy = 10 + c * cw, 10 + r * ch
        draw.rectangle([ox + 4, oy + 22, ox + cw - 4, oy + 92], fill=(104, 92, 76, 255))
        draw.rectangle([ox + 4, oy + 92, ox + cw - 4, oy + ch - 4], fill=(82, 126, 74, 255))
        draw.rectangle([ox + 4, oy + 22, ox + cw - 4, oy + ch - 4], outline=(194, 152, 118, 255), width=1)
        draw.text((ox + 8, oy + 5), name, fill=(248, 224, 188, 255))
        px = ox + (cw - im.width) // 2
        py = oy + 22 + (ch - 26 - im.height) // 2
        sheet.alpha_composite(im.convert("RGBA"), (px, py))
    sheet.convert("RGB").save(CHECK_PATH)
    print(f"[OK] npc_amber: {len(frames)} frames saved -> {OUT_DIR}")
    print(f"[CHECK] preview -> {CHECK_PATH}")


if __name__ == "__main__":
    main()

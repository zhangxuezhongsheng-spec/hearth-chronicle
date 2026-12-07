"""Slice, matte, normalize, and QA all 13 Dawnlight core special NPC pixel-art sprite sets into public/sprites/chars/<npc_id>/."""
from __future__ import annotations

from collections import deque
import json
import sys
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(r"C:\Users\ASUS\Desktop\埃隆迪亚大陆\source")
sys.path.insert(0, str(ROOT / "scripts"))

from build_rivervale_npc_sprites import (  # noqa: E402
    CHARS_DIR,
    GROUND_Y,
    MANIFEST_PATH,
    OUT_SIZE,
    PORTRAIT_SIZE,
    QA_DIR,
    dilate_mask,
    extract_n_clusters,
    make_checker,
    matte_white_sheet as _matte_white_sheet_orig,
    mirror_h,
    normalize_canvas,
    save_webp,
    strip_divider_bars,
    strip_ground_oval_shadow as _strip_ground_oval_shadow_orig,
    synth_down,
    synth_hurt,
)


def matte_white_sheet(im: Image.Image, min_hole_area: int = 360, protect_bottom_y: int = 780) -> np.ndarray:
    """Exterior white flood-fill + 1px fringe decontam; preserves eye whites & silver hair highlights."""
    rgb = np.array(im.convert("RGB"), dtype=np.float32)
    h, w = rgb.shape[:2]
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    mx = np.maximum(np.maximum(r, g), b)
    mn = np.minimum(np.minimum(r, g), b)
    sat = mx - mn
    lum = 0.299 * r + 0.587 * g + 0.114 * b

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

    # Only punch genuinely large enclosed pure-white gaps (e.g. between staff & body), never eye whites or emote highlights
    pure_w = (~bg) & (mn > 248.0) & (sat < 6.0)
    if protect_bottom_y < h:
        pure_w[protect_bottom_y:, :] = False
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
            if len(comp) >= min_hole_area:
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


def strip_ground_oval_shadow(crop: np.ndarray, is_down: bool = False) -> np.ndarray:
    """Clean ground oval shadow under boots without crossing dark pixel outlines (lum < 60)."""
    if is_down:
        return _strip_ground_oval_shadow_orig(crop, is_down=True)
    out = crop.copy()
    h, w = out.shape[:2]
    if h < 20 or w < 20:
        return out
    alpha = out[..., 3]
    rgb = out[..., :3].astype(np.int16)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    sat = np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b)
    lum = 0.299 * r + 0.587 * g + 0.114 * b

    # Ground shadow oval sits in bottom ~17% band; warm-taupe/gray oval has sat<=36, r-b<=36, lum in [68..240]
    # Dark pixel outline around boots/hems has lum < 58, acting as a solid barrier for exterior flood-fill.
    band_h = max(10, int(round(h * 0.17)))
    y_cut = max(0, h - band_h)
    cand = (
        (alpha > 0)
        & (np.arange(h)[:, None] >= y_cut)
        & (sat <= 36)
        & ((r - b) <= 36)
        & (lum >= 68)
        & (lum <= 242)
    )
    vis = np.zeros((h, w), dtype=bool)
    kill = np.zeros((h, w), dtype=bool)
    q: deque[Tuple[int, int]] = deque()
    for y in range(y_cut, h):
        for x in range(w):
            if alpha[y, x] == 0:
                vis[y, x] = True
                q.append((x, y))
            elif y == h - 1 and cand[y, x]:
                vis[y, x] = True
                kill[y, x] = True
                q.append((x, y))
    while q:
        cx, cy = q.popleft()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = cx + dx, cy + dy
            if 0 <= nx < w and y_cut <= ny < h and not vis[ny, nx] and cand[ny, nx]:
                vis[ny, nx] = True
                kill[ny, nx] = True
                q.append((nx, ny))
    out[kill] = [0, 0, 0, 0]
    # Second pass: remove any tiny isolated pale shadow specks (< 40px) left floating in bottom 10%
    y_speck = max(0, h - max(6, int(round(h * 0.10))))
    rem = (out[..., 3] > 0) & (np.arange(h)[:, None] >= y_speck) & (lum >= 90) & (sat <= 38)
    if rem.any():
        # Only drop pixels that have no dark outline pixel within 3px
        dark = (out[..., 3] > 20) & (lum < 62)
        vis2 = np.zeros((h, w), dtype=bool)
        ys, xs = np.where(rem)
        for sy, sx in zip(ys.tolist(), xs.tolist()):
            if vis2[sy, sx]:
                continue
            comp: List[Tuple[int, int]] = []
            sq = deque([(sx, sy)])
            vis2[sy, sx] = True
            touches_dark = False
            while sq:
                cx, cy = sq.popleft()
                comp.append((cx, cy))
                if dark[max(0, cy - 2) : min(h, cy + 3), max(0, cx - 2) : min(w, cx + 3)].any():
                    touches_dark = True
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nx, ny = cx + dx, cy + dy
                    if 0 <= nx < w and y_speck <= ny < h and not vis2[ny, nx] and rem[ny, nx]:
                        vis2[ny, nx] = True
                        sq.append((nx, ny))
            if not touches_dark and len(comp) < 120:
                for cx, cy in comp:
                    out[cy, cx] = [0, 0, 0, 0]
    return out

PREVIEW_SRC = Path(r"C:\Users\ASUS\Desktop\埃隆迪亚大陆\晨光城NPC像素差分预览")

# (npc_id, is_adventurer, master_png, sup_png, flags)
NPC_SPECS: List[Tuple[str, bool, str, str, Dict[str, object]]] = [
    (
        "npc_anastasia",
        True,
        "核心_01_安纳塔西亚_npc_anastasia_冒险者完整差分_主表.png",
        "核心_01_安纳塔西亚_npc_anastasia_冒险者完整差分_补全动作.png",
        {},
    ),
    (
        "npc_anastasia_traveler",
        True,
        "核心_01b_安纳塔西亚旅人_npc_anastasia_traveler_冒险者完整差分_主表.png",
        "核心_01b_安纳塔西亚旅人_npc_anastasia_traveler_冒险者完整差分_补全动作.png",
        {},
    ),
    (
        "npc_alexei",
        True,
        "核心_02_阿列克谢_npc_alexei_冒险者完整差分_主表.png",
        "核心_02_阿列克谢_npc_alexei_冒险者完整差分_补全动作.png",
        {},
    ),
    (
        "npc_alexander",
        True,
        "核心_03_亚历山大_npc_alexander_冒险者完整差分_主表.png",
        "核心_03_亚历山大_npc_alexander_冒险者完整差分_补全动作.png",
        {},
    ),
    (
        "npc_lorenzo_valois",
        True,
        "核心_04_洛伦佐・德・瓦洛_npc_lorenzo_valois_冒险者完整差分_主表.png",
        "核心_04_洛伦佐・德・瓦洛_npc_lorenzo_valois_冒险者完整差分_补全动作.png",
        {},
    ),
    (
        "npc_eleanor_dawn",
        True,
        "核心_05_艾莉诺・晨光_npc_eleanor_dawn_冒险者完整差分_主表.png",
        "核心_05_艾莉诺・晨光_npc_eleanor_dawn_冒险者完整差分_补全动作.png",
        {},
    ),
    (
        "npc_tobias_green",
        True,
        "核心_06_托比亚斯・葛林_npc_tobias_green_冒险者完整差分_主表.png",
        "核心_06_托比亚斯・葛林_npc_tobias_green_冒险者完整差分_补全动作.png",
        {"sup_top_ymax": 0.56, "sup_bot_ymin": 0.54},
    ),
    (
        "npc_sean_minstrel",
        True,
        "核心_07_席恩_npc_sean_minstrel_冒险者完整差分_主表.png",
        "核心_07_席恩_npc_sean_minstrel_冒险者完整差分_补全动作.png",
        {},
    ),
    (
        "npc_valerie",
        True,
        "核心_08_瓦莱莉_npc_valerie_冒险者完整差分_主表.png",
        "核心_08_瓦莱莉_npc_valerie_冒险者完整差分_补全动作.png",
        {},
    ),
    (
        "npc_lilian",
        True,
        "核心_09_莉莉安_npc_lilian_冒险者完整差分_主表.png",
        "核心_09_莉莉安_npc_lilian_冒险者完整差分_补全动作.png",
        {},
    ),
    (
        "npc_hildegard",
        True,
        "核心_10_希尔德加德_npc_hildegard_冒险者完整差分_主表.png",
        "核心_10_希尔德加德_npc_hildegard_冒险者完整差分_补全动作.png",
        {},
    ),
    (
        "npc_mentor_abstinence",
        True,
        "核心_11_伯纳德修士_npc_mentor_abstinence_冒险者完整差分_主表.png",
        "核心_11_伯纳德修士_npc_mentor_abstinence_冒险者完整差分_补全动作.png",
        {},
    ),
    (
        "npc_lena",
        False,
        "核心_12_蕾娜_npc_lena_平民无战差分_主表.png",
        "核心_12_蕾娜_npc_lena_平民无战差分_补全动作.png",
        {"civ_2pose": True},
    ),
    (
        "npc_mimi",
        False,
        "核心_13_米米_npc_mimi_平民无战差分_主表.png",
        "核心_13_米米_npc_mimi_平民无战差分_补全动作.png",
        {"civ_2pose": True},
    ),
]


def process_dawnlight_npc(
    spec: Tuple[str, bool, str, str, Dict[str, object]],
) -> Tuple[str, Dict[str, Image.Image], List[str]]:
    npc_id, is_adv, master_name, sup_name, flags = spec
    master_im = Image.open(PREVIEW_SRC / master_name)
    rgba = strip_divider_bars(matte_white_sheet(master_im))
    H, W = rgba.shape[:2]

    # 1. Top-Left large showcase idle -> portrait.webp (256x256)
    tl_ymax = int(H * (0.76 if not is_adv else 0.56))
    tl_clusters = extract_n_clusters(rgba, 1, 0, tl_ymax, 0, int(W * 0.44), dilate_r=3, min_primary_area=12000)
    assert len(tl_clusters) == 1, f"{npc_id}: failed to find top-left showcase (got {len(tl_clusters)})"
    tl_x0, tl_y0, tl_x1, tl_y1, tl_raw = tl_clusters[0]
    tl_crop = strip_ground_oval_shadow(tl_raw)
    portrait_im = normalize_canvas(tl_crop, PORTRAIT_SIZE, max_w=236, max_h=236, ground_y=244)

    # Erase Top-Left showcase on a working copy so wide weapons/tails/cloaks never bleed into turnaround or middle row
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
        br_crop = strip_ground_oval_shadow(mid_clusters[0][4])
        # Drop any small isolated run-dust puff from walk_right sitting in the bottom-right corner of battle_right
        bh, bw = br_crop.shape[:2]
        if bw > 40 and bh > 40:
            from build_rivervale_npc_sprites import connected_boxes
            for bx0, by0, bx1, by1, barea in connected_boxes(br_crop[..., 3] > 20, min_area=10):
                if barea < 3500 and bx0 > int(bw * 0.72) and by0 > int(bh * 0.60):
                    br_crop[by0:by1, bx0:bx1] = [0, 0, 0, 0]
        battle_right = normalize_canvas(br_crop, OUT_SIZE, max_w=108, max_h=104)
        walk_right = normalize_canvas(strip_ground_oval_shadow(mid_clusters[1][4]), OUT_SIZE, max_w=112, max_h=104)
        attack_right = normalize_canvas(strip_ground_oval_shadow(mid_clusters[2][4]), OUT_SIZE, max_w=118, max_h=108)
        defend_right = normalize_canvas(strip_ground_oval_shadow(mid_clusters[3][4]), OUT_SIZE, max_w=114, max_h=106)
    else:
        battle_right = normalize_canvas(strip_ground_oval_shadow(mid_clusters[0][4]), OUT_SIZE, max_w=108, max_h=104)
        walk_right = normalize_canvas(strip_ground_oval_shadow(mid_clusters[1][4]), OUT_SIZE, max_w=112, max_h=104)
        # Non-adventurer civilians intentionally have no combat poses — match npc_sister_agathe zero-404 safe fallbacks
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

    # 5. Supplemental poses
    sup_rgba = matte_white_sheet(Image.open(PREVIEW_SRC / sup_name))
    sH, sW = sup_rgba.shape[:2]
    extras: List[str] = []
    skill_cast_right: Optional[Image.Image] = None

    if flags.get("civ_2pose"):
        lr = extract_n_clusters(sup_rgba, 2, 0, sH, 0, sW, dilate_r=4, min_primary_area=8000)
        assert len(lr) == 2, f"{npc_id}: expected 2 civ walk sprites, got {len(lr)}"
        walk_down = normalize_canvas(strip_ground_oval_shadow(lr[0][4]), OUT_SIZE, max_w=106, max_h=104)
        walk_up = normalize_canvas(strip_ground_oval_shadow(lr[1][4]), OUT_SIZE, max_w=106, max_h=104)
        hurt_right = synth_hurt(battle_right)
        down_im = synth_down(battle_right)
    else:
        top_ymax = int(sH * float(flags.get("sup_top_ymax", 0.51)))
        bot_ymin = int(sH * float(flags.get("sup_bot_ymin", 0.47)))
        # Top row of Dawnlight adventurer supplemental sheet: 3 sprites [walk_down, walk_up, skill_cast_right]
        top3 = extract_n_clusters(sup_rgba, 3, 0, top_ymax, 0, sW, dilate_r=3, min_primary_area=6000)
        assert len(top3) == 3, f"{npc_id}: expected 3 sup top sprites, got {len(top3)}"
        walk_down = normalize_canvas(strip_ground_oval_shadow(top3[0][4]), OUT_SIZE, max_w=110, max_h=106)
        walk_up = normalize_canvas(strip_ground_oval_shadow(top3[1][4]), OUT_SIZE, max_w=110, max_h=106)
        skill_cast_right = normalize_canvas(strip_ground_oval_shadow(top3[2][4]), OUT_SIZE, max_w=118, max_h=112)
        if flags.get("flip_cast"):
            skill_cast_right = mirror_h(skill_cast_right)
        extras.extend(["skill_cast_left", "skill_cast_right"])

        # Erase top3 boxes before scanning bottom half so boot shadows from top row NEVER bleed into bottom row
        sup_bot = sup_rgba.copy()
        for tx0, ty0, tx1, ty1, _ in top3:
            sup_bot[ty0:ty1, tx0:tx1] = [0, 0, 0, 0]

        # Bottom row of Dawnlight adventurer supplemental sheet: 2 sprites [hurt_right, down]
        bot2 = extract_n_clusters(sup_bot, 2, bot_ymin, sH, 0, sW, dilate_r=3, min_primary_area=6000)
        assert len(bot2) == 2, f"{npc_id}: expected 2 sup bottom sprites, got {len(bot2)}"
        hurt_right = normalize_canvas(strip_ground_oval_shadow(bot2[0][4]), OUT_SIZE, max_w=112, max_h=106)
        if flags.get("flip_hurt"):
            hurt_right = mirror_h(hurt_right)
        down_im = normalize_canvas(strip_ground_oval_shadow(bot2[1][4], is_down=True), OUT_SIZE, max_w=116, max_h=88)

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


def main() -> None:
    QA_DIR.mkdir(parents=True, exist_ok=True)
    only_ids = set(sys.argv[1:])
    specs = [s for s in NPC_SPECS if (not only_ids or s[0] in only_ids)]
    all_results: List[Tuple[str, Dict[str, Image.Image], List[str]]] = []

    for spec in specs:
        npc_id, frames, extras = process_dawnlight_npc(spec)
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
        else:
            extras_map.pop(npc_id, None)
    manifest["sprites"] = sorted(sprites_set)
    manifest["extras"] = dict(sorted(extras_map.items()))
    MANIFEST_PATH.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Updated {MANIFEST_PATH}: total sprites = {len(manifest['sprites'])}")

    # Render visual QA sheet(s) on dark checkerboard
    cols = [
        "portrait", "idle_down", "idle_left", "idle_up",
        "walk_down", "walk_up", "walk_right",
        "battle_right", "attack_right", "defend_right",
        "skill_cast_right", "hurt_right", "down",
        "emote_normal", "emote_happy", "emote_surprise", "emote_sleep", "emote_sweat",
    ]
    cell = 112 if only_ids else 96
    label_w = 196 if only_ids else 172
    hdr_h = 28
    chunks = [all_results] if only_ids else [all_results[:7], all_results[7:]]
    for page, chunk in enumerate(chunks, start=1):
        if not chunk:
            continue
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
            draw.text((8, y0 + cell // 2 - 6), npc_id, fill=(240, 232, 215, 255))
            for ci, cname in enumerate(cols):
                img = frames.get(cname)
                if img is None:
                    continue
                th = img.resize((cell, cell), Image.Resampling.LANCZOS)
                bg.alpha_composite(th, (label_w + ci * cell, y0))
        out_qa = QA_DIR / ("anastasia_both_qa.png" if only_ids else f"dawnlight_sprites_qa_{page}.png")
        bg.convert("RGB").save(out_qa)
        print(f"Saved QA sheet -> {out_qa}")


if __name__ == "__main__":
    main()

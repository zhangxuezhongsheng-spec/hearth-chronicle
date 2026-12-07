"""Slice, matte, normalize, and QA all 9 Soriel special NPC pixel-art sprite sets into public/sprites/chars/<npc_id>/."""
from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(r"C:\Users\ASUS\Desktop\埃隆迪亚大陆\source")
sys.path.insert(0, str(ROOT / "scripts"))

import build_dawnlight_npc_sprites as dl  # noqa: E402

_ORIG_MATTE = dl.matte_white_sheet


def _smart_matte_white_sheet(im: Image.Image, min_hole_area: int = 360, protect_bottom_y: int = 780) -> np.ndarray:
    """If source PNG already has a native transparent background (all 4 corners alpha<10), preserve it verbatim."""
    if im.mode in ("RGBA", "LA") or "transparency" in im.info:
        rgba = np.array(im.convert("RGBA"))
        corners = [rgba[0, 0, 3], rgba[0, -1, 3], rgba[-1, 0, 3], rgba[-1, -1, 3]]
        if all(int(a) < 10 for a in corners):
            return rgba
    return _ORIG_MATTE(im, min_hole_area=min_hole_area, protect_bottom_y=protect_bottom_y)


dl.matte_white_sheet = _smart_matte_white_sheet
from build_rivervale_npc_sprites import (  # noqa: E402
    CHARS_DIR,
    MANIFEST_PATH,
    OUT_SIZE,
    PORTRAIT_SIZE,
    QA_DIR,
    connected_boxes,
    extract_n_clusters,
    make_checker,
    mirror_h,
    normalize_canvas,
    save_webp,
    strip_divider_bars,
    synth_down,
    synth_hurt,
)

PREVIEW_SRC = Path(r"C:\Users\ASUS\Desktop\埃隆迪亚大陆\索里耶尔NPC像素差分预览")

# (npc_id, is_adventurer, master_png, sup_png, flags)
NPC_SPECS: List[Tuple[str, bool, str, str, Dict[str, object]]] = [
    (
        "npc_lina",
        True,
        "索里耶尔_01_莉娜_npc_lina_冒险者完整差分_主表.png",
        "索里耶尔_01_莉娜_npc_lina_冒险者完整差分_补全动作.png",
        {},
    ),
    (
        "npc_selene",
        True,
        "索里耶尔_02_瑟琳_npc_selene_冒险者完整差分_主表.png",
        "索里耶尔_02_瑟琳_npc_selene_冒险者完整差分_补全动作.png",
        {},
    ),
    (
        "npc_pope_gregory",
        True,
        "索里耶尔_03_格里高利七世_npc_pope_gregory_冒险者完整差分_主表.png",
        "索里耶尔_03_格里高利七世_npc_pope_gregory_冒险者完整差分_补全动作.png",
        {},
    ),
    (
        "npc_valentin_clay",
        True,
        "索里耶尔_04_瓦伦汀・克雷_npc_valentin_clay_冒险者完整差分_主表.png",
        "索里耶尔_04_瓦伦汀・克雷_npc_valentin_clay_冒险者完整差分_补全动作.png",
        {},
    ),
    (
        "npc_isabella_rowan",
        True,
        "索里耶尔_05_伊莎贝拉・罗恩_npc_isabella_rowan_冒险者完整差分_主表.png",
        "索里耶尔_05_伊莎贝拉・罗恩_npc_isabella_rowan_冒险者完整差分_补全动作.png",
        {},
    ),
    (
        "npc_marcus_fenn",
        True,
        "索里耶尔_06_马库斯・费恩_npc_marcus_fenn_冒险者完整差分_主表.png",
        "索里耶尔_06_马库斯・费恩_npc_marcus_fenn_冒险者完整差分_补全动作.png",
        {"mid_2x2": True},
    ),
    (
        "npc_aya",
        True,
        "索里耶尔_07_阿雅_npc_aya_冒险者完整差分_主表.png",
        "索里耶尔_07_阿雅_npc_aya_冒险者完整差分_补全动作.png",
        {"sup_top_ymax": 0.54, "sup_bot_ymin": 0.52},
    ),
    (
        "npc_old_hannah",
        False,
        "索里耶尔_08_汉娜嬷嬷_npc_old_hannah_平民无战差分_主表.png",
        "索里耶尔_08_汉娜嬷嬷_npc_old_hannah_平民无战差分_补全动作.png",
        {"civ_2pose": True},
    ),
    (
        "npc_bertho_bath",
        False,
        "索里耶尔_09_贝托_npc_bertho_bath_平民无战差分_主表.png",
        "索里耶尔_09_贝托_npc_bertho_bath_平民无战差分_补全动作.png",
        {"civ_2pose": True},
    ),
]


def process_soriel_npc(
    spec: Tuple[str, bool, str, str, Dict[str, object]],
) -> Tuple[str, Dict[str, Image.Image], List[str]]:
    npc_id, is_adv, master_name, sup_name, flags = spec
    if not flags.get("mid_2x2"):
        dl.PREVIEW_SRC = PREVIEW_SRC
        return dl.process_dawnlight_npc(spec)

    # Custom handler for sheets where TL showcase is tall (~0..0.80H) and mid 4 combat actions form a 2x2 grid on the right
    master_im = Image.open(PREVIEW_SRC / master_name)
    rgba = strip_divider_bars(dl.matte_white_sheet(master_im, min_hole_area=90))
    H, W = rgba.shape[:2]

    tl_clusters = extract_n_clusters(rgba, 1, 0, int(H * 0.82), 0, int(W * 0.45), dilate_r=3, min_primary_area=12000)
    assert len(tl_clusters) == 1, f"{npc_id}: failed to find tall top-left showcase (got {len(tl_clusters)})"
    tl_x0, tl_y0, tl_x1, tl_y1, tl_raw = tl_clusters[0]
    portrait_im = normalize_canvas(dl.strip_ground_oval_shadow(tl_raw), PORTRAIT_SIZE, max_w=236, max_h=236, ground_y=244)

    rgba_no_tl = rgba.copy()
    rgba_no_tl[tl_y0:tl_y1, tl_x0:tl_x1] = [0, 0, 0, 0]

    # Top-right 3 turnaround sprites
    tr_clusters = extract_n_clusters(rgba_no_tl, 3, 0, int(H * 0.34), int(W * 0.42), W, dilate_r=3, min_primary_area=3200)
    assert len(tr_clusters) == 3, f"{npc_id}: expected 3 turnaround sprites, got {len(tr_clusters)}"
    idle_down = normalize_canvas(dl.strip_ground_oval_shadow(tr_clusters[0][4]), OUT_SIZE, max_w=104, max_h=102)
    idle_left = normalize_canvas(dl.strip_ground_oval_shadow(tr_clusters[1][4]), OUT_SIZE, max_w=104, max_h=102)
    idle_right = mirror_h(idle_left)
    idle_up = normalize_canvas(dl.strip_ground_oval_shadow(tr_clusters[2][4]), OUT_SIZE, max_w=104, max_h=102)

    # 2x2 action block on the right
    mid_top = extract_n_clusters(rgba_no_tl, 2, int(H * 0.32), int(H * 0.56), int(W * 0.42), W, dilate_r=3, min_primary_area=3200)
    assert len(mid_top) == 2, f"{npc_id}: expected 2 upper-mid sprites, got {len(mid_top)}"
    mid_bot = extract_n_clusters(rgba_no_tl, 2, int(H * 0.55), int(H * 0.80), int(W * 0.42), W, dilate_r=3, min_primary_area=3200)
    assert len(mid_bot) == 2, f"{npc_id}: expected 2 lower-mid sprites, got {len(mid_bot)}"

    br_crop = dl.strip_ground_oval_shadow(mid_top[0][4])
    bh, bw = br_crop.shape[:2]
    if bw > 40 and bh > 40:
        for bx0, by0, bx1, by1, barea in connected_boxes(br_crop[..., 3] > 20, min_area=5):
            if barea < 3500 and bx0 > int(bw * 0.65) and by0 > int(bh * 0.48):
                br_crop[by0:by1, bx0:bx1] = [0, 0, 0, 0]
    battle_right = normalize_canvas(br_crop, OUT_SIZE, max_w=108, max_h=104)
    walk_right = normalize_canvas(dl.strip_ground_oval_shadow(mid_top[1][4]), OUT_SIZE, max_w=112, max_h=104)
    attack_right = normalize_canvas(dl.strip_ground_oval_shadow(mid_bot[0][4]), OUT_SIZE, max_w=118, max_h=108)
    defend_right = normalize_canvas(dl.strip_ground_oval_shadow(mid_bot[1][4]), OUT_SIZE, max_w=114, max_h=106)

    battle_left = mirror_h(battle_right)
    walk_left = mirror_h(walk_right)
    attack_left = mirror_h(attack_right)
    defend_left = mirror_h(defend_right)

    bot_clusters = extract_n_clusters(rgba, 5, int(H * 0.78), H, 0, W, dilate_r=4, min_primary_area=2000)
    assert len(bot_clusters) == 5, f"{npc_id}: expected 5 emotes, got {len(bot_clusters)}"
    emote_names = ["emote_normal", "emote_happy", "emote_surprise", "emote_sleep", "emote_sweat"]
    emotes = {
        en: normalize_canvas(bot_clusters[i][4], OUT_SIZE, max_w=104, max_h=104, center_v=True)
        for i, en in enumerate(emote_names)
    }

    sup_rgba = dl.matte_white_sheet(Image.open(PREVIEW_SRC / sup_name), min_hole_area=90, protect_bottom_y=99999)
    sH, sW = sup_rgba.shape[:2]
    top_ymax = int(sH * float(flags.get("sup_top_ymax", 0.51)))
    bot_ymin = int(sH * float(flags.get("sup_bot_ymin", 0.47)))
    top3 = extract_n_clusters(sup_rgba, 3, 0, top_ymax, 0, sW, dilate_r=3, min_primary_area=6000)
    assert len(top3) == 3, f"{npc_id}: expected 3 sup top sprites, got {len(top3)}"
    walk_down = normalize_canvas(dl.strip_ground_oval_shadow(top3[0][4]), OUT_SIZE, max_w=110, max_h=106)
    walk_up = normalize_canvas(dl.strip_ground_oval_shadow(top3[1][4]), OUT_SIZE, max_w=110, max_h=106)
    skill_cast_right = normalize_canvas(dl.strip_ground_oval_shadow(top3[2][4]), OUT_SIZE, max_w=118, max_h=112)
    sup_bot = sup_rgba.copy()
    for tx0, ty0, tx1, ty1, _ in top3:
        sup_bot[ty0:ty1, tx0:tx1] = [0, 0, 0, 0]
    bot2 = extract_n_clusters(sup_bot, 2, bot_ymin, sH, 0, sW, dilate_r=3, min_primary_area=6000)
    assert len(bot2) == 2, f"{npc_id}: expected 2 sup bottom sprites, got {len(bot2)}"
    hurt_right = normalize_canvas(dl.strip_ground_oval_shadow(bot2[0][4]), OUT_SIZE, max_w=112, max_h=106)
    down_im = normalize_canvas(dl.strip_ground_oval_shadow(bot2[1][4], is_down=True), OUT_SIZE, max_w=116, max_h=88)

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
        "hurt_left": mirror_h(hurt_right),
        "down": down_im,
        "skill_cast_right": skill_cast_right,
        "skill_cast_left": mirror_h(skill_cast_right),
        **emotes,
    }
    out_dir = CHARS_DIR / npc_id
    out_dir.mkdir(parents=True, exist_ok=True)
    for pose_name, img in frames.items():
        save_webp(img, out_dir / f"{pose_name}.webp")
    return npc_id, frames, ["skill_cast_left", "skill_cast_right"]


def main() -> None:
    dl.PREVIEW_SRC = PREVIEW_SRC
    QA_DIR.mkdir(parents=True, exist_ok=True)
    only_ids = set(sys.argv[1:])
    if "--available" in only_ids:
        specs = [
            s
            for s in NPC_SPECS
            if (PREVIEW_SRC / s[2]).exists() and (PREVIEW_SRC / s[3]).exists()
        ]
    else:
        specs = [s for s in NPC_SPECS if (not only_ids or s[0] in only_ids)]
    all_results: List[Tuple[str, Dict[str, Image.Image], List[str]]] = []

    for spec in specs:
        npc_id, frames, extras = process_soriel_npc(spec)
        all_results.append((npc_id, frames, extras))
        print(f"[OK] {npc_id}: {len(frames)} WebP frames saved (extras={extras})")

    if not all_results:
        print("No specs matched.")
        return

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

    cols = [
        "portrait", "idle_down", "idle_left", "idle_up",
        "walk_down", "walk_up", "walk_right",
        "battle_right", "attack_right", "defend_right",
        "skill_cast_right", "hurt_right", "down",
        "emote_normal", "emote_happy", "emote_surprise", "emote_sleep", "emote_sweat",
    ]
    cell = 96
    label_w = 180
    hdr_h = 28
    W = label_w + len(cols) * cell
    H = hdr_h + len(all_results) * cell
    bg = make_checker(W, H, 16)
    draw = ImageDraw.Draw(bg)
    draw.rectangle([0, 0, W, hdr_h], fill=(16, 18, 24, 255))
    for ci, cname in enumerate(cols):
        draw.text((label_w + ci * cell + 4, 7), cname[:12], fill=(238, 212, 152, 255))
    for ri, (npc_id, frames, _) in enumerate(all_results):
        y0 = hdr_h + ri * cell
        draw.rectangle([0, y0, label_w, y0 + cell], fill=(22, 24, 32, 255))
        draw.text((8, y0 + cell // 2 - 6), npc_id, fill=(240, 232, 215, 255))
        for ci, cname in enumerate(cols):
            img = frames.get(cname)
            if img is None:
                continue
            th = img.resize((cell, cell), Image.Resampling.LANCZOS)
            bg.alpha_composite(th, (label_w + ci * cell, y0))
    out_qa = QA_DIR / "soriel_sprites_qa.png"
    bg.convert("RGB").save(out_qa)
    print(f"Saved QA sheet -> {out_qa}")


if __name__ == "__main__":
    main()

"""Slice, matte, normalize, and QA all 23 Image-2 style profession chibi pixel-art sheets
into public/sprites/chars/prof_*/ and register them (+ work_1 / work_2 extras) in spritePoolManifest.json."""
from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(r"C:\Users\ASUS\Desktop\埃隆迪亚大陆\source")
sys.path.insert(0, str(ROOT / "scripts"))

from build_rivervale_npc_sprites import (  # noqa: E402
    GROUND_Y,
    MANIFEST_PATH,
    OUT_SIZE,
    PORTRAIT_SIZE,
    connected_boxes,
    extract_n_clusters,
    matte_white_sheet,
    mirror_h,
    normalize_canvas,
    save_webp,
    strip_divider_bars,
    strip_ground_oval_shadow,
    synth_down,
    synth_hurt,
    synth_walk_vertical,
)

BRAIN_DIR = Path(
    r"C:\Users\ASUS\.dsh\agy-accounts\acc_1797138686048_m6dql\.gemini\antigravity-cli\brain\d1d1440d-de90-4464-8709-fd9136ca2822"
)
CHARS_DIR = ROOT / "public" / "sprites" / "chars"
QA_DIR = ROOT / "scripts" / "_preview"

PROF_IDS: List[str] = [
    "prof_stall_produce",
    "prof_stall_fish",
    "prof_stall_spice",
    "prof_fisher",
    "prof_hunter",
    "prof_farmer",
    "prof_sailor",
    "prof_soldier",
    "prof_mercenary",
    "prof_performer",
    "prof_maid",
    "prof_cook",
    "prof_prostitute",
    "prof_blacksmith",
    "prof_carpenter",
    "prof_leatherworker",
    "prof_tailor",
    "prof_jeweler",
    "prof_alchemist",
    "prof_madam",
    "prof_keeper",
    "prof_noble_baron",
    "prof_slave",
]


def find_sheet(prof_id: str) -> Path:
    """Pick the newest generated sheet (preferring _v2_ refinements over v1 drafts)."""
    v2 = sorted(BRAIN_DIR.glob(f"{prof_id}_v2_*.jpg"))
    if v2:
        return v2[-1]
    v1 = sorted(BRAIN_DIR.glob(f"{prof_id}_*.jpg"))
    if v1:
        return v1[-1]
    raise FileNotFoundError(f"No sheet found for {prof_id} in {BRAIN_DIR}")


def strip_all_divider_ornaments(rgba: np.ndarray) -> np.ndarray:
    """Thoroughly erase decorative horizontal divider bars, split segments, curled ends, and center diamonds."""
    out = strip_divider_bars(rgba)
    H, W = out.shape[:2]
    mask = out[..., 3] > 20
    boxes = connected_boxes(mask, min_area=12)
    bar_ys: List[float] = []
    # Pass 1: erase all wide thin horizontal bar segments (even split left/right halves)
    for x0, y0, x1, y1, area in boxes:
        bw = x1 - x0
        bh = y1 - y0
        if bw > 80 and bh <= 26 and (bw / max(1, bh)) > 4.2:
            out[y0:y1, x0:x1] = [0, 0, 0, 0]
            bar_ys.append((y0 + y1) * 0.5)
    # Pass 2: erase tiny diamonds / end-curls aligned along any detected horizontal bar Y-line
    # plus any tiny orphan fragments sitting in the inter-row bottom divider gap (74%..81% H)
    if bar_ys:
        mask2 = out[..., 3] > 20
        for x0, y0, x1, y1, area in connected_boxes(mask2, min_area=4):
            bw = x1 - x0
            bh = y1 - y0
            cy = (y0 + y1) * 0.5
            in_bottom_gap = int(H * 0.74) <= cy <= int(H * 0.81) and area < 900
            near_bar = bw <= 56 and bh <= 44 and any(abs(cy - by) <= 32 for by in bar_ys)
            if near_bar or in_bottom_gap:
                out[y0:y1, x0:x1] = [0, 0, 0, 0]
    return out


def process_profession(prof_id: str, sheet_path: Path) -> Dict[str, Image.Image]:
    master_im = Image.open(sheet_path)
    rgba = strip_all_divider_ornaments(matte_white_sheet(master_im))
    H, W = rgba.shape[:2]

    # 1. Top-Left Hero Showcase -> portrait.webp (256x256)
    tl_clusters = extract_n_clusters(
        rgba, 1, 0, int(H * 0.56), 0, int(W * 0.45), dilate_r=3, min_primary_area=9000
    )
    assert len(tl_clusters) == 1, f"{prof_id}: failed to find top-left hero showcase"
    tl_x0, tl_y0, tl_x1, tl_y1, tl_raw = tl_clusters[0]
    portrait_im = normalize_canvas(
        strip_ground_oval_shadow(tl_raw), PORTRAIT_SIZE, max_w=236, max_h=236, ground_y=244
    )

    rgba_no_tl = rgba.copy()
    rgba_no_tl[tl_y0:tl_y1, tl_x0:tl_x1] = [0, 0, 0, 0]

    # 2. Top-Right 3-view Turnaround (Front, Left/Side profile, Back)
    tr_clusters = extract_n_clusters(
        rgba_no_tl, 3, int(H * 0.04), int(H * 0.47), int(W * 0.36), W, dilate_r=3, min_primary_area=2600
    )
    assert len(tr_clusters) == 3, f"{prof_id}: expected 3 turnaround sprites, got {len(tr_clusters)}"
    idle_down = normalize_canvas(strip_ground_oval_shadow(tr_clusters[0][4]), OUT_SIZE, max_w=104, max_h=102)
    idle_side = normalize_canvas(strip_ground_oval_shadow(tr_clusters[1][4]), OUT_SIZE, max_w=104, max_h=102)
    idle_up = normalize_canvas(strip_ground_oval_shadow(tr_clusters[2][4]), OUT_SIZE, max_w=104, max_h=102)

    # Note: prof_stall_spice_v2 & prof_fisher have side turnaround facing right; most match Image 2 facing left.
    # For left/right consistency, we take middle-row sprite #0 (explicitly right-facing idle) as idle_right and mirror for idle_left!
    # 3. Middle Row (4 right-facing sprites: idle_right, walk_right, work_1, work_2)
    mid_clusters = extract_n_clusters(
        rgba_no_tl, 4, int(H * 0.48), int(H * 0.80), 0, W, dilate_r=3, min_primary_area=2400
    )
    assert len(mid_clusters) == 4, f"{prof_id}: expected 4 middle action sprites, got {len(mid_clusters)}"
    stand_right = normalize_canvas(strip_ground_oval_shadow(mid_clusters[0][4]), OUT_SIZE, max_w=106, max_h=104)
    walk_right = normalize_canvas(strip_ground_oval_shadow(mid_clusters[1][4]), OUT_SIZE, max_w=112, max_h=104)
    work_1 = normalize_canvas(strip_ground_oval_shadow(mid_clusters[2][4]), OUT_SIZE, max_w=118, max_h=108)
    work_2 = normalize_canvas(strip_ground_oval_shadow(mid_clusters[3][4]), OUT_SIZE, max_w=118, max_h=108)

    # Use clean turnaround profile for idle_left/right unless facing-direction differs; stand_right is guaranteed right-facing!
    idle_right = stand_right.copy()
    idle_left = mirror_h(idle_right)
    # Keep turnaround side available if crisp (idle_side is always nice for consistency, but stand_right guarantees matching direction)
    _ = idle_side

    walk_left = mirror_h(walk_right)
    walk_down = synth_walk_vertical(idle_down, 2)
    walk_up = synth_walk_vertical(idle_up, -2)

    battle_right = stand_right.copy()
    battle_left = mirror_h(battle_right)
    attack_right = work_1.copy()
    attack_left = mirror_h(attack_right)
    defend_right = work_2.copy()
    defend_left = mirror_h(defend_right)
    hurt_right = synth_hurt(battle_right)
    hurt_left = mirror_h(hurt_right)
    down_im = synth_down(battle_right)

    # 4. Bottom Row (5 expression heads)
    bot_clusters = extract_n_clusters(
        rgba, 5, int(H * 0.78), H, 0, W, dilate_r=4, min_primary_area=1800
    )
    assert len(bot_clusters) == 5, f"{prof_id}: expected 5 emotes, got {len(bot_clusters)}"
    emote_names = ["emote_normal", "emote_happy", "emote_surprise", "emote_sleep", "emote_sweat"]
    emotes = {
        en: normalize_canvas(bot_clusters[i][4], OUT_SIZE, max_w=104, max_h=104, center_v=True)
        for i, en in enumerate(emote_names)
    }

    poses: Dict[str, Image.Image] = {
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
        "work_1": work_1,
        "work_2": work_2,
        **emotes,
    }

    out_dir = CHARS_DIR / prof_id
    for pose_name, im in poses.items():
        save_webp(im, out_dir / f"{pose_name}.webp")

    return poses


def build_qa_sheet(all_results: List[Tuple[str, Dict[str, Image.Image]]]) -> Path:
    cols = ["idle_down", "idle_right", "idle_up", "walk_right", "work_1", "work_2", "emote_happy"]
    cell = 96
    label_w = 180
    pad = 8
    header_h = 34
    w = label_w + len(cols) * (cell + pad) + pad
    h = header_h + len(all_results) * (cell + pad) + pad

    sheet = Image.new("RGBA", (w, h), (34, 38, 46, 255))
    draw = ImageDraw.Draw(sheet)

    for ci, col in enumerate(cols):
        cx = label_w + ci * (cell + pad) + pad
        draw.text((cx + 8, 10), col, fill=(240, 224, 180, 255))

    for ri, (prof_id, poses) in enumerate(all_results):
        ry = header_h + ri * (cell + pad)
        draw.text((10, ry + cell // 2 - 6), prof_id, fill=(235, 240, 245, 255))
        for ci, col in enumerate(cols):
            cx = label_w + ci * (cell + pad) + pad
            # Subtle checkerboard tile behind sprite to reveal any bad halo/matte
            for by in range(0, cell, 16):
                for bx in range(0, cell, 16):
                    c = (52, 58, 68, 255) if ((bx // 16 + by // 16) % 2 == 0) else (42, 47, 56, 255)
                    draw.rectangle([cx + bx, ry + by, cx + bx + 15, ry + by + 15], fill=c)
            im = poses[col].resize((cell, cell), Image.Resampling.LANCZOS)
            sheet.alpha_composite(im, (cx, ry))

    QA_DIR.mkdir(parents=True, exist_ok=True)
    qa_path = QA_DIR / "prof_sprites_qa_sheet.png"
    sheet.save(qa_path)
    return qa_path


def update_manifest(prof_ids: List[str]) -> None:
    data = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    sprites: List[str] = list(data.get("sprites", []))
    extras: Dict[str, List[str]] = dict(data.get("extras", {}))
    for pid in prof_ids:
        if pid not in sprites:
            sprites.append(pid)
        cur_ext = list(extras.get(pid, []))
        for ep in ("work_1", "work_2"):
            if ep not in cur_ext:
                cur_ext.append(ep)
        extras[pid] = cur_ext
    data["sprites"] = sprites
    data["extras"] = extras
    MANIFEST_PATH.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main() -> None:
    results: List[Tuple[str, Dict[str, Image.Image]]] = []
    for pid in PROF_IDS:
        src = find_sheet(pid)
        poses = process_profession(pid, src)
        results.append((pid, poses))
        print(f"OK {pid:20s} <- {src.name} ({len(poses)} poses)")
    update_manifest(PROF_IDS)
    qa_path = build_qa_sheet(results)
    print(f"DONE: {len(results)} profession sprite sets sliced & registered. QA sheet -> {qa_path}")


if __name__ == "__main__":
    main()

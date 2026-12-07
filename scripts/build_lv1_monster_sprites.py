#!/usr/bin/env python3
"""
Slice, clean, direction-verify, and archive all 27 level-1 monster pixel sprite sheets
from C:\\Users\\ASUS\\Desktop\\一级怪物像素差分\\27种怪物_汇总预览\\ into
public/sprites/monsters/<enemyId>/*.webp (128x128 RGBA lossless WebP).

Every single monster's (row, col, flip_x) mapping was visually verified cell-by-cell
against the actual drawn artwork so left/right facing is NEVER reversed.
"""
from __future__ import annotations

import json
import os
from collections import deque
from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np
from PIL import Image, ImageDraw

SRC_DIR = Path(r"C:\Users\ASUS\Desktop\一级怪物像素差分\27种怪物_汇总预览")
ROOT_DIR = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT_DIR / "public" / "sprites" / "monsters"
PREVIEW_DIR = ROOT_DIR / "scripts" / "_preview"

# Exact grid coordinates measured from the uniform 1200x1022 summary sheets
# Inset 7px on all four sides to guarantee 1px inner cell border lines never leak into sprites
COL_XS: List[Tuple[int, int]] = [(7, 293), (307, 593), (607, 893), (907, 1193)]
ROW_YS: List[Tuple[int, int]] = [(7, 292), (347, 632), (687, 972)]

OUT_SIZE = 128
GROUND_Y = 119  # bottom baseline for grounded monsters

# Cell spec: (row, col, flip_x)
CellSpec = Tuple[int, int, bool]


def std_map(
    *,
    swap_r0: bool = False,
    swap_r1: bool = False,
    atk_faces: str = "R",
    hurt_cell: Tuple[int, int] = (2, 1),
    hurt_faces: str = "R",
    down_cell: Tuple[int, int] = (2, 2),
) -> Dict[str, CellSpec]:
    idle_l = (0, 3, False) if swap_r0 else (0, 2, False)
    idle_r = (0, 2, False) if swap_r0 else (0, 3, False)
    walk_l = (1, 3, False) if swap_r1 else (1, 2, False)
    walk_r = (1, 2, False) if swap_r1 else (1, 3, False)

    if atk_faces == "R":
        atk_r = (2, 0, False)
        atk_l = (2, 0, True)
    else:
        atk_l = (2, 0, False)
        atk_r = (2, 0, True)

    hr, hc = hurt_cell
    if hurt_faces == "R":
        hurt_r = (hr, hc, False)
        hurt_l = (hr, hc, True)
    else:
        hurt_l = (hr, hc, False)
        hurt_r = (hr, hc, True)

    dr, dc = down_cell
    return {
        "idle_down": (0, 0, False),
        "idle_up": (0, 1, False),
        "idle_left": idle_l,
        "idle_right": idle_r,
        "walk_down": (1, 0, False),
        "walk_up": (1, 1, False),
        "walk_left": walk_l,
        "walk_right": walk_r,
        "attack_left": atk_l,
        "attack_right": atk_r,
        "hurt_left": hurt_l,
        "hurt_right": hurt_r,
        "down": (dr, dc, False),
    }


# 100% visually verified per-monster configuration
MONSTERS: Dict[str, dict] = {
    "slime": {
        "file": "史萊姆_slime.png",
        "map": std_map(atk_faces="R", hurt_faces="L"),
        "bg_tol": 24,
    },
    "wolf": {
        "file": "灰狼_wolf.png",
        "map": std_map(),
        "crop_bot": 253,
    },
    "goblin": {
        "file": "哥布林_goblin.png",
        "map": std_map(swap_r0=True),
    },
    "bamboo_viper": {
        "file": "青竹蛇_bamboo_viper.png",
        "map": std_map(),
    },
    "abbey_crow": {
        "file": "修道院鴉群_abbey_crow.png",
        "map": std_map(),
    },
    "jianjing_robber": {
        "file": "剪徑賊_jianjing_robber.png",
        "map": std_map(swap_r0=True, swap_r1=True),
    },
    "ghoul": {
        "file": "墓園食屍鬼_ghoul.png",
        "map": std_map(swap_r0=True, swap_r1=True),
    },
    "grave_rat": {
        "file": "墓鼠群_grave_rat.png",
        "map": std_map(atk_faces="L", hurt_faces="L"),
    },
    "giant_rat": {
        "file": "巨鼠_giant_rat.png",
        "map": std_map(),
    },
    "serpent_hatchling": {
        "file": "幼年溪蛇魔_serpent_hatchling.png",
        "map": std_map(),
    },
    "ruin_scavenger": {
        "file": "拾荒者_ruin_scavenger.png",
        "map": std_map(swap_r0=True, swap_r1=True),
    },
    "creek_toad": {
        "file": "毒霧蟾蜍_creek_toad.png",
        "map": std_map(),
        "crop_bot": 253,
    },
    "clay_doll": {
        "file": "泥偶_clay_doll.png",
        "map": std_map(swap_r0=True),
    },
    "cave_bat": {
        "file": "洞窟蝙蝠群_cave_bat.png",
        "map": std_map(atk_faces="L", hurt_faces="L"),
        "mode": "cave_bat",
        "flying": True,
    },
    "fire_rat": {
        "file": "火鼠_fire_rat.png",
        "map": std_map(),
    },
    "greyrock_soldier": {
        "file": "灰石堡士兵_greyrock_soldier.png",
        "map": std_map(swap_r0=True, swap_r1=True),
        "bg_tol": 24,
    },
    "heretic_zealot": {
        "file": "異端狂信徒_heretic_zealot.png",
        "map": std_map(),
    },
    "yz_tomb_robber": {
        "file": "盜墓賊_yz_tomb_robber.png",
        "map": std_map(swap_r0=True),
    },
    "saltpeter_worm": {
        "file": "硝石蟲_saltpeter_worm.png",
        "map": std_map(),
        "crop_bot": 253,
    },
    "kiln_firefly": {
        "file": "窯火螢_kiln_firefly.png",
        "map": std_map(swap_r0=True, swap_r1=True),
        "crop_bot": 251,
        "crop_top_r0": 36,
        "mode": "glow",
        "flying": True,
    },
    "kiln_ash_rat": {
        "file": "窯灰鼠_kiln_ash_rat.png",
        "map": std_map(),
        "crop_bot": 253,
    },
    "sheep_spirit": {
        "file": "綿羊精_sheep_spirit.png",
        "map": std_map(swap_r0=True, swap_r1=True),
    },
    "steppe_wolf_pack": {
        "file": "草原狼群_steppe_wolf_pack.png",
        "map": std_map(),
    },
    "steppe_vulture": {
        "file": "草原禿鷲_steppe_vulture.png",
        "map": std_map(swap_r0=True, swap_r1=True, hurt_cell=(2, 2), down_cell=(2, 3)),
    },
    "stray_dog_pack": {
        "file": "野狗群_stray_dog_pack.png",
        "map": std_map(),
    },
    "tomb_rat": {
        "file": "陵鼠_tomb_rat.png",
        "map": std_map(),
    },
    "carp_spirit": {
        "file": "鯉魚精_carp_spirit.png",
        "map": std_map(swap_r1=True),
        "cell_trim": {(2, 1): (16, 0, 0, 0)},  # trim spear tip bleeding from (2,0)
    },
}


def sample_cell_bg(rgb: np.ndarray) -> np.ndarray:
    """Sample inner-corner border pixels of the cell to estimate its exact dark-gray background color."""
    h, w, _ = rgb.shape
    patches = [
        rgb[4:12, 4:12, :].reshape(-1, 3),
        rgb[4:12, w - 12:w - 4, :].reshape(-1, 3),
        rgb[h - 12:h - 4, 4:12, :].reshape(-1, 3),
        rgb[h - 12:h - 4, w - 12:w - 4, :].reshape(-1, 3),
        rgb[2:6, :, :].reshape(-1, 3),
        rgb[:, 2:6, :].reshape(-1, 3),
        rgb[:, w - 6:w - 2, :].reshape(-1, 3),
    ]
    border = np.concatenate(patches, axis=0)
    return np.median(border, axis=0).astype(np.float32)


def remove_bg_standard(rgb: np.ndarray, tol: float = 20.0, cave_mode: bool = False) -> np.ndarray:
    """Edge flood-fill background removal with clean anti-aliased fringe softening."""
    h, w, _ = rgb.shape
    f = rgb.astype(np.float32)
    bg = sample_cell_bg(rgb)
    diff = np.linalg.norm(f - bg[None, None, :], axis=2)

    if cave_mode:
        # Cave silhouettes are cool low-saturation dark slate blue/gray
        r, g, b = f[:, :, 0], f[:, :, 1], f[:, :, 2]
        sat = np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b)
        cool_cave = (r <= 64) & (g <= 68) & (b <= 78) & (sat <= 16) & (b >= r - 2)
        bg_cand = (diff <= tol) | cool_cave
    else:
        bg_cand = diff <= tol

    visited = np.zeros((h, w), dtype=bool)
    q = deque()

    # Seed from all 4 outer edges PLUS inset ring (offset 4) so any thin stray border line never blocks flood fill
    for offset in (0, 4):
        for x in range(offset, w - offset):
            for y in (offset, h - 1 - offset):
                if not visited[y, x] and bg_cand[y, x]:
                    visited[y, x] = True
                    q.append((y, x))
        for y in range(offset + 1, h - 1 - offset):
            for x in (offset, w - 1 - offset):
                if not visited[y, x] and bg_cand[y, x]:
                    visited[y, x] = True
                    q.append((y, x))

    # 4-connected BFS flood fill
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

    # Also clear interior enclosed pure-background holes (like between legs or tail loops)
    # Only if very close to bg color so dark interior clothing/feathers stay untouched
    strict_tol = max(10.0, tol * 0.62)
    if cave_mode:
        r, g, b = f[:, :, 0], f[:, :, 1], f[:, :, 2]
        sat = np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b)
        interior_bg = (diff <= strict_tol) | ((r <= 58) & (g <= 62) & (b <= 72) & (sat <= 12) & (b >= r))
    else:
        interior_bg = diff <= strict_tol

    # Only drop interior_bg patches of at least 12 pixels so tiny specular/shading pixels aren't punched
    hole_mask = interior_bg & (~visited)
    if hole_mask.any():
        seen_h = np.zeros((h, w), dtype=bool)
        ys_h, xs_h = np.where(hole_mask)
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
                    if 0 <= ny < h and 0 <= nx < w and not seen_h[ny, nx] and hole_mask[ny, nx]:
                        seen_h[ny, nx] = True
                        hq.append((ny, nx))
            if len(comp) >= 14:
                for cy, cx in comp:
                    visited[cy, cx] = True

    alpha = np.where(visited, 0, 255).astype(np.uint8)

    # Soften 1px halo pixels directly touching transparent background if very close to bg
    padded = np.pad(visited, 1, mode="constant", constant_values=True)
    touches_bg = (
        padded[:-2, 1:-1] | padded[2:, 1:-1] | padded[1:-1, :-2] | padded[1:-1, 2:]
    )
    fringe = (~visited) & touches_bg & (diff < tol + 18.0)
    if fringe.any():
        # Ramp alpha smoothly from tol..tol+18
        ratio = np.clip((diff[fringe] - (tol * 0.65)) / 24.0, 0.0, 1.0)
        alpha[fringe] = (ratio * 255.0).astype(np.uint8)

    rgba = np.dstack([rgb, alpha])
    return rgba


def remove_bg_glow(rgb: np.ndarray) -> np.ndarray:
    """Alpha-preserving removal for luminous fire/smoke sprites like kiln_firefly."""
    f = rgb.astype(np.float32)
    bg = sample_cell_bg(rgb)
    diff = np.linalg.norm(f - bg[None, None, :], axis=2)

    # Warm glow or dark body outline: both deviate from cool dark slate bg
    # Dark outline pixels are darker than bg (lum < bg_lum - 10)
    lum = 0.299 * f[:, :, 0] + 0.587 * f[:, :, 1] + 0.114 * f[:, :, 2]
    bg_lum = float(0.299 * bg[0] + 0.587 * bg[1] + 0.114 * bg[2])

    # Smooth alpha ramp for glowing dust/flames, solid for body & outlines
    alpha_f = np.clip((diff - 8.5) / 28.0, 0.0, 1.0)
    # Make dark ink outlines solid
    dark_ink = lum < (bg_lum - 11.0)
    alpha_f = np.where(dark_ink, np.maximum(alpha_f, np.clip((bg_lum - lum - 8.0) / 14.0, 0.0, 1.0)), alpha_f)
    # Remove very faint residual background noise via outer flood check
    alpha = (alpha_f * 255.0).astype(np.uint8)
    alpha[diff <= 9.0] = 0

    # Mild color decontamination on semi-transparent warm glow pixels
    out_rgb = f.copy()
    semi = (alpha > 0) & (alpha < 230) & (lum > bg_lum)
    if semi.any():
        a_s = np.maximum(alpha_f[semi, None], 0.18)
        decontam = (f[semi] - bg[None, :] * (1.0 - a_s)) / a_s
        out_rgb[semi] = np.clip(decontam, 0, 255)

    return np.dstack([out_rgb.astype(np.uint8), alpha])


def drop_tiny_specks(rgba: np.ndarray, min_area: int = 4) -> np.ndarray:
    """Remove isolated 1-3px background noise specks while preserving particles/sparks."""
    h, w, _ = rgba.shape
    mask = rgba[:, :, 3] > 20
    if not mask.any():
        return rgba
    seen = np.zeros((h, w), dtype=bool)
    out = rgba.copy()
    ys, xs = np.where(mask)
    for sy, sx in zip(ys, xs):
        if seen[sy, sx]:
            continue
        comp = []
        q = deque([(int(sy), int(sx))])
        seen[sy, sx] = True
        while q:
            cy, cx = q.popleft()
            comp.append((cy, cx))
            for ny in range(max(0, cy - 1), min(h, cy + 2)):
                for nx in range(max(0, cx - 1), min(w, cx + 2)):
                    if not seen[ny, nx] and mask[ny, nx]:
                        seen[ny, nx] = True
                        q.append((ny, nx))
        if len(comp) < min_area:
            for cy, cx in comp:
                out[cy, cx, 3] = 0
    return out


def alpha_bbox(rgba: np.ndarray, thresh: int = 24) -> Tuple[int, int, int, int] | None:
    ys, xs = np.where(rgba[:, :, 3] >= thresh)
    if len(xs) == 0:
        return None
    return int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1


def extract_cell(sheet: np.ndarray, r: int, c: int, flip_x: bool, cfg: dict) -> np.ndarray:
    x0, x1 = COL_XS[c]
    y0, y1 = ROW_YS[r]
    cell = sheet[y0:y1, x0:x1, :]
    local_top = cfg.get("crop_top_r0", 0) if r == 0 else 0
    local_bot = cfg.get("crop_bot", cell.shape[0])
    cell = cell[local_top:local_bot, :, :]
    trim_map = cfg.get("cell_trim")
    if trim_map and (r, c) in trim_map:
        tl, tt, tr, tb = trim_map[(r, c)]
        h_c, w_c, _ = cell.shape
        cell = cell[tt:h_c - tb, tl:w_c - tr, :]
    if flip_x:
        cell = cell[:, ::-1, :]

    mode = cfg.get("mode", "standard")
    if mode == "glow":
        rgba = remove_bg_glow(cell)
    elif mode == "cave_bat":
        rgba = remove_bg_standard(cell, tol=float(cfg.get("bg_tol", 20.0)), cave_mode=True)
    else:
        rgba = remove_bg_standard(cell, tol=float(cfg.get("bg_tol", 20.0)), cave_mode=False)

    rgba = drop_tiny_specks(rgba, min_area=3)
    return rgba


def normalize_frame(
    rgba: np.ndarray,
    shared_scale: float,
    *,
    flying: bool = False,
    is_down: bool = False,
) -> Image.Image:
    bbox = alpha_bbox(rgba, thresh=20)
    canvas = Image.new("RGBA", (OUT_SIZE, OUT_SIZE), (0, 0, 0, 0))
    if bbox is None:
        return canvas
    x0, y0, x1, y1 = bbox
    crop = Image.fromarray(rgba[y0:y1, x0:x1], mode="RGBA")
    cw, ch = crop.size

    # Use consistent shared_scale, clamping only if a wide attack/down frame exceeds canvas margin
    max_w = OUT_SIZE - 8
    max_h = OUT_SIZE - 10
    scale = min(shared_scale, max_w / max(1, cw), max_h / max(1, ch))
    nw = max(1, int(round(cw * scale)))
    nh = max(1, int(round(ch * scale)))
    resized = crop.resize((nw, nh), Image.Resampling.LANCZOS)

    px = (OUT_SIZE - nw) // 2
    if is_down:
        py = GROUND_Y - nh
    elif flying:
        # Slight hover offset above ground
        py = max(6, (OUT_SIZE - nh) // 2 - 4)
    else:
        py = GROUND_Y - nh

    py = max(2, min(OUT_SIZE - nh - 2, py))
    canvas.alpha_composite(resized, (px, py))
    return canvas


def build_all() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    PREVIEW_DIR.mkdir(parents=True, exist_ok=True)

    manifest: Dict[str, dict] = {}
    audit_rows: List[Tuple[str, Dict[str, Image.Image]]] = []

    for eid in sorted(MONSTERS.keys()):
        cfg = MONSTERS[eid]
        src_path = SRC_DIR / cfg["file"]
        if not src_path.exists():
            raise FileNotFoundError(f"Missing sheet for {eid}: {src_path}")
        sheet = np.array(Image.open(src_path).convert("RGB"))
        pose_map: Dict[str, CellSpec] = cfg["map"]
        flying = bool(cfg.get("flying", False))

        # 1) Extract & clean all 13 poses
        raw_poses: Dict[str, np.ndarray] = {}
        ref_dims: List[Tuple[int, int]] = []
        for pose_name, (r, c, flip_x) in pose_map.items():
            rgba = extract_cell(sheet, r, c, flip_x, cfg)
            raw_poses[pose_name] = rgba
            if pose_name in ("idle_down", "idle_up", "idle_left", "idle_right", "walk_down", "walk_up", "walk_left", "walk_right"):
                bb = alpha_bbox(rgba, thresh=20)
                if bb:
                    ref_dims.append((bb[2] - bb[0], bb[3] - bb[1]))

        # Compute consistent character scale from idle/walk poses so height stays stable across frames
        max_ref_w = max((d[0] for d in ref_dims), default=180)
        max_ref_h = max((d[1] for d in ref_dims), default=180)
        target_h = 104.0 if not flying else 102.0
        target_w = 108.0
        shared_scale = min(target_h / max(1, max_ref_h), target_w / max(1, max_ref_w))

        # 2) Normalize & save 13 WebP files
        monster_out = OUT_DIR / eid
        monster_out.mkdir(parents=True, exist_ok=True)
        saved_imgs: Dict[str, Image.Image] = {}
        for pose_name, rgba in raw_poses.items():
            is_down = pose_name == "down"
            img = normalize_frame(rgba, shared_scale, flying=flying, is_down=is_down)
            img.save(monster_out / f"{pose_name}.webp", format="WEBP", lossless=True, quality=100, method=4)
            saved_imgs[pose_name] = img

        audit_rows.append((eid, saved_imgs))
        manifest[eid] = {
            "poses": list(pose_map.keys()),
            "flying": flying,
        }
        print(f"[OK] {eid:20s} -> 13 webp frames (scale={shared_scale:.3f}, ref={max_ref_w}x{max_ref_h})")

    # 3) Render 3 visual audit contact sheets (9 monsters each) on checkerboard bg
    audit_cols = [
        ("idle_down", "idle_D"),
        ("idle_up", "idle_U"),
        ("idle_left", "idle_L <-"),
        ("idle_right", "idle_R ->"),
        ("walk_left", "walk_L <-"),
        ("walk_right", "walk_R ->"),
        ("attack_left", "atk_L <-"),
        ("attack_right", "atk_R ->"),
        ("hurt_left", "hurt_L <-"),
        ("down", "down"),
    ]

    cell_s = 128
    label_w = 150
    hdr_h = 30
    for page_idx in range(3):
        chunk = audit_rows[page_idx * 9:(page_idx + 1) * 9]
        if not chunk:
            continue
        pw = label_w + len(audit_cols) * cell_s
        ph = hdr_h + len(chunk) * cell_s
        sheet_im = Image.new("RGBA", (pw, ph), (28, 30, 36, 255))
        draw = ImageDraw.Draw(sheet_im)

        # Draw checkerboard for sprite cells
        chk = np.zeros((cell_s, cell_s, 4), dtype=np.uint8)
        for by in range(0, cell_s, 16):
            for bx in range(0, cell_s, 16):
                c_val = 62 if ((bx // 16 + by // 16) % 2 == 0) else 46
                chk[by:by + 16, bx:bx + 16] = (c_val, c_val + 2, c_val + 6, 255)
        chk_im = Image.fromarray(chk, mode="RGBA")

        # Column headers
        for ci, (_, title) in enumerate(audit_cols):
            cx = label_w + ci * cell_s
            draw.rectangle([cx, 0, cx + cell_s - 1, hdr_h - 1], fill=(20, 22, 28, 255), outline=(70, 74, 84, 255))
            color = (120, 220, 255, 255) if "<-" in title else ((255, 200, 110, 255) if "->" in title else (225, 225, 230, 255))
            draw.text((cx + 8, 8), title, fill=color)

        for ri, (eid, imgs) in enumerate(chunk):
            ry = hdr_h + ri * cell_s
            draw.rectangle([0, ry, label_w - 1, ry + cell_s - 1], fill=(24, 26, 32, 255), outline=(65, 70, 80, 255))
            draw.text((10, ry + 52), eid, fill=(240, 235, 210, 255))
            for ci, (pose_key, _) in enumerate(audit_cols):
                cx = label_w + ci * cell_s
                sheet_im.paste(chk_im, (cx, ry))
                sheet_im.alpha_composite(imgs[pose_key], (cx, ry))
                draw.rectangle([cx, ry, cx + cell_s - 1, ry + cell_s - 1], outline=(80, 85, 96, 255))

        out_preview = PREVIEW_DIR / f"lv1_monsters_audit_{page_idx + 1}.png"
        sheet_im.convert("RGB").save(out_preview)
        print(f"[AUDIT] Wrote {out_preview}")

    print(f"Done! Generated {len(manifest)} monsters x 13 frames = {len(manifest) * 13} WebP assets.")


if __name__ == "__main__":
    build_all()

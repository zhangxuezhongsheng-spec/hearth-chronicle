#!/usr/bin/env python3
"""
Slice, clean, direction-verify, and archive all 141 level-4 (19), level-5 (94), & level-6 (28)
non-boss monster pixel sprite sheets from:
  - C:\\Users\\ASUS\\Desktop\\怪物素材\\4级怪物\\中文标注\\
  - C:\\Users\\ASUS\\Desktop\\怪物素材\\5级怪物\\中文标注\\
  - C:\\Users\\ASUS\\Desktop\\怪物素材\\6级怪物\\中文标注\\
into public/sprites/monsters/<enemyId>/*.webp (128x128 RGBA lossless WebP), matching the exact
13-pose standard established by build_lv1_monster_sprites.py & build_lv23_monster_sprites.py.
Already-existing 192x192 BOSS sprites in BOSS_PIXEL_MONSTER_IDS are preserved untouched.
"""
from __future__ import annotations

import os
import re
import sys
from collections import deque
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from typing import Dict, List, Set, Tuple

import numpy as np
from PIL import Image, ImageDraw

SRC_DIRS = {
    4: Path(r"C:\Users\ASUS\Desktop\怪物素材\4级怪物\中文标注"),
    5: Path(r"C:\Users\ASUS\Desktop\怪物素材\5级怪物\中文标注"),
    6: Path(r"C:\Users\ASUS\Desktop\怪物素材\6级怪物\中文标注"),
}
ROOT_DIR = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT_DIR / "public" / "sprites" / "monsters"
PREVIEW_DIR = ROOT_DIR / "scripts" / "_preview" / "lv456_audit"
MONSTER_SPRITES_TS = ROOT_DIR / "src" / "components" / "ui" / "monsterSprites.ts"

OUT_SIZE = 128
GROUND_Y = 119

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


# Per-monster visual overrides (populated/refined during visual audit)
OVERRIDES: Dict[str, dict] = {
    "ice_bat": {"flying": True, "inset": 34, "bg_tol": 22},
    "cursed_seal": {"bg_tol": 56},
    "drought_demon": {"inset": 18, "bg_tol": 34},
    "inquisitor_shade": {"inset": 18, "bg_tol": 52},
    "frostwing": {"flying": True},
    "firework_sprite": {"flying": True},
    "dream_firefly": {"flying": True},
    "pollen_moth": {"flying": True},
    "glaze_butterfly": {"flying": True},
    "song_harpy": {"flying": True},
    "arcane_spark": {"flying": True},
    "scorch_wisp": {"flying": True},
    "faded_wisp": {"flying": True},
    "ice_crystal_sprite": {"flying": True},
    "thunder_spirit": {"flying": True},
}


def load_boss_ids() -> Set[str]:
    text = MONSTER_SPRITES_TS.read_text("utf-8")
    m = re.search(r"BOSS_PIXEL_MONSTER_IDS\s*=\s*\[([\s\S]*?)\]\s*as const", text)
    if not m:
        return set()
    return set(re.findall(r"'([a-z0-9_]+)'", m.group(1)))


def get_grid_coords(w: int, h: int, inset: int = 7) -> Tuple[List[Tuple[int, int]], List[Tuple[int, int]]]:
    inner_h = h - 166
    raw_rows = [
        (40 + int(round(i * inner_h / 3.0)) + i * 42, 40 + int(round((i + 1) * inner_h / 3.0)) + i * 42)
        for i in range(3)
    ]
    cw = w / 4.0
    col_xs = [(int(round(i * cw)) + inset, int(round((i + 1) * cw)) - inset) for i in range(4)]
    row_ys = [(y0 + inset, y1 - inset) for (y0, y1) in raw_rows]
    return col_xs, row_ys


def sample_cell_bg(rgb: np.ndarray) -> np.ndarray:
    h, w, _ = rgb.shape
    patches = [
        rgb[2:10, 2:10, :].reshape(-1, 3),
        rgb[2:10, w - 10:w - 2, :].reshape(-1, 3),
        rgb[h - 10:h - 2, 2:10, :].reshape(-1, 3),
        rgb[h - 10:h - 2, w - 10:w - 2, :].reshape(-1, 3),
        rgb[1:5, :, :].reshape(-1, 3),
        rgb[:, 1:5, :].reshape(-1, 3),
        rgb[:, w - 5:w - 1, :].reshape(-1, 3),
    ]
    return np.median(np.concatenate(patches, axis=0), axis=0).astype(np.float32)


def remove_bg_standard(rgb: np.ndarray, tol: float = 20.0) -> np.ndarray:
    h, w, _ = rgb.shape
    f = rgb.astype(np.float32)
    bg = sample_cell_bg(rgb)
    diff = np.linalg.norm(f - bg[None, None, :], axis=2)
    bg_cand = diff <= tol

    visited = np.zeros((h, w), dtype=bool)
    q = deque()
    for offset in (0, 3):
        if offset * 2 >= min(h, w):
            continue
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

    strict_tol = max(10.0, tol * 0.62)
    hole_mask = (diff <= strict_tol) & (~visited)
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
    padded = np.pad(visited, 1, mode="constant", constant_values=True)
    touches_bg = padded[:-2, 1:-1] | padded[2:, 1:-1] | padded[1:-1, :-2] | padded[1:-1, 2:]
    fringe = (~visited) & touches_bg & (diff < tol + 18.0)
    if fringe.any():
        ratio = np.clip((diff[fringe] - (tol * 0.65)) / 24.0, 0.0, 1.0)
        alpha[fringe] = (ratio * 255.0).astype(np.uint8)

    return np.dstack([rgb, alpha])


def remove_bg_glow(rgb: np.ndarray) -> np.ndarray:
    f = rgb.astype(np.float32)
    bg = sample_cell_bg(rgb)
    diff = np.linalg.norm(f - bg[None, None, :], axis=2)
    lum = 0.299 * f[:, :, 0] + 0.587 * f[:, :, 1] + 0.114 * f[:, :, 2]
    bg_lum = float(0.299 * bg[0] + 0.587 * bg[1] + 0.114 * bg[2])

    alpha_f = np.clip((diff - 9.0) / 28.0, 0.0, 1.0)
    dark_ink = lum < (bg_lum - 11.0)
    alpha_f = np.where(dark_ink, np.maximum(alpha_f, np.clip((bg_lum - lum - 8.0) / 14.0, 0.0, 1.0)), alpha_f)
    alpha = (alpha_f * 255.0).astype(np.uint8)
    alpha[diff <= 9.5] = 0

    out_rgb = f.copy()
    semi = (alpha > 0) & (alpha < 230) & (lum > bg_lum)
    if semi.any():
        a_s = np.maximum(alpha_f[semi, None], 0.18)
        decontam = (f[semi] - bg[None, :] * (1.0 - a_s)) / a_s
        out_rgb[semi] = np.clip(decontam, 0, 255)
    return np.dstack([out_rgb.astype(np.uint8), alpha])


def drop_tiny_specks(rgba: np.ndarray, min_area: int = 3) -> np.ndarray:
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


def alpha_bbox(rgba: np.ndarray, thresh: int = 20) -> Tuple[int, int, int, int] | None:
    ys, xs = np.where(rgba[:, :, 3] >= thresh)
    if len(xs) == 0:
        return None
    return int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1


def extract_cell(
    sheet: np.ndarray,
    col_xs: List[Tuple[int, int]],
    row_ys: List[Tuple[int, int]],
    r: int,
    c: int,
    flip_x: bool,
    cfg: dict,
) -> np.ndarray:
    x0, x1 = col_xs[c]
    y0, y1 = row_ys[r]
    cell = sheet[y0:y1, x0:x1, :].copy()

    clear_tl = cfg.get("clear_tl")
    if clear_tl:
        cw_tl, ch_tl = clear_tl
        bg = sample_cell_bg(cell).astype(np.uint8)
        cell[0:ch_tl, 0:cw_tl, :] = bg

    if r == 2 and cfg.get("crop_top_r2"):
        cell = cell[int(cfg["crop_top_r2"]):, :, :]
    if cfg.get("crop_bot_ratio"):
        keep_h = max(16, int(round(cell.shape[0] * float(cfg["crop_bot_ratio"]))))
        cell = cell[:keep_h, :, :]

    if flip_x:
        cell = cell[:, ::-1, :]

    mode = cfg.get("mode", "standard")
    if mode == "glow":
        rgba = remove_bg_glow(cell)
    else:
        rgba = remove_bg_standard(cell, tol=float(cfg.get("bg_tol", 20.0)))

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
        py = max(6, (OUT_SIZE - nh) // 2 - 4)
    else:
        py = GROUND_Y - nh

    py = max(2, min(OUT_SIZE - nh - 2, py))
    canvas.alpha_composite(resized, (px, py))
    return canvas


def _process_one_monster(args: Tuple[int, str, Path, dict]) -> Tuple[str, List[str]]:
    level, eid, src_path, cfg = args
    sheet = np.array(Image.open(src_path).convert("RGB"))
    h, w, _ = sheet.shape
    inset = int(cfg.get("inset", 7))
    col_xs, row_ys = get_grid_coords(w, h, inset=inset)
    pose_map: Dict[str, CellSpec] = cfg.get("map") or std_map()
    flying = bool(cfg.get("flying", False))

    raw_poses: Dict[str, np.ndarray] = {}
    ref_dims: List[Tuple[int, int]] = []
    warnings: List[str] = []
    for pose_name, (r, c, flip_x) in pose_map.items():
        rgba = extract_cell(sheet, col_xs, row_ys, r, c, flip_x, cfg)
        raw_poses[pose_name] = rgba
        fg_ratio = float((rgba[:, :, 3] > 20).mean())
        if fg_ratio < 0.02 or fg_ratio > 0.78:
            warnings.append(f"L{level} {eid}.{pose_name}: fg_ratio={fg_ratio:.2%}")
        if pose_name in (
            "idle_down", "idle_up", "idle_left", "idle_right",
            "walk_down", "walk_up", "walk_left", "walk_right",
        ):
            bb = alpha_bbox(rgba, thresh=20)
            if bb:
                ref_dims.append((bb[2] - bb[0], bb[3] - bb[1]))

    max_ref_w = max((d[0] for d in ref_dims), default=180)
    max_ref_h = max((d[1] for d in ref_dims), default=180)
    target_h = 104.0 if not flying else 102.0
    target_w = 108.0
    shared_scale = min(target_h / max(1, max_ref_h), target_w / max(1, max_ref_w))

    monster_out = OUT_DIR / eid
    monster_out.mkdir(parents=True, exist_ok=True)
    for pose_name, rgba in raw_poses.items():
        img = normalize_frame(rgba, shared_scale, flying=flying, is_down=(pose_name == "down"))
        img.save(monster_out / f"{pose_name}.webp", format="WEBP", lossless=True, quality=100, method=4)

    return eid, warnings


def build_level(level: int, boss_ids: Set[str], only_ids: Set[str] | None = None) -> Tuple[List[str], List[Tuple[str, Dict[str, Image.Image]]], List[str]]:
    src_dir = SRC_DIRS[level]
    by_id = {
        p.stem.split("_", 1)[1]: p
        for p in src_dir.iterdir()
        if p.is_file() and p.suffix.lower() in (".png", ".jpg", ".jpeg", ".webp") and "_" in p.stem
    }
    eids = sorted(eid for eid in by_id.keys() if eid not in boss_ids)
    to_run = [eid for eid in eids if only_ids is None or eid in only_ids]
    warnings: List[str] = []

    if to_run:
        tasks = [(level, eid, by_id[eid], OVERRIDES.get(eid, {})) for eid in to_run]
        workers = min(8, os.cpu_count() or 4)
        with ProcessPoolExecutor(max_workers=workers) as ex:
            for _eid, warns in ex.map(_process_one_monster, tasks):
                warnings.extend(warns)

    audit_rows: List[Tuple[str, Dict[str, Image.Image]]] = []
    audit_keys = (
        "idle_down", "idle_up", "idle_left", "idle_right",
        "walk_left", "walk_right", "attack_left", "attack_right", "hurt_left", "down",
    )
    for eid in eids:
        monster_out = OUT_DIR / eid
        imgs = {k: Image.open(monster_out / f"{k}.webp").convert("RGBA") for k in audit_keys}
        audit_rows.append((eid, imgs))

    return eids, audit_rows, warnings


def render_audit_pages(prefix: str, audit_rows: List[Tuple[str, Dict[str, Image.Image]]], per_page: int = 15) -> None:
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
    label_w = 185
    hdr_h = 30

    chk = np.zeros((cell_s, cell_s, 4), dtype=np.uint8)
    for by in range(0, cell_s, 16):
        for bx in range(0, cell_s, 16):
            c_val = 62 if ((bx // 16 + by // 16) % 2 == 0) else 46
            chk[by:by + 16, bx:bx + 16] = (c_val, c_val + 2, c_val + 6, 255)
    chk_im = Image.fromarray(chk, mode="RGBA")

    PREVIEW_DIR.mkdir(parents=True, exist_ok=True)

    pages = (len(audit_rows) + per_page - 1) // per_page
    for pi in range(pages):
        chunk = audit_rows[pi * per_page:(pi + 1) * per_page]
        pw = label_w + len(audit_cols) * cell_s
        ph = hdr_h + len(chunk) * cell_s
        sheet_im = Image.new("RGBA", (pw, ph), (28, 30, 36, 255))
        draw = ImageDraw.Draw(sheet_im)

        for ci, (_, title) in enumerate(audit_cols):
            cx = label_w + ci * cell_s
            draw.rectangle([cx, 0, cx + cell_s - 1, hdr_h - 1], fill=(20, 22, 28, 255), outline=(70, 74, 84, 255))
            color = (120, 220, 255, 255) if "<-" in title else ((255, 200, 110, 255) if "->" in title else (225, 225, 230, 255))
            draw.text((cx + 8, 8), title, fill=color)

        for ri, (eid, imgs) in enumerate(chunk):
            ry = hdr_h + ri * cell_s
            draw.rectangle([0, ry, label_w - 1, ry + cell_s - 1], fill=(24, 26, 32, 255), outline=(65, 70, 80, 255))
            draw.text((8, ry + 54), eid, fill=(240, 235, 210, 255))
            for ci, (pose_key, _) in enumerate(audit_cols):
                cx = label_w + ci * cell_s
                sheet_im.paste(chk_im, (cx, ry))
                sheet_im.alpha_composite(imgs[pose_key], (cx, ry))
                draw.rectangle([cx, ry, cx + cell_s - 1, ry + cell_s - 1], outline=(80, 85, 96, 255))

        out_p = PREVIEW_DIR / f"{prefix}_audit_{pi + 1}.png"
        sheet_im.convert("RGB").save(out_p)
        print(f"[AUDIT] Wrote {out_p} ({len(chunk)} monsters)")


def build_all() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    boss_ids = load_boss_ids()
    only_ids: Set[str] | None = None
    if len(sys.argv) > 2 and sys.argv[1] == "--only":
        only_ids = {x.strip() for x in sys.argv[2].split(",") if x.strip()}
    all_warnings: List[str] = []
    total = 0
    for lv in (4, 5, 6):
        eids, rows, warns = build_level(lv, boss_ids, only_ids=only_ids)
        render_audit_pages(f"lv{lv}", rows, per_page=15)
        all_warnings.extend(warns)
        total += len(eids)
        print(f"[LV{lv}] Built {len(eids)} monsters x 13 = {len(eids) * 13} WebP")
    print(f"Done! Total: {total} monsters x 13 frames = {total * 13} WebP assets.")
    if all_warnings:
        print(f"Warnings ({len(all_warnings)}):")
        for w in all_warnings[:60]:
            print("  !", w)


if __name__ == "__main__":
    build_all()

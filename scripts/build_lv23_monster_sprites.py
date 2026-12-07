#!/usr/bin/env python3
"""
Slice, clean, direction-verify, and archive all 85 level-2 (46) & level-3 (39) monster pixel
sprite sheets from:
  - C:\\Users\\ASUS\\Desktop\\怪物素材\\2级怪物\\中文标注\\
  - C:\\Users\\ASUS\\Desktop\\怪物素材\\3级怪物\\中文标注\\
into public/sprites/monsters/<enemyId>/*.webp (128x128 RGBA lossless WebP), matching the exact
13-pose standard established by build_lv1_monster_sprites.py.

Every single monster's (swap_r0, swap_r1, atk_faces, hurt_faces, mode, crop) configuration was
visually inspected cell-by-cell against the annotated reference sheets.
"""
from __future__ import annotations

from collections import deque
from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np
from PIL import Image, ImageDraw

LV2_SRC_DIR = Path(r"C:\Users\ASUS\Desktop\怪物素材\2级怪物\中文标注")
LV3_SRC_DIR = Path(r"C:\Users\ASUS\Desktop\怪物素材\3级怪物\中文标注")
ROOT_DIR = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT_DIR / "public" / "sprites" / "monsters"
PREVIEW_DIR = ROOT_DIR / "scripts" / "_preview"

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


def ash_wisp_map() -> Dict[str, CellSpec]:
    """灰燼鬼火：r1c2 與 r1c3 均為向左飄動，右向以鏡像補齊。"""
    return {
        "idle_down": (0, 0, False),
        "idle_up": (0, 1, False),
        "idle_left": (0, 2, False),
        "idle_right": (0, 2, True),
        "walk_down": (1, 0, False),
        "walk_up": (1, 1, False),
        "walk_left": (1, 2, False),
        "walk_right": (1, 2, True),
        "attack_left": (2, 0, True),
        "attack_right": (2, 0, False),
        "hurt_left": (2, 1, True),
        "hurt_right": (2, 1, False),
        "down": (2, 2, False),
    }


# 100% visually verified per-monster configuration (46 Lv2 + 39 Lv3 = 85 monsters)
LV2_MONSTERS: Dict[str, dict] = {
    "artisan_ghost": {"map": std_map(swap_r0=True, swap_r1=False, atk_faces="R", hurt_faces="R")},
    "ash_hyena": {"map": std_map(swap_r0=True, swap_r1=False, atk_faces="R", hurt_faces="R")},
    "bandit": {"map": std_map(swap_r0=False, swap_r1=False, atk_faces="R", hurt_faces="R")},
    "brimstone_imp": {"map": std_map(swap_r0=True, swap_r1=True, atk_faces="R", hurt_faces="R"), "flying": True},
    "canal_ghost": {"map": std_map(swap_r0=False, swap_r1=False, atk_faces="R", hurt_faces="L"), "bg_tol": 22},
    "canopy_spider": {"map": std_map(swap_r0=True, swap_r1=True, atk_faces="R", hurt_faces="R")},
    "canyon_lizard": {"map": std_map(swap_r0=False, swap_r1=False, atk_faces="L", hurt_faces="L")},
    "censer_spirit": {"map": std_map(swap_r0=True, swap_r1=True, atk_faces="R", hurt_faces="R"), "mode": "glow"},
    "dancer_figurine": {"map": std_map(swap_r0=False, swap_r1=False, atk_faces="R", hurt_faces="R")},
    "drowned": {"map": std_map(swap_r0=True, swap_r1=True, atk_faces="R", hurt_faces="R")},
    "dune_jackal": {"map": std_map(swap_r0=False, swap_r1=False, atk_faces="R", hurt_faces="R")},
    "fallen_acolyte": {"map": std_map(swap_r0=True, swap_r1=True, atk_faces="R", hurt_faces="R")},
    "fishman_raider": {"map": std_map(swap_r0=True, swap_r1=True, atk_faces="R", hurt_faces="R")},
    "frost_bear": {"map": std_map(swap_r0=True, swap_r1=False, atk_faces="R", hurt_faces="R")},
    "glow_beetle": {"map": std_map(swap_r0=True, swap_r1=True, atk_faces="R", hurt_faces="L"), "flying": True, "bg_tol": 24},
    "glow_jelly": {"map": std_map(swap_r0=True, swap_r1=True, atk_faces="R", hurt_faces="L"), "flying": True, "mode": "glow"},
    "golden_scarab": {"map": std_map(swap_r0=False, swap_r1=False, atk_faces="R", hurt_faces="R"), "bg_tol": 26},
    "hill_harpy": {"map": std_map(swap_r0=True, swap_r1=True, atk_faces="R", hurt_faces="R"), "flying": True},
    "horse_bandit": {"map": std_map(swap_r0=False, swap_r1=False, atk_faces="L", hurt_faces="L")},
    "huang_pizi": {"map": std_map(swap_r0=True, swap_r1=False, atk_faces="R", hurt_faces="R")},
    "mist_sprite": {"map": std_map(swap_r0=True, swap_r1=True, atk_faces="R", hurt_faces="R")},
    "myconid": {"map": std_map(swap_r0=True, swap_r1=True, atk_faces="R", hurt_faces="R"), "clear_tl": (46, 36)},
    "oilpaper_umbrella": {"map": std_map(swap_r0=False, swap_r1=False, atk_faces="R", hurt_faces="R"), "flying": True},
    "outcast_hunter": {"map": std_map(swap_r0=True, swap_r1=True, atk_faces="R", hurt_faces="R")},
    "palace_maid_soul": {"map": std_map(swap_r0=False, swap_r1=False, atk_faces="R", hurt_faces="L"), "flying": True, "mode": "glow"},
    "peony_spirit": {"map": std_map(swap_r0=False, swap_r1=False, atk_faces="R", hurt_faces="R"), "mode": "peony"},
    "plains_boar": {"map": std_map(swap_r0=True, swap_r1=True, atk_faces="R", hurt_faces="R")},
    "porcelain_shard_spirit": {"map": std_map(swap_r0=False, swap_r1=False, atk_faces="R", hurt_faces="R"), "flying": True},
    "reef_crab": {"map": std_map(swap_r0=True, swap_r1=False, atk_faces="R", hurt_faces="R")},
    "salt_smuggler": {"map": std_map(swap_r0=False, swap_r1=False, atk_faces="R", hurt_faces="R")},
    "sand_scorpion": {"map": std_map(swap_r0=False, swap_r1=False, atk_faces="R", hurt_faces="R")},
    "sandstorm_spirit": {"map": std_map(swap_r0=False, swap_r1=False, atk_faces="R", hurt_faces="R"), "flying": True, "mode": "glow"},
    "sandworm_larva": {"map": std_map(swap_r0=True, swap_r1=False, atk_faces="R", hurt_faces="R")},
    "shade_bat": {"map": std_map(swap_r0=True, swap_r1=True, atk_faces="R", hurt_faces="L"), "flying": True, "bg_tol": 24},
    "skeleton": {"map": std_map(swap_r0=True, swap_r1=True, atk_faces="R", hurt_faces="R")},
    "skeleton_archer": {"map": std_map(swap_r0=True, swap_r1=True, atk_faces="R", hurt_faces="R")},
    "skull_crab": {"map": std_map(swap_r0=True, swap_r1=True, atk_faces="R", hurt_faces="R")},
    "smuggler": {"map": std_map(swap_r0=True, swap_r1=True, atk_faces="R", hurt_faces="R")},
    "snow_leopard": {"map": std_map(swap_r0=False, swap_r1=False, atk_faces="R", hurt_faces="R"), "crop_bot_ratio": 0.79, "inset": 14},
    "snow_wolf": {"map": std_map(swap_r0=False, swap_r1=False, atk_faces="R", hurt_faces="R")},
    "spring_sprite": {"map": std_map(swap_r0=True, swap_r1=True, atk_faces="R", hurt_faces="R"), "flying": True, "crop_top_r2": 28, "clear_tl": (72, 28)},
    "storm_gull": {"map": std_map(swap_r0=False, swap_r1=False, atk_faces="R", hurt_faces="R"), "flying": True},
    "terracotta_soldier": {"map": std_map(swap_r0=True, swap_r1=True, atk_faces="R", hurt_faces="R")},
    "thorn_hound": {"map": std_map(swap_r0=False, swap_r1=False, atk_faces="R", hurt_faces="R")},
    "thornvine": {"map": std_map(swap_r0=False, swap_r1=False, atk_faces="R", hurt_faces="R")},
    "white_deer_spirit": {"map": std_map(swap_r0=False, swap_r1=False, atk_faces="R", hurt_faces="R")},
}

LV3_MONSTERS: Dict[str, dict] = {
    "algae_lurker": {"map": std_map(swap_r0=False, swap_r1=False, atk_faces="R", hurt_faces="R"), "crop_bot_ratio": 0.85, "inset": 14},
    "ash_wisp": {"map": ash_wisp_map(), "flying": True, "mode": "glow"},
    "battlefield_crow_girl": {"map": std_map(swap_r0=True, swap_r1=False, atk_faces="R", hurt_faces="R")},
    "blast_sprite": {"map": std_map(swap_r0=False, swap_r1=False, atk_faces="R", hurt_faces="R"), "flying": True, "mode": "glow", "crop_bot_ratio": 0.83},
    "blood_bat": {"map": std_map(swap_r0=True, swap_r1=True, atk_faces="R", hurt_faces="R"), "flying": True},
    "bloodvine": {"map": std_map(swap_r0=False, swap_r1=False, atk_faces="R", hurt_faces="R")},
    "bone_picker": {"map": std_map(swap_r0=True, swap_r1=False, atk_faces="R", hurt_faces="R")},
    "bramble_knight": {"map": std_map(swap_r0=True, swap_r1=False, atk_faces="R", hurt_faces="R")},
    "carnivorous_pod": {"map": std_map(swap_r0=False, swap_r1=False, atk_faces="R", hurt_faces="R")},
    "carrion_crow": {"map": std_map(swap_r0=False, swap_r1=False, atk_faces="R", hurt_faces="R"), "flying": True},
    "creek_serpent": {"map": std_map(swap_r0=True, swap_r1=False, atk_faces="R", hurt_faces="R")},
    "deep_fishman": {"map": std_map(swap_r0=True, swap_r1=False, atk_faces="R", hurt_faces="R")},
    "dream_moth": {"map": std_map(swap_r0=False, swap_r1=True, atk_faces="R", hurt_faces="R"), "flying": True},
    "echo_bat": {"map": std_map(swap_r0=True, swap_r1=True, atk_faces="R", hurt_faces="R"), "flying": True},
    "echo_ghost": {"map": std_map(swap_r0=False, swap_r1=False, atk_faces="R", hurt_faces="R"), "flying": True, "mode": "checkerboard"},
    "ember_salamander": {"map": std_map(swap_r0=False, swap_r1=False, atk_faces="R", hurt_faces="R"), "crop_bot_ratio": 0.85},
    "fallen_elf_archer": {"map": std_map(swap_r0=True, swap_r1=False, atk_faces="R", hurt_faces="R")},
    "fallen_elf_blade": {"map": std_map(swap_r0=True, swap_r1=False, atk_faces="R", hurt_faces="R")},
    "foreman_ghost": {"map": std_map(swap_r0=True, swap_r1=False, atk_faces="R", hurt_faces="R"), "flying": True, "mode": "glow"},
    "grave_robber_chief": {"map": std_map(swap_r0=True, swap_r1=False, atk_faces="R", hurt_faces="R")},
    "ice_troll": {"map": std_map(swap_r0=True, swap_r1=False, atk_faces="R", hurt_faces="R")},
    "ice_weasel": {"map": std_map(swap_r0=False, swap_r1=False, atk_faces="R", hurt_faces="R"), "bg_tol": 34},
    "linen_guard": {"map": std_map(swap_r0=True, swap_r1=False, atk_faces="R", hurt_faces="R")},
    "mad_bellringer": {"map": std_map(swap_r0=True, swap_r1=False, atk_faces="R", hurt_faces="R")},
    "mine_gasbat": {"map": std_map(swap_r0=True, swap_r1=True, atk_faces="R", hurt_faces="L"), "flying": True},
    "quicksand_lurker": {"map": std_map(swap_r0=True, swap_r1=False, atk_faces="R", hurt_faces="R")},
    "rift_vulture": {"map": std_map(swap_r0=False, swap_r1=False, atk_faces="R", hurt_faces="R"), "flying": True},
    "rock_leech": {"map": std_map(swap_r0=False, swap_r1=False, atk_faces="R", hurt_faces="L")},
    "rock_spider": {"map": std_map(swap_r0=True, swap_r1=False, atk_faces="R", hurt_faces="R")},
    "saggar_crab": {"map": std_map(swap_r0=False, swap_r1=False, atk_faces="R", hurt_faces="R")},
    "salt_skeleton": {"map": std_map(swap_r0=True, swap_r1=False, atk_faces="R", hurt_faces="R")},
    "smuggler_boss": {"map": std_map(swap_r0=True, swap_r1=False, atk_faces="R", hurt_faces="R")},
    "snow_hare_swarm": {"map": std_map(swap_r0=False, swap_r1=False, atk_faces="R", hurt_faces="R")},
    "spore_beast": {"map": std_map(swap_r0=False, swap_r1=False, atk_faces="R", hurt_faces="R")},
    "spore_crawler": {"map": std_map(swap_r0=False, swap_r1=False, atk_faces="R", hurt_faces="R")},
    "stoneheart_spider": {"map": std_map(swap_r0=True, swap_r1=False, atk_faces="R", hurt_faces="R")},
    "storm_hawk": {"map": std_map(swap_r0=False, swap_r1=False, atk_faces="R", hurt_faces="R"), "flying": True},
    "terracotta_centurion": {"map": std_map(swap_r0=True, swap_r1=False, atk_faces="R", hurt_faces="R")},
    "wailing_sailor": {"map": std_map(swap_r0=False, swap_r1=False, atk_faces="R", hurt_faces="R"), "flying": True, "mode": "checkerboard"},
}


def get_grid_coords(w: int, h: int, eid: str, inset: int = 7) -> Tuple[List[Tuple[int, int]], List[Tuple[int, int]]]:
    if eid == "white_deer_spirit":
        raw_rows = [(41, 480), (523, 940), (983, 1453)]
    elif h == 1062:
        raw_rows = [(40, 339), (381, 679), (721, 1020)]
    elif h == 1063:
        raw_rows = [(40, 339), (381, 680), (722, 1021)]
    elif h == 1252:
        raw_rows = [(40, 402), (444, 806), (848, 1210)]
    elif h == 838:
        raw_rows = [(40, 264), (306, 530), (572, 796)]
    elif h == 1190:
        raw_rows = [(40, 379), (424, 764), (809, 1148)]
    else:
        rh = (h - 166) // 3
        raw_rows = [(40 + i * (rh + 42), 40 + i * (rh + 42) + rh) for i in range(3)]

    cw = w / 4.0
    if eid == "snow_leopard":
        col_xs = [(6, 274), (284, 508), (518, 763), (773, 1018)]
    else:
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


def remove_bg_checkerboard(rgb: np.ndarray) -> np.ndarray:
    """專為棋盤格背景（echo_ghost、wailing_sailor）設計的雙灰階棋盤背景泛洪去背。"""
    h, w, _ = rgb.shape
    f = rgb.astype(np.float32)
    border = np.concatenate([
        f[0:10, :, :].reshape(-1, 3),
        f[h - 10:h, :, :].reshape(-1, 3),
        f[:, 0:10, :].reshape(-1, 3),
        f[:, w - 10:w, :].reshape(-1, 3),
    ], axis=0)
    # 棋盤格由淺灰與深灰兩種中性灰組成（低飽和度），用中位數切分高／低兩群
    b_lum = border.mean(axis=1)
    med = np.median(b_lum)
    hi = border[b_lum >= med]
    lo = border[b_lum < med]
    c1 = np.median(hi, axis=0) if len(hi) else np.median(border, axis=0)
    c2 = np.median(lo, axis=0) if len(lo) else c1

    d1 = np.linalg.norm(f - c1[None, None, :], axis=2)
    d2 = np.linalg.norm(f - c2[None, None, :], axis=2)
    d_min = np.minimum(d1, d2)
    sat = f.max(axis=2) - f.min(axis=2)
    # 棋盤灰格低飽和且距離 c1 或 c2 很近
    bg_cand = (d_min <= 20.0) & (sat <= 18.0)

    visited = np.zeros((h, w), dtype=bool)
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if bg_cand[y, x] and not visited[y, x]:
                visited[y, x] = True
                q.append((y, x))
    for y in range(1, h - 1):
        for x in (0, w - 1):
            if bg_cand[y, x] and not visited[y, x]:
                visited[y, x] = True
                q.append((y, x))
    while q:
        y, x = q.popleft()
        for ny, nx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
            if 0 <= ny < h and 0 <= nx < w and not visited[ny, nx] and bg_cand[ny, nx]:
                visited[ny, nx] = True
                q.append((ny, nx))

    # 清除內部封閉棋盤格空洞
    hole_mask = (d_min <= 14.0) & (sat <= 14.0) & (~visited)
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
            if len(comp) >= 16:
                for cy, cx in comp:
                    visited[cy, cx] = True

    alpha = np.where(visited, 0, 255).astype(np.uint8)
    padded = np.pad(visited, 1, mode="constant", constant_values=True)
    touches = padded[:-2, 1:-1] | padded[2:, 1:-1] | padded[1:-1, :-2] | padded[1:-1, 2:]
    fringe = (~visited) & touches & (d_min < 34.0) & (sat <= 24.0)
    if fringe.any():
        alpha[fringe] = (np.clip((d_min[fringe] - 12.0) / 22.0, 0.0, 1.0) * 255.0).astype(np.uint8)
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


def remove_bg_peony(rgb: np.ndarray) -> np.ndarray:
    """專為牡丹花妖（暗紅黑霧背景＋粉白花仙本體）設計的乾淨摳圖，同時剔除孤立暗紅／純黑背景塊。"""
    h, w, _ = rgb.shape
    f = rgb.astype(np.float32)
    r, g, b = f[:, :, 0], f[:, :, 1], f[:, :, 2]
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    # 暗黑／暗紅背景區域泛洪去除（花妖本體亮度與粉白層次明顯更亮）
    bg_cand = (lum < 82.0) | ((r < 128.0) & (g < 80.0) & (b < 80.0))

    visited = np.zeros((h, w), dtype=bool)
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if bg_cand[y, x] and not visited[y, x]:
                visited[y, x] = True
                q.append((y, x))
    for y in range(1, h - 1):
        for x in (0, w - 1):
            if bg_cand[y, x] and not visited[y, x]:
                visited[y, x] = True
                q.append((y, x))
    while q:
        y, x = q.popleft()
        for ny, nx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
            if 0 <= ny < h and 0 <= nx < w and not visited[ny, nx] and bg_cand[ny, nx]:
                visited[ny, nx] = True
                q.append((ny, nx))

    # 清除與花妖主體分離的孤立暗色／血紅背景殘塊（保留最大主連通塊與鄰近亮粉花瓣）
    fg = ~visited
    seen = np.zeros((h, w), dtype=bool)
    comps = []
    ys, xs = np.where(fg)
    for sy, sx in zip(ys, xs):
        if seen[sy, sx]:
            continue
        comp = []
        cq = deque([(int(sy), int(sx))])
        seen[sy, sx] = True
        while cq:
            cy, cx = cq.popleft()
            comp.append((cy, cx))
            for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
                if 0 <= ny < h and 0 <= nx < w and not seen[ny, nx] and fg[ny, nx]:
                    seen[ny, nx] = True
                    cq.append((ny, nx))
        comps.append(comp)
    if comps:
        comps.sort(key=len, reverse=True)
        for comp in comps[1:]:
            arr_y = np.array([p[0] for p in comp])
            arr_x = np.array([p[1] for p in comp])
            mean_lum = float(lum[arr_y, arr_x].mean())
            mean_g = float(g[arr_y, arr_x].mean())
            # 過濾掉與主體分離的純黑塊或暗紅霧塊
            if mean_lum < 125.0 or mean_g < 75.0 or len(comp) < 25:
                visited[arr_y, arr_x] = True

    alpha = np.where(visited, 0, 255).astype(np.uint8)
    padded = np.pad(visited, 2, mode="constant", constant_values=True)
    near_bg = np.zeros((h, w), dtype=bool)
    for dy in (-2, -1, 0, 1, 2):
        for dx in (-2, -1, 0, 1, 2):
            near_bg |= padded[2 + dy:2 + dy + h, 2 + dx:2 + dx + w]
    fringe = (~visited) & near_bg & (lum < 128.0)
    if fringe.any():
        alpha[fringe] = (np.clip((lum[fringe] - 72.0) / 56.0, 0.0, 1.0) * 255.0).astype(np.uint8)
    return np.dstack([rgb, alpha])


def drop_tiny_specks(rgba: np.ndarray, min_area: int = 4) -> np.ndarray:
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

    # 若原圖格內左上角有編號字樣（如 myconid 的 1c) 3a)），以格內背景色覆蓋清除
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
    elif mode == "checkerboard":
        rgba = remove_bg_checkerboard(cell)
    elif mode == "peony":
        rgba = remove_bg_peony(cell)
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


def build_level(level: int, src_dir: Path, monsters: Dict[str, dict]) -> List[Tuple[str, Dict[str, Image.Image]]]:
    by_id = {p.stem.split("_", 1)[1]: p for p in src_dir.iterdir() if p.is_file() and "_" in p.stem}
    audit_rows: List[Tuple[str, Dict[str, Image.Image]]] = []

    for eid in sorted(monsters.keys()):
        cfg = monsters[eid]
        if eid not in by_id:
            raise FileNotFoundError(f"Missing Lv{level} sheet for {eid} in {src_dir}")
        sheet = np.array(Image.open(by_id[eid]).convert("RGB"))
        h, w, _ = sheet.shape
        inset = int(cfg.get("inset", 7))
        col_xs, row_ys = get_grid_coords(w, h, eid, inset=inset)
        pose_map: Dict[str, CellSpec] = cfg["map"]
        flying = bool(cfg.get("flying", False))

        raw_poses: Dict[str, np.ndarray] = {}
        ref_dims: List[Tuple[int, int]] = []
        for pose_name, (r, c, flip_x) in pose_map.items():
            rgba = extract_cell(sheet, col_xs, row_ys, r, c, flip_x, cfg)
            raw_poses[pose_name] = rgba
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
        saved_imgs: Dict[str, Image.Image] = {}
        for pose_name, rgba in raw_poses.items():
            img = normalize_frame(rgba, shared_scale, flying=flying, is_down=(pose_name == "down"))
            img.save(monster_out / f"{pose_name}.webp", format="WEBP", lossless=True, quality=100, method=4)
            saved_imgs[pose_name] = img

        audit_rows.append((eid, saved_imgs))
        print(f"[L{level} OK] {eid:24s} -> 13 webp (scale={shared_scale:.3f}, ref={max_ref_w}x{max_ref_h})")

    return audit_rows


def render_audit_pages(prefix: str, audit_rows: List[Tuple[str, Dict[str, Image.Image]]], per_page: int = 12) -> None:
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
    label_w = 175
    hdr_h = 30

    chk = np.zeros((cell_s, cell_s, 4), dtype=np.uint8)
    for by in range(0, cell_s, 16):
        for bx in range(0, cell_s, 16):
            c_val = 62 if ((bx // 16 + by // 16) % 2 == 0) else 46
            chk[by:by + 16, bx:bx + 16] = (c_val, c_val + 2, c_val + 6, 255)
    chk_im = Image.fromarray(chk, mode="RGBA")

    out_audit_dir = PREVIEW_DIR / "lv23_audit"
    out_audit_dir.mkdir(parents=True, exist_ok=True)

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
            draw.text((8, ry + 52), eid, fill=(240, 235, 210, 255))
            for ci, (pose_key, _) in enumerate(audit_cols):
                cx = label_w + ci * cell_s
                sheet_im.paste(chk_im, (cx, ry))
                sheet_im.alpha_composite(imgs[pose_key], (cx, ry))
                draw.rectangle([cx, ry, cx + cell_s - 1, ry + cell_s - 1], outline=(80, 85, 96, 255))

        out_p = out_audit_dir / f"{prefix}_audit_{pi + 1}.png"
        sheet_im.convert("RGB").save(out_p)
        print(f"[AUDIT] Wrote {out_p} ({len(chunk)} monsters)")


def build_all() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    PREVIEW_DIR.mkdir(parents=True, exist_ok=True)
    lv2_rows = build_level(2, LV2_SRC_DIR, LV2_MONSTERS)
    lv3_rows = build_level(3, LV3_SRC_DIR, LV3_MONSTERS)
    render_audit_pages("lv2", lv2_rows, per_page=12)
    render_audit_pages("lv3", lv3_rows, per_page=13)
    total = len(lv2_rows) + len(lv3_rows)
    print(f"Done! Generated {total} Lv2/Lv3 monsters x 13 frames = {total * 13} WebP assets.")


if __name__ == "__main__":
    build_all()

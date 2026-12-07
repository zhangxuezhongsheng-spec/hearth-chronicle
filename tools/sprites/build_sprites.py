#!/usr/bin/env python3
"""
通用角色像素设定表自动切图与资源池清单构建脚本（tools/sprites/build_sprites.py）

功能：
1. 扫描 C:\\Users\\ASUS\\Desktop\\埃隆迪亚大陆\\_sprite_sheets_raw\\*.{jpg,jpeg,png,webp}
2. 自动定位每张 1:1 设定表中的四大区域（左上大立绘、右上正/侧/背三视图、中排4动作、底排5表情）
3. 外部 Flood-Fill 去白底 + 脚底灰影清理 + 温和去白边 + 保留特效/光晕像素 + 保护白色衣物内部
4. 统一输出 21 帧 128×128（表情 96×96）无损透明 WebP 到 source/public/sprites/chars/<spriteId>/
5. 自动更新 source/src/data/spritePoolManifest.json 供前端实时加载
6. 输出每套角色的 21 帧质检拼图到 _previews/sprite_checks/<spriteId>_check.png

用法：
  python tools/sprites/build_sprites.py              # 增量构建新增或变更的设定表
  python tools/sprites/build_sprites.py --force      # 强制重建全部
  python tools/sprites/build_sprites.py fighter_m    # 仅重建指定 ID
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

SOURCE_DIR = Path(__file__).resolve().parents[2]
ROOT_DIR = SOURCE_DIR.parent
RAW_DIR = ROOT_DIR / "_sprite_sheets_raw"
OUT_ROOT = SOURCE_DIR / "public" / "sprites" / "chars"
MANIFEST_PATH = SOURCE_DIR / "src" / "data" / "spritePoolManifest.json"
CHECK_DIR = ROOT_DIR / "_previews" / "sprite_checks"

CANVAS = 128
FOOT_Y = 116
EMOTE_SIZE = 96

ALL_POSES = [
    "idle_down", "idle_up", "idle_left", "idle_right",
    "walk_down", "walk_up", "walk_left", "walk_right",
    "battle_right", "battle_left",
    "attack_right", "attack_left",
    "defend_right", "defend_left",
    "hurt_right", "hurt_left",
    "emote_normal", "emote_happy", "emote_surprise", "emote_sleep", "emote_sweat",
]

# 部分設定表左上大立繪原圖面朝左側，切出 battle_right 時需水平翻轉以與其餘動作朝向一致
FLIP_HERO_TO_RIGHT = {"cleric_m", "wizard_m", "wizard_f", "druid_f"}


def _rgb_metrics(arr: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    mx = arr.max(axis=2)
    mn = arr.min(axis=2)
    lum = arr.mean(axis=2)
    sat = np.where(mx > 1e-3, (mx - mn) / np.maximum(mx, 1.0), 0.0)
    return lum, sat


def _find_1d_segments(mask_1d: np.ndarray, min_gap: int = 8, min_len: int = 16) -> list[tuple[int, int]]:
    """从 1D 布尔投影中合并相近区间并返回 (start, end) 列表。"""
    n = len(mask_1d)
    segs: list[tuple[int, int]] = []
    in_seg = False
    s = 0
    for i in range(n):
        if mask_1d[i] and not in_seg:
            s = i
            in_seg = True
        elif not mask_1d[i] and in_seg:
            segs.append((s, i))
            in_seg = False
    if in_seg:
        segs.append((s, n))

    # 合并小于 min_gap 的微小断裂
    merged: list[tuple[int, int]] = []
    for a, b in segs:
        if merged and a - merged[-1][1] <= min_gap:
            merged[-1] = (merged[-1][0], b)
        else:
            merged.append((a, b))
    return [(a, b) for a, b in merged if (b - a) >= min_len]


def _split_into_k_slots(
    non_bg: np.ndarray,
    y0: int,
    y1: int,
    x0: int,
    x1: int,
    k: int,
    pad: int = 10,
) -> list[tuple[int, int, int, int]]:
    """在指定带状区域内，沿 X 投影稳健切出 k 个角色框。"""
    H, W = non_bg.shape
    sub = non_bg[y0:y1, x0:x1]
    col_counts = sub.sum(axis=0)
    # 过滤掉极细噪点
    col_mask = col_counts >= max(2, int((y1 - y0) * 0.015))
    segs = _find_1d_segments(col_mask, min_gap=max(6, int(W * 0.008)), min_len=max(20, int(W * 0.03)))

    # 如果检测到正好 k 个块，直接用它们的边界！
    if len(segs) == k:
        boxes = []
        for sx, ex in segs:
            bx0 = max(0, x0 + sx - pad)
            bx1 = min(W, x0 + ex + pad)
            boxes.append((bx0, y0, bx1, y1))
        return boxes

    # 如果超过 k 个（例如特效/尘埃和主体分离了），按最近邻合并直到剩 k 个
    while len(segs) > k:
        # 找间距最小的一对相邻区间合并
        best_i = min(range(len(segs) - 1), key=lambda i: segs[i + 1][0] - segs[i][1])
        segs[best_i] = (segs[best_i][0], segs[best_i + 1][1])
        segs.pop(best_i + 1)

    if len(segs) == k:
        # 检验是否异常不均匀（某个块超过平均宽度的 2.1 倍说明合并错了）
        widths = [b - a for a, b in segs]
        if max(widths) <= max(1, sum(widths) / k) * 2.1:
            return [(max(0, x0 + sx - pad), y0, min(W, x0 + ex + pad), y1) for sx, ex in segs]

    # 兜底：基于实际内容总范围做谷值切分（在等分点附近找像素数最少的列作为切缝）
    nz = np.where(col_mask)[0]
    if len(nz) > 0:
        span_l, span_r = int(nz[0]), int(nz[-1]) + 1
    else:
        span_l, span_r = 0, x1 - x0

    cuts = [span_l]
    step = (span_r - span_l) / k
    search_r = max(8, int(step * 0.22))
    for i in range(1, k):
        approx = int(round(span_l + i * step))
        lo = max(cuts[-1] + 10, approx - search_r)
        hi = min(span_r - 10, approx + search_r)
        if lo < hi:
            best = lo + int(np.argmin(col_counts[lo:hi]))
        else:
            best = approx
        cuts.append(best)
    cuts.append(span_r)

    boxes = []
    for i in range(k):
        bx0 = max(0, x0 + cuts[i] - 4)
        bx1 = min(W, x0 + cuts[i + 1] + 4)
        boxes.append((bx0, y0, bx1, y1))
    return boxes


def detect_layout_boxes(img: Image.Image) -> dict[str, tuple[int, int, int, int]]:
    """自动识别 1:1 像素设定表的分隔横条与四大内容区，输出所有子图裁切框。"""
    arr = np.asarray(img.convert("RGB"), dtype=np.float32)
    H, W, _ = arr.shape
    lum, sat = _rgb_metrics(arr)
    non_bg = ~((lum > 236.0) & (sat < 0.08))

    # 1. 检测横向装饰分隔条（用于精准切分上/中/下三行）
    # 顶部右半区横条：y in [3%, 16%]，右半区 x in [44%, 96%] 覆盖率 > 65%
    right_cov = non_bg[:, int(W * 0.45):int(W * 0.95)].mean(axis=1)
    full_cov = non_bg[:, int(W * 0.08):int(W * 0.92)].mean(axis=1)

    def find_bar_y(cov: np.ndarray, y_lo: float, y_hi: float, thresh: float, default_ratio: float) -> tuple[int, int]:
        a, b = int(H * y_lo), int(H * y_hi)
        hits = np.where(cov[a:b] > thresh)[0]
        if len(hits) > 0:
            # 取最连续的一段
            segs = _find_1d_segments(cov[a:b] > thresh, min_gap=4, min_len=2)
            if segs:
                s, e = max(segs, key=lambda t: cov[a + t[0]:a + t[1]].max())
                return a + s, a + e
            return a + int(hits[0]), a + int(hits[-1]) + 1
        c = int(H * default_ratio)
        return c - 10, c + 10

    bar_top = find_bar_y(right_cov, 0.03, 0.16, 0.55, 0.10)
    bar_mid = find_bar_y(right_cov, 0.32, 0.48, 0.55, 0.40)
    bar_bot = find_bar_y(full_cov, 0.72, 0.84, 0.55, 0.785)

    # 2. 右上三视图区域（严格位于 bar_top 下缘与 bar_mid 上缘之间，右半区）
    turn_y0 = min(H - 1, bar_top[1] + 6)
    turn_y1 = max(turn_y0 + 20, bar_mid[0] - 6)
    turn_x0 = int(W * 0.43)
    turn_x1 = int(W * 0.99)
    turn_boxes = _split_into_k_slots(non_bg, turn_y0, turn_y1, turn_x0, turn_x1, 3, pad=10)

    # 3. 精准寻找左上大立绘与中排动作之间的全宽空白缝隙
    # 左上大立绘底部在 y ~ 48%..55%，中排小人头顶在 y ~ 53%..60%
    gap_lo = max(bar_mid[1] + 4, int(H * 0.48))
    gap_hi = int(H * 0.60)
    # 同时看左半区（避开大立绘脚底阴影）和全宽的每行非白像素数
    row_sums = non_bg[gap_lo:gap_hi, int(W * 0.04):int(W * 0.96)].sum(axis=1)
    # 找最少像素的行区间中点（纯白缝隙）
    min_val = int(row_sums.min()) if len(row_sums) > 0 else 0
    near_min = np.where(row_sums <= min_val + 8)[0]
    if len(near_min) > 0:
        # 取最靠下的一段空白缝的中心，保证不切到大立绘脚底
        segs_gap = _find_1d_segments(row_sums <= min_val + 8, min_gap=2, min_len=2)
        if segs_gap:
            g_s, g_e = segs_gap[-1]
            split_y = gap_lo + (g_s + g_e) // 2
        else:
            split_y = gap_lo + int(near_min[len(near_min) // 2])
    else:
        split_y = int(H * 0.545)

    hero_box = (int(W * 0.02), int(H * 0.04), int(W * 0.435), split_y)

    # 4. 中排 4 个动作框（全宽，严格在 split_y..bar_bot 上方）
    mid_y0 = split_y + 2
    mid_y1 = max(mid_y0 + 40, bar_bot[0] - 6)
    act_boxes = _split_into_k_slots(non_bg, mid_y0, mid_y1, int(W * 0.02), int(W * 0.98), 4, pad=12)

    # 5. 底排 5 个表情框（严格在 bar_bot 下方，小边距避免长发/马尾串入相邻槽位）
    emo_y0 = min(H - 1, bar_bot[1] + 6)
    emo_y1 = int(H * 0.99)
    emo_boxes = _split_into_k_slots(non_bg, emo_y0, emo_y1, int(W * 0.05), int(W * 0.95), 5, pad=2)

    return {
        "hero": hero_box,
        "idle_down": turn_boxes[0],
        "idle_left": turn_boxes[1],
        "idle_up": turn_boxes[2],
        "ready_right": act_boxes[0],
        "walk_right": act_boxes[1],
        "attack_right": act_boxes[2],
        "defend_right": act_boxes[3],
        "emote_normal": emo_boxes[0],
        "emote_happy": emo_boxes[1],
        "emote_surprise": emo_boxes[2],
        "emote_sleep": emo_boxes[3],
        "emote_sweat": emo_boxes[4],
    }


def extract_clean_sprite(
    img: Image.Image,
    box: tuple[int, int, int, int],
    *,
    remove_shadow_bottom: int = 24,
    keep_soft_effects: bool = False,
) -> Image.Image:
    """外部 BFS 去白底 + 脚底柔和阴影剔除 + 温和去毛边，保护纯白衣物内部。"""
    sub = img.crop(box).convert("RGB")
    arr = np.asarray(sub, dtype=np.float32)
    h, w, _ = arr.shape
    lum, sat = _rgb_metrics(arr)

    # 背景候选：高亮低饱和纯白/近白区域
    bg_lum = 210.0 if keep_soft_effects else 196.0
    bg_sat = 0.10 if keep_soft_effects else 0.12
    bg_cand = (lum > bg_lum) & (sat < bg_sat)

    # 底部阴影带（仅从底部外部可达时才清，避免伤及鞋底）
    if remove_shadow_bottom > 0:
        sh_y = max(0, h - remove_shadow_bottom)
        soft_shadow = (lum > 112.0) & (sat < 0.15)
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

    # 清除封闭纯白背景洞（例如弓弦与弓臂之间、披风与腿之间），绝不伤及暖米白衣物/头巾
    pure_white_hole = (
        (alpha > 0)
        & (arr[:, :, 0] > 243.0)
        & (arr[:, :, 1] > 243.0)
        & (arr[:, :, 2] > 243.0)
        & (sat < 0.025)
    )
    vis_hole = np.zeros((h, w), dtype=bool)
    for y in range(h):
        for x in range(w):
            if pure_white_hole[y, x] and not vis_hole[y, x]:
                comp = [(y, x)]
                vis_hole[y, x] = True
                qh = deque([(y, x)])
                while qh:
                    cy, cx = qh.popleft()
                    for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
                        if 0 <= ny < h and 0 <= nx < w and pure_white_hole[ny, nx] and not vis_hole[ny, nx]:
                            vis_hole[ny, nx] = True
                            comp.append((ny, nx))
                            qh.append((ny, nx))
                if len(comp) >= 16:
                    for cy, cx in comp:
                        alpha[cy, cx] = 0

    # 温和去白边毛刺（2-3 遍仅针对紧邻透明背景的浅灰白杂边）
    passes = 3
    fringe_lum = 192.0 if keep_soft_effects else 166.0
    fringe_sat = 0.11 if keep_soft_effects else 0.14
    for _ in range(passes):
        pad = np.pad(alpha == 0, 1, mode="constant", constant_values=True)
        near_bg = pad[:-2, 1:-1] | pad[2:, 1:-1] | pad[1:-1, :-2] | pad[1:-1, 2:]
        fringe = (alpha > 0) & near_bg & (lum > fringe_lum) & (sat < fringe_sat)
        alpha[fringe] = 0

    rgba = np.dstack([arr.astype(np.uint8), alpha])
    im = Image.fromarray(rgba, mode="RGBA")
    bbox = im.getbbox()
    return im.crop(bbox) if bbox else im


def trim_feet_shadow(im: Image.Image) -> Image.Image:
    """精准剥离角色脚底自带的灰色椭圆地面影，保留深棕描边和靴子。"""
    arr = np.asarray(im, dtype=np.float32).copy()
    h, w, _ = arr.shape
    if h < 16 or w < 16:
        return im
    alpha = arr[:, :, 3]
    rgb = arr[:, :, :3]
    lum, sat = _rgb_metrics(rgb)

    scan_start = int(h * 0.78)
    for y in range(h - 1, scan_start - 1, -1):
        row_a = alpha[y] > 0
        if not np.any(row_a):
            continue
        # 靴子/深棕描边：高饱和或很深(lum < 68)
        is_shoe_or_outline = row_a & ((sat > 0.16) | (lum < 68.0))
        if np.sum(is_shoe_or_outline) < 6:
            alpha[y, :] = 0
        else:
            xs = np.where(is_shoe_or_outline)[0]
            x_lo, x_hi = max(0, int(xs.min()) - 2), min(w - 1, int(xs.max()) + 2)
            for x in range(w):
                if (x < x_lo or x > x_hi) and alpha[y, x] > 0 and sat[y, x] < 0.16 and lum[y, x] > 64.0:
                    alpha[y, x] = 0
            if y < h - 10 and np.sum(is_shoe_or_outline) > 14:
                break

    arr[:, :, 3] = alpha
    out = Image.fromarray(arr.astype(np.uint8), mode="RGBA")
    bbox = out.getbbox()
    return out.crop(bbox) if bbox else out


def filter_components(
    im: Image.Image,
    *,
    min_area: int = 40,
    keep_only_main: bool = False,
    drop_top_left_sparkles: bool = False,
    drop_side_edge_slivers: bool = False,
) -> Image.Image:
    """按连通分量过滤杂点；大立绘可选自动移除左上角 3 条浮空闪光线。"""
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
        drop = False
        if len(comp) < min_area:
            drop = True
        elif keep_only_main and comp is not largest and len(comp) < len(largest) * 0.12:
            drop = True
        elif drop_side_edge_slivers and comp is not largest:
            xs = [p[1] for p in comp]
            ys = [p[0] for p in comp]
            l_xs = [p[1] for p in largest]
            l_min_x, l_max_x = min(l_xs), max(l_xs)
            # 表情特效（光纹/感叹号/Zz/汗滴）都在头像上方或右侧；左侧孤立小块一定是隔壁表情的串边残丝
            if len(comp) < 160 and (max(xs) < l_min_x - 3 or min(xs) > l_max_x + 28 or max(xs) <= 8):
                drop = True
        elif drop_top_left_sparkles and comp is not largest:
            ys = [p[0] for p in comp]
            xs = [p[1] for p in comp]
            cy = sum(ys) / len(ys)
            cx = sum(xs) / len(xs)
            # 左上角孤立小光条：面积小于主体的 8% 且质心位于左上象限
            if len(comp) < len(largest) * 0.08 and cy < h * 0.36 and cx < w * 0.36:
                drop = True
        if drop:
            for cy, cx in comp:
                arr[cy, cx, 3] = 0

    out = Image.fromarray(arr, mode="RGBA")
    bbox = out.getbbox()
    return out.crop(bbox) if bbox else out


def place_on_canvas(
    sprite: Image.Image,
    target_h: int,
    *,
    add_shadow: bool = True,
    x_offset: int = 0,
) -> Image.Image:
    """等比缩放至 target_h，底部脚底对齐 FOOT_Y，并合成柔和脚底影。"""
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
        sw = min(int(new_w * 0.60), 66)
        sx0 = CANVAS // 2 - sw // 2 + x_offset
        d.ellipse([sx0, FOOT_Y - 7, sx0 + sw, FOOT_Y + 5], fill=(28, 20, 16, 92))
        canvas.alpha_composite(sh)

    px = (CANVAS - new_w) // 2 + x_offset
    py = FOOT_Y - new_h
    canvas.alpha_composite(resized, (px, py))
    return canvas


def make_step_bob_frame(base_canvas: Image.Image, tilt_deg: float = 3.2, dy: int = -4) -> Image.Image:
    rot = base_canvas.rotate(
        tilt_deg, resample=Image.Resampling.NEAREST, expand=False, center=(CANVAS // 2, FOOT_Y - 12)
    )
    out = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))
    out.alpha_composite(rot, (0, dy))
    return out


def make_hurt_frame(ready_canvas: Image.Image) -> Image.Image:
    tilted = ready_canvas.rotate(
        10, resample=Image.Resampling.NEAREST, expand=False, center=(CANVAS // 2, FOOT_Y)
    )
    arr = np.asarray(tilted, dtype=np.float32)
    mask = arr[:, :, 3] > 20
    arr[mask, 0] = np.clip(arr[mask, 0] * 1.24 + 30, 0, 255)
    arr[mask, 1] = np.clip(arr[mask, 1] * 0.84, 0, 255)
    arr[mask, 2] = np.clip(arr[mask, 2] * 0.84, 0, 255)
    out = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))
    out.alpha_composite(Image.fromarray(arr.astype(np.uint8), mode="RGBA"), (-5, -2))

    # 像素汗珠点缀
    drop = Image.new("RGBA", (32, 32), (0, 0, 0, 0))
    d = ImageDraw.Draw(drop)
    for x, y in [(24, 5), (23, 6), (25, 6), (22, 7), (26, 7), (22, 8), (26, 8), (23, 9), (24, 9), (25, 9)]:
        d.point((x, y), fill=(68, 56, 52, 255))
    for x, y in [(24, 6), (23, 7), (24, 7), (25, 7), (23, 8), (24, 8), (25, 8)]:
        d.point((x, y), fill=(196, 224, 246, 255))
    d.point((23, 7), fill=(255, 255, 255, 255))
    out.alpha_composite(drop.resize((CANVAS, CANVAS), Image.Resampling.NEAREST))
    return out


def build_one(raw_path: Path, *, force: bool = False) -> bool:
    sprite_id = raw_path.stem.lower()
    out_dir = OUT_ROOT / sprite_id
    marker = out_dir / "emote_sweat.webp"
    if not force and marker.exists() and marker.stat().st_mtime >= raw_path.stat().st_mtime:
        return False

    out_dir.mkdir(parents=True, exist_ok=True)
    img = Image.open(raw_path).convert("RGB")
    boxes = detect_layout_boxes(img)

    # 1. 左上大立繪 -> battle_right / battle_left（統一確保 battle_right 嚴格面朝右側）
    hero_raw = extract_clean_sprite(img, boxes["hero"], remove_shadow_bottom=34)
    hero_raw = filter_components(trim_feet_shadow(hero_raw), min_area=90, drop_top_left_sparkles=True)
    if sprite_id in FLIP_HERO_TO_RIGHT:
        hero_raw = hero_raw.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    battle_right = place_on_canvas(hero_raw, 102)
    battle_left = battle_right.transpose(Image.Transpose.FLIP_LEFT_RIGHT)

    # 2. 右上三视图 -> idle_down / idle_left / idle_right / idle_up
    idle_down_raw = filter_components(
        trim_feet_shadow(extract_clean_sprite(img, boxes["idle_down"], remove_shadow_bottom=24)),
        min_area=60, keep_only_main=True,
    )
    idle_left_raw = filter_components(
        trim_feet_shadow(extract_clean_sprite(img, boxes["idle_left"], remove_shadow_bottom=24)),
        min_area=60, keep_only_main=True,
    )
    idle_up_raw = filter_components(
        trim_feet_shadow(extract_clean_sprite(img, boxes["idle_up"], remove_shadow_bottom=24)),
        min_area=60, keep_only_main=True,
    )
    idle_down = place_on_canvas(idle_down_raw, 96)
    idle_left = place_on_canvas(idle_left_raw, 96)
    idle_right = idle_left.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    idle_up = place_on_canvas(idle_up_raw, 96)

    # 3. 中排 4 动作 -> ready / walk / attack / defend（完整保留原图特效如剑弧、弓箭、风叶、圣光盾！）
    ready_r_raw = filter_components(
        trim_feet_shadow(extract_clean_sprite(img, boxes["ready_right"], remove_shadow_bottom=24)),
        min_area=40, keep_only_main=True,
    )
    walk_r_raw = filter_components(
        trim_feet_shadow(extract_clean_sprite(img, boxes["walk_right"], remove_shadow_bottom=24, keep_soft_effects=True)),
        min_area=18,
    )
    attack_r_raw = filter_components(
        trim_feet_shadow(extract_clean_sprite(img, boxes["attack_right"], remove_shadow_bottom=24, keep_soft_effects=True)),
        min_area=18,
    )
    defend_r_raw = filter_components(
        trim_feet_shadow(extract_clean_sprite(img, boxes["defend_right"], remove_shadow_bottom=24, keep_soft_effects=True)),
        min_area=18,
    )

    ready_right = place_on_canvas(ready_r_raw, 96)
    walk_right = place_on_canvas(walk_r_raw, 96)
    walk_left = walk_right.transpose(Image.Transpose.FLIP_LEFT_RIGHT)

    attack_right = place_on_canvas(attack_r_raw, 96)
    attack_left = attack_right.transpose(Image.Transpose.FLIP_LEFT_RIGHT)

    defend_right = place_on_canvas(defend_r_raw, 96)
    defend_left = defend_right.transpose(Image.Transpose.FLIP_LEFT_RIGHT)

    walk_down = make_step_bob_frame(idle_down, tilt_deg=-3.5, dy=-4)
    walk_up = make_step_bob_frame(idle_up, tilt_deg=3.5, dy=-4)

    hurt_right = make_hurt_frame(ready_right)
    hurt_left = hurt_right.transpose(Image.Transpose.FLIP_LEFT_RIGHT)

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
        frame.save(out_dir / f"{name}.webp", "WEBP", lossless=True, quality=100)

    # 4. 底排 5 表情头像
    emote_imgs: dict[str, Image.Image] = {}
    for emo_key in ["emote_normal", "emote_happy", "emote_surprise", "emote_sleep", "emote_sweat"]:
        em = filter_components(
            extract_clean_sprite(img, boxes[emo_key], remove_shadow_bottom=0, keep_soft_effects=True),
            min_area=14,
            drop_side_edge_slivers=True,
        )
        em_canvas = Image.new("RGBA", (EMOTE_SIZE, EMOTE_SIZE), (0, 0, 0, 0))
        scale = min(84 / max(1, em.width), 84 / max(1, em.height))
        nw, nh = max(1, int(round(em.width * scale))), max(1, int(round(em.height * scale)))
        em_r = em.resize((nw, nh), Image.Resampling.NEAREST)
        em_canvas.alpha_composite(em_r, ((EMOTE_SIZE - nw) // 2, (EMOTE_SIZE - nh) // 2))
        em_canvas.save(out_dir / f"{emo_key}.webp", "WEBP", lossless=True, quality=100)
        emote_imgs[emo_key] = em_canvas

    # 5. 生成质检拼图
    CHECK_DIR.mkdir(parents=True, exist_ok=True)
    all_items = list(poses.items()) + list(emote_imgs.items())
    cols = 7
    rows = (len(all_items) + cols - 1) // cols
    cw, ch = 148, 162
    sheet = Image.new("RGBA", (cols * cw + 20, rows * ch + 20), (36, 30, 26, 255))
    draw = ImageDraw.Draw(sheet)
    for i, (name, im) in enumerate(all_items):
        r, c = divmod(i, cols)
        ox, oy = 10 + c * cw, 10 + r * ch
        draw.rectangle([ox + 4, oy + 22, ox + cw - 4, oy + 90], fill=(104, 92, 76, 255))
        draw.rectangle([ox + 4, oy + 90, ox + cw - 4, oy + ch - 4], fill=(82, 126, 74, 255))
        draw.rectangle([ox + 4, oy + 22, ox + cw - 4, oy + ch - 4], outline=(180, 152, 104, 255), width=1)
        draw.text((ox + 8, oy + 5), f"{sprite_id}:{name}", fill=(244, 224, 184, 255))
        px = ox + (cw - im.width) // 2
        py = oy + 22 + (ch - 26 - im.height) // 2
        sheet.alpha_composite(im.convert("RGBA"), (px, py))
    sheet.convert("RGB").save(CHECK_DIR / f"{sprite_id}_check.png")
    print(f"[OK] {sprite_id}: 21 sprites -> {out_dir}")
    return True


def write_manifest() -> None:
    OUT_ROOT.mkdir(parents=True, exist_ok=True)
    ids: list[str] = []
    extras: dict[str, list[str]] = {}
    base_set = set(ALL_POSES)
    for d in sorted(OUT_ROOT.iterdir()):
        if d.is_dir() and all((d / f"{p}.webp").exists() for p in ALL_POSES):
            ids.append(d.name)
            ex = sorted(p.stem for p in d.glob("*.webp") if p.stem not in base_set)
            if ex:
                extras[d.name] = ex

    MANIFEST_PATH.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "version": 1,
        "poses": ALL_POSES,
        "sprites": ids,
        "extras": extras,
    }
    MANIFEST_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"[MANIFEST] {len(ids)} complete sprite sets -> {MANIFEST_PATH}")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("ids", nargs="*", help="Optional specific sprite IDs to rebuild")
    ap.add_argument("--force", action="store_true", help="Force rebuild even if up to date")
    args = ap.parse_args()

    RAW_DIR.mkdir(parents=True, exist_ok=True)
    exts = {".jpg", ".jpeg", ".png", ".webp"}
    files = sorted(p for p in RAW_DIR.iterdir() if p.is_file() and p.suffix.lower() in exts)
    if args.ids:
        want = {x.lower() for x in args.ids}
        files = [p for p in files if p.stem.lower() in want]

    rebuilt = 0
    for p in files:
        if build_one(p, force=args.force or bool(args.ids)):
            rebuilt += 1

    write_manifest()
    print(f"Done. Rebuilt {rebuilt} / {len(files)} sheet(s).")


if __name__ == "__main__":
    main()

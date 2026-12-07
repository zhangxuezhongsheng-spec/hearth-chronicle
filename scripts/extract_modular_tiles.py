"""
全大陆 2D 俯视角模块化像素素材库提取与抠图管线。
- 将用户提供的 6 张建筑拼贴方块集 + 2 张同风格补生成素材图，按地域风格（medieval / snow / elf / desert）
  全量切分为独立透明底 PNG/WebP 散件，写入 public/sprites/modular/ 并生成 manifest.json。
- 核心抠图算法：外边缘 BFS 洪水填充（遇像素深色描边即停），100% 保留建筑内部白墙、雪顶、暖灯与石雕。
"""
import json
import os
from collections import deque
import numpy as np
from PIL import Image

MEDIA = r'C:\Users\ASUS\.dsh\agy-link\media'
ATT_ROOT = os.path.expandvars(r'%USERPROFILE%\.dsh\attachments\v1\objects')
OUT_ROOT = os.path.join('public', 'sprites', 'modular')

SHEETS = {
    'medieval_base': os.path.join(MEDIA, 'session-199076cf-e2cc-4757-8364-b3ecbade0e2c-sha256_d5390453ee998ea2874ff0d361c597196-k5wrhi.png'),
    'medieval_ext':  os.path.join(MEDIA, 'session-199076cf-e2cc-4757-8364-b3ecbade0e2c-sha256_39aaaaad5ae37408dd6a964795205bfd4-iwjvuh.png'),
    'snow_ext':      os.path.join(MEDIA, 'session-199076cf-e2cc-4757-8364-b3ecbade0e2c-sha256_150abc392219cce033b09ce88990b998e-1m691g4.png'),
    'snow_sheet':    os.path.join(MEDIA, 'session-199076cf-e2cc-4757-8364-b3ecbade0e2c-sha256_f79cf4119bb901e7add5e3267cfc4e0df-zswndq.png'),
    'elf_ext':       os.path.join(MEDIA, 'session-199076cf-e2cc-4757-8364-b3ecbade0e2c-sha256_644a7ed04f1e18e541e2a4e1488995c4f-x6sw94.png'),
    'desert_ext':    os.path.join(MEDIA, 'session-199076cf-e2cc-4757-8364-b3ecbade0e2c-sha256_260abd92c1ada80c2865d4b3fc7ec353b-6uevqg.png'),
    'custom_bldgs':  os.path.join(ATT_ROOT, 'e2', 'e2615fcb4a9f804dff43a2738f0172f6e6d8247b03aa474d7d393dd06a603f7a'),
    'custom_water':  os.path.join(ATT_ROOT, 'd3', 'd3cb80d7a254d70a09940f6e5b0c34b627a70c554f1104a5f94588a9bed2405e'),
}


def flood_remove_bg(im_rgb: Image.Image, bg_rgb=None, tol=46, is_dark_bg=False) -> Image.Image:
    """从图像四边外框向内 BFS 洪水填充去除底色，遇到像素描边自动停止。"""
    arr = np.array(im_rgb.convert('RGB'), dtype=np.int16)
    h, w, _ = arr.shape
    if bg_rgb is None:
        # 采样四条边的中位数底色
        border = np.concatenate([arr[0, :], arr[-1, :], arr[:, 0], arr[:, -1]], axis=0)
        bg_rgb = np.median(border, axis=0)
    bg = np.array(bg_rgb, dtype=np.int16)

    dist = np.abs(arr - bg).sum(axis=2)
    # 浅羊皮纸底：高亮度且低饱和度的暖米白均视为可洪水穿透背景
    if not is_dark_bg:
        r, g, b = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]
        sat = np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b)
        bright = (r + g + b) // 3
        is_bg_cand = (dist <= tol) | ((bright >= 210) & (sat <= 45) & (dist <= tol + 32))
    else:
        is_bg_cand = dist <= tol

    visited = np.zeros((h, w), dtype=bool)
    q = deque()
    for x in range(w):
        if is_bg_cand[0, x]:
            visited[0, x] = True; q.append((0, x))
        if is_bg_cand[h - 1, x]:
            visited[h - 1, x] = True; q.append((h - 1, x))
    for y in range(h):
        if is_bg_cand[y, 0] and not visited[y, 0]:
            visited[y, 0] = True; q.append((y, 0))
        if is_bg_cand[y, w - 1] and not visited[y, w - 1]:
            visited[y, w - 1] = True; q.append((y, w - 1))

    while q:
        cy, cx = q.popleft()
        for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
            if 0 <= ny < h and 0 <= nx < w and not visited[ny, nx] and is_bg_cand[ny, nx]:
                visited[ny, nx] = True
                q.append((ny, nx))

    alpha = np.where(visited, 0, 255).astype(np.uint8)
    # 清理紧邻透明区的 1px 淡底色毛边
    if not is_dark_bg:
        pad = np.pad(visited, 1, constant_values=True)
        adj_bg = pad[:-2, 1:-1] | pad[2:, 1:-1] | pad[1:-1, :-2] | pad[1:-1, 2:]
        fringe = (~visited) & adj_bg & (dist <= tol + 45)
        alpha[fringe] = 0
    else:
        pad = np.pad(visited, 1, constant_values=True)
        adj_bg = pad[:-2, 1:-1] | pad[2:, 1:-1] | pad[1:-1, :-2] | pad[1:-1, 2:]
        fringe = (~visited) & adj_bg & (dist <= tol + 28)
        alpha[fringe] = 0

    rgba = np.dstack([arr.astype(np.uint8), alpha])
    return Image.fromarray(rgba, 'RGBA')


def trim_alpha(im: Image.Image, pad=0) -> Image.Image:
    bbox = im.getbbox()
    if not bbox:
        return im
    x0, y0, x1, y1 = bbox
    w, h = im.size
    return im.crop((max(0, x0 - pad), max(0, y0 - pad), min(w, x1 + pad), min(h, y1 + pad)))


def find_components(im_rgba: Image.Image, min_w=14, min_h=14, min_area=180, merge_gap=3):
    """在 RGBA 图上找所有独立非透明连通块（含轻微膨胀合并断笔），返回按行-列排序的 bbox 列表。"""
    alpha = np.array(im_rgba)[:, :, 3] > 20
    h, w = alpha.shape
    # 轻量 1px 膨胀，合并散件内部轻微断笔（如飘烟、悬灯链条）
    mask = alpha.copy()
    for _ in range(merge_gap):
        p = np.pad(mask, 1, constant_values=False)
        mask = mask | p[:-2, 1:-1] | p[2:, 1:-1] | p[1:-1, :-2] | p[1:-1, 2:]

    visited = np.zeros((h, w), dtype=bool)
    boxes = []
    for y in range(h):
        for x in range(w):
            if mask[y, x] and not visited[y, x]:
                q = deque([(y, x)])
                visited[y, x] = True
                x0 = x1 = x
                y0 = y1 = y
                cnt = 0
                while q:
                    cy, cx = q.popleft()
                    cnt += 1
                    if cx < x0: x0 = cx
                    if cx > x1: x1 = cx
                    if cy < y0: y0 = cy
                    if cy > y1: y1 = cy
                    for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
                        if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not visited[ny, nx]:
                            visited[ny, nx] = True
                            q.append((ny, nx))
                bw, bh = x1 - x0 + 1, y1 - y0 + 1
                if bw >= min_w and bh >= min_h and cnt >= min_area:
                    # 收缩回原始未膨胀 alpha 边界
                    sub = alpha[y0:y1 + 1, x0:x1 + 1]
                    ys, xs = np.where(sub)
                    if len(xs):
                        boxes.append((x0 + int(xs.min()), y0 + int(ys.min()), x0 + int(xs.max()) + 1, y0 + int(ys.max()) + 1))

    # 按行（y 中心聚类）再按 x 排序
    boxes.sort(key=lambda b: (b[1] + b[3]) / 2)
    rows = []
    for b in boxes:
        cy = (b[1] + b[3]) / 2
        placed = False
        for row in rows:
            ry = sum((r[1] + r[3]) / 2 for r in row) / len(row)
            if abs(cy - ry) < max(26, (b[3] - b[1]) * 0.55):
                row.append(b)
                placed = True
                break
        if not placed:
            rows.append([b])
    ordered = []
    for row in rows:
        row.sort(key=lambda b: b[0])
        ordered.extend(row)
    return ordered


def save_piece(im_rgba: Image.Image, rel_path: str, manifest: list, style: str, cat: str, name: str, solid_tile=False):
    full = os.path.join(OUT_ROOT, rel_path)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    piece = im_rgba if solid_tile else trim_alpha(im_rgba, pad=1)
    piece.save(full, 'WEBP', quality=92, method=6)
    manifest.append({
        'style': style,
        'category': cat,
        'name': name,
        'path': f'sprites/modular/{rel_path.replace(os.sep, "/")}',
        'width': piece.width,
        'height': piece.height,
    })


def extract_panel(im_rgb: Image.Image, rect, style: str, cat: str, prefix: str, manifest: list,
                  tol=44, is_dark=False, min_w=18, min_h=18, merge_gap=2, solid_tile=False):
    x0, y0, x1, y1 = rect
    crop = im_rgb.crop((x0, y0, x1, y1))
    rgba = flood_remove_bg(crop, tol=tol, is_dark_bg=is_dark)
    boxes = find_components(rgba, min_w=min_w, min_h=min_h, merge_gap=merge_gap)
    for idx, (bx0, by0, bx1, by1) in enumerate(boxes):
        sub = rgba.crop((bx0, by0, bx1, by1))
        if solid_tile:
            # 实心地砖略缩 2px 去外描边缝隙，确保无缝平铺
            w, h = sub.size
            if w > 12 and h > 12:
                sub = crop.crop((bx0 + 2, by0 + 2, bx1 - 2, by1 - 2)).convert('RGBA')
        name = f'{prefix}_{idx:02d}'
        save_piece(sub, os.path.join(style, cat, f'{name}.webp'), manifest, style, cat, name, solid_tile=solid_tile)
    return len(boxes)


def extract_building_cards(im_rgb: Image.Image, rects_and_names, style: str, manifest: list, tol=46, is_dark=False):
    """提取底部参考建筑或独立建筑，去掉周围羊皮纸/深底与顶部文字标签。"""
    cnt = 0
    for name, (x0, y0, x1, y1) in rects_and_names:
        crop = im_rgb.crop((x0, y0, x1, y1))
        rgba = flood_remove_bg(crop, tol=tol, is_dark_bg=is_dark)
        # 保留最大主体连通块（排除角落孤立噪点或文字框）
        boxes = find_components(rgba, min_w=80, min_h=80, min_area=4000, merge_gap=4)
        if not boxes:
            continue
        best = max(boxes, key=lambda b: (b[2] - b[0]) * (b[3] - b[1]))
        sub = rgba.crop(best)
        save_piece(sub, os.path.join(style, 'reference_buildings', f'{name}.webp'), manifest, style, 'reference_buildings', name)
        cnt += 1
    return cnt


def main():
    os.makedirs(OUT_ROOT, exist_ok=True)
    manifest = []

    # ---- 1. Medieval Base (img1: 1475x985) ----
    im1 = Image.open(SHEETS['medieval_base']).convert('RGB')
    n = 0
    n += extract_panel(im1, (100, 62, 682, 224), 'medieval', 'roofs', 'roof_base', manifest, tol=44, merge_gap=1)
    n += extract_panel(im1, (100, 240, 682, 336), 'medieval', 'walls', 'wall_base', manifest, tol=44, merge_gap=1)
    n += extract_panel(im1, (100, 352, 682, 434), 'medieval', 'floors', 'floor_base', manifest, tol=44, merge_gap=1, solid_tile=True)
    n += extract_panel(im1, (100, 444, 682, 526), 'medieval', 'roads', 'road_base', manifest, tol=44, merge_gap=1, solid_tile=True)
    n += extract_panel(im1, (715, 58, 1080, 146), 'medieval', 'doors', 'door_base', manifest, tol=44, merge_gap=1)
    n += extract_panel(im1, (1102, 58, 1465, 146), 'medieval', 'windows', 'win_base', manifest, tol=44, merge_gap=1)
    n += extract_panel(im1, (708, 206, 1126, 392), 'medieval', 'signs_props', 'prop_base', manifest, tol=44, merge_gap=1)
    n += extract_panel(im1, (1146, 206, 1460, 392), 'medieval', 'furniture', 'furn_base', manifest, tol=44, merge_gap=1)
    n += extract_panel(im1, (708, 452, 1462, 526), 'medieval', 'nature', 'nat_base', manifest, tol=44, merge_gap=1)
    extract_building_cards(im1, [
        ('house_cottage', (24, 634, 480, 938)),
        ('tavern',        (510, 626, 982, 938)),
        ('smithy',        (1004, 626, 1456, 938)),
    ], 'medieval', manifest)
    print(f'[medieval_base] extracted {n} modular pieces + 3 ref buildings')

    # ---- 2. Medieval Extended (img2: 1482x985) ----
    im2 = Image.open(SHEETS['medieval_ext']).convert('RGB')
    n2 = 0
    n2 += extract_panel(im2, (88, 44, 534, 214), 'medieval', 'roofs', 'roof_ext', manifest, tol=42, merge_gap=1)
    n2 += extract_panel(im2, (88, 224, 534, 286), 'medieval', 'walls', 'wall_ext', manifest, tol=42, merge_gap=1)
    n2 += extract_panel(im2, (88, 294, 534, 356), 'medieval', 'floors', 'floor_ext', manifest, tol=42, merge_gap=1, solid_tile=True)
    n2 += extract_panel(im2, (88, 362, 534, 424), 'medieval', 'roads', 'road_ext', manifest, tol=42, merge_gap=1, solid_tile=True)
    n2 += extract_panel(im2, (552, 52, 836, 136), 'medieval', 'doors', 'door_ext', manifest, tol=42, merge_gap=1)
    n2 += extract_panel(im2, (852, 52, 1112, 136), 'medieval', 'windows', 'win_ext', manifest, tol=42, merge_gap=1)
    n2 += extract_panel(im2, (1126, 52, 1472, 152), 'medieval', 'signs_props', 'banner_ext', manifest, tol=42, merge_gap=2)
    n2 += extract_panel(im2, (552, 200, 862, 426), 'medieval', 'furniture', 'furn_ext', manifest, tol=42, merge_gap=2)
    n2 += extract_panel(im2, (876, 200, 1138, 426), 'medieval', 'special', 'spec_ext', manifest, tol=42, merge_gap=2)
    n2 += extract_panel(im2, (1152, 200, 1472, 426), 'medieval', 'nature', 'nat_ext', manifest, tol=42, merge_gap=2)
    extract_building_cards(im2, [
        ('guild',   (22, 494, 496, 720)),
        ('temple',  (514, 452, 976, 720)),
        ('brothel', (996, 480, 1466, 720)),
        ('inn',     (22, 744, 496, 976)),
        ('stable',  (514, 756, 976, 976)),
        ('shop',    (996, 744, 1466, 976)),
    ], 'medieval', manifest)
    print(f'[medieval_ext] extracted {n2} modular pieces + 6 ref buildings')

    # ---- 3. Snow Sheet (img4: 1470x992, dark bg — ultra clean modular pieces!) ----
    im4 = Image.open(SHEETS['snow_sheet']).convert('RGB')
    snow_rows = [
        ('roofs',       'roof',   (0, 6, 1470, 146),   False),
        ('walls',       'wall',   (0, 150, 1470, 286), False),
        ('doors',       'door',   (0, 290, 1470, 420), False),
        ('windows',     'win',    (0, 426, 1470, 536), False),
        ('roads',       'tile',   (0, 540, 1470, 646), True),
        ('signs_props', 'prop',   (0, 648, 1470, 754), False),
        ('furniture',   'stall',  (0, 756, 1470, 856), False),
        ('nature',      'nat',    (0, 856, 1470, 992), False),
    ]
    ns = 0
    for cat, pref, rect, is_tile in snow_rows:
        ns += extract_panel(im4, rect, 'snow', cat, pref, manifest, tol=42, is_dark=True, merge_gap=2, solid_tile=is_tile)
    im3 = Image.open(SHEETS['snow_ext']).convert('RGB')
    extract_building_cards(im3, [
        ('guild',   (22, 494, 496, 720)),
        ('temple',  (514, 452, 976, 720)),
        ('brothel', (996, 480, 1466, 720)),
        ('inn',     (22, 744, 496, 976)),
        ('stable',  (514, 756, 976, 976)),
        ('shop',    (996, 744, 1466, 976)),
    ], 'snow', manifest)
    print(f'[snow] extracted {ns} modular pieces + 6 ref buildings')

    # ---- 4. Elf Forest (img5: 1479x987) ----
    im5 = Image.open(SHEETS['elf_ext']).convert('RGB')
    ne = 0
    ne += extract_panel(im5, (88, 52, 534, 224), 'elf', 'roofs', 'roof', manifest, tol=42, merge_gap=1)
    ne += extract_panel(im5, (88, 230, 534, 294), 'elf', 'walls', 'wall', manifest, tol=42, merge_gap=1)
    ne += extract_panel(im5, (88, 298, 534, 360), 'elf', 'floors', 'floor', manifest, tol=42, merge_gap=1, solid_tile=True)
    ne += extract_panel(im5, (88, 364, 534, 424), 'elf', 'roads', 'road', manifest, tol=42, merge_gap=1, solid_tile=True)
    ne += extract_panel(im5, (552, 52, 836, 136), 'elf', 'doors', 'door', manifest, tol=42, merge_gap=1)
    ne += extract_panel(im5, (852, 52, 1112, 136), 'elf', 'windows', 'win', manifest, tol=42, merge_gap=1)
    ne += extract_panel(im5, (1126, 52, 1472, 152), 'elf', 'signs_props', 'banner', manifest, tol=42, merge_gap=2)
    ne += extract_panel(im5, (552, 200, 862, 426), 'elf', 'furniture', 'furn', manifest, tol=42, merge_gap=2)
    ne += extract_panel(im5, (876, 200, 1138, 426), 'elf', 'special', 'spec', manifest, tol=42, merge_gap=2)
    ne += extract_panel(im5, (1152, 200, 1472, 426), 'elf', 'nature', 'nat', manifest, tol=42, merge_gap=2)
    extract_building_cards(im5, [
        ('guild',   (22, 494, 496, 720)),
        ('temple',  (514, 452, 976, 720)),
        ('brothel', (996, 480, 1466, 720)),
        ('inn',     (22, 744, 496, 976)),
        ('stable',  (514, 756, 976, 976)),
        ('shop',    (996, 744, 1466, 976)),
    ], 'elf', manifest)
    print(f'[elf] extracted {ne} modular pieces + 6 ref buildings')

    # ---- 5. Desert Oasis (img6: 1478x987) ----
    im6 = Image.open(SHEETS['desert_ext']).convert('RGB')
    nd = 0
    nd += extract_panel(im6, (88, 52, 514, 174), 'desert', 'roofs', 'roof', manifest, tol=42, merge_gap=1)
    nd += extract_panel(im6, (88, 184, 514, 266), 'desert', 'walls', 'wall', manifest, tol=42, merge_gap=1)
    nd += extract_panel(im6, (88, 274, 514, 344), 'desert', 'roads', 'road', manifest, tol=42, merge_gap=1, solid_tile=True)
    nd += extract_panel(im6, (88, 352, 514, 422), 'desert', 'fences', 'fence', manifest, tol=42, merge_gap=1)
    nd += extract_panel(im6, (534, 52, 818, 136), 'desert', 'doors', 'door', manifest, tol=42, merge_gap=1)
    nd += extract_panel(im6, (834, 52, 1094, 136), 'desert', 'windows', 'win', manifest, tol=42, merge_gap=1)
    nd += extract_panel(im6, (1110, 52, 1470, 152), 'desert', 'signs_props', 'banner', manifest, tol=42, merge_gap=2)
    nd += extract_panel(im6, (534, 200, 846, 426), 'desert', 'furniture', 'furn', manifest, tol=42, merge_gap=2)
    nd += extract_panel(im6, (860, 200, 1126, 426), 'desert', 'special', 'spec', manifest, tol=42, merge_gap=2)
    nd += extract_panel(im6, (1140, 200, 1470, 426), 'desert', 'nature', 'nat', manifest, tol=42, merge_gap=2)
    extract_building_cards(im6, [
        ('guild',   (22, 480, 496, 720)),
        ('temple',  (514, 464, 976, 720)),
        ('brothel', (996, 480, 1466, 720)),
        ('inn',     (22, 744, 496, 976)),
        ('stable',  (514, 744, 976, 976)),
        ('shop',    (996, 744, 1466, 976)),
    ], 'desert', manifest)
    print(f'[desert] extracted {nd} modular pieces + 6 ref buildings')

    # ---- 6. Custom Generated Rivervale Additions (Tailor, Informant, Water, Bridges, Fountain) ----
    imc1 = Image.open(SHEETS['custom_bldgs']).convert('RGB')
    cw1, ch1 = imc1.size
    extract_building_cards(imc1, [
        ('tailor',    (0, 0, cw1 // 2, ch1)),
        ('informant', (cw1 // 2, 0, cw1, ch1)),
    ], 'medieval', manifest, tol=44, is_dark=True)

    imc2 = Image.open(SHEETS['custom_water']).convert('RGB')
    rgba_c2 = flood_remove_bg(imc2, tol=44, is_dark_bg=True)
    c2_boxes = find_components(rgba_c2, min_w=80, min_h=80, min_area=5000, merge_gap=4)
    c2_names = [
        ('roads', 'water_river', True),
        ('roads', 'bridge_ns', False),
        ('roads', 'bridge_ew', False),
        ('special', 'fountain_stone', False),
    ]
    for i, b in enumerate(c2_boxes[:4]):
        cat, name, is_tile = c2_names[i]
        if is_tile:
            sub = imc2.crop((b[0] + 4, b[1] + 4, b[2] - 4, b[3] - 4)).convert('RGBA')
        else:
            sub = rgba_c2.crop(b)
        save_piece(sub, os.path.join('medieval', cat, f'{name}.webp'), manifest, 'medieval', cat, name, solid_tile=is_tile)
    print(f'[custom] extracted tailor, informant, and {min(4, len(c2_boxes))} water/bridge/fountain pieces')

    # Save manifest
    manifest_path = os.path.join(OUT_ROOT, 'manifest.json')
    with open(manifest_path, 'w', encoding='utf-8') as f:
        json.dump({
            'version': 1,
            'total': len(manifest),
            'styles': ['medieval', 'snow', 'elf', 'desert'],
            'items': manifest,
        }, f, ensure_ascii=False, indent=2)
    print(f'ALL DONE! Total modular pieces saved: {len(manifest)} -> {manifest_path}')


if __name__ == '__main__':
    main()

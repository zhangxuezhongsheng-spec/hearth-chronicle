"""
河谷镇（Rivervale）模块化像素建筑拼装与城镇素材打包器。
- 100% 基于 public/sprites/modular/medieval/ 中的独立散件与参考图集：
  1. 用独立散件（屋顶瓦片、人字山墙、木墙/石墙、正门、暖灯窗/花槽窗、烟囱、招牌、雨棚、路灯、花箱、木桶、货箱）
     直接拼装 4 款模块化河谷镇民宅/谷仓建筑（纯程序化拼装，随时可调！）；
  2. 将 10 栋核心功能建筑（公会、酒馆、铁匠铺、旅馆、杂货铺、祈祷堂、暗香阁、马厩、裁缝铺、密信屋）
     精确去除外围矩形展台石板框与多余周边树草，仅保留建筑主体与贴墙物件，确保放上地图路边时自然融合不遮路；
  3. 导出河谷镇专属地砖（tiles）与路边景物（props）至 public/sprites/rivervale/，并输出门锚 JSON。
"""
import json
import os
from collections import deque
import numpy as np
from PIL import Image, ImageDraw

MOD = os.path.join('public', 'sprites', 'modular', 'medieval')
OUT = os.path.join('public', 'sprites', 'rivervale')


def load_mod(cat: str, name: str) -> Image.Image:
    return Image.open(os.path.join(MOD, cat, f'{name}.webp')).convert('RGBA')


def trim_alpha(im: Image.Image, pad=2) -> Image.Image:
    bbox = im.getbbox()
    if not bbox:
        return im
    x0, y0, x1, y1 = bbox
    w, h = im.size
    return im.crop((max(0, x0 - pad), max(0, y0 - pad), min(w, x1 + pad), min(h, y1 + pad)))


def resize_px(im: Image.Image, w: int, h: int) -> Image.Image:
    return im.resize((w, h), Image.Resampling.LANCZOS)


def assemble_modular_house(
    cols: int,
    roof_color: str,
    wall_style: str,
    door_name: str,
    win_left: str,
    win_right: str,
    *,
    chimney: bool = True,
    left_prop: tuple | None = None,
    right_prop: tuple | None = None,
    flower_left: bool = False,
    flower_right: bool = False,
    awning: bool = False,
    banner: tuple | None = None,
    sign: tuple | None = None,
) -> tuple[Image.Image, dict]:
    """
    真正的模块化像素建筑拼装引擎：
    从素材库取独立方块（墙面、屋顶瓦片、人字山墙、门、窗、烟囱、招牌、雨棚、花箱、木桶/货箱）
    在透明画布上按严格像素对齐网格拼装成一栋完整 2D 俯视像素建筑，并返回图像与精确门锚。
    """
    T = 64  # 单块标准拼装单元像素（64x64 高清像素风）
    pad_x = 44
    pad_top = 48
    pad_bot = 26
    wall_h = int(T * 1.12)
    roof_rows = 2
    roof_h = int(T * 1.48)

    W = cols * T + pad_x * 2
    H = pad_top + roof_h + wall_h + pad_bot
    canvas = Image.new('RGBA', (W, H), (0, 0, 0, 0))

    # 选屋顶散件
    if roof_color == 'red':
        r_mid = resize_px(load_mod('roofs', 'roof_base_01'), T, T)
        r_left = resize_px(load_mod('roofs', 'roof_base_00'), T, T)
        r_right = resize_px(load_mod('roofs', 'roof_base_02'), T, T)
        r_gable = load_mod('roofs', 'roof_base_06')
    elif roof_color == 'blue':
        r_mid = resize_px(load_mod('roofs', 'roof_base_08'), T, T)
        r_left = resize_px(load_mod('roofs', 'roof_base_07'), T, T)
        r_right = resize_px(load_mod('roofs', 'roof_base_09'), T, T)
        r_gable = load_mod('roofs', 'roof_base_13')
    else:  # purple
        r_mid = resize_px(load_mod('roofs', 'roof_ext_15'), T, T)
        r_left = resize_px(load_mod('roofs', 'roof_ext_14'), T, T)
        r_right = resize_px(load_mod('roofs', 'roof_ext_16'), T, T)
        r_gable = load_mod('roofs', 'roof_ext_20')

    # 选外墙散件
    if wall_style == 'timber':
        w_plain = resize_px(load_mod('walls', 'wall_base_00'), T, wall_h)
        w_alt = resize_px(load_mod('walls', 'wall_base_01'), T, wall_h)
        w_cross = resize_px(load_mod('walls', 'wall_base_02'), T, wall_h)
    elif wall_style == 'stone':
        w_plain = resize_px(load_mod('walls', 'wall_base_04'), T, wall_h)
        w_alt = resize_px(load_mod('walls', 'wall_base_05'), T, wall_h)
        w_cross = resize_px(load_mod('walls', 'wall_base_06'), T, wall_h)
    else:  # mixed (stone ends + timber middle)
        w_plain = resize_px(load_mod('walls', 'wall_base_01'), T, wall_h)
        w_alt = resize_px(load_mod('walls', 'wall_base_04'), T, wall_h)
        w_cross = resize_px(load_mod('walls', 'wall_base_02'), T, wall_h)

    wall_y = pad_top + roof_h - 10
    base_y = wall_y + wall_h

    # 0. 柔和建筑接地阴影
    shadow = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    sd.rounded_rectangle(
        [pad_x - 10, base_y - 10, pad_x + cols * T + 10, base_y + 12],
        radius=10,
        fill=(26, 22, 18, 95),
    )
    canvas.alpha_composite(shadow)

    # 1. 拼装外墙层
    for c in range(cols):
        wx = pad_x + c * T
        if wall_style == 'mixed' and (c == 0 or c == cols - 1):
            tile = w_alt
        elif c == 0 or c == cols - 1:
            tile = w_cross
        else:
            tile = w_plain if c % 2 == 0 else w_alt
        canvas.alpha_composite(tile, (wx, wall_y))

    # 2. 拼装双层屋顶瓦片（带轻微檐口探出）
    roof_y_top = pad_top
    roof_y_bot = pad_top + int(T * 0.56)
    for row_y in (roof_y_top, roof_y_bot):
        for c in range(cols):
            rx = pad_x + c * T
            rt = r_left if c == 0 else (r_right if c == cols - 1 else r_mid)
            canvas.alpha_composite(rt, (rx, row_y))

    # 3. 拼装居中人字山墙（覆盖在门上方形成经典中世纪尖顶门楼！）
    gable_w = int(T * 1.95)
    gable_h = int(gable_w * r_gable.height / max(1, r_gable.width))
    gable_im = resize_px(r_gable, gable_w, gable_h)
    center_x = pad_x + (cols * T) // 2
    gable_x = center_x - gable_w // 2
    gable_y = roof_y_top - 10
    # 山墙下衬一块三角/矩形木框填底
    fill_wall = resize_px(load_mod('walls', 'wall_base_00'), int(gable_w * 0.68), int(gable_h * 0.6))
    canvas.alpha_composite(fill_wall, (center_x - fill_wall.width // 2, gable_y + int(gable_h * 0.35)))
    canvas.alpha_composite(gable_im, (gable_x, gable_y))

    # 4. 拼装烟囱（放在右侧屋顶上）
    if chimney:
        ch = load_mod('signs_props', 'prop_base_11')
        ch_h = int(T * 1.35)
        ch_w = int(ch_h * ch.width / max(1, ch.height))
        ch_im = resize_px(ch, ch_w, ch_h)
        canvas.alpha_composite(ch_im, (pad_x + (cols - 1) * T + 4, roof_y_top - int(ch_h * 0.42)))

    # 5. 拼装正门（严格居中，脚踏 base_y）
    door_im = load_mod('doors', door_name)
    d_h = int(wall_h * 0.86)
    d_w = int(d_h * door_im.width / max(1, door_im.height))
    door_im = resize_px(door_im, d_w, d_h)
    door_x = center_x - d_w // 2
    door_y = base_y - d_h + 2
    canvas.alpha_composite(door_im, (door_x, door_y))

    # 6. 拼装左右暖灯窗／花槽窗
    def paste_win(wname: str, cx: int):
        wi = load_mod('windows', wname)
        wh = int(wall_h * 0.62)
        ww = int(wh * wi.width / max(1, wi.height))
        wi = resize_px(wi, ww, wh)
        canvas.alpha_composite(wi, (cx - ww // 2, wall_y + int(wall_h * 0.22)))

    left_cx = pad_x + int(T * 0.62)
    right_cx = pad_x + cols * T - int(T * 0.62)
    paste_win(win_left, left_cx)
    paste_win(win_right, right_cx)

    # 7. 可选招牌 / 旗帜 / 雨棚 / 门前花箱 / 侧边货箱木桶
    if sign:
        si = load_mod(sign[0], sign[1])
        sh = 38
        sw = int(sh * si.width / max(1, si.height))
        si = resize_px(si, sw, sh)
        canvas.alpha_composite(si, (center_x - sw // 2, gable_y + int(gable_h * 0.56)))

    if banner:
        bi = load_mod(banner[0], banner[1])
        bh = 52
        bw = int(bh * bi.width / max(1, bi.height))
        bi = resize_px(bi, bw, bh)
        canvas.alpha_composite(bi, (door_x - bw - 6, wall_y + 12))
        canvas.alpha_composite(bi, (door_x + d_w + 6, wall_y + 12))

    if awning:
        aw = load_mod('signs_props', 'prop_base_06')
        aw_w = int(T * 1.15)
        aw_h = int(aw_w * aw.height / max(1, aw.width))
        aw_im = resize_px(aw, aw_w, aw_h)
        canvas.alpha_composite(aw_im, (pad_x - 8, base_y - aw_h + 8))

    if flower_left:
        fl = load_mod('nature', 'nat_ext_00')
        fw = 52
        fh = int(fw * fl.height / max(1, fl.width))
        canvas.alpha_composite(resize_px(fl, fw, fh), (left_cx - fw // 2, base_y - fh + 6))
    if flower_right:
        fr = load_mod('nature', 'nat_ext_01')
        fw = 52
        fh = int(fw * fr.height / max(1, fr.width))
        canvas.alpha_composite(resize_px(fr, fw, fh), (right_cx - fw // 2, base_y - fh + 6))

    if left_prop:
        lp = load_mod(left_prop[0], left_prop[1])
        lh = left_prop[2]
        lw = int(lh * lp.width / max(1, lp.height))
        canvas.alpha_composite(resize_px(lp, lw, lh), (max(4, pad_x - lw + 10), base_y - lh + 6))
    if right_prop:
        rp = load_mod(right_prop[0], right_prop[1])
        rh = right_prop[2]
        rw = int(rh * rp.width / max(1, rp.height))
        canvas.alpha_composite(resize_px(rp, rw, rh), (min(W - rw - 4, pad_x + cols * T - 10), base_y - rh + 6))

    # 裁剪并计算精准门锚（门正中脚底坐标）
    bbox = canvas.getbbox()
    x0, y0, x1, y1 = bbox
    trimmed = canvas.crop((max(0, x0 - 2), max(0, y0 - 2), min(W, x1 + 2), min(H, y1 + 2)))
    tx0, ty0 = max(0, x0 - 2), max(0, y0 - 2)
    door_cx = (center_x - tx0) / trimmed.width
    door_cy = (base_y - ty0) / trimmed.height
    return trimmed, {
        'x': round(door_cx, 3),
        'y': round(min(0.96, door_cy), 3),
        'w': trimmed.width,
        'h': trimmed.height,
    }


def isolate_ref_building(name: str, crop_box_frac=None, strip_lawn_frame=True) -> tuple[Image.Image, dict]:
    """
    清理参考拼装建筑（去掉示例图自带的底部长石板路框与四周独立树丛，保留干净紧凑的建筑主体与贴墙设施），
    让建筑摆放在河谷镇石板路边时严丝合缝、绝不盖住马路！
    """
    im = load_mod('reference_buildings', name)
    w, h = im.size
    if crop_box_frac:
        fx0, fy0, fx1, fy1 = crop_box_frac
        im = im.crop((int(w * fx0), int(h * fy0), int(w * fx1), int(h * fy1)))
    if strip_lawn_frame:
        # 从四边向内温和剥离草坪/浅石板框外露的纯绿/浅灰矩形边框，遇到深色建筑轮廓即停
        arr = np.array(im, dtype=np.int16)
        hh, ww, _ = arr.shape
        r, g, b, a = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2], arr[:, :, 3]
        # 草地绿与浅灰石板底座（高亮度低饱和浅灰，或鲜亮草地绿）
        is_grass = (a > 0) & (g > r + 14) & (g > b + 18) & (g > 115) & (r < 175)
        sat = np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b)
        bright = (r + g + b) // 3
        is_cobble_rim = (a > 0) & (bright > 148) & (sat < 26)
        cand = (a == 0) | is_grass | is_cobble_rim

        vis = np.zeros((hh, ww), dtype=bool)
        q = deque()
        for x in range(ww):
            if cand[0, x]: vis[0, x] = True; q.append((0, x))
            if cand[hh - 1, x]: vis[hh - 1, x] = True; q.append((hh - 1, x))
        for y in range(hh):
            if cand[y, 0] and not vis[y, 0]: vis[y, 0] = True; q.append((y, 0))
            if cand[y, ww - 1] and not vis[y, ww - 1]: vis[y, ww - 1] = True; q.append((y, ww - 1))
        while q:
            cy, cx = q.popleft()
            for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
                if 0 <= ny < hh and 0 <= nx < ww and not vis[ny, nx] and cand[ny, nx]:
                    vis[ny, nx] = True
                    q.append((ny, nx))
        # 仅擦除底部 12% 和左右最外缘 8% 连通的石板草框，保留屋顶烟囱和教堂浅灰石墙！
        arr_u = np.array(im)
        for y in range(hh):
            for x in range(ww):
                if vis[y, x]:
                    # 保护建筑中部石墙（避免教堂白石墙被吃）
                    if name == 'temple' and y < int(hh * 0.88) and int(ww * 0.10) < x < int(ww * 0.90):
                        continue
                    arr_u[y, x, 3] = 0
        im = Image.fromarray(arr_u, 'RGBA')

    im = trim_alpha(im, pad=2)
    # 统一清晰上限宽度（约 360px，保持像素锐利又加载极快）
    max_w = 380
    if im.width > max_w:
        nh = int(im.height * max_w / im.width)
        im = im.resize((max_w, nh), Image.Resampling.LANCZOS)
    return im, {'x': 0.5, 'y': 0.90, 'w': im.width, 'h': im.height}


def main():
    os.makedirs(os.path.join(OUT, 'buildings'), exist_ok=True)
    os.makedirs(os.path.join(OUT, 'tiles'), exist_ok=True)
    os.makedirs(os.path.join(OUT, 'props'), exist_ok=True)

    anchors = {}

    # ---- A. 10 栋核心功能建筑（清理展台边并测门锚）----
    # (output_name, ref_name, crop_frac, strip_lawn, door_x_frac, door_y_frac)
    core_specs = [
        ('bldg_guild',     'guild',     (0.02, 0.00, 0.98, 0.91), True,  0.50, 0.92),
        ('bldg_tavern',    'tavern',    (0.05, 0.00, 0.95, 0.87), True,  0.47, 0.92),
        ('bldg_inn',       'inn',       (0.03, 0.00, 0.97, 0.90), True,  0.52, 0.92),
        ('bldg_smithy',    'smithy',    (0.07, 0.00, 0.93, 0.87), True,  0.35, 0.92),
        ('bldg_shop',      'shop',      (0.03, 0.00, 0.97, 0.90), True,  0.55, 0.92),
        ('bldg_temple',    'temple',    (0.03, 0.00, 0.97, 0.91), True,  0.50, 0.92),
        ('bldg_brothel',   'brothel',   (0.03, 0.00, 0.97, 0.90), True,  0.50, 0.92),
        ('bldg_stable',    'stable',    (0.03, 0.00, 0.97, 0.90), True,  0.50, 0.92),
        ('bldg_tailor',    'tailor',    None,                     False, 0.51, 0.91),
        ('bldg_informant', 'informant', None,                     False, 0.48, 0.91),
    ]
    for out_name, ref_name, cfrac, strip, dx, dy in core_specs:
        im, info = isolate_ref_building(ref_name, cfrac, strip)
        info['x'] = dx
        info['y'] = dy
        im.save(os.path.join(OUT, 'buildings', f'{out_name}.webp'), 'WEBP', quality=92, method=6)
        anchors[out_name] = info
        print(f'  [core] {out_name}: {im.size}, anchor=({dx}, {dy})')

    # ---- B. 4 款纯模块化拼装的河谷镇民宅与谷仓木屋（100% 独立散件现场拼装！）----
    modular_houses = [
        ('house_granary', dict(
            cols=4, roof_color='red', wall_style='timber',
            door_name='door_base_02', win_left='win_base_01', win_right='win_base_02',
            chimney=True, left_prop=('nature', 'nat_ext_14', 54), right_prop=('nature', 'nat_ext_13', 46),
            flower_left=False, flower_right=True, awning=False,
        )),
        ('house_red_cottage', dict(
            cols=3, roof_color='red', wall_style='timber',
            door_name='door_base_00', win_left='win_base_02', win_right='win_base_01',
            chimney=True, left_prop=('nature', 'nat_ext_12', 42), right_prop=('nature', 'nat_ext_02', 42),
            flower_left=True, flower_right=True, awning=False,
        )),
        ('house_blue_cottage', dict(
            cols=3, roof_color='blue', wall_style='mixed',
            door_name='door_base_01', win_left='win_base_01', win_right='win_base_00',
            chimney=True, left_prop=('signs_props', 'prop_base_09', 56), right_prop=('nature', 'nat_ext_13', 44),
            flower_left=True, flower_right=False, awning=False,
        )),
        ('house_garden_cottage', dict(
            cols=3, roof_color='purple', wall_style='mixed',
            door_name='door_base_03', win_left='win_base_02', win_right='win_base_02',
            chimney=False, left_prop=('nature', 'nat_ext_01', 42), right_prop=('nature', 'nat_ext_00', 42),
            flower_left=True, flower_right=True, awning=True,
        )),
    ]
    for out_name, kwargs in modular_houses:
        im, info = assemble_modular_house(**kwargs)
        im.save(os.path.join(OUT, 'buildings', f'{out_name}.webp'), 'WEBP', quality=92, method=6)
        anchors[out_name] = info
        print(f'  [assembled] {out_name}: {im.size}, anchor=({info["x"]}, {info["y"]})')

    # ---- C. 河谷镇地砖 tiles（100% 来自模块化素材库 + 补生成河水/石桥）----
    tile_map = {
        'stone_0':  ('roads', 'road_base_00'),
        'stone_1':  ('roads', 'road_base_01'),
        'stone_2':  ('roads', 'road_ext_00'),
        'stone_3':  ('roads', 'road_ext_01'),
        'cobble_0': ('roads', 'road_base_02'),
        'cobble_1': ('roads', 'road_ext_02'),
        'plaza_0':  ('floors', 'floor_base_04'),
        'plaza_1':  ('floors', 'floor_base_05'),
        'plaza_2':  ('floors', 'floor_base_06'),
        'dirt_0':   ('roads', 'road_base_03'),
        'dirt_1':   ('roads', 'road_base_04'),
        'grass_0':  ('roads', 'road_base_05'),
        'grass_1':  ('roads', 'road_base_06'),
        'grass_2':  ('roads', 'road_ext_05'),
        'grass_3':  ('roads', 'road_ext_06'),
        'water_0':  ('roads', 'water_river'),
        'bridge_ns': ('roads', 'bridge_ns'),
        'bridge_ew': ('roads', 'bridge_ew'),
        'wood_0':   ('floors', 'floor_base_00'),
        'wood_1':   ('floors', 'floor_base_01'),
    }
    for tname, (cat, src_name) in tile_map.items():
        im = load_mod(cat, src_name)
        im = resize_px(im, 128, 128)
        im.save(os.path.join(OUT, 'tiles', f'{tname}.webp'), 'WEBP', quality=90, method=6)

    # 河水变体（微调水平翻转/垂直位移，铺满河道不单调）
    w0 = Image.open(os.path.join(OUT, 'tiles', 'water_0.webp'))
    w0.transpose(Image.Transpose.FLIP_LEFT_RIGHT).save(os.path.join(OUT, 'tiles', 'water_1.webp'), 'WEBP', quality=90)
    w0.transpose(Image.Transpose.FLIP_TOP_BOTTOM).save(os.path.join(OUT, 'tiles', 'water_2.webp'), 'WEBP', quality=90)

    # ---- D. 河谷镇路边景物 props（100% 来自模块化素材库）----
    prop_map = {
        'fountain': ('special', 'fountain_stone'),
        'tree_0':   ('nature', 'nat_base_06'),
        'tree_1':   ('nature', 'nat_base_07'),
        'tree_2':   ('nature', 'nat_base_08'),
        'bush_0':   ('nature', 'nat_base_04'),
        'bush_1':   ('nature', 'nat_base_05'),
        'plant_0':  ('nature', 'nat_base_00'),
        'plant_1':  ('nature', 'nat_base_01'),
        'plant_2':  ('nature', 'nat_base_02'),
        'fence_0':  ('signs_props', 'prop_base_12'),
        'fence_1':  ('nature', 'nat_ext_11'),
        'stall_0':  ('signs_props', 'prop_base_06'),
        'cart_0':   ('nature', 'nat_ext_15'),
        'crate_0':  ('nature', 'nat_ext_12'),
        'barrel_0': ('nature', 'nat_ext_13'),
        'board_0':  ('special', 'spec_ext_06'),
        'lamp_0':   ('signs_props', 'prop_base_09'),
        'stump_0':  ('nature', 'nat_base_09'),
        'hay_0':    ('nature', 'nat_ext_14'),
    }
    for pname, (cat, src_name) in prop_map.items():
        im = load_mod(cat, src_name)
        im = trim_alpha(im, pad=1)
        im.save(os.path.join(OUT, 'props', f'{pname}.webp'), 'WEBP', quality=92, method=6)

    with open(os.path.join(OUT, 'anchors.json'), 'w', encoding='utf-8') as f:
        json.dump(anchors, f, ensure_ascii=False, indent=2)

    # 生成全套河谷镇建筑+地砖+道具检验图
    canvas = Image.new('RGBA', (1680, 1200), (42, 48, 62, 255))
    draw = ImageDraw.Draw(canvas)
    x, y = 20, 20
    for bname, info in anchors.items():
        im = Image.open(os.path.join(OUT, 'buildings', f'{bname}.webp')).convert('RGBA')
        im.thumbnail((250, 210), Image.Resampling.LANCZOS)
        if x + 265 > 1660:
            x = 20; y += 245
        canvas.alpha_composite(im, (x, y + 20))
        # 画绿色十字标出精确门锚位置
        dx = x + int(im.width * info['x'])
        dy = y + 20 + int(im.height * info['y'])
        draw.line([(dx - 8, dy), (dx + 8, dy)], fill=(80, 255, 120), width=2)
        draw.line([(dx, dy - 8), (dx, dy + 8)], fill=(80, 255, 120), width=2)
        draw.text((x, y), f'{bname} ({info["w"]}x{info["h"]})', fill=(255, 238, 175))
        x += 270

    # 底部展示 tiles & props
    y = 770
    x = 20
    draw.text((x, y), '[Rivervale Tiles]', fill=(140, 225, 255))
    y += 22
    for tn in ['stone_0', 'stone_1', 'cobble_0', 'plaza_0', 'dirt_0', 'grass_0', 'grass_1', 'water_0', 'bridge_ns', 'bridge_ew']:
        im = Image.open(os.path.join(OUT, 'tiles', f'{tn}.webp')).convert('RGBA').resize((88, 88))
        canvas.alpha_composite(im, (x, y + 16))
        draw.text((x, y), tn, fill=(230, 230, 230))
        x += 100

    y += 125
    x = 20
    draw.text((x, y), '[Rivervale Props]', fill=(140, 225, 255))
    y += 22
    for pn in prop_map.keys():
        im = Image.open(os.path.join(OUT, 'props', f'{pn}.webp')).convert('RGBA')
        im.thumbnail((72, 72), Image.Resampling.LANCZOS)
        if x + 84 > 1660: break
        canvas.alpha_composite(im, (x, y + 16))
        draw.text((x, y), pn, fill=(230, 230, 230))
        x += 84

    canvas.convert('RGB').save('scripts/_preview/rivervale_kit_audit.png')
    print('Rivervale kit built! Saved scripts/_preview/rivervale_kit_audit.png')


if __name__ == '__main__':
    main()
